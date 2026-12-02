const group = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/// Son: butun bo'lsa kasrsiz, aks holda `digits` xonagacha, vergul bilan.
export function fmtNum(v, digits = 1) {
  if (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) return '';
  const n = Number(v);
  const neg = n < 0;
  const r = Math.abs(n).toFixed(digits);
  let [i, f = ''] = r.split('.');
  f = f.replace(/0+$/, '');
  const out = group(i) + (f ? ',' + f : '');
  return (neg && Number(r) !== 0 ? '-' : '') + out;
}

export function parseNum(s) {
  if (s === null || s === undefined) return null;
  const c = String(s).replace(/[\s ]/g, '').replace(',', '.');
  if (!c) return null;
  const n = Number(c);
  return Number.isFinite(n) ? n : NaN;
}

export function fmtDate(s) {
  if (!s) return '';
  const [y, m, d] = s.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayStr = () => isoDate(new Date());
export function monthStart(s) { return s.slice(0, 8) + '01'; }
export function monthEnd(s) {
  const [y, m] = s.split('-').map(Number);
  return isoDate(new Date(y, m, 0));
}
export function addMonths(s, k) {
  const [y, m] = s.split('-').map(Number);
  return isoDate(new Date(y, m - 1 + k, 1));
}
export function addDays(s, k) {
  const [y, m, d] = s.split('-').map(Number);
  return isoDate(new Date(y, m - 1, d + k));
}

// Davlat raqami bo'yicha qidirish: bo'sh joy, katta-kichik harf va kirill/lotin o'xshash harflar farqi yo'q.
const LOOKALIKE = { 'а': 'a', 'в': 'b', 'е': 'e', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o', 'р': 'p', 'с': 'c', 'т': 't', 'у': 'y', 'х': 'x' };
export const plateKey = (s) => String(s || '').toLowerCase().replace(/[\s\-_.]/g, '').replace(/[авекмнорстух]/g, (c) => LOOKALIKE[c]);
export function matchVehicle(v, q) {
  const k = plateKey(q);
  if (!k) return false;
  return plateKey(v.plate).includes(k) || plateKey(v.model).includes(k);
}
