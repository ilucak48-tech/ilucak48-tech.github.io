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
    const o = new Original(await openMp4(blob, true), true), r = o.rate, src = { secs: o.secs, async read(a, b) { let { L, R } = await o.read(a, Math.min(b, o.secs)); if (r !== RATE) [L, R] = await Promise.all([L, R].map(x => dsp.resample(x, r, RATE))); return { L, R, mono: mix(L, R) }; } };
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
/** Рівні по 20 мс для всього запису: e загальний, v голосні й дзвінкі, s свистячі й шиплячі (вони тихі, але без них слова рвуться), c перевантаження */
export function levels(x) {
  const n = Math.floor(x.length / HOP), e = new Float32Array(n), v = new Float32Array(n), s = new Float32Array(n), c = new Uint16Array(n), k = f => Math.exp(-2 * Math.PI * f / RATE), K = k(230), Q = 1 - k(3600), Z = k(4200); let y = 0, p = 0, h1 = 0, h2 = 0, l1 = 0, l2 = 0, z1 = 0, z2 = 0, w = 0;
  for (let i = 0; i < n; i++) {
    let a = 0, b = 0, d = 0;
    for (let j = i * HOP; j < (i + 1) * HOP; j++) {
      const t = x[j], q = t - p; y = .99 * (y + q); const h0 = h1; h1 = K * (h1 + q); h2 = K * (h2 + h1 - h0); l1 += Q * (h2 - l1); l2 += Q * (l1 - l2); const z0 = z1; z1 = Z * (z1 + q); z2 = Z * (z2 + z1 - z0); p = t;
      a += y * y; b += l2 * l2; d += z2 * z2; if (Math.abs(t) > .985) c[i]++;
    }
    e[i] = 10 * Math.log10(a / HOP + 1e-10); v[i] = 10 * Math.log10(b / HOP + 1e-10); s[i] = 10 * Math.log10(d / HOP + 1e-10);
  }
  return { e, v, s, c };
}
/** Послухати проміжок [from, to] секунд: де голос, скільки шуму, чи не перевантажено.
    parts: суцільні шматки мовлення разом із тихими складами й подихом довкола. Ріжемо лише посеред пауз, довших за пів секунди. */
