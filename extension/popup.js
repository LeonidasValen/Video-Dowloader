const HELPER = 'http://127.0.0.1:8765';
const NATIVE = 'com.videograbber.host';
const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let tab = {}, helper = false, pageUrl = null;

/* ---------- utilidades ---------- */
const ICON = {
  download: '<svg viewBox="0 0 24 24"><path d="M12 3v12m0 0-4-4m4 4 4-4M5 20h14"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="1.6"/><path d="m21 16-5-5-8 8"/></svg>'
};
const clean = s => (s || 'video').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'video';
const cleanTitle = t => (t || '').replace(/^\(\d+\)\s*/, '').trim();       // quita el "(1) " de las notificaciones
const fmtSize = n => {
  if (!n) return 'tamaño desconocido';
  const u = ['B', 'KB', 'MB', 'GB']; let i = 0;
  while (n >= 1024 && i < 3) { n /= 1024; i++; }
  return n.toFixed(i ? 1 : 0) + ' ' + u[i];
};
const fmtSpeed = n => (n ? (n / 1048576).toFixed(1) + ' MB/s' : '');
const fmtEta = s => (s ? (s >= 60 ? Math.floor(s / 60) + ' min ' + (s % 60) + ' s' : s + ' s') : '');
const fmtDur = s => {
  if (!s) return '';
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
};
const shortPath = (p, max = 44) => (p.length <= max ? p : p.slice(0, 14) + '…' + p.slice(-(max - 15)));

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  kids.forEach(k => e.append(k));
  return e;
}
function btn(label, { cls = '', icon = '', title = '', onclick } = {}) {
  const b = el('button', { className: cls, title });
  if (icon) b.insertAdjacentHTML('beforeend', ICON[icon]);
  b.append(label);
  if (onclick) b.onclick = onclick;
  return b;
}
function msg(target, text, cls = 'err') { target.replaceChildren(el('div', { className: cls, textContent: text })); }

