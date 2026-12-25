// Звук самого відео: читаємо шматками (довгий фільм не вміститься в пам'ять) і записуємо назад у AAC
import { Oops, pause } from './util.js';
import { buildMp4, editLen, sound, trackOf, box, full, join, words, Window } from './mp4.js';

/* Скільки насправді звучить один кадр. Телефони й месенджери записують тривалість кадрів нерівно (22, 25, 21 мс…), хоч самі кадри однакові.
   Тому беремо середнє й шукаємо найближчий справжній розмір: стільки-то відліків на такій-то частоті. */
const SIZES = [960, 1024, 1152, 1536, 1920, 2048].flatMap(n => [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000, 64000, 88200, 96000].map(r => n / r));
export function frameOf(dur, scale) {
  const mid = Float64Array.from(dur).sort()[dur.length >> 1] || 1; let sum = 0, n = 0; for (const d of dur) if (d < mid * 3) { sum += d; n++; }
  const mean = sum / n / scale, near = SIZES.reduce((a, b) => Math.abs(b - mean) < Math.abs(a - mean) ? b : a); return Math.abs(near / mean - 1) < .012 ? near : mean || 1024 / 44100;
}
const DRIFT = .045;                                            // на стільки звук може розійтися з картинкою непомітно

export class Original {
  /** flow: потрібен лише сам звук, без прив'язки до картинки, тож читаємо кадри поспіль */
  constructor(mp4, flow) {
    const t = this.t = mp4.audio, st = this.starts = new Float64Array(t.n + 1); this.scale = mp4.scale; this.rate = t.scale === 44100 ? 44100 : 48000;
    for (let i = 0; i < t.n; i++) st[i + 1] = st[i] + t.dur[i];
    const f = this.frame = frameOf(t.dur, t.scale);
    // Запис з екрана чи камери може мати пропуски: ділимо доріжку на відрізки, де кадри йдуть щільно.
    // Кожен стик чути, тому ділимо лише там, де час справді зсунувся, а не здригнувся на кілька кадрів.
    const late = (i, r) => st[i] / t.scale - r.at - (i - r.i0) * f, moved = (i, r) => { const w = []; for (let k = i; k < Math.min(t.n, i + 33); k++) w.push(late(k, r)); return Math.abs(w.sort((a, b) => a - b)[w.length >> 1]) > DRIFT; };
    this.runs = [{ i0: 0, at: 0 }];
    if (!flow) for (let i = 1, r = this.runs[0]; i < t.n; i++) if (Math.abs(late(i, r)) > DRIFT && moved(i, r)) this.runs.push(r = { i0: i, at: st[i] / t.scale });
    this.runs.forEach((r, k) => { const next = this.runs[k + 1]; r.i1 = next ? next.i0 : t.n; r.end = Math.min(next ? next.at : Infinity, r.at + (r.i1 - r.i0) * f); });
    this.parts = []; let p = 0;                                // де на шкалі відео лежить який шматок доріжки
    if (flow) this.parts.push({ at: 0, len: p = t.n * f, from: 0 });
    else for (const e of t.edits.length ? t.edits : [{ len: 0, from: 0 }]) { const len = editLen(t, e, mp4.scale) / mp4.scale; if (e.from >= 0) this.parts.push({ at: p, len, from: e.from / t.scale }); p += len; }
    this.secs = p;
  }

