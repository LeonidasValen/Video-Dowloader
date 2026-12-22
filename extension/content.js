// Busca <video> con URL real (http/https). Los blob: se detectan por red.
(() => {
  const seen = new Set();
  const EXT = /\.(mp4|webm|mkv|mov|m4v|ogv|flv)(\?|#|$)/i;

  function scan() {
    const items = [];
    document.querySelectorAll('video').forEach(v => {
      const urls = [v.currentSrc, v.src, ...Array.from(v.querySelectorAll('source')).map(s => s.src)];
      urls.forEach(u => {
        if (!u || !/^https?:/i.test(u) || seen.has(u)) return;
        seen.add(u);
        const hls = /\.m3u8(\?|#|$)/i.test(u);
        const m = u.split(/[?#]/)[0].match(EXT);
        items.push({ url: u, kind: hls ? 'hls' : 'direct', ext: hls ? 'ts' : (m ? m[1].toLowerCase() : 'mp4'), size: 0, mime: '' });
      });
    });
    if (items.length) chrome.runtime.sendMessage({ type: 'found', items }).catch(() => {});
  }

  // Varios cambios seguidos del DOM = un solo escaneo (antes se escaneaba en cada mutación)
  let timer = 0;
  const schedule = () => { if (!timer) timer = setTimeout(() => { timer = 0; scan(); }, 500); };

  scan();
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  ['loadedmetadata', 'play'].forEach(ev => document.addEventListener(ev, schedule, true));
  setInterval(() => { if (!document.hidden) scan(); }, 10000);   // respaldo, solo con la pestaña visible

  /* ---------- TikTok: en el feed la URL no cambia, así que se busca el video que se está viendo ---------- */
  if (window === window.top && /(^|\.)tiktok\.com$/.test(location.hostname)) {
    let last = '';
    const VIDEO_LINK = /https:\/\/www\.tiktok\.com\/@[^/?#]+\/video\/\d+/;
    const visibleArea = (el) => {
      const r = el.getBoundingClientRect();
      return Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) *
             Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    };
    function currentTikTok() {
      if (VIDEO_LINK.test(location.href)) return null;          // la URL ya es la del video
      let best = null, bestArea = 0;
      document.querySelectorAll('video').forEach(v => {
        const a = visibleArea(v);
        if (a > bestArea) { bestArea = a; best = v; }
      });
      for (let n = best, i = 0; n && i < 12; n = n.parentElement, i++) {
        const link = n.querySelector && n.querySelector('a[href*="/video/"]');
        const m = link && link.href.match(VIDEO_LINK);
        if (m) return m[0];
      }
      return null;
    }
    function report() {
      const u = currentTikTok();
      if (u && u !== last) { last = u; chrome.runtime.sendMessage({ type: 'pagevideo', url: u }).catch(() => {}); }
    }
    let t2 = 0;
    const sched2 = () => { if (!t2) t2 = setTimeout(() => { t2 = 0; report(); }, 700); };
    window.addEventListener('scroll', sched2, { passive: true, capture: true });
    document.addEventListener('play', sched2, true);
    setTimeout(report, 1500);
  }
})();
