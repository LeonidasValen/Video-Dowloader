// Detecta videos por las respuestas de red y los guarda por pestaña (chrome.storage.session).
const DIRECT_EXT = /\.(mp4|webm|mkv|mov|m4v|ogv|flv)$/;
const MIME_EXT = {
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/x-matroska': 'mkv',
  'video/quicktime': 'mov', 'video/ogg': 'ogv', 'video/x-flv': 'flv', 'video/x-m4v': 'm4v'
};
const MIN_SIZE = 200 * 1024;      // ignora fragmentos chicos / trackers
const MAX_PER_TAB = 30;           // tope de videos guardados por pestaña
const RANGE_PARAMS = ['range', 'bytestart', 'byteend', 'rn', 'rbuf'];
const TIKTOK_VIDEO = /^https:\/\/www\.tiktok\.com\/@[^/?#]+\/video\/\d+/;

// Misma URL pedida por partes (range=...) = un solo video
const keyOf = (url) => {
  try {
    const u = new URL(url);
    RANGE_PARAMS.forEach(p => u.searchParams.delete(p));
    return u.href;
  } catch (e) { return url; }
};

let queue = Promise.resolve();

function addItem(tabId, item) {
  queue = queue.then(async () => {
    const key = 'tab_' + tabId;
    const list = (await chrome.storage.session.get(key))[key] || [];
    const k = keyOf(item.url);
    const found = list.find(x => keyOf(x.url) === k);
    if (found) {
      if ((item.size || 0) <= (found.size || 0)) return;      // nada nuevo: no escribir
      found.size = item.size;
    } else {
      let tab = {};
      try { tab = await chrome.tabs.get(tabId); } catch (e) {}
      // URL sin parámetros de rango: así se baja el archivo completo y no un trozo
      list.push({ ...item, url: item.kind === 'direct' ? k : item.url, title: tab.title || '', pageUrl: tab.url || '' });
      if (list.length > MAX_PER_TAB) list.shift();
    }
    await chrome.storage.session.set({ [key]: list });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#7c3aed' });
    chrome.action.setBadgeText({ tabId, text: String(list.length) });
  }).catch(console.error);
}

// Solo tipos que pueden ser video: evita procesar imágenes, scripts, CSS, fuentes…
chrome.webRequest.onHeadersReceived.addListener((d) => {
  if (d.tabId < 0 || d.method !== 'GET') return;
  if (d.statusCode !== 200 && d.statusCode !== 206) return;

  const u = new URL(d.url);
  if (u.hostname.endsWith('googlevideo.com')) return; // YouTube usa streams separados (lo baja el ayudante)
  const path = u.pathname.toLowerCase();
  if (/\.(ts|m4s|aac)$/.test(path)) return;           // segmentos sueltos

  const h = (n) => (d.responseHeaders.find(x => x.name.toLowerCase() === n) || {}).value || '';
  const ct = h('content-type').toLowerCase().split(';')[0].trim();
  if (ct === 'video/mp2t') return;

  let size = parseInt(h('content-length'), 10) || 0;
  const cr = h('content-range').match(/\/(\d+)$/);
  if (cr) size = parseInt(cr[1], 10);

  let kind = null, ext = null;
  if (/mpegurl/.test(ct) || path.endsWith('.m3u8')) {
    kind = 'hls'; ext = 'ts';
  } else if (ct.startsWith('video/') || DIRECT_EXT.test(path)) {
    kind = 'direct';
    ext = (path.match(DIRECT_EXT) || [])[1] || MIME_EXT[ct] || 'mp4';
    if (size && size < MIN_SIZE) return;
  }
  if (!kind) return;
  addItem(d.tabId, { url: d.url, kind, ext, size, mime: ct });
}, { urls: ['<all_urls>'], types: ['media', 'xmlhttprequest', 'other'] }, ['responseHeaders']);

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || !sender.tab) return;
  if (msg.type === 'found') {                         // <video src=...> hallados por el content script
    for (const it of msg.items) addItem(sender.tab.id, it);
  } else if (msg.type === 'pagevideo' && TIKTOK_VIDEO.test(msg.url || '')) {
    chrome.storage.session.set({ ['page_' + sender.tab.id]: msg.url.match(TIKTOK_VIDEO)[0] });
  }
});

const clearTab = (id) => chrome.storage.session.remove(['tab_' + id, 'page_' + id]);

// Al navegar a otra página, limpiar lo de esa pestaña
chrome.webRequest.onBeforeRequest.addListener((d) => {
  if (d.tabId < 0) return;
  clearTab(d.tabId);
  chrome.action.setBadgeText({ tabId: d.tabId, text: '' });
}, { urls: ['<all_urls>'], types: ['main_frame'] });

chrome.tabs.onRemoved.addListener(clearTab);
