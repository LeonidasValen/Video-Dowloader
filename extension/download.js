const q = new URLSearchParams(location.search);
const url = q.get('url');
const kind = q.get('kind') || 'direct';
const ref = q.get('ref') || '';
const name = q.get('name') || 'video';
const $ = id => document.getElementById(id);
const log = t => ($('status').textContent = t);
let plan = null;

// Envía el Referer/Origin de la página original (muchos sitios lo exigen)
async function setReferer() {
  if (!ref) return;
  try {
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [1],
      addRules: [{
        id: 1, priority: 1,
        action: { type: 'modifyHeaders', requestHeaders: [
          { header: 'referer', operation: 'set', value: ref },
          { header: 'origin', operation: 'set', value: new URL(ref).origin }
        ] },
        condition: { initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest', 'media', 'other'] }
      }]
    });
  } catch (e) { console.warn('No se pudo fijar Referer', e); }
}

async function openWriter(suggested) {
  if (window.showSaveFilePicker) {
    const h = await showSaveFilePicker({ suggestedName: suggested });
    const w = await h.createWritable();
    return { write: d => w.write(d), close: () => w.close() };
  }
  const parts = [];
  return {
    write: async d => { parts.push(d); },
    close: async () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(parts));
      a.download = suggested;
      a.click();
    }
  };
}

function progress(done, total) {
  $('bar').hidden = false;
  $('bar').max = total || 1;
  $('bar').value = total ? done : 0;
}
const mb = n => (n / 1048576).toFixed(1) + ' MB';

/* ---------- descarga directa ---------- */
async function runDirect() {
  await setReferer();
  const ext = q.get('ext') || 'mp4';
  $('info').textContent = url;
  $('start').disabled = false;
  $('start').onclick = async () => {
    let w;
    try { w = await openWriter(`${name}.${ext}`); } catch (e) { return log('Cancelado.'); }
    $('start').disabled = true;
    try {
      const r = await fetch(url, { credentials: 'include' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const total = +r.headers.get('content-length') || 0;
      let got = 0;
      const reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        await w.write(value);
        got += value.length;
        progress(got, total);
        log(total ? `${mb(got)} / ${mb(total)}` : mb(got));
      }
      await w.close();
      log('Listo ✔');
    } catch (e) { log('Error: ' + e.message); }
  };
}

/* ---------- HLS ---------- */
function attrs(line) {
  const o = {}; const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g; let m;
  while ((m = re.exec(line))) o[m[1]] = m[2].replace(/^"|"$/g, '');
  return o;
}
async function getText(u) {
  const r = await fetch(u, { credentials: 'include' });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' al leer la lista');
  return r.text();
}
function parseMedia(text, base) {
  const lines = text.split(/\r?\n/);
  let seq = 0, key = null, map = null, live = true, byterange = false, dur = 0;
  const segs = [];
  for (const raw of lines) {
    const l = raw.trim();
    if (!l) continue;
    if (l.startsWith('#EXT-X-MEDIA-SEQUENCE:')) seq = +l.split(':')[1] || 0;
    else if (l.startsWith('#EXT-X-KEY:')) {
      const a = attrs(l);
      key = a.METHOD === 'NONE' ? null : { method: a.METHOD, uri: a.URI ? new URL(a.URI, base).href : null, iv: a.IV || null };
    } else if (l.startsWith('#EXT-X-MAP:')) {
      const a = attrs(l);
      map = { url: new URL(a.URI, base).href, key };
      if (a.BYTERANGE) byterange = true;
    } else if (l.startsWith('#EXT-X-BYTERANGE')) byterange = true;
    else if (l.startsWith('#EXTINF:')) dur += parseFloat(l.slice(8)) || 0;
    else if (l === '#EXT-X-ENDLIST') live = false;
    else if (!l.startsWith('#')) segs.push({ url: new URL(l, base).href, seq: seq + segs.length, key });
  }
  return { segs, map, live, byterange, dur };
}

