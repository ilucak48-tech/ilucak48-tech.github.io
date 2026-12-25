// Читання й запис MP4/MOV просто в браузері. Кадри відео копіюються як є, без перетискання.
import { Oops } from './util.js';

const cc = (d, o) => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));
const u64 = (d, o) => d.getUint32(o) * 2 ** 32 + d.getUint32(o + 4);
const read = async (file, from, to) => new DataView(await file.slice(from, to).arrayBuffer());

/* Файл із галереї на Android лежить за системним посередником: кожне звернення до нього дороге, а сотні підряд
   вішають увесь телефон. Тому читаємо великими шматками, по черзі, і ніколи не складаємо відео з дрібних посилань на файл. */
export class Window {
  constructor(src, size = 8 << 20) { this.src = src; this.size = size; this.a = this.b = 0; this.data = null; }
  async bytes(a, b) {                                          // b - a не більше за size
    if (this.src instanceof Uint8Array) return this.src.subarray(a, b);
    if (a < this.a || b > this.b) { const d = new Uint8Array(await this.src.slice(a, Math.min(this.src.size, a + this.size)).arrayBuffer()); this.data = d; this.a = a; this.b = a + d.length; }
    return this.data.subarray(a - this.a, b - this.a);
  }
}

function kids(d, from, to) {
  const list = [];
  for (let o = from; o + 8 <= to;) {
    let size = d.getUint32(o), head = 8;
    if (size === 1 && o + 16 <= to) { size = u64(d, o + 8); head = 16; }
    if (size < head || o + size > to) break;
    list.push({ type: cc(d, o + 4), at: o, body: o + head, end: o + size });
    o += size;
  }
  return list;
}
const find = (d, box, ...path) => { for (const t of path) box = box && kids(d, box.body, box.end).find(b => b.type === t); return box; };

async function topBoxes(file) {
  const list = [], w = new Window(file, 1 << 16);
  for (let o = 0; o + 8 <= file.size;) {
    const h = await w.bytes(o, Math.min(file.size, o + 16)), d = new DataView(h.buffer, h.byteOffset, h.length);
    let size = d.getUint32(0), head = 8;
    const type = cc(d, 4);
    if (size === 1 && d.byteLength >= 16) { size = u64(d, 8); head = 16; } else if (size === 0) size = file.size - o;
    if (size < head || !/^[\x20-\x7e\xa9]{4}$/.test(type)) break;
    const b = { type, at: o, size, head }; list.push(b);
    if (type === 'moof' && size <= w.size) b.data = new DataView((await w.bytes(o, o + size)).slice().buffer);
    o += size;
  }
  return list;
}