  /* Звук лежить у файлі впереміш із картинкою. Дістаємо його один раз, суцільними шматками, і далі тримаємо при собі. */
  #store = new Map(); #held = 0; #line = Promise.resolve();
  #block(k) {
    if (this.#store.has(k)) return this.#store.get(k);
    const { t } = this, a = k * 1024, b = Math.min(t.n, a + 1024), job = this.#line.catch(() => {}).then(async () => {
      let size = 0; for (let i = a; i < b; i++) size += t.size[i];
      const out = new Uint8Array(size), w = new Window(t.src); let o = 0;
      for (let i = a; i < b; i++) { out.set(await w.bytes(t.at[i], t.at[i] + t.size[i]), o); o += t.size[i]; }
      this.#held += size; for (const old of this.#store.keys()) { if (this.#held < 6e7 || old === k) break; const x = await this.#store.get(old); this.#held -= x.length; this.#store.delete(old); }
      return out;
    });
    this.#line = job; this.#store.set(k, job); job.catch(() => this.#store.delete(k)); return job;
  }
  async #decode(i0, i1) {                                      // звук кадрів від i0 до i1
    const { t } = this, cut = k => t[k].subarray(i0, i1), at = new Float64Array(i1 - i0); let size = 0;
    for (let i = i0; i < i1; i++) { at[i - i0] = size; size += t.size[i]; }
    const src = new Uint8Array(size);
    for (let k = i0 >> 10, o = 0; k << 10 < i1; k++) { const b = await this.#block(k); let skip = 0, take = 0; for (let i = k << 10, e = Math.min(t.n, i + 1024); i < e; i++) if (i < i0) skip += t.size[i]; else if (i < i1) take += t.size[i]; src.set(b.subarray(skip, skip + take), o); o += take; }
    const piece = { ...t, src, n: i1 - i0, edits: [], at, size: cut('size'), dur: cut('dur'), cto: cut('cto'), sync: cut('sync'), desc: cut('desc') };
    const bytes = await (await buildMp4({ scale: this.scale, tracks: [piece], type: 'audio/mp4' })).arrayBuffer();
    try { return await new OfflineAudioContext(2, 1, this.rate).decodeAudioData(bytes); }
    catch (e) { throw new Oops('Телефон не може прочитати звук цього відео. Збережіть відео як звичайний MP4 і виберіть ще раз.', `${t.codec}: ${e}`); }
  }

  /** Звук між t0 і t1 (секунди на шкалі відео): L і R, а для 5.1 ще й C, центральний канал із голосами. */
  async read(t0, t1) {
    const r = this.rate, n = Math.round((t1 - t0) * r), L = new Float32Array(n), R = new Float32Array(n); let C = null;
    for (const p of this.parts) for (const run of this.runs) {
      const shift = p.at - p.from, a = Math.max(t0, p.at, run.at + shift), b = Math.min(t1, p.at + p.len, run.end + shift); if (b - a < 1 / r) continue;
      const m = a - shift - run.at, i0 = Math.max(0, run.i0 + Math.floor(m / this.frame) - 4), i1 = Math.min(this.t.n, run.i0 + Math.ceil((b - shift - run.at) / this.frame) + 4);
      const buf = await this.#decode(i0, i1), skip = Math.round(((run.i0 - i0) * this.frame + m) * r), ch = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
      const to = Math.round((a - t0) * r), len = Math.min(Math.round((b - a) * r), n - to, buf.length - skip);
      if (len <= 0) continue;
      if (ch.length >= 6) {
        C ||= new Float32Array(n); const [l, rr, c, , sl, sr] = ch;
        for (let i = 0, q = skip, o = to; i < len; i++, q++, o++) { C[o] = .5 * c[q]; L[o] = .7 * l[q] + .5 * sl[q] + C[o]; R[o] = .7 * rr[q] + .5 * sr[q] + C[o]; }
      } else { const l = ch[0], q = ch[1] || l; L.set(l.subarray(skip, skip + len), to); R.set(q.subarray(skip, skip + len), to); }
      const soft = Math.min(len >> 1, Math.round(.006 * r)), ends = [a > t0 + 1e-6, b < t1 - 1e-6];       // край відрізка посеред звуку: плавно, без клацання
      for (const x of [L, R, C]) if (x) for (let i = 0; i < soft; i++) { if (ends[0]) x[to + i] *= i / soft; if (ends[1]) x[to + len - 1 - i] *= i / soft; }
    }
    return C ? { L, R, C } : { L, R };
  }
}

const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000];
const can = async c => { try { return !!(await AudioEncoder.isConfigSupported(c)).supported; } catch { return false; } };

