import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { createApp } from '../src/app.js';
import { seed } from '../tool/seed.js';

let server, base, dir, cookie = '';

let section = '';
async function api(method, url, body, raw = false) {
  const res = await fetch(base + url, {
    method,
    headers: { 'content-type': 'application/json', cookie, ...(section ? { 'x-section': section } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  if (raw) return res;
  const j = await res.json();
  if (!res.ok) throw Object.assign(new Error(j.error), { status: res.status });
  return j;
}

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avtopark-'));
  const app = createApp({ dataDir: dir });
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('birinchi admin, login, himoya', async () => {
  assert.equal((await api('GET', '/api/auth/state')).needsSetup, true);
  await assert.rejects(api('GET', '/api/vehicles'), (e) => e.status === 401);
  await api('POST', '/api/auth/setup', { username: 'boss', full_name: 'Rahbar', password: 'secret12' });
  const st = await api('GET', '/api/auth/state');
  assert.equal(st.user.role, 'admin');
  await assert.rejects(api('POST', '/api/auth/setup', { username: 'x', full_name: 'x', password: 'secret12' }), (e) => e.status === 409);
  await api('POST', '/api/auth/logout');
  await assert.rejects(api('POST', '/api/auth/login', { username: 'boss', password: 'nope' }), (e) => e.status === 401);
  await api('POST', '/api/auth/login', { username: 'BOSS', password: 'secret12' });
  assert.equal((await api('GET', '/api/auth/state')).user.username, 'boss');
});

test("texnika, yoqilg'i, spidometr, oy yakuni, eslatma", async () => {
  const { id } = await api('POST', '/api/vehicles/full', {
    vehicle: { model: 'Damas', plate: '01 A 123 AA', grp: 'yukli', fuel1: 'metan', meter: 'km', start_date: '2026-10-01', start_odometer: 1000, start_balance1: 10, working: true },
    norms: [{ fuel: 'metan', value: '8,5' }],
  });
  await api('POST', '/api/fuel', { vehicle_id: id, date: '2026-10-05', fuel: 'metan', amount: '100', cash: false });
  await api('POST', '/api/odometer', { date: '2026-10-31', items: [{ id, value: '2 000' }] });
  const od = await api('GET', '/api/odometer?date=2026-10-31');
  assert.equal(od.find((r) => r.id === id).value, 2000);
  await api('POST', '/api/month', { month: '2026-10-01', rows: [{ id, work_days: 20, ton_km: '', fuels: [{ fuel: 'metan', measured: '22' }] }] });
  const m = await api('GET', '/api/month?month=2026-10');
  const row = m.rows.find((r) => r.id === id);
  assert.equal(row.work_days, 20);
  assert.equal(row.fuels[0].measured, 22);
  const stats = await api('GET', '/api/reports/stats?from=2026-10-01&to=2026-10-31');
  const f = stats.find((s) => s.vehicle.id === id).fuels[0];
  assert.equal(f.byNorm, 85);
  assert.equal(f.actual, 10 + 100 - 22);
  const det = await api('GET', `/api/vehicles/${id}`);
  assert.equal(det.norms[0].value, 8.5);
  assert.ok(det.reminders.length >= 5);
  await assert.rejects(api('POST', '/api/fuel', { vehicle_id: id, date: '2026-13-01', fuel: 'metan', amount: 1 }), (e) => e.status === 400);
  const done = await api('POST', '/api/reminders/done', { vehicle_id: id, part: 'Motor moyi va filtri', date: '2026-10-31' });
  assert.ok(done.id);
  const recs = await api('GET', '/api/records?from=2026-10-01&to=2026-10-31');
  assert.equal(recs[0].odometer, 2000);
});

test('operator: o\'chira olmaydi, sozlamani o\'zgartira olmaydi', async () => {
  await api('POST', '/api/users', { username: 'op', full_name: 'Operator', password: 'secret12', role: 'operator' });
  const keep = cookie;
  cookie = '';
  await api('POST', '/api/auth/login', { username: 'op', password: 'secret12' });
  const vs = await api('GET', '/api/vehicles');
  await assert.rejects(api('DELETE', `/api/vehicles/${vs[0].id}`), (e) => e.status === 403);
  await assert.rejects(api('PUT', '/api/settings', { city: 'x' }), (e) => e.status === 403);
  cookie = keep;
});

test('hamma Excel hisobotlar ochiladi (namuna ma\'lumot bilan)', async () => {
  // Namuna ma'lumotni alohida bazaga yozib, o'sha bilan server ochamiz
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'avtopark-seed-'));
  const app2 = createApp({ dataDir: d2 });
  seed(app2.locals.db());
  const s2 = await new Promise((r) => { const s = app2.listen(0, '127.0.0.1', () => r(s)); });
  const saveBase = base, saveCookie = cookie;
  base = `http://127.0.0.1:${s2.address().port}`; cookie = '';
  try {
    await api('POST', '/api/auth/login', { username: 'admin', password: 'admin123' });
    const kinds = ['monthly', 'act', 'mileage', 'hududgaz', 'diesel', 'balloon', 'service'];
    const res = await api('GET', `/api/reports/xlsx?kinds=${kinds.join(',')}&from=2026-10-01&to=2026-10-31`, undefined, true);
    assert.equal(res.status, 200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await res.arrayBuffer()));
    assert.equal(wb.worksheets.length, 7);
    const ws = wb.getWorksheet('ёнилғи харажати');
    assert.match(String(ws.getCell('A4').value), /2026 - йил октябр ойи/);
    const plates = [];
    ws.eachRow((r) => plates.push(r.getCell(3).value));
    assert.ok(plates.includes('50 861 SBA'));
    const dash = await api('GET', '/api/dashboard');
    assert.equal(dash.vehicles, 13);
    assert.ok(dash.overdue > 0);
    const bk = await api('POST', '/api/backups');
    assert.match(bk.name, /^avtopark-/);
  } finally {
    s2.close(); base = saveBase; cookie = saveCookie;
    fs.rmSync(d2, { recursive: true, force: true });
  }
});

test('omborxona: kirim, chiqim, qoldiq, servis yozuvi, hisobot', async () => {
  const { id: vid } = await api('POST', '/api/vehicles/full', {
    vehicle: { model: 'Isuzu', plate: '50 999 ZZZ', grp: 'yukli', fuel1: 'metan', meter: 'km', start_date: '2026-10-01', start_odometer: 5000, working: true },
  });
  // Kirim: biri mavjud mahsulot, biri yangi (nomi bilan)
  const { id: oil } = await api('POST', '/api/stock/items', { name: 'Moy 15W-40', category: 'moy', unit: 'litr', min_qty: 10 });
  await api('POST', '/api/stock/docs', { kind: 'in', date: '2026-10-02', number: '15', partner: 'Avto savdo', lines: [
    { item_id: oil, qty: '20', price: '30 000' },
    { new_item: { name: 'Akkumulyator 190A', category: 'akkumulyator', unit: 'dona' }, qty: 2, price: 1500000, serial: 'AK-1, AK-2' },
  ] });
  await api('POST', '/api/stock/docs', { kind: 'in', date: '2026-10-03', lines: [{ item_id: oil, qty: 10, price: 36000 }] });
  let items = await api('GET', '/api/stock/items');
  const o = items.find((i) => i.id === oil);
  assert.equal(o.qty, 30);
  assert.equal(o.avg_price, 32000);
  const akk = items.find((i) => i.name === 'Akkumulyator 190A');
  assert.equal(akk.qty, 2);

  // Qoldiqdan ko'p chiqim bo'lmaydi
  await assert.rejects(api('POST', '/api/stock/docs', { kind: 'out', date: '2026-10-05', lines: [{ item_id: oil, qty: 31 }] }), (e) => e.message.startsWith('stock_short'));

  // Texnikaga chiqim + servis yozuvi
  const out = await api('POST', '/api/stock/docs', { kind: 'out', date: '2026-10-10', vehicle_id: vid, partner: 'Haydovchi Aliyev', service_part: 'Motor moyi va filtri', lines: [{ item_id: oil, qty: 8 }] });
  assert.ok(out.service_record_id);
  items = await api('GET', '/api/stock/items');
  assert.equal(items.find((i) => i.id === oil).qty, 22);
  const det = await api('GET', `/api/vehicles/${vid}`);
  assert.equal(det.stock.length, 1);
  assert.equal(det.stock[0].price, 32000);
  const rec = det.records.find((r) => r.id === out.service_record_id);
  assert.equal(rec.cost, 256000);
  assert.equal(rec.odometer, 5000);

  // Kirim keyinroq sana bilan kiritilgan bo'lsa ham oldingi sanaga chiqim qilinadi (hozirgi qoldiq yetarli);
  // qo'lda kiritilgan km servis yozuviga va chiqim hujjatiga yoziladi
  const early = await api('POST', '/api/stock/docs', { kind: 'out', date: '2026-10-01', vehicle_id: vid, odometer: '4 900', service_part: 'Motor moyi va filtri', lines: [{ item_id: oil, qty: 1 }] });
  const det2 = await api('GET', `/api/vehicles/${vid}`);
  const rec2 = det2.records.find((r) => r.id === early.service_record_id);
  assert.equal(rec2.odometer, 4900);
  assert.equal(rec2.cost, 32000);
  assert.equal(det2.stock.find((x) => x.doc_id === early.id).odometer, 4900);
  await assert.rejects(api('POST', '/api/stock/docs', { kind: 'out', date: '2026-10-12', vehicle_id: vid, odometer: 'abc', lines: [{ item_id: oil, qty: 1 }] }));
  await api('DELETE', `/api/stock/docs/${early.id}`);

  // Ishlatilgan kirimni o'chirib bo'lmaydi; chiqimni o'chirsa servis yozuvi ham o'chadi
  await api('POST', '/api/stock/docs', { kind: 'out', date: '2026-10-11', vehicle_id: vid, lines: [{ item_id: akk.id, qty: 1, serial: 'AK-1' }] });
  const docs = await api('GET', '/api/stock/docs?from=2026-10-01&to=2026-10-31&kind=in');
  await assert.rejects(api('DELETE', `/api/stock/docs/${docs.find((d) => d.number === '15').id}`), (e) => e.message === 'stock_used');
  await api('DELETE', `/api/stock/docs/${out.id}`);
  assert.equal((await api('GET', `/api/vehicles/${vid}`)).records.some((r) => r.id === out.service_record_id), false);
  // Harakati bor mahsulotni o'chirib bo'lmaydi
  await assert.rejects(api('DELETE', `/api/stock/items/${oil}`), (e) => e.message === 'conflict');

  // Excel
  const res = await api('GET', '/api/reports/xlsx?kinds=stock,stock_issue&from=2026-10-01&to=2026-10-31', undefined, true);
  assert.equal(res.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await res.arrayBuffer()));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['омбор айланма', 'омбордан чиқим']);
  const ws = wb.worksheets[1];
  let found = false;
  ws.eachRow((r) => { if (String(r.getCell(6).value || '').includes('Akkumulyator 190A (AK-1)')) found = true; });
  assert.ok(found);
  const meta = await api('GET', '/api/meta');
  assert.equal(meta.stockLow, 0);
});

