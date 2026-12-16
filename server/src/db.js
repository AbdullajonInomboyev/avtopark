// Ma'lumotlar bazasi: SQLite (Node.js ichidagi node:sqlite).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const SCHEMA_VERSION = 5;
export const SECTIONS = ['tabiiy', 'sug'];

// 2-versiya: omborxona (mahsulotlar, kirim/chiqim hujjatlari va ularning qatorlari)
const schemaV2 = [
  `CREATE TABLE stock_items(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'zapchast',
    unit TEXT NOT NULL DEFAULT 'dona',
    code TEXT NOT NULL DEFAULT '',
    min_qty REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    archived INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE stock_docs(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    date TEXT NOT NULL,
    number TEXT NOT NULL DEFAULT '',
    partner TEXT NOT NULL DEFAULT '',
    vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
    service_record_id INTEGER REFERENCES service_records(id) ON DELETE SET NULL,
    note TEXT NOT NULL DEFAULT '',
    created_by INTEGER,
    created_at TEXT NOT NULL)`,
  `CREATE TABLE stock_lines(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id INTEGER NOT NULL REFERENCES stock_docs(id) ON DELETE CASCADE,
    item_id INTEGER NOT NULL REFERENCES stock_items(id) ON DELETE RESTRICT,
    qty REAL NOT NULL,
    price REAL NOT NULL DEFAULT 0,
    serial TEXT NOT NULL DEFAULT '')`,
  `CREATE INDEX idx_stock_docs ON stock_docs(date)`,
  `CREATE INDEX idx_stock_lines ON stock_lines(item_id)`,
];

const schemaV1 = [
  `CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE users(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    full_name TEXT NOT NULL,
    pass_hash TEXT NOT NULL,
    role TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE sessions(
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL)`,
  `CREATE TABLE districts(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL)`,
  `CREATE TABLE vehicles(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    model TEXT NOT NULL,
    plate TEXT NOT NULL,
    year INTEGER,
    grp TEXT NOT NULL DEFAULT 'yengil',
    fuel1 TEXT NOT NULL DEFAULT 'benzin',
    fuel2 TEXT,
    meter TEXT NOT NULL DEFAULT 'km',
    ton_km_norm REAL,
    district_id INTEGER REFERENCES districts(id) ON DELETE SET NULL,
    department TEXT NOT NULL DEFAULT '',
    assigned_person TEXT NOT NULL DEFAULT '',
    working INTEGER NOT NULL DEFAULT 1,
    start_date TEXT NOT NULL,
    start_odometer REAL NOT NULL DEFAULT 0,
    start_odometer2 REAL NOT NULL DEFAULT 0,
    start_balance1 REAL NOT NULL DEFAULT 0,
    start_balance2 REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    archived INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE fuel_norms(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    fuel TEXT NOT NULL,
    value REAL NOT NULL,
    valid_from TEXT NOT NULL)`,
  `CREATE TABLE odometer_readings(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    value REAL NOT NULL,
    meter INTEGER NOT NULL DEFAULT 1,
    UNIQUE(vehicle_id, date, meter))`,
  `CREATE TABLE fuel_entries(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    fuel TEXT NOT NULL,
    amount REAL NOT NULL,
    cash INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    created_by INTEGER)`,
  `CREATE INDEX idx_fuel ON fuel_entries(vehicle_id, date)`,
  `CREATE TABLE balance_measures(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    fuel TEXT NOT NULL,
    date TEXT NOT NULL,
    amount REAL NOT NULL,
    UNIQUE(vehicle_id, fuel, date))`,
  `CREATE TABLE work_logs(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    work_days INTEGER NOT NULL DEFAULT 0,
    ton_km REAL NOT NULL DEFAULT 0,
    UNIQUE(vehicle_id, month))`,
  `CREATE TABLE service_rules(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    part TEXT NOT NULL,
    km_interval REAL,
    days_interval INTEGER,
    model TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE service_records(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    part TEXT NOT NULL,
    odometer REAL,
    cost REAL NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    photo TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE vehicle_docs(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    issued_date TEXT,
    next_date TEXT NOT NULL,
    balloon_capacity REAL,
    balloon_count INTEGER,
    balloon_made TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE audit_log(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    user_id INTEGER,
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id INTEGER,
    details TEXT NOT NULL DEFAULT '')`,
];

