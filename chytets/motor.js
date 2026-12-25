// Рушій голосу ZONOS3-Mini: працює в самому телефоні, на відеочипі. Завантажується один раз (близько 1 ГБ) і лишається в пам'яті.
import { Oops, digest, base64 } from './util.js';
import { wav } from './dsp.js';

const REV = '8843977b1f3340c2bd8d7082692809ad5189e33c';        // саме та версія моделі, під яку зібрано engine/
export const BASE = `https://huggingface.co/Zyphra/ZONOS3-Mini/resolve/${REV}/web/`, RATE = 44100;
const SHELF = 'zonos3-web-models-v6';

const session = 'app-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
let mod = null, booting = null, up = false, dead = '';
/** Що вміє завантажений рушій: sounds (читати запис звуками), pauses (робити паузу в потрібному місці), known (які ручки є), hold (уміє тримати почуття довгою фразою) */
export const can = { sounds: false, pauses: false, hold: false, known: new Set() }; const ids = new Map();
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
async function fits(need = 1.3e9, have = saved) {              // чи підходить телефон і чи є місце
  const bad = await support(); if (bad) throw new Oops(bad, '', 'gpu');
  navigator.storage?.persist?.().catch(() => {}); if (await have()) return;
  const e = await navigator.storage?.estimate?.().catch(() => null), left = e ? e.quota - e.usage : Infinity;
  if (left < need) throw new Oops(`Замало вільного місця: треба ще ${need > 2e9 ? '3' : 'понад 1'} ГБ. Звільніть пам\'ять телефона й спробуйте ще раз.`, `вільно для додатка ${(left / 1e9).toFixed(1)} ГБ`);
}

/** Лише покласти рушій у телефон, не запускаючи. Запущений займає понад 1 ГБ оперативної пам'яті, і Android міг би закрити сторінку, поки людина вибирає відео чи бере ключ. */
export async function download(onpart) { await fits(); await fetchAll(['backbone', 'zac', 'spk'], onpart); try { localStorage.setItem('dub.engine', REV); } catch {} }
/** Файли рушія → пам'ять телефона, по одному: якщо зв'язок обірветься, готові не пропадуть. keep: зберегти й перелік ваг */
async function fetchAll(models, onpart = () => {}, signal, keep) {
  try {
    const shelf = await caches.open(SHELF), list = []; let total = 0, done = 0;
    for (const m of models) {
      const r = await fetch(`${BASE}${m}/manifest.json`, { signal }); if (!r.ok) throw new Error(`failed to fetch ${m}: ${r.status}`);
      if (keep) await shelf.put(`${BASE}${m}/manifest.json`, r.clone()); const man = await r.json(), size = man.shards.map(() => 0); for (const t of Object.values(man.tensors)) size[t.shard] += t.nbytes + (t.scales_nbytes || 0);
      man.shards.forEach((name, i) => { list.push([`${BASE}${m}/${name}`, size[i]]); total += size[i]; });
    }
    for (const [url, size] of list) {
      if (!await shelf.match(url)) {
        const r = await fetch(url, { signal }), want = +r.headers.get('content-length') || 0; let got = 0; if (!r.ok || !r.body) throw new Error(`failed to fetch ${url}: ${r.status}`);
        await shelf.put(url, new Response(r.body.pipeThrough(new TransformStream({ transform(c, to) { got += c.byteLength; onpart({ loaded: done + Math.min(got, size), total }); to.enqueue(c); } })), { headers: { 'content-type': 'application/octet-stream' } }));
        if (want && got !== want) { await shelf.delete(url); throw new Error(`failed to fetch ${url}: truncated (${got}/${want})`); }
      }
      done += size; onpart({ loaded: done, total });
    }
  } catch (e) { throw signal?.aborted ? signal.reason : explain(e); }
}

/* ------------------------------------------------------------------ *
 *  Точна копія. Рушій уміє взяти за взірець не лише тембр, а сам запис, перекладений на його мову кодів.
 *  Перекладає окрема велика модель (2,8 ГБ). Вона потрібна раз на кожен голос: далі досить кодів, а це кілька кілобайтів.
 * ------------------------------------------------------------------ */
