// Sanalar "YYYY-MM-DD" matn ko'rinishida. Hisob UTC'da, vaqt mintaqasi ta'sir qilmaydi.
const pad = (n) => String(n).padStart(2, '0');

export function toDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function fromDate(dt) {
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function addDays(s, n) {
  const d = toDate(s);
  d.setUTCDate(d.getUTCDate() + n);
  return fromDate(d);
}

export function ymd(y, m, d) {
  // m 1..12; d=0 -> oldingi oyning oxirgi kuni
  return fromDate(new Date(Date.UTC(y, m - 1, d)));
}

export function monthStart(s) {
  return s.slice(0, 8) + '01';
}

export function monthEnd(s) {
  const [y, m] = s.split('-').map(Number);
  return ymd(y, m + 1, 0);
}

export function nextMonthStart(s) {
  const [y, m] = s.split('-').map(Number);
  return ymd(y, m + 1, 1);
}

export function daysBetween(a, b) {
  return Math.round((toDate(b) - toDate(a)) / 86400000);
}

/// Toshkent vaqti bo'yicha bugungi sana (UTC+5).
export function today() {
  return fromDate(new Date(Date.now() + 5 * 3600 * 1000));
}

export function isDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fromDate(toDate(s)) === s;
}

export function fmtDate(s) {
  if (!s) return '';
  const [y, m, d] = s.split('-');
  return `${d}.${m}.${y}`;
}

export const uzMonths = ['январ', 'феврал', 'март', 'апрел', 'май', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр'];
export const ruMonths = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
