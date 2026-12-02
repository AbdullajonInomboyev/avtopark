// Texnikalar ro'yxatini Excel'dan kiritish ("Жами руйхат" va "СУГ автотранспорт руйхати" shakllari).
// Ishlatish:
//   node tool/import-list.js <jami.xlsx> [sug.xlsx]            -> faqat ko'rsatadi (hech narsa yozmaydi)
//   node tool/import-list.js <jami.xlsx> [sug.xlsx] --apply    -> bazaga yozadi
//   node tool/import-list.js <jami.xlsx> <sug.xlsx> --sections -> bor texnikalarni bo'limlarga ajratadi (SUG ro'yxatidagilar = sug)
// Baza: AVTOPARK_DATA/avtopark.db (standart: ./data). Bazada bor raqamlar qayta qo'shilmaydi.
import ExcelJS from 'exceljs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDb } from '../src/db.js';

const START_DATE = '2026-11-01';

const val = (cell) => {
  const v = cell.value;
  if (v && typeof v === 'object') {
    if (v.richText) return v.richText.map((x) => x.text).join('');
    if ('result' in v) return v.result;
    if (v.text) return v.text;
    return null;
  }
  return v;
};
const txt = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());

// Kirill harflarini lotin o'xshashlariga (raqamdagi harflar aralash yozilgan)
const LOOK = { А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', У: 'Y' };
export function normPlate(p) {
  const s = txt(p);
  if (!s || /^(б\/н|рақамсиз|ракамсиз)$/i.test(s)) return 'б/н';
  return s.toUpperCase().replace(/[АВЕКМНОРСТХУ]/g, (c) => LOOK[c]);
}

const DISTRICT_KEYS = [
  ['Автохўжалик', 'ATX'], ['Поп', 'Pop'], ['Мингбул', 'Mingbuloq'], ['Уйчи', 'Uychi'], ['Чуст', 'Chust'],
  ['Косонсо', 'Kosonsoy'], ['Учқ', "Uchqo'rg'on"], ['Чорт', 'Chortoq'], ['Янгиқ', "Yangiqo'rg'on"], ['Норин', 'Norin'],
  ['Тура', "To'raqo'rg'on"], ['Тўра', "To'raqo'rg'on"], ['Наманган', 'Namangan'],
];
const districtOf = (section) => DISTRICT_KEYS.find(([k]) => section.includes(k))?.[1] ?? null;

export function groupOf(type) {
  const s = type.toLowerCase();
  if (/мотоцикл|мотороллер/.test(s)) return 'moto';
  if (/енгил|автофургон|автобус/.test(s)) return 'yengil';
  if (/бортли|ағдарма|агдарма|тягач|тиркама|контейнеровоз|цистерна|грузо/.test(s)) return 'yukli';
  return 'maxsus';
}
const isHours = (s) => /сварочн|комп?ерессор|эксковатор|генератор|двигател|агрегат/i.test(s);

export function fuelOf(f) {
  const s = txt(f).toLowerCase();
  if (s.includes('гибрид')) return ['benzin', 'elektr'];
  if (s.includes('сиқилган') || s.includes('сикилган')) return ['metan', null];
  if (s.includes('суюқ') || s.includes('суюк')) return ['propan', null];
  if (s.includes('бензин')) return ['benzin', null];
  if (s.includes('электр')) return ['elektr', null];
  return ['dizel', null]; // дизел, г/д, бўш (тиркамалар)
}

/// Asosiy ro'yxat: bo'lim sarlavhalari va texnika qatorlari.
async function readMain(file) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  const out = [];
  let section = '';
  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const c = (i) => val(row.getCell(i));
    const c1 = c(1), c2 = c(2), c3 = txt(c(3)), c4 = txt(c(4));
    if (/Филиал балансида/.test(txt(c1))) break;
    if (typeof c2 === 'string' && txt(c2) && txt(c2) === c3) { section = txt(c2); continue; }
    if (typeof c1 === 'string' && txt(c1) && txt(c1) === txt(c2)) { section = txt(c1); continue; }
    if (!c3 || !(typeof c1 === 'number' || typeof c2 === 'number')) continue;
    const equip = /ГНП|ГНС|Қурилиш/.test(section); // u yerda 3-ustun nomi, 4-ustun modeli
    out.push({
      section, model: equip ? `${c3} ${c4}`.trim() : c3, type: equip ? c3 : c4,
      plate: normPlate(c(5)), year: Number(c(6)) || null, status: txt(c(7)), fuel: txt(c(8)), gps: txt(c(9)),
    });
  }
  return out;
}

