// Namuna ma'lumot bilan baza (sinov va ko'rsatish uchun).
// Ishlatish: AVTOPARK_DATA=/yo'l npm run seed   (bor bazaga qo'shmaydi: bo'sh baza kerak)
import path from 'node:path';
import fs from 'node:fs';
import { openDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

export function seed(db, { adminPassword = 'admin123' } = {}) {
  if (db.prepare('SELECT COUNT(*) c FROM vehicles').get().c > 0) throw new Error('Baza bo\'sh emas');
  db.prepare('INSERT INTO users(username, full_name, pass_hash, role) VALUES (?,?,?,?)').run('admin', 'Administrator', hashPassword(adminPassword), 'admin');
  const dist = db.prepare('SELECT id, name FROM districts').all();
  const atx = dist.find((d) => d.name === 'ATX').id;
  const chust = dist.find((d) => d.name === 'Chust').id;
  const data = [
    ['Шинерай', '50 861 SBA', 'benzin', null, 'yengil', 57209, 58852, 59610, 11.5, 32, 174],
    ['BYD', '50 104 AAA', 'benzin', 'elektr', 'yengil', 35777, 39822, 41400, 6.9, 37, 55],
    ['Дамас VAN', '50 027 KAA', 'metan', null, 'yukli', 591898, 594439, 595600, 7.8, 6, 194],
    ['Дамас VAN', '50 905 JAA', 'metan', null, 'yukli', 693080, 696762, 698100, 7.8, 5, 294],
    ['Кобалт', '50 299 PBA', 'metan', null, 'yengil', 420178, 423224, 424500, 8.5, 13, 251],
    ['Кобалт', '50 577 RAA', 'metan', null, 'yengil', 333203, 336234, 337900, 8.0, 3, 247],
    ['Ласетти', '50 154 AAA', 'metan', null, 'yengil', 300392, 303280, 304700, 10.0, 11, 290],
    ['Газел 330232', '50 059 GBA', 'metan', null, 'yukli', 344688, 348389, 349800, 16.5, 16, 343],
    ['Исузу', '50 263 KAA', 'metan', null, 'yukli', 455880, 458472, 459700, 24.0, 20, 638],
    ['Исузу', '50 266 KAA', 'metan', null, 'yukli', 446389, 448934, 449600, 24.0, 42, 572],
    ['МАН 26400 42 м3', '50 283 XAA', 'dizel', null, 'yukli', 639986, 641865, 642900, 36.5, 323, 770],
    ['КАМАЗ-5410', '50 463 GAA', 'dizel', null, 'yukli', 111298, 112185, 112600, 35.0, 70, 420],
    ['ISUZU FVR автокран', '50 780 ZAA', 'dizel', null, 'maxsus', 53542, 54198, 54500, 25.0, 82, 1030],
  ];
  const insV = db.prepare(`INSERT INTO vehicles(model, plate, year, grp, fuel1, fuel2, meter, ton_km_norm, district_id, department, assigned_person,
    working, start_date, start_odometer, start_odometer2, start_balance1) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insN = db.prepare('INSERT INTO fuel_norms(vehicle_id, fuel, value, valid_from) VALUES (?,?,?,?)');
  const insR = db.prepare('INSERT INTO odometer_readings(vehicle_id, date, value, meter) VALUES (?,?,?,?)');
  const insF = db.prepare('INSERT INTO fuel_entries(vehicle_id, date, fuel, amount, cash) VALUES (?,?,?,?,?)');
  const insW = db.prepare('INSERT INTO work_logs(vehicle_id, month, work_days, ton_km) VALUES (?,?,?,?)');
  const insS = db.prepare('INSERT INTO service_records(vehicle_id, date, part, odometer, cost) VALUES (?,?,?,?,?)');
  const insD = db.prepare(`INSERT INTO vehicle_docs(vehicle_id, type, title, issued_date, next_date, balloon_capacity, balloon_count, balloon_made) VALUES (?,?,?,?,?,?,?,?)`);
  db.exec('BEGIN');
  for (const d of data) {
    const [model, plate, f1, f2, grp, s0, s1, s2, norm, bal, given] = d;
    const tk = model.startsWith('МАН') || model.startsWith('КАМАЗ') ? 1.3 : null;
    const id = Number(insV.run(model, plate, 2015, grp, f1, f2, 'km', tk, plate.includes('KAA') ? chust : atx, 'АТХ бўлими', 'Ж.Кочкаров',
      plate === '50 463 GAA' ? 0 : 1, '2026-10-01', s0, f2 ? 25066 : 0, bal).lastInsertRowid);
    insN.run(id, f1, norm, '2026-01-01');
    if (f2) insN.run(id, f2, 15, '2026-01-01');
    insR.run(id, '2026-10-31', s1, 1);
    insR.run(id, '2026-11-12', s2, 1);
    if (f2) { insR.run(id, '2026-10-31', 28348, 2); insR.run(id, '2026-11-12', 29400, 2); }
    const g1 = Math.round(given * 0.6);
    insF.run(id, '2026-10-06', f1, g1, 0);
    insF.run(id, '2026-10-20', f1, given - g1, given > 600 ? 1 : 0);
    insF.run(id, '2026-11-04', f1, Math.round(given * 0.4), 0);
    insF.run(id, '2026-11-11', f1, Math.round(given * 0.2), 0);
    insW.run(id, '2026-10-01', 21, model.startsWith('МАН') ? 16850 : 0);
    if (plate.endsWith('KAA')) {
      insS.run(id, '2026-05-10', 'Motor moyi va filtri', s0 - 6200, 380000);
      insD.run(id, 'gaz_ballon', 'Gaz ballon sinovi', '2024-09-23', '2026-11-20', 65, 1, '09.2012 йил');
    } else {
      insS.run(id, '2026-09-15', 'Motor moyi va filtri', s0 - 1000, 420000);
    }
    if (f1 === 'metan' && !plate.endsWith('KAA')) insD.run(id, 'gaz_ballon', 'Gaz ballon sinovi', '2023-03-25', '2025-03-24', 90, 1, '12.2018 йил');
    if (plate === '50 780 ZAA') insD.run(id, 'sugurta', "Sug'urta polisi", '2025-12-01', '2026-12-01', null, null, '');
  }
  db.exec('COMMIT');
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const dir = process.env.AVTOPARK_DATA || path.resolve('../data');
  fs.mkdirSync(dir, { recursive: true });
  const db = openDb(path.join(dir, 'avtopark.db'));
  seed(db, { adminPassword: process.env.ADMIN_PASSWORD || 'admin123' });
  db.close();
  console.log('Namuna ma\'lumot yozildi:', dir);
}
