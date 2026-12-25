// Дубляж: екран і весь шлях від відео до готового файлу
import { $, Oops, clamp, comma, digest, memory, pause, percent, plural, portion, span, stamp, store, toFloat, toInt16 } from './util.js';
import { openMp4, buildMp4, FTYP } from './mp4.js';
import { Original, makeEncoder, settle } from './audio.js';
import { recognise, shorten, tidy, ended, MOODS, HOWS } from './gemini.js';
import * as voice from './voice.js';
import { stills } from './frames.js';
import * as trail from './trail.js';
import { dsp } from './dsp-client.js';
import { loud, segments, snap, spread, STEP } from './dsp.js';

const PER = 25, SUN = '#FFD500', SWATCH = ['#0057B7', '#C8102E', '#00796B', '#8A3FFC', '#B25E00', '#000000', '#D02670', '#5E6B00'];
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const S = { mode: 'empty', file: null, mp4: null, url: '', audio: null, id: '', from: 0, lev: null, blocks: [], monos: new Map(), lines: [], cast: [], manner: 'clear', gain: 0, result: null, busy: null, open: null, pace: 1.7 };
const view = { a: null, b: null, total: 12, head: null, from: 0, to: 0 };
const el = (tag, set = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(set)) if (k === 'data') Object.assign(e.dataset, v); else if (k.startsWith('aria') || k === 'for' || k === 'lang' || k === 'datetime') e.setAttribute(k, v); else e[k] = v; e.append(...kids.filter(x => x != null)); return e; };
const who = l => S.cast.find(p => p.id === l.who);

/* ------------------------------------------------------------------ *
 *  Дві доріжки
 * ------------------------------------------------------------------ */
const SAMPLE = Float32Array.from({ length: 300 }, (_, i) => Math.sin(i * .11) + Math.sin(i * .043 + 1) < -.55 ? .02 : .2 + .8 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * .31)));
view.a = view.b = SAMPLE;
const level = (v, t0, t1) => { let m = 0; if (v) for (let i = Math.floor(t0 * PER), e = Math.min(v.length, Math.max(i + 1, t1 * PER)); i < e; i++) if (v[i] > m) m = v[i]; return m; };
function paint() {
  for (const id of ['laneA', 'laneB']) {
    const c = $(id), w = c.clientWidth, h = c.clientHeight, k = devicePixelRatio || 1, dub = id === 'laneB'; if (!w) continue;
    if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) { c.width = Math.round(w * k); c.height = Math.round(h * k); }
    const g = c.getContext('2d', { willReadFrequently: true }), n = Math.floor((w + 2) / 5), x = view.head === null ? null : view.head / view.total * w;
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h);
    for (let i = 0; i < n; i++) {
      const t0 = i / n * view.total, t1 = (i + 1) / n * view.total, tall = Math.max(3, h * level(dub ? view.b : view.a, t0, t1));
      g.globalAlpha = view.to && (t1 < view.from || t0 > view.to) ? .35 : 1; g.fillStyle = dub ? SUN : '#fff'; g.fillRect(i * 5, (h - tall) / 2, 3, tall);
    }
    g.globalAlpha = 1; if (x !== null) { g.fillStyle = '#fff'; g.fillRect(clamp(x, 0, w - 2), 0, 2, h); }
  }
}
function lane() {                                              // нижня доріжка: де вже звучить дубляж
  if (!S.lines.length) { view.b = null; return paint(); }
  const v = new Float32Array(Math.ceil(S.mp4.secs * PER));
  for (const l of S.lines) { const t = take(l); if (!t) continue; const step = voice.RATE / PER, k = l.start * PER | 0; let top = 1; const e = []; for (let i = 0; i * step < t.length; i++) { let m = 0; for (let j = i * step | 0, z = Math.min(t.length, j + step); j < z; j += 7) { const a = Math.abs(t[j]); if (a > m) m = a; } e.push(m); if (m > top) top = m; } e.forEach((m, i) => { if (k + i < v.length) v[k + i] = Math.max(v[k + i], Math.sqrt(m / top)); }); }
  view.b = v; paint();
}
new ResizeObserver(paint).observe($('laneA'));
/* Малюємо без відеочипа: він зайнятий рушієм голосу й може скинути картинку. Якщо смужки все ж зникли, малюємо знову. */
for (const id of ['laneA', 'laneB']) $(id).addEventListener('contextrestored', paint);
addEventListener('pageshow', paint); document.addEventListener('visibilitychange', () => document.hidden || paint());
let runs = false, ran = 0;                                     // головка біжить лише під час відтворення, решту часу екран відпочиває
function tick(t) { const v = $('video'); if (!(runs = !v.paused && !v.ended && !!S.file)) return; if (t - ran > 30) { ran = t; view.head = v.currentTime; paint(); mark(); } requestAnimationFrame(tick); }
$('video').addEventListener('play', () => { if (!runs) { runs = true; requestAnimationFrame(tick); } });
$('video').addEventListener('seeked', () => { if (S.file) { view.head = $('video').currentTime; paint(); mark(); } });
for (const id of ['laneA', 'laneB']) $(id).onclick = e => { if (S.file) $('video').currentTime = e.offsetX / $(id).clientWidth * view.total; };
let marked = null;
function mark() {                                              // підсвітити репліку, яка звучить зараз
  const t = $('video').currentTime, l = S.lines.find(x => t >= x.start - .05 && t < x.end + .05) || null; if (l === marked) return;
  if (marked?.dom) delete marked.dom.dataset.now; if (l?.dom) l.dom.dataset.now = ''; marked = l;
}

/* ------------------------------------------------------------------ *
 *  Вибір відео
 * ------------------------------------------------------------------ */
function show(mode) {
  S.mode = mode; $('main').dataset.mode = mode;
  $('form').hidden = mode !== 'empty' && mode !== 'ready'; $('work').hidden = mode !== 'work'; $('script').hidden = mode !== 'script';
  $('resume').hidden = true; $('swap').hidden = !S.file || mode === 'work'; $('pick').hidden = $('lead').hidden = $('screen').hidden = !!S.file; $('screen').hidden = !S.file;
  $('bar').hidden = mode !== 'script'; $('go').hidden = $('byHand').hidden = false;
  refresh();
}
/* Файл із галереї Android віддає через системну службу, і часті звернення до неї вішають увесь телефон.
   Тому невелике відео копіюємо до себе одним махом і працюємо лише з копією. Заразом вона лишається під рукою, якщо додаток закриється. */
