// Тримає додаток у телефоні, щоб він відкривався без інтернету, і приймає знімки й текст через «Поділитися» з інших програм.
// Рушій голосу (1 ГБ) зберігає сам себе, сюди він не потрапляє.
const VERSION = '7ace5d9887';
const FILES = ["index.html", "about.html", "style.css", "app.js", "say.js", "tone.js", "scene.js", "record.js", "util.js", "dsp.js", "dsp-client.js", "dsp-worker.js", "audio.js", "mp4.js", "trail.js", "gemini.js", "motor.js", "fonts/literata.woff", "fonts/literata-italic.woff", "fonts/mplus-400.woff", "fonts/mplus-500.woff", "fonts/mplus-700.woff", "icons/icon.svg", "icons/icon-192.png", "engine/engine.js", "engine/worker.js", "engine/codec-worker.js", "engine/exact.js", "manifest.webmanifest"];
const SHELF = 'chytets-' + VERSION, INBOX = 'chytets-shared';

self.addEventListener('install', e => e.waitUntil(caches.open(SHELF).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('chytets-') && x !== SHELF && x !== INBOX).map(x => caches.delete(x)))).then(() => self.clients.claim())));

async function share(req) {
  try {
    const d = await req.formData(), c = await caches.open(INBOX); for (const k of await c.keys()) await c.delete(k);
    const text = String(d.get('text') || '').replace(/\s*https?:\/\/\S+\s*$/, '').replace(/^["“](.*)["”]$/s, '$1').trim() || (d.getAll('files').length ? '' : String(d.get('title') || '')); let n = 0;
    if (text) await c.put('shared/text', new Response(text));
    for (const f of d.getAll('files')) if (f instanceof File && f.size) await c.put(`shared/${n++}`, new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name || 'знімок') } }));
  } catch {}
  return Response.redirect('./?shared', 303);
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), home = new URL('./', location.href);
  if (u.origin !== home.origin || !u.pathname.startsWith(home.pathname)) return;
  const path = u.pathname.slice(home.pathname.length);
  if (e.request.method === 'POST' && path === 'share') return e.respondWith(share(e.request));
  if (e.request.method !== 'GET') return;
  const name = path === '' ? 'index.html' : path;
  if (FILES.includes(name)) e.respondWith(caches.open(SHELF).then(c => c.match(name)).then(r => r || fetch(e.request)));
});
