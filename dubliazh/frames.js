// Кілька кадрів для Gemini, щоб він бачив, хто говорить. Розпаковуємо лише окремі ключові кадри, без другого програвача відео.
import { Window } from './mp4.js';
import { pause } from './util.js';

const hex = x => x.toString(16).padStart(2, '0');
function setup({ stsd: u }) {                                  // чим розпаковувати: AVC (H.264) або HEVC (H.265)
  const d = new DataView(u.buffer, u.byteOffset, u.length);
  for (let o = 102; o + 8 <= u.length;) {
    const n = d.getUint32(o), type = String.fromCharCode(...u.subarray(o + 4, o + 8)), b = u.slice(o + 8, o + n); if (n < 8) break;
    if (type === 'avcC') return { codec: 'avc1.' + hex(b[1]) + hex(b[2]) + hex(b[3]), description: b };
    if (type === 'hvcC') {
      let flags = 0; for (let i = 0; i < 32; i++) flags = (flags << 1 | b[2 + (31 - i >> 3)] >> (i & 7) & 1) >>> 0;
      const more = [...b.subarray(6, 12)]; while (more.length && !more.at(-1)) more.pop();
      return { codec: `hvc1.${['', 'A', 'B', 'C'][b[1] >> 6]}${b[1] & 31}.${flags.toString(16).toUpperCase()}.${b[1] & 32 ? 'H' : 'L'}${b[12]}${more.map(x => '.' + x.toString(16).toUpperCase()).join('')}`, description: b };
    }
    o += n;
  }
  return null;
}

/** Кадри, найближчі до times (секунди на шкалі відео): [{ at, jpeg }] */
export async function stills(mp4, times, signal, side = 640) {
  const t = mp4.video, conf = self.VideoDecoder ? setup(t) : null, out = []; if (!conf || !times.length) return out;
  try { if (!(await VideoDecoder.isConfigSupported(conf)).supported) return out; } catch { return out; }
  const real = t.edits.findIndex(e => e.from >= 0), late = real < 0 ? 0 : t.edits.slice(0, real).reduce((s, e) => s + e.len, 0) / mp4.scale - t.edits[real].from / t.scale;
  const keys = []; for (let i = 0, at = 0; i < t.n; at += t.dur[i++]) if (t.sync[i]) keys.push({ i, at: (at + t.cto[i]) / t.scale + late });
  const pick = new Set(); for (const x of times) { let best = null; for (const k of keys) if (!best || Math.abs(k.at - x) < Math.abs(best.at - x)) best = k; if (best && Math.abs(best.at - x) < 3) pick.add(best); }
  const d = new DataView(t.shape.buffer), turn = Math.atan2(d.getInt32(4), d.getInt32(0)), w = new Window(t.src, Math.max(1 << 20, ...[...pick].map(k => t.size[k.i])));
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  let got = null, bad = null; const dec = new VideoDecoder({ output: f => { got?.close(); got = f; }, error: e => bad = e });
  try {
    dec.configure(conf);
    for (const k of [...pick].sort((a, b) => a.at - b.at)) {
      if (signal.aborted) break;
      dec.decode(new EncodedVideoChunk({ type: 'key', timestamp: Math.round(k.at * 1e6), data: (await w.bytes(t.at[k.i], t.at[k.i] + t.size[k.i])).slice() }));
      await Promise.race([dec.flush(), pause(3000).then(() => { throw new Error('кадр не розпакувався'); })]); if (bad) throw bad; if (!got) continue;
      const W = got.displayWidth, H = got.displayHeight, z = Math.min(1, side / Math.max(W, H)), a = Math.round(W * z), b = Math.round(H * z), lies = Math.abs(Math.sin(turn)) > .5;
      c.width = lies ? b : a; c.height = lies ? a : b; g.translate(c.width / 2, c.height / 2); g.rotate(turn); g.drawImage(got, -a / 2, -b / 2, a, b); got.close(); got = null;
      out.push({ at: k.at, jpeg: c.toDataURL('image/jpeg', .62).split(',')[1] }); await pause(30);
    }
  } catch (e) { console.warn('кадри для Gemini:', e); }
  finally { got?.close(); if (dec.state !== 'closed') dec.close(); }
  return out;
}
