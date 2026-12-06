import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FuelCalculator, computeReminders } from '../src/calc.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const V = (o) => ({ fuel2: null, meter: 'km', ton_km_norm: null, start_odometer2: 0, start_balance1: 0, start_balance2: 0, archived: 0, working: 1, ...o });
const chery = V({ id: 1, model: 'Шинерай', plate: '50.861 SBA', fuel1: 'benzin', start_date: '2026-10-01', start_odometer: 57209, start_balance1: 32 });

test("oylik hisob Excel bilan bir xil chiqadi", () => {
  const s = {
    vehicles: [chery],
    norms: [{ vehicle_id: 1, fuel: 'benzin', value: 11.5, valid_from: '2026-01-01' }],
    readings: [
      { vehicle_id: 1, date: '2026-10-15', value: 58000, meter: 1 },
      { vehicle_id: 1, date: '2026-10-31', value: 58852, meter: 1 },
    ],
    fuelEntries: [
      { vehicle_id: 1, date: '2026-10-03', fuel: 'benzin', amount: 100, cash: 0 },
      { vehicle_id: 1, date: '2026-10-20', fuel: 'benzin', amount: 74, cash: 1 },
    ],
  };
  const st = new FuelCalculator(s).fuelStats(chery, 'benzin', '2026-10-01', '2026-10-31');
  assert.equal(st.kmStart, 57209);
  assert.equal(st.kmEnd, 58852);
  assert.equal(st.distance, 1643);
  assert.equal(st.startBalance, 32);
  assert.equal(st.given, 174);
  assert.equal(st.givenCash, 74);
  close(st.byNorm, 188.945);
  close(st.actual, 188.945);
  close(st.endBalance, 17.055);
  close(st.diff, 0);
});

test("dalolatnoma qoldig'i kamomadni ko'rsatadi va keyingi oyga o'tadi", () => {
  const s = {
    vehicles: [chery],
    norms: [{ vehicle_id: 1, fuel: 'benzin', value: 10, valid_from: '2026-01-01' }],
    readings: [
      { vehicle_id: 1, date: '2026-10-31', value: 58209, meter: 1 },
      { vehicle_id: 1, date: '2026-11-30', value: 58709, meter: 1 },
    ],
    fuelEntries: [
      { vehicle_id: 1, date: '2026-10-05', fuel: 'benzin', amount: 100, cash: 0 },
      { vehicle_id: 1, date: '2026-11-05', fuel: 'benzin', amount: 50, cash: 0 },
    ],
    measures: [{ vehicle_id: 1, fuel: 'benzin', date: '2026-10-31', amount: 20 }],
  };
  const c = new FuelCalculator(s);
  const oct = c.fuelStats(chery, 'benzin', '2026-10-01', '2026-10-31');
  assert.equal(oct.actual, 112);
  assert.equal(oct.byNorm, 100);
  assert.equal(oct.shortage, 12);
  assert.equal(oct.measured, true);
  const nov = c.fuelStats(chery, 'benzin', '2026-11-01', '2026-11-30');
  assert.equal(nov.startBalance, 20);
  assert.equal(nov.endBalance, 20);
});

test("me'yor o'zgarsa o'tgan oy eski me'yor bilan qoladi", () => {
  const s = {
    vehicles: [chery],
    norms: [
      { vehicle_id: 1, fuel: 'benzin', value: 10, valid_from: '2026-01-01' },
      { vehicle_id: 1, fuel: 'benzin', value: 12, valid_from: '2026-11-01' },
    ],
    readings: [
      { vehicle_id: 1, date: '2026-10-31', value: 58209, meter: 1 },
      { vehicle_id: 1, date: '2026-11-30', value: 59209, meter: 1 },
    ],
  };
  const c = new FuelCalculator(s);
  close(c.byNorm(chery, 'benzin', '2026-10-01', '2026-10-31'), 100);
  close(c.byNorm(chery, 'benzin', '2026-11-01', '2026-11-30'), 120);
  close(c.byNorm(chery, 'benzin', '2026-10-01', '2026-11-30'), 220);
});