test("bo'limlar: SUG texnikasi tabiiy gazda ko'rinmaydi, foydalanuvchi bo'limga cheklanadi, tumanlar hisoboti", async () => {
  section = 'sug';
  const { id } = await api('POST', '/api/vehicles/full', {
    vehicle: { model: 'MAN TGS', plate: '50 282 XAA', grp: 'yukli', fuel1: 'dizel', meter: 'km', start_date: '2026-10-01', start_odometer: 0, working: true, district_id: 6 },
    norms: [{ fuel: 'dizel', value: 30 }],
  });
  await api('POST', '/api/fuel', { vehicle_id: id, date: '2026-10-05', fuel: 'dizel', amount: 200 });
  assert.ok((await api('GET', '/api/vehicles')).some((v) => v.id === id));
  assert.equal((await api('GET', '/api/meta')).section, 'sug');
  section = 'tabiiy';
  assert.ok(!(await api('GET', '/api/vehicles')).some((v) => v.id === id));
  assert.ok(!(await api('GET', '/api/fuel?from=2026-10-01&to=2026-10-31')).some((f) => f.vehicle_id === id));
  await assert.rejects(api('GET', `/api/vehicles/${id}`), (e) => e.status === 404);
  const secs = await api('GET', '/api/sections');
  assert.deepEqual(secs.map((x) => x.key), ['tabiiy', 'sug']);

  // SUG'ga cheklangan kirituvchi tabiiy gazni so'rasa ham SUG'ni ko'radi
  await api('POST', '/api/users', { username: 'sugop', full_name: 'SUG op', password: 'secret12', role: 'operator', section: 'sug' });
  const keep = cookie;
  cookie = '';
  await api('POST', '/api/auth/login', { username: 'sugop', password: 'secret12' });
  section = 'tabiiy';
  const m = await api('GET', '/api/meta');
  assert.equal(m.section, 'sug');
  assert.deepEqual(m.sections, ['sug']);
  assert.ok((await api('GET', '/api/vehicles')).some((v) => v.id === id));
  cookie = keep;

  // Tumanlar hisoboti va tuman filtri
  section = 'sug';
  const st = await api('GET', '/api/reports/stats?from=2026-10-01&to=2026-10-31&district_id=6');
  assert.equal(st.length, 1);
  assert.equal((await api('GET', '/api/reports/stats?from=2026-10-01&to=2026-10-31&district_id=1')).length, 0);
  const res = await api('GET', '/api/reports/xlsx?kinds=districts,monthly&from=2026-10-01&to=2026-10-31', undefined, true);
  assert.equal(res.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await res.arrayBuffer()));
  const ws = wb.getWorksheet('туманлар кесимида');
  let pop = null;
  ws.eachRow((r) => { if (r.getCell(2).value === 'Pop') pop = r; });
  assert.ok(pop);
  assert.equal(pop.getCell(3).value, 1);
  assert.equal(pop.getCell(7).value, 200);
  assert.match(String(ws.getCell('A1').value), /Наманган СУГ/);
  section = '';
});