const PCM = /^(sowt|twos|lpcm|in24|in32|fl32|fl64|raw |NONE|ipcm|fpcm|ulaw|alaw)$/;
function readTrack(d, trak, src) {
  const at = (...p) => find(d, trak, ...p);
  const hdlr = at('mdia', 'hdlr'), head = at('tkhd'), md = at('mdia', 'mdhd'), stbl = at('mdia', 'minf', 'stbl');
  const kind = hdlr && { vide: 'video', soun: 'audio' }[cc(d, hdlr.body + 8)];
  if (!kind || !head || !md || !stbl) return null;
  const v = d.getUint8(head.body) === 1, m = d.getUint8(md.body) === 1, g = t => find(d, stbl, t), sd = g('stsd');
  const t = {
    kind, src, id: d.getUint32(head.body + (v ? 20 : 12)),
    shape: new Uint8Array(d.buffer.slice(head.body + (v ? 52 : 40), head.body + (v ? 96 : 84))),   // поворот і розмір кадру
    scale: d.getUint32(md.body + (m ? 20 : 12)), lang: d.getUint16(md.body + (m ? 32 : 20)),
    stsd: new Uint8Array(d.buffer.slice(sd.at, sd.end)), codec: cc(d, sd.body + 12), edits: [], n: 0
  };
  const el = at('edts', 'elst');
  if (el) {
    const wide = d.getUint8(el.body) === 1, count = d.getUint32(el.body + 4);
    for (let i = 0, o = el.body + 8; i < count; i++, o += wide ? 20 : 12)
      t.edits.push(wide ? { len: u64(d, o), from: d.getInt32(o + 8) * 2 ** 32 + d.getUint32(o + 12) } : { len: d.getUint32(o), from: d.getInt32(o + 4) });
  }
  if (PCM.test(t.codec)) { t.pcm = true; return t; }

  const sz = g('stsz'), z2 = g('stz2'), n = t.n = sz ? d.getUint32(sz.body + 8) : z2 ? d.getUint32(z2.body + 8) : 0;
  shape(t, n);
  if (!n) return t;
  if (sz) { const same = d.getUint32(sz.body + 4); for (let i = 0; i < n; i++) t.size[i] = same || d.getUint32(sz.body + 12 + i * 4); }
  else { const bits = d.getUint8(z2.body + 7), o = z2.body + 12; for (let i = 0; i < n; i++) t.size[i] = bits === 16 ? d.getUint16(o + i * 2) : bits === 8 ? d.getUint8(o + i) : i % 2 ? d.getUint8(o + (i >> 1)) & 15 : d.getUint8(o + (i >> 1)) >> 4; }
  const runs = (type, put) => { const b = g(type); if (!b) return; const c = d.getUint32(b.body + 4); for (let r = 0, i = 0; r < c; r++) { const k = d.getUint32(b.body + 8 + r * 8), x = d.getInt32(b.body + 12 + r * 8); for (let j = 0; j < k && i < n; j++) put[i++] = x; } };
  runs('stts', t.dur); runs('ctts', t.cto);
  const ss = g('stss');
  if (ss) { t.sync.fill(0); for (let i = d.getUint32(ss.body + 4); i--;) t.sync[d.getUint32(ss.body + 8 + i * 4) - 1] = 1; }
  const co = g('stco') || g('co64'), far = co.type === 'co64', chunks = d.getUint32(co.body + 4), sc = g('stsc').body, rows = d.getUint32(sc + 4);
  for (let r = 0, s = 0; r < rows; r++) {
    const o = sc + 8 + r * 12, first = d.getUint32(o), per = d.getUint32(o + 4), desc = d.getUint32(o + 8), last = r + 1 < rows ? d.getUint32(o + 12) - 1 : chunks;
    for (let c = first; c <= last && s < n; c++)
      for (let k = 0, p = far ? u64(d, co.body + c * 8) : d.getUint32(co.body + 4 + c * 4); k < per && s < n; k++, s++) { t.at[s] = p; t.desc[s] = desc; p += t.size[s]; }
  }
  return t;
}
function shape(t, n) {                                         // порожні таблиці кадрів
  t.n = n; t.size = new Uint32Array(n); t.at = new Float64Array(n); t.dur = new Uint32Array(n); t.cto = new Int32Array(n);
  t.sync = new Uint8Array(n).fill(1); t.desc = new Uint16Array(n).fill(1);
  return t;
}

