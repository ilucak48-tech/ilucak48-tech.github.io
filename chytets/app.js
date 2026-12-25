// Читець: текст, фото або знімок екрана → фрази з ремарками → вибраний і відкалібрований голос
import { $, Oops, clamp, comma, digest, memory, pause, percent, plural, portion, span, stamp, store, toFloat, toInt16 } from './util.js';
import * as motor from './motor.js';
import * as trail from './trail.js';
import { dsp } from './dsp-client.js';
import { loud } from './dsp.js';
import { phrases, spell, bare, clean } from './say.js';
import { plan, pair, order, about, heat, MOODS, HOWS, LEVEL, LINES, START } from './tone.js';
import { direct, look, open, ours } from './scene.js';
import * as record from './record.js';
import { makeEncoder, settle } from './audio.js';
import { buildMp4 } from './mp4.js';

const R = motor.RATE, S = { mode: 'write', lines: [], pics: [], at: 0, voices: [], voice: null, play: null, paused: false, title: '', pace: 2 };
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const el = (tag, set = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(set)) if (k === 'data') Object.assign(e.dataset, v); else if (k.startsWith('aria') || k === 'lang' || k === 'role') e.setAttribute(k, v); else e[k] = v; e.append(...kids.filter(x => x != null)); return e; };
const pen = (id, p) => $(id).style.setProperty('--p', portion(p));
const mb = b => b > 1e9 ? comma(b / 1e9) + ' ГБ' : Math.round(b / 1e6) + ' МБ';

/* Ключ Gemini спільний із «Дубляжем»: обидва додатки живуть на одному сайті */
const key = () => $('key').value.trim();
const keep = () => { try { key() ? localStorage.setItem('dub.key', JSON.stringify(key())) : localStorage.removeItem('dub.key'); } catch {} };
try { $('key').value = JSON.parse(localStorage.getItem('dub.key')) || ''; } catch {}
const badKey = () => !key() ? 'Вставте ключ Gemini.' : /[^\x21-\x7e]/.test(key()) ? 'У ключі зайві символи. Скопіюйте його ще раз.' : '';

function oops(id, e) {                                         // помилка людськими словами
  if (e?.name === 'AbortError') return; const box = $(id); if (!(e instanceof Oops)) console.error(e);
  box.replaceChildren(e instanceof Oops ? e.message : 'Щось пішло не так. Спробуйте ще раз.', ...(e.more || !(e instanceof Oops) ? [el('small', { textContent: e.more || String(e?.message || e) })] : [])); box.hidden = false; box.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
}
const fine = (...ids) => ids.forEach(i => { $(i).hidden = true; });
async function awake(f) { let lock; try { lock = await navigator.wakeLock?.request('screen'); } catch {} const again = () => { if (!document.hidden) navigator.wakeLock?.request('screen').then(l => lock = l, () => {}); }; document.addEventListener('visibilitychange', again); try { return await f(); } finally { document.removeEventListener('visibilitychange', again); lock?.release().catch(() => {}); } }
function journal(l) { if (!l) return; $('trail').hidden = false; $('trailText').textContent = trail.tell(l); }

/* ------------------------------------------------------------------ *
 *  Екрани. Кнопка «Назад» на телефоні веде до попереднього, а не закриває додаток
 * ------------------------------------------------------------------ */
const SCREENS = ['write', 'score', 'voice', 'tuning'];
function show(mode, back) {
  const deep = history.state?.depth || 0; if (!back && mode === 'write' && deep) return history.go(-deep); if (mode === S.mode && !back) return; if (S.mode === 'tuning' && mode !== 'tuning') T.stop?.(); if (S.mode === 'voice' && mode !== 'voice') { stopRec(); hush(); }
  if (mode !== 'score') halt();
  S.mode = mode; $('main').dataset.mode = mode; for (const s of SCREENS) $(s).hidden = s !== mode; $('bar').hidden = mode !== 'score';
  if (!back) history.pushState({ mode, depth: deep + 1 }, '');
  (mode === 'voice' ? $('keyHome') : $('keySlot')).append($('keyRow')); scrollTo(0, 0); refresh();
}
const leave = () => new Promise(yes => { addEventListener('popstate', () => setTimeout(yes), { once: true }); history.back(); });
addEventListener('popstate', e => { const m = e.state?.mode || 'write'; show(m === 'tuning' || (m === 'score' && !S.lines.length) ? 'write' : m, true); });
for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => show(b.dataset.go);

function refresh() {
  const v = S.voice, many = S.voices.length > 1, scene = style() === 'scene', pics = S.pics.length > 0, need = scene || pics;
  $('lead').hidden = !!v; $('toVoice').textContent = many ? 'Голоси' : v ? `Голос: ${v.name}` : 'Голос'; $('whoRow').hidden = !many; roster();
  $('styleHint').textContent = scene ? 'Gemini підкаже, де сердито, а де пошепки. Для цього текст прочитає Google.' : pics ? 'Без ремарок. Знімок усе одно розпізнає Google.' : 'Без ремарок. Текст лишається в телефоні.';
  $('keyRow').hidden = S.mode === 'write' && !$('writeErr').dataset.key && !(need && !key());
  $('go').textContent = v ? 'Читати' : 'Спершу голос';
  const more = v && todo(v)?.length || 0; $('tune').disabled = $('tuneFresh').disabled = !v || !!T.on; $('tune').textContent = more ? 'Продовжити' : v?.tuned ? 'Відкалібрувати знову' : 'Почати'; $('tune').classList.toggle('main', !v?.tuned); $('tuneFresh').hidden = !more; $('toText').hidden = !v?.tuned;
  $('tuned').hidden = !v?.tuned && !more; $('tuned').textContent = v ? `Зараз: ${about(v.cal)}.${more ? ` Лишилося порівняти: ${plural(more, 'пара', 'пари', 'пар')}.` : ''}` : '';
  $('tuneH').textContent = many ? `Калібрування: ${v.name}` : 'Калібрування';
}
const style = () => document.querySelector('input[name=style]:checked').value;

/* ------------------------------------------------------------------ *
 *  Що читати
 * ------------------------------------------------------------------ */
