// Рушій голосу ZONOS3-Mini: працює в самому телефоні, на відеочипі. Завантажується один раз (близько 1 ГБ) і лишається в пам'яті.
import { Oops, digest, base64 } from './util.js';
import { wav } from './dsp.js';

const REV = '8843977b1f3340c2bd8d7082692809ad5189e33c';        // саме та версія моделі, під яку зібрано engine/
export const BASE = `https://huggingface.co/Zyphra/ZONOS3-Mini/resolve/${REV}/web/`, RATE = 44100;
const SHELF = 'zonos3-web-models-v6';

const session = 'app-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
let mod = null, booting = null, up = false, dead = '';
/** Що вміє завантажений рушій: laci (звірятися з текстом), sounds (читати запис звуками), known (які ручки є) */
export const can = { laci: false, sounds: false, known: new Set() }; const ids = new Map();
export const isReady = () => up && !dead;

/** Чи є тут узагалі доступ до відеочипа. Сам чип не чіпаємо: він потрібен лише для озвучення. */
export const glance = () => !isSecureContext ? 'Рушій працює лише на захищеній сторінці (https).' : !navigator.gpu ? 'Цей браузер не має доступу до відеочипа. Відкрийте додаток у свіжому Chrome.' : null;
export async function support() {                              // null, якщо все гаразд, інакше пояснення
  const bad = glance(); if (bad) return bad;
  try { if (!await navigator.gpu.requestAdapter()) return 'Відеочип цього пристрою не підходить для рушія голосу.'; } catch (e) { return 'Відеочип не відповідає: ' + e; }
  return null;
}
export async function saved() { try { return localStorage.getItem('dub.engine') === REV && await caches.has(SHELF); } catch { return false; } }

const explain = e => {
  if (e instanceof Oops) return e; const s = String(e?.message || e);
  return /fetch|network|truncated|Load failed/i.test(s) ? new Oops('Рушій не довантажився: зник інтернет. Спробуйте ще раз, завантажене не пропало.', s, 'net')
    : /quota/i.test(s) ? new Oops('Замало вільного місця: рушію треба понад 1 ГБ. Звільніть пам\'ять телефона й спробуйте ще раз.', s)
    : /memory|lost|allocation/i.test(s) ? new Oops('Телефону забракло пам\'яті для рушія. Закрийте інші програми й відкрийте додаток знову.', s)
    : new Oops('Рушій голосу не запустився.', s);
};
async function fits() {                                        // чи підходить телефон і чи є місце
  const bad = await support(); if (bad) throw new Oops(bad, '', 'gpu');
  navigator.storage?.persist?.().catch(() => {}); if (await saved()) return;
  const e = await navigator.storage?.estimate?.().catch(() => null), left = e ? e.quota - e.usage : Infinity;
  if (left < 1.3e9) throw new Oops('Замало вільного місця: рушію треба понад 1 ГБ. Звільніть пам\'ять телефона й спробуйте ще раз.', `вільно для додатка ${(left / 1e9).toFixed(1)} ГБ`);
}

/** Лише покласти рушій у телефон, не запускаючи. Запущений займає понад 1 ГБ оперативної пам'яті, і Android міг би закрити сторінку, поки людина вибирає відео чи бере ключ. */
export async function download(onpart = () => {}) {
  await fits();
  try {
    const shelf = await caches.open(SHELF), list = []; let total = 0, done = 0;
    for (const m of ['backbone', 'zac', 'spk']) {
      const r = await fetch(`${BASE}${m}/manifest.json`); if (!r.ok) throw new Error(`failed to fetch ${m}: ${r.status}`);
      const man = await r.json(), size = man.shards.map(() => 0); for (const t of Object.values(man.tensors)) size[t.shard] += t.nbytes + (t.scales_nbytes || 0);
      man.shards.forEach((name, i) => { list.push([`${BASE}${m}/${name}`, size[i]]); total += size[i]; });
    }
    for (const [url, size] of list) {
      if (!await shelf.match(url)) {
        const r = await fetch(url), want = +r.headers.get('content-length') || 0; let got = 0; if (!r.ok || !r.body) throw new Error(`failed to fetch ${url}: ${r.status}`);
        await shelf.put(url, new Response(r.body.pipeThrough(new TransformStream({ transform(c, to) { got += c.byteLength; onpart({ loaded: done + Math.min(got, size), total }); to.enqueue(c); } })), { headers: { 'content-type': 'application/octet-stream' } }));
        if (want && got !== want) { await shelf.delete(url); throw new Error(`failed to fetch ${url}: truncated (${got}/${want})`); }
      }
      done += size; onpart({ loaded: done, total });
    }
    try { localStorage.setItem('dub.engine', REV); } catch {}
  } catch (e) { throw explain(e); }
}