async function bring(file) {
  if (file.size > 5e8) { memory.drop('files', 'last'); return file; }
  const mark = Math.random().toString(36).slice(2), late = pause(30000);
  await Promise.race([memory.put('files', 'last', { file, name: file.name, mark }), late]);
  const got = await Promise.race([memory.get('files', 'last'), late]); return got?.mark === mark && got.file?.size === file.size ? got.file : file;
}
async function choose(file, again) {
  if (!file) return;
  if (S.busy) S.busy.abort(new DOMException('', 'AbortError'));
  const me = S.pick = {}; $('broke').hidden = true;
  $('note').className = 'note'; $('note').textContent = 'Читаю відео';
  let mp4;
  try { mp4 = await openMp4(file); if (S.pick !== me) return; if (!again) { const own = await bring(file); if (S.pick !== me) return; if (own !== file) mp4 = await openMp4(file = own); } }
  catch (e) { if (S.pick !== me) return; $('note').className = 'note bad'; $('note').textContent = e instanceof Oops ? e.message : 'Не вдалося прочитати цей файл. Скопіюйте відео в пам\'ять телефона й виберіть ще раз.'; return; }
  stop(); drop(true); if (S.url) URL.revokeObjectURL(S.url);
  const ends = new Uint8Array(await new Blob([file.slice(0, 40000), file.slice(-40000)]).arrayBuffer()); let sum = ''; for (let i = 0; i < ends.length; i += 61) sum += String.fromCharCode(ends[i]);
  Object.assign(S, { file, mp4, url: URL.createObjectURL(file), audio: new Original(mp4), id: digest(file.size + '|' + mp4.secs + '|' + sum), from: 0, lines: [], cast: [], open: null, result: null, blocks: [], monos: new Map(), lev: new Float32Array(Math.ceil(mp4.secs / STEP)) });
  Object.assign(view, { a: new Float32Array(Math.ceil(mp4.secs * PER)), b: null, total: mp4.secs, head: 0, from: 0, to: 0 }); lifts.clear();
  $('note').textContent = `${file.name}, ${span(mp4.secs)}`;
  const d = new DataView(mp4.video.shape.buffer), wide = d.getUint32(36), high = d.getUint32(40), turned = !d.getInt32(0) && d.getInt32(4), v = $('video');
  v.style.aspectRatio = wide && high ? turned ? `${high}/${wide}` : `${wide}/${high}` : ''; v.muted = false; v.src = S.url;
  document.querySelector(`input[name=part][value=${mp4.secs > 420 ? 'some' : 'all'}]`).checked = true;
  await restore();
  show(S.lines.length ? 'script' : 'ready');
  if (mp4.secs <= 180) (async () => { for (let i = 0; i * 30 < mp4.secs && S.file === file; i++) await block(i); })().catch(e => { if (S.file !== file) return; $('note').className = 'note bad'; $('note').textContent = e instanceof Oops ? e.message : 'Не вдалося прочитати звук цього відео.'; });
}
/* Слухаємо відео шматками по 30 секунд: рівні для доріжки, пошук голосів і стиснений звук для Gemini. Довге відео слухаємо лише там, де треба. */
function block(i) {
  const { blocks, audio, mp4, lev, monos } = S;
  return blocks[i] ||= (async () => {
    const a = i * 30, b = Math.min(mp4.secs, a + 30), r = await dsp.scan(await audio.read(a, b), audio.rate), k = Math.round(a / STEP);
    lev.set(r.lev.subarray(0, Math.max(0, lev.length - k)), k); if (monos.size < 40) monos.set(i, toInt16(r.mono));
    if (S.mp4 !== mp4) return;
    for (let j = 0; j < r.full.length; j++) { const p = Math.floor((k + j) * STEP * PER); if (p < view.a.length) view.a[p] = Math.max(view.a[p], Math.min(1, Math.sqrt(r.full[j] * 5))); }
    paint();
  })().catch(e => { blocks[i] = null; throw e; });
}
async function mono(a, b) {                                    // звук між a і b для Gemini: 16 кГц, один канал
  const out = new Float32Array(Math.round((b - a) * 16000)), { blocks, monos } = S;
  for (let i = Math.floor(a / 30); i * 30 < b; i++) {
    if (!monos.has(i)) { blocks[i] = null; await block(i); }
    const x = monos.get(i), at = Math.round((i * 30 - a) * 16000); if (!x) continue;
    for (let j = Math.max(0, -at), e = Math.min(x.length, out.length - at); j < e; j++) out[at + j] = x[j] / 32767;
    if (monos.size > 30 && (i + 1) * 30 <= b) monos.delete(i);
  }
  return out;
}

const range = () => { const secs = S.mp4.secs; return $('partRow').hidden || document.querySelector('input[name=part]:checked').value === 'all' ? [0, secs] : [Math.min(S.from, Math.max(0, secs - 5)), Math.min(secs, S.from + +$('len').value)]; };
const key = () => $('key').value.trim();
function refresh() {
  const long = !!S.mp4 && S.mp4.secs > 90, some = document.querySelector('input[name=part]:checked').value === 'some';
  $('partRow').hidden = !long; $('partSet').hidden = !some;
  if (S.mp4) {
    const [a, b] = range(); Object.assign(view, S.mode === 'ready' && some && long ? { from: a, to: b } : { from: 0, to: 0 });
    $('partHint').textContent = some ? `Від ${stamp(a)} до ${stamp(b)}. Перемотайте відео на потрібне місце й натисніть «Почати звідси».` : b - a > 900 ? 'Довге відео краще озвучувати частинами: телефон грітиметься, а робота займе години.' : '';
    paint();
  }
  store.set('set', { from: $('from').value, title: $('title').value, len: $('len').value }); store.set('key', $('keep').checked ? key() || null : null);
  if (S.mode === 'script') bar();
}
function fail(what, text) { const e = $(what + 'Err'); e.textContent = text; e.hidden = false; $(what)?.setAttribute('aria-invalid', 'true'); ($(what) || e).focus?.(); e.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' }); }
const fine = (...list) => list.forEach(w => { $(w + 'Err').hidden = true; $(w)?.removeAttribute('aria-invalid'); });

/* ------------------------------------------------------------------ *
 *  Пам'ять: репліки, голоси й готові записи цього відео
 * ------------------------------------------------------------------ */
let later;
function save() {
  clearTimeout(later); const id = S.id;
  later = setTimeout(async () => {
    if (S.id !== id) return;
    await memory.put('projects', id, { v: 1, name: S.file.name, when: Date.now(), manner: S.manner, gain: S.gain, lines: S.lines.map(({ id, start, end, zone, who, src, uk, mood, how, seed }) => ({ id, start, end, zone, who, src, uk, mood, how, seed })), cast: S.cast.map(({ id, name, sample, used, own, level }) => ({ id, name, sample, used, own, level })) });
    const all = await memory.keys('projects'); if (all.length <= 8) return;
    const old = (await Promise.all(all.map(async k => [k, (await memory.get('projects', k))?.when || 0]))).sort((a, b) => a[1] - b[1]).slice(0, all.length - 8);
    for (const [k] of old) { memory.drop('projects', k); for (const t of await memory.keys('takes')) if (String(t).startsWith(k + '/')) memory.drop('takes', t); }
  }, 500);
}
async function restore() {
  const p = await memory.get('projects', S.id); if (!p?.lines?.length) return;
  S.manner = voice.MANNERS[p.manner] ? p.manner : 'clear'; S.gain = p.gain || 0; S.cast = p.cast; S.lines = p.lines; for (const c of S.cast) if (c.sample) c.key = ownKey(c);
  for (const l of S.lines) l.takes = new Map(await memory.get('takes', S.id + '/' + l.id) || []);
  draw(); lane();
}

/* ------------------------------------------------------------------ *
 *  Від відео до реплік
 * ------------------------------------------------------------------ */
function step(name, text = '') {
  let past = true;
  for (const li of $('steps').children) { const now = li.dataset.s === name; if (now) past = false; li.className = now ? 'now' : past ? 'past' : ''; li.lastElementChild.textContent = now ? text : past ? 'готово' : ''; if (now) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); }
}
async function awake(f) { let lock; try { lock = await navigator.wakeLock?.request('screen'); } catch {} const again = () => { if (!document.hidden) navigator.wakeLock?.request('screen').then(l => lock = l, () => {}); }; document.addEventListener('visibilitychange', again); try { return await f(); } finally { document.removeEventListener('visibilitychange', again); lock?.release().catch(() => {}); } }

