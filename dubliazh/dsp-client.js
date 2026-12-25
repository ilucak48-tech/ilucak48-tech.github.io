// Виклик обробки в окремому потоці: await dsp.lift(...)
let worker, next = 1; const wait = new Map();
function start() {
  worker = new Worker(new URL('dsp-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => { const w = wait.get(data.id); wait.delete(data.id); data.e ? w.no(new Error(data.e)) : w.yes(data.r); };
  worker.onerror = e => { for (const w of wait.values()) w.no(new Error('обробка звуку: ' + (e.message || 'не запустилася'))); wait.clear(); worker = null; };
}
const move = args => args.flatMap(a => a && !ArrayBuffer.isView(a) && a.L ? [...new Set([a.L.buffer, a.R.buffer, a.C?.buffer].filter(Boolean))] : []);
export const dsp = new Proxy({}, { get: (_, fn) => (...args) => new Promise((yes, no) => { if (!worker) start(); const id = next++; wait.set(id, { yes, no }); worker.postMessage({ id, fn, args }, move(args)); }) });
