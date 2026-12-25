// Уся обробка звуку: відділити голос від музики, знайти репліки, підігнати дубляж за часом, гучністю й тембром.
// Лише обчислення, без звернень до сторінки: працює і в окремому потоці, і в тестах.

/* ---------- швидке перетворення Фур'є ---------- */
export class Fft {
  constructor(n) {
    this.n = n; this.cos = new Float64Array(n / 2); this.sin = new Float64Array(n / 2); this.rev = new Uint32Array(n);
    for (let i = 0; i < n / 2; i++) { this.cos[i] = Math.cos(2 * Math.PI * i / n); this.sin[i] = Math.sin(2 * Math.PI * i / n); }
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= (i >> b & 1) << bits - 1 - b; this.rev[i] = r; }
  }
  run(re, im, back = false) {
    const { n, cos, sin, rev } = this;
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let i = 0; i < n; i += 2) { const a = re[i], b = im[i], c = re[i + 1], d = im[i + 1]; re[i] = a + c; im[i] = b + d; re[i + 1] = a - c; im[i + 1] = b - d; }
    for (let half = 2, step = n / 4; half < n; half *= 2, step /= 2)
      for (let k = 0, w = 0; k < half; k++, w += step) {
        const c = cos[w], s = back ? sin[w] : -sin[w];
        for (let i = k; i < n; i += half * 2) {
          const j = i + half, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c;
          re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y;
        }
      }
    if (back) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
}

const N = 2048, HOP = 512, H = N / 2 + 1;
const fft = new Fft(N), WIN = Float64Array.from({ length: N }, (_, i) => Math.sqrt(.5 - .5 * Math.cos(2 * Math.PI * i / N)));
export const db = x => 20 * Math.log10(Math.max(x, 1e-9));
const undb = x => 10 ** (x / 20);
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

/* Спектр середини (те, що однаково звучить ліворуч і праворуч: голос) і країв (музика, шуми).
   Якщо у звуці є окремий центральний канал, як у фільмах 5.1, голос беремо з нього. */
function spectra({ L, R, C }, from, count) {
  const mr = new Float32Array(count * H), mi = new Float32Array(count * H), side = new Float32Array(count * H);
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let t = 0; t < count; t++) {
    const at = from + t * HOP - N / 2, o = t * H;
    for (let i = 0; i < N; i++) {
      const p = at + i, w = p >= 0 && p < L.length ? WIN[i] : 0;
      re[i] = w ? w * (C ? C[p] : (L[p] + R[p]) / 2) : 0; im[i] = w && !C ? w * (L[p] - R[p]) / 2 : 0;
    }
    fft.run(re, im);
    for (let k = 0; k < H; k++) {
      const j = (N - k) % N;
      mr[o + k] = (re[k] + re[j]) / 2; mi[o + k] = (im[k] - im[j]) / 2;
      side[o + k] = Math.hypot(im[k] + im[j], re[j] - re[k]) / 2;
    }
  }
  return { mr, mi, side, count };
}

/* Чи справді голос стоїть посередині стерео, як у фільмах. У відео з телефона два мікрофони чують його з невеликою різницею:
   там віднімати краї не можна, бо зникають самі літери. 1 так, 0 ні. Дивимося на найгучніші місця, де голос перекриває тло. */