function pieces(t0, t1, talk) {                                // шматки до 45 секунд, розріз у паузі
  const out = []; let a = t0;
  while (t1 - a > 50) { let cut = a + 45; for (let i = talk.length - 1; i > 0; i--) { const m = (talk[i - 1][1] + talk[i][0]) / 2; if (m < a + 45 && m > a + 12) { cut = m; break; } } out.push([a, cut]); a = cut; }
  out.push([a, t1]); return out;
}
async function listen(byHand) {
  const stopper = S.busy = new AbortController(), { signal } = stopper, [t0, t1] = range(), mp4 = S.mp4; let how = '';
  trail.begin('розпізнавання', () => stopper.abort(new Oops('Телефон почав зависати, тому додаток спинив роботу. Закрийте інші вкладки й програми та спробуйте ще раз.', '', 'sick')));
  $('video').pause(); show('work'); step('prep'); fine('form'); scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
  try {
    await awake(async () => {
      trail.step('звук');
      for (let i = Math.floor(t0 / 30); i * 30 < t1; i++) { await block(i); step('prep', percent(Math.min(1, ((i + 1) * 30 - t0) / (t1 - t0)))); signal.throwIfAborted(); }
      const i0 = Math.round(t0 / STEP), z = i0 * STEP, lev = S.lev.slice(i0, Math.round(t1 / STEP)), talk = segments(lev).map(([a, b]) => [a + z, b + z]);
      let people, lines;
      if (byHand) {
        people = [{ id: 'P1', name: 'Голос 1' }]; lines = [];
        for (const [a, b] of talk) { const n = Math.ceil((b - a) / 7); for (let i = 0; i < n; i++) lines.push({ start: a + (b - a) * i / n, end: a + (b - a) * (i + 1) / n, who: 'P1', src: '', uk: '', mood: 'neutral', how: 'normal' }); }
        if (!lines.length) throw new Oops('У цьому уривку не чути голосу. Виберіть інший.');
      } else {
        const every = Math.max(1, Math.ceil(talk.length / (45 * Math.ceil((t1 - t0) / 280)))); let views = [];
        if (store.get('steady') === 1) { trail.step('кадри'); views = await stills(mp4, talk.filter((_, i) => i % every === 0).map(([a, b]) => (a + b) / 2), signal); signal.throwIfAborted(); }   // лише там, де розпізнавання без кадрів уже пройшло спокійно
        const list = pieces(t0, t1, talk).map(([a, b]) => ({ t0: a, secs: b - a, mono: () => mono(a, b), talk: talk.filter(([x, y]) => y > a && x < b).map(([x, y]) => [Math.max(a, x), Math.min(b, y)]), frames: views.filter(f => f.at >= a && f.at < b) }));
        step('hear'); trail.step('Gemini'); const since = Date.now(), beat = setInterval(() => step('hear', span((Date.now() - since) / 1000)), 1000);
        try { ({ people, lines } = await recognise({ key: key(), parts: list, title: $('title').value.trim(), language: $('from').value, known: S.cast.map(({ id, name }) => ({ id, name })), signal })); } finally { clearInterval(beat); }
        if (!lines.length) throw new Oops('Gemini не почув тут жодної репліки. Виберіть інший уривок або впишіть переклад самі.');
        step('snap'); trail.step('репліки'); await pause(30);
        const said = lines.map(l => [l.start, l.end]);
        lines.forEach((l, i) => { const [a, b] = snap(lev, l.start - z, l.end - z, [(lines[i - 1]?.end ?? t0) - z, (lines[i + 1]?.start ?? t1) - z]); if (b - a > .25) { l.start = a + z; l.end = b + z; } });
        lines.forEach((l, i) => l.said = said[i]); lines.sort((a, b) => a.start - b.start).forEach((l, i) => { const n = lines[i + 1]; if (n && n.who === l.who && n.start < l.end) l.end = Math.max(l.start + .2, n.start - .02); });
        lines.forEach((l, i) => { const [a, b] = l.said, before = Math.max(t0, ...lines.slice(0, i).map(o => o.end)), after = Math.min(t1, ...lines.slice(i + 1).map(o => o.start)); delete l.said;   // старий голос прибираємо з запасом
          l.zone = spread(lev, Math.max(Math.min(before, l.start), Math.min(a, l.start)) - z, Math.min(Math.max(after, l.end), Math.max(b, l.end)) - z, [Math.min(before, l.start) - z, Math.max(after, l.end) - z]).map(x => x + z); });
      }
      if (S.mp4 !== mp4) return;
      S.lines = [...S.lines.filter(l => l.end <= t0 + .01 || l.start >= t1 - .01), ...lines.map(l => ({ id: Math.random().toString(36).slice(2, 9), seed: 1 + Math.floor(Math.random() * 1e6), takes: new Map(), ...l }))].sort((a, b) => a.start - b.start);
      S.cast = [...S.cast, ...people.filter(p => !S.cast.some(x => x.id === p.id))].filter(p => S.lines.some(l => l.who === p.id));
      if (S.monos.size > 20) S.monos.clear(); how = plural(S.lines.length, 'репліка', 'репліки', 'реплік'); if (!byHand && store.get('steady') !== -1) store.set('steady', 1);
      drop(); draw(); lane(); show('script'); save(); $('note').textContent = `${S.file.name}, ${span(mp4.secs)}`;
      $('script').scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
    });
  } catch (e) {
    if (S.mp4 !== mp4) return;
    if (signal.aborted) e = signal.reason; how = e.name === 'AbortError' ? 'Скасовано' : e.message;
    show(S.lines.length ? 'script' : 'ready'); if (e.name === 'AbortError') return;
    console.error(e); const t = e instanceof Oops ? e.message : 'Щось пішло не так. Спробуйте ще раз.';
    if (e.kind === 'key') fail('key', t); else { fail('form', t); if (e.more || !(e instanceof Oops)) $('formErr').append(el('small', { className: 'hint', textContent: ' ' + (e.more || e) })); }
  } finally { journal(trail.end(how)); if (S.busy === stopper) S.busy = null; if (S.mode === 'script') bar(); }
}

/* ------------------------------------------------------------------ *
 *  Голоси й репліки
 * ------------------------------------------------------------------ */
const words = s => s.trim().split(/\s+/).filter(Boolean).length;
const sign = (l, manner = S.manner) => digest([l.uk, l.who, who(l)?.key || '', manner, l.mood, l.how, l.seed].join('|'));
const take = l => l.uk && l.takes.get(sign(l));
const todo = () => S.lines.filter(l => l.uk && !take(l));
function room(l) {                                             // скільки часу є в репліки: до наступної, але не довше ніж на 0,7 с від оригіналу
  const own = l.end - l.start, next = S.lines.find(o => o !== l && o.start > l.start + .15); return clamp(Math.min(next ? next.start - .05 : Infinity, S.mp4.secs - .05) - l.start, Math.min(own, S.mp4.secs - l.start), own + .7);
}
const fast = 1.28, over = l => { const t = take(l); return t ? Math.max(0, t.length / voice.RATE / fast - room(l)) : 0; };
const ownKey = p => { let k = ''; const x = p.sample; for (let i = 0; x && i < x.length; i += Math.max(1, x.length >> 6)) k += x[i] + ','; return digest(k); };