/* Фрагментовані MP4 (так зберігають деякі програми): таблиця кадрів розкидана по файлу */
async function readFragments(file, tops, d, root, tracks, scale) {
  const norm = {}, got = new Map(tracks.map(t => [t.id, { size: [], at: [], dur: [], cto: [], sync: [], desc: [], end: 0, base: null }]));
  for (const x of kids(d, find(d, root, 'mvex').body, find(d, root, 'mvex').end)) if (x.type === 'trex') norm[d.getUint32(x.body + 4)] = [8, 12, 16, 20].map(o => d.getUint32(x.body + o));
  for (const b of tops) {
    if (b.type !== 'moof') continue;
    const m = b.data || await read(file, b.at, b.at + b.size);
    let after = b.at;
    for (const traf of kids(m, b.head, b.size)) {
      if (traf.type !== 'traf') continue;
      const inside = kids(m, traf.body, traf.end), h = inside.find(x => x.type === 'tfhd'), fl = m.getUint32(h.body) & 0xffffff, id = m.getUint32(h.body + 4), a = got.get(id);
      let o = h.body + 8, base = fl & 0x20000 ? b.at : after, [desc, dur, size, flags] = norm[id] || [1, 0, 0, 0];
      if (fl & 1) { base = u64(m, o); o += 8; }
      if (fl & 2) { desc = m.getUint32(o); o += 4; }
      if (fl & 8) { dur = m.getUint32(o); o += 4; }
      if (fl & 16) { size = m.getUint32(o); o += 4; }
      if (fl & 32) flags = m.getUint32(o);
      const td = inside.find(x => x.type === 'tfdt');
      if (td && a) {
        const start = m.getUint8(td.body) ? u64(m, td.body + 4) : m.getUint32(td.body + 4);
        if (a.base === null) a.base = start; else if (start > a.end) a.dur[a.dur.length - 1] += start - a.end;
        a.end = start;
      }
      let p = base;
      for (const run of inside) {
        if (run.type !== 'trun') continue;
        const rf = m.getUint32(run.body) & 0xffffff, count = m.getUint32(run.body + 4);
        let q = run.body + 8, first = null;
        if (rf & 1) { p = base + m.getInt32(q); q += 4; }
        if (rf & 4) { first = m.getUint32(q); q += 4; }
        for (let i = 0; i < count; i++) {
          let du = dur, si = size, f = i || first === null ? flags : first, ct = 0;
          if (rf & 0x100) { du = m.getUint32(q); q += 4; }
          if (rf & 0x200) { si = m.getUint32(q); q += 4; }
          if (rf & 0x400) { f = m.getUint32(q); q += 4; }
          if (rf & 0x800) { ct = m.getInt32(q); q += 4; }
          if (a) { a.size.push(si); a.at.push(p); a.dur.push(du); a.cto.push(ct); a.sync.push(f & 0x10000 ? 0 : 1); a.desc.push(desc); a.end += du; }
          p += si;
        }
      }
      after = p;
    }
  }
  const starts = tracks.map(t => (got.get(t.id).base || 0) / t.scale), zero = Math.min(...starts);
  tracks.forEach((t, i) => {
    const a = got.get(t.id), old = t.n, keep = old ? { ...t } : null;
    if (!a.size.length) return;
    shape(t, old + a.size.length);
    for (const k of ['size', 'at', 'dur', 'cto', 'sync', 'desc']) { if (keep) t[k].set(keep[k]); t[k].set(a[k], old); }
    const late = starts[i] - zero;
    if (late > 0.001) t.edits = [{ len: Math.round(late * scale), from: -1 }, ...(t.edits.length ? t.edits : [{ len: 0, from: 0 }])];
  });
}

export async function openMp4(file, onlySound) {
  const tops = await topBoxes(file), moov = tops.find(b => b.type === 'moov');
  if (!tops.some(b => /^(ftyp|moov|mdat|wide|free|skip)$/.test(b.type))) throw new Oops('Потрібне відео MP4 або MOV. Збережіть цей файл як MP4 і виберіть ще раз.');
  const cutOff = 'Файл неповний: схоже, відео завантажилося не до кінця. Завантажте його ще раз.';
  if (!moov || moov.at + moov.size > file.size) throw new Oops(cutOff);
  const d = await read(file, moov.at, moov.at + moov.size), root = { body: moov.head, end: moov.size }, mv = find(d, root, 'mvhd');
  const scale = d.getUint32(mv.body + (d.getUint8(mv.body) ? 20 : 12)) || 1000;
  const tracks = kids(d, root.body, root.end).filter(b => b.type === 'trak').map(b => readTrack(d, b, file)).filter(Boolean);
  if (tracks.some(t => /^(encv|enca|drm[is])$/.test(t.codec))) throw new Oops('Це відео захищене від копіювання, тому опрацювати його не можна.');
  if (find(d, root, 'mvex')) await readFragments(file, tops, d, root, tracks, scale);
  const video = tracks.filter(t => t.kind === 'video' && t.n).sort((a, b) => b.n - a.n)[0], audio = tracks.find(t => t.kind === 'audio' && t.n);
  if (!video && !onlySound) throw new Oops('У цьому файлі немає відео. Виберіть інший.');
  if (!audio) throw new Oops(tracks.some(t => t.pcm) ? 'Звук у цьому відео записано без стиснення. Збережіть відео як звичайний MP4 і виберіть ще раз.' : 'У цьому відео немає звуку, тож перекладати нічого.');
  for (const t of [video, audio]) if (t) for (let i = 0; i < t.n; i++) if (t.at[i] + t.size[i] > file.size) throw new Oops(cutOff);
  const ft = tops.find(b => b.type === 'ftyp');
  return { video, audio, scale, secs: Math.max(video ? shown(video, scale) : 0, shown(audio, scale)) / scale, ftyp: ft ? new Uint8Array(await file.slice(ft.at, ft.at + ft.size).arrayBuffer()) : FTYP };
}

