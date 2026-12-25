// Розпізнавання японської й переклад українською через Gemini. Ключ іде лише до Google, у заголовку запиту.
import { Oops, pause, base64 } from './util.js';
import { wav } from './dsp.js';

const HOST = 'https://generativelanguage.googleapis.com/v1beta/';
export const MOODS = { neutral: 'Спокійно', calm: 'Лагідно', happy: 'Радісно', angry: 'Сердито', sad: 'Сумно', scared: 'Налякано', confused: 'Розгублено' };
export const HOWS = { normal: 'Звичайно', shout: 'Криком', whisper: 'Пошепки' };
let model = 'gemini-3.8-flash';

function reason(status, text) {
  let e = {}; try { e = JSON.parse(text).error || {}; } catch {}
  const msg = String(e.message || text.slice(0, 200)), why = JSON.stringify(e.details || '');
  const say = /API_KEY_INVALID|API key not valid|API key expired/i.test(why + msg) ? ['Google не приймає цей ключ. Скопіюйте його ще раз повністю.', 'key']
    : /free tier|enable billing|billing/i.test(msg) && status !== 429 ? ['Google просить увімкнути оплату для цього ключа. Зробіть це в Google AI Studio або впишіть текст самі.', 'pay']
    : /location is not supported/i.test(msg) ? ['Gemini не працює у вашій країні або через увімкнений VPN.', 'pay']
    : status === 401 || status === 403 ? ['Цей ключ не має доступу до Gemini. Створіть новий у Google AI Studio.', 'key']
    : status === 404 ? ['Google прибрав цю версію Gemini.', 'model']
    : status === 429 ? ['Ліміт Gemini на зараз вичерпано. Спробуйте за кілька хвилин або завтра.', 'limit']
    : status === 413 ? ['Це завелике для одного запиту. Візьміть менший шматок.', '']
    : status >= 500 ? ['Gemini зараз перевантажений. Спробуйте за кілька хвилин.', 'busy']
    : ['Gemini не прийняв запит.', status === 400 ? 'form' : ''];
  const wait = +(/"retryDelay":\s*"(\d+)/.exec(why)?.[1] || 0);
  return Object.assign(new Oops(say[0], `Відповідь Google: ${status} ${e.status || ''}. ${msg}`, say[1]), { wait });
}

async function call(path, key, body, signal) {
  for (let i = 1; ; i++) {
    let r;
    try { r = await fetch(HOST + path, { method: body ? 'POST' : 'GET', headers: { 'x-goog-api-key': key, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(420000)].filter(Boolean)) }); }
    catch (e) {
      if (signal?.aborted) throw signal.reason;
      if (i >= 3) throw new Oops('Немає зв\'язку з Google. Перевірте інтернет і спробуйте ще раз.', String(e), 'net');
      await pause(2000 * i); continue;
    }
    if (r.ok) return r.json();
    const e = reason(r.status, await r.text());
    if ((e.kind === 'limit' && i < 3 && e.wait <= 65) || (e.kind === 'busy' && i < 4)) { await pause(e.kind === 'limit' ? (e.wait || 20) * 1000 + 500 : 4000 * i); continue; }
    throw e;
  }
}
async function newest(key) {                                   // якщо цю модель закрили, беремо найновішу Flash
  const list = (await call('models?pageSize=200', key)).models || [], num = s => +(/gemini-([\d.]+)-flash$/.exec(s)?.[1] || 0);
  return list.filter(m => m.supportedGenerationMethods?.includes('generateContent')).map(m => m.name.replace('models/', '')).filter(num).sort((a, b) => num(b) - num(a))[0];
}