export const defaultServiceRules = [
  ['Motor moyi va filtri', 10000, null],
  ['Havo filtri', 20000, null],
  ['Shina', 70000, null],
  ['Akkumulator', null, 730],
  ['Antifriz', null, 730],
  ['Yurish qismi', 20000, null],
  ['Motor qismi', null, null],
  ['Tormoz kolodkasi', 30000, null],
];

export const defaultDistricts = [
  'Norin', "To'raqo'rg'on", 'Uychi', 'Namangan', 'Chust', 'Pop',
  "Yangiqo'rg'on", "Uchqo'rg'on", 'Mingbuloq', 'Kosonsoy', 'Chortoq', 'ATX',
];

export const settingDefaults = {
  lang: 'uz',
  org_name: '"Худудгаз Наманган" ГТФ',
  org_branch: 'Автохужалик бўлими',
  org_branch_sug: 'Наманган СУГ',
  approver: 'бош мухандиси:_______',
  signers: 'Т ва МТБ ЙХХ мухандиси\nчилангар\nёнилги куйиш оператори\nхайдовчи',
  city: 'Наманган шахар',
  act_number: '1',
  warn_km: '500',
  warn_days: '14',
  warn_doc_days: '30',
};

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  const v = db.prepare('PRAGMA user_version').get().user_version;
  if (v === 0) {
    db.exec('BEGIN');
    for (const s of schemaV1) db.exec(s);
    const ins = db.prepare('INSERT INTO service_rules(part, km_interval, days_interval) VALUES (?, ?, ?)');
    for (const r of defaultServiceRules) ins.run(...r);
    const d = db.prepare('INSERT INTO districts(name) VALUES (?)');
    for (const n of defaultDistricts) d.run(n);
    db.exec('PRAGMA user_version = 1');
    db.exec('COMMIT');
  }
  if (v < 2) {
    db.exec('BEGIN');
    for (const s of schemaV2) db.exec(s);
    db.exec('PRAGMA user_version = 2');
    db.exec('COMMIT');
  }
  // 3-versiya: bo'limlar (tabiiy gaz / suyuq gaz). Foydalanuvchida bo'sh = ikkala bo'lim.
  if (v < 3) {
    db.exec('BEGIN');
    for (const t of ['vehicles', 'stock_items', 'stock_docs']) db.exec(`ALTER TABLE ${t} ADD COLUMN section TEXT NOT NULL DEFAULT 'tabiiy'`);
    db.exec("ALTER TABLE users ADD COLUMN section TEXT NOT NULL DEFAULT ''");
    db.exec('PRAGMA user_version = 3');
    db.exec('COMMIT');
  }
  // 4-versiya: oy oxirida kiritiladigan yurgan km / sarf va guruh (yengil, yuk...) me'yorlari.
  if (v < 4) {
    db.exec('BEGIN');
    db.exec(`CREATE TABLE month_usage(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
      month TEXT NOT NULL,
      fuel TEXT NOT NULL,
      km REAL,
      consumed REAL,
      UNIQUE(vehicle_id, month, fuel))`);
    db.exec(`CREATE TABLE group_norms(
      section TEXT NOT NULL,
      grp TEXT NOT NULL,
      fuel TEXT NOT NULL,
      value REAL NOT NULL,
      PRIMARY KEY(section, grp, fuel))`);
    db.exec('PRAGMA user_version = 4');
    db.exec('COMMIT');
  }
  // 5-versiya: shina soni (har o'rnatish alohida hisoblanadi), BYD kabi texnikada umumiy km,
  // yangilangan eslatma qoidalari va "Yurish qismi" / "Motor qismi".
  if (v < 5) {
    db.exec('BEGIN');
    db.exec('ALTER TABLE vehicles ADD COLUMN tire_count INTEGER');
    db.exec('ALTER TABLE service_records ADD COLUMN qty INTEGER');
    db.exec('ALTER TABLE service_records ADD COLUMN prev_odometer REAL');
    if (v >= 1) {
      const lc = (p) => `lower(trim(part)) = lower('${p}')`;
      db.exec(`UPDATE service_rules SET km_interval = 70000, days_interval = NULL WHERE ${lc('Shina')}`);
      db.exec(`UPDATE service_rules SET km_interval = NULL, days_interval = 730 WHERE ${lc('Akkumulator')}`);
      db.exec(`UPDATE service_rules SET days_interval = NULL WHERE ${lc('Motor moyi va filtri')} AND km_interval IS NOT NULL`);
      for (const t of ['service_rules', 'service_records']) {
        db.exec(`UPDATE ${t} SET part = 'Yurish qismi' WHERE ${lc('Xodovoy qism (tekshiruv)')}`);
      }
      if (!db.prepare(`SELECT 1 FROM service_rules WHERE ${lc('Motor qismi')}`).get()) {
        db.exec("INSERT INTO service_rules(part, km_interval, days_interval) VALUES ('Motor qismi', NULL, NULL)");
      }
    }
    db.exec('PRAGMA user_version = 5');
    db.exec('COMMIT');
  }
  // 6-versiya: ombordan chiqimda texnikaning km (spidometr) ko'rsatkichi.
  if (v < 6) {
    db.exec('BEGIN');
    db.exec('ALTER TABLE stock_docs ADD COLUMN odometer REAL');
    db.exec('PRAGMA user_version = 6');
    db.exec('COMMIT');
  }
  return db;
}

