// Avtopark web server: REST API + tayyor sahifalarni berish.
import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { openDb, getSettings, setSetting, snapshot as fullSnapshot, settingDefaults, SECTIONS } from './db.js';
import { FuelCalculator, computeReminders, rulesFor, FUELS, GROUPS, DOC_TYPES, STOCK_CATS, STOCK_UNITS, stockBalances, fuelsOf, splitMeters, tireCountOf, tireBatches, isTire } from './calc.js';
import { buildWorkbook, ReportContext, REPORT_KINDS } from './reports.js';
import { hashPassword, checkPassword, newToken, tooManyAttempts, recordFailure, clearFailures } from './auth.js';
import { today, isDate, monthStart, monthEnd, addDays, fromDate } from './dates.js';

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new HttpError(400, m);

export function createApp({ dataDir, publicDir }) {
  const dbFile = path.join(dataDir, 'avtopark.db');
  const backupDir = path.join(dataDir, 'backups');
  const uploadDir = path.join(dataDir, 'uploads');
  fs.mkdirSync(backupDir, { recursive: true });
  fs.mkdirSync(uploadDir, { recursive: true });
  const state = { db: openDb(dbFile) };
  const db = () => state.db;

  const app = express();
  app.set('trust proxy', 'loopback');
  app.disable('x-powered-by');
  app.use(express.json({ limit: '12mb' }));
  app.use(cookieParser());
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'SAMEORIGIN');
    res.set('Referrer-Policy', 'same-origin');
    next();
  });

  const wrap = (fn) => (req, res, next) => {
    try {
      const r = fn(req, res, next);
      if (r && typeof r.catch === 'function') r.catch(next);
    } catch (e) { next(e); }
  };

  const audit = (req, action, entity, id, details = '') => {
    db().prepare('INSERT INTO audit_log(at, user_id, action, entity, entity_id, details) VALUES (?,?,?,?,?,?)')
      .run(new Date().toISOString(), req.user?.id ?? null, action, entity, id ?? null, String(details).slice(0, 500));
  };

  // ---------------- Sessiya ----------------
  const COOKIE = 'avtopark_sid';
  function loadUser(req) {
    const t = req.cookies?.[COOKIE];
    if (!t) return null;
    const row = db().prepare(`SELECT u.id, u.username, u.full_name, u.role, u.active, u.section, s.expires_at FROM sessions s
      JOIN users u ON u.id = s.user_id WHERE s.token = ?`).get(t);
    if (!row || !row.active || row.expires_at < new Date().toISOString()) return null;
    return { id: row.id, username: row.username, full_name: row.full_name, role: row.role, section: row.section || '' };
  }
  // Bo'lim: so'rovdagi X-Section sarlavhasidan, foydalanuvchiga ruxsat etilganlar ichidan
  const allowedSections = (u) => (u?.section && SECTIONS.includes(u.section) ? [u.section] : SECTIONS);
  app.use('/api', (req, res, next) => {
    req.user = loadUser(req);
    const allowed = allowedSections(req.user);
    const h = req.get('x-section');
    req.section = allowed.includes(h) ? h : allowed[0];
    next();
  });
  const snapshot = (req, opts = {}) => fullSnapshot(db(), { section: req.section, ...opts });
  const auth = (req, res, next) => (req.user ? next() : next(new HttpError(401, 'login_required')));
  const admin = (req, res, next) => (req.user?.role === 'admin' ? next() : next(new HttpError(403, 'admin_only')));

  function startSession(req, res, userId) {
    const token = newToken();
    const exp = new Date(Date.now() + 30 * 86400000);
    db().prepare('INSERT INTO sessions(token, user_id, created_at, expires_at) VALUES (?,?,?,?)').run(token, userId, new Date().toISOString(), exp.toISOString());
    db().prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: req.secure, expires: exp, path: '/' });
  }

  app.get('/api/auth/state', (req, res) => {
    const count = db().prepare('SELECT COUNT(*) c FROM users').get().c;
    res.json({ needsSetup: count === 0, user: req.user, lang: getSettings(db()).lang });
  });

  app.post('/api/auth/setup', wrap((req, res) => {
    if (db().prepare('SELECT COUNT(*) c FROM users').get().c > 0) throw new HttpError(409, 'already_setup');
    const { username, full_name, password } = req.body || {};
    if (!username?.trim() || !full_name?.trim()) throw bad('required');
    if (!password || password.length < 6) throw bad('password_short');
    const r = db().prepare('INSERT INTO users(username, full_name, pass_hash, role) VALUES (?,?,?,?)').run(username.trim(), full_name.trim(), hashPassword(password), 'admin');
    startSession(req, res, Number(r.lastInsertRowid));
    res.json({ ok: true });
  }));

  app.post('/api/auth/login', wrap((req, res) => {
    const key = req.ip;
    if (tooManyAttempts(key)) throw new HttpError(429, 'too_many_attempts');
    const { username, password } = req.body || {};
    const u = db().prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(String(username || '').trim());
    if (!u || !checkPassword(u.pass_hash, String(password || ''))) {
      recordFailure(key);
      throw new HttpError(401, 'wrong_login');
    }
    clearFailures(key);
    startSession(req, res, u.id);
    res.json({ ok: true });
  }));

  app.post('/api/auth/logout', (req, res) => {
    const t = req.cookies?.[COOKIE];
    if (t) db().prepare('DELETE FROM sessions WHERE token = ?').run(t);
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  app.post('/api/auth/password', auth, wrap((req, res) => {
    const { old_password, new_password } = req.body || {};
    const u = db().prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!checkPassword(u.pass_hash, String(old_password || ''))) throw bad('wrong_password');
    if (!new_password || new_password.length < 6) throw bad('password_short');
    db().prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(new_password), u.id);
    res.json({ ok: true });
  }));

  // ---------------- Umumiy CRUD ----------------
  // Ustun turlari: s = matn, n = son, i = butun, d = sana, b = 0/1, + oxirida '?' = bo'sh bo'lishi mumkin
  const tables = {
    vehicles: {
      cols: { model: 's', plate: 's', year: 'i?', grp: 's', fuel1: 's', fuel2: 's?', meter: 's', ton_km_norm: 'n?', district_id: 'i?',
        department: 's?', assigned_person: 's?', working: 'b', start_date: 'd', start_odometer: 'n', start_odometer2: 'n?',
        start_balance1: 'n?', start_balance2: 'n?', notes: 's?', archived: 'b', tire_count: 'i?' },
      check: (o) => {
        if (o.grp && !GROUPS.includes(o.grp)) throw bad('grp');
        if (o.fuel1 && !FUELS.includes(o.fuel1)) throw bad('fuel');
        if (o.fuel2 && !FUELS.includes(o.fuel2)) throw bad('fuel');
        if (o.fuel2 && o.fuel2 === o.fuel1) o.fuel2 = null;
        if (o.meter && !['km', 'soat'].includes(o.meter)) throw bad('meter');
      },
      deleteAdmin: true,
    },
    fuel_norms: { cols: { vehicle_id: 'i', fuel: 's', value: 'n', valid_from: 'd' } },
    fuel_entries: { cols: { vehicle_id: 'i', date: 'd', fuel: 's', amount: 'n', cash: 'b', note: 's?' }, check: (o) => { if (o.fuel && !FUELS.includes(o.fuel)) throw bad('fuel'); } },
    service_rules: { cols: { part: 's', km_interval: 'n?', days_interval: 'i?', model: 's?', active: 'b' }, writeAdmin: true },
    service_records: { cols: { vehicle_id: 'i', date: 'd', part: 's', odometer: 'n?', cost: 'n?', note: 's?', qty: 'i?', prev_odometer: 'n?' } },
    vehicle_docs: {
      cols: { vehicle_id: 'i', type: 's', title: 's?', issued_date: 'd?', next_date: 'd', balloon_capacity: 'n?', balloon_count: 'i?', balloon_made: 's?', note: 's?' },
      check: (o) => { if (o.type && !DOC_TYPES.includes(o.type)) throw bad('type'); },
    },
    districts: { cols: { name: 's' }, writeAdmin: true },
    odometer_readings: { cols: { vehicle_id: 'i', date: 'd', value: 'n', meter: 'i' } },
    stock_items: {
      cols: { name: 's', category: 's', unit: 's', code: 's?', min_qty: 'n?', notes: 's?', archived: 'b' },
      check: (o) => {
        if (o.category && !STOCK_CATS.includes(o.category)) throw bad('category');
        if (o.unit && !STOCK_UNITS.includes(o.unit)) throw bad('unit');
      },
    },
  };

  const ZERO_DEFAULT = new Set(['cost', 'start_odometer2', 'start_balance1', 'start_balance2', 'min_qty']);
  function clean(cfg, body, partial) {
    const o = {};
    for (const [k, t] of Object.entries(cfg.cols)) {
      if (!(k in body)) { if (!partial && !t.endsWith('?') && t !== 'b') throw bad(`required:${k}`); continue; }
      let v = body[k];
      const optional = t.endsWith('?');
      const tt = t.replace('?', '');
      if (v === '' || v === undefined) v = null;
      if (v === null) {
        if (tt === 'b') v = 0;
        else if (tt === 's' && optional) v = '';
        else if (ZERO_DEFAULT.has(k)) v = 0;
        else if (!optional) throw bad(`required:${k}`);
        o[k] = v; continue;
      }
      if (tt === 'n' || tt === 'i') {
        const n = Number(typeof v === 'string' ? v.replace(/\s/g, '').replace(',', '.') : v);
        if (!Number.isFinite(n)) throw bad(`number:${k}`);
        v = tt === 'i' ? Math.round(n) : n;
      } else if (tt === 'd') {
        if (!isDate(v)) throw bad(`date:${k}`);
      } else if (tt === 'b') {
        v = v ? 1 : 0;
      } else {
        v = String(v).trim().slice(0, 2000);
        if (!optional && !v) throw bad(`required:${k}`);
      }
      o[k] = v;
    }
    cfg.check?.(o);
    return o;
  }

  function insert(table, o) {
    const keys = Object.keys(o);
    const r = db().prepare(`INSERT INTO ${table}(${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => o[k]));
    return Number(r.lastInsertRowid);
  }
  function update(table, id, o) {
    const keys = Object.keys(o);
    if (!keys.length) return;
    const r = db().prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(',')} WHERE id = ?`).run(...keys.map((k) => o[k]), id);
    if (r.changes === 0) throw new HttpError(404, 'not_found');
  }

  const routeName = { vehicles: 'vehicles', fuel_norms: 'norms', fuel_entries: 'fuel', service_rules: 'rules', service_records: 'records', vehicle_docs: 'docs', districts: 'districts', odometer_readings: 'readings', stock_items: 'stock/items' };
  for (const [table, cfg] of Object.entries(tables)) {
    const base = `/api/${routeName[table]}`;
    const writeGuard = cfg.writeAdmin ? [auth, admin] : [auth];
    app.post(base, ...writeGuard, wrap((req, res) => {
      const o = clean(cfg, req.body || {}, false);
      if (table === 'odometer_readings') {
        o.meter = o.meter || 1;
        db().prepare('INSERT INTO odometer_readings(vehicle_id, date, value, meter) VALUES (?,?,?,?) ON CONFLICT(vehicle_id, date, meter) DO UPDATE SET value = excluded.value').run(o.vehicle_id, o.date, o.value, o.meter);
        audit(req, 'upsert', table, o.vehicle_id, `${o.date} ${o.value}`);
        return res.json({ ok: true });
      }
      if (table === 'fuel_entries') o.created_by = req.user.id;
      if (table === 'vehicles' || table === 'stock_items') o.section = req.section;
      const id = insert(table, o);
      audit(req, 'create', table, id);
      res.json({ id });
    }));
    app.put(`${base}/:id`, ...writeGuard, wrap((req, res) => {
      const o = clean(cfg, req.body || {}, true);
      update(table, Number(req.params.id), o);
      audit(req, 'update', table, Number(req.params.id));
      res.json({ ok: true });
    }));
    app.delete(`${base}/:id`, ...(cfg.writeAdmin || cfg.deleteAdmin ? [auth, admin] : [auth]), wrap((req, res) => {
      const id = Number(req.params.id);
      if (table === 'service_records') {
        const r = db().prepare('SELECT photo FROM service_records WHERE id = ?').get(id);
        if (r?.photo) fs.rmSync(path.join(uploadDir, path.basename(r.photo)), { force: true });
      }
      db().prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
      audit(req, 'delete', table, id);
      res.json({ ok: true });
    }));
  }

  // ---------------- O'qish ----------------
  const settingsCfg = () => {
    const s = getSettings(db());
    return { warnKm: Number(s.warn_km) || 500, warnDays: Number(s.warn_days) || 14, warnDocDays: Number(s.warn_doc_days) || 30 };
  };

  app.get('/api/meta', auth, (req, res) => {
    res.json({
      districts: db().prepare('SELECT * FROM districts ORDER BY id').all(),
      vehicles: db().prepare('SELECT id, model, plate, grp, fuel1, fuel2, meter, archived, working, district_id FROM vehicles WHERE section = ? ORDER BY plate').all(req.section),
      section: req.section,
      sections: allowedSections(req.user),
      rules: db().prepare('SELECT * FROM service_rules ORDER BY part, model').all(),
      settings: getSettings(db()),
      today: today(),
      stockLow: lowStockCount(req),
    });
  });

  function lowStockCount(req) {
    const s = snapshot(req);
    const bal = stockBalances(s);
    return s.stockItems.filter((i) => !i.archived && i.min_qty > 0 && (bal.get(i.id)?.qty ?? 0) <= i.min_qty).length;
  }

  // Bo'lim tanlash oynasi uchun: har bo'limda nechta texnika
  app.get('/api/sections', auth, (req, res) => {
    res.json(allowedSections(req.user).map((k) => ({
      key: k, vehicles: db().prepare('SELECT COUNT(*) c FROM vehicles WHERE section = ? AND archived = 0').get(k).c,
    })));
  });

  app.get('/api/vehicles', auth, (req, res) => {
    const s = snapshot(req);
    const calc = new FuelCalculator(s);
    const t = today();
    const reminders = computeReminders(s, t, settingsCfg());
    const dn = new Map(s.districts.map((d) => [d.id, d.name]));
    res.json(s.vehicles.filter((v) => req.query.archived === '1' || !v.archived).map((v) => {
      const mine = reminders.filter((r) => r.vehicleId === v.id);
      return {
        ...v,
        district: dn.get(v.district_id) || '',
        odometer: calc.totalOdometerAt(v, t),
        overdue: mine.filter((r) => r.status === 'overdue').length,
        soon: mine.filter((r) => r.status === 'soon').length,
      };
    }));
  });

  app.get('/api/vehicles/:id', auth, wrap((req, res) => {
    const id = Number(req.params.id);
    const s = snapshot(req);
    const v = s.vehicles.find((x) => x.id === id);
    if (!v) throw new HttpError(404, 'not_found');
    const calc = new FuelCalculator(s);
    const t = today();
    const ms = monthStart(t);
    const of = (list) => list.filter((x) => x.vehicle_id === id);
    res.json({
      vehicle: { ...v, district: s.districts.find((d) => d.id === v.district_id)?.name || '' },
      odometer: calc.totalOdometerAt(v, t),
      odometer1: calc.odometerAt(v, t),
      odometer2: v.fuel2 ? calc.odometerAt(v, t, 2) : null,
      split: splitMeters(v),
      balances: fuelsOf(v).filter((f) => f !== 'elektr').map((f) => ({ fuel: f, value: calc.balanceAt(v, f, t), norm: calc.normAt(v, f, t) })),
      month: calc.vehicleStats(v, ms, t),
      norms: of(s.norms),
      readings: of(s.readings).slice(-60).reverse(),
      fuel: of(s.fuelEntries).slice(-100).reverse(),
      records: of(s.records).reverse(),
      docs: of(s.docs),
      reminders: computeReminders({ ...s, vehicles: [v] }, t, settingsCfg()),
      rules: rulesFor(v, s.rules),
      stock: db().prepare(`SELECT d.id doc_id, d.date, d.number, d.partner, d.odometer, l.qty, l.price, l.serial, i.name, i.unit, i.category
        FROM stock_lines l JOIN stock_docs d ON d.id = l.doc_id JOIN stock_items i ON i.id = l.item_id
        WHERE d.kind = 'out' AND d.vehicle_id = ? ORDER BY d.date DESC, l.id DESC LIMIT 300`).all(id),
    });
  }));

  // Texnika yaratishda boshlang'ich me'yorlar ham birga saqlanadi
  app.post('/api/vehicles/full', auth, wrap((req, res) => {
    const { vehicle, norms = [] } = req.body || {};
    const o = clean(tables.vehicles, vehicle || {}, false);
    o.section = req.section;
    db().exec('BEGIN');
    try {
      const id = insert('vehicles', o);
      for (const n of norms) {
        if (n.value === '' || n.value == null) continue;
        insert('fuel_norms', clean(tables.fuel_norms, { ...n, vehicle_id: id, valid_from: n.valid_from || o.start_date }, false));
      }
      db().exec('COMMIT');
      audit(req, 'create', 'vehicles', id);
      res.json({ id });
    } catch (e) { db().exec('ROLLBACK'); throw e; }
  }));

  const range = (req) => {
    const t = today();
    const from = isDate(req.query.from) ? req.query.from : monthStart(t);
    const to = isDate(req.query.to) ? req.query.to : monthEnd(t);
    if (to < from) throw bad('range');
    return { from, to };
  };

  app.get('/api/fuel', auth, wrap((req, res) => {
    const { from, to } = range(req);
    const args = [from, to];
    let where = 'f.date >= ? AND f.date <= ? AND v.section = ?';
    args.push(req.section);
    if (req.query.vehicle_id) { where += ' AND f.vehicle_id = ?'; args.push(Number(req.query.vehicle_id)); }
    res.json(db().prepare(`SELECT f.*, v.plate, v.model, u.full_name AS created_by_name FROM fuel_entries f JOIN vehicles v ON v.id = f.vehicle_id
      LEFT JOIN users u ON u.id = f.created_by WHERE ${where} ORDER BY f.date DESC, f.id DESC LIMIT 2000`).all(...args));
  }));

  app.get('/api/records', auth, wrap((req, res) => {
    const { from, to } = range(req);
    res.json(db().prepare(`SELECT r.*, v.plate, v.model FROM service_records r JOIN vehicles v ON v.id = r.vehicle_id
      WHERE r.date >= ? AND r.date <= ? AND v.section = ? ORDER BY r.date DESC, r.id DESC`).all(from, to, req.section));
  }));

  app.get('/api/docs', auth, (req, res) => {
    res.json(db().prepare(`SELECT d.*, v.plate, v.model FROM vehicle_docs d JOIN vehicles v ON v.id = d.vehicle_id
      WHERE v.archived = 0 AND v.section = ? ORDER BY d.next_date`).all(req.section));
  });

  // Servis yozuvi oynasi uchun: joriy ko'rsatkich va shu qism oxirgi marta qaysi ko'rsatkichda almashgani
  app.get('/api/records/hint', auth, wrap((req, res) => {
    const s = snapshot(req);
    const v = s.vehicles.find((x) => x.id === Number(req.query.vehicle_id));
    if (!v) throw new HttpError(404, 'not_found');
    const calc = new FuelCalculator(s);
    const d = isDate(req.query.date) ? req.query.date : today();
    const part = String(req.query.part || '').trim().toLowerCase();
    const last = s.records.filter((r) => r.vehicle_id === v.id && r.part.trim().toLowerCase() === part && r.date <= d && r.id !== Number(req.query.exclude || 0)).pop();
    res.json({
      odometer: calc.totalOdometerAt(v, d),
      prev: last ? { date: last.date, odometer: last.odometer, qty: last.qty } : null,
      tire_count: tireCountOf(v),
      batches: isTire(part) ? tireBatches(v, s.records.filter((r) => r.vehicle_id === v.id && r.id !== Number(req.query.exclude || 0)), calc) : [],
    });
  }));

  app.get('/api/rules', auth, (req, res) => res.json(db().prepare('SELECT * FROM service_rules ORDER BY part, model').all()));
  app.get('/api/districts', auth, (req, res) => res.json(db().prepare('SELECT * FROM districts ORDER BY id').all()));

  // Servis yozuvi rasmi (chek, eski qism): base64 ko'rinishida keladi
  app.post('/api/records/:id/photo', auth, wrap((req, res) => {
    const id = Number(req.params.id);
    const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/.exec(req.body?.data || '');
    if (!m) throw bad('image');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 8 * 1024 * 1024) throw bad('too_big');
    const name = `r${id}-${crypto.randomBytes(6).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
    const old = db().prepare('SELECT photo FROM service_records WHERE id = ?').get(id);
    if (!old) throw new HttpError(404, 'not_found');
    fs.writeFileSync(path.join(uploadDir, name), buf);
    if (old.photo) fs.rmSync(path.join(uploadDir, path.basename(old.photo)), { force: true });
    db().prepare('UPDATE service_records SET photo = ? WHERE id = ?').run(name, id);
    res.json({ photo: name });
  }));
  app.get('/api/uploads/:name', auth, (req, res) => {
    const f = path.join(uploadDir, path.basename(req.params.name));
    if (!fs.existsSync(f)) return res.status(404).end();
    res.sendFile(f);
  });

  // Spidometr: bir kun uchun hamma texnika
  app.get('/api/odometer', auth, wrap((req, res) => {
    const date = isDate(req.query.date) ? req.query.date : today();
    const s = snapshot(req);
    const calc = new FuelCalculator(s);
    const prev = addDays(date, -1);
    res.json(s.vehicles.filter((v) => !v.archived).map((v) => {
      const r1 = s.readings.find((r) => r.vehicle_id === v.id && r.date === date && r.meter === 1);
      const r2 = s.readings.find((r) => r.vehicle_id === v.id && r.date === date && r.meter === 2);
      return {
        id: v.id, plate: v.plate, model: v.model, meter: v.meter, fuel2: v.fuel2,
        prev: calc.odometerAt(v, prev), prev2: v.fuel2 ? calc.odometerAt(v, prev, 2) : null,
        value: r1?.value ?? null, value2: r2?.value ?? null,
      };
    }));
  }));
  app.post('/api/odometer', auth, wrap((req, res) => {
    const { date, items } = req.body || {};
    if (!isDate(date) || !Array.isArray(items)) throw bad('input');
    const up = db().prepare('INSERT INTO odometer_readings(vehicle_id, date, value, meter) VALUES (?,?,?,?) ON CONFLICT(vehicle_id, date, meter) DO UPDATE SET value = excluded.value');
    const del = db().prepare('DELETE FROM odometer_readings WHERE vehicle_id = ? AND date = ? AND meter = ?');
    db().exec('BEGIN');
    try {
      for (const it of items) {
        for (const [meter, key] of [[1, 'value'], [2, 'value2']]) {
          if (!(key in it)) continue;
          const raw = it[key];
          if (raw === null || raw === '') { del.run(Number(it.id), date, meter); continue; }
          const n = Number(String(raw).replace(/\s/g, '').replace(',', '.'));
          if (!Number.isFinite(n)) throw bad('number');
          up.run(Number(it.id), date, n, meter);
        }
      }
      db().exec('COMMIT');
    } catch (e) { db().exec('ROLLBACK'); throw e; }
    audit(req, 'bulk', 'odometer_readings', null, `${date} x${items.length}`);
    res.json({ ok: true });
  }));

  // Oy yakuni: yurgan km, sarf (qo'lda), me'yor farqi, ishlagan kunlar, tn*km, dalolatnoma qoldig'i
  const usageRow = (calc, s, v, f, month, end) => {
    const st = calc.fuelStats(v, f, month, end);
    const u = calc.usageFor(v, f, month);
    const m = s.measures.find((x) => x.vehicle_id === v.id && x.fuel === f && x.date === end);
    const km = u?.km ?? null;
    const consumed = u?.consumed ?? null;
    const norm = calc.normAt(v, f, month);
    const kmUsed = km ?? calc.odoDistance(v, f, month, end);
    const byNorm = (kmUsed * norm) / (v.meter === 'soat' ? 1 : 100);
    return {
      fuel: f, km, km_auto: calc.odoDistance(v, f, month, end), consumed,
      norm, norm_source: calc.normSource(v, f), group_norm: calc.groupNorm(v, f),
      byNorm, diff: consumed != null ? consumed - byNorm : null,
      measured: m?.amount ?? null, calculated: st.endBalance, given: st.given,
    };
  };
  app.get('/api/month', auth, wrap((req, res) => {
    const month = /^\d{4}-\d{2}$/.test(req.query.month || '') ? `${req.query.month}-01` : monthStart(today());
    const end = monthEnd(month);
    const s = snapshot(req);
    const calc = new FuelCalculator(s);
    res.json({
      month, end,
      rows: s.vehicles.filter((v) => !v.archived && v.start_date <= end).map((v) => {
        const w = s.workLogs.find((x) => x.vehicle_id === v.id && x.month === month);
        return {
          id: v.id, plate: v.plate, model: v.model, grp: v.grp, meter: v.meter, ton_km_norm: v.ton_km_norm,
          work_days: w?.work_days ?? null, ton_km: w?.ton_km ?? null,
          fuels: fuelsOf(v).map((f) => usageRow(calc, s, v, f, month, end)),
        };
      }),
    });
  }));
  // Bitta texnikaning oylik hisobi (oxirgi 12 oy)
  app.get('/api/usage', auth, wrap((req, res) => {
    const s = snapshot(req);
    const v = s.vehicles.find((x) => x.id === Number(req.query.vehicle_id));
    if (!v) throw new HttpError(404, 'not_found');
    const calc = new FuelCalculator(s);
    const months = [];
    let m = monthStart(today());
    for (let i = 0; i < 12 && monthEnd(m) >= v.start_date; i++) { months.push(m); m = monthStart(addDays(m, -1)); }
    res.json({ months: months.map((mo) => ({ month: mo, fuels: fuelsOf(v).map((f) => usageRow(calc, s, v, f, mo, monthEnd(mo))) })) });
  }));
  const usageNum = (x) => {
    if (x === null || x === '' || x === undefined) return null;
    const n = Number(String(x).replace(/\s/g, '').replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) throw bad('number');
    return n;
  };
  const saveUsage = (vehicleId, month, fuel, km, consumed) => {
    if (km === null && consumed === null) {
      db().prepare('DELETE FROM month_usage WHERE vehicle_id = ? AND month = ? AND fuel = ?').run(vehicleId, month, fuel);
    } else {
      db().prepare(`INSERT INTO month_usage(vehicle_id, month, fuel, km, consumed) VALUES (?,?,?,?,?)
        ON CONFLICT(vehicle_id, month, fuel) DO UPDATE SET km = excluded.km, consumed = excluded.consumed`).run(vehicleId, month, fuel, km, consumed);
    }
  };
  app.put('/api/usage', auth, wrap((req, res) => {
    const { vehicle_id, month, fuels } = req.body || {};
    if (!isDate(month) || month !== monthStart(month) || !Array.isArray(fuels)) throw bad('input');
    const v = snapshot(req).vehicles.find((x) => x.id === Number(vehicle_id));
    if (!v) throw new HttpError(404, 'not_found');
    db().exec('BEGIN');
    try {
      for (const f of fuels) {
        if (!fuelsOf(v).includes(f.fuel)) throw bad('fuel');
        saveUsage(v.id, month, f.fuel, usageNum(f.km), usageNum(f.consumed));
      }
      db().exec('COMMIT');
    } catch (e) { db().exec('ROLLBACK'); throw e; }
    audit(req, 'update', 'month_usage', v.id, month);
    res.json({ ok: true });
  }));
  // Guruh me'yorlari (yengil, yuk, maxsus, moto) — bo'lim bo'yicha
  app.get('/api/group-norms', auth, wrap((req, res) => {
    res.json(db().prepare('SELECT grp, fuel, value FROM group_norms WHERE section = ?').all(req.section).map((r) => ({ ...r })));
  }));
  app.put('/api/group-norms', auth, admin, wrap((req, res) => {
    const list = req.body?.norms;
    if (!Array.isArray(list)) throw bad('input');
    db().exec('BEGIN');
    try {
      for (const n of list) {
        if (!GROUPS.includes(n.grp) || !FUELS.includes(n.fuel)) throw bad('input');
        const val = usageNum(n.value);
        if (val === null || val === 0) db().prepare('DELETE FROM group_norms WHERE section = ? AND grp = ? AND fuel = ?').run(req.section, n.grp, n.fuel);
        else db().prepare(`INSERT INTO group_norms(section, grp, fuel, value) VALUES (?,?,?,?)
          ON CONFLICT(section, grp, fuel) DO UPDATE SET value = excluded.value`).run(req.section, n.grp, n.fuel, val);
      }
      db().exec('COMMIT');
    } catch (e) { db().exec('ROLLBACK'); throw e; }
    audit(req, 'update', 'group_norms', null, req.section);
    res.json({ ok: true });
  }));
  app.post('/api/month', auth, wrap((req, res) => {
    const { month, rows } = req.body || {};
    if (!isDate(month) || month !== monthStart(month) || !Array.isArray(rows)) throw bad('input');
    const end = monthEnd(month);
    const num = (x) => {
      if (x === null || x === '' || x === undefined) return null;
      const n = Number(String(x).replace(/\s/g, '').replace(',', '.'));
      if (!Number.isFinite(n)) throw bad('number');
      return n;
    };
    const mineIds = new Set(snapshot(req).vehicles.map((v) => v.id));
    db().exec('BEGIN');
    try {
      for (const r of rows) {
        const id = Number(r.id);
        if (!mineIds.has(id)) continue;
        db().prepare(`INSERT INTO work_logs(vehicle_id, month, work_days, ton_km) VALUES (?,?,?,?)
          ON CONFLICT(vehicle_id, month) DO UPDATE SET work_days = excluded.work_days, ton_km = excluded.ton_km`)
          .run(id, month, Math.round(num(r.work_days) ?? 0), num(r.ton_km) ?? 0);
        for (const f of r.fuels || []) {
          if (!FUELS.includes(f.fuel)) throw bad('fuel');
          if ('km' in f || 'consumed' in f) saveUsage(id, month, f.fuel, usageNum(f.km), usageNum(f.consumed));
          const m = num(f.measured);
          if (m === null) db().prepare('DELETE FROM balance_measures WHERE vehicle_id = ? AND fuel = ? AND date = ?').run(id, f.fuel, end);
          else db().prepare(`INSERT INTO balance_measures(vehicle_id, fuel, date, amount) VALUES (?,?,?,?)
            ON CONFLICT(vehicle_id, fuel, date) DO UPDATE SET amount = excluded.amount`).run(id, f.fuel, end, m);
        }
      }
      db().exec('COMMIT');
    } catch (e) { db().exec('ROLLBACK'); throw e; }
    audit(req, 'bulk', 'month', null, month);
    res.json({ ok: true });
  }));

  // Bosh sahifa
  app.get('/api/dashboard', auth, (req, res) => {
    const s = snapshot(req);
    const t = today();
    const ms = monthStart(t);
    const calc = new FuelCalculator(s);
    const active = s.vehicles.filter((v) => !v.archived);
    const reminders = computeReminders(s, t, settingsCfg());
    let km = 0;
    const prevFrom = monthStart(addDays(ms, -1));
    const prevSameDay = addDays(prevFrom, Number(t.slice(8, 10)) - 1);
    const prevTo = prevSameDay < ms ? prevSameDay : addDays(ms, -1);
    let kmPrev = 0;
    for (const v of active) {
      km += calc.totalOdometerAt(v, t) - calc.totalOdometerAt(v, addDays(ms, -1));
      kmPrev += calc.totalOdometerAt(v, prevTo) - calc.totalOdometerAt(v, addDays(prevFrom, -1));
    }
    const givenByFuel = {};
    const days = [];
    for (let d = ms; d <= t; d = addDays(d, 1)) days.push({ date: d, total: 0 });
    const dayIdx = new Map(days.map((d, i) => [d.date, i]));
    for (const e of s.fuelEntries) {
      if (e.date < ms || e.date > t) continue;
      givenByFuel[e.fuel] = (givenByFuel[e.fuel] || 0) + e.amount;
      const i = dayIdx.get(e.date);
      if (i != null) days[i].total += e.amount;
    }
    let cost = 0;
    for (const r of s.records) if (r.date >= ms && r.date <= t) cost += r.cost;
    const overdue = reminders.filter((r) => r.status === 'overdue');
    res.json({
      today: t,
      vehicles: active.length,
      working: active.filter((v) => v.working).length,
      overdue: overdue.length,
      overdueDocs: overdue.filter((r) => r.isDoc).length,
      soon: reminders.filter((r) => r.status === 'soon').length,
      km, kmPrev,
      givenByFuel,
      days,
      serviceCost: cost,
      reminders: reminders.filter((r) => r.status !== 'ok').slice(0, 50),
      lastBackup: lastBackup(),
    });
  });

  app.get('/api/reminders', auth, (req, res) => {
    res.json(computeReminders(snapshot(req), today(), settingsCfg()));
  });

  // Servisni "bajarildi" qilish: yozuv qo'shadi, hisoblagich bugungi ko'rsatkich bo'ladi
  app.post('/api/reminders/done', auth, wrap((req, res) => {
    const { vehicle_id, part, date, odometer, cost, note, qty } = req.body || {};
    const o = clean(tables.service_records, { vehicle_id, part, date: date || today(), odometer, cost, note, qty }, false);
    if (o.odometer == null) {
      const s = snapshot(req);
      const v = s.vehicles.find((x) => x.id === o.vehicle_id);
      if (!v) throw new HttpError(404, 'not_found');
      o.odometer = new FuelCalculator(s).totalOdometerAt(v, o.date);
    }
    const id = insert('service_records', o);
    audit(req, 'create', 'service_records', id, 'done');
    res.json({ id });
  }));

  // ---------------- Omborxona ----------------
  app.get('/api/stock/items', auth, (req, res) => {
    const s = snapshot(req);
    const bal = stockBalances(s);
    res.json(s.stockItems.filter((i) => req.query.archived === '1' || !i.archived).map((i) => {
      const b = bal.get(i.id);
      return { ...i, qty: b.qty, avg_price: b.avgPrice, value: b.value, low: i.min_qty > 0 && b.qty <= i.min_qty };
    }));
  });

  function stockDocs(where, args) {
    const docs = db().prepare(`SELECT d.*, v.plate, v.model, u.full_name AS created_by_name FROM stock_docs d
      LEFT JOIN vehicles v ON v.id = d.vehicle_id LEFT JOIN users u ON u.id = d.created_by
      WHERE ${where} ORDER BY d.date DESC, d.id DESC LIMIT 1000`).all(...args);
    if (!docs.length) return [];
    const lines = db().prepare(`SELECT l.*, i.name, i.unit, i.category FROM stock_lines l JOIN stock_items i ON i.id = l.item_id
      WHERE l.doc_id IN (${docs.map(() => '?').join(',')}) ORDER BY l.id`).all(...docs.map((d) => d.id));
    const by = new Map(docs.map((d) => [d.id, { ...d, lines: [], total: 0 }]));
    for (const l of lines) { const d = by.get(l.doc_id); d.lines.push(l); d.total += l.qty * l.price; }
    return [...by.values()];
  }

  app.get('/api/stock/docs', auth, wrap((req, res) => {
    const { from, to } = range(req);
    let where = 'd.date >= ? AND d.date <= ? AND d.section = ?';
    const args = [from, to, req.section];
    if (['in', 'out'].includes(req.query.kind)) { where += ' AND d.kind = ?'; args.push(req.query.kind); }
    if (req.query.vehicle_id) { where += ' AND d.vehicle_id = ?'; args.push(Number(req.query.vehicle_id)); }
    if (req.query.item_id) { where += ' AND d.id IN (SELECT doc_id FROM stock_lines WHERE item_id = ?)'; args.push(Number(req.query.item_id)); }
    res.json(stockDocs(where, args));
  }));

  const toNum = (x) => Number(typeof x === 'string' ? x.replace(/\s/g, '').replace(',', '.') : x);

  // Kirim yoki chiqim hujjati. Chiqimda narx o'rtacha tannarxdan olinadi va qoldiqdan oshmasligi tekshiriladi.
  app.post('/api/stock/docs', auth, wrap((req, res) => {
    const b = req.body || {};
    const kind = b.kind;
    if (!['in', 'out'].includes(kind)) throw bad('kind');
    if (!isDate(b.date)) throw bad('date:date');
    if (!Array.isArray(b.lines) || !b.lines.length) throw bad('no_lines');
    const vehicleId = b.vehicle_id ? Number(b.vehicle_id) : null;
    if (vehicleId && !db().prepare('SELECT 1 FROM vehicles WHERE id = ? AND section = ?').get(vehicleId, req.section)) throw bad('vehicle');
    const str = (x, n = 300) => String(x ?? '').trim().slice(0, n);

    db().exec('BEGIN');
    try {
      const lines = b.lines.map((l) => {
        let itemId = l.item_id ? Number(l.item_id) : null;
        if (!itemId && l.new_item?.name) {
          if (kind !== 'in') throw bad('item');
          const ni = clean(tables.stock_items, { category: 'zapchast', unit: 'dona', ...l.new_item }, false);
          const ex = db().prepare('SELECT id FROM stock_items WHERE name = ? COLLATE NOCASE AND unit = ? AND section = ?').get(ni.name, ni.unit, req.section);
          itemId = ex ? ex.id : insert('stock_items', { ...ni, section: req.section });
        }
        if (!itemId || !db().prepare('SELECT 1 FROM stock_items WHERE id = ? AND section = ?').get(itemId, req.section)) throw bad('item');
        const qty = toNum(l.qty);
        if (!Number.isFinite(qty) || qty <= 0) throw bad('number:qty');
        const price = l.price === '' || l.price == null ? 0 : toNum(l.price);
        if (!Number.isFinite(price) || price < 0) throw bad('number:price');
        return { item_id: itemId, qty, price, serial: str(l.serial, 200) };
      });

      if (kind === 'out') {
        const s = snapshot(req);
        const atDate = stockBalances(s, b.date);
        const now = stockBalances(s);
        const need = new Map();
        for (const l of lines) need.set(l.item_id, (need.get(l.item_id) || 0) + l.qty);
        // Qoldiq hozirgi holat bo'yicha tekshiriladi: kirim keyinroq sana bilan kiritilgan bo'lsa ham
        // (masalan, boshlang'ich qoldiq bugun kiritilib, chiqim o'tgan oyga yozilsa) chiqim qilinadi.
        for (const [id, q] of need) {
          const avail = now.get(id).qty;
          if (q > avail + 1e-9) {
            const it = s.stockItems.find((i) => i.id === id);
            throw bad(`stock_short:${it.name}:${Math.max(0, avail)}`);
          }
        }
        for (const l of lines) l.price = atDate.get(l.item_id).avgPrice || now.get(l.item_id).avgPrice;
      }

      let odometer = null;
      if (kind === 'out' && vehicleId && b.odometer !== '' && b.odometer != null) {
        odometer = toNum(b.odometer);
        if (!Number.isFinite(odometer) || odometer < 0) throw bad('number:odometer');
      }
      let recordId = null;
      if (kind === 'out' && vehicleId && str(b.service_part)) {
        const s = snapshot(req);
        const v = s.vehicles.find((x) => x.id === vehicleId);
        const names = new Map(s.stockItems.map((i) => [i.id, i]));
        const note = lines.map((l) => `${names.get(l.item_id).name} ${l.qty} ${names.get(l.item_id).unit}`).join(', ');
        recordId = insert('service_records', {
          vehicle_id: vehicleId, date: b.date, part: str(b.service_part), odometer: odometer ?? new FuelCalculator(s).totalOdometerAt(v, b.date),
          qty: isTire(b.service_part) ? Math.round(lines.reduce((a, l) => a + l.qty, 0)) || null : null,
          cost: Math.round(lines.reduce((a, l) => a + l.qty * l.price, 0)), note: `Омбордан: ${note}`.slice(0, 2000), photo: '',
        });
      }

      const docId = insert('stock_docs', {
        kind, section: req.section, date: b.date, number: str(b.number, 100), partner: str(b.partner), vehicle_id: vehicleId,
        service_record_id: recordId, odometer, note: str(b.note, 2000), created_by: req.user.id, created_at: new Date().toISOString(),
      });
      for (const l of lines) insert('stock_lines', { doc_id: docId, ...l });
      db().exec('COMMIT');
      audit(req, 'create', 'stock_docs', docId, `${kind} x${lines.length}`);
      res.json({ id: docId, service_record_id: recordId });
    } catch (e) { db().exec('ROLLBACK'); throw e; }
  }));

  app.delete('/api/stock/docs/:id', auth, admin, wrap((req, res) => {
    const id = Number(req.params.id);
    const doc = db().prepare('SELECT * FROM stock_docs WHERE id = ? AND section = ?').get(id, req.section);
    if (!doc) throw new HttpError(404, 'not_found');
    if (doc.kind === 'in') {
      // Kirimni o'chirganda qoldiq manfiy bo'lib qolmasin
      const s = snapshot(req);
      const after = stockBalances(s, null, id);
      const items = new Set(s.stockLines.filter((l) => l.doc_id === id).map((l) => l.item_id));
      for (const it of items) if (after.get(it).qty < -1e-9) throw bad('stock_used');
    }
    db().exec('BEGIN');
    try {
      db().prepare('DELETE FROM stock_docs WHERE id = ?').run(id);
      if (doc.service_record_id) db().prepare('DELETE FROM service_records WHERE id = ?').run(doc.service_record_id);
      db().exec('COMMIT');
    } catch (e) { db().exec('ROLLBACK'); throw e; }
    audit(req, 'delete', 'stock_docs', id, doc.kind);
    res.json({ ok: true });
  }));

  // ---------------- Hisobotlar ----------------
  const districtOf = (req) => (req.query.district_id ? Number(req.query.district_id) || null : null);
  app.get('/api/reports/stats', auth, wrap((req, res) => {
    const { from, to } = range(req);
    const s = snapshot(req, { districtId: districtOf(req) });
    const calc = new FuelCalculator(s);
    res.json(calc.all(from, to).map((st) => ({ ...st, vehicle: { id: st.vehicle.id, plate: st.vehicle.plate, model: st.vehicle.model, fuel1: st.vehicle.fuel1 } })));
  }));

  app.get('/api/reports/xlsx', auth, wrap(async (req, res) => {
    const { from, to } = range(req);
    const kinds = String(req.query.kinds || '').split(',').filter((k) => REPORT_KINDS.includes(k));
    if (!kinds.length) throw bad('kinds');
    const districtId = districtOf(req);
    const ctx = new ReportContext({ s: snapshot(req, { districtId }), from, to, settings: getSettings(db()), section: req.section, districtId });
    const buf = await buildWorkbook(kinds, ctx);
    const name = `avtopark_${kinds.length === 1 ? kinds[0] : 'hisobot'}_${from}_${to}.xlsx`;
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', `attachment; filename="${name}"`);
    res.send(buf);
  }));

  // ---------------- Sozlamalar va foydalanuvchilar ----------------
  app.get('/api/settings', auth, (req, res) => res.json(getSettings(db())));
  app.put('/api/settings', auth, admin, wrap((req, res) => {
    for (const [k, v] of Object.entries(req.body || {})) {
      if (!(k in settingDefaults)) continue;
      setSetting(db(), k, String(v ?? '').slice(0, 2000));
    }
    res.json(getSettings(db()));
  }));
  // Til har kim uchun o'zgaradi (umumiy sozlama)
  app.put('/api/settings/lang', auth, wrap((req, res) => {
    if (!['uz', 'uzc', 'ru'].includes(req.body?.lang)) throw bad('lang');
    setSetting(db(), 'lang', req.body.lang);
    res.json({ ok: true });
  }));

  app.get('/api/users', auth, admin, (req, res) => res.json(db().prepare('SELECT id, username, full_name, role, active, section FROM users ORDER BY username').all()));
  const secOf = (x) => (SECTIONS.includes(x) ? x : '');
  app.post('/api/users', auth, admin, wrap((req, res) => {
    const { username, full_name, password, role, section } = req.body || {};
    if (!username?.trim() || !full_name?.trim()) throw bad('required');
    if (!password || password.length < 6) throw bad('password_short');
    if (db().prepare('SELECT 1 FROM users WHERE username = ?').get(username.trim())) throw bad('user_exists');
    const r = db().prepare('INSERT INTO users(username, full_name, pass_hash, role, section) VALUES (?,?,?,?,?)').run(username.trim(), full_name.trim(), hashPassword(password), role === 'admin' ? 'admin' : 'operator', secOf(section));
    res.json({ id: Number(r.lastInsertRowid) });
  }));
  app.put('/api/users/:id', auth, admin, wrap((req, res) => {
    const id = Number(req.params.id);
    const { full_name, password, role, active, section } = req.body || {};
    const u = db().prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!u) throw new HttpError(404, 'not_found');
    const newRole = role === undefined ? u.role : role === 'admin' ? 'admin' : 'operator';
    const newActive = active === undefined ? u.active : active ? 1 : 0;
    if (u.role === 'admin' && (newRole !== 'admin' || !newActive)) {
      const admins = db().prepare("SELECT COUNT(*) c FROM users WHERE role = 'admin' AND active = 1").get().c;
      if (admins <= 1) throw bad('last_admin');
    }
    db().prepare('UPDATE users SET full_name = ?, role = ?, active = ?, section = ? WHERE id = ?').run(full_name?.trim() || u.full_name, newRole, newActive, section === undefined ? u.section : secOf(section), id);
    if (password) {
      if (password.length < 6) throw bad('password_short');
      db().prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(password), id);
      db().prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    if (!newActive) db().prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    res.json({ ok: true });
  }));

  // ---------------- Zaxira nusxa ----------------
  function backupList() {
    return fs.readdirSync(backupDir).filter((f) => /^avtopark-.*\.db$/.test(f)).sort().reverse()
      .map((f) => ({ name: f, size: fs.statSync(path.join(backupDir, f)).size, at: fs.statSync(path.join(backupDir, f)).mtime.toISOString() }));
  }
  function lastBackup() { return backupList()[0]?.at || null; }
  function makeBackup(tag = '') {
    const stamp = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 16).replace('T', '_').replace(':', '');
    const name = `avtopark-${stamp}${tag}.db`;
    const file = path.join(backupDir, name);
    fs.rmSync(file, { force: true });
    db().exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    const all = backupList();
    for (const b of all.slice(60)) fs.rmSync(path.join(backupDir, b.name), { force: true });
    return name;
  }
  function dailyBackup() {
    const d = today();
    if (!backupList().some((b) => b.name.startsWith(`avtopark-${d}`))) makeBackup();
  }
  app.locals.dailyBackup = dailyBackup;

  app.get('/api/backups', auth, admin, (req, res) => res.json(backupList()));
  app.post('/api/backups', auth, admin, wrap((req, res) => res.json({ name: makeBackup('-qolda') })));
  app.get('/api/backups/:name', auth, admin, (req, res) => {
    const f = path.join(backupDir, path.basename(req.params.name));
    if (!fs.existsSync(f)) return res.status(404).end();
    res.download(f);
  });
  app.post('/api/backups/restore', auth, admin, express.raw({ type: 'application/octet-stream', limit: '500mb' }), wrap((req, res) => {
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.subarray(0, 15).toString() !== 'SQLite format 3') throw bad('not_db');
    const tmp = path.join(dataDir, 'restore-check.db');
    fs.writeFileSync(tmp, buf);
    try {
      const t = openDb(tmp);
      t.prepare('SELECT COUNT(*) FROM vehicles').get();
      t.prepare('SELECT COUNT(*) FROM users').get();
      t.close();
    } catch { fs.rmSync(tmp, { force: true }); throw bad('not_db'); }
    makeBackup('-tiklashdan-oldin');
    state.db.close();
    for (const ext of ['', '-wal', '-shm']) fs.rmSync(dbFile + ext, { force: true });
    fs.renameSync(tmp, dbFile);
    for (const ext of ['-wal', '-shm']) fs.rmSync(tmp + ext, { force: true });
    state.db = openDb(dbFile);
    res.json({ ok: true });
  }));

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  // ---------------- Sahifalar ----------------
  if (publicDir && fs.existsSync(publicDir)) {
    app.use(express.static(publicDir, { index: false, maxAge: '7d', setHeaders: (res, p) => { if (p.endsWith('.html')) res.set('Cache-Control', 'no-cache'); } }));
    app.get(/^\/(?!api\/).*/, (req, res) => { res.set('Cache-Control', 'no-cache'); res.sendFile(path.join(publicDir, 'index.html')); });
  }

  app.use('/api', (req, res) => res.status(404).json({ error: 'not_found' }));
  app.use((err, req, res, next) => {
    const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
    if (status === 500) console.error(err);
    let msg = err.message;
    if (status === 500 && /UNIQUE|FOREIGN KEY/.test(msg)) return res.status(400).json({ error: 'conflict' });
    res.status(status).json({ error: status === 500 ? 'server_error' : msg });
  });

  app.locals.db = db;
  return app;
}