export function judge({ e, v, s, c }, from, to) {
  let i0 = Math.max(0, Math.round(from * 50)), i1 = Math.min(e.length, Math.round(to * 50)); const sort = x => x.slice(i0, i1).sort(), at = (q, x) => x[clamp(Math.floor(q * x.length), 0, x.length - 1)] ?? -100;
  const E = sort(e), V = sort(v), S = sort(s), floor = Math.max(-85, at(.07, E)), top = at(.88, E), limV = Math.max(at(.07, V) + 6.5, at(.88, V) - 32, -72), limS = Math.max(at(.07, S) + 7, at(.88, S) - 24, -72);
  const says = i => v[i] > limV || s[i] > limS, talk = i => says(i) && (says(i - 1) || says(i + 1)); let clip = 0; const n = i1 - i0; for (let i = i0; i < i1; i++) clip += c[i];
  /* Межа впала посеред слова: відступаємо до найближчої паузи, а як її немає, до найтихішого місця */
  const quiet = (i, d, far) => {                               // від краю i всередину (d: 1 або -1), не далі ніж far кадрів
    for (const least of [6, 3]) for (let k = 0, r = 0; k < far; k++) if (!talk(i + d * k)) r++; else { if (r >= least) return i + d * (k - Math.ceil(r / 2)); r = 0; }
    let best = 0, m = 1e9; for (let k = 1; k < far - 1; k++) { const j = i + d * k, q = e[j - 1] + e[j] + e[j + 1]; if (q < m) { m = q; best = k; } } return i + d * best;
  };
  if (n > 250) { const far = Math.min(200, Math.round(n * .13)), a = i0, b = i1; if (a > 0 && (talk(a) || talk(a + 1))) i0 = quiet(a, 1, far); if (b < e.length && (talk(b - 1) || talk(b - 2))) i1 = quiet(b - 1, -1, far) + 1; }
  const on = []; for (let i = i0; i < i1; i++) if (talk(i)) { const z = on.at(-1); if (z && i - z[1] < 25) { z[1] = i + 1; z[2]++; } else on.push([i, i + 1, 1]); }
  const use = on.filter(z => z[2] > 7), parts = use.map(([a, b], k) => [Math.max(k ? (use[k - 1][1] + a) >> 1 : i0, a - 9) * HOP, Math.min(k + 1 < use.length ? (use[k + 1][0] + b) >> 1 : i1, b + 12) * HOP]), secs = use.reduce((t, [a, b]) => t + b - a, 0) / 50, clear = top - floor;
  const o = { secs, clear, level: top, clip: clip / Math.max(1, n * HOP), parts, ok: secs >= 4 && top > -62, tips: [] };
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
/** Зразок: мовлення одним рівним потоком, до 28 секунд. Короткі паузи лишаємо як були, довгі скорочуємо посередині, де самий подих кімнати:
    ні стиків, ні порожнечі посеред слів. */
export async function sample(t, { parts, clear }) {
  const c0 = Math.max(0, parts[0][0] - 4 * RATE), c1 = Math.min(t.mono.length, parts.at(-1)[1] + 4 * RATE), [L, R, mono] = [t.L, t.R, t.mono].map(x => x.slice(c0, c1)); parts = parts.map(([a, b]) => [a - c0, b - c0]);
  const most = 28 * RATE, fade = Math.round(.04 * RATE), use = []; let size = 0;
  for (const [a, b] of parts) {
    if (size + b - a <= most) { use.push([a, b]); size += b - a; continue; }
    if (most - size > 3 * RATE) { let best = a + most - size, m = 1e9; for (let p = best - 2.5 * RATE; p < a + most - size; p += HOP) { let q = 0; for (let i = p; i < p + 3 * HOP; i += 3) q += mono[Math.round(i)] ** 2; if (q < m) { m = q; best = Math.round(p + 1.5 * HOP); } } use.push([a, best]); }   // останній шматок задовгий: ріжемо в найтихішому місці
    break;
  }
  const seat = await dsp.seat({ L: L.slice(), R: R.slice() }, RATE, use), loudL = loud(L, RATE), loudR = seat < 0 ? loudL : loud(R, RATE);
  let x = seat < 0 || seat > .5 ? mono.slice() : (loudR > loudL + 1 ? R : L).slice();                         // два мікрофони чують голос по-різному: беремо один, бо сума звучить, як із труби
  if (clear < 26) {
    if (seat > .5) {                                           // кіно: голос посередині, музика по краях
      const y = x.map(v => v * .1), around = Math.round(3.2 * RATE), f = Math.round(.01 * RATE);
      for (const [a, b] of use) { const s = Math.max(0, a - around), e = Math.min(L.length, b + around), v = (await dsp.lift({ L: L.slice(s, e), R: R.slice(s, e) }, RATE, a - s, b - s, use.filter(([p, q]) => q > s && p < e && p !== a).map(([p, q]) => [p - s, q - s]))).clean; for (let i = 0; i < v.length; i++) { const w = Math.min(1, i / f, (v.length - 1 - i) / f); y[a + i] = v[i] * w + y[a + i] * (1 - w); } }
      x = y;
    } else { const a = Math.max(0, use[0][0] - 2 * RATE), b = Math.min(x.length, use.at(-1)[1] + 2 * RATE); x.set(await dsp.calm(x.slice(a, b), RATE, parts.map(([p, q]) => [p + 5 * HOP - a, q - 8 * HOP - a])), a); }
  }
  const y = new Float32Array(size + (use.at(-1)[1] - use.at(-1)[0])); let o = 0;
  use.forEach(([a, b], k) => {                                 // стик із плавним переходом; сусідні шматки йдуть поспіль
    const apart = k && a !== use[k - 1][1], at = apart ? o - fade : o; for (let i = 0; i < b - a; i++) { const w = apart && i < fade ? Math.sin(Math.PI / 2 * i / fade) : 1; if (w < 1) y[at + i] = y[at + i] * Math.cos(Math.PI / 2 * i / fade) + x[a + i] * w; else y[at + i] = x[a + i]; } o = at + b - a;
  });
  return polish(y.subarray(0, o));
}
/** Для точної копії рушієві досить 20 секунд: довший зразок закінчуємо в паузі */
export function brief(x) {
  const most = 20 * RATE - 3000; if (x.length <= most) return x; let best = most, m = 1e9;
  for (let p = most - 5 * RATE; p < most - 5 * HOP; p += HOP) { let q = 0; for (let i = p; i < p + 5 * HOP; i += 3) q += x[i] ** 2; if (q < m) { m = q; best = p + 3 * HOP; } }
  return x.slice(0, best);
}
function polish(y) {
  const w = 2 * Math.PI * 70 / RATE, q = Math.sin(w) / Math.SQRT2, c = Math.cos(w), a0 = 1 + q, b0 = (1 + c) / 2 / a0, b1 = -(1 + c) / a0, a1 = -2 * c / a0, a2 = (1 - q) / a0; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;   // гул нижче 70 Гц голосові не потрібен
  for (let i = 0; i < y.length; i++) { const v = y[i], z = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = z; y[i] = z; }
  const g = 10 ** (clamp(-20 - loud(y, RATE), -20, 34) / 20), f = Math.round(.02 * RATE); for (let i = 0; i < y.length; i++) y[i] = clamp(y[i] * g * Math.min(1, i / f, (y.length - 1 - i) / f), -.98, .98);
  return Float32Array.from(y);
}