/** Один запит, відповідь за схемою. */
export async function generate(key, system, parts, schema, signal, { think = 'MEDIUM', look = 'MEDIA_RESOLUTION_MEDIUM' } = {}) {
  const body = {
    systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts }],
    safetySettings: ['HARASSMENT', 'HATE_SPEECH', 'SEXUALLY_EXPLICIT', 'DANGEROUS_CONTENT'].map(c => ({ category: 'HARM_CATEGORY_' + c, threshold: 'BLOCK_ONLY_HIGH' })),
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema, mediaResolution: look, thinkingConfig: { thinkingLevel: think } }
  };
  for (let i = 0; ; i++) {
    let r;
    try { r = await call(`models/${model}:generateContent`, key, body, signal); }
    catch (e) {
      if (e.kind === 'model' && i < 2) { const m = await newest(key); if (m && m !== model) { model = m; continue; } }
      if (e.kind === 'form' && body.generationConfig.thinkingConfig) { delete body.generationConfig.thinkingConfig; delete body.generationConfig.mediaResolution; continue; }
      throw e;
    }
    const c = r.candidates?.[0], text = c?.content?.parts?.filter(p => !p.thought).map(p => p.text || '').join('') || '';
    if (r.promptFeedback?.blockReason || /SAFETY|PROHIBITED|BLOCKLIST|RECITATION/.test(c?.finishReason || '') && !text) throw new Oops('Gemini відмовився це обробляти. Візьміть інший шматок або впишіть текст самі.', r.promptFeedback?.blockReason || c.finishReason, 'refused');
    try { return JSON.parse(text.slice(text.search(/[[{]/), Math.max(text.lastIndexOf('}'), text.lastIndexOf(']')) + 1)); }
    catch { if (i < 2) continue; throw new Oops('Gemini відповів незрозуміло. Спробуйте ще раз.', `${c?.finishReason || ''} ${text.slice(0, 160)}`); }
  }
}

const RULES = `You are the dubbing director and translator of a professional Ukrainian dub of films and anime.
You receive a scene as consecutive AUDIO PARTS (with times where a detector heard a voice) and, sometimes, still FRAMES from it.
Transcribe every spoken line and translate it for the Ukrainian voice actors.

LINES
- One entry = one continuous phrase of one speaker. Start a new entry when the speaker changes, or after a pause longer than 0.7 s, or when a phrase would last over 9 s.
- "start" and "end" are seconds from the beginning of that audio part, two decimals, tight around the voice. The detected voice times are precise: use them, but split them where the speaker changes, and ignore the ones that are only music or noise.
- Skip breaths, grunts, laughter, screams and gasps without words, singing, and crowd noise. They stay in the original sound.
- Never invent a line you do not hear.

SPEAKERS
- Give every person a stable id (P1, P2, ...). The same person keeps the same id in all parts. Tell people apart by voice first (pitch, timbre, age, manner), then by the frames, if there are any.
- "name": the character's name in Ukrainian if you are sure of it, otherwise a short description in Ukrainian, such as "Дівчина в окулярах".

UKRAINIAN TEXT
- Natural, living spoken Ukrainian that an actor can say with the same feeling. Translate the meaning and the attitude, not the words. No Russian borrowings, no bookish calques.
- Correct gender forms for the one who speaks and the one addressed; vocative case in addresses; "ти" or "ви" as the relationship demands.
- It must fit the time: at most about 14 characters per second of the original phrase. When in doubt, choose the shorter wording.
- Write only what is to be spoken: no notes, brackets, asterisks, quotation marks around the line, Latin letters or digits. Write numbers and abbreviations in words. End with a punctuation mark. Keep the original's question or exclamation.
- Subtitles visible in a frame may be in another language: use them only to check the meaning.

DELIVERY
- "mood": how it is said. "how": shout only for real shouting, whisper only for real whispering.`;

const people = { type: 'array', items: { type: 'object', required: ['id', 'name'], properties: { id: { type: 'string' }, name: { type: 'string' } } } };
const SCHEMA = {
  type: 'object', required: ['people', 'lines'], properties: {
    people, lines: {
      type: 'array', items: {
        type: 'object', required: ['part', 'start', 'end', 'who', 'src', 'uk', 'mood', 'how'], properties: {
          part: { type: 'integer' }, start: { type: 'number' }, end: { type: 'number' }, who: { type: 'string', description: 'id from people' }, src: { type: 'string', description: 'exact transcript in the original language' },
          uk: { type: 'string', description: 'Ukrainian line for the actor' }, mood: { type: 'string', enum: Object.keys(MOODS) }, how: { type: 'string', enum: Object.keys(HOWS) }
        }
      }
    }
  }
};

export const tidy = s => String(s || '').replace(/[*_#<>[\]{}]|\([^)]*\)/g, ' ').replace(/[«»"„“”]/g, '').replace(/[’ʼ`´]/g, '\'').replace(/\s+([,.!?…:;])/g, '$1').replace(/\s+/g, ' ').trim();
export const ended = s => { s = s.replace(/[\s;:—–-]+$/, ''); return /[\p{L}\p{N}]$/u.test(s) ? s + '.' : s; };   // кома в кінці лишається: фраза продовжується в наступній репліці

/** parts: [{ t0, secs, mono: async () => звук 16 кГц, talk: [[початок, кінець]], frames: [{ at, jpeg }] }] → { people, lines } з часом від початку відео */
export async function recognise({ key, parts, title, names, language, known = [], signal, onstep = () => {} }) {
  const out = { people: [...known], lines: [] }, groups = []; let size = Infinity;
  for (const p of parts) { const n = p.secs * 32000; if (size + n > 9.4e6) { groups.push([]); size = 0; } groups.at(-1).push(p); size += n; }
  for (const [g, group] of groups.entries()) {
    onstep(g, groups.length);
    const list = [{ text: [title && `Title: ${title}.`, `Original language: ${language}.`, names && `Spell these names exactly so: ${names}.`,
      out.people.length && 'People already met (keep their ids): ' + out.people.map(p => `${p.id} = ${p.name}`).join('; ') + '.', out.lines.length && 'The scene so far: ' + out.lines.slice(-8).map(l => `${l.who}: ${l.uk}`).join(' / ')].filter(Boolean).join('\n') }];
    for (const [i, p] of group.entries()) {
      list.push({ text: `AUDIO PART ${i + 1}, ${p.secs.toFixed(2)} s long. Voice detected at: ${p.talk.map(([a, b]) => `${(a - p.t0).toFixed(2)}-${(b - p.t0).toFixed(2)}`).join(', ') || 'nowhere'}.` }, { inlineData: { mimeType: 'audio/wav', data: base64(wav(await p.mono(), 16000)) } });
      for (const f of p.frames) list.push({ text: `FRAME at ${(f.at - p.t0).toFixed(1)} s of part ${i + 1}:` }, { inlineData: { mimeType: 'image/jpeg', data: f.jpeg } });
      signal?.throwIfAborted();
    }
    const r = await generate(key, RULES, list, SCHEMA, signal);
    for (const p of r.people || []) if (p?.id && !out.people.some(x => x.id === p.id)) out.people.push({ id: String(p.id), name: tidy(p.name) || String(p.id) });
    for (const l of r.lines || []) {
      const p = group[l.part - 1] || group[0], len = p.secs, a = Math.max(0, Math.min(len, +l.start || 0)), b = Math.max(a + .2, Math.min(len, +l.end || 0)), uk = ended(tidy(l.uk));
      if (uk && a < len) out.lines.push({ start: p.t0 + a, end: p.t0 + b, who: String(l.who), src: String(l.src || '').trim(), uk, mood: MOODS[l.mood] ? l.mood : 'neutral', how: HOWS[l.how] ? l.how : 'normal' });
    }
  }
  out.lines.sort((a, b) => a.start - b.start);
  for (const l of out.lines) if (!out.people.some(p => p.id === l.who)) out.people.push({ id: l.who, name: l.who });
  out.people = out.people.filter(p => out.lines.some(l => l.who === p.id));
  return out;
}

/** Скоротити репліки, які не вміщаються: [{ src, uk, max }] → [текст] */
export async function shorten({ key, lines, signal }) {
  const r = await generate(key, 'You edit lines of a Ukrainian film dub that turned out too long to be spoken in time. Make each line fit its limit of characters while keeping the meaning, the attitude and natural spoken Ukrainian. Numbers in words, no Latin letters, no notes. Keep the final punctuation.',
    [{ text: JSON.stringify(lines.map((l, i) => ({ n: i, original: l.src, line: l.uk, limit: l.max }))) }], { type: 'array', items: { type: 'object', required: ['n', 'line'], properties: { n: { type: 'integer' }, line: { type: 'string' } } } }, signal);
  return lines.map((l, i) => ended(tidy(r.find?.(x => x.n === i)?.line)) || l.uk);
}
