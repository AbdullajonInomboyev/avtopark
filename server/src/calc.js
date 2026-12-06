// Yoqilg'i hisob-kitobi va servis eslatmalari. Toza funksiyalar, xotiradagi snapshot ustida.
import { addDays, monthEnd, monthStart, daysBetween } from './dates.js';

export const FUELS = ['benzin', 'metan', 'propan', 'dizel', 'elektr'];
export const GROUPS = ['yukli', 'yengil', 'maxsus', 'moto'];
export const DOC_TYPES = ['gaz_ballon', 'sugurta', 'texosmotr', 'boshqa'];
export const STOCK_CATS = ['zapchast', 'akkumulyator', 'moy', 'shina', 'boshqa'];
export const STOCK_UNITS = ['dona', 'litr', 'kg', 'komplekt', 'metr', 'juft'];

/// Ombor: har mahsulot bo'yicha qoldiq va o'rtacha narx (kirimlar bo'yicha o'rtacha tannarx).
/// upTo berilsa, shu sanagacha (shu kun ham) hisoblanadi; excludeDoc — tahrirlashda o'zini hisobga olmaslik uchun.
export function stockBalances(s, upTo = null, excludeDoc = null) {
  const docs = new Map(s.stockDocs.map((d) => [d.id, d]));
  const out = new Map(s.stockItems.map((i) => [i.id, { qty: 0, inQty: 0, inSum: 0 }]));
  for (const l of s.stockLines) {
    const d = docs.get(l.doc_id);
    if (!d || d.id === excludeDoc || (upTo && d.date > upTo)) continue;
    const b = out.get(l.item_id);
    if (!b) continue;
    if (d.kind === 'in') { b.qty += l.qty; b.inQty += l.qty; b.inSum += l.qty * l.price; } else b.qty -= l.qty;
  }
  for (const b of out.values()) {
    b.avgPrice = b.inQty > 0 ? b.inSum / b.inQty : 0;
    b.value = Math.max(0, b.qty) * b.avgPrice;
  }
  return out;
}

export const fuelsOf = (v) => (v.fuel2 ? [v.fuel1, v.fuel2] : [v.fuel1]);
/// BYD kabi gibrid: 1-hisoblagich faqat asosiy yoqilg'ida, 2-hisoblagich elektrda yurgan km.
/// Umumiy km = ikkalasining yig'indisi.
export const splitMeters = (v) => v.fuel2 === 'elektr' && v.meter !== 'soat';
/// Texnikadagi shinalar soni (kiritilmagan bo'lsa guruhga qarab).
export const tireCountOf = (v) => v.tire_count || (v.grp === 'moto' ? 2 : v.grp === 'yengil' ? 4 : 6);
export const isTire = (part) => String(part || '').trim().toLowerCase() === 'shina';
export const startBalance = (v, f) => (f === v.fuel1 ? v.start_balance1 : v.start_balance2);
const normBase = (v) => (v.meter === 'soat' ? 1 : 100);