const lifts = new Map(); let held = 0;
/* Вирізати голос із проміжку: cut прибираємо з доріжки, clean чистий голос для зразка */
async function lift(a, b) {
  a = Math.max(0, a); b = Math.min(S.mp4.secs, b);
  const near = S.lines.filter(o => o.end > a - 3.2 && o.start < b + 3.2), k = [a, b, ...near.flatMap(o => [o.start, o.end])].map(x => x.toFixed(2)).join();
  if (lifts.has(k)) return lifts.get(k);
  const r = S.audio.rate, t0 = Math.max(0, a - 3.1), src = await S.audio.read(t0, Math.min(S.mp4.secs, b + 3.1)), at = t => clamp(Math.round((t - t0) * r), 0, src.L.length), from = at(a);
  const x = await dsp.lift(src, r, from, at(b), near.map(o => [at(o.start), at(o.end)])), got = { at: Math.round(t0 * r) + from, cut: toInt16(x.cut), clean: toInt16(x.clean), loud: x.loud, under: x.under };
  lifts.set(k, got); held += got.cut.length; while (held > 1.5e7 && lifts.size > 1) { const [old, v] = lifts.entries().next().value; lifts.delete(old); held -= v.cut.length; }
  return got;
}

/* Зразок голосу: найчистіші репліки цієї людини, разом до 20 секунд */
async function sampleOf(p) {
  if (!p.sample) {
    const mine = S.lines.filter(l => l.who === p.id), alone = mine.filter(l => !S.lines.some(o => o.who !== l.who && o.start < l.end - .05 && o.end > l.start + .05)), pool = (alone.length ? alone : mine).sort((x, y) => (x.how !== 'normal') - (y.how !== 'normal') || (y.end - y.start) - (x.end - x.start)).slice(0, 16), got = []; let sum = 0;
    for (const l of pool) { if (sum > 30) break; const x = await lift(l.start - .04, l.end + .08); got.push({ l, x, clear: x.loud - x.under }); sum += l.end - l.start; }
    got.sort((x, y) => y.clear - x.clear); const best = got[0]?.clear ?? 0, use = []; sum = 0;
    for (const g of got) { if (sum >= 20 || (sum >= 4.5 && g.clear < best - 7)) break; use.push(g); sum += g.l.end - g.l.start; }
    if (!use.length) throw new Oops(`Немає реплік, з яких можна взяти голос: ${p.name}.`);
    use.sort((x, y) => x.l.start - y.l.start); const parts = [];
    for (const { x } of use) { const v = await dsp.trim(await dsp.resample(toFloat(x.clean), S.audio.rate, voice.RATE), voice.RATE), g = 10 ** ((-20 - x.loud) / 20); if (v.length > 2000) parts.push(v.map(s => clamp(s * g, -.98, .98))); }
    if (!parts.length) throw new Oops(`Голос не вдалося почути під музикою: ${p.name}. Додайте свій зразок.`);
    let size = parts.reduce((s, v) => s + v.length + 6600, 6600); const least = 3 * voice.RATE; while (size < least) { for (const v of [...parts]) { if (size >= least) break; parts.push(v); size += v.length + 6600; } }
    const y = new Float32Array(size); let o = 6600; for (const v of parts) { y.set(v, o); o += v.length + 6600; }
    p.sample = toInt16(y); p.used = use.map(g => g.l.id); p.own = false; const lv = use.map(g => g.x.loud).sort((x, y) => x - y); p.level = lv[lv.length >> 1];
    save();
  }
  p.key ||= ownKey(p); p.want ||= await dsp.tone([toFloat(p.sample)], voice.RATE);
  return p.sample;
}

async function speak(l, signal, rush = 1) {
  const p = who(l), id = await voice.addVoice(p.name, toFloat(p.sample)), t = performance.now(), raw = await voice.say({ text: l.uk, id, manner: S.manner, mood: l.mood, how: l.how, secs: Math.min(room(l), l.end - l.start), seed: l.seed, rush }, signal);
  S.pace = S.pace * .7 + .3 * clamp((performance.now() - t) / 1000 / (raw.length / voice.RATE) / (S.manner === 'close' ? 2 : 1), .2, 12);
  return dsp.trim(raw, voice.RATE);
}
async function voiceLine(l, signal) {
  l.trouble = ''; await sampleOf(who(l)); let sig = sign(l), raw = await speak(l, signal);
  if (raw.length < voice.RATE * .12) { l.seed++; sig = sign(l); raw = await speak(l, signal); }
  if (raw.length < voice.RATE * .12) throw new Oops('Рушій повернув тишу. Змініть текст або натисніть «Ще раз».');
  const k = raw.length / voice.RATE / room(l);
  if (k > 1.2 && words(l.uk) > 2 && sig === sign(l)) { const again = await speak(l, signal, Math.min(1.6, k)); if (again.length > voice.RATE * .12 && again.length < raw.length) raw = again; }
  l.takes.set(sig, toInt16(raw)); while (l.takes.size > 4) l.takes.delete(l.takes.keys().next().value);   // текст могли змінити, поки рушій працював: запис лишається за старим
  memory.put('takes', S.id + '/' + l.id, [...l.takes]);
}
/* Де прибираємо старий голос: проміжки озвучених реплік, злиті там, де вони торкаються */
function zones() {
  const out = [];
  for (const l of S.lines) { if (!take(l)) continue; const a = Math.min(l.start, l.zone?.[0] ?? l.start) - .06, b = Math.max(l.end, l.zone?.[1] ?? l.end) + .12, z = out.at(-1); if (z && a < z[1]) z[1] = Math.max(z[1], b); else out.push([a, b]); }
  return out;
}
/* Готовий вигляд репліки у відео: вміщена в час, з тембром і гучністю оригіналу */
async function dress(l) {
  const t = take(l), p = who(l); if (!t) return l.out = null;
  await sampleOf(p);
  const mates = S.lines.filter(o => o.who === l.who && take(o)), k = [sign(l), l.start.toFixed(2), room(l).toFixed(2), S.gain, mates.length].join('|');
  if (l.out?.k === k) return l.out;
  const tk = mates.map(o => sign(o)).join(); if (p.haveKey !== tk) { p.have = mates.reduce((s, o) => s + take(o).length, 0) > voice.RATE * 2.5 ? await dsp.tone(mates.slice(0, 40).map(o => toFloat(take(o))), voice.RATE) : null; p.haveKey = tk; }
  const z = zones().find(z => l.start >= z[0] && l.start < z[1]), old = await lift(z[0], z[1]), r = S.audio.rate, i = Math.max(0, Math.round((l.start - .04) * r) - old.at), was = loud(toFloat(old.clean.subarray(i, i + Math.round((l.end - l.start + .1) * r))), r);
  const base = p.level ?? was, aim = p.own ? (was > -60 ? was : base) : clamp(was, base - 8, base + 8);
  const secs = t.length / voice.RATE, own = l.end - l.start, space = room(l), speed = secs > space ? Math.min(fast, secs / space) : secs < own * .8 ? Math.max(.9, secs / (own * .95)) : 1;
  const pcm = await dsp.dress({ raw: toFloat(t), rate: voice.RATE, out: S.audio.rate, speed, have: p.have, want: p.own ? null : p.want, level: clamp(aim, -45, -9) + S.gain });
  return l.out = { k, pcm: toInt16(pcm) };
}