const EXACT = ['encoder', 'teacher'];
export const exactly = {
  async saved() { try { return localStorage.getItem('dub.exact') === REV && await caches.has(SHELF); } catch { return false; } },
  async download(onpart, signal) { await fits(3e9, exactly.saved); await fetchAll(EXACT, onpart, signal, true); try { localStorage.setItem('dub.exact', REV); } catch {} },
  async drop() { try { localStorage.removeItem('dub.exact'); } catch {} const shelf = await caches.open(SHELF); for (const r of await shelf.keys()) if (EXACT.some(m => r.url.startsWith(`${BASE}${m}/`))) await shelf.delete(r); },
  /** Запис (44,1 кГц, до 20 с) → коди, по 10 на кадр. Рахує окремий потік, частинами, тож пам'яті треба менше, ніж самому рушію. */
  async encode(sample, onpart = () => {}, signal) {
    const bad = await support(); if (bad) throw new Oops(bad, '', 'gpu'); signal?.throwIfAborted();
    return new Promise((yes, no) => {
      const w = new Worker(new URL('engine/exact.js', import.meta.url), { type: 'module' }), end = (f, v) => { w.terminate(); signal?.removeEventListener('abort', quit); f(v); }, quit = () => end(no, signal.reason);
      signal?.addEventListener('abort', quit); w.onerror = e => end(no, new Oops('Точна копія не запустилася.', e.message || ''));
      w.onmessage = ({ data }) => {
        if (data.type === 'progress') return onpart(data.p); if (data.type === 'done') return end(yes, Int16Array.from(data.codes)); const s = String(data.message);
        if (/failed to fetch/.test(s)) { try { localStorage.removeItem('dub.exact'); } catch {} return end(no, new Oops('Частини точної копії бракує. Натисніть кнопку ще раз: довантажиться лише те, чого немає.', s, 'net')); }
        end(no, /memory|lost|allocation/i.test(s) ? new Oops('Телефону забракло пам\'яті. Закрийте інші програми, відкрийте додаток знову й спробуйте ще раз.', s) : new Oops('Точна копія не вийшла.', s));
      };
      w.postMessage({ pcm: sample, base: BASE }, [sample.buffer]);
    });
  }
};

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
      const caps = await json('GET', '/v2/capabilities'); can.sounds = !!caps.phoneme_tokens; can.pauses = !!caps.pause_tokens; can.hold = !!caps.steer_release;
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
  if (!r.ok) { const t = await r.text(); let d; try { d = JSON.parse(t).detail; } catch {} throw new Oops('Рушій не зміг це озвучити.', `${r.status} ${typeof d === 'string' ? d : JSON.stringify(d) || t.slice(0, 200)}`, r.status === 400 ? 'refused' : ''); }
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

/* Рушій у телефоні вміє менше, ніж описано в його документації. Відмову він дає одразу, ще до роботи: тоді прибираємо з запиту те,
   на що він скаржиться (або найменш потрібне), і пробуємо знову. Звичайний голос краще за жодного. */
const SPARE = ['steer_hold', 'speaker_cfg_scale', 'condition_values', 'controls'], refused = new Set();
const without = (body, k) => { const { [k]: _, ...rest } = body; if (!k.includes('.')) return rest; const { [k]: __, ...controls } = body.controls || {}, { controls: ___, ...bare } = body; return Object.keys(controls).length ? { ...bare, controls } : bare; };
const has = (body, k) => k.includes('.') ? body.controls?.[k] != null : body[k] != null;
/** Готовий запит → сирий звук (44,1 кГц, один канал) */
async function generate(body, signal) {
  let r; for (const k of refused) if (has(body, k)) body = without(body, k);
  while (!r) try { r = await request('POST', '/v2/generate', body, signal); } catch (e) {
    const named = [...(e.more || '').matchAll(/[a-z]+(?:[._][a-z0-9]+)+/g)].map(m => m[0]).find(k => (SPARE.includes(k) || k.includes('.')) && has(body, k)), k = named || SPARE.find(k => has(body, k));
    if (e.kind !== 'refused' || !k) throw e; body = without(body, k); if (named) refused.add(k); faults.push(e.more.slice(0, 160)); if (faults.length > 3) faults.shift();
  }
  const b = await guarded(r.arrayBuffer(), signal);
  if (b.byteLength < 4000) return new Float32Array(0);
  return new Float32Array(b);
}

