// Текст для голосу: поділ на фрази, числа й скорочення словами, запис звуками (МФА), щоб рушій вимовляв українські звуки, а не вгадував літери
const V = 'аеєиіїоуюя', ACUTE = '\u0301';

/* ------------------------------------------------------------------ *
 *  Фрази
 * ------------------------------------------------------------------ */
const SHORT = /(?:^|[\s(«"])(?:т|ст|вул|просп|бул|обл|р|рр|м|с|смт|ім|див|напр|тобто|акад|проф|доц|пан|гр|тов|стор|рис|табл|гл|розд|п|пп|і т|та ін|ін|грн|коп|тис|млн|млрд|хв|год|сек|кг|км|см|мм|[А-ЯҐЄІЇA-Z])\.$/u;
/** Прибрати сліди копіювання: переноси рядків посеред речення, м'які переноси, невидимі знаки */
export const clean = s => String(s).replace(/\r\n?/g, '\n').replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, '').replace(/[\u00a0\u2000-\u200a\u202f]/g, ' ')
  .replace(/([а-яґєії])-\n([а-яґєії])/gu, '$1$2').replace(/([^\n.!?…:;»")])\n(?=[а-яґєії(])/gu, '$1 ').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim();

const MOST = 200;
function halves(s) {                                           // довге речення ділимо там, де читець і так узяв би віддих
  if (s.length <= MOST) return [s];
  let best = -1, cost = Infinity;
  for (const m of s.matchAll(/(;|:| —| –|,)(?= )/g)) { const at = m.index + m[0].length, c = Math.abs(at - s.length / 2) + (m[1] === ',' ? 30 : 0); if (at > 30 && s.length - at > 20 && c < cost) { cost = c; best = at; } }
  if (best < 0) { best = s.lastIndexOf(' ', MOST); if (best < 40) return [s]; }
  return [...halves(s.slice(0, best).trim()), ...halves(s.slice(best).trim())];
}
/** Текст → [{ text, para }]: para означає початок нового абзацу */
export function phrases(raw) {
  const out = [];
  for (const block of clean(raw).split('\n')) {
    let first = true, from = 0; const cut = to => { const s = block.slice(from, to).trim(); from = to; if (!/[\p{L}\p{N}]/u.test(s)) return; for (const t of halves(s)) { out.push({ text: t, para: first }); first = false; } };
    for (const m of block.matchAll(/[.!?…]+[»"”)\]]*(?=\s|$)/gu)) {
      const end = m.index + m[0].length, next = block.slice(end).trimStart();
      if (m[0] === '.' && next && (SHORT.test(block.slice(from, end)) || /^[а-яґєії]/u.test(next))) continue;
      if (/^[»"”)\]]*$/.test(next) === false && /^[—–-] ?[а-яґєії]/u.test(next)) continue;         // «Ходімо!» — сказав він.
      cut(end);
    }
    cut(block.length);
  }
  return out;
}

/* ------------------------------------------------------------------ *
 *  Числа, скорочення, латинка
 * ------------------------------------------------------------------ */
const ONE = ['нуль', 'один', 'два', 'три', 'чотири', 'п\'ять', 'шість', 'сім', 'вісім', 'дев\'ять', 'десять', 'одинадцять', 'дванадцять', 'тринадцять', 'чотирнадцять', 'п\'ятнадцять', 'шістнадцять', 'сімнадцять', 'вісімнадцять', 'дев\'ятнадцять'];
const TEN = ['', '', 'двадцять', 'тридцять', 'сорок', 'п\'ятдесят', 'шістдесят', 'сімдесят', 'вісімдесят', 'дев\'яносто'], HUN = ['', 'сто', 'двісті', 'триста', 'чотириста', 'п\'ятсот', 'шістсот', 'сімсот', 'вісімсот', 'дев\'ятсот'];
const BIG = [null, ['f', 'тисяча', 'тисячі', 'тисяч'], ['m', 'мільйон', 'мільйони', 'мільйонів'], ['m', 'мільярд', 'мільярди', 'мільярдів']];
const form = (n, [, one, few, many]) => { const d = n % 10, h = n % 100; return d === 1 && h !== 11 ? one : d > 1 && d < 5 && (h < 12 || h > 14) ? few : many; };
function three(n, sex) {
  const w = [HUN[n / 100 | 0]]; n %= 100;
  if (n >= 20) { w.push(TEN[n / 10 | 0]); n %= 10; }
  if (n) w.push(n === 1 ? { f: 'одна', n: 'одне' }[sex] || 'один' : n === 2 && sex === 'f' ? 'дві' : ONE[n]);
  return w.filter(Boolean).join(' ');
}
export function number(n, sex = 'm') {
  if (n >= 1e12) return [...String(n)].map(d => ONE[+d] || d).join(' '); if (!n) return ONE[0];
  const w = []; for (let p = 3; p >= 0; p--) { const k = Math.floor(n / 1000 ** p) % 1000; if (!k) continue; if (p === 0) w.push(three(k, sex)); else w.push(k === 1 ? '' : three(k, BIG[p][0]), form(k, BIG[p])); }
  return w.filter(Boolean).join(' ');
}
const STEM = { 1: 'перш', 2: 'друг', 3: 'трет', 4: 'четверт', 5: 'п\'ят', 6: 'шост', 7: 'сьом', 8: 'восьм', 9: 'дев\'ят', 40: 'сороков', 90: 'дев\'яност', 100: 'сот', 200: 'двохсот', 300: 'трьохсот', 400: 'чотирьохсот', 500: 'п\'ятисот', 600: 'шестисот', 700: 'семисот', 800: 'восьмисот', 900: 'дев\'ятисот', 1000: 'тисячн', 2000: 'двотисячн' };
const SOFT = { ій: 'ій', ої: 'ьої', ий: 'ій', е: 'є', а: 'я', ого: 'ього', ому: 'ьому', им: 'ім', их: 'іх', і: 'і' };
export function ordinal(n, end = 'ий') {                       // порядковий числівник: змінюється лише останнє слово
  const tail = n % 100 && n % 100 < 20 ? n % 100 : n % 10 || n % 100 || (n % 1000) || n, head = n - tail, stem = STEM[tail] || (tail < 20 ? ONE[tail].slice(0, -1) : tail < 100 ? TEN[tail / 10].replace(/ь$/, '') : null);
  if (!stem) return number(n); return (head ? number(head) + ' ' : '') + stem + (tail === 3 ? SOFT[end] : end);
}
const UNIT = {
  '%': ['m', 'відсоток', 'відсотки', 'відсотків'], '₴': ['f', 'гривня', 'гривні', 'гривень'], '$': ['m', 'долар', 'долари', 'доларів'], '€': ['m', 'євро', 'євро', 'євро'], 'zł': ['m', 'злотий', 'злоті', 'злотих'], '°': ['m', 'градус', 'градуси', 'градусів'],
  грн: ['f', 'гривня', 'гривні', 'гривень'], коп: ['f', 'копійка', 'копійки', 'копійок'], км: ['m', 'кілометр', 'кілометри', 'кілометрів'], м: ['m', 'метр', 'метри', 'метрів'], см: ['m', 'сантиметр', 'сантиметри', 'сантиметрів'], мм: ['m', 'міліметр', 'міліметри', 'міліметрів'], кг: ['m', 'кілограм', 'кілограми', 'кілограмів'], г: ['m', 'грам', 'грами', 'грамів'], л: ['m', 'літр', 'літри', 'літрів'], мл: ['m', 'мілілітр', 'мілілітри', 'мілілітрів'],
  год: ['f', 'година', 'години', 'годин'], хв: ['f', 'хвилина', 'хвилини', 'хвилин'], сек: ['f', 'секунда', 'секунди', 'секунд'], тис: BIG[1], млн: BIG[2], млрд: BIG[3], ГБ: ['m', 'гігабайт', 'гігабайти', 'гігабайтів'], МБ: ['m', 'мегабайт', 'мегабайти', 'мегабайтів']
};
const MONTH = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const END = { й: 'ий', ій: 'ий', го: 'ого', му: 'ому', а: 'а', та: 'а', га: 'а', ша: 'а', тя: 'а', е: 'е', те: 'е', ге: 'е', ше: 'е', є: 'е', х: 'их', і: 'і', ті: 'і' };
const WORDS = [[/\bт\. ?д\./gu, 'так далі'], [/\bт\. ?п\./gu, 'тому подібне'], [/\bт\. ?зв\./gu, 'так званий']];
const ABBR = { 'та ін.': 'та інше', 'і т. д.': 'і так далі', 'і т.д.': 'і так далі', 'т. д.': 'так далі', 'т.д.': 'так далі', 'і т. п.': 'і тому подібне', 'т. п.': 'тому подібне', 'т.п.': 'тому подібне', 'напр.': 'наприклад', 'див.': 'дивись', 'вул.': 'вулиця', 'просп.': 'проспект', 'ім.': 'імені', 'проф.': 'професор', 'акад.': 'академік', 'стор.': 'сторінка', 'рис.': 'рисунок', 'обл.': 'область' };
const NAME = { А: 'а', Б: 'бе', В: 'ве', Г: 'ге', Ґ: 'ґе', Д: 'де', Е: 'е', Є: 'є', Ж: 'же', З: 'зе', И: 'и', І: 'і', Ї: 'ї', Й: 'йот', К: 'ка', Л: 'ел', М: 'ем', Н: 'ен', О: 'о', П: 'пе', Р: 'ер', С: 'ес', Т: 'те', У: 'у', Ф: 'еф', Х: 'ха', Ц: 'це', Ч: 'че', Ш: 'ша', Щ: 'ща', Ю: 'ю', Я: 'я' };
const LAT = { A: 'ей', B: 'бі', C: 'сі', D: 'ді', E: 'і', F: 'еф', G: 'джі', H: 'ейч', I: 'ай', J: 'джей', K: 'кей', L: 'ел', M: 'ем', N: 'ен', O: 'оу', P: 'пі', Q: 'кью', R: 'ар', S: 'ес', T: 'ті', U: 'ю', V: 'ві', W: 'дабл ю', X: 'ікс', Y: 'вай', Z: 'зет' };
const KNOWN = { youtube: 'ютуб', google: 'ґуґл', facebook: 'фейсбук', instagram: 'інстаграм', telegram: 'телеграм', whatsapp: 'вотсап', viber: 'вайбер', tiktok: 'тікток', netflix: 'нетфлікс', github: 'ґітхаб', android: 'андроїд', iphone: 'айфон', chrome: 'хром', claude: 'клод', gemini: 'джеміні', 'wi-fi': 'вай-фай', wifi: 'вай-фай', bluetooth: 'блютус', email: 'імейл', ok: 'окей', bleach: 'бліч', naruto: 'наруто' };
const PAIR = [['sch', 'ш'], ['tch', 'ч'], ['sh', 'ш'], ['ch', 'ч'], ['th', 'т'], ['ph', 'ф'], ['ck', 'к'], ['qu', 'кв'], ['oo', 'у'], ['ee', 'і'], ['ea', 'і'], ['ou', 'ау'], ['ay', 'ей'], ['ai', 'ей'], ['ow', 'оу'], ['kh', 'х'], ['zh', 'ж'], ['ts', 'ц']];
const SOLO = { a: 'а', b: 'б', c: 'к', d: 'д', e: 'е', f: 'ф', g: 'ґ', h: 'г', i: 'і', j: 'дж', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', q: 'к', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'в', x: 'кс', y: 'і', z: 'з' };
function latin(w) {
  const low = w.toLowerCase(); if (KNOWN[low]) return KNOWN[low];
  if (/^[A-Z]{2,5}$/.test(w)) return [...w].map(c => LAT[c]).join(' ');
  let s = low.normalize('NFD').replace(/[\u0300-\u036f]/g, ''), o = ''; s = s.replace(/([^aeiou])e$/, '$1');
  for (let i = 0; i < s.length;) { const p = PAIR.find(([a]) => s.startsWith(a, i)); if (p) { o += p[1]; i += p[0].length; continue; } const c = s[i], n = s[i + 1]; o += c === 'c' && /[eiy]/.test(n || '') ? 'с' : c === 'y' && i === 0 ? 'й' : c === s[i - 1] && !/[aeiou]/.test(c) ? '' : SOLO[c] ?? c; i++; }
  return o;
}
const said = (n, u) => { const sex = u?.[0] || 'm'; return Number.isInteger(n) ? number(n, sex) : null; };
/** Усе, що не є словами, записати словами. Це запасний шлях: із ключем Gemini робить це точніше, з відмінками. */
export function spell(s) {
  s = s.replace(/[’ʼ`´]/g, '\'');
  for (const [k, v] of Object.entries(ABBR)) s = s.split(k).join(v + (s.trimEnd().endsWith(k) && s.endsWith(k) ? '.' : ''));
  for (const [a, b] of WORDS) s = s.replace(a, b);
  s = s.replace(/№ ?/g, 'номер ').replace(/&/g, ' і ').replace(/ \+ /g, ' плюс ').replace(/ = /g, ' дорівнює ').replace(/https?:\/\/\S+/g, 'посилання').replace(/(\d)[ \u00a0](?=\d{3}(?!\d))/g, '$1');
  s = s.replace(/\b([0-3]?\d)\.([01]?\d)\.(\d{4})\b(?: ?р(?:оку|\.)?)?/g, (m, d, mo, y) => MONTH[mo - 1] && +d ? `${ordinal(+d, 'е')} ${MONTH[mo - 1]} ${ordinal(+y, 'ого')} року` : m);
  s = s.replace(/(?:(?<![\p{L}])(об?|до|після|від|з|із) )?(?<!\d)([01]?\d|2[0-3]):([0-5]\d)(?!\d)/giu, (_, pre, h, m) => { const e = !pre ? 'а' : /^об?$/i.test(pre) ? 'ій' : 'ої'; return `${pre ? pre + ' ' : ''}${+h ? ordinal(+h, e) : 'нульов' + e} ${+m ? (m[0] === '0' ? 'нуль ' : '') + number(+m, 'f') : 'рівно'}`; });
  s = s.replace(new RegExp(`(?<![\\p{L}\\d])(\\d{1,2}) (${MONTH.join('|')})`, 'gu'), (_, d, mo) => `${ordinal(+d, 'е')} ${mo}`);
  s = s.replace(/(?<!\d)(\d{3,4}) (року|році|рік|роком)/g, (_, y, w) => `${ordinal(+y, { року: 'ого', році: 'ому', рік: 'ий', роком: 'им' }[w])} ${w}`);
  s = s.replace(/(\d+)[-–](ій|й|го|му|та|га|ша|тя|а|те|ге|ше|є|е|х|ті|і)(?![\p{L}])/gu, (_, n, e) => ordinal(+n, END[e]));
  s = s.replace(/([$€₴]) ?(\d+)/g, '$2 $1');
  s = s.replace(/(\d+)(?:[,.](\d+))?(?: ?(%|₴|\$|€|zł|°C?|(?:грн|коп|км|кг|см|мм|мл|год|хв|сек|тис|млн|млрд|ГБ|МБ|м|г|л)(?![\p{L}])\.?))?/gu, (m, a, b, u, at, all) => {
    const c = u && u.startsWith('°C'), k = u && (c ? '°' : u.replace(/\.$/, '')), t = UNIT[k], end = u?.endsWith('.') && /^(\s*$|\s+[А-ЯҐЄІЇ«—])/u.test(all.slice(at + m.length)) ? '.' : '';
    if (b) return `${number(+a)} кома ${/^0/.test(b) ? 'нуль ' : ''}${+b ? number(+b) : ''}`.trim() + (t ? ` ${t[2] === 'євро' ? 'євро' : t[3] ? { m: t[1].replace(/ок$/, 'ка').replace(/й$/, 'я').replace(/([бвгдзклмнпрстфхцчш])$/, '$1а'), f: t[2] }[t[0]] : ''}` : '') + (c ? ' Цельсія' : '') + end;
    return said(+a, t) + (t ? ' ' + form(+a, t) : '') + (c ? ' Цельсія' : '') + end;
  });
  s = s.replace(/[A-Za-zÀ-ɏ]+(?:-[A-Za-z]+)*/g, latin);
  const loud = /[а-яґєії]/u.test(s);                            // якщо не весь текст великими, то великі літери поспіль це скорочення
  s = s.replace(/(?<![\p{L}])[А-ЯҐЄІЇ]{2,5}(?![\p{L}])/gu, w => { if (!loud || /^(?:[^АЕЄИІЇОУЮЯ]?[АЕЄИІЇОУЮЯ][^АЕЄИІЇОУЮЯ]?){2,}$/u.test(w)) return w; return w === 'США' ? 'се-ше-а' : [...w].map(c => NAME[c] || c).join('-'); });
  return s.replace(/[*_#<>[\]{}|~^\\/]/g, ' ').replace(/\s+([,.!?…:;])/g, '$1').replace(/\s+/g, ' ').trim();
}

/* ------------------------------------------------------------------ *
 *  Запис звуками. Українська пишеться майже так, як чується, тож вистачає правил.
 * ------------------------------------------------------------------ */
const OPEN = '\ue000', CLOSE = '\ue001', T = '\u0361', G = '\u032f';
const C = { б: 'b', в: 'ʋ', г: 'ɦ', ґ: 'ɡ', д: 'd', ж: 'ʒ', з: 'z', к: 'k', л: 'ɫ', м: 'm', н: 'n', п: 'p', р: 'r', с: 's', т: 't', ф: 'f', х: 'x', ц: 't' + T + 's', ч: 't' + T + 'ʃ', ш: 'ʃ', дж: 'd' + T + 'ʒ', дз: 'd' + T + 'z' };
const LOUD = { а: 'ɑ', е: 'ɛ', и: 'ɪ', і: 'i', о: 'ɔ', у: 'u' }, WEAK = { а: 'ɐ', е: 'e', и: 'e', і: 'i', о: 'ɔ', у: 'ʊ' }, YOT = { я: 'а', ю: 'у', є: 'е', ї: 'і' };
const DENTAL = new Set(['д', 'т', 'з', 'с', 'ц', 'л', 'н', 'р', 'дз']), RINGS = { п: 'б', т: 'д', к: 'ґ', с: 'з', ш: 'ж', ч: 'дж', ц: 'дз' }, VOICED = new Set(['б', 'г', 'ґ', 'д', 'ж', 'з', 'дж', 'дз']);
export function word(w) {                                      // слово малими літерами, наголос знаком U+0301 після голосної, якщо відомий
  const known = w.includes(ACUTE) || [...w].filter(c => V.includes(c)).length === 1, list = [];
  const x = w.replace(/^(від|під|над|перед)(?=[жз])/u, '$1|').replace(/стськ/g, 'ськ');
  for (let i = 0; i < x.length; i++) {
    let c = x[i]; const last = list.at(-1);
    if (c === '|' || c === '-') continue;
    if (c === ACUTE) { if (last?.v) last.loud = true; continue; }
    if (c === '\'') { list.push({ stop: true }); continue; }
    if (c === 'ь') { if (last?.c) last.soft = true; continue; }
    if (c === 'й') { list.push({ c: 'й' }); continue; }
    if (YOT[c]) { if (c === 'ї' || !last || last.v || last.stop || last.c === 'й' || last.soft) list.push({ c: 'й' }); else last.soft = true; list.push({ v: YOT[c] }); continue; }
    if (LOUD[c]) { if (c === 'і' && last?.c && DENTAL.has(last.c)) last.soft = true; list.push({ v: c }); continue; }
    if (c === 'щ') { list.push({ c: 'ш' }, { c: 'ч' }); continue; }
    if (c === 'д' && (x[i + 1] === 'ж' || x[i + 1] === 'з')) { c += x[++i]; }
    if (C[c]) { list.push({ c }); continue; }
    return null;                                               // незнайома літера: хай читає як написано
  }
  const s = list.filter(p => !p.stop); if (known && !w.includes(ACUTE)) { const o = s.find(p => p.v); if (o) o.loud = true; }
  for (let i = s.length - 2; i >= 0; i--) {                    // як звуки впливають на сусідів
    const a = s[i], b = s[i + 1]; if (!a.c || !b.c || a.c === 'й' || b.c === 'й') continue;
    if (a.c === 'т' && b.c === 'с' && s[i + 2]?.v === 'а' && i + 3 === s.length && b.soft) { a.c = 'ц'; a.soft = true; a.long = true; s.splice(i + 1, 1); continue; }   // сміється: [ц':а]
    if (a.c === 'ш' && b.c === 'с' && b.soft && i + 3 === s.length) { a.c = 'с'; a.soft = true; a.long = true; s.splice(i + 1, 1); continue; }   // смієшся: [с':а]
    if (a.c === 'г' && (b.c === 'к' || b.c === 'т') && i) { a.c = 'х'; continue; }   // легко, нігті
    if (a.c === 'з' && b.c === 'ш') { a.c = i ? 'ж' : 'ш'; }
    else if (a.c === 'с' && b.c === 'ш') a.c = 'ш'; else if (a.c === 'з' && (b.c === 'ж' || b.c === 'дж')) a.c = 'ж'; else if (a.c === 'з' && b.c === 'ч') a.c = i ? 'ж' : 'ш';
    else if (RINGS[a.c] && VOICED.has(b.c)) a.c = RINGS[a.c];
    if (DENTAL.has(a.c) && DENTAL.has(b.c) && b.soft && a.c !== 'р' && b.c !== 'р' && !(a.c === 'л')) a.soft = true;   // пісня, щастя
    if (a.c === b.c) { a.long = true; a.soft ||= b.soft; s.splice(i + 1, 1); }
  }
  let o = '';
  s.forEach((p, i) => {
    const a = s[i - 1], b = s[i + 1];
    if (p.v) { o += (known && !p.loud ? WEAK : LOUD)[p.v]; return; }
    if (p.c === 'й') { o += b?.v ? 'j' : 'i' + G; return; }
    if (p.c === 'в') { o += b?.v ? 'ʋ' : 'u' + G; return; }
    o += p.c === 'л' && p.soft ? 'l' : C[p.c]; if (p.soft && DENTAL.has(p.c)) o += 'ʲ'; if (p.long) o += 'ː';
  });
  return o;
}
/** Речення → те саме речення, де кожне українське слово записано звуками */
export const sounds = s => s.normalize('NFC').replace(/[а-яґєіїА-ЯҐЄІЇ\u0301]+(?:'[а-яґєіїА-ЯҐЄІЇ\u0301]+)*/gu, w => { const x = word(w.toLowerCase()); return x ? OPEN + x + CLOSE : bare(w); });
export const bare = s => s.replace(/\u0301/g, '');