function centred(s, rate, t0, t1) {
  const k0 = Math.round(250 / rate * N), k1 = Math.round(4000 / rate * N), ratio = [];
  for (let t = t0; t < t1; t++) {
    const o = t * H, m = new Float64Array(k1 - k0), d = new Float64Array(k1 - k0); let top = 0;
    for (let k = k0; k < k1; k++) { m[k - k0] = s.mr[o + k] ** 2 + s.mi[o + k] ** 2; d[k - k0] = s.side[o + k] ** 2; top = Math.max(top, m[k - k0] + d[k - k0]); }
    let a = 0, b = 0; for (let i = 0; i < m.length; i++) if (m[i] + d[i] > top * .03) { a += m[i]; b += d[i]; } if (top > 1e-3) ratio.push([a + b, b / (a + b)]);
  }
  if (!ratio.length) return 1; ratio.sort((a, b) => b[0] - a[0]); const v = ratio.slice(0, Math.max(3, ratio.length >> 1)).map(x => x[1]).sort((a, b) => a - b);
  return clamp((.24 - v[v.length >> 1]) / .1, 0, 1);
}
/* Те саме для всього запису: list відрізки, де говорять. -1: обидва канали однакові */
export function seat(src, rate, list) {
  let same = true; for (let i = 0; i < src.L.length && same; i += 97) same = Math.abs(src.L[i] - src.R[i]) < 1e-5; if (same) return -1;
  const v = []; for (const [a, b] of [...list].sort((x, y) => y[1] - y[0] - (x[1] - x[0])).slice(0, 6)) { const n = Math.min(130, Math.floor((b - a) / HOP)); if (n > 8) v.push(centred(spectra(src, a, n), rate, 0, n)); }
  return v.length ? v.sort((a, b) => a - b)[v.length >> 1] : 1;
}
/* Приглушити рівний шум у записі голосу (вентилятор, вулиця, шипіння), не чіпаючи слів: щонайбільше на 12 дБ, без порожніх місць.
   talk(i): чи говорять у відліку i */
export function calm(x, rate, talk) {
  const count = Math.ceil(x.length / HOP) + 1, re = new Float64Array(N), im = new Float64Array(N), P = new Float32Array(count * H), spec = new Float32Array(count * H * 2);
  for (let t = 0; t < count; t++) {
    const at = t * HOP - N / 2, o = t * H; for (let i = 0; i < N; i++) { const p = at + i; re[i] = p >= 0 && p < x.length ? x[p] * WIN[i] : 0; im[i] = 0; }
    fft.run(re, im); for (let k = 0; k < H; k++) { spec[(o + k) * 2] = re[k]; spec[(o + k) * 2 + 1] = im[k]; P[o + k] = re[k] * re[k] + im[k] * im[k]; }
  }
  const still = []; for (let t = 1; t < count - 1; t++) if (!talk(t * HOP) && !talk(t * HOP - N / 3) && !talk(t * HOP + N / 3)) still.push(t);
  const noise = new Float64Array(H), pick = still.length >= 12 ? still : null, col = new Float32Array(pick ? pick.length : count);
  for (let k = 0; k < H; k++) { for (let i = 0; i < col.length; i++) col[i] = P[(pick ? pick[i] : i) * H + k]; col.sort(); noise[k] = pick ? 1.45 * col[col.length >> 1] : 2.2 * col[Math.floor(col.length * .08)]; }
  const N2 = noise.map((_, k) => { let q = 0, c = 0; for (let j = Math.max(0, k - 3); j <= Math.min(H - 1, k + 3); j++) { q += noise[j]; c++; } return q / c + 1e-12; });
  const out = new Float32Array(x.length), prev = new Float64Array(H).fill(1), g = new Float64Array(H);
  for (let t = 0; t < count; t++) {
    const o = t * H, next = Math.min(count - 1, t + 1) * H;
    for (let k = 0; k < H; k++) { const now = Math.max(0, Math.max(P[o + k], .5 * P[next + k]) / N2[k] - 1), snr = .9 * prev[k] + .1 * now, w = Math.max(snr, .6 * now); g[k] = Math.max(.25, (w / (1 + w)) ** .8); prev[k] = g[k] * g[k] * P[o + k] / N2[k]; }
    re.fill(0); im.fill(0); for (let k = 0; k < H; k++) { const v = (g[Math.max(0, k - 1)] + 2 * g[k] + g[Math.min(H - 1, k + 1)]) / 4; re[k] = spec[(o + k) * 2] * v; im[k] = spec[(o + k) * 2 + 1] * v; if (k && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; } }
    fft.run(re, im, true); for (let i = 0, p = t * HOP - N / 2; i < N; i++, p++) if (p >= 0 && p < out.length) out[p] += re[i] * WIN[i] / 2;
  }
  return out;
}