export function load(onpart = () => {}) {
  if (dead) return Promise.reject(fallen());
  if (booting) { booting.watch.add(onpart); return booting; }
  const watch = new Set([onpart]), tell = p => watch.forEach(f => f(p));
  booting = (async () => {
    await fits();
    try {
      mod ||= await import(new URL('engine/engine.js', import.meta.url).href);
      mod.engine.onFatal(m => { dead = String(m) || 'зупинка'; for (const f of [...waiting]) f(); });
      mod.engine.onEncoderProgress(p => extra(p));
      await mod.engine.init(p => tell({ loaded: p.loaded, total: p.total, fetched: p.fetched }), { base: BASE });
      const caps = await json('GET', '/v2/capabilities'); can.laci = !!caps.laci_languages?.includes('uk'); can.sounds = !!caps.phoneme_tokens;
      const doc = await json('GET', '/v2/controls').catch(() => null);
      can.known = new Set(Object.keys(doc?.directions || {}));
      try { localStorage.setItem('dub.engine', REV); } catch {}
    } catch (e) {
      throw explain(e);
    }
    up = true;
  })().catch(e => { booting = null; throw e; });
  booting.watch = watch;
  return booting;
}
let extra = () => {}; export const onextra = f => extra = f;   // довантаження під час першого голосу

const fallen = () => new Oops('Рушій голосу зупинився, мабуть, забракло пам\'яті. Відкрийте додаток знову: зроблене збережено.', dead, 'dead'), waiting = new Set();
/* Рушій може зависнути або зупинитися посеред роботи: тоді не чекаємо на нього вічно */
function guarded(job, signal) {
  return new Promise((yes, no) => {
    const quit = () => { end(); no(signal?.aborted ? signal.reason : fallen()); }, end = () => { waiting.delete(quit); signal?.removeEventListener('abort', quit); };
    waiting.add(quit); signal?.addEventListener('abort', quit); job.then(v => { end(); yes(v); }, e => { end(); no(e); });
  });
}
async function request(method, path, body, signal) {
  if (dead) throw fallen(); signal?.throwIfAborted();
  const r = await guarded(mod.localFetch(path, { method, headers: { 'X-TTS-Session-ID': session, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body), signal }), signal);
  if (!r.ok) { const t = await r.text(); let d; try { d = JSON.parse(t).detail; } catch {} throw new Oops('Рушій не зміг це озвучити.', `${r.status} ${typeof d === 'string' ? d : JSON.stringify(d) || t.slice(0, 200)}`); }
  return r;
}
const json = async (...a) => (await request(...a)).json();

/** Зразок голосу (44,1 кГц, один канал) → номер голосу в рушії */
export async function addVoice(name, sample) {
  let k = ''; for (let i = 0; i < sample.length; i += Math.max(1, sample.length >> 9)) k += Math.round(sample[i] * 9999) + ',';
  const key = digest(k + sample.length);
  if (!ids.has(key)) { const v = await json('POST', '/v2/speakers', { label: name.slice(0, 40), speaker_audio_base64: base64(wav(sample, RATE)), speaker_audio_name: 'sample.wav' }); if (!v.id) throw new Oops('Рушій не прийняв зразок голосу.'); ids.set(key, v.id); }
  return ids.get(key);
}

/** Готовий запит → звук (44,1 кГц, один канал) */
export async function generate(body, signal) {
  const r = await request('POST', '/v2/generate', body, signal), b = await guarded(r.arrayBuffer(), signal);
  if (b.byteLength < 4000) throw new Oops('Рушій повернув порожній звук. Натисніть «Ще раз».');
  return new Float32Array(b);
}
