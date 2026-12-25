// Тримає додаток у телефоні, щоб він відкривався без інтернету, і приймає відео через «Поділитися» з галереї.
// Рушій голосу (1 ГБ) зберігає сам себе, сюди він не потрапляє.
const VERSION = '0fa1b94e23';
const FILES = ["index.html", "about.html", "style.css", "app.js", "util.js", "mp4.js", "audio.js", "dsp.js", "dsp-client.js", "dsp-worker.js", "gemini.js", "motor.js", "voice.js", "frames.js", "trail.js", "fonts/dela.woff", "fonts/mplus-400.woff", "fonts/mplus-500.woff", "fonts/mplus-700.woff", "icons/icon.svg", "icons/icon-192.png", "engine/engine.js", "engine/worker.js", "engine/codec-worker.js", "manifest.webmanifest"];
const SHELF = 'dubliazh-' + VERSION;

self.addEventListener('install', e => e.waitUntil(caches.open(SHELF).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('dubliazh-') && x !== SHELF).map(x => caches.delete(x)))).then(() => self.clients.claim())));

async function share(req) {
  try {
    const f = (await req.formData()).get('video');
    if (f) await (await caches.open('shared')).put('video', new Response(f, { headers: { 'content-type': f.type || 'video/mp4', 'x-name': encodeURIComponent(f.name || 'відео.mp4') } }));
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