function groupBy(list, key = 'vehicle_id') {
  const m = new Map();
  for (const x of list) {
    const k = x[key];
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}

export class FuelCalculator {
  constructor(s) {
    this.s = s;
    this.readings = groupBy(s.readings || []);
    this.norms = groupBy(s.norms || []);
    this.entries = groupBy(s.fuelEntries || []);
    this.measures = groupBy(s.measures || []);
    this.workLogs = groupBy(s.workLogs || []);
    this.usage = groupBy(s.usage || []);
    this.groupNorms = new Map((s.groupNorms || []).map((g) => [`${g.grp}|${g.fuel}`, g.value]));
  }

  /// Oy oxirida qo'lda kiritilgan yurgan km / sarflangan yoqilg'i (to'liq oy uchun).
  usageFor(v, f, month) {
    return (this.usage.get(v.id) || []).find((u) => u.fuel === f && u.month === month) || null;
  }

  /// Oraliqni oylarga bo'lib, har bo'lak uchun fn(segFrom, segTo, fullMonth) yig'indisi.
  _byMonths(from, to, fn) {
    let sum = 0;
    let seg = from;
    while (seg <= to) {
      const me = monthEnd(seg);
      const segEnd = me < to ? me : to;
      // Qo'lda kiritilgan oylik qiymat oy boshidan boshlangan har qanday bo'lakda (masalan, joriy oy) olinadi.
      sum += fn(seg, segEnd, seg === monthStart(seg));
      seg = addDays(segEnd, 1);
    }
    return sum;
  }

  /// Texnikaning o'z me'yori bo'lmasa, guruh (yengil/yuk...) me'yori.
  groupNorm(v, f) { return this.groupNorms.get(`${v.grp}|${f}`) ?? null; }
  normSource(v, f) {
    if ((this.norms.get(v.id) || []).some((n) => n.fuel === f)) return 'vehicle';
    return this.groupNorm(v, f) != null ? 'group' : 'none';
  }

  /// D kunining oxiridagi hisoblagich ko'rsatkichi.
  /// Boshlang'ich ko'rsatkich 0 bo'lsa (ro'yxatdan kiritilgan, spidometri noma'lum texnika),
  /// birinchi kiritilgan ko'rsatkich boshlang'ich hisoblanadi: yo'l birinchi o'lchovdan sanaladi.
  odometerAt(v, d, meter = 1) {
    let best = null, bestDate = null, first = null, firstDate = null;
    for (const r of this.readings.get(v.id) || []) {
      if (r.meter !== meter) continue;
      if (firstDate === null || r.date < firstDate) { firstDate = r.date; first = r.value; }
      if (r.date > d) continue;
      if (bestDate === null || r.date >= bestDate) { bestDate = r.date; best = r.value; }
    }
    // Oy oxirida qo'lda kiritilgan yurgan km ham spidometrni oshiradi:
    // oxirgi haqiqiy ko'rsatkichdan keyin boshlangan oylik yozuv bo'lsa, o'sha oy boshidagi ko'rsatkich + km.
    const m = this._lastManualMonth(v, d, meter);
    if (m && (bestDate === null || m.month > bestDate)) {
      return this.odometerAt(v, addDays(m.month, -1), meter) + m.km;
    }
    if (best !== null) return best;
    const start = meter === 1 ? v.start_odometer : v.start_odometer2;
    return start === 0 && first !== null ? first : start;
  }

  /// Umumiy yurgan masofa ko'rsatkichi (servis, hisobot uchun).
  totalOdometerAt(v, d) {
    return splitMeters(v) ? this.odometerAt(v, d, 1) + this.odometerAt(v, d, 2) : this.odometerAt(v, d, 1);
  }

  /// D sanasigacha boshlangan, km kiritilgan oxirgi oy (spidometr 1: hamma yoqilg'i km yig'indisi; 2: ikkinchi yoqilg'i).
  _lastManualMonth(v, d, meter) {
    const byMonth = new Map();
    for (const u of this.usage.get(v.id) || []) {
      if (u.km == null || u.month > d) continue;
      if (meter === 2 && u.fuel !== v.fuel2) continue;
      if (meter === 1 && splitMeters(v) && u.fuel === v.fuel2) continue;
      byMonth.set(u.month, (byMonth.get(u.month) || 0) + u.km);
    }
    let last = null;
    for (const [month, km] of byMonth) if (!last || month > last.month) last = { month, km };
    return last;
  }

  /// D sanasida amal qiladigan me'yor.
  normAt(v, f, d) {
    let best = null, earliest = null;
    for (const n of this.norms.get(v.id) || []) {
      if (n.fuel !== f) continue;
      if (!earliest || n.valid_from < earliest.valid_from) earliest = n;
      if (n.valid_from <= d && (!best || n.valid_from >= best.valid_from)) best = n;
    }
    if (best || earliest) return (best || earliest).value;
    return this.groupNorm(v, f) ?? 0;
  }

  /// [from, to] oralig'ida shu yoqilg'ida yurilgan masofa.
  /// To'liq oy uchun qo'lda kiritilgan km bo'lsa, o'shani oladi.
  distanceFor(v, f, from, to) {
    if (to < from) return 0;
    return this._byMonths(from, to, (a, b, full) => {
      const u = full ? this.usageFor(v, f, a) : null;
      return u && u.km != null ? u.km : this.odoDistance(v, f, a, b);
    });
  }

  odoDistance(v, f, from, to) {
    const p = addDays(from, -1);
    const total = this.odometerAt(v, to) - this.odometerAt(v, p);
    if (!v.fuel2) return total;
    const second = this.odometerAt(v, to, 2) - this.odometerAt(v, p, 2);
    if (f === v.fuel2) return second;
    return splitMeters(v) ? total : total - second;
  }

  _logsIn(v, from, to) {
    const fm = monthStart(from);
    return (this.workLogs.get(v.id) || []).filter((w) => w.month >= fm && w.month <= to);
  }
  tonKmIn(v, from, to) { return this._logsIn(v, from, to).reduce((a, w) => a + w.ton_km, 0); }
  workDaysIn(v, from, to) { return this._logsIn(v, from, to).reduce((a, w) => a + w.work_days, 0); }

  /// Me'yor bo'yicha sarf. Oraliq oylarga bo'linadi: har oy o'z boshidagi me'yor bilan.
  byNorm(v, f, from, to) {
    if (to < from) return 0;
    let sum = this._byMonths(from, to, (a, b) => (this.distanceFor(v, f, a, b) * this.normAt(v, f, a)) / normBase(v));
    if (f === v.fuel1 && v.ton_km_norm != null) sum += (this.tonKmIn(v, from, to) * v.ton_km_norm) / 100;
    return sum;
  }

  givenIn(v, f, from, to) {
    let all = 0, cash = 0;
    for (const e of this.entries.get(v.id) || []) {
      if (e.fuel !== f || e.date < from || e.date > to) continue;
      all += e.amount;
      if (e.cash) cash += e.amount;
    }
    return { all, cash };
  }

  /// Haqiqiy sarf (qoldiq hisobi uchun): to'liq oyda qo'lda kiritilgan sarf bo'lsa o'sha, aks holda me'yor bo'yicha.
  consumedIn(v, f, from, to) {
    if (to < from) return 0;
    const base = this._byMonths(from, to, (a, b, full) => {
      const u = full ? this.usageFor(v, f, a) : null;
      return u && u.consumed != null ? u.consumed : (this.distanceFor(v, f, a, b) * this.normAt(v, f, a)) / normBase(v);
    });
    const tk = f === v.fuel1 && v.ton_km_norm != null ? (this.tonKmIn(v, from, to) * v.ton_km_norm) / 100 : 0;
    return base + tk;
  }

  measureOn(v, f, d) {
    return (this.measures.get(v.id) || []).find((m) => m.fuel === f && m.date === d) || null;
  }

  /// D kunining oxiridagi bakdagi qoldiq.
  balanceAt(v, f, d) {
    let anchorDate = addDays(v.start_date, -1);
    let anchor = startBalance(v, f);
    let best = null;
    for (const m of this.measures.get(v.id) || []) {
      if (m.fuel !== f || m.date > d) continue;
      if (best === null || m.date > best) { best = m.date; anchor = m.amount; anchorDate = m.date; }
    }
    if (d <= anchorDate) return anchor;
    const from = addDays(anchorDate, 1);
    return anchor + this.givenIn(v, f, from, d).all - this.consumedIn(v, f, from, d);
  }

  fuelStats(v, f, from, to) {
    const p = addDays(from, -1);
    const meter = v.fuel2 && f === v.fuel2 ? 2 : 1;
    const startBal = this.balanceAt(v, f, p);
    const given = this.givenIn(v, f, from, to);
    const byNorm = this.byNorm(v, f, from, to);
    const endBal = this.balanceAt(v, f, to);
    const actual = startBal + given.all - endBal;
    const diff = actual - byNorm;
    return {
      fuel: f,
      kmStart: this.odometerAt(v, p, meter),
      kmEnd: this.odometerAt(v, to, meter),
      distance: this.distanceFor(v, f, from, to),
      norm: this.normAt(v, f, from),
      startBalance: startBal,
      given: given.all,
      givenCash: given.cash,
      byNorm,
      actual,
      endBalance: endBal,
      measured: !!this.measureOn(v, f, to),
      diff,
      economy: diff < 0 ? -diff : 0,
      shortage: diff > 0 ? diff : 0,
    };
  }

  vehicleStats(v, from, to) {
    const p = addDays(from, -1);
    const odoStart = this.totalOdometerAt(v, p);
    const odoEnd = this.totalOdometerAt(v, to);
    return {
      vehicle: v,
      odoStart,
      odoEnd,
      distance: fuelsOf(v).reduce((a, f) => a + this.distanceFor(v, f, from, to), 0),
      workDays: this.workDaysIn(v, from, to),
      tonKm: this.tonKmIn(v, from, to),
      fuels: fuelsOf(v).map((f) => this.fuelStats(v, f, from, to)),
    };
  }

  all(from, to) {
    return this.s.vehicles.filter((v) => !v.archived && v.start_date <= to).map((v) => this.vehicleStats(v, from, to));
  }
}

const norm = (s) => String(s || '').trim().toLowerCase();

/// Texnikaga tegishli qoidalar: rusumga mos qoida umumiy qoidadan ustun.
export function rulesFor(v, rules) {
  const byPart = new Map();
  for (const r of rules) if (r.active && !norm(r.model)) byPart.set(norm(r.part), r);
  for (const r of rules) if (r.active && norm(r.model) && norm(v.model).includes(norm(r.model))) byPart.set(norm(r.part), r);
  return [...byPart.values()];
}

/// Shinalar guruhlari: har o'rnatish alohida. Yangi o'rnatilgan N ta shina eng eski guruhlardan N tasini almashtiradi.
export function tireBatches(v, records, calc) {
  const total = tireCountOf(v);
  const recs = records.filter((r) => isTire(r.part)).sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1));
  const first = recs[0];
  const known = first && first.prev_odometer != null;
  let batches = [{
    qty: total, initial: true, known,
    odometer: known ? first.prev_odometer : calc.totalOdometerAt(v, addDays(v.start_date, -1)),
    date: v.start_date,
  }];
  for (const r of recs) {
    const q = Math.min(total, r.qty > 0 ? r.qty : total);
    let left = q;
    for (const b of batches) {
      const take = Math.min(b.qty, left);
      b.qty -= take; left -= take;
      if (!left) break;
    }
    batches = batches.filter((b) => b.qty > 0);
    batches.push({ qty: q, initial: false, known: true, odometer: r.odometer ?? calc.totalOdometerAt(v, r.date), date: r.date });
  }
  return batches;
}