const keyCache = new Map();
function getKey(uri) {
  if (!keyCache.has(uri)) {
    keyCache.set(uri, fetch(uri, { credentials: 'include' }).then(r => r.arrayBuffer())
      .then(b => crypto.subtle.importKey('raw', b, 'AES-CBC', false, ['decrypt'])));
  }
  return keyCache.get(uri);
}
function ivFor(seg) {
  if (seg.key.iv) {
    const hex = seg.key.iv.replace(/^0x/i, '').padStart(32, '0');
    return Uint8Array.from(hex.match(/../g).map(h => parseInt(h, 16)));
  }
  const iv = new Uint8Array(16);
  new DataView(iv.buffer).setUint32(12, seg.seq);
  return iv;
}
async function fetchSeg(seg) {
  for (let t = 0; ; t++) {
    try {
      const r = await fetch(seg.url, { credentials: 'include' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      let buf = await r.arrayBuffer();
      if (seg.key && seg.key.method === 'AES-128') {
        buf = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: ivFor(seg) }, await getKey(seg.key.uri), buf);
      }
      return buf;
    } catch (e) {
      if (t >= 3) throw e;
      await new Promise(r => setTimeout(r, 800 * (t + 1)));
    }
  }
}

async function choose(u, text) {
  plan = null;
  $('start').disabled = true;
  $('notes').replaceChildren();
  text = text ?? await getText(u);
  const p = parseMedia(text, u);
  const note = t => { const d = document.createElement('div'); d.className = 'note'; d.textContent = t; $('notes').append(d); };
  if (!p.segs.length) return log('La lista no tiene segmentos.');
  if (p.byterange) return log('Este stream usa BYTERANGE, no soportado todavía.');
  if (p.segs.some(s => s.key && s.key.method !== 'AES-128')) return log('Cifrado no soportado (SAMPLE-AES / DRM).');
  if (p.live) note('Parece un stream en vivo: se descarga lo que haya disponible ahora.');
  plan = p;
  const min = Math.round(p.dur / 60);
  $('info').textContent = `${p.segs.length} segmentos · ~${min} min · se guarda como .${p.map ? 'mp4' : 'ts'} (sin recomprimir)`;
  $('start').disabled = false;
  log('');
}

async function runHls() {
  await setReferer();
  const text = await getText(url);
  if (text.includes('#EXT-X-STREAM-INF')) {
    const lines = text.split(/\r?\n/);
    const variants = []; let audioSep = false;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].startsWith('#EXT-X-STREAM-INF:')) {
        const a = attrs(lines[i]);
        let j = i + 1;
        while (lines[j] !== undefined && (!lines[j].trim() || lines[j].startsWith('#'))) j++;
        variants.push({ url: new URL(lines[j].trim(), url).href, bw: +a.BANDWIDTH || 0, res: a.RESOLUTION || '' });
      } else if (lines[i].startsWith('#EXT-X-MEDIA:')) {
        const a = attrs(lines[i]);
        if (a.TYPE === 'AUDIO' && a.URI) audioSep = true;
      }
    }
    variants.sort((a, b) => b.bw - a.bw);
    const sel = $('variants');
    sel.hidden = false;
    variants.forEach((v, i) => sel.append(new Option(`${v.res || 'calidad ' + (i + 1)} · ${Math.round(v.bw / 1000)} kbps`, v.url)));
    sel.onchange = () => choose(sel.value).catch(e => log('Error: ' + e.message));
    if (audioSep) {
      const d = document.createElement('div');
      d.className = 'note';
      d.textContent = 'Ojo: este stream trae el audio en una pista separada; el archivo bajado puede quedar sin sonido.';
      $('notes').append(d);
    }
    await choose(variants[0].url);
  } else {
    await choose(url, text);
  }

  $('start').onclick = async () => {
    if (!plan) return;
    const ext = plan.map ? 'mp4' : 'ts';
    let w;
    try { w = await openWriter(`${name}.${ext}`); } catch (e) { return log('Cancelado.'); }
    $('start').disabled = true;
    $('variants').disabled = true;
    const segs = plan.segs, n = segs.length, ahead = 6;
    try {
      if (plan.map) await w.write(await fetchSeg({ url: plan.map.url, key: plan.map.key, seq: 0 }));
      const pending = new Map();
      const go = i => { const p = fetchSeg(segs[i]); p.catch(() => {}); pending.set(i, p); };
      for (let i = 0; i < Math.min(ahead, n); i++) go(i);
      for (let i = 0; i < n; i++) {
        const buf = await pending.get(i);
        pending.delete(i);
        if (i + ahead < n) go(i + ahead);
        await w.write(buf);
        progress(i + 1, n);
        log(`Segmento ${i + 1} de ${n}`);
      }
      await w.close();
      log('Listo ✔');
    } catch (e) { log('Error: ' + e.message); }
  };
}

(kind === 'hls' ? runHls() : runDirect()).catch(e => log('Error: ' + e.message));