/* ------------------------------------------------------------------ *
 *  Що з цього вміє саме цей телефон. Відеочипи різні, тож перевіряємо на ділі:
 *  якщо замість голосу виходить тиша, відступаємо на щабель і запам'ятовуємо, що спрацювало.
 * ------------------------------------------------------------------ */
export const INNER = /^(delivery|mood|emotions|expressive|disfluency|mandarin_hidden|emphasis_nv_nodur)\./;   // ручки, що діють усередині моделі; решта змінює лише зразок
const STEPS = [{}, { inner: false }, { inner: false, outer: false }, { inner: false, outer: false, cond: false }], FIT = REV.slice(0, 8) + '.2';
let fit = { v: FIT, step: 0, sure: false, sounds: null, rest: null };
try { const f = JSON.parse(localStorage.getItem('dub.fit')); if (f?.v === FIT) fit = { ...fit, ...f }; } catch {}
const learn = o => { Object.assign(fit, o); try { localStorage.setItem('dub.fit', JSON.stringify(fit)); } catch {} };
/** Чи діють на цьому телефоні настрої та чи варто пробувати запис звуками */
export const skills = () => ({ moods: STEPS[fit.step].inner !== false, sounds: can.sounds && fit.sounds !== false });
const able = k => ({ hold: can.hold, cond: STEPS[k].cond !== false, pick: doses => Object.fromEntries(Object.entries(doses).filter(([n]) => (!can.known.size || can.known.has(n)) && (INNER.test(n) ? STEPS[k].inner : STEPS[k].outer) !== false)) });