let drafting; const draft = () => { clearTimeout(drafting); drafting = setTimeout(() => memory.put('files', 'draft', $('text').value.slice(0, 4e5)), 400); };
$('text').oninput = () => { fine('writeErr'); draft(); };
$('style').onchange = () => { store.set('style', style()); fine('writeErr'); refresh(); };
$('key').oninput = () => { keep(); fine('writeErr'); delete $('writeErr').dataset.key; };
function shots() {
  $('shots').hidden = !S.pics.length;
  $('shots').replaceChildren(...S.pics.map(p => el('li', {}, p.url ? el('img', { src: p.url, alt: p.name }) : el('span', { textContent: p.name.slice(-22) }), el('button', { type: 'button', textContent: 'Зняти', onclick: () => { S.pics.splice(S.pics.indexOf(p), 1); if (p.url) URL.revokeObjectURL(p.url); shots(); } })))); refresh();
}
const spoken = f => /^(audio|video)\/|^application\/ogg/.test(f.type) || /\.(og[ga]|opus|m4a|aac|mp3|wav|amr|mp4|mov|3gp)$/i.test(f.name);
async function take(files) {
  fine('writeErr'); const talk = files.find(spoken); if (talk) { show('voice'); return hearFile(talk); }   // запис голосу: це новий зразок, а не текст
  for (const f of files) try {
    const got = await open(f); if (got.text != null) { if (!/[\p{L}\p{N}]/u.test(got.text)) throw new Oops('У цьому файлі немає тексту.'); $('text').value = [$('text').value.trim(), got.text].filter(Boolean).join('\n\n'); draft(); }
    else S.pics.push({ name: f.name || 'знімок', url: /^image\//.test(got.pics[0].mimeType) ? URL.createObjectURL(f) : '', parts: got.pics });
  } catch (e) { oops('writeErr', e instanceof Oops ? e : new Oops('Не вдалося прочитати цей файл. Скопіюйте його в пам\'ять телефона й виберіть ще раз.', String(e))); }
  shots();
}
for (const id of ['photo', 'doc']) $(id).onchange = async e => { const f = [...e.target.files]; await take(f); e.target.value = ''; };
$('paste').onclick = async () => {
  fine('writeErr'); try { const items = await navigator.clipboard.read?.().catch(() => null) || []; for (const i of items) { const t = i.types.find(t => t.startsWith('image/')); if (t) return take([new File([await i.getType(t)], 'з буфера', { type: t })]); } const t = await navigator.clipboard.readText(); if (!t.trim()) throw 0; $('text').value = [$('text').value.trim(), t].filter(Boolean).join('\n\n'); draft(); $('text').scrollTop = 1e6; }
  catch { oops('writeErr', new Oops('Не вдалося вставити. Торкніться поля для тексту, затримайте палець і виберіть «Вставити».')); $('text').focus(); }
};
$('text').addEventListener('paste', e => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); take(f); } });
document.ondragover = e => e.preventDefault(); document.ondrop = e => { e.preventDefault(); if (S.mode === 'write') take([...e.dataTransfer.files]); };

async function begin() {
  fine('writeErr'); delete $('writeErr').dataset.key; if (!S.voice) return show('voice');
  const text = clean($('text').value), pics = S.pics, scene = style() === 'scene', bad = badKey();
  if (!text && !pics.length) { oops('writeErr', new Oops('Немає що читати. Вставте текст або дайте знімок.')); return $('text').focus(); }
  const foreign = text && !ours(text); if (bad && (pics.length || foreign || scene)) { $('writeErr').dataset.key = '1'; refresh(); oops('writeErr', new Oops(pics.length ? `Щоб прочитати знімок, потрібен Gemini. ${bad}` : foreign ? `Текст не українською, його треба перекласти. ${bad}` : `${bad} Або виберіть рівний стиль, він обходиться без Google.`)); return $('key').focus(); }
  halt(); S.lines = phrases(text).map(line); S.scene = scene; S.wait = null; S.at = 0; S.said = '';
  if (pics.length) { S.wait = { parts: pics.flatMap(p => p.parts) }; }
  draw(); show('score'); read(0);
}
$('go').onclick = begin;
const line = (l, i) => ({ text: l.text, para: l.para, say: l.say || '', mood: l.mood || 'neutral', how: l.how || 'normal', seed: 1, ready: !!l.say, i });

/* ------------------------------------------------------------------ *
 *  Партитура на екрані
 * ------------------------------------------------------------------ */
function draw() {
  const box = document.createDocumentFragment(); let p = null;
  S.lines.forEach((l, i) => { l.i = i; if (l.para || !p) box.append(p = el('p')); l.dom = el('span', { className: 'phrase', role: 'button', tabIndex: 0, onclick: () => read(l.i), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); read(l.i); } } }); p.append(l.dom, ' '); });
  $('lines').replaceChildren(box); S.lines.forEach(ink); $('scoreHint').hidden = !S.lines.length;
}
function ink(l) {                                              // ремарка з'являється там, де стиль змінюється
  if (!l?.dom) return; const was = S.lines[l.i - 1], now = [l.mood !== 'neutral' && MOODS[l.mood], l.how !== 'normal' && HOWS[l.how]].filter(Boolean).join(', '), same = was && was.mood === l.mood && was.how === l.how && !l.para, back = was && !now && (was.mood !== 'neutral' || was.how !== 'normal');
  l.dom.replaceChildren(...(now && !same ? [el('em', { textContent: `(${now}) ` })] : back && !l.para ? [el('em', { textContent: '(рівно) ' })] : []), l.text);
  Object.assign(l.dom.dataset, { heat: heat(l), how: l.how }); l.dom.toggleAttribute('data-wait', S.scene && !l.ready); l.dom.toggleAttribute('data-bad', !!l.trouble);
}
function at(i, still) {
  S.lines[S.at]?.dom?.removeAttribute('data-now'); S.at = i; const l = S.lines[i]; if (!l) return; l.dom.dataset.now = ''; pen('pen', S.lines.length > 1 ? i / (S.lines.length - 1) : 1);
  const b = l.dom.getBoundingClientRect(), low = innerHeight - $('bar').offsetHeight - 24; if (!still && (b.top < 70 || b.bottom > low)) scrollBy({ top: b.top - innerHeight * .28, behavior: calm ? 'auto' : 'smooth' });
  if (!$('edit').hidden) form();
}

/* ------------------------------------------------------------------ *
 *  Ремарки: Gemini читає текст шматками, трохи попереду читця
 * ------------------------------------------------------------------ */
