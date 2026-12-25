// Журнал роботи: який крок іде, скільки він тривав і чи завмирав екран. Якщо телефон закриє додаток посеред роботи,
// після запуску видно, на якому саме кроці. Лежить лише в телефоні.
import { memory, comma } from './util.js';

const TICK = 250; let log = null, timer = 0, was = 0, beats = 0, line = Promise.resolve(), sick = null, bad = [];
const save = () => { const copy = structuredClone(log); return line = line.then(() => memory.put('files', 'trail', copy, true)); };
const now = () => (Date.now() - log.when) / 1000;
function beat() {
  const t = performance.now(), late = t - was - TICK; was = t; if (!log || document.hidden) return;
  const s = log.steps.at(-1); log.alive = now(); if (s && late > s.lag) s.lag = Math.round(late);
  if (sick) { if (late > 400) bad.push([t, late]); bad = bad.filter(x => x[0] > t - 12000); if (bad.reduce((n, x) => n + x[1], 0) > 6000) { const f = sick; sick = null; log.steps.at(-1).choked = true; f(); } }
  if (++beats % 8 === 0) save();
}
/** onsick викликається, коли екран надовго завмирає: тоді роботу краще спинити, ніж вішати телефон */
export function begin(job, onsick) { log = { job, when: Date.now(), steps: [], alive: 0, open: true }; sick = onsick || null; bad = []; beats = 0; clearInterval(timer); was = performance.now(); timer = setInterval(beat, TICK); }
export function step(name) { if (!log) return; const s = log.steps.at(-1); if (s?.name === name) return; if (s) s.secs = now() - s.at; log.steps.push({ name, at: now(), secs: 0, lag: 0 }); return save(); }
/** Подробиці останньої роботи рушія: з них видно, як швидко й чи справді він говорить */
export function extra(text) { if (log) log.extra = text; }
export function end(how) { if (!log) return; clearInterval(timer); const s = log.steps.at(-1); if (s) s.secs = now() - s.at; log.alive = now(); log.open = false; log.how = how; save(); const l = log; log = null; return l; }
export const last = () => memory.get('files', 'trail');

/** Журнал словами */
export function tell(l) {
  const at = new Date(l.when).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' }), many = l.steps.length > 12 ? [...l.steps.slice(0, 4), null, ...l.steps.slice(-7)] : l.steps, end = l.steps.at(-1);
  return `${at}, ${l.job}: ` + many.map(s => s ? `${s.name} ${comma(l.open && s === end ? l.alive - s.at : s.secs)} с${s.lag > 300 ? ` (екран завмирав на ${comma(s.lag / 1000)} с)` : ''}` : '…').join(', ') + (l.open ? ', далі обірвалося.' : l.how ? `. ${l.how}` : '.') + (l.extra ? ` Рушій: ${l.extra}.` : '');
}