export function getSettings(db) {
  const out = { ...settingDefaults };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = r.value;
  return out;
}

export function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}

/// Hisob-kitob uchun hamma ma'lumot (xotirada).
/// section berilsa, faqat shu bo'lim texnikalari va ombori; districtId berilsa, faqat shu hudud texnikalari.
export function snapshot(db, { section = null, districtId = null } = {}) {
  const all = (sql) => db.prepare(sql).all().map((r) => ({ ...r }));
  let vehicles = all('SELECT * FROM vehicles ORDER BY fuel1, model, plate');
  if (section) vehicles = vehicles.filter((v) => v.section === section);
  if (districtId) vehicles = vehicles.filter((v) => v.district_id === districtId);
  const ids = new Set(vehicles.map((v) => v.id));
  const mine = (list) => (section || districtId ? list.filter((x) => ids.has(x.vehicle_id)) : list);
  let stockItems = all('SELECT * FROM stock_items ORDER BY name');
  let stockDocs = all('SELECT * FROM stock_docs ORDER BY date, id');
  let stockLines = all('SELECT * FROM stock_lines ORDER BY id');
  if (section) {
    stockItems = stockItems.filter((i) => i.section === section);
    stockDocs = stockDocs.filter((d) => d.section === section);
  }
  if (districtId) stockDocs = stockDocs.filter((d) => d.kind === 'in' || ids.has(d.vehicle_id));
  if (section || districtId) {
    const docIds = new Set(stockDocs.map((d) => d.id));
    stockLines = stockLines.filter((l) => docIds.has(l.doc_id));
  }
  return {
    vehicles,
    norms: mine(all('SELECT * FROM fuel_norms ORDER BY valid_from')),
    readings: mine(all('SELECT * FROM odometer_readings ORDER BY date, id')),
    fuelEntries: mine(all('SELECT * FROM fuel_entries ORDER BY date, id')),
    measures: mine(all('SELECT * FROM balance_measures ORDER BY date')),
    workLogs: mine(all('SELECT * FROM work_logs')),
    usage: mine(all('SELECT * FROM month_usage ORDER BY month')),
    groupNorms: all('SELECT * FROM group_norms').filter((g) => g.section === (section || 'tabiiy')),
    rules: all('SELECT * FROM service_rules ORDER BY part, model'),
    records: mine(all('SELECT * FROM service_records ORDER BY date, id')),
    docs: mine(all('SELECT * FROM vehicle_docs ORDER BY next_date')),
    districts: all('SELECT * FROM districts ORDER BY id'),
    stockItems, stockDocs, stockLines,
  };
}
