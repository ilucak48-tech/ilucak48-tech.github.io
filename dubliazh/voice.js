// Рушій голосу ZONOS3-Mini: працює в самому телефоні, на відеочипі. Завантажується один раз (близько 1 ГБ) і лишається в пам'яті.
import { Oops, digest, base64, clamp } from './util.js';
import { wav } from './dsp.js';

const REV = '8843977b1f3340c2bd8d7082692809ad5189e33c';        // саме та версія моделі, під яку зібрано engine/
export const BASE = `https://huggingface.co/Zyphra/ZONOS3-Mini/resolve/${REV}/web/`, RATE = 44100;
const SHELF = 'zonos3-web-models-v6';

export const MANNERS = {
  plain: { name: 'Звичайний', about: 'Так звучав голос у вашій першій пробі на сторінці Zyphra.' },
  clear: { name: 'Чіткіший', about: 'Чіткіша вимова й чистіший звук. Спробуйте, якщо голос здається «запухлим».' },
  close: { name: 'Схожіший', about: 'Сильніше тримається за зразок. Кожна репліка робиться вдвічі довше.' },
  exact: { name: 'Точний', about: 'Копіює зразок якомога ближче. Треба завантажити ще 2,8 ГБ, і телефону може забракнути пам\'яті.' }
};
const CLEAR = { 'delivery.conversational': -2, 'room.clean': 2, 'mood.clarity': 1 };
const MOOD = { neutral: {}, calm: { 'emotions.serene': 2 }, happy: { 'emotions.happy': 3 }, angry: { 'emotions.angry': 3 }, sad: { 'emotions.sad': 4 }, scared: { 'emotions.scared': 8 }, confused: { 'emotions.confused': 2 } };
const HOW = { normal: {}, shout: { 'delivery.loud': 1.5 }, whisper: { 'delivery.whisper': 1.5 } };
const RAW = /^(identity|pitch|texture|room|accents|mandarin)\w*\./;   // ці ручки рухають сам зразок, у точному режимі їх немає
const PACE = [[0, 1], [1, .779], [2, .63]];                    // темп: доза → у скільки разів коротше (виміряли автори рушія)

const session = 'dub-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
let mod = null, booting = null, up = false, known = new Set(), laci = false, dead = ''; const ids = new Map();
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
      const caps = await json('GET', '/v2/capabilities'); laci = !!caps.laci_languages?.includes('uk');
      const doc = await json('GET', '/v2/controls').catch(() => null);
      known = new Set(Object.keys(doc?.directions || {}));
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

const fallen = () => new Oops('Рушій голосу зупинився, мабуть, забракло пам\'яті. Відкрийте додаток знову: зроблені репліки збережено.', dead, 'dead'), waiting = new Set();
/* Рушій може зависнути або зупинитися посеред репліки: тоді не чекаємо на нього вічно */
function guarded(job, signal) {
  return new Promise((yes, no) => {
    const quit = () => { end(); no(signal?.aborted ? signal.reason : fallen()); }, end = () => { waiting.delete(quit); signal?.removeEventListener('abort', quit); };
    waiting.add(quit); signal?.addEventListener('abort', quit); job.then(v => { end(); yes(v); }, e => { end(); no(e); });
  });
}
async function request(method, path, body, signal) {
  if (dead) throw fallen(); signal?.throwIfAborted();
  const r = await guarded(mod.localFetch(path, { method, headers: { 'X-TTS-Session-ID': session, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body), signal }), signal);
  if (!r.ok) { const t = await r.text(); let d; try { d = JSON.parse(t).detail; } catch {} throw new Oops('Рушій не зміг озвучити цю репліку.', `${r.status} ${typeof d === 'string' ? d : JSON.stringify(d) || t.slice(0, 200)}`); }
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

const bytes = s => new TextEncoder().encode(s).length;
/** Запит до рушія. secs: скільки звучав оригінал; rush: у скільки разів треба швидше, ніж вийшло минулого разу. */
export function plan({ text, id, manner, mood, how, secs, seed, rush = 1 }) {
  const few = text.trim().split(/\s+/).length <= 2, exact = manner === 'exact', boost = manner === 'close' && !few ? 1.6 : 1;
  const doses = { ...(manner === 'clear' && CLEAR), ...MOOD[mood], ...HOW[how] };
  if (how !== 'normal') delete doses['delivery.conversational'];
  if (rush > 1.03) { const want = 1 / rush; let d = 2; for (let i = 1; i < PACE.length; i++) if (want >= PACE[i][1]) { const [a, x] = PACE[i - 1], [b, y] = PACE[i]; d = a + (x - want) / (x - y) * (b - a); break; } doses['delivery.tempo'] = +d.toFixed(2); delete doses['mood.clarity']; if (d > .8) delete doses['delivery.loud']; }   // швидке мовлення і так гучніше, а багато ручок разом псують слова
  const controls = Object.fromEntries(Object.entries(doses).filter(([k]) => !(exact && RAW.test(k)) && (!known.size || known.has(k))));
  const cond = { ...(manner !== 'plain' && { fmax: 22050 }), ...(!few && rush <= 1.03 && { speaking_rate: +clamp(bytes(text) / Math.max(.6, secs), 20, 34).toFixed(1) }) };
  return {
    text, language: 'uk', speaker_mode: exact ? 'reference' : 'embedding', speaker_embedding_id: id, stream: false, format: 'pcm', seed,
    max_tokens: Math.round(15 * clamp(bytes(text) / 9 + 5, 10, 60)),
    ...(boost > 1 ? { speaker_cfg_scale: boost } : laci && { laci: true }), ...(Object.keys(controls).length && { controls }), ...(Object.keys(cond).length && { condition_values: cond })
  };
}
export async function say(o, signal) {
  const r = await request('POST', '/v2/generate', plan(o), signal), b = await guarded(r.arrayBuffer(), signal);
  if (b.byteLength < 4000) throw new Oops('Рушій повернув порожній звук. Натисніть «Ще раз» біля цієї репліки.');
  return new Float32Array(b);
}