/* ------------------------------------------------------------------ *
 *  MP4: запис. Кадри відео копіюються як є, без перетискання.
 * ------------------------------------------------------------------ */
export const chars = s => Uint8Array.from(s, c => c.charCodeAt(0));
export const join = (...p) => { const out = new Uint8Array(p.reduce((s, x) => s + x.length, 0)); let o = 0; for (const x of p) { out.set(x, o); o += x.length; } return out; };
export const words = list => { const a = new Uint8Array(list.length * 4), d = new DataView(a.buffer); for (let i = 0; i < list.length; i++) d.setUint32(i * 4, list[i]); return a; };
export const box = (type, ...p) => join(words([8 + p.reduce((s, x) => s + x.length, 0)]), chars(type), ...p);
export const full = (type, ver, flags, ...p) => box(type, words([ver * 2 ** 24 + flags]), ...p);
export const FTYP = box('ftyp', chars('isom'), words([512]), chars('isomiso2avc1mp41'));
const PLAIN = words([65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000]);

export const media = t => { let s = 0; for (let i = 0; i < t.n; i++) s += t.dur[i]; return s; };
export const editLen = (t, e, scale) => Math.round(e.len || Math.max(0, media(t) - Math.max(0, e.from)) / t.scale * scale);
export const shown = (t, scale) => t.edits.length ? t.edits.reduce((s, e) => s + editLen(t, e, scale), 0) : Math.round(media(t) / t.scale * scale);