/// SUG ro'yxati: qo'shimcha ustunlar (me'yor, joylashuv, vazifa, ballon, izoh).
async function readSug(file) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  const out = [];
  let section = '';
  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const c = (i) => val(row.getCell(i));
    const c1 = c(1), c2 = c(2), c3 = txt(c(3));
    if (typeof c2 === 'string' && txt(c2) && txt(c2) === c3) { section = txt(c2); continue; }
    if (!c3 || typeof c2 !== 'number') continue;
    const norm = Number(c(14));
    out.push({
      section, model: c3.replace(/^"|"$/g, '').trim(), type: txt(c(4)), plate: normPlate(c(5)), year: Number(c(6)) || null,
      norm: Number.isFinite(norm) && norm > 0 ? norm : null, location: txt(c(17)), purpose: txt(c(18)),
      status: txt(c(20)), fuel: txt(c(21)), balloon: txt(c(22)), gps: txt(c(23)), remark: txt(c(25)), no: c1,
    });
  }
  return out;
}

export async function buildList(mainFile, sugFile) {
  const main = await readMain(mainFile);
  const sug = sugFile ? await readSug(sugFile) : [];
  const sugBy = new Map(sug.filter((s) => s.plate !== 'б/н').map((s) => [s.plate, s]));
  const used = new Set();
  const toVehicle = (m, s) => {
    const [fuel1, fuel2] = fuelOf(s?.fuel || m.fuel);
    const status = s?.status || m.status;
    const notes = [`Тури: ${m.type}`];
    if (status && status !== 'соз') notes.push(`Ҳолати: ${status}`);
    if (m.gps || s?.gps) notes.push(`ЖПС: ${s?.gps || m.gps}`);
    if (s?.location) notes.push(`Жойлашуви: ${s.location}`);
    if (s?.balloon) notes.push(`Газ баллон: ${s.balloon}`);
    if (s?.remark) notes.push(`Изоҳ: ${s.remark}`);
    if (/г\/д/.test(s?.fuel || '')) notes.push(`Ёқилғи (рўйхатда): ${s.fuel}`);
    return {
      model: m.model, plate: m.plate, year: m.year, grp: groupOf(m.type), fuel1, fuel2,
      meter: isHours(`${m.type} ${m.model}`) ? 'soat' : 'km', district: districtOf(m.section), department: m.section,
      assigned_person: s?.purpose || '', working: status.startsWith('соз') ? 1 : 0, notes: notes.join('; '),
      norm: s?.norm ?? null,
      section: s ? 'sug' : 'tabiiy',
    };
  };
  const list = main.map((m) => {
    const s = m.plate !== 'б/н' ? sugBy.get(m.plate) : null;
    if (s) used.add(s.plate);
    return toVehicle(m, s);
  });
  const extra = sug.filter((s) => s.plate !== 'б/н' && !used.has(s.plate));
  for (const s of extra) list.push(toVehicle({ ...s, gps: s.gps }, s));
  return { list, mainCount: main.length, sugCount: sug.length, matched: used.size, extra: extra.length };
}