/* Голос на проміжку [from, to): окремо для видалення з доріжки (cut) і чистіший для зразка (clean).
   busy: де ще хтось говорить (у відліках). З решти кадрів довкола дізнаємося, як звучить тло. */
export function voice(src, rate, from, to, busy = []) {
  const around = Math.round(3 * rate), a = Math.max(0, from - around), b = Math.min(src.L.length, to + around);
  const count = Math.ceil((b - a) / HOP) + 1, s = spectra(src, a, count), pad = Math.round(.12 * rate);
  const talk = new Uint8Array(count), list = [...busy, [from, to]];
  for (let t = 0; t < count; t++) { const p = a + t * HOP; for (const [x, y] of list) if (p > x - pad && p < y + pad) { talk[t] = 1; break; } }
  const mid = new Float32Array(count * H), trust = src.C ? 1 : centred(s, rate, Math.max(0, Math.floor((from - a) / HOP)), Math.min(count, Math.ceil((to - a) / HOP)));
  for (let i = 0; i < mid.length; i++) mid[i] = Math.max(0, Math.hypot(s.mr[i], s.mi[i]) - trust * s.side[i]);

  // тло посередині: середній рівень кожної частоти до й після, ближче важить більше
  const before = new Float64Array(H), after = new Float64Array(H); let wb = 0, wa = 0;
  const first = (from - a) / HOP, last = (to - a) / HOP;
  for (let t = 0; t < count; t++) {
    if (talk[t]) continue;
    const early = t < (first + last) / 2, far = (early ? first - t : t - last) * HOP / rate, w = Math.exp(-Math.max(0, far) / 1.2);
    const acc = early ? before : after;
    for (let k = 0, o = t * H; k < H; k++) acc[k] += w * mid[o + k];
    if (early) wb += w; else wa += w;
  }
  const quiet = new Float64Array(H);
  if (wb < 4 && wa < 4) {                                      // суцільна розмова: тло там, де найтихіше
    const col = new Float32Array(count);
    for (let k = 0; k < H; k++) { for (let t = 0; t < count; t++) col[t] = mid[t * H + k]; col.sort(); quiet[k] = 1.6 * col[Math.floor(count * .12)]; }
  }
  const smooth = v => { const out = new Float64Array(H); for (let k = 0; k < H; k++) { let q = 0, c = 0; for (let j = Math.max(0, k - 2); j <= Math.min(H - 1, k + 2); j++) { q += v[j]; c++; } out[k] = q / c; } return out; };
  const B0 = smooth(before.map(x => x / (wb || 1))), B1 = smooth(after.map(x => x / (wa || 1)));

  const t0 = Math.max(0, Math.floor((from - a) / HOP) - 2), t1 = Math.min(count, Math.ceil((to - a) / HOP) + 3), low = Math.ceil(90 / rate * N);
  const cut = new Float32Array(to - from), clean = new Float32Array(to - from), re = new Float64Array(N), im = new Float64Array(N);
  const gc = new Float64Array(H), gv = new Float64Array(H), held = new Float64Array(H);
  for (let t = t0; t < t1; t++) {
    const u = clamp((t - first) / Math.max(1, last - first), 0, 1), o = t * H;
    for (let k = 0; k < H; k++) {
      const m = Math.hypot(s.mr[o + k], s.mi[o + k]) + 1e-9, base = wb < 4 && wa < 4 ? quiet[k] : wb < 4 ? B1[k] : wa < 4 ? B0[k] : B0[k] * (1 - u) + B1[k] * u;
      gc[k] = k < low ? 0 : clamp((mid[o + k] - base) / m, 0, 1);
      const g = k < low ? 0 : clamp((mid[o + k] - 1.9 * base) / m, 0, 1);
      gv[k] = held[k] = Math.max(g, held[k] * .55);            // без «булькання»: згасає поступово
    }
    re.fill(0); im.fill(0);
    for (let k = 0; k < H; k++) {                              // дві дійсні хвилі за одне перетворення
      const l = Math.max(0, k - 1), r = Math.min(H - 1, k + 1), v = (gv[l] + 2 * gv[k] + gv[r]) / 4, c = gc[k];
      const xr = s.mr[o + k] * c, xi = s.mi[o + k] * c, yr = s.mr[o + k] * v, yi = s.mi[o + k] * v;
      re[k] = xr - yi; im[k] = xi + yr;
      if (k && k < N / 2) { re[N - k] = xr + yi; im[N - k] = yr - xi; }
    }
    fft.run(re, im, true);
    for (let i = 0, p = a + t * HOP - N / 2 - from; i < N; i++, p++) if (p >= 0 && p < cut.length) { cut[p] += re[i] * WIN[i] / 2; clean[p] += im[i] * WIN[i] / 2; }
  }
  return { cut, clean };
}