test("oylik hisob: qo'lda yurgan km va sarf, guruh me'yori, farq", async () => {
  section = '';
  await api('POST', '/api/auth/login', { username: 'boss', password: 'secret12' });
  const { id } = await api('POST', '/api/vehicles/full', {
    vehicle: { model: 'Isuzu', plate: '01 U 777 UU', grp: 'yukli', fuel1: 'dizel', meter: 'km', start_date: '2026-09-01', start_odometer: 0, working: true },
    norms: [],
  });
  await api('PUT', '/api/group-norms', { norms: [{ grp: 'yukli', fuel: 'dizel', value: '25' }, { grp: 'yengil', fuel: 'metan', value: '8' }] });
  const gn = await api('GET', '/api/group-norms');
  assert.equal(gn.find((g) => g.grp === 'yukli' && g.fuel === 'dizel').value, 25);
  await api('PUT', '/api/usage', { vehicle_id: id, month: '2026-09-01', fuels: [{ fuel: 'dizel', km: '1 000', consumed: '270' }] });
  const m = await api('GET', '/api/month?month=2026-09');
  const f = m.rows.find((r) => r.id === id).fuels[0];
  assert.equal(f.km, 1000);
  assert.equal(f.norm, 25);
  assert.equal(f.norm_source, 'group');
  assert.equal(f.byNorm, 250);
  assert.equal(f.diff, 20);
  // Oy yakuni sahifasidan saqlash ham ishlaydi
  await api('POST', '/api/month', { month: '2026-09-01', rows: [{ id, work_days: 22, ton_km: '', fuels: [{ fuel: 'dizel', km: '800', consumed: '190', measured: '' }] }] });
  const u = await api('GET', `/api/usage?vehicle_id=${id}`);
  const sep = u.months.find((x) => x.month === '2026-09-01').fuels[0];
  assert.equal(sep.byNorm, 200);
  assert.equal(sep.diff, -10);
  // Hisobotlarda ham qo'lda kiritilgan km va sarf ishlatiladi
  const st = await api('GET', '/api/reports/stats?from=2026-09-01&to=2026-09-30');
  const vs = st.find((x) => x.vehicle.id === id);
  assert.equal(vs.distance, 800);
  assert.equal(vs.fuels[0].actual, 190);
  assert.equal(vs.fuels[0].byNorm, 200);
  const res = await api('GET', '/api/reports/xlsx?kinds=monthly,districts,hududgaz&from=2026-09-01&to=2026-09-30', undefined, true);
  assert.equal(res.status, 200);
});