const SITES = [
  { name: 'YouTube', re: /^https?:\/\/(www\.|m\.|music\.)?(youtube\.com\/(watch|shorts|live)|youtu\.be\/)/i },
  { name: 'TikTok', re: /^https?:\/\/(?:(?:www|m)\.tiktok\.com\/(?:@[^/?#]+\/video\/\d+|t\/\w+)|(?:vm|vt)\.tiktok\.com\/\w+)/i },
  { name: 'Instagram', re: /^https?:\/\/(www\.)?instagram\.com\/(p|reel|reels|tv|stories)\//i },
  { name: 'X / Twitter', re: /^https?:\/\/(www\.|mobile\.)?(x|twitter)\.com\/[^/]+\/status\//i },
  { name: 'Twitch', re: /^https?:\/\/(clips\.twitch\.tv\/|(www\.|m\.)?twitch\.tv\/([^/]+\/clip\/|videos\/))/i },
  { name: 'Kick', re: /^https?:\/\/(www\.)?kick\.com\/.*(clip|videos)/i },
  { name: 'VK Video', re: /^https?:\/\/(?:(?:www|m|new)\.)?(?:vkvideo\.ru|vk\.com|vk\.ru)\/.*(?:video|clip)-?\d+_\d+/i }
];
const siteOf = url => (SITES.find(s => s.re.test(url || '')) || {}).name;

// En el feed de TikTok la URL no cambia: el content script guarda el video que se está viendo.
async function currentPageUrl() {
  if (siteOf(tab.url)) return tab.url;
  const k = 'page_' + tab.id;
  const u = (await chrome.storage.session.get(k))[k];
  return u && siteOf(u) ? u : null;
}

/* ---------- ayudante local ---------- */
async function api(path, body) {
  const opt = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {};
  const r = await fetch(HELPER + path, opt);
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
  return j;
}
async function pingOnce(ms = 1500) {
  try { return await (await fetch(HELPER + '/ping', { signal: AbortSignal.timeout(ms) })).json(); }
  catch (e) { return null; }
}

// Pide al navegador que inicie el ayudante (Native Messaging): no hace falta ningún .bat abierto.
function nativeStart() {
  return new Promise(resolve => {
    try {
      chrome.runtime.sendNativeMessage(NATIVE, { cmd: 'start' }, r => {
        const e = chrome.runtime.lastError;
        resolve(e ? { ok: false, error: e.message } : (r || { ok: false, error: 'sin respuesta' }));
      });
    } catch (e) { resolve({ ok: false, error: String(e) }); }
  });
}

function explainStartError(err) {
  const id = chrome.runtime.id;
  if (/not found/i.test(err)) return 'El ayudante todavía no está instalado: ejecutá helper\\instalar.bat (una sola vez), reiniciá el navegador y volvé a abrir esta ventana.';
  if (/forbidden/i.test(err)) return 'El navegador no autoriza esta extensión (ID ' + id + '). Ejecutá en la carpeta helper:  instalar.bat ' + id;
  if (/failed to start|has exited|error when communicating/i.test(err)) return 'El navegador encontró el lanzador pero este falló al arrancar. Ejecutá helper\\probar_lanzador.bat: te dice qué pasa. Revisá también que la ruta de la carpeta no tenga ñ, acentos ni símbolos. (' + err + ')';
  return 'No se pudo iniciar el ayudante: ' + err;
}

async function waitForHelper(tries = 40) {
  for (let i = 0; i < tries; i++) {
    const p = await pingOnce(800);
    if (p) return p;
    await sleep(300);
  }
  return null;
}

async function checkHelper() {
  let p = await pingOnce();
  let startErr = '';
  if (!p) {
    $('dot').className = '';
    $('helperTxt').textContent = 'iniciando…';
    const r = await nativeStart();
    if (r.ok) {
      p = await waitForHelper();
      if (!p) startErr = 'El ayudante no respondió a tiempo. Activá los registros (⚙) y reintentá, o ejecutá helper\\probar_lanzador.bat.';
    } else startErr = explainStartError(r.error || 'error');
  }
  if (!p) {
    helper = false;
    $('dot').className = 'off';
    $('helperTxt').textContent = 'ayudante apagado';
    $('warn').hidden = false;
    $('warn').textContent = startErr;
    return;
  }
  helper = p;
  $('dot').className = 'on';
  $('helperTxt').textContent = 'ayudante activo';
  const w = [];
  if ((p.api || 0) < 3) w.push('El ayudante que está corriendo es una versión vieja (sin vista previa). Cerralo y abrí la extensión de nuevo.');
  if (!p.ytdlp) w.push('Falta yt-dlp: ejecutá helper\\instalar.bat.');
  if (!p.ffmpeg) w.push('Falta ffmpeg: no se podrán unir audio y video.');
  if (!p.js.length) w.push('No hay Deno/Node: YouTube puede fallar (instalá Deno).');
  $('warn').hidden = !w.length;
  $('warn').textContent = w.join(' ');
}

/* ---------- pie fijo (carpeta) y ajustes ---------- */
function renderFooter() {
  const f = $('folder');
  if (helper && helper.dir) {
    // $('folderPath').textContent = shortPath(helper.dir);
    // f.title = helper.dir + '\nClic para abrir la carpeta';
    // f.classList.remove('off');
    // $('folderHint').hidden = false;
  } else {
    // $('folderPath').textContent = 'Carpeta de descargas (se muestra con el ayudante activo)';
    // f.title = '';
    // f.classList.add('off');
    // $('folderHint').hidden = true;
  }
}
$('folder').onclick = () => { if (helper) api('/open', {}).catch(() => {}); };

function renderSettings() {
  $('logsToggle').checked = !!(helper && helper.logs);
  $('logsToggle').disabled = !helper;
  const v = chrome.runtime.getManifest().version;
  $('verInfo').textContent = 'Extensión v' + v + (helper ? ' · ayudante API v' + helper.api + ' · yt-dlp ' + (helper.ytdlp || '—') + ' · se cierra tras ' + helper.idle + ' s sin uso' : '');
}
$('gear').onclick = () => { const h = $('settings').hidden = !$('settings').hidden; $('gear').classList.toggle('active', !h); };
$('logsToggle').onchange = async e => {
  const want = e.target.checked;
  try { helper.logs = (await api('/config', { logs: want })).logs; e.target.checked = helper.logs; $('testOut').textContent = helper.logs ? 'Registros activados' : 'Registros desactivados'; }
  catch (err) { e.target.checked = !want; $('testOut').textContent = 'No se pudo cambiar: ' + err.message; }
};
$('testBtn').onclick = async () => {
  const out = $('testOut');
  out.textContent = 'Probando…';
  const t0 = performance.now();
  if (await pingOnce()) { out.textContent = '✔ El ayudante responde (' + Math.round(performance.now() - t0) + ' ms)'; return; }
  const r = await nativeStart();
  if (!r.ok) { out.textContent = '✘ ' + explainStartError(r.error || 'error'); return; }
  const p = await waitForHelper();
  out.textContent = p ? '✔ Lanzador y ayudante OK (arrancó en ' + Math.round(performance.now() - t0) + ' ms)'
                      : '✘ El lanzador respondió pero el ayudante no arrancó. Activá los registros y mirá helper.log';
  if (p) { helper = p; $('dot').className = 'on'; $('helperTxt').textContent = 'ayudante activo'; renderFooter(); }
};

/* ---------- tarjeta con vista previa ---------- */
function renderCard(box, c) {
  const thumb = c.thumb ? el('img', { className: 'thumb', src: c.thumb, alt: '' }) : el('div', { className: 'thumb ph' });
  if (!c.thumb) thumb.innerHTML = ICON.image;
  box.replaceChildren(el('div', { className: 'card' }, thumb,
    el('div', {}, el('div', { className: 't', textContent: c.title || '' }), el('div', { className: 's', textContent: c.sub || '' }))));
}

const prevSeq = new WeakMap();
// fb = {title, sub}: tarjeta provisional (se reemplaza, no se suma, cuando llega la vista previa real)
async function loadPreview(url, box, fb) {
  const n = (prevSeq.get(box) || 0) + 1;
  prevSeq.set(box, n);
  if (fb) renderCard(box, fb);
  if (!helper || !/^https?:\/\//i.test(url)) { if (!fb) box.replaceChildren(); return; }
  if ((helper.api || 0) < 3) {
    if (!fb) box.replaceChildren(el('div', { className: 'err', textContent: 'Vista previa no disponible: el ayudante es una versión vieja. Esperá un minuto a que se cierre solo y volvé a abrir la extensión.' }));
    return;
  }
  if (!fb) box.replaceChildren(el('div', { className: 'muted', textContent: 'Buscando vista previa…' }));
  let info;
  try { info = await api('/info', { url }); } catch (e) { info = { ok: false, error: e.message }; }
  if (prevSeq.get(box) !== n) return;                      // llegó tarde: el link cambió
  if (!info.ok) {
    const why = (info.error || 'error desconocido').replace(/\s+/g, ' ').slice(0, 200);
    if (fb) return box.append(el('div', { className: 'muted', textContent: 'Sin vista previa: ' + why }));
    const parts = [el('div', { className: 'err', textContent: 'No se pudo obtener la vista previa: ' + why })];
    if (info.hint) parts.push(el('div', { className: 'warn', textContent: info.hint }));
    parts.push(el('div', { className: 'muted', textContent: 'Igual podés intentar descargar.' }));
    return box.replaceChildren(...parts);
  }
  renderCard(box, {
    thumb: info.thumb,
    title: info.title || (fb && fb.title) || url,
    sub: [info.uploader, fmtDur(info.duration), info.site].filter(Boolean).join(' · ')
  });
}

/* ---------- descargas con el ayudante ---------- */
async function startHelperDownload(url, target) {
  if (!helper) return msg(target, 'El ayudante no está activo. Cerrá y volvé a abrir esta ventana, o mirá el aviso de arriba.');
  try {
    await api('/download', { url, quality: $('quality').value });
    target.replaceChildren(el('div', { className: 'ok', textContent: 'Descarga iniciada ✔ (mirá "Descargas")' }));
    tick();
  } catch (e) { msg(target, e.message); }
}

let jobsKey = '', pollTimer;
function renderJobs(jobs) {
  $('jobsSec').hidden = !jobs.length;
  $('jobs').replaceChildren(...jobs.map(j => {
    const row = el('div', { className: 'job' }, el('div', { className: 'title', textContent: j.title || j.url }));
    if (j.status === 'running') {
      row.append(el('progress', { max: 100, value: j.percent || 0 }));
      row.append(el('div', { className: 'muted', textContent: [j.stage, j.percent ? j.percent + '%' : '', fmtSpeed(j.speed), fmtEta(j.eta)].filter(Boolean).join(' · ') }));
      row.append(btn('Cancelar', { cls: 'xs', icon: 'x', onclick: () => api('/cancel', { id: j.id }).then(tick) }));
    } else if (j.status === 'done') {
      row.append(el('div', { className: 'ok', textContent: 'Listo ✔ ' + (j.file ? j.file.split(/[\\/]/).pop() : '') }));
    } else if (j.status === 'error') {
      row.append(el('div', { className: 'err', textContent: j.error || 'Error' }));
      if (j.hint) row.append(el('div', { className: 'warn', textContent: j.hint }));
    } else row.append(el('div', { className: 'muted', textContent: 'Cancelado' }));
    return row;
  }));
}
// Consulta rápida solo si hay algo descargando; si no, cada 4 s. Solo se redibuja si algo cambió.
async function tick() {
  clearTimeout(pollTimer);
  let running = false;
  if (helper) {
    try {
      const jobs = await api('/jobs');
      const key = JSON.stringify(jobs.map(j => [j.id, j.status, j.stage, j.percent, j.speed, j.eta, j.title, j.error, j.file]));
      if (key !== jobsKey) { jobsKey = key; renderJobs(jobs); }
      running = jobs.some(j => j.status === 'running');
    } catch (e) { /* el ayudante pudo cerrarse */ }
  }
  pollTimer = setTimeout(tick, running ? 1000 : 4000);
}

/* ---------- descarga directa / HLS (sin ayudante) ---------- */
function openPage(it, name) {
  const p = new URLSearchParams({ url: it.url, kind: it.kind, name, ext: it.ext || 'mp4', ref: it.pageUrl || tab.url || '' });
  chrome.tabs.create({ url: chrome.runtime.getURL('download.html') + '?' + p });
}

/* ---------- pegar link ---------- */
const isDirectFile = url => /\.(m3u8|mp4|webm|mkv|mov|m4v|ogv|flv)$/i.test(url.split(/[?#]/)[0]);
$('go').onclick = () => {
  const url = $('link').value.trim();
  const target = $('linkMsg');
  if (!/^https?:\/\//i.test(url)) return msg(target, 'Pegá un link que empiece con http:// o https://');
  const path = url.split(/[?#]/)[0];
  const last = clean(decodeURIComponent(path.split('/').pop() || 'video').replace(/\.[a-z0-9]+$/i, ''));
  if (/\.m3u8$/i.test(path)) return openPage({ url, kind: 'hls', ext: 'ts', pageUrl: tab.url }, last);
  const m = path.match(/\.(mp4|webm|mkv|mov|m4v|ogv|flv)$/i);
  if (m) return openPage({ url, kind: 'direct', ext: m[1].toLowerCase(), pageUrl: tab.url }, last);
  startHelperDownload(url, target);
};
$('link').addEventListener('keydown', e => { if (e.key === 'Enter') $('go').click(); });
let prevTimer;
$('link').addEventListener('input', () => {
  clearTimeout(prevTimer);
  const url = $('link').value.trim();
  $('linkMsg').replaceChildren();
  if (!url || isDirectFile(url)) return $('linkPrev').replaceChildren();
  prevTimer = setTimeout(() => loadPreview(url, $('linkPrev')), 600);
});

/* ---------- otros videos detectados por la red ---------- */
function renderDetected(items) {
  const box = $('detected');
  box.replaceChildren();
  if (!items.length) {
    box.append(el('p', { className: 'muted', textContent: 'Nada detectado todavía. Dale play al video y volvé a abrir esta ventana.' }));
    return;
  }
  for (const it of items.slice().reverse()) {
    const name = clean(it.title || tab.title);
    const status = el('div');
    const row = el('div', { className: 'item' },
      el('div', { className: 'meta', textContent: it.kind === 'hls' ? 'Stream HLS (m3u8)' : (it.ext || 'mp4').toUpperCase() + ' · ' + fmtSize(it.size) }),
      el('div', { className: 'url', textContent: it.url }));
    row.append(btn(it.kind === 'hls' ? 'Descargar stream' : 'Descargar', {
      cls: 'primary xs', icon: 'download',
      onclick: () => {
        if (it.kind === 'hls') return openPage(it, name);
        chrome.downloads.download({ url: it.url, filename: name + '.' + (it.ext || 'mp4'), saveAs: false }, id => {
          if (chrome.runtime.lastError || id === undefined) msg(status, 'Falló: ' + (chrome.runtime.lastError?.message || 'error') + '. Probá "Plan B".');
        });
      }
    }));
    if (it.kind === 'direct') row.append(btn('Plan B', { cls: 'xs', title: 'Descarga con el Referer de la página (útil si da 403)', onclick: () => openPage(it, name) }));
    const copy = btn('Copiar URL', { cls: 'xs', icon: 'copy' });
    copy.onclick = () => navigator.clipboard.writeText(it.url).then(() => { copy.lastChild.textContent = 'Copiada ✔'; });
    row.append(copy, status);
    box.append(row);
  }
}

/* ---------- inicio ---------- */
(async () => {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  pageUrl = await currentPageUrl();
  const fb = pageUrl ? { title: cleanTitle(tab.title) || pageUrl, sub: siteOf(pageUrl) } : null;
  if (pageUrl) {
    $('pageSec').hidden = false;
    renderCard($('pagePrev'), fb);
    $('pageGo').onclick = () => startHelperDownload(pageUrl, $('pageMsg'));
  }
  const key = 'tab_' + tab.id;
  renderDetected((await chrome.storage.session.get(key))[key] || []);
  await checkHelper();
  renderFooter();
  renderSettings();
  if (pageUrl) loadPreview(pageUrl, $('pagePrev'), fb);
  tick();
})();
