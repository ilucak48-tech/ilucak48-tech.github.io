// Як звучить дубляж: чотири манери голосу й запит до рушія для кожної репліки
import { clamp } from './util.js';
import { speak, budget } from './motor.js';
export { RATE, BASE, glance, support, saved, download, load, isReady, onextra, addVoice } from './motor.js';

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

const bytes = s => new TextEncoder().encode(s).length;
/** Запит до рушія. secs: скільки звучав оригінал; rush: у скільки разів треба швидше, ніж вийшло минулого разу. */
export function plan({ text, id, manner, mood, how, secs, seed, rush = 1, few, pick, cond }) {
  const exact = manner === 'exact', boost = manner === 'close' && !few ? 1.6 : 1;
  const doses = { ...(manner === 'clear' && CLEAR), ...MOOD[mood], ...HOW[how] };
  if (how !== 'normal') delete doses['delivery.conversational'];
  if (rush > 1.03) { const want = 1 / rush; let d = 2; for (let i = 1; i < PACE.length; i++) if (want >= PACE[i][1]) { const [a, x] = PACE[i - 1], [b, y] = PACE[i]; d = a + (x - want) / (x - y) * (b - a); break; } doses['delivery.tempo'] = +d.toFixed(2); delete doses['mood.clarity']; if (d > .8) delete doses['delivery.loud']; }   // швидке мовлення і так гучніше, а багато ручок разом псують слова
  const controls = pick(Object.fromEntries(Object.entries(doses).filter(([k]) => !(exact && RAW.test(k)))));
  const values = cond && { ...(manner !== 'plain' && { fmax: 22050 }), ...(!few && rush <= 1.03 && { speaking_rate: +clamp(bytes(text) / Math.max(.6, secs), 20, 34).toFixed(1) }) };
  return {
    text, language: 'uk', speaker_mode: exact ? 'reference' : 'embedding', speaker_embedding_id: id, stream: false, format: 'pcm', seed,
    max_tokens: budget(text),
    short_text: 'off', ...(boost > 1 && { speaker_cfg_scale: boost }), ...(Object.keys(controls).length && { controls }), ...(values && Object.keys(values).length && { condition_values: values })
  };
}
export const say = (o, signal) => speak({ text: o.text, seed: o.seed, signal, build: a => plan({ ...o, ...a }) });