const PACK = 24;
async function fromPics() {                                    // фрази зі знімків: ставимо їх перед набраним текстом
  if (!S.wait) return; const w = S.wait;
  w.job ||= (async () => {
    state('Читаю знімок'); trail.step('знімок'); const got = await look({ key: key(), pics: w.parts, signal: w.stop?.signal }); if (S.wait !== w) return;
    S.wait = null; S.lines = [...got.map(line), ...S.lines]; if (!S.scene) for (const l of S.lines.slice(0, got.length)) { l.mood = 'neutral'; l.how = 'normal'; } draw(); at(0, true);
  })().catch(e => { w.job = null; throw e; });
  return w.job;
}
function ready(l) {                                            // дочекатися ремарок для цієї фрази
  if (l.ready) return Promise.resolve(); if (l.asked) return l.asked;
  if (!S.scene && ours(l.text)) { l.say = spell(l.text); l.ready = true; return Promise.resolve(); }
  const from = S.lines.indexOf(l), pack = []; for (let i = from; i < S.lines.length && pack.length < PACK; i++) { const o = S.lines[i]; if (o.ready || o.asked) break; pack.push(o); }
  const job = (async () => {
    let got; try { got = await direct({ key: key(), list: pack.map(o => o.text), before: S.lines.slice(Math.max(0, from - 6), from).map(o => o.text) }); }
    catch (e) { if (pack.some(o => !ours(o.text))) { for (const o of pack) o.asked = null; throw e; } if (S.said !== e.message) { S.said = e.message; oops('barErr', new Oops(`${e.message} Читаю рівно, без ремарок.`, e.more)); } got = pack.map(o => ({ say: spell(o.text), mood: 'neutral', how: 'normal' })); }
    pack.forEach((o, i) => { if (o.ready) return; const g = got[i]; o.asked = null; if (!g) return; Object.assign(o, g); if (!S.scene) { o.mood = 'neutral'; o.how = 'normal'; } o.ready = true; }); pack.forEach(ink); ink(S.lines[from + pack.length]); if (S.lines[S.at] && pack.includes(S.lines[S.at])) at(S.at, true);
    if (!l.ready) throw new Oops('Gemini пропустив цю фразу. Торкніться її ще раз.');
  })();
  for (const o of pack) o.asked = job; job.catch(() => {}); return job;
}

/* ------------------------------------------------------------------ *
 *  Голос: одна черга до рушія, найближча до читця фраза перша
 * ------------------------------------------------------------------ */
const takes = new Map(), want = new Map(); let making = false, heavy = 0;
const voiceKey = v => v.key ||= digest(v.codes ? v.codes.join() : v.sample.filter((_, i) => i % 997 === 0).join());
const rows = v => v.rows || Object.defineProperty(v, 'rows', { value: Array.from({ length: v.codes.length / 10 }, (_, i) => Array.from(v.codes.subarray(i * 10, i * 10 + 10))) }).rows;   // коди точної копії так, як їх чекає рушій; у пам'ять телефона не пишуться
const sign = (o, cal, v) => voiceKey(v) + '.' + digest([o.say, o.mood, o.how, o.seed, JSON.stringify(cal)].join('|'));   // за першою частиною видно, чий це запис
async function wake() {
  if (motor.isReady()) return; trail.step('рушій'); const had = await motor.saved(); let last = 0;
  await motor.load(p => { if (performance.now() - last < 200 && p.loaded < p.total) return; last = performance.now(); const t = p.loaded >= p.total * .999 ? 'Готую голос' : `${had ? 'Відкриваю рушій' : 'Завантажую рушій'}: ${mb(p.loaded)} з ${mb(p.total)}`; S.loading?.(t, p.loaded / p.total); });
}
async function make(o, cal, v, signal) {                       // звук однієї фрази голосом v: 44,1 кГц, рівної гучності
  const sig = sign(o, cal, v); if (takes.has(sig)) return takes.get(sig);
  const old = await memory.get('takes', sig); if (old?.pcm) { takes.set(sig, old.pcm); return old.pcm; }
  await wake(); S.loading?.('', 1); signal?.throwIfAborted(); const who = v.codes ? { codes: rows(v) } : { id: await motor.addVoice(v.name, toFloat(v.sample)) }; let x;
  const t = performance.now(); try { x = await dsp.trim(await motor.speak({ text: o.say, seed: o.seed, sounds: cal.sounds, signal, build: a => plan({ ...a, ...who, mood: o.mood, how: o.how, cal }) }), R, .06, .13); } finally { trail.extra(motor.speak.log); }
  S.pace = S.pace * .6 + .4 * clamp((performance.now() - t) / 1000 / Math.max(.3, x.length / R), .1, 30);
  const g = 10 ** (clamp(-18 + (LEVEL[o.how] || 0) - loud(x, R), -24, 24) / 20); for (let i = 0; i < x.length; i++) { const y = x[i] * g, a = Math.abs(y); x[i] = a > .8 ? Math.sign(y) * (.8 + .18 * Math.tanh((a - .8) / .18)) : y; }
  if (!S.voices.includes(v)) throw new DOMException('', 'AbortError');   // голос тим часом видалили
  const pcm = toInt16(x); takes.set(sig, pcm); while (takes.size > 60) takes.delete(takes.keys().next().value);
  memory.put('takes', sig, { pcm, when: Date.now() }); if ((heavy += pcm.length * 2) > 2e7) { heavy = 0; sweep(); } return pcm;
}
async function sweep() {                                       // не більше ніж 400 записів, найстаріші геть
  const all = await memory.keys('takes'); if (all.length <= 400) return; const w = []; for (const k of all) w.push([k, (await memory.get('takes', k))?.when || 0]); for (const [k] of w.sort((a, b) => a[1] - b[1]).slice(0, all.length - 300)) memory.drop('takes', k);
}
const far = l => { const d = l.i - S.at; return d < 0 ? 1e6 - d : d; };
function voiced(l) {
  const sig = l.ready ? sign(l, S.voice.cal, S.voice) : ''; if (l.job && (!sig || !l.jobSig || l.jobSig === sig)) return l.job;
  l.jobSig = sig; l.trouble = ''; l.job = new Promise((yes, no) => want.set(l, { yes, no })); l.job.catch(() => {}); spin(); return l.job;
}
async function spin() {
  if (making) return; making = true;
  while (want.size) {
    const l = [...want.keys()].sort((a, b) => far(a) - far(b))[0], { yes, no } = want.get(l); want.delete(l); if (S.lines[l.i] !== l) { no(new DOMException('', 'AbortError')); continue; }
    try { await ready(l); const v = S.voice; if (!v) throw new DOMException('', 'AbortError'); l.jobSig = sign(l, v.cal, v); trail.step(`фраза ${l.i + 1}`); const pcm = await make(l, v.cal, v); l.secs = pcm.length / R; yes(pcm); await pause(60); } catch (e) { l.job = null; if (e.name !== 'AbortError') { l.trouble = e.message; ink(l); } no(e); if (['dead', 'gpu'].includes(e.kind)) { for (const [, w] of want) w.no(e); want.clear(); } }
  }
  making = false;
}
const ahead = i => { for (let k = i; k < Math.min(S.lines.length, i + 3); k++) voiced(S.lines[k]); };

/* ------------------------------------------------------------------ *
 *  Читання вголос
 * ------------------------------------------------------------------ */