test("ikki yoqilg'ili (BYD) va tn/km ustamasi", () => {
  const byd = V({ id: 2, model: 'BYD', plate: '50 104 AAA', fuel1: 'benzin', fuel2: 'elektr', start_date: '2026-10-01', start_odometer: 10711, start_odometer2: 25066 });
  // BYD: 1-hisoblagich benzinda, 2-hisoblagich elektrda yurgan km; umumiy = yig'indi
  const man = V({ id: 3, model: 'MAN 26400', plate: '50 282 XAA', fuel1: 'dizel', ton_km_norm: 1.3, start_date: '2026-10-01', start_odometer: 681163 });
  const s = {
    vehicles: [byd, man],
    norms: [
      { vehicle_id: 2, fuel: 'benzin', value: 6.9, valid_from: '2026-01-01' },
      { vehicle_id: 3, fuel: 'dizel', value: 36.5, valid_from: '2026-01-01' },
    ],
    readings: [
      { vehicle_id: 2, date: '2026-10-31', value: 11474, meter: 1 },
      { vehicle_id: 2, date: '2026-10-31', value: 28348, meter: 2 },
      { vehicle_id: 3, date: '2026-10-31', value: 683429, meter: 1 },
    ],
    workLogs: [{ vehicle_id: 3, month: '2026-10-01', work_days: 26, ton_km: 24070 }],
  };
  const c = new FuelCalculator(s);
  const [from, to] = ['2026-10-01', '2026-10-31'];
  assert.equal(c.distanceFor(byd, 'elektr', from, to), 3282);
  assert.equal(c.distanceFor(byd, 'benzin', from, to), 763);
  assert.equal(c.totalOdometerAt(byd, to), 11474 + 28348);
  assert.equal(c.vehicleStats(byd, from, to).distance, 4045);
  close(c.byNorm(byd, 'benzin', from, to), (763 * 6.9) / 100);
  close(c.byNorm(man, 'dizel', from, to), 2266 * 0.365 + 240.7 * 1.3);
  assert.equal(c.vehicleStats(man, from, to).workDays, 26);
});

test("servis eslatmalari: km va kun bo'yicha, rusum qoidasi ustun", () => {
  const v = V({ id: 1, model: 'Isuzu', plate: '50 263 KAA', fuel1: 'metan', start_date: '2026-01-01', start_odometer: 100000 });
  const s = {
    vehicles: [v],
    rules: [
      { id: 1, part: 'Motor moyi', km_interval: 10000, days_interval: 180, model: '', active: 1 },
      { id: 2, part: 'Motor moyi', km_interval: 8000, days_interval: null, model: 'isuzu', active: 1 },
      { id: 3, part: 'Akkumulator', km_interval: null, days_interval: 1095, model: '', active: 1 },
    ],
    records: [{ vehicle_id: 1, date: '2026-10-01', part: 'motor moyi', odometer: 108000 }],
    readings: [{ vehicle_id: 1, date: '2026-11-10', value: 115700, meter: 1 }],
    docs: [{ id: 9, vehicle_id: 1, type: 'gaz_ballon', title: '', next_date: '2026-11-01' }],
  };
  const r = computeReminders(s, '2026-11-13', {});
  const oil = r.find((e) => e.title === 'Motor moyi');
  assert.equal(oil.dueKm, 116000);
  assert.equal(oil.remainingKm, 300);
  assert.equal(oil.status, 'soon');
  const doc = r.find((e) => e.isDoc);
  assert.equal(doc.status, 'overdue');
  assert.equal(doc.remainingDays, -12);
  const bat = r.find((e) => e.title === 'Akkumulator');
  assert.equal(bat.noHistory, true);
  assert.equal(bat.dueDate, '2028-12-31');
  assert.equal(r[0].isDoc, true); // kechikkan birinchi
});

test("shinalar: har o'rnatish alohida, yangilari eng eskilarini almashtiradi", () => {
  const v = V({ id: 1, model: 'Isuzu', plate: '50 263 KAA', grp: 'yukli', fuel1: 'metan', start_date: '2026-01-01', start_odometer: 100000 });
  const s = {
    vehicles: [v],
    rules: [{ id: 1, part: 'Shina', km_interval: 70000, days_interval: null, model: '', active: 1 }],
    records: [
      { id: 1, vehicle_id: 1, date: '2026-03-01', part: 'Shina', odometer: 110000, qty: 4, prev_odometer: 60000 },
      { id: 2, vehicle_id: 1, date: '2026-09-01', part: 'Shina', odometer: 125000, qty: 2 },
    ],
    readings: [{ vehicle_id: 1, date: '2026-11-10', value: 128000, meter: 1 }],
  };
  const r = computeReminders(s, '2026-11-13', {}).filter((e) => e.title === 'Shina');
  // 6 ta: 2 eski (60 000 da o'rnatilgan) -> 09-01 da shu 2 tasi almashdi; qolgan: 4 ta (110 000), 2 ta (125 000)
  assert.deepEqual(r.map((e) => [e.qty, e.installedOdo]).sort((a, b) => a[1] - b[1]), [[4, 110000], [2, 125000]]);
  assert.equal(r.find((e) => e.qty === 4).remainingKm, 110000 + 70000 - 128000);

  // birinchi yozuvda 4 ta: qolgan 2 tasi eski (oldingi ko'rsatkich bilan) alohida ko'rinadi
  const r2 = computeReminders({ ...s, records: [s.records[0]] }, '2026-11-13', {}).filter((e) => e.title === 'Shina');
  assert.deepEqual(r2.map((e) => [e.qty, e.installedOdo]), [[2, 60000], [4, 110000]]);
  assert.equal(r2[0].status, 'ok');
  assert.equal(r2[0].remainingKm, 60000 + 70000 - 128000);
});