/* Звук відео з дубляжем між t0 і t1 */
async function mix(t0, t1) {
  const r = S.audio.rate, { L, R } = await S.audio.read(t0, t1), base = Math.round(t0 * r), n = L.length;
  for (const [a, b] of zones()) {
    if (a > t1 || b < t0) continue;
    const { at, cut } = await lift(a, b), f = .035 * r;
    for (let i = Math.max(0, base - at), e = Math.min(cut.length, base + n - at); i < e; i++) { const g = Math.min(1, i / f, (cut.length - i) / f) * cut[i] / 32767, p = at + i - base; L[p] -= g; R[p] -= g; }
  }
  for (const l of S.lines) {
    if (!take(l) || l.start > t1 || l.end + 8 < t0) continue;
    const { pcm } = await dress(l), at = Math.round(l.start * r);
    for (let i = Math.max(0, base - at), e = Math.min(pcm.length, base + n - at); i < e; i++) { const p = at + i - base, v = pcm[i] / 32767; L[p] += v; R[p] += v; }
  }
  for (const c of [L, R]) for (let i = 0; i < n; i++) { const a = Math.abs(c[i]); if (a > .9) c[i] = Math.sign(c[i]) * (.9 + .1 * Math.tanh((a - .9) / .1)); }
  return { L, R };
}

const state = () => digest(S.lines.map(l => take(l) ? [sign(l), l.start, l.end].join() : '').join('|') + S.gain);
async function build(signal, report) {
  const { mp4, audio, file } = S, r = audio.rate, enc = await makeEncoder(r), size = 12, sig = state(); let probe = null, top = -1;
  for (let t = 0; t < mp4.secs; t += size) {
    const { L, R } = await mix(t, Math.min(mp4.secs, t + size)); signal.throwIfAborted();
    for (let i = 0; i + 2 * r <= L.length; i += 2 * r) { let e = 0; for (let j = i; j < i + 2 * r; j += 9) e += L[j] * L[j]; if (e > top) { top = e; probe = { pcm: L.slice(i, i + 2 * r), at: t + i / r }; } }
    await enc.add(L, R); report(Math.min(1, (t + size) / mp4.secs));
  }
  const made = await enc.finish(); if (!probe || !await settle(made, mp4.scale, r, probe.pcm, probe.at)) made.track.edits[0].len = Math.round(made.fed / r * mp4.scale);
  made.track.lang = [...'ukr'].reduce((s, c) => s * 32 + c.charCodeAt(0) - 96, 0);
  const exotic = !/^(avc[13]|hvc1|hev1|dvh[1e]|dvhe|av01|vp0[89]|mp4v)$/.test(mp4.video.codec), name = file.name.replace(/\.[^.]+$/, '') + ' - українською';
  const blob = await buildMp4({ ftyp: exotic ? mp4.ftyp : FTYP, scale: mp4.scale, tracks: [mp4.video, made.track], type: exotic ? 'video/quicktime' : 'video/mp4' });
  signal.throwIfAborted(); drop();
  const sound = await buildMp4({ scale: mp4.scale, tracks: [made.track], type: 'audio/mp4' }), subs = new Blob([S.lines.filter(l => l.uk).map((l, i) => `${i + 1}\n${srt(l.start)} --> ${srt(l.end)}\n${l.uk}\n`).join('\n')], { type: 'application/x-subrip' });
  S.result = { sig, blob, name: name + (exotic ? '.mov' : '.mp4'), url: URL.createObjectURL(blob), sound: URL.createObjectURL(sound), subs: URL.createObjectURL(subs) };
  const put = (id, url, n) => { $(id).href = url; $(id).download = n; };
  put('save', S.result.url, S.result.name); put('saveSound', S.result.sound, name + '.m4a'); put('saveSubs', S.result.subs, name + '.srt');
  const pack = new File([blob], S.result.name, { type: blob.type }); $('share').hidden = !(blob.size < 2e8 && navigator.canShare?.({ files: [pack] })); $('share').onclick = () => navigator.share({ files: [pack] }).catch(() => {});
  const left = S.lines.filter(l => !take(l)).length, late = S.lines.filter(l => over(l) > .15).length;
  $('doneP').textContent = ['Перемикайте «Оригінал» і «Дубляж» над доріжками, щоб порівняти.', left && `${plural(left, 'репліка лишилася', 'репліки лишилися', 'реплік лишилися')} мовою оригіналу.`, late && `${plural(late, 'репліка трохи не вміщається', 'репліки трохи не вміщаються', 'реплік трохи не вміщаються')}: ${late === 1 ? 'її' : 'їх'} позначено нижче.`, enc.kind === 'opus' && 'Цей браузер не вміє AAC, тож старі плеєри можуть мовчати.'].filter(Boolean).join(' ');
  $('done').hidden = $('which').hidden = false; await turn('new'); lane();
}
const srt = s => new Date(Math.round(s * 1000)).toISOString().slice(11, 23).replace('.', ',');
function drop(gone) {
  if (S.result) { for (const u of [S.result.url, S.result.sound, S.result.subs]) URL.revokeObjectURL(u); S.result = null; } $('done').hidden = $('which').hidden = true;
  if (!gone && S.url && $('video').src !== S.url && $('video').src) { const v = $('video'), t = v.currentTime; v.src = S.url; v.onloadedmetadata = () => { v.currentTime = t; v.onloadedmetadata = null; }; }
}

/* ------------------------------------------------------------------ *
 *  Слухати
 * ------------------------------------------------------------------ */
let ctx, node, ends = 0;
const seen = (v, ev, ms = 4000) => new Promise(r => { const t = setTimeout(r, ms); v.addEventListener(ev, () => { clearTimeout(t); r(); }, { once: true }); });
function stop() { ends++; if (node) { try { node.stop(); } catch {} node = null; } const v = $('video'); if (!v.paused) v.pause(); v.muted = false; }
async function turn(what) {                                    // перемкнути звук, не втрачаючи місця
  const v = $('video'), src = what === 'new' && S.result ? S.result.url : S.url, at = v.currentTime, on = !v.paused; const r = document.querySelector(`input[name=hear][value=${what}]`); if (r) r.checked = true;
  if (v.src === src) return; const m = seen(v, 'loadedmetadata'); v.src = src; await m; v.currentTime = at; if (on) v.play().catch(() => {});
}
async function hear(l, what, started) {
  stop(); const me = ends, v = $('video'), a = Math.max(0, l.start - .3); let b = l.end + .3, buf = null;
  ctx ||= new AudioContext(); ctx.resume();
  if (what === 'new') { const { pcm } = await dress(l); b = Math.max(b, l.start + pcm.length / S.audio.rate + .2); b = Math.min(b, S.mp4.secs); const x = await mix(a, b); buf = ctx.createBuffer(2, x.L.length, S.audio.rate); buf.copyToChannel(x.L, 0); buf.copyToChannel(x.R, 1); }
  if (me !== ends) return;
  if (v.src !== S.url) { const m = seen(v, 'loadedmetadata'); v.src = S.url; await m; const w = document.querySelector('input[name=hear][value=was]'); if (w) w.checked = true; }
  v.muted = !!buf; const m = seen(v, 'seeked', 3000); v.currentTime = a; await m; if (me !== ends) return;
  await v.play().catch(() => {}); if (me !== ends) return; started?.();
  if (buf) { node = ctx.createBufferSource(); node.buffer = buf; node.connect(ctx.destination); node.start(0, clamp(v.currentTime - a, 0, buf.duration)); }
  while (me === ends && !v.paused && v.currentTime < b) await pause(40);
  if (me === ends) stop();
}
function hearSample(p) {
  stop(); ctx ||= new AudioContext(); ctx.resume();
  return sampleOf(p).then(s => { const x = toFloat(s), b = ctx.createBuffer(1, x.length, voice.RATE); b.copyToChannel(x, 0); node = ctx.createBufferSource(); node.buffer = b; node.connect(ctx.destination); node.start(); renderCast(); });
}