/* Де говорять: рівень голосу кожні 20 мс і відрізки мовлення (у секундах від початку шматка) */
export const STEP = .02;
export function activity(src, rate) {
  const hop = Math.round(STEP * rate), count = Math.floor(src.L.length / hop), lev = new Float32Array(count), full = new Float32Array(count);
  const re = new Float64Array(1024), im = new Float64Array(1024), f = activity.fft ||= new Fft(1024), w = activity.win ||= Float64Array.from({ length: 1024 }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / 1024));
  const k0 = Math.round(220 / rate * 1024), k1 = Math.round(3800 / rate * 1024);
  for (let t = 0; t < count; t++) {
    for (let i = 0, p = t * hop + (hop >> 1) - 512; i < 1024; i++, p++) {
      const ok = p >= 0 && p < src.L.length;
      re[i] = ok ? w[i] * (src.C ? src.C[p] : (src.L[p] + src.R[p]) / 2) : 0; im[i] = ok && !src.C ? w[i] * (src.L[p] - src.R[p]) / 2 : 0;
    }
    f.run(re, im);
    let e = 0, all = 0;
    for (let k = k0; k <= k1; k++) {
      const j = 1024 - k, m = Math.hypot(re[k] + re[j], im[k] - im[j]) / 2, s = Math.hypot(im[k] + im[j], re[j] - re[k]) / 2, c = Math.max(0, m - s);
      e += c * c; all += m * m + s * s;
    }
    lev[t] = Math.sqrt(e) / 400; full[t] = Math.sqrt(all) / 400;
  }
  return { lev, full };
}
/* Наскільки це схоже на мовлення: 0 на рівні тла довкола, 1 на рівні найгучнішого голосу поруч */
function pulse(lev) {
  const n = lev.length, d = Float32Array.from(lev, x => Math.max(-80, db(x))), win = 300, x = new Float32Array(n), loudEnough = new Uint8Array(n);
  const sm = d.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) { s += d[j]; c++; } return s / c; });
  for (let i = 0; i < n; i += 25) {
    const part = Float32Array.from(sm.subarray(Math.max(0, i - win), Math.min(n, i + win))).sort();
    const top = part[Math.floor(part.length * .95)], floor = Math.max(top - 24, part[Math.floor(part.length * .15)]), span = Math.max(9, top - floor);   // тиша поруч не має робити музику «голосом»
    for (let j = i; j < Math.min(n, i + 25); j++) { x[j] = (sm[j] - floor) / span; loudEnough[j] = sm[j] > -62 ? 1 : 0; }
  }
  return { x, loudEnough };
}
export function segments(lev) {                                // відрізки мовлення
  const n = lev.length, out = []; if (!n) return out;
  const { x, loudEnough } = pulse(lev); let on = -1, hush = 0;
  for (let i = 0; i <= n; i++) {
    const v = i < n ? x[i] : 0, ok = i < n && loudEnough[i];
    if (on < 0) { if (v > .5 && ok) { on = i; while (on > 0 && x[on - 1] > .3) on--; hush = 0; } }
    else if (i === n || v < .34 || !ok) { if (++hush >= 14 || i === n) { const end = i - hush + 1; if (end - on >= 10) out.push([on * STEP, end * STEP]); on = -1; } }
    else hush = 0;
  }
  return out;
}

