// Окремий потік для обробки звуку, щоб екран не завмирав
import * as D from './dsp.js';

const jobs = {
  /* рівні для доріжки на екрані, де говорять, і стиснений звук для розпізнавання: голос трохи гучніший за музику */
  scan(src, rate) {
    const { lev, full } = D.activity(src, rate), mono = new Float32Array(src.L.length);
    for (let i = 0; i < mono.length; i++) mono[i] = src.C ? src.C[i] + (src.L[i] + src.R[i]) * .2 : (src.L[i] + src.R[i]) / 2;
    return { lev, full, mono: D.resample(mono, rate, 16000) };
  },
  lift(src, rate, from, to, busy) {
    const v = D.voice(src, rate, from, to, busy), rest = new Float32Array(to - from);
    for (let i = 0; i < rest.length; i++) { const p = from + i; rest[i] = (src.L[p] + src.R[p]) / 2 - v.cut[i]; }
    return { ...v, loud: D.loud(v.clean, rate), under: D.loud(rest, rate) };
  },
  seat: (src, rate, list) => D.seat(src, rate, list),
  calm: (x, rate, list) => D.calm(x, rate, i => list.some(([a, b]) => i >= a && i < b)),
  trim: (x, rate, lead, tail) => D.trim(x, rate, lead, tail),
  tone: (list, rate) => D.tone(list, rate),
  resample: (x, a, b) => D.resample(x, a, b),
  /* вдягнути готову репліку: тривалість, тембр, гучність, частота відліків */
  dress({ raw, rate, out, speed, have, want, level }) {
    let x = D.stretch(raw, rate, speed);
    if (have && want) x = D.shade(x, rate, have, want);
    if (out !== rate) x = D.resample(x, rate, out);
    const g = 10 ** (Math.max(-20, Math.min(20, level - D.loud(x, out))) / 20); let top = 0;
    for (let i = 0; i < x.length; i++) { x[i] *= g; const a = Math.abs(x[i]); if (a > top) top = a; }
    if (top > .97) for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > .7) x[i] = Math.sign(x[i]) * (.7 + .27 * Math.tanh((a - .7) / .27)); }
    return x;
  }
};
const buffers = (v, set = new Set()) => { if (ArrayBuffer.isView(v)) set.add(v.buffer); else if (v && typeof v === 'object') for (const x of Object.values(v)) buffers(x, set); return set; };
onmessage = ({ data: { id, fn, args } }) => {
  try { const r = jobs[fn](...args); postMessage({ id, r }, [...buffers(r)]); }
  catch (e) { postMessage({ id, e: String(e?.stack || e) }); }
};