/* ------------------------------------------------------------------ *
 *  Екран сценарію
 * ------------------------------------------------------------------ */
const color = p => SWATCH[Math.max(0, S.cast.indexOf(p)) % SWATCH.length];
function draw() { renderManner(); renderCast(); renderLines(); $('gain').value = S.gain; }
function renderManner() {
  $('manner').replaceChildren(...Object.entries(voice.MANNERS).map(([k, m]) => el('label', {}, el('input', { type: 'radio', name: 'manner', value: k, className: 'away', checked: k === S.manner }), el('span', { textContent: m.name }))));
  $('mannerHint').textContent = voice.MANNERS[S.manner].about;
}
function renderCast() {
  $('cast').replaceChildren(...S.cast.map(p => {
    const n = S.lines.filter(l => l.who === p.id).length, name = el('input', { type: 'text', value: p.name, autocomplete: 'off', oninput: e => { p.name = e.target.value.trim() || p.name; save(); for (const l of S.lines) if (l.who === p.id) row(l); } }); name.setAttribute('aria-label', 'Ім\'я голосу');
    const li = el('li', {}, el('i', { className: 'dot' }), name, el('button', { type: 'button', className: 'btn', textContent: p.sample ? `Зразок, ${Math.round(p.sample.length / voice.RATE)} с` : 'Зразок', onclick: e => { const b = e.target; b.textContent = 'Збираю…'; hearSample(p).catch(x => { b.textContent = 'Зразок'; trouble(x); }); } }),
      el('button', { type: 'button', className: 'link', textContent: p.own ? 'Свій зразок. Повернути голос із відео' : 'Взяти голос з іншого файлу', onclick: () => { if (p.own) { forget(p); renderCast(); renderLines(); bar(); save(); } else { $('ownFile').onchange = e => ownSample(p, e.target.files[0]); $('ownFile').value = ''; $('ownFile').click(); } } }));
    li.style.setProperty('--c', color(p)); li.title = plural(n, 'репліка', 'репліки', 'реплік'); return li;
  }));
}
const forget = p => { p.sample = p.key = p.want = p.haveKey = p.level = null; p.used = []; p.own = false; };
async function ownSample(p, file) {
  if (!file) return;
  try {
    const b = await new OfflineAudioContext(1, 1, voice.RATE).decodeAudioData(await file.arrayBuffer()), n = Math.min(b.length, 40 * voice.RATE), x = new Float32Array(n);
    for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) x[i] += d[i] / b.numberOfChannels; }
    const y = await dsp.trim(x, voice.RATE); if (y.length < 1.5 * voice.RATE) throw new Oops('У цьому файлі замало голосу. Потрібно хоча б 5 секунд.');
    const lv = p.level; forget(p); p.sample = toInt16(y.subarray(0, 28 * voice.RATE)); p.own = true; p.level = lv; await sampleOf(p); renderCast(); renderLines(); bar(); save();
  } catch (e) { trouble(e instanceof Oops ? e : new Oops('Не вдалося прочитати цей файл. Потрібен запис голосу без музики: MP3, M4A або WAV.', String(e))); }
}

function status(l) {
  if (l.busy) return ['озвучую…', ''];
  if (l.trouble) return ['не вийшло', 'bad'];
  if (!l.uk) return ['', ''];
  if (!take(l)) return ['', ''];
  const x = over(l); return x > .15 ? [`довга на ${comma(x)} с`, 'bad'] : ['готово', 'ok'];
}
function row(l) {
  if (!l.dom) return; const [text, cls] = status(l), p = who(l), h = l.dom.firstElementChild;
  l.dom.style.setProperty('--c', color(p)); h.querySelector('.name').textContent = p.name; const em = h.querySelector('em'); em.textContent = text; em.className = cls;
  const uk = h.querySelector('.uk'); uk.textContent = l.uk || (l.src ? `Немає перекладу: ${l.src}` : 'Торкніться й впишіть переклад'); uk.classList.toggle('none', !l.uk);
  if (S.open === l && l.dom.children[1]) meter(l);
}
function renderLines() {
  $('linesT').textContent = plural(S.lines.length, 'репліка', 'репліки', 'реплік'); marked = null; S.open = null;
  $('lines').replaceChildren(...S.lines.map(l => {
    const t = el('time', { textContent: stamp(l.start), datetime: `PT${l.start.toFixed(1)}S` });
    const head = el('button', { type: 'button', className: 'line-head', 'aria-expanded': 'false', onclick: () => toggle(l) }, t, el('span', { className: 'who' }, el('i', { className: 'dot' }), el('span', { className: 'name' }), el('em')), el('span', { className: 'uk' }));
    l.dom = el('li', { className: 'line' }, head); row(l); return l.dom;
  }));
}
function toggle(l, focus) {
  const was = S.open; if (was) { was.dom.children[1]?.remove(); was.dom.firstElementChild.setAttribute('aria-expanded', 'false'); S.open = null; }
  if (was === l) return;
  S.open = l; l.dom.firstElementChild.setAttribute('aria-expanded', 'true'); l.dom.append(editor(l)); grow(l.dom.querySelector('textarea')); meter(l);
  if ($('video').paused && !S.busy) $('video').currentTime = l.start;
  if (focus || !l.uk) l.dom.querySelector('textarea').focus();
}
const grow = t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 3 + 'px'; };
const choice = (label, map, value, set) => { const s = el('select', { onchange: e => set(e.target.value) }, ...map.map(([k, v]) => el('option', { value: k, textContent: v, selected: k === value }))); s.setAttribute('aria-label', label); return s; };
function editor(l) {
  const touch = () => { l.trouble = ''; row(l); meter(l); bar(); save(); };
  const text = el('textarea', { value: l.uk, rows: 1, placeholder: 'Що сказати українською', oninput: e => { l.uk = e.target.value.replace(/\s+/g, ' ').trim(); grow(e.target); touch(); }, onblur: e => { const t = ended(tidy(e.target.value)); if (t !== l.uk) { l.uk = t; touch(); } e.target.value = t; grow(e.target); } }); text.setAttribute('aria-label', 'Українська репліка'); text.lang = 'uk';
  const again = el('button', { type: 'button', className: 'btn', textContent: take(l) ? 'Ще раз' : 'Озвучити', onclick: () => { if (take(l)) l.seed++; run([l], true); } });
  return el('div', { className: 'line-body' }, l.src ? el('p', { className: 'src', textContent: l.src, lang: { Japanese: 'ja', English: 'en', Korean: 'ko', Chinese: 'zh' }[$('from').value] || '' }) : null, text,
    el('div', { className: 'fit', data: { fit: '' } }, el('i'), el('i'), el('p', { className: 'hint' })),
    el('div', { className: 'trio' }, el('button', { type: 'button', className: 'btn', textContent: 'Оригінал', onclick: () => hear(l, 'was').catch(trouble) }), el('button', { type: 'button', className: 'btn', textContent: 'Дубляж', data: { dub: '' }, onclick: () => hear(l, 'new').catch(trouble) }), again),
    el('div', { className: 'trio' }, choice('Хто говорить', [...S.cast.map(p => [p.id, p.name]), ['+', 'Новий голос']], l.who, v => assign(l, v)), choice('Настрій', Object.entries(MOODS), l.mood, v => { l.mood = v; touch(); }), choice('Як сказано', Object.entries(HOWS), l.how, v => { l.how = v; touch(); })),
    el('div', { className: 'duo' }, el('button', { type: 'button', className: 'btn', textContent: 'Скоротити', data: { cut: '' }, onclick: () => tighten([l]) }), el('button', { type: 'button', className: 'btn', textContent: 'Прибрати', onclick: () => { S.lines.splice(S.lines.indexOf(l), 1); memory.drop('takes', S.id + '/' + l.id); renderLines(); renderCast(); lane(); bar(); save(); } })));
}
function meter(l) {                                            // дві смужки: скільки звучав оригінал і скільки займе дубляж
  const box = l.dom.querySelector('[data-fit]'); if (!box) return; const [a, b, p] = box.children, own = l.end - l.start, t = take(l), space = room(l), secs = t ? Math.max(Math.min(t.length / voice.RATE, space), t.length / voice.RATE / fast) : 0, max = Math.max(own, secs, space);
  a.style.width = own / max * 100 + '%'; b.hidden = !t; b.style.width = secs / max * 100 + '%'; b.className = over(l) > .15 ? 'long' : ''; b.style.setProperty('--ok', space / Math.max(.01, secs) * 100 + '%');
  p.textContent = l.trouble || (t ? over(l) > .15 ? `Не вміщається на ${comma(over(l))} с. Скоротіть текст.` : `Оригінал ${comma(own)} с, дубляж ${comma(secs)} с` : `Оригінал ${comma(own)} с`); p.className = l.trouble ? 'err' : 'hint';
  l.dom.querySelector('[data-dub]').disabled = !t; const cut = l.dom.querySelector('[data-cut]'); cut.disabled = !key() || words(l.uk) < 3; cut.parentElement.previousElementSibling.previousElementSibling.lastElementChild.textContent = t ? 'Ще раз' : 'Озвучити';
}
function assign(l, id) {
  if (id === '+') { id = 'V' + Date.now().toString(36); S.cast.push({ id, name: `Голос ${S.cast.length + 1}` }); }
  for (const p of S.cast) if (!p.own && (p.used?.includes(l.id) || p.id === id && !p.sample)) forget(p);
  l.who = id; S.cast = S.cast.filter(p => S.lines.some(x => x.who === p.id)); renderCast(); S.lines.forEach(row); const o = S.open; if (o) { toggle(o); toggle(o); } lane(); bar(); save();
}
async function tighten(list) {
  await work(async signal => { bar('Скорочую текст', null); const r = await shorten({ key: key(), signal, lines: list.map(l => ({ src: l.src, uk: l.uk, max: Math.max(6, Math.floor(l.uk.length * (take(l) ? Math.min(.9, room(l) * 1.1 / (take(l).length / voice.RATE)) : .75))) })) }); list.forEach((l, i) => { l.uk = r[i]; row(l); }); if (list.includes(S.open)) { const o = S.open; toggle(o); toggle(o); } save(); }, 'скорочення');
}