/* Поставити межі репліки точно на початок і кінець звуку: сервіс вказує час лише приблизно.
   fence: де закінчується попередня й починається наступна репліка, далі не заходимо. */
export function snap(lev, start, end, fence = [0, Infinity], reach = .6) {
  const n = lev.length, { x } = lev.pulse ||= pulse(lev), at = s => Math.round(s / STEP);
  const lo = clamp(at(Math.max(start - reach, Math.min(start, fence[0]))), 0, n), hi = clamp(at(Math.min(end + reach, Math.max(end, fence[1]))), 0, n);
  if (hi - lo < 5) return [start, end];
  const v = Float32Array.from({ length: hi - lo }, (_, i) => clamp((x[lo + i] - .36) * 2.4, -.8, .8)), sum = new Float64Array(hi - lo + 1);
  for (let i = 0; i < v.length;) { let j = i; while (j < v.length && v[j] < 0) j++; if (i && j < v.length && j - i <= 14) v.fill(-.08, i, j); i = Math.max(j, i) + 1; }   // коротка пауза між складами не кінець репліки
  for (let i = 0; i < v.length; i++) sum[i + 1] = sum[i] + v[i];
  const s0 = at(start) - lo, e0 = at(end) - lo, far = reach / STEP; let best = -Infinity, bs = -1, be = 0;
  for (let i = Math.max(0, Math.floor(s0 - far)); i < Math.min(hi - lo, s0 + far); i++)
    for (let j = Math.max(i + 6, Math.floor(e0 - far)); j <= Math.min(hi - lo, e0 + far); j++) {
      const q = sum[j] - sum[i] - .1 * (Math.abs(i - s0) + Math.abs(j - e0));
      if (q > best) { best = q; bs = i; be = j; }
    }
  return bs < 0 ? [start, end] : [(lo + bs) * STEP, (lo + be) * STEP];
}

/* Звідки й докуди прибирати старий голос: репліка разом із хвостиками, які сервіс міг не згадати */
export function spread(lev, start, end, fence, most = .9) {
  const { x } = lev.pulse ||= pulse(lev), at = s => clamp(Math.round(s / STEP), 0, lev.length), lo = at(Math.max(fence[0], start - most)), hi = at(Math.min(fence[1], end + most));
  let a = at(start), b = at(end);
  for (let i = a, gap = 0; i > lo && gap < 14; i--) if (x[i - 1] > .3) { a = i - 1; gap = 0; } else gap++;
  for (let i = b, gap = 0; i < hi && gap < 14; i++) if (x[i] > .3) { b = i + 1; gap = 0; } else gap++;
  return [Math.min(start, a * STEP), Math.max(end, b * STEP)];
}

/* ---------- частота відліків ---------- */
export function resample(x, from, to) {
  if (from === to) return Float32Array.from(x);
  const step = from / to, cutoff = Math.min(1, to / from) * .96, half = Math.ceil(16 / cutoff), n = Math.floor(x.length / step), out = new Float32Array(n), Q = 512;
  const table = new Float64Array((half + 1) * Q + 2);
  for (let i = 0; i < table.length; i++) { const t = i / Q, u = t / half; table[i] = u >= 1 ? 0 : cutoff * (t ? Math.sin(Math.PI * t * cutoff) / (Math.PI * t * cutoff) : 1) * (.42 + .5 * Math.cos(Math.PI * u) + .08 * Math.cos(2 * Math.PI * u)); }
  for (let i = 0; i < n; i++) {
    const c = i * step, p = Math.floor(c); let s = 0;
    for (let j = Math.max(0, p - half + 1); j <= Math.min(x.length - 1, p + half); j++) { const d = Math.abs(c - j) * Q, q = d | 0; s += x[j] * (table[q] + (table[q + 1] - table[q]) * (d - q)); }
    out[i] = s;
  }
  return out;
}