let ctx, node, quiet;
const REST = { para: .75, end: .38, soft: .2 };
const rest = (l, n) => !n ? 0 : (n.para ? REST.para : /[,;:–—-]["»”)]*$/.test(l.text) ? REST.soft : REST.end) * ({ sad: 1.35, calm: 1.2, angry: .8, scared: .75 }[l.mood] || 1);
function state(t) { $('state').textContent = t; }
function deck() {
  const on = !!S.play, n = S.lines.length, l = S.lines[S.at]; $('play').textContent = on ? S.paused ? 'Далі' : 'Пауза' : S.over ? 'Ще раз' : 'Читати'; $('prev').disabled = !n || S.at === 0; $('next').disabled = !n || S.at >= n - 1; $('play').disabled = !n && !S.wait; $('fix').disabled = $('save').disabled = !n || !!S.saving; if (n && !S.saving) state(`Фраза ${S.at + 1} з ${n}`);
  if (navigator.mediaSession) navigator.mediaSession.playbackState = on && !S.paused ? 'playing' : 'paused';
}
/* Динамік і навушники засинають, коли тихо, і перше слово ковтають, поки прокидаються. Тому після перерви спершу йде третина секунди ледь помітного шуму. */
let heardAt = -9;
function sound(pcm, me, secs = 0) {
  const wake = ctx.currentTime - heardAt > 1.5 ? Math.round(.32 * R) : 0, b = ctx.createBuffer(1, wake + pcm.length + Math.round(secs * R), R), d = b.getChannelData(0); for (let i = 0; i < wake; i++) d[i] = (Math.random() - .5) * 6e-5; d.set(toFloat(pcm), wake);
  return new Promise(yes => { if (S.play !== me) return yes(); const n = node = ctx.createBufferSource(); n.buffer = b; n.connect(ctx.destination); quiet = yes; n.onended = () => { heardAt = ctx.currentTime; yes(); }; n.start(); });
}
function halt() { S.play = null; S.paused = false; if (node) { node.onended = null; try { node.stop(); } catch {} node = null; } quiet?.(); quiet = null; }
/* Звук без дотику дозволено не завжди: тоді чекаємо, доки людина натисне «Далі» */
async function audible(me) { if (ctx.state === 'running') return; await Promise.race([ctx.resume(), pause(500)]); if (ctx.state !== 'running' && S.play === me) { S.paused = true; deck(); state('Натисніть «Далі», щоб увімкнути звук.'); } }
async function read(from, only) {
  halt(); const me = S.play = {}; S.over = false; fine('barErr'); ctx ||= new AudioContext(); if (ctx.state !== 'running') ctx.resume(); if (S.lines.length) at(Math.min(from, S.lines.length - 1)); deck(); trail.begin('читання', null); let how = '';
  S.loading = (t, p) => { if (S.play !== me) return; if (t) { state(t); pen('pen', p); } else if (S.lines.length) { at(S.at, true); deck(); } };
  try {
    await awake(async () => {
      if (S.wait) await fromPics(); if (S.play !== me) return; deck();
      for (let i = from; i < S.lines.length; i++) {
        at(i); deck(); const l = S.lines[i], job = voiced(l), slow = setTimeout(() => { if (S.play === me) state(motor.isReady() ? `Готую фразу ${i + 1} з ${S.lines.length}` : 'Готую голос'); }, 350); if (!only) ahead(i + 1);
        let pcm; try { pcm = await job; } finally { clearTimeout(slow); } if (S.play !== me) return; deck(); ink(l); at(i, true); await audible(me);
        await sound(pcm, me, only ? 0 : rest(l, S.lines[i + 1])); if (S.play !== me) return; if (only) break;
      }
      S.over = !only; how = plural(S.lines.length, 'фраза', 'фрази', 'фраз');
    });
  } catch (e) { how = e.message; if (S.play === me) { oops('barErr', e); if (!S.lines.length) state(''); } }
  finally { if (S.play === me) { S.play = null; S.paused = false; deck(); } if (!S.play || S.play === me) journal(trail.end(how)); }
}
function toggle() {
  if (!S.play) return read(S.over ? 0 : S.at); S.paused = !S.paused; S.paused ? ctx.suspend() : ctx.resume(); deck();
}
$('play').onclick = toggle; $('prev').onclick = () => read(Math.max(0, S.at - 1)); $('next').onclick = () => read(Math.min(S.lines.length - 1, S.at + 1));
if (navigator.mediaSession) for (const [k, f] of [['play', toggle], ['pause', toggle], ['previoustrack', () => $('prev').click()], ['nexttrack', () => $('next').click()]]) try { navigator.mediaSession.setActionHandler(k, f); } catch {}

/* ------------------------------------------------------------------ *
 *  Правка фрази
 * ------------------------------------------------------------------ */
for (const [id, map] of [['fixMood', MOODS], ['fixHow', HOWS]]) $(id).append(...Object.entries(map).map(([k, v]) => el('option', { value: k, textContent: v[0].toUpperCase() + v.slice(1) })));
const grow = t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 3 + 'px'; };
function form() { const l = S.lines[S.at]; if (!l) return; $('fixText').value = bare(l.say || l.text); $('fixMood').value = l.mood; $('fixHow').value = l.how; grow($('fixText')); }
$('fix').onclick = () => { if (S.play && !S.paused) toggle(); $('edit').hidden = false; $('deck').hidden = true; form(); };
const fixed = () => {                                          // що змінила людина; порожнє не беремо
  const l = S.lines[S.at], t = $('fixText').value.replace(/\s+/g, ' ').trim(), touched = t && t !== bare(l.say || l.text); if (touched) { l.text = t; l.say = spell(t); }
  const m = $('fixMood').value, h = $('fixHow').value, any = touched || m !== l.mood || h !== l.how; l.mood = m; l.how = h; l.ready = true; if (any) l.job = null; ink(l); ink(S.lines[l.i + 1]); l.dom.dataset.now = ''; return any;
};
$('fixText').oninput = () => grow($('fixText')); $('fixMood').onchange = $('fixHow').onchange = fixed;
$('fixHear').onclick = () => { const l = S.lines[S.at]; if (!fixed() && l.heard === l.jobSig) { l.seed++; l.job = null; } read(S.at, true).then(() => { l.heard = l.jobSig; }); };   // нічого не змінили й слухають знову: інший варіант
$('fixDone').onclick = () => { fixed(); $('edit').hidden = true; $('deck').hidden = false; deck(); };

/* ------------------------------------------------------------------ *
 *  Зберегти звук
 * ------------------------------------------------------------------ */
$('save').onclick = async () => {
  if (S.saving) return S.saving.abort(); halt(); fine('barErr'); const me = S.saving = new AbortController(), n = S.lines.length; deck(); $('save').disabled = false; $('save').textContent = 'Спинити'; trail.begin('збереження'); let how = '';
  S.loading = (t, p) => { if (t) { state(t); pen('pen', p); } };
  try {
    await awake(async () => {
      const enc = await makeEncoder(R), parts = []; let probe = null, top = -1, at0 = 0;
      for (let i = 0; i < n; i++) {
        at(i); state(`Озвучую ${i + 1} з ${n}`); pen('pen', i / n); ahead(i + 1); const l = S.lines[i], pcm = toFloat(await voiced(l)); me.signal.throwIfAborted();
        const x = new Float32Array(pcm.length + Math.round((rest(l, S.lines[i + 1]) || .3) * R)); x.set(pcm); let e = 0; for (let k = 0; k < Math.min(x.length, 2 * R); k += 9) e += x[k] * x[k]; if (e > top && x.length > R) { top = e; probe = { pcm: x.slice(0, 2 * R), at: at0 / R }; } await enc.add(x, x); at0 += x.length; me.signal.throwIfAborted();
      }
      state('Записую файл'); const made = await enc.finish(); if (!probe || !await settle(made, 1000, R, probe.pcm, probe.at)) made.track.edits[0].len = Math.round(made.fed / R * 1000); made.track.lang = [...'ukr'].reduce((s, c) => s * 32 + c.charCodeAt(0) - 96, 0);
      const name = (S.lines[0].text.replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).slice(0, 5).join(' ') || 'Текст') + ', голос ШІ.m4a', blob = await buildMp4({ scale: 1000, tracks: [made.track], type: 'audio/mp4' }), f = new File([blob], name, { type: 'audio/mp4' });
      me.signal.throwIfAborted(); how = plural(n, 'фраза', 'фрази', 'фраз'); await give(f);
    });
  } catch (e) { how = me.signal.aborted ? 'Скасовано' : e.message; if (!me.signal.aborted) oops('barErr', e); }
  finally { journal(trail.end(how)); S.saving = null; $('save').textContent = 'Зберегти звук'; deck(); if (how && S.lines.length && !me.signal.aborted && $('barErr').hidden) state('Файл готовий. Публікуючи, зазначте, що голос створив ШІ.'); }
};
async function give(f) {                                       // «Поділитися» дає вибрати, куди; де його немає, просто завантажуємо
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [f] })) try { return await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; }
  const a = el('a', { href: URL.createObjectURL(f), download: f.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/* ------------------------------------------------------------------ *
 *  Голоси в пам'яті телефона: у кожного свій зразок і своє калібрування
 * ------------------------------------------------------------------ */
const keepVoice = v => memory.put('files', v.id, v), choose = v => { S.voice = v || null; store.set('who', v?.id); };
async function muster() {
  const old = await memory.get('files', 'voice');               // до «Версії 3» голос був один
  if (old?.sample) { const id = 'voice:' + (old.when || 1); await keepVoice({ ...old, id }); if ((await memory.get('files', id))?.sample) await memory.drop('files', 'voice'); }
  const keys = (await memory.keys('files')).filter(k => /^voice:/.test(k)); S.voices = (await Promise.all(keys.map(k => memory.get('files', k)))).filter(v => v?.sample).sort((a, b) => a.when - b.when);
  choose(S.voices.find(v => v.id === store.get('who')) || S.voices.at(-1));
}
let drawn = '';
function roster() {
  const list = S.voices, now = JSON.stringify(list.map(v => [v.id, v.name, !!v.tuned])); $('voices').hidden = $('addMore').hidden = !list.length; $('sampleH').textContent = list.length > 1 ? 'Голоси' : 'Зразок голосу';
  if (now !== drawn) {
    drawn = now; $('who').replaceChildren(...list.map(v => el('option', { value: v.id, textContent: v.name })));
    $('voices').replaceChildren(...list.map(v => el('div', { className: 'voice' },
      el('label', {}, el('input', { type: 'radio', name: 'voice', value: v.id, className: 'away', onchange: () => { choose(v); refresh(); } }), el('b', { textContent: v.name }), el('small', { textContent: v.cut ? `${v.codes ? 'Точна копія' : 'Зразок'} ${Math.round(v.codes ? v.codes.length / 150 : v.sample.length / R)} с, ${v.tuned ? 'відкалібровано' : 'ще без калібрування'}` : 'Зразок зі старої версії. Видаліть його й візьміть голос ще раз.' })),
      el('div', {}, el('button', { type: 'button', className: 'link', textContent: 'Послухати', onclick: e => audition(v, e.target) }), el('button', { type: 'button', className: 'link', textContent: 'Видалити', onclick: () => dropVoice(v) })))));
  }
  exactRow(); for (const i of $('voices').querySelectorAll('input')) i.checked = i.value === S.voice?.id; $('who').value = S.voice?.id || '';
}
$('who').onchange = () => { choose(S.voices.find(v => v.id === $('who').value)); refresh(); };
/* Проба: кожен голос каже ту саму фразу, щоб їх можна було порівняти */
let trying = null;
function hush() { if (!trying) return; const t = trying; trying = null; t.stop.abort(); halt(); t.b.textContent = 'Послухати'; $('haveNote').hidden = true; }
async function audition(v, b) {
  const again = trying?.v === v; hush(); halt(); fine('haveErr'); if (again) return; ctx ||= new AudioContext(); ctx.resume(); if (rec) stopRec();
  const me = trying = { v, b, stop: new AbortController() }, t0 = Date.now(), say = t => { if (trying === me) { $('haveNote').hidden = false; $('haveNote').textContent = t; } }; b.textContent = 'Спинити';
  let how = v.name, load = 'Готую голос', tick = setInterval(() => say(load || `Готую фразу: ${Math.round((Date.now() - t0) / 1000)} с`), 500); say(load); S.loading = t => { load = t; };
  try {
    if (!motor.isReady() && !await motor.saved()) throw new Oops('Спершу завантажте рушій, це пункт 1.'); if (trying !== me) return; trail.begin('проба голосу');
    const pcm = await awake(() => make({ say: LINES[0].text, mood: 'neutral', how: 'normal', seed: 1 }, v.cal, v, me.stop.signal)); if (trying !== me) return; clearInterval(tick); say(`«${bare(LINES[0].text)}»`); S.play = me; await sound(pcm, me); if (S.play === me) S.play = null;
  } catch (e) { how = e.message; if (trying === me) oops('haveErr', e); }
  finally { clearInterval(tick); if (trying === me) { trying = null; b.textContent = 'Послухати'; $('haveNote').hidden = true; } journal(trail.end(how)); }
}
async function dropVoice(v) {
  if (!confirm(`Видалити голос «${v.name}» і все, що ним озвучено?`)) return; hush(); halt(); fine('haveErr'); const mine = k => k.startsWith(voiceKey(v) + '.') || !k.includes('.');
  S.voices.splice(S.voices.indexOf(v), 1); if (S.voice === v) choose(S.voices.at(-1)); if (!S.voice) S.lines = []; refresh();
  for (const k of [...takes.keys()]) if (mine(k)) takes.delete(k); await memory.drop('files', v.id); for (const k of await memory.keys('takes')) if (mine(k)) memory.drop('takes', k);
}

/* ------------------------------------------------------------------ *
 *  Точна копія: велика модель один раз уважно слухає зразок, і голос стає в список поруч зі звичайним
 * ------------------------------------------------------------------ */
let exacting = null;
async function exactRow() {
  const v = S.voice, had = await motor.exactly.saved(), copy = v && (v.codes ? v : S.voices.find(x => x.from === v.id)); $('exactStep').hidden = !!motor.glance(); if (exacting) return;
  $('exactHint').textContent = !v ? had ? 'Уже завантажено. Тепер збережіть голос у пункті 2.' : 'Один раз треба завантажити ще 2,8 ГБ, краще через Wi-Fi. Можна почати вже зараз, а голос зберегти тим часом.' : copy ? `Готова: «${copy.name}». Натисніть «Послухати» біля неї та біля звичайної й порівняйте.` : had ? 'Телефон уважно послухає зразок. Це кілька хвилин, і екран може підгальмовувати.' : 'Один раз треба завантажити ще 2,8 ГБ, краще через Wi-Fi. Тоді телефон кілька хвилин слухатиме зразок.';
  $('exact').hidden = !!copy || (!v && had); $('exact').textContent = !v ? 'Завантажити 2,8 ГБ' : had ? `Зробити точну копію: ${v.name}` : 'Завантажити 2,8 ГБ і зробити'; $('exactDrop').hidden = !had; $('exactPen').hidden = true;
}
$('exact').onclick = async () => {
  if (exacting) return exacting.abort(); let v = S.voice; if (v?.codes) return; hush(); halt(); fine('exactErr'); const me = exacting = new AbortController(), b = $('exact'); b.textContent = 'Спинити'; $('exactDrop').hidden = true; $('exactPen').hidden = false; pen('exactPen', 0); trail.begin('точна копія'); let how = '';
  try {
    await awake(async () => {
      if (!await motor.exactly.saved()) { trail.step('завантаження'); $('exactHint').textContent = 'Готую завантаження'; await motor.exactly.download(p => { $('exactHint').textContent = `Завантажено ${mb(p.loaded)} з ${mb(p.total)}. Якщо зв'язок обірветься, готове не пропаде.`; pen('exactPen', p.loaded / p.total); }, me.signal); }
      v ||= S.voice?.codes ? null : S.voice; if (!v) { how = 'завантажено'; return; }   // голос могли зберегти, поки тривало завантаження
      trail.step('слухаю'); const t0 = Date.now(), say = p => { $('exactHint').textContent = `Слухаю голос: ${percent(p)}, минуло ${span((Date.now() - t0) / 1000)}. Не закривайте додаток.`; pen('exactPen', p); }; say(0); let at = 0; const tick = setInterval(() => say(at), 1000);
      let codes; try { codes = await motor.exactly.encode(toFloat(record.brief(v.sample)), p => { at = p; say(p); }, me.signal); } finally { clearInterval(tick); }
      if (!S.voices.includes(v)) return; const when = Date.now(), base = `${v.name}, точна копія`; let name = base; for (let k = 2; S.voices.some(x => x.name === name); k++) name = `${base} ${k}`;
      const x = { ...v, id: 'voice:' + when, name, codes, from: v.id, key: undefined, cal: { ...START, ...v.cal, range: 0, close: false }, tuned: false, left: null, when }; await keepVoice(x); if (!(await memory.get('files', x.id))?.codes) throw new Oops('Телефон не зберіг копію: замало вільного місця. Звільніть пам\'ять і спробуйте ще раз.'); S.voices.push(x); choose(x); how = `${codes.length / 10} кадрів`;
    });
  } catch (e) { how = me.signal.aborted ? 'Скасовано' : e.message; if (!me.signal.aborted) oops('exactErr', e); }
  exacting = null; journal(trail.end(how)); refresh(); if (v && S.voice?.from === v.id) $('voices').scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
};
$('exactDrop').onclick = async () => { if (!confirm('Прибрати з телефона 2,8 ГБ? Готові точні копії лишаться й далі читатимуть. Для нової копії доведеться завантажити їх ще раз.')) return; $('exactDrop').disabled = true; await motor.exactly.drop(); $('exactDrop').disabled = false; exactRow(); };

/* ------------------------------------------------------------------ *
 *  Новий голос: рушій, запис, згода
 * ------------------------------------------------------------------ */
async function motorRow(err) {
  const bad = motor.glance(), had = await motor.saved(); $('motor').hidden = had || motor.isReady() || !!bad; $('motor').disabled = false; $('motor').textContent = 'Завантажити, 1 ГБ'; pen('motorPen', had ? 1 : .5);
  $('motorHint').className = err || bad ? 'err' : 'hint'; $('motorHint').textContent = err ? err.message : bad || (had ? 'Уже в телефоні. Другий раз завантажувати не треба.' : 'Один раз, краще через Wi-Fi. Далі голос створює сам телефон.');
}
$('motor').onclick = async () => {
  $('motor').disabled = true; $('motorHint').className = 'hint';
  try { await awake(() => motor.download(p => { $('motor').textContent = `${mb(p.loaded)} з ${mb(p.total)}`; pen('motorPen', p.loaded / p.total); })); await motorRow(); } catch (e) { await motorRow(e instanceof Oops ? e : new Oops('Рушій не завантажився. Спробуйте ще раз.')); }
};
let rec = null, fresh = null, timer;                            // fresh: { t шматок запису, lev рівні, base де він у файлі, j оцінка вибраного }
function stopRec() { if (!rec) return; clearInterval(timer); rec.drop(); rec = null; $('rec').textContent = 'Записати зараз'; $('meter').hidden = true; }
const note = (t, bad) => { $('recNote').hidden = !t; $('recNote').textContent = t; $('recNote').className = bad ? 'err' : 'note'; };
const forgetFresh = () => { fresh = S.scout = null; $('recMore').hidden = $('cut').hidden = true; };
function wave() {                                              // хвиля всього запису, вибраний шматок яскравий
  const c = $('wave'), w = c.clientWidth, h = c.clientHeight, k = devicePixelRatio || 1; if (!w || !fresh) return; c.width = Math.round(w * k); c.height = Math.round(h * k); const g = c.getContext('2d', { willReadFrequently: true }), n = Math.floor(w / 4), { e } = fresh.lev, a = +$('from').value / fresh.secs * n, b = +$('to').value / fresh.secs * n, css = getComputedStyle(document.documentElement);
  g.scale(k, k); for (let i = 0; i < n; i++) { let m = -90; for (let j = Math.floor(i / n * e.length), z = Math.max(j + 1, (i + 1) / n * e.length); j < z && j < e.length; j++) if (e[j] > m) m = e[j]; const t = Math.max(2, clamp((m + 62) / 56, 0, 1) * h); g.fillStyle = i >= a - .5 && i < b ? css.getPropertyValue('--blue') : css.getPropertyValue('--rule'); g.fillRect(i * 4, (h - t) / 2, 2.5, t); }
}
function weigh() { const a = +$('from').value, b = +$('to').value; $('fromT').textContent = stamp(fresh.base + a); $('toT').textContent = stamp(fresh.base + b); fresh.j = record.judge(fresh.lev, a, b); fresh.made = null; note(fresh.j.text, !fresh.j.ok); $('recMore').hidden = !fresh.j.ok; wave(); }
async function heard(src) {                               // знайти чисте місце й показати його
  if (S.mode !== 'voice') return; const me = S.scout = {}, long = src.secs > record.SPAN; const list = await record.scout(src, p => { if (S.scout === me) note(`Шукаю чисте місце: ${percent(p)}`); }); if (S.scout !== me) return;
  let k = 0; const put = async () => { note('Дістаю голос'); const f = await record.around(src, list[k].at); if (S.scout !== me || S.mode !== 'voice') return; halt(); fresh = f; for (const [id, v] of [['from', f.from], ['to', f.to]]) { $(id).max = f.secs.toFixed(1); $(id).value = v; } $('cut').hidden = false; $('other').hidden = !long; weigh(); };
  $('other').onclick = async () => { k = (k + 1) % list.length; $('other').disabled = true; try { await put(); } catch (e) { note(e.message, true); } $('other').disabled = false; };
  await put(); if (S.scout === me) $('cut').scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
}
const made = () => fresh.made ||= record.sample(fresh.t, fresh.j);
$('from').oninput = () => { if (+$('from').value > +$('to').value - 3) $('to').value = +$('from').value + 3; if (+$('from').value > +$('to').value - 3) $('from').value = +$('to').value - 3; weigh(); };
$('to').oninput = () => { if (+$('to').value < +$('from').value + 3) $('from').value = +$('to').value - 3; if (+$('to').value < +$('from').value + 3) $('to').value = +$('from').value + 3; weigh(); };
new ResizeObserver(wave).observe($('wave'));
$('rec').onclick = async () => {
  halt(); if (rec) { const r = rec; rec = null; clearInterval(timer); $('meter').hidden = true; $('rec').disabled = true; $('rec').textContent = 'Слухаю'; try { await heard(await r.stop()); } catch (e) { note(e.message, true); } $('rec').disabled = false; $('rec').textContent = 'Записати знову'; return; }
  $('rec').disabled = true; forgetFresh(); note('');
  try { rec = await record.mic(); const t0 = Date.now(); $('meter').hidden = false; $('rec').textContent = 'Стоп'; timer = setInterval(() => { const s = (Date.now() - t0) / 1000; $('meter').firstElementChild.style.width = portion(Math.sqrt(rec.level()) * 1.1); $('rec').textContent = `Стоп, ${Math.floor(s)} с`; if (s > 90) $('rec').click(); }, 90); } catch (e) { note(e.message, true); }
  $('rec').disabled = false;
};
$('recFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) hearFile(f); };
async function hearFile(f) {
  stopRec(); hush(); halt(); forgetFresh(); note('Відкриваю файл'); $('recNote').scrollIntoView({ block: 'nearest' }); await pause(30);
  try { await awake(async () => heard(await record.source(f))); } catch (x) { if (!(x instanceof Oops)) console.error(x); note(x instanceof Oops ? x.message : 'Не вдалося прочитати цей файл. Скопіюйте його в пам\'ять телефона й виберіть ще раз.', true); }
}
$('recPlay').onclick = async () => {
  if (!fresh) return; hush(); if (S.play) return halt(); ctx ||= new AudioContext(); ctx.resume(); const me = S.play = {}, b = $('recPlay'); b.textContent = 'Чищу звук'; const x = toInt16(await made()); if (S.play === me) { b.textContent = 'Спинити'; await sound(x, me); } if (S.play === me) S.play = null; b.textContent = 'Послухати зразок';
};
$('consent').onchange = () => fine('recErr');
$('recSave').onclick = async () => {
  if (!fresh) return; if (!$('consent').checked) return oops('recErr', new Oops('Без згоди цієї людини копіювати голос не можна.'));
  hush(); halt(); $('recSave').disabled = true; try {
    const base = $('name').value.trim() || `Голос ${S.voices.length + 1}`, when = Date.now(); let name = base; for (let k = 2; S.voices.some(v => v.name === name); k++) name = `${base} ${k}`;
    const v = { id: 'voice:' + when, name, cut: 3, sample: toInt16(await made()), cal: { ...(S.voice?.tuned ? S.voice.cal : START) }, tuned: false, left: null, when };   // починаємо з того, що вже підібрано на цьому телефоні
    await keepVoice(v); if (!(await memory.get('files', v.id))?.sample) throw new Oops('Телефон не зберіг голос: замало вільного місця. Звільніть пам\'ять і спробуйте ще раз.'); S.voices.push(v); choose(v); $('name').value = ''; navigator.storage?.persist?.().catch(() => {}); forgetFresh(); note(''); $('consent').checked = false; refresh(); $($('exactStep').hidden ? 'tuneStep' : 'exactStep').scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' }); } catch (e) { oops('recErr', e); } $('recSave').disabled = false;
};

/* ------------------------------------------------------------------ *
 *  Калібрування
 * ------------------------------------------------------------------ */
const T = { on: false };
/** Які пари ще не порівняно: null не починали, [] усе зроблено. До «Версії 4» цього не записували, а зупинялися всі на останній парі. */
const todo = v => 'left' in v ? v.left : v.cut && JSON.stringify({ ...START, ...v.cal }) !== JSON.stringify(START) ? ['feel'] : null;
$('tune').onclick = () => tune(); $('tuneFresh').onclick = () => tune(true);
async function tune(fresh) {
  const v = S.voice; if (!v || T.on) return; hush(); T.on = true; show('tuning'); fine('tuneErr'); ctx ||= new AudioContext(); ctx.resume(); let cal = { ...START, ...(fresh ? {} : v.cal) }, live = true, last = ''; const quit = new Promise(r => { T.halt = new AbortController(); T.stop = () => { live = false; T.halt.abort(); halt(); r('quit'); }; });
  const side = { A: { b: $('hearA'), t: $('takeA') }, B: { b: $('hearB'), t: $('takeB') } }, off = on => { for (const s of Object.values(side)) { s.b.disabled = s.t.disabled = on; } $('takeSame').disabled = on; }, word = (s, t) => { side[s].b.lastElementChild.textContent = t; };
  trail.begin('калібрування'); off(true); $('tuneAgain').hidden = true; word('A', ''); word('B', ''); $('tuneLine').textContent = ''; $('tuneState').textContent = 'Готую голос'; pen('tunePen', 0); S.loading = (t, p) => { if (t) { $('tuneState').textContent = t; pen('tunePen', p); } }; let how = '';
  const play = async (s, pcm) => { halt(); const me = S.play = {}; for (const o of Object.values(side)) o.b.removeAttribute('data-now'); side[s].b.dataset.now = ''; await sound(pcm, me); side[s].b.removeAttribute('data-now'); if (S.play === me) S.play = null; };
  try {
    await awake(async () => {
      await wake(); const rest = fresh ? null : todo(v), list = rest?.length ? [...rest] : order(motor.skills(), !!v.codes); let total = list.length;
      /* Поки рушій працює, лічимо секунди: видно, що він не завис */
      const make1 = async (o, c, s) => { const t0 = Date.now(), tick = setInterval(() => { if (live) word(s, `готую… ${Math.round((Date.now() - t0) / 1000)} с`); }, 1000); word(s, 'готую…'); try { return await Promise.race([make(o, c, v, T.halt.signal), quit]); } catch (e) { if (e.kind !== 'silent') throw e; why = e; return null; } finally { clearInterval(tick); } }; let why = null;
      for (let k = 0; list.length && live; k++) {
        const p = pair(list.shift(), cal), swap = Math.random() < .5, [A, B] = swap ? [p.b, p.a] : [p.a, p.b], l = LINES[p.line], o = { say: l.text, mood: l.mood || 'neutral', how: 'normal', seed: 1 }; if (JSON.stringify(A) === JSON.stringify(B) || (p.needs && !motor.skills()[p.needs])) { total--; k--; continue; }
        off(true); $('tuneLine').textContent = '«' + bare(l.text) + '»'; $('tuneState').textContent = `Пара ${k + 1} з ${Math.max(total, k + 1)}${last ? `. Минулого разу ви вибрали: ${last}.` : ''}`; pen('tunePen', k / total); word('B', ''); trail.step(`пара ${k + 1}`);
        const a = await make1(o, A, 'A'); if (!live) return; if (a) { word('A', 'торкніться, щоб послухати'); side.A.b.disabled = false; side.A.b.onclick = () => play('A', a); play('A', a); } else word('A', 'не вийшло');
        const b = await make1(o, B, 'B'); if (!live) return; if (!a && !b) throw why;
        const twins = a && b && a.length === b.length && a.every((v, i) => i % 97 || v === b[i]);
        if (!a || !b || twins || (p.needs && !motor.skills()[p.needs])) { cal = { ...(a ? b ? p.a : A : B) }; if (!motor.skills().sounds) cal.sounds = false; last = ''; total--; k--; v.cal = cal; v.left = [...list]; await keepVoice(v); continue; }   // один зі способів на цьому телефоні не працює або нічого не змінює: лишаємо той, що працює
        word('B', 'торкніться, щоб послухати'); side.B.b.onclick = () => play('B', b); let open = true;
        const pick = new Promise(r => { $('takeA').onclick = () => r('A'); $('takeB').onclick = () => r('B'); $('takeSame').onclick = () => r('same'); }); off(false);
        (async () => { while (open && live && S.play) await pause(60); await pause(250); if (open && live && !S.play) play('B', b); })();   // перший дозвучав: другий вмикається сам
        const said = await Promise.race([pick, quit]); open = false; if (!live) return; halt();
        const won = said === 'same' ? p.a : said === 'A' ? A : B, first = won === p.a; cal = p.from && said === 'same' ? { ...cal } : { ...won }; last = said === 'same' ? '' : p.words[first ? 0 : 1]; if (first && p.miss) { list.unshift(p.miss); total++; }
        v.cal = cal; v.left = [...list]; await keepVoice(v);
      }
      if (live) { v.cal = cal; v.tuned = true; v.left = []; await keepVoice(v); how = about(cal); }
    });
    if (live) { T.on = false; T.stop = null; await leave(); $('tuneStep').scrollIntoView({ block: 'center' }); }
  } catch (e) { how = e.message; if (live) { off(true); $('tuneState').textContent = ''; word('A', ''); word('B', ''); $('tuneAgain').hidden = false; oops('tuneErr', e); } }
  finally { journal(trail.end(how)); T.on = false; for (const s of Object.values(side)) s.b.removeAttribute('data-now'); refresh(); }
}
$('tuneAgain').onclick = () => { if (motor.isReady()) tune(); else location.reload(); };
$('enough').onclick = async () => { const v = S.voice; if (v) { v.tuned = true; await keepVoice(v); } leave(); };

/* ---- запуск ---- */
{ const s = document.querySelector(`input[name=style][value=${store.get('style', 'scene')}]`); if (s) s.checked = true; }
let prompt; addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; $('install').hidden = false; }); $('install').onclick = async () => { prompt?.prompt(); await prompt?.userChoice; $('install').hidden = true; }; addEventListener('appinstalled', () => $('install').hidden = true);
if ('serviceWorker' in navigator && isSecureContext) {
  const old = navigator.serviceWorker.controller; navigator.serviceWorker.addEventListener('controllerchange', () => { if (old && S.mode === 'write' && !$('text').value && !S.pics.length && !S.play && !exacting) location.reload(); });
  navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
}
history.replaceState({ mode: 'write', depth: 0 }, '', location.href);
motor.onextra(() => {}); motorRow(); trail.last().then(l => { if (!l) return; journal(l); if (l.open) { $('broke').textContent = `Минулого разу роботу обірвало. ${trail.tell(l)}`; $('broke').hidden = false; } });
S.booted = (async () => {
  await muster(); refresh();
  const shared = new URLSearchParams(location.search).has('shared'); if (!shared) { const t = await memory.get('files', 'draft'); if (t && !$('text').value) $('text').value = t; return; }
  history.replaceState({ mode: 'write', depth: 0 }, '', location.pathname);     // прийшло через «Поділитися»: читаємо одразу
  try {
    const c = await caches.open('chytets-shared'), list = await c.keys(), files = []; let text = '';
    for (const k of list) { const r = await c.match(k), b = await r.blob(), n = decodeURIComponent(r.headers.get('x-name') || ''); if (k.url.endsWith('/text')) text = await b.text(); else files.push(new File([b], n, { type: b.type })); await c.delete(k); }
    $('text').value = clean(text); await take(files); if (S.mode === 'write' && (text || S.pics.length) && S.voice) begin();
  } catch (e) { oops('writeErr', e); }
})();