export function cut(t, secs, scale) {                                 // лишити перші secs секунд
  let end = secs * t.scale, edits = t.edits;
  if (edits.length) {
    let left = Math.round(secs * scale); end = 0; edits = [];
    for (const e of t.edits) {
      if (left <= 0) break;
      const len = Math.min(editLen(t, e, scale), left);
      edits.push({ len, from: e.from }); left -= len;
      if (e.from >= 0) end = Math.max(end, e.from + len / scale * t.scale);
    }
  }
  let n = 0;
  for (let dts = 0; n < t.n && dts < end; n++) dts += t.dur[n];
  return { ...t, n, edits };
}
function chunksOf(t) {                                         // кадри групуємо приблизно по пів секунди
  const list = []; let c = null, time = 0;
  for (let i = 0; i < t.n; i++) {
    if (!c || c.len >= t.scale / 2 || c.desc !== t.desc[i]) list.push(c = { first: i, n: 0, len: 0, bytes: 0, time, desc: t.desc[i], at: 0 });
    c.n++; c.len += t.dur[i]; c.bytes += t.size[i]; time += t.dur[i];
  }
  return list;
}
function trakBox({ t, id, media, edits, shown, chunks }, wide) {
  const audio = t.kind === 'audio', rle = v => { const out = []; for (let i = 0; i < t.n; i++) { const k = out.length; if (k && out[k - 1] === v[i]) out[k - 2]++; else out.push(1, v[i]); } return out; };
  const table = (type, ver, rows, per) => full(type, ver, 0, words([rows.length / per]), words(rows));
  const syncs = [], sc = [];
  for (let i = 0; i < t.n; i++) if (t.sync[i]) syncs.push(i + 1);
  chunks.forEach((c, i) => { const k = sc.length; if (!k || sc[k - 2] !== c.n || sc[k - 1] !== c.desc) sc.push(i + 1, c.n, c.desc); });
  const ct = rle(t.cto);
  const stbl = [t.stsd, table('stts', 0, rle(t.dur), 2)];
  if (ct.length > 2 || ct[1]) stbl.push(table('ctts', ct.some((x, i) => i % 2 && x < 0) ? 1 : 0, ct, 2));
  if (syncs.length < t.n) stbl.push(table('stss', 0, syncs, 1));
  stbl.push(table('stsc', 0, sc, 3), full('stsz', 0, 0, words([0, t.n]), words(t.size.subarray(0, t.n))),
    wide ? table('co64', 0, chunks.flatMap(c => [Math.floor(c.at / 2 ** 32), c.at % 2 ** 32]), 2) : table('stco', 0, chunks.map(c => c.at), 1));
  return box('trak',
    full('tkhd', 0, 7, words([0, 0, id, 0, shown, 0, 0, 0, audio ? 0x1000000 : 0]), audio ? join(PLAIN, words([0, 0])) : t.shape),
    ...(edits.length ? [box('edts', table('elst', 0, edits.flatMap(e => [e.len, e.from, 65536]), 3))] : []),
    box('mdia', full('mdhd', 0, 0, words([0, 0, t.scale, media, t.lang * 65536])),
      full('hdlr', 0, 0, words([0]), chars(audio ? 'soun' : 'vide'), words([0, 0, 0]), chars(audio ? 'SoundHandler\0' : 'VideoHandler\0')),
      box('minf', audio ? full('smhd', 0, 0, words([0])) : full('vmhd', 0, 1, words([0, 0])), box('dinf', full('dref', 0, 0, words([1]), full('url ', 0, 1))), box('stbl', ...stbl))));
}
export async function buildMp4({ ftyp = FTYP, scale, tracks, type }) {
  const plan = tracks.map((t, i) => {
    const edits = t.edits.map(e => ({ from: e.from, len: editLen(t, e, scale) })), real = edits.findIndex(e => e.from >= 0);
    const lead = real < 0 ? 0 : edits.slice(0, real).reduce((s, e) => s + e.len, 0) / scale - edits[real].from / t.scale;
    return { t, id: i + 1, media: media(t), edits, shown: shown(t, scale), lead, chunks: chunksOf(t) };
  });
  const order = plan.flatMap(p => p.chunks.map(c => ({ p, c, when: p.lead + c.time / p.t.scale }))).sort((a, b) => a.when - b.when || a.p.id - b.p.id);
  const total = order.reduce((s, x) => s + x.c.bytes, 0), wide = total > 4.2e9;
  const moov = base => {
    for (const { c } of order) { c.at = base; base += c.bytes; }
    return box('moov', full('mvhd', 0, 0, words([0, 0, scale, Math.max(...plan.map(p => p.shown)), 65536, 0x1000000, 0, 0]), PLAIN, words([0, 0, 0, 0, 0, 0, plan.length + 1])), ...plan.map(p => trakBox(p, wide)));
  };
  const head = moov(ftyp.length + moov(0).length + (wide ? 16 : 8)), mdat = wide ? join(words([1]), chars('mdat'), words([Math.floor((total + 16) / 2 ** 32), (total + 16) % 2 ** 32])) : join(words([total + 8]), chars('mdat'));
  const parts = [], shelf = new Uint8Array(4 << 20), windows = new Map(); let fill = 0;
  const flush = () => { if (fill) parts.push(new Blob([shelf.subarray(0, fill)])); fill = 0; };
  const put = u => { while (u.length) { const n = Math.min(u.length, shelf.length - fill); shelf.set(u.subarray(0, n), fill); fill += n; u = u.subarray(n); if (fill === shelf.length) flush(); } };
  put(ftyp); put(head); put(mdat);
  for (const { p: { t }, c } of order) {
    if (!windows.has(t.src)) windows.set(t.src, new Window(t.src)); const w = windows.get(t.src);
    for (let i = c.first, a = t.at[i], b = a; i <= c.first + c.n; i++) {
      if (i < c.first + c.n && t.at[i] === b) { b += t.size[i]; continue; }
      for (let p = a; p < b; p += w.size) put(await w.bytes(p, Math.min(b, p + w.size)));
      if (i < c.first + c.n) { a = t.at[i]; b = a + t.size[i]; }
    }
  }
  flush();
  return new Blob(parts, { type });
}

export const sound = (type, channels, bits, rate, extra) => full('stsd', 0, 0, words([1]), box(type, words([0, 1, 0, 0, channels * 65536 + bits, 0, rate < 65536 ? rate * 65536 : 0]), extra));
export const trackOf = (src, rate, sizes, durs, stsd, from) => {
  const t = shape({ kind: 'audio', src, scale: rate, lang: 0x55c4, stsd, edits: from }, sizes.length);
  let at = 0; for (let i = 0; i < t.n; i++) { t.size[i] = sizes[i]; t.dur[i] = durs[i]; t.at[i] = at; at += sizes[i]; }
  return t;
};