test("oylik km kiritilsa joriy spidometr ham oshadi", async () => {
  section = '';
  const { id } = await api('POST', '/api/vehicles/full', {
    vehicle: { model: 'Isuzu NQR', plate: '50 266 KAA', grp: 'yukli', fuel1: 'metan', meter: 'km', start_date: '2026-10-01', start_odometer: 0, working: true },
    norms: [{ fuel: 'metan', value: '24' }],
  });
  await api('POST', '/api/odometer', { date: '2026-10-31', items: [{ id, value: '2545' }] });
  await api('PUT', '/api/usage', { vehicle_id: id, month: '2026-11-01', fuels: [{ fuel: 'metan', km: '1000', consumed: '' }] });
  let st = await api('GET', '/api/reports/stats?from=2026-11-01&to=2026-11-30');
  let vs = st.find((x) => x.vehicle.id === id);
  assert.equal(vs.odoStart, 2545);
  assert.equal(vs.odoEnd, 3545);
  assert.equal(vs.distance, 1000);
  // keyingi oy km kiritilmasa, spidometr farqi 0; kiritilsa yana qo'shiladi
  await api('PUT', '/api/usage', { vehicle_id: id, month: '2026-12-01', fuels: [{ fuel: 'metan', km: '500', consumed: '' }] });
  st = await api('GET', '/api/reports/stats?from=2026-12-01&to=2026-12-31');
  vs = st.find((x) => x.vehicle.id === id);
  assert.equal(vs.odoEnd, 4045);
  // haqiqiy spidometr kiritilsa, u ustun turadi
  await api('POST', '/api/odometer', { date: '2026-12-20', items: [{ id, value: '4200' }] });
  st = await api('GET', '/api/reports/stats?from=2026-12-01&to=2026-12-31');
  vs = st.find((x) => x.vehicle.id === id);
  assert.equal(vs.odoEnd, 4200);
  assert.equal(vs.distance, 500);
});
