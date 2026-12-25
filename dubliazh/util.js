// Дрібниці, потрібні всюди
export const $ = id => document.getElementById(id);
export const pause = ms => new Promise(r => setTimeout(r, ms));
export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;

/** Помилка, яку можна показати людині: text звичайними словами, more для подробиць, kind щоб знати, що робити далі. */
export class Oops extends Error { constructor(text, more = '', kind = '') { super(text); this.more = more; this.kind = kind; } }

/* Два додатки живуть на одному сайті, тож у кожного своя назва в пам'яті: <html data-app="…"> */
const APP = globalThis.document?.documentElement.dataset.app || 'dub';
export const store = {                                         // дрібні налаштування
  get(k, or) { try { return JSON.parse(localStorage.getItem(APP + '.' + k)) ?? or; } catch { return or; } },
  set(k, v) { try { v == null ? localStorage.removeItem(APP + '.' + k) : localStorage.setItem(APP + '.' + k, JSON.stringify(v)); } catch {} }
};

export const plural = (n, one, few, many) => { const d = n % 10, h = n % 100; return `${n} ${d === 1 && h !== 11 ? one : d > 1 && d < 5 && (h < 12 || h > 14) ? few : many}`; };
export const span = s => { s = Math.max(1, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return [h && h + ' год', m && m + ' хв', !h && (s % 60 || !m) && s % 60 + ' с'].filter(Boolean).join(' '); };
export const stamp = s => { s = Math.max(0, s); const m = Math.floor(s / 60), h = Math.floor(m / 60), x = String(Math.floor(s % 60)).padStart(2, '0'); return h ? `${h}:${String(m % 60).padStart(2, '0')}:${x}` : `${m}:${x}`; };
export const comma = (x, d = 1) => x.toFixed(d).replace('.', ',');
export const percent = p => Math.round(p * 100) + ' %';
export const portion = p => Math.round(clamp(p || 0, 0, 1) * 1000) / 10 + '%';   // для стилів: там між числом і % пробілу бути не може

export function digest(s) {                                    // короткий відбиток рядка
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const ch of s) { const c = ch.codePointAt(0); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909); b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909);
  return ((2097151 & b) * 2 ** 32 + (a >>> 0)).toString(36);
}
export function base64(u) { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
export const toInt16 = x => { const o = new Int16Array(x.length); for (let i = 0; i < x.length; i++) o[i] = clamp(Math.round(x[i] * 32767), -32768, 32767); return o; };
export const toFloat = x => { const o = new Float32Array(x.length); for (let i = 0; i < x.length; i++) o[i] = x[i] / 32767; return o; };

/* Пам'ять телефона: репліки, голоси, готові записи й останнє відео, щоб нічого не пропало, коли додаток закриється */
let base;
const open = () => base ||= new Promise((yes, no) => {
  const q = indexedDB.open(APP === 'dub' ? 'dubliazh' : APP, 1);
  q.onupgradeneeded = () => { for (const n of ['projects', 'takes', 'files']) q.result.createObjectStore(n); };
  q.onsuccess = () => yes(q.result); q.onerror = () => no(q.error);
});
const ask = async (box, mode, f, sure) => { const b = await open(); return new Promise((yes, no) => { const t = b.transaction(box, mode, sure ? { durability: 'strict' } : {}), r = f(t.objectStore(box)); t.oncomplete = () => yes(r?.result); t.onerror = t.onabort = () => no(t.error); }); };
export const memory = {
  get: (box, key) => ask(box, 'readonly', s => s.get(key)).catch(() => undefined),
  put: (box, key, v, sure) => ask(box, 'readwrite', s => s.put(v, key), sure).catch(e => console.warn('не збережено', e)),
  drop: (box, key) => ask(box, 'readwrite', s => s.delete(key)).catch(() => {}),
  keys: box => ask(box, 'readonly', s => s.getAllKeys()).catch(() => []),
};
