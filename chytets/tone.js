// Як звучить читець: спільні налаштування голосу з калібрування і стиль кожної фрази
import { clamp } from './util.js';
import { sounds, bare } from './say.js';

export const MOODS = { neutral: 'рівно', calm: 'лагідно', happy: 'радісно', angry: 'сердито', sad: 'сумно', scared: 'налякано', confused: 'розгублено' };
export const HOWS = { normal: 'звичайно', shout: 'криком', whisper: 'пошепки' };
/** Гарячі стилі позначаємо червоним кінцем олівця, тихі синім */
export const heat = l => l.how === 'shout' || l.how !== 'whisper' && /angry|happy|scared/.test(l.mood) ? 'hot' : l.how === 'whisper' || l.mood !== 'neutral' ? 'cool' : 'plain';

/* Дози в межах, які автори рушія виміряли як безпечні. Емоції трохи відводять голос від зразка, тому їхню силу підбирає людина під час калібрування. */
const MOOD = {
  neutral: {}, calm: { 'emotions.serene': 3, 'delivery.tempo': -.2 }, happy: { 'emotions.happy': 3, 'pitch.pitch_range': .5 }, angry: { 'emotions.angry': 3, 'mood.arousal': 1 },
  sad: { 'emotions.sad': 4.5, 'delivery.tempo': -.25 }, scared: { 'emotions.scared': 8 }, confused: { 'emotions.confused': 2.2 }
};
const HOW = { normal: {}, shout: { 'delivery.loud': 1.5 }, whisper: { 'delivery.whisper': 1.5 } };
const MOST = { 'emotions.serene': 6, 'emotions.happy': 4, 'emotions.angry': 4, 'emotions.sad': 6, 'emotions.scared': 12, 'emotions.confused': 3, 'mood.arousal': 2, 'delivery.loud': 2, 'delivery.whisper': 1.6 };
export const LEVEL = { normal: 0, shout: 2.5, whisper: -7 };    // наскільки фраза гучніша чи тихіша за звичайну, дБ

/** Налаштування голосу. Починаємо з цих, решту вирішує калібрування. */
export const START = { sounds: false, clear: true, close: false, rate: 26, tempo: 0, range: 0, feel: 1 };

const bytes = s => new TextEncoder().encode(s).length;
/** Запит до рушія. can: { laci, sounds, known } */
export function plan({ text, id, mood = 'neutral', how = 'normal', seed, cal, can }) {
  const plain = bare(text), few = plain.trim().split(/\s+/).length <= 2, feel = cal.feel ?? 1, doses = {};
  const add = (list, k = 1) => { for (const [n, d] of Object.entries(list)) doses[n] = (doses[n] || 0) + d * k; };
  if (cal.clear) add({ 'room.clean': 2, 'mood.clarity': 1, ...(how === 'normal' && { 'delivery.conversational': -2 }) });
  if (cal.range) add({ 'pitch.pitch_range': cal.range }); if (cal.tempo) add({ 'delivery.tempo': cal.tempo });
  add(MOOD[mood] || {}, feel); add(HOW[how] || {}, how === 'normal' ? 1 : clamp(feel, .8, 1.1));
  const controls = {}; for (const [k, d] of Object.entries(doses)) { const x = +clamp(d, -(MOST[k] || 3), MOST[k] || 3).toFixed(2); if (Math.abs(x) >= .05 && (!can.known.size || can.known.has(k))) controls[k] = x; }
  const boost = cal.close && !few, laci = !boost && can.laci;
  return {
    text: cal.sounds && can.sounds && !few ? sounds(text) : plain, language: 'uk', speaker_mode: 'embedding', speaker_embedding_id: id, stream: false, format: 'pcm', seed,
    max_tokens: Math.round(15 * clamp(bytes(plain) / 9 + 5, 10, 60)),
    ...(boost ? { speaker_cfg_scale: 1.6 } : laci && { laci: true }), ...(Object.keys(controls).length && { controls }),
    ...(mood !== 'neutral' && feel >= 1 && { steer_hold: .5 }),   // у довгій фразі почуття не має згасати одразу
    condition_values: { ...(cal.clear && { fmax: 22050 }), ...(!few && { speaking_rate: cal.rate }) }
  };
}

/* ------------------------------------------------------------------ *
 *  Калібрування: пари, що відрізняються одним. Людина не знає, чим саме, поки не вибере.
 * ------------------------------------------------------------------ */
export const LINES = [
  { text: 'Сього́дні надво́рі ти́хо, і за вікно́м пові́льно па́дає сніг.' },
  { text: 'Гара́зд, ході́мо додо́му, бо чай уже́ охоло́в.' },
  { text: 'Скі́льки мо́жна чека́ти? Ану́ відда́й, це моє́!', mood: 'angry' }
];
export const ROUNDS = [
  { id: 'sounds', line: 0, needs: 'sounds', to: { sounds: true }, words: ['читає так, як написано', 'вимовляє за українськими звуками'] },
  { id: 'clear', line: 0, to: c => ({ clear: !c.clear }), words: c => c.clear ? ['чітка вимова', 'м\'якша, розмовна вимова'] : ['м\'якша, розмовна вимова', 'чітка вимова'] },
  { id: 'close', line: 1, to: { close: true }, words: ['звичайна схожість', 'сильніше тримається за зразок'] },
  { id: 'slow', line: 1, to: { rate: 22.5, tempo: -.3 }, words: ['звичайний темп', 'повільніше'], miss: 'fast' },
  { id: 'fast', line: 1, only: true, to: { rate: 31, tempo: .35 }, words: ['звичайний темп', 'швидше'] },
  { id: 'lively', line: 0, to: { range: 1 }, words: ['спокійна мелодія голосу', 'жвавіша мелодія голосу'], miss: 'even' },
  { id: 'even', line: 0, only: true, to: { range: -.8 }, words: ['звичайна мелодія голосу', 'рівніша мелодія голосу'] },
  { id: 'feel', line: 2, from: { feel: .7 }, to: { feel: 1.3 }, words: ['стримані почуття', 'сильні почуття'] }
];
const patch = (p, c) => ({ ...c, ...(typeof p === 'function' ? p(c) : p) });
/** Наступна пара для налаштувань cal: { id, line, a, b, words } або null, коли все підібрано */
export function pair(id, cal) { const r = ROUNDS.find(x => x.id === id); return { ...r, a: patch(r.from || {}, cal), b: patch(r.to, cal), words: typeof r.words === 'function' ? r.words(cal) : r.words }; }
export const order = can => ROUNDS.filter(r => !r.only && (!r.needs || can[r.needs])).map(r => r.id);
/** Підсумок словами */
export const about = c => [c.clear ? 'чітка вимова' : 'м\'яка вимова', c.sounds && 'за українськими звуками', c.close && 'сильніша схожість', c.rate < 25 ? 'повільніше' : c.rate > 28 ? 'швидше' : '', c.range > 0 ? 'жвавіше' : c.range < 0 ? 'рівніше' : '', c.feel < 1 ? 'стримані почуття' : c.feel > 1 ? 'сильні почуття' : ''].filter(Boolean).join(', ');