/** Кодер готової доріжки. AAC відтворюється всюди; якщо браузер його не вміє, Opus. */
export async function makeEncoder(rate) {
  if (!self.AudioEncoder) throw new Oops('Цей браузер не вміє зберігати звук у відео. Оновіть Chrome.');
  const aac = { codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: 2, bitrate: 192000 }, opus = { codec: 'opus', sampleRate: rate, numberOfChannels: 2, bitrate: 160000 };
  const kind = await can(aac) ? 'aac' : await can(opus) ? 'opus' : null;
  if (!kind) throw new Oops('Цей браузер не вміє зберігати звук у відео. Оновіть Chrome.');
  let bad = null, desc = null, fed = 0; const out = [], durs = [], want = kind === 'aac' ? aac : opus;
  const enc = new AudioEncoder({
    error: e => bad = e,
    output(c, m) {
      const b = new Uint8Array(c.byteLength); c.copyTo(b); out.push(b); durs.push(c.duration || 0);
      const x = m?.decoderConfig?.description; if (x) desc = new Uint8Array(ArrayBuffer.isView(x) ? x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength) : x.slice(0));
    }
  });
  enc.configure(want);
  return {
    kind,
    async add(L, R) {
      for (let i = 0; i < L.length; i += 4096) {
        const n = Math.min(4096, L.length - i), d = new Float32Array(n * 2); d.set(L.subarray(i, i + n)); d.set(R.subarray(i, i + n), n);
        const a = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(fed / rate * 1e6), data: d });
        enc.encode(a); a.close(); fed += n;
        if (bad) throw bad;
        while (enc.encodeQueueSize > 24) { await pause(3); if (bad) throw bad; }
      }
    },
    async finish() {
      await enc.flush(); if (enc.state !== 'closed') enc.close();
      if (bad || !out.length) throw bad || new Error('кодер нічого не віддав');
      const sizes = out.map(b => b.length), blob = new Blob(out);
      if (kind === 'opus') {
        const h = desc && desc.length >= 19 ? desc : null, pre = h ? h[10] | h[11] << 8 : 312;
        const dops = box('dOps', [0, 2, pre >> 8, pre & 255], words([rate]), [0, 0, 0]);
        return { track: trackOf(blob, 48000, sizes, durs.map(d => Math.round(d * .048) || 960), sound('Opus', 2, 16, 48000, dops), [{ len: 0, from: pre }]), fed, pad: pre };
      }
      const asc = desc || (i => Uint8Array.of(16 | i >> 1, (i & 1) << 7 | 2 << 3))(RATES.indexOf(rate));
      const tag = (id, ...p) => { const b = join(...p); return join([id, 128, 128, 128, b.length], b); }, bps = words([want.bitrate, want.bitrate]);
      const esds = full('esds', 0, 0, tag(3, [0, 0, 0], tag(4, [64, 21, 0, 0, 0], bps, tag(5, asc)), tag(6, [2])));
      const guess = out.length * 1024 - 2048 >= fed ? 2048 : Math.max(0, out.length * 1024 - fed);
      return { track: trackOf(blob, rate, sizes, out.map(() => 1024), sound('mp4a', 2, 16, rate, esds), [{ len: 0, from: guess }]), fed, pad: 0 };
    }
  };
}

/** Кодери додають на початку трохи тиші, кожен по-своєму. Порівнюємо записане з тим, що давали, і ставимо точний зсув.
    probe: дві секунди звуку, які лежать у доріжці з моменту at. */
export async function settle({ track, fed, pad }, scale, rate, probe, at) {
  const len = Math.round(fed / rate * scale), r = track.scale, d0 = track.dur[0]; track.edits[0].len = len;
  const i0 = Math.max(0, Math.floor(at * r / d0) - 6), i1 = Math.min(track.n, i0 + Math.ceil((probe.length / rate * r + 9000) / d0) + 12), cut = k => track[k].subarray(i0, i1);
  let y; try { y = (await new OfflineAudioContext(2, 1, rate).decodeAudioData(await (await buildMp4({ scale, tracks: [{ ...track, n: i1 - i0, edits: [], size: cut('size'), at: cut('at'), dur: cut('dur'), cto: cut('cto'), sync: cut('sync'), desc: cut('desc') }], type: 'audio/mp4' })).arrayBuffer())).getChannelData(0); } catch { return false; }
  const base = Math.round(at * rate) - Math.round(i0 * d0 / r * rate); let best = 0, top = 0;
  const score = (d, st) => { let s = 0, p = 1e-9, q = 1e-9; for (let i = 0; i < probe.length; i += st) { const a = probe[i], c = y[base + d + i] || 0; s += a * c; p += a * a; q += c * c; } return s / Math.sqrt(p * q); };
  for (let d = -300; d < 5300; d += 3) { const v = score(d, 7); if (v > top) { top = v; best = d; } }
  let fine = best; top = 0; for (let d = best - 4; d <= best + 4; d++) { const v = score(d, 1); if (v > top) { top = v; fine = d; } }
  if (top < .6) return false;
  track.edits[0].from = Math.max(0, Math.round(fine / rate * r) + pad);
  return true;
}