/* ---------- готова репліка ---------- */
/* Прибрати тишу з країв. Спершу знаходимо впевнений голос, а тоді розширюємося на тихі звуки довкола: слово може
   починатися з ледь чутного «с» чи закінчуватися на «т» після крихітної паузи, і відрізати їх не можна. */
export function trim(x, rate, lead = .03, tail = .07) {
  const h = Math.round(.01 * rate), n = Math.floor(x.length / h), e = new Float32Array(n); let top = 0;
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * h; j < (i + 1) * h; j++) s += x[j] * x[j]; e[i] = Math.sqrt(s / h); if (e[i] > top) top = e[i]; }
  if (top < 1e-4) return x.subarray(0, 0);
  const lim = Math.max(top * .02, 6e-4), faint = Math.min(lim, Math.max(top * .003, 2.2 * Float32Array.from(e).sort()[Math.floor(n * .04)], 2e-4)); let a = 0, b = n - 1;
  while (a < n && !(e[a] > lim && e[Math.min(n - 1, a + 1)] > lim)) a++;
  while (b > a && !(e[b] > lim && e[Math.max(0, b - 1)] > lim)) b--;
  const grow = (i, d, most, gap) => { let last = i; for (let k = 1, hole = 0; k <= most; k++) { const j = i + d * k; if (j < 0 || j >= n) break; if (e[j] > faint) { last = j; hole = 0; } else if (++hole > gap) break; } return last; };
  a = grow(a, -1, 25, 4); b = grow(b, 1, 45, 11);
  const out = x.slice(Math.max(0, Math.round(a * h - lead * rate)), Math.min(x.length, Math.round((b + 1) * h + tail * rate))), f = Math.min(out.length >> 1, Math.round(.008 * rate)), g = Math.min(out.length >> 1, Math.round(.02 * rate));
  for (let i = 0; i < f; i++) out[i] *= i / f;
  for (let i = 0; i < g; i++) out[out.length - 1 - i] *= i / g;
  return out;
}

/* Змінити тривалість, не змінюючи висоти голосу: k > 1 швидше, k < 1 повільніше */
export function stretch(x, rate, k) {
  if (Math.abs(k - 1) < .012 || x.length < rate * .1) return Float32Array.from(x);
  const n = Math.round(.032 * rate) & ~1, hop = n / 2, reach = Math.round(.011 * rate), len = Math.round(x.length / k), out = new Float32Array(len + n), w = Float32Array.from({ length: n }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * (i + .5) / n));
  const at = p => p >= 0 && p < x.length ? x[p] : 0; let last = 0;
  for (let o = 0, i = 0; o < len + hop; o += hop, i++) {
    let best = Math.round(o * k);
    if (i) {                                                   // шукаємо місце, де хвиля продовжується найрівніше
      const want = last + hop, mid = best; let top = -Infinity;
      const score = (p, st) => { let s = 0, q = 1e-6; for (let j = 0; j < n; j += st) { const v = at(p + j); s += v * at(want + j); q += v * v; } return s / Math.sqrt(q); };
      for (let p = mid - reach; p <= mid + reach; p += 6) { const v = score(p, 6); if (v > top) { top = v; best = p; } }
      const rough = best; top = -Infinity;
      for (let p = rough - 5; p <= rough + 5; p++) { const v = score(p, 3); if (v > top) { top = v; best = p; } }
    }
    for (let j = 0, p = o - hop; j < n; j++, p++) if (p >= 0 && p < out.length) out[p] += at(best - hop + j) * w[j];
    last = best;
  }
  return out.slice(0, len);
}