/* ------------------------------------------------------------------ *
 *  Головна кнопка внизу: завжди наступний крок
 * ------------------------------------------------------------------ */
function bar(text, part, more) {
  const busy = !!S.busy, act = $('act'), g = $('barGauge');
  if (busy) { if (text !== undefined) { $('barText').textContent = text; g.hidden = part == null; g.firstElementChild.style.width = portion(part); } act.textContent = 'Спинити'; act.onclick = () => S.busy?.abort(new DOMException('', 'AbortError')); act.className = 'btn'; }
  else {
    const list = todo(), secs = list.reduce((s, l) => s + (l.end - l.start), 0) * S.pace * (S.manner === 'close' ? 2 : 1); g.hidden = true; act.className = 'btn main';
    const ready = S.lines.some(take), fresh = S.result?.sig === state(); $('doneT').textContent = fresh ? 'Відео готове' : 'Попередня версія відео';
    if (S.fallen) { $('barText').textContent = ''; act.textContent = 'Відкрити знову'; act.onclick = () => location.reload(); }
    else if (list.length) { $('barText').textContent = `${plural(list.length, 'репліка', 'репліки', 'реплік')}, десь ${span(secs + 3)}`; act.textContent = 'Озвучити'; act.onclick = () => run(list); }
    else if (ready && !fresh) { $('barText').textContent = 'Усе озвучено'; act.textContent = 'Зібрати відео'; act.onclick = () => run([]); }
    else if (fresh) { $('barText').textContent = 'Відео готове'; act.textContent = 'Зберегти'; act.onclick = () => $('save').click(); }
    else { $('barText').textContent = 'Впишіть переклад хоча б однієї репліки'; act.textContent = 'Озвучити'; act.onclick = () => S.lines[0] && toggle(S.lines[0], true); }
  }
  for (const id of ['trial', 'gain', 'addLine']) $(id).disabled = busy; for (const i of $('manner').querySelectorAll('input')) i.disabled = busy;
}
function trouble(e) {
  if (e?.name === 'AbortError') return; console.error(e); S.fallen = e?.kind === 'dead';
  $('barErr').replaceChildren(e instanceof Oops ? e.message : 'Щось пішло не так. Спробуйте ще раз.', el('small', { textContent: e instanceof Oops ? e.more : String(e?.message || e) })); $('barErr').hidden = false;
}
async function work(f, job = 'озвучення') {                                       // одна робота за раз, екран не гасне
  if (S.busy) return; const me = S.busy = new AbortController(), id = S.id; $('barErr').hidden = true; stop(); bar('', null); let how = ''; trail.begin(job);
  try { return await awake(() => f(me.signal)); } catch (e) { how = me.signal.aborted ? 'Скасовано' : `${e.message} ${e.more || ''}`.trim(); if (S.id === id && !me.signal.aborted) trouble(e); }
  finally { journal(trail.end(how)); if (S.busy === me) S.busy = null; if (S.id === id) { for (const l of S.lines) if (l.busy) { l.busy = false; row(l); } bar(); } }
}
const mb = b => b > 1e9 ? comma(b / 1e9) + ' ГБ' : Math.round(b / 1e6) + ' МБ';
async function wake(signal) {                                  // рушій: завантажити або дістати з пам'яті
  if (voice.isReady()) return;
  await trail.step('рушій'); const had = await voice.saved(); let last = 0;
  await Promise.race([voice.load(p => { if (S.busy?.signal === signal && performance.now() - last > 200) { last = performance.now(); bar(p.loaded >= p.total * .999 ? 'Готую рушій, ще пів хвилини' : `${had ? 'Відкриваю рушій' : 'Завантажую рушій'}: ${mb(p.loaded)} з ${mb(p.total)}`, p.loaded / p.total); } gauge(p, had); }), new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason), { once: true }))]);
}
voice.onextra(p => { if (S.busy) bar(`Довантажую: ${mb(p.loaded)} з ${mb(p.total)}`, p.loaded / p.total); });