const STATUS_ORDER = { overdue: 0, soon: 1, ok: 2 };

export function computeReminders(s, today, cfg = {}) {
  const warnKm = cfg.warnKm ?? 500, warnDays = cfg.warnDays ?? 14, warnDocDays = cfg.warnDocDays ?? 30;
  const calc = new FuelCalculator(s);
  const recordsBy = groupBy(s.records || []);
  const docsBy = groupBy(s.docs || []);
  const out = [];
  for (const v of s.vehicles) {
    if (v.archived) continue;
    const odo = calc.totalOdometerAt(v, today);
    for (const rule of rulesFor(v, s.rules || [])) {
      if (isTire(rule.part) && rule.km_interval != null) {
        for (const b of tireBatches(v, recordsBy.get(v.id) || [], calc)) {
          const dueKm = b.odometer + rule.km_interval;
          const remainingKm = dueKm - odo;
          let dueDate = null, remainingDays = null;
          if (rule.days_interval != null) { dueDate = addDays(b.date, rule.days_interval); remainingDays = daysBetween(today, dueDate); }
          const st = (remainingKm <= 0 || (remainingDays != null && remainingDays <= 0)) ? 'overdue'
            : (remainingKm <= warnKm || (remainingDays != null && remainingDays <= warnDays)) ? 'soon' : 'ok';
          const parts = [1 - remainingKm / rule.km_interval];
          if (rule.days_interval) parts.push(1 - remainingDays / rule.days_interval);
          out.push({
            vehicleId: v.id, plate: v.plate, model: v.model, title: rule.part, isDoc: false, status: st,
            remainingKm, remainingDays, dueKm, dueDate, qty: b.qty, installedOdo: b.odometer, installedDate: b.date,
            progress: Math.max(0, Math.min(1, Math.max(...parts))), noHistory: b.initial && !b.known,
          });
        }
        continue;
      }
      let last = null;
      for (const r of recordsBy.get(v.id) || []) {
        if (norm(r.part) !== norm(rule.part)) continue;
        if (!last || r.date > last.date) last = r;
      }
      const baseDate = last ? last.date : v.start_date;
      const baseOdo = last ? (last.odometer ?? calc.totalOdometerAt(v, baseDate)) : calc.totalOdometerAt(v, addDays(v.start_date, -1));
      let remainingKm = null, dueKm = null, remainingDays = null, dueDate = null;
      if (rule.km_interval != null) { dueKm = baseOdo + rule.km_interval; remainingKm = dueKm - odo; }
      if (rule.days_interval != null) { dueDate = addDays(baseDate, rule.days_interval); remainingDays = daysBetween(today, dueDate); }
      if (remainingKm == null && remainingDays == null) continue;
      let status = 'ok';
      if ((remainingKm != null && remainingKm <= 0) || (remainingDays != null && remainingDays <= 0)) status = 'overdue';
      else if ((remainingKm != null && remainingKm <= warnKm) || (remainingDays != null && remainingDays <= warnDays)) status = 'soon';
      // Ulush: interval qanchasi o'tgan (0..1), chiziq uchun
      const parts = [];
      if (rule.km_interval) parts.push(1 - remainingKm / rule.km_interval);
      if (rule.days_interval) parts.push(1 - remainingDays / rule.days_interval);
      out.push({
        vehicleId: v.id, plate: v.plate, model: v.model,
        title: rule.part, isDoc: false, status,
        remainingKm, remainingDays, dueKm, dueDate,
        progress: Math.max(0, Math.min(1, Math.max(...parts))),
        noHistory: !last,
      });
    }
    for (const d of docsBy.get(v.id) || []) {
      const rem = daysBetween(today, d.next_date);
      out.push({
        vehicleId: v.id, plate: v.plate, model: v.model,
        title: d.title || d.type, docType: d.type, docId: d.id, isDoc: true,
        status: rem <= 0 ? 'overdue' : rem <= warnDocDays ? 'soon' : 'ok',
        remainingDays: rem, dueDate: d.next_date,
        progress: rem <= 0 ? 1 : Math.max(0, Math.min(1, 1 - rem / 365)),
      });
    }
  }
  out.sort((a, b) => {
    const c = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (c) return c;
    const ka = a.remainingDays ?? Math.trunc(a.remainingKm ?? 0);
    const kb = b.remainingDays ?? Math.trunc(b.remainingKm ?? 0);
    return ka - kb;
  });
  return out;
}