export function applyList(db, list) {
  const districts = new Map(db.prepare('SELECT id, name FROM districts').all().map((d) => [d.name, d.id]));
  const existing = db.prepare('SELECT plate, model, department FROM vehicles').all();
  const plates = new Set(existing.map((v) => normPlate(v.plate)).filter((p) => p !== 'б/н'));
  const noPlate = new Set(existing.filter((v) => normPlate(v.plate) === 'б/н').map((v) => `${v.model}|${v.department}`));
  const insV = db.prepare(`INSERT INTO vehicles(model, plate, year, grp, fuel1, fuel2, meter, district_id, department, assigned_person,
    working, start_date, start_odometer, notes, section) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)`);
  const insN = db.prepare('INSERT INTO fuel_norms(vehicle_id, fuel, value, valid_from) VALUES (?,?,?,?)');
  let added = 0, skipped = 0, norms = 0;
  const seenNoPlate = new Map();
  db.exec('BEGIN');
  try {
    for (const v of list) {
      if (v.plate !== 'б/н') {
        if (plates.has(v.plate)) { skipped++; continue; }
        plates.add(v.plate);
      } else {
        // raqamsiz texnikalar: bir bo'limda bir xil nomlilar soni bo'yicha
        const k = `${v.model}|${v.department}`;
        const n = (seenNoPlate.get(k) || 0) + 1;
        seenNoPlate.set(k, n);
        const have = existing.filter((e) => normPlate(e.plate) === 'б/н' && `${e.model}|${e.department}` === k).length;
        if (noPlate.has(k) && n <= have) { skipped++; continue; }
      }
      const r = insV.run(v.model, v.plate, v.year, v.grp, v.fuel1, v.fuel2, v.meter, v.district ? districts.get(v.district) ?? null : null,
        v.department, v.assigned_person, v.working, START_DATE, v.notes, v.section);
      if (v.norm) { insN.run(Number(r.lastInsertRowid), v.fuel1, v.norm, START_DATE); norms++; }
      added++;
    }
    db.prepare('INSERT INTO audit_log(at, user_id, action, entity, details) VALUES (?,?,?,?,?)')
      .run(new Date().toISOString(), null, 'import', 'vehicles', `excel: +${added}, skip ${skipped}`);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { added, skipped, norms };
}

/// Bazadagi texnikalarni ro'yxat bo'yicha bo'limlarga ajratadi (raqam bo'yicha). Ro'yxatda yo'q texnikalarga tegmaydi.
export function assignSections(db, list) {
  const byPlate = new Map(list.filter((v) => v.plate !== 'б/н').map((v) => [v.plate, v.section]));
  const up = db.prepare('UPDATE vehicles SET section = ? WHERE id = ?');
  const out = { sug: 0, tabiiy: 0, unchanged: 0 };
  db.exec('BEGIN');
  try {
    for (const v of db.prepare('SELECT id, plate, section FROM vehicles').all()) {
      const sec = byPlate.get(normPlate(v.plate));
      if (!sec || sec === v.section) { out.unchanged++; continue; }
      up.run(sec, v.id);
      out[sec]++;
    }
    db.prepare('INSERT INTO audit_log(at, user_id, action, entity, details) VALUES (?,?,?,?,?)')
      .run(new Date().toISOString(), null, 'sections', 'vehicles', JSON.stringify(out));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const files = args.filter((a) => !a.startsWith('--'));
  if (!files.length) { console.error('Ishlatish: node tool/import-list.js jami.xlsx [sug.xlsx] [--apply]'); process.exit(1); }
  const r = await buildList(files[0], files[1]);
  const count = (k) => Object.entries(r.list.reduce((a, v) => ({ ...a, [v[k] ?? '—']: (a[v[k] ?? '—'] || 0) + 1 }), {})).map(([a, b]) => `${a}: ${b}`).join(', ');
  console.log(`Asosiy ro'yxat: ${r.mainCount} ta; SUG ro'yxati: ${r.sugCount} ta (${r.matched} tasi mos keldi, ${r.extra} tasi yangi)`);
  console.log(`Jami kiritiladi: ${r.list.length} ta`);
  console.log(`Hududlar — ${count('district')}`);
  console.log(`Yoqilg'i — ${count('fuel1')}`);
  console.log(`Guruh — ${count('grp')}`);
  console.log(`Soz: ${r.list.filter((v) => v.working).length}, nosoz/boshqa: ${r.list.filter((v) => !v.working).length}`);
  console.log(`Me'yori bor: ${r.list.filter((v) => v.norm).length}, moto-soat: ${r.list.filter((v) => v.meter === 'soat').length}`);
  if (args.includes('--show')) for (const v of r.list) console.log(JSON.stringify(v));
  console.log(`Bo'lim — ${count('section')}`);
  if (args.includes('--sections')) {
    const dataDir = process.env.AVTOPARK_DATA || path.resolve('data');
    const db = openDb(path.join(dataDir, 'avtopark.db'));
    console.log("Bo'limlarga ajratildi:", assignSections(db, r.list));
    console.log(db.prepare('SELECT section, COUNT(*) c FROM vehicles GROUP BY section').all().map((x) => `${x.section}: ${x.c}`).join(', '));
    db.close();
  } else if (apply) {
    const dataDir = process.env.AVTOPARK_DATA || path.resolve('data');
    const db = openDb(path.join(dataDir, 'avtopark.db'));
    console.log('Bazaga yozildi:', applyList(db, r.list));
    db.close();
  } else console.log('(Faqat ko\'rish. Yozish uchun --apply qo\'shing.)');
}
