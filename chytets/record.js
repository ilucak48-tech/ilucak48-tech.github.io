// Зразок голосу: з відео, готового запису чи мікрофона. Де говорять, скільки шуму, і чистий зразок для рушія
import { Oops, clamp, comma, plural } from './util.js';
import { loud } from './dsp.js';
import { dsp } from './dsp-client.js';
import { openMp4 } from './mp4.js';
import { Original } from './audio.js';

export const RATE = 44100, SPAN = 150;                         // скільки секунд довкола знайденого місця показуємо
const mix = (L, R) => { const x = new Float32Array(L.length); for (let i = 0; i < x.length; i++) x[i] = (L[i] + R[i]) / 2; return x; };
const whole = (L, R) => ({ secs: L.length / RATE, read: async (a, b) => { const i = Math.round(a * RATE), j = Math.round(b * RATE), l = L.slice(i, j), r = R === L ? l.slice() : R.slice(i, j); return { L: l, R: r, mono: mix(l, r) }; } });

/** Відео або звук → { secs, read(a, b) → { L, R, mono } на 44,1 кГц }. Два канали лишаємо: так легше відділити голос від музики.
    З відео дістаємо лише звук і лише потрібні шматки, тож навіть довгий файл не вантажить телефон. */
export async function source(blob) {
  const name = blob.name || ''; let why = null;
  if (/video|quicktime|mp4|m4a/.test(blob.type) || /\.(mp4|mov|m4v|m4a|3gp)$/i.test(name)) try {
    const o = new Original(await openMp4(blob, true)), r = o.rate, src = { secs: o.secs, async read(a, b) { let { L, R } = await o.read(a, Math.min(b, o.secs)); if (r !== RATE) [L, R] = await Promise.all([L, R].map(x => dsp.resample(x, r, RATE))); return { L, R, mono: mix(L, R) }; } };
    await src.read(0, Math.min(1, o.secs)); return src;
  } catch (e) { why = e; }
  const mp3 = /mpeg/.test(blob.type) || /\.mp3$/i.test(name); if (blob.size > 1.2e8 || (why && blob.size > 6e7)) throw why instanceof Oops ? why : new Oops('Цей файл завеликий для телефона. Збережіть відео як MP4 або виріжте з нього шматок.');
  if (mp3 && blob.size > 6e6) { const a = Math.round(blob.size * .1); blob = blob.slice(a, a + 6e6); }   // з довгого MP3 досить кількох хвилин
  let b; try { b = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await blob.arrayBuffer()); } catch (e) { throw new Oops('Не вдалося почути звук у цьому файлі. Потрібне відео MP4 або запис M4A, MP3, WAV, OGG.', String(e)); }
  const L = b.getChannelData(0); return whole(L, b.numberOfChannels > 1 ? b.getChannelData(1) : L);
}
/** Знайти найчистіші пів хвилини. У довгому файлі слухаємо до 14 місць, розкиданих по всьому відео.
    → [{ at, score }] від найкращого, at у секундах */
export async function scout(src, onpart = () => {}) {
  if (src.secs <= SPAN) { const lev = levels((await src.read(0, src.secs)).mono), [a] = best(lev, src.secs); return [{ at: a }]; }
  const n = Math.min(14, Math.floor(src.secs / 45)), room = src.secs - 32, out = [];
  for (let i = 0; i < n; i++) { onpart(i / n); const at = Math.round((i + .5) / n * room), j = judge(levels((await src.read(at, at + 30)).mono), 0, 30); out.push({ at, score: j.ok ? Math.min(j.secs, 26) + clamp(j.clear, 0, 45) * .6 - j.clip * 3000 : -99 }); }
  return out.sort((a, b) => b.score - a.score);
}
/** Шматок довкола місця at: { t, lev, base, from, to } (секунди від початку файлу) */
export async function around(src, at) {
  const a = src.secs <= SPAN ? 0 : clamp(at - (SPAN - 30) / 2, 0, src.secs - SPAN), b = Math.min(src.secs, a + SPAN), t = await src.read(a, b), lev = levels(t.mono), [x, y] = src.secs <= SPAN ? best(lev, src.secs) : [at - a, at - a + 30];
  return { t, lev, base: a, secs: t.mono.length / RATE, from: x, to: Math.min(y, t.mono.length / RATE) };
}
/** Слухати мікрофон: { level(), stop() → те саме, що source(), drop() } */
export async function mic() {
  let s; try { s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } }); }
  catch (e) { throw new Oops(e.name === 'NotAllowedError' ? 'Телефон не дав доступу до мікрофона. Дозвольте його для цього сайту в налаштуваннях Chrome або виберіть готовий файл.' : 'Мікрофон не відповідає. Виберіть готовий файл із записом.', String(e)); }
  const ctx = new AudioContext(); ctx.resume(); const look = ctx.createAnalyser(), d = new Float32Array(look.fftSize = 2048), type = ['audio/webm;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t)), r = new MediaRecorder(s, { mimeType: type, audioBitsPerSecond: 256000 }), got = [];
  ctx.createMediaStreamSource(s).connect(look); r.ondataavailable = e => got.push(e.data); r.start();
  const off = () => { s.getTracks().forEach(t => t.stop()); ctx.close().catch(() => {}); };
  return {
    level() { look.getFloatTimeDomainData(d); let m = 0; for (const v of d) m = Math.max(m, Math.abs(v)); return m; },
    stop: () => new Promise((yes, no) => { r.onstop = () => { off(); source(new Blob(got, { type: 'audio/webm' })).then(yes, no); }; r.stop(); }),
    drop() { r.onstop = null; try { r.stop(); } catch {} off(); }
  };
}