/* Гучність так, як її чує вухо: лише кадри з мовленням, без низького гулу */
export function loud(x, rate) {
  let y = 0, p = 0; const a = Math.exp(-2 * Math.PI * 150 / rate), h = Math.round(.02 * rate), e = [];
  for (let i = 0; i + h <= x.length; i += h) { let s = 0; for (let j = i; j < i + h; j++) { y = a * (y + x[j] - p); p = x[j]; s += y * y; } e.push(s / h); }
  if (!e.length) return -90;
  const top = Math.max(...e), good = e.filter(v => v > top * .02);
  return 10 * Math.log10(good.reduce((s, v) => s + v, 0) / good.length + 1e-9);
}

/* Тембр: середній спектр за третинами октави, щоб дубляж звучав так само яскраво, як оригінал */
const BANDS = Array.from({ length: 21 }, (_, i) => 125 * 2 ** (i / 3));
export function tone(list, rate) {
  const acc = new Float64Array(H), re = new Float64Array(N), im = new Float64Array(N); let frames = [];
  for (const x of list) for (let i = 0; i + N <= x.length; i += N / 2) { let s = 0; for (let j = i; j < i + N; j++) s += x[j] * x[j]; frames.push([s, x, i]); }
  if (!frames.length) return null;
  const top = Math.max(...frames.map(f => f[0])); frames = frames.filter(f => f[0] > top * .01).slice(0, 1500);
  for (const [s, x, i] of frames) { for (let j = 0; j < N; j++) { re[j] = x[i + j] * WIN[j]; im[j] = 0; } fft.run(re, im); for (let k = 0; k < H; k++) acc[k] += (re[k] * re[k] + im[k] * im[k]) / s; }
  return BANDS.map(c => { let s = 1e-9; for (let k = Math.floor(c / 1.122 / rate * N), e = Math.ceil(c * 1.122 / rate * N); k <= Math.min(H - 1, e); k++) s += acc[k]; return 10 * Math.log10(s / frames.length); });
}
export function shade(x, rate, have, want, amount = .6, limit = 7) {
  if (!have || !want) return Float32Array.from(x);
  let d = want.map((w, i) => w - have[i]); const use = d.filter((_, i) => BANDS[i] > 250 && BANDS[i] < 6000), mean = use.reduce((s, v) => s + v, 0) / use.length;
  d = d.map(v => clamp((v - mean) * amount, -limit, limit)); d = d.map((v, i) => (d[Math.max(0, i - 1)] + 2 * v + d[Math.min(d.length - 1, i + 1)]) / 4);
  const g = Float64Array.from({ length: H }, (_, k) => { const p = clamp(3 * Math.log2(Math.max(1, k * rate / N) / 125), 0, BANDS.length - 1), i = Math.min(BANDS.length - 2, p | 0); return undb(d[i] + (d[i + 1] - d[i]) * (p - i)); });
  const out = new Float32Array(x.length), re = new Float64Array(N), im = new Float64Array(N);
  for (let t = -N + HOP; t < x.length; t += HOP) {
    for (let i = 0; i < N; i++) { const p = t + i; re[i] = p >= 0 && p < x.length ? x[p] * WIN[i] : 0; im[i] = 0; }
    fft.run(re, im);
    for (let k = 0; k < H; k++) { re[k] *= g[k]; im[k] *= g[k]; if (k && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; } }
    fft.run(re, im, true);
    for (let i = 0; i < N; i++) { const p = t + i; if (p >= 0 && p < x.length) out[p] += re[i] * WIN[i] / 2; }
  }
  return out;
}

export function wav(x, rate) {                                 // 16 біт, один канал
  const b = new Uint8Array(44 + x.length * 2), d = new DataView(b.buffer), put = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
  put(0, 'RIFF'); d.setUint32(4, 36 + x.length * 2, true); put(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
  d.setUint32(24, rate, true); d.setUint32(28, rate * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); put(36, 'data'); d.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) d.setInt16(44 + i * 2, clamp(Math.round(x[i] * 32767), -32768, 32767), true);
  return b;
}