const run = (list, only) => work(async signal => {
  await wake(signal);
  const all = list.reduce((s, l) => s + l.end - l.start, 0); let gone = 0;
  for (const [i, l] of list.entries()) {
    const left = (all - gone) * S.pace * (S.manner === 'close' ? 2 : 1); bar(list.length > 1 ? `Репліка ${i + 1} з ${list.length}, ще ${span(left)}` : 'Озвучую репліку', list.length > 1 ? gone / all : null);
    l.busy = true; row(l); trail.step(`репліка ${i + 1}`); await pause(i ? 300 : 30);   // перепочинок, щоб телефон устигав відповідати на дотики
    try { await voiceLine(l, signal); } catch (e) { l.busy = false; if (signal.aborted || ['dead', 'gpu', 'net'].includes(e.kind) || /lost|memory/i.test(e.more || e)) { row(l); throw e; } l.trouble = e instanceof Oops ? `${e.message} ${e.more}` : 'Не вийшло. Натисніть «Ще раз».'; console.error(e); }
    l.busy = false; gone += l.end - l.start; row(l); lane(); signal.throwIfAborted();
  }
  if (only) { if (!list[0].trouble) { bar('Зараз зазвучить', null); await new Promise(yes => hear(list[0], 'new', yes).catch(trouble).finally(yes)); } return; }
  if (!S.lines.some(take)) throw new Oops('Жодна репліка не озвучилася.', S.lines.find(l => l.trouble)?.trouble || '');
  bar('Збираю відео', 0); trail.step('збирання'); await build(signal, p => bar(`Збираю відео: ${percent(p)}`, p));
  $('done').scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
});
function trial() {                                             // проба: одна зручна репліка обраним голосом
  const good = l => l.uk && l.how === 'normal' && l.end - l.start > 1.4 && l.end - l.start < 6 && words(l.uk) > 2, l = S.open?.uk ? S.open : S.lines.filter(good).sort((a, b) => (b.takes.size > 0) - (a.takes.size > 0))[0] || S.lines.find(x => x.uk);
  if (!l) return trouble(new Oops('Спершу впишіть переклад хоча б однієї репліки.'));
  if (take(l)) hear(l, 'new').catch(trouble); else run([l], true);
}

/* ------------------------------------------------------------------ *
 *  Рушій у налаштуваннях
 * ------------------------------------------------------------------ */
function gauge(p, had) { $('engineBar').hidden = false; $('engineBar').firstElementChild.style.width = portion(p.loaded / p.total); $('engine').textContent = p.loaded >= p.total * .999 ? 'Готую…' : had ? percent(p.loaded / p.total) : `${mb(p.loaded)} з ${mb(p.total)}`; }
async function engineRow() {
  const ok = voice.isReady(), had = await voice.saved(); $('engineBar').hidden = true; $('engine').disabled = ok || had; $('engine').textContent = ok || had ? 'Завантажено' : 'Завантажити, 1 ГБ';
  $('engineHint').textContent = ok || had ? 'Голос створює сам телефон.' : 'Один раз, краще через Wi-Fi. Далі голос створює сам телефон.'; $('engineHint').className = 'hint full';
}
$('engine').onclick = async () => {
  $('engine').disabled = true;
  try { await awake(() => voice.download(p => gauge(p, false))); await engineRow(); }
  catch (e) { await engineRow(); $('engineHint').textContent = e instanceof Oops ? e.message : 'Рушій не завантажився. Спробуйте ще раз.'; $('engineHint').className = 'err full'; if (e.more) $('engineHint').append(el('small', { className: 'hint', textContent: ' ' + e.more })); }
};

/* ---- події ---- */
{
  const s = store.get('set', {}), k = store.get('key', ''); if (s.from) $('from').value = s.from; if (!$('from').value) $('from').value = 'Japanese'; $('title').value = s.title || ''; if (s.len) $('len').value = s.len; if (k) { $('key').value = k; $('keep').checked = true; }
}
$('swap').onclick = () => $('file').click();
$('file').onchange = e => { choose(e.target.files[0]); e.target.value = ''; };
document.ondragover = e => e.preventDefault(); document.ondrop = e => { e.preventDefault(); if (S.mode !== 'work') choose(e.dataTransfer.files[0]); };
$('form').oninput = () => { fine('key', 'consent', 'form'); refresh(); };
$('fromHere').onclick = () => { S.from = Math.floor($('video').currentTime); refresh(); };
const begin = byHand => {
  if (!S.file) { $('note').className = 'note bad'; $('note').textContent = 'Спершу виберіть відео.'; $('main').scrollIntoView(); $('file').focus(); return; }
  if (!byHand && !key()) return fail('key', 'Вставте ключ Gemini або впишіть переклад самі.');
  if (!byHand && /[^\x21-\x7e]/.test(key())) return fail('key', 'У ключі зайві символи. Скопіюйте його ще раз.');
  if (!$('consent').checked) return fail('consent', 'Без дозволу клонувати голос не можна. Поставте позначку, якщо він є.');
  listen(byHand);
};
$('form').onsubmit = e => { e.preventDefault(); begin(false); };
$('byHand').onclick = () => begin(true);
$('cancel').onclick = () => S.busy?.abort(new DOMException('', 'AbortError'));
$('manner').onchange = e => { S.manner = e.target.value; $('mannerHint').textContent = voice.MANNERS[S.manner].about; S.lines.forEach(row); lane(); bar(); save(); };
$('trial').onclick = trial;
$('gain').onchange = e => { S.gain = +e.target.value; bar(); save(); };
$('which').onchange = e => { stop(); turn(e.target.value); };
$('addLine').onclick = () => {
  const t = $('video').currentTime, n = S.lines.find(l => l.start > t + .1), l = { id: Math.random().toString(36).slice(2, 9), seed: 1, takes: new Map(), start: t, end: Math.min(S.mp4.secs, t + 2, n ? Math.max(t + .5, n.start - .05) : Infinity), who: (S.lines.findLast(x => x.start <= t) || S.lines[0])?.who || S.cast[0]?.id, src: '', uk: '', mood: 'neutral', how: 'normal' };
  if (!l.who) { S.cast.push({ id: 'P1', name: 'Голос 1' }); l.who = 'P1'; }
  S.lines.push(l); S.lines.sort((a, b) => a.start - b.start); renderLines(); renderCast(); toggle(l, true); l.dom.scrollIntoView({ block: 'center' }); save();
};
addEventListener('beforeunload', e => { if (S.busy && S.mode === 'script') e.preventDefault(); });
let prompt; addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; $('install').hidden = false; }); $('install').onclick = async () => { prompt?.prompt(); await prompt?.userChoice; $('install').hidden = true; }; addEventListener('appinstalled', () => $('install').hidden = true);
if ('serviceWorker' in navigator && isSecureContext) {
  const old = navigator.serviceWorker.controller;              // з'явилася нова версія: відкриваємо її одразу, якщо людина ще нічого не почала
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (old && !S.file && !S.busy && $('engineBar').hidden && (!key() || $('keep').checked)) location.reload(); });
  navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
}
show('empty'); engineRow();
memory.get('files', 'last').then(f => { if (!f?.file || S.file) return; $('resume').hidden = false; $('resume').textContent = `Продовжити: ${f.name}`; $('resume').onclick = () => choose(f.file, true); });
if (new URLSearchParams(location.search).has('shared')) {      // відео прийшло через «Поділитися» з галереї
  history.replaceState(null, '', location.pathname);
  caches.open('shared').then(async c => { const r = await c.match('video'); if (!r) return; const b = await r.blob(); c.delete('video'); choose(new File([b], decodeURIComponent(r.headers.get('x-name') || 'відео.mp4'), { type: b.type })); }).catch(() => {});
}
{ const bad = voice.glance(); if (bad) { $('engine').disabled = true; $('engineHint').textContent = bad; $('engineHint').className = 'err full'; } }
/* Журнал останньої роботи. Якщо її обірвало, кажемо про це одразу */
function journal(l) { if (!l) return; $('trail').hidden = false; $('trailText').textContent = trail.tell(l); }
trail.last().then(l => { if (!l) return; journal(l); if (!l.open) return; if (l.steps.at(-1)?.name === 'кадри') store.set('steady', -1); if (!S.file) { $('broke').textContent = `Минулого разу роботу обірвало. ${trail.tell(l)}`; $('broke').hidden = false; } });