const HOP = Math.round(.02 * RATE);
/** Рівні по 20 мс для всього запису */
export function levels(x) {
  const n = Math.floor(x.length / HOP), e = new Float32Array(n), c = new Uint16Array(n); let y = 0, p = 0;
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * HOP; j < (i + 1) * HOP; j++) { y = .99 * (y + x[j] - p); p = x[j]; s += y * y; if (Math.abs(x[j]) > .985) c[i]++; } e[i] = 10 * Math.log10(s / HOP + 1e-10); }
  return { e, c };
}
/** Послухати проміжок [from, to] секунд: де голос, скільки шуму, чи не перевантажено */
export function judge({ e, c }, from, to) {
  const i0 = Math.max(0, Math.round(from * 50)), i1 = Math.min(e.length, Math.round(to * 50)), n = i1 - i0, sorted = e.slice(i0, i1).sort(), at = q => sorted[clamp(Math.floor(q * n), 0, n - 1)] ?? -100, floor = Math.max(-85, at(.07)), top = at(.88), lim = Math.max(floor + 7, top - 30), on = []; let clip = 0;
  for (let i = i0; i < i1; i++) { clip += c[i]; if (e[i] > lim) { const z = on.at(-1); if (z && i - z[1] < 13) z[1] = i + 1; else on.push([i, i + 1]); } }
  const parts = on.filter(([a, b]) => b - a > 7).map(([a, b]) => [Math.max(i0, a - 4) * HOP, Math.min(i1, b + 6) * HOP]), secs = parts.reduce((s, [a, b]) => s + b - a, 0) / RATE, clear = top - floor;
  const o = { secs, clear, level: top, clip: clip / Math.max(1, n * HOP), parts, ok: secs >= 5 && top > -62, tips: [] };
  if (!o.ok) o.tips.push(`Голосу замало: ${comma(secs)} с. Потрібно хоча б 10 секунд.`);
  else {
    if (secs < 10) o.tips.push('Коротко. Із довшим шматком голос буде схожішим.');
    if (clear < 26) o.tips.push('Чути шум або музику, тому я їх приглушу. Чистіший шматок дав би кращий голос.');
    if (o.clip > 2e-4) o.tips.push('Подекуди звук зривається від гучності.');
  }
  o.text = o.ok ? `Голосу ${plural(Math.round(secs), 'секунда', 'секунди', 'секунд')}${o.tips.length ? '. ' + o.tips.join(' ') : ', чисто.'}` : o.tips[0];
  return o;
}
/** Найкращі 30 секунд: де найбільше голосу й найменше шуму */
export function best(lev, secs) {
  if (secs <= 32) return [0, secs]; let top = -1, at = 0;
  for (let t = 0; t + 30 <= secs + .5; t += 1) { const j = judge(lev, t, t + 30), v = Math.min(j.secs, 27) + clamp(j.clear, 0, 45) * .35 - j.clip * 3000; if (v > top) { top = v; at = t; } }
  return [at, Math.min(secs, at + 30)];
}
/** Зразок: лише голос, без довгих пауз, до 28 секунд, рівної гучності. Якщо чути тло, прибираємо його. */
export async function sample({ L, R, mono }, { parts, clear }) {
  const gap = Math.round(.26 * RATE), most = 28 * RATE, use = [], around = Math.round(3.2 * RATE); let size = gap;
  for (const [a, b] of parts) { if (b - a < .3 * RATE) continue; const n = Math.min(b - a, most - size - gap); if (n < .3 * RATE) break; use.push([a, a + n]); size += n + gap; }
  const y = new Float32Array(size), f = Math.round(.01 * RATE); let o = gap;
  for (const [a, b] of use) {
    let v; if (clear < 26) { const s = Math.max(0, a - around), e = Math.min(L.length, b + around); v = (await dsp.lift({ L: L.slice(s, e), R: R.slice(s, e) }, RATE, a - s, b - s, parts.filter(([p, q]) => q > s && p < e && p !== a).map(([p, q]) => [p - s, q - s]))).clean; } else v = mono.slice(a, b);
    for (let i = 0; i < f && i < v.length; i++) { v[i] *= i / f; v[v.length - 1 - i] *= i / f; } y.set(v, o); o += v.length + gap;
  }
  const w = 2 * Math.PI * 70 / RATE, q = Math.sin(w) / Math.SQRT2, c = Math.cos(w), a0 = 1 + q, b0 = (1 + c) / 2 / a0, b1 = -(1 + c) / a0, a1 = -2 * c / a0, a2 = (1 - q) / a0; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;   // гул нижче 70 Гц голосові не потрібен
  for (let i = 0; i < y.length; i++) { const v = y[i], z = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = z; y[i] = z; }
  const g = 10 ** (clamp(-20 - loud(y, RATE), -20, 34) / 20); for (let i = 0; i < y.length; i++) y[i] = clamp(y[i] * g, -.98, .98);
  return y;
}