const faults = []; try { new BroadcastChannel('zonos').onmessage = e => { faults.push(String(e.data).slice(0, 160)); if (faults.length > 3) faults.shift(); }; } catch {}   // на що скаржиться відеочип
/** Прислухатися: чи це голос. voiced: скільки секунд справді звучить */
export function hark(x) {
  let peak = 0, broken = 0; for (let i = 0; i < x.length; i++) { const v = x[i]; if (v !== v) broken++; else if (v > peak) peak = v; else if (-v > peak) peak = -v; }
  const h = RATE / 100, lim = Math.max(peak * .03, 1e-3), on = []; for (let i = 0; i + h <= x.length; i += h) { let m = 0; for (let j = i; j < i + h; j += 3) { const a = Math.abs(x[j]); if (a > m) m = a; } on.push(m > lim); }
  return { secs: x.length / RATE, peak, broken, on, voiced: on.filter(Boolean).length / 100 };
}
/* Одне-два слова модель сама вимовляє погано: її вчили на реченнях. Тому додаємо паузу й ще одне речення, а потім відрізаємо його. */
const TAIL = '\ue004 Так воно й було того дня.';
function snip(x, on) {                                         // ріжемо посеред паузи, щоб слово встигло затихнути
  let heard = 0, hush = 0; for (let i = on.indexOf(true); i >= 0 && i < on.length; i++) { if (on[i]) { heard++; hush = 0; } else if (++hush >= 30 && heard >= 9) { let z = i; while (z < on.length && !on[z]) z++; const a = i - hush + 1; return x.slice(0, (a + Math.min(35, Math.round((z - a) * .6))) * RATE / 100); } }
  return null;
}
/* Модель інколи замовкає, ще не договоривши останнього звука: тоді запис обривається на гучному місці. Просимо її помовчати після фрази. */
const REST = '\ue003', torn = (x, peak) => { let m = 0; for (let i = Math.max(0, x.length - .045 * RATE | 0); i < x.length; i++) m = Math.max(m, Math.abs(x[i])); return m > peak * .06; };
/** Скільки кадрів дозволити: удвічі довше, ніж звучав би текст, щоб невдала спроба не тривала вічно */
export const budget = text => Math.round(15 * Math.min(60, Math.max(6, (text.match(/\p{L}/gu) || []).length / 6.4 + 3)));
/** Текст → звук. build складає запит: ({ text, few, sounds, seed, pick, cond }) → тіло. Повертає лише те, що справді звучить. */
export async function speak({ text, build, sounds = false, seed = 1, signal }) {
  const letters = (text.match(/\p{L}/gu) || []).length, few = text.trim().split(/\s+/).length <= 2 && !/[.!?…]\s*\p{L}/u.test(text), need = Math.max(.15, .35 * letters / 14), most = 2.5 + letters / 7.4, log = []; let spare = null;
  const go = async (k, s, shift, tail = few && can.pauses, voice = true, rest = can.pauses && fit.rest === true) => {
    const t0 = performance.now(), body = build({ ...able(k), text: tail ? text + TAIL : rest ? text + REST : text, few, sounds: s, seed: seed + shift }); if (!voice) for (const f of ['speaker_embedding_id', 'speaker_reference_codes', 'speaker_mode', 'speaker_cfg_scale', 'controls', 'steer_hold']) delete body[f];
    const x = await generate(body, signal), h = hark(x);
    const cut = !tail && torn(x, h.peak); log.push(`${voice ? k : 'без зразка'}${s ? 'з' : ''}${tail ? 'к' : rest ? 'п' : ''}: ${h.secs.toFixed(1)} с, чути ${h.voiced.toFixed(1)}, пік ${h.peak.toFixed(3)}${h.broken ? ', зіпсовано' : ''}${cut ? ', обірвано' : ''}, робота ${((performance.now() - t0) / 1000).toFixed(0)} с`);
    if (h.broken || h.peak < .004 || h.voiced < need) return null;
    if (cut && !rest && voice && can.pauses && fit.rest === null) {                     // перша обірвана фраза: пробуємо з паузою в кінці й запам'ятовуємо, чи допомогло
      const z = await go(k, s, shift, false, true, true).catch(e => { if (e.kind || e.name === 'AbortError') throw e; return null; }); learn({ rest: !!z && !z.torn }); if (z) return z;
    }
    const y = tail ? snip(x, h.on) : x; if (y && cut) y.torn = true; if (!y) { spare ||= x; return null; } if (y.length / RATE > most) { if (!spare || y.length < spare.length) spare = y; return null; } return y;
  };
  const s = sounds && !few && skills().sounds, last = () => { speak.log = log.join('; '); }; let x;
  try {
    if (x = await go(fit.step, s, 0)) { if (!fit.sure || (s && !fit.sounds)) learn({ sure: true, ...(s && { sounds: true }) }); return x; }
    if (s && (x = await go(fit.step, false, 0))) { if (fit.sounds === null) learn({ sure: true, sounds: false }); return x; }
    if (!fit.sure && !spare) for (let k = fit.step + 1; k < STEPS.length; k++) if (x = await go(k, false, 0)) { learn({ step: k, sure: true }); return x; }
    if (x = await go(fit.step, s && fit.sounds === true, 1000, undefined, true, false)) return x;
    if (few && can.pauses && (x = await go(fit.step, false, 2000, false))) return x;
  } finally { last(); }
  if (spare) return spare;
  let alive = false; if (!fit.sure) try { alive = !!await go(3, false, 0, false, false); } catch (e) { if (e.name === 'AbortError') throw e; } last();   // чи говорить рушій узагалі, без нашого зразка
  throw new Oops(alive ? 'Рушій працює, але з цього зразка голос не виходить. Виберіть у відео інше місце.' : 'Рушій повернув тишу.', [...log, ...faults].join('; '), 'silent');
}
