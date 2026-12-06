// Excel hisobotlar: namunadagi shakllarda (1-bosqich dasturidan ko'chirilgan).
import ExcelJS from 'exceljs';
import { FuelCalculator, FUELS, GROUPS, STOCK_CATS, stockBalances, fuelsOf, splitMeters } from './calc.js';
import { addDays, monthEnd, monthStart, nextMonthStart, daysBetween, fmtDate, uzMonths, ruMonths, today } from './dates.js';

export const REPORT_KINDS = ['monthly', 'act', 'mileage', 'hududgaz', 'diesel', 'balloon', 'service', 'stock', 'stock_issue', 'districts'];

const sheetName = {
  monthly: 'ёнилғи харажати',
  act: 'колдик далолатнома',
  mileage: 'пробег',
  hududgaz: 'Худудгаз тахлил',
  diesel: 'дизел техника',
  balloon: 'газ балон реестри',
  service: 'сервис харажатлари',
  stock: 'омбор айланма',
  stock_issue: 'омбордан чиқим',
  districts: 'туманлар кесимида',
};

const fuelTitle = {
  benzin: 'Б Е Н З И Н     литр.',
  metan: 'С и қ и л г а н   г а з     м3',
  propan: 'С у ю қ   г а з     литр.',
  dizel: 'Д И З Е Л   Ё Н И Л Ғ И С И     литр.',
  elektr: 'Э Л Е К Т Р     кВт·соат',
};
const fuelShort = { benzin: 'бензин', metan: 'сиқ.газ', propan: 'суюқ газ', dizel: 'дизел', elektr: 'электр' };
const fuelAct = {
  benzin: 'БЕНЗИН ЁНИЛГИСИДА ИШЛОВЧИ ТРАНСПОРТ ВОСИТАЛАРИ: (литрда)',
  metan: 'СИҚИЛГАН ГАЗ ЁНИЛГИСИДА ИШЛОВЧИ ТРАНСПОРТ ВОСИТАЛАРИ: (м3 да)',
  propan: 'СУЮҚ ГАЗ ЁНИЛГИСИДА ИШЛОВЧИ ТРАНСПОРТ ВОСИТАЛАРИ: (литрда)',
  dizel: 'ДИЗЕЛ ЁНИЛГИСИДА ИШЛОВЧИ ТРАНСПОРТ ВОСИТАЛАРИ ВА МЕХАНИЗМЛАР: (литрда)',
  elektr: 'ЭЛЕКТР ЭНЕРГИЯСИДА ИШЛОВЧИ ТРАНСПОРТ ВОСИТАЛАРИ: (кВт·соат)',
};
const groupUz = { yukli: 'Юкли', yengil: 'Енгил', maxsus: 'Махсус юкли', moto: 'Мотороллеры' };
const groupRu = { yukli: 'ГРУЗОВЫЕ', yengil: 'ЛЕГКОВЫЕ', maxsus: 'СПЕЦТЕХНИКА', moto: 'МОТОРОЛЛЕРЫ' };

export function colName(c) {
  let n = c + 1, s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

const thin = { style: 'thin' };
function style({ bold = false, border = true, h = 'left', v = 'middle', wrap = false, size = 10, bg = null } = {}) {
  return {
    font: { name: 'Times New Roman', size, bold },
    alignment: { horizontal: h, vertical: v, wrapText: wrap },
    border: border ? { top: thin, left: thin, bottom: thin, right: thin } : undefined,
    fill: bg ? { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } } : undefined,
  };
}
const S = {
  head: style({ bold: true, h: 'center', wrap: true }),
  text: style(),
  textC: style({ h: 'center' }),
  num: style({ h: 'right' }),
  bold: style({ bold: true }),
  boldNum: style({ bold: true, h: 'right' }),
  plain: style({ border: false }),
  plainBold: style({ border: false, bold: true, size: 12 }),
  title: style({ border: false, bold: true, size: 12, h: 'center', wrap: true }),
};

/// Varaqqa yozish yordamchisi; ustun va qator 0 dan.
class Xl {
  constructor(ws) { this.ws = ws; }
  static value(v, digits = 2) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return null;
      const r = Number(v.toFixed(digits));
      return Object.is(r, -0) ? 0 : r;
    }
    const s = String(v);
    if (s.startsWith('=')) return { formula: s.slice(1) };
    return s;
  }
  cell(c, r) { return this.ws.getCell(r + 1, c + 1); }
  put(c, r, v, st = S.text, digits = 2) {
    const cell = this.cell(c, r);
    cell.value = Xl.value(v, digits);
    Object.assign(cell, structuredClone(st));
    if (typeof v === 'number' && digits >= 3 && !Number.isInteger(Xl.value(v, digits))) cell.numFmt = '0.0##';
  }
  merge(c1, r1, c2, r2, v, st = S.head) {
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) this.put(c, r, null, st);
    if (c1 !== c2 || r1 !== r2) this.ws.mergeCells(r1 + 1, c1 + 1, r2 + 1, c2 + 1);
    this.put(c1, r1, v, st);
  }
  width(c, w) { this.ws.getColumn(c + 1).width = w; }
  height(r, h) { this.ws.getRow(r + 1).height = h; }
  blankRow(r, c1, c2, st = S.text) { for (let c = c1; c <= c2; c++) this.put(c, r, null, st); }
}

export class ReportContext {
  constructor({ s, from, to, settings, section = 'tabiiy', districtId = null }) {
    this.s = s; this.from = from; this.to = to; this.settings = settings; this.section = section; this.districtId = districtId;
    this.calc = new FuelCalculator(s);
    this.vehicles = s.vehicles.filter((v) => !v.archived && v.start_date <= to);
    this.districts = new Map(s.districts.map((d) => [d.id, d.name]));
  }
  // SUG bo'limida "<kalit>_sug" sozlamasi to'ldirilgan bo'lsa, o'sha olinadi
  setting(k) {
    const own = this.section === 'sug' ? this.settings[`${k}_sug`] : null;
    return (own && String(own).trim()) || (this.settings[k] ?? '');
  }
  districtName(id) { return this.districts.get(id) || ''; }
  get isWholeMonth() { return this.from === monthStart(this.from) && this.to === monthEnd(this.from); }
  monthIdx(s) { return Number(s.slice(5, 7)) - 1; }
  year(s) { return s.slice(0, 4); }
  periodUz() {
    return this.isWholeMonth ? `${this.year(this.from)} - йил ${uzMonths[this.monthIdx(this.from)]} ойи` : `${fmtDate(this.from)} - ${fmtDate(this.to)} даврдаги`;
  }
  periodRu() {
    return this.isWholeMonth ? `${ruMonths[this.monthIdx(this.from)]} ${this.year(this.from)} г.` : `период ${fmtDate(this.from)} - ${fmtDate(this.to)}`;
  }
  signers() { return this.setting('signers').split('\n').map((s) => s.trim()).filter(Boolean); }
}

export async function buildWorkbook(kinds, ctx) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Avtopark';
  for (const k of kinds) {
    const ws = wb.addWorksheet(sheetName[k], { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
    builders[k](new Xl(ws), ctx);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function widths(x, ws) { ws.forEach((w, i) => x.width(i, w)); }

function signatures(x, row, ctx, c1 = 1, c2 = 5, s1 = 6, s2 = 9) {
  for (const s of ctx.signers()) {
    x.merge(c1, row, c2, row, s, S.plain);
    x.merge(s1, row, s2, row, '_______________', S.plain);
    row++;
  }
}

// 1. Oylik yoqilg'i harajati
function buildMonthly(x, ctx) {
  widths(x, [4.9, 16, 15.4, 9.1, 11, 11, 10.6, 7.6, 8.5, 8.5, 8.5, 8.5, 8.5, 8, 8]);
  x.merge(9, 0, 14, 0, '                "Т А С Д И К Л А Й М А Н "', S.plainBold);
  x.merge(9, 1, 14, 1, `${ctx.setting('org_name')} филиали`, S.plain);
  x.merge(9, 2, 14, 2, ` ${ctx.setting('approver')}`, S.plain);
  x.merge(0, 3, 14, 3, `${ctx.periodUz()}  ёнилғи  харажати`, S.title);
  x.merge(0, 4, 0, 6, 'т/р');
  x.merge(1, 4, 1, 6, 'Автомашина русуми');
  x.merge(2, 4, 2, 6, 'Давлат белгиси');
  x.merge(3, 4, 3, 6, 'иш куни');
  x.merge(4, 4, 5, 5, 'спидометр');
  x.put(4, 6, 'ой    бошига', S.head);
  x.put(5, 6, 'ой охирига', S.head);
  x.merge(6, 4, 6, 6, 'Умумий масофаси   (пробег)  км');
  x.merge(7, 4, 7, 6, 'Меёрий сарф 100 км');
  x.merge(8, 4, 12, 4, 'Ёнилғи харажати');
  x.merge(8, 5, 12, 5, 'Чиқим');
  x.put(8, 6, 'ой бошига колдик', S.head);
  x.put(9, 6, 'берилган ёнилги', S.head);
  x.put(10, 6, 'хакикий ишлатган', S.head);
  x.put(11, 6, 'меёр буйича', S.head);
  x.put(12, 6, 'ой охирига колдик', S.head);
  x.merge(13, 4, 13, 6, 'иктисод (-)');
  x.merge(14, 4, 14, 6, 'камомад(+)');
  x.height(6, 42);

  let row = 7;
  for (const fuel of FUELS) {
    const list = ctx.vehicles.filter((v) => v.fuel1 === fuel);
    if (!list.length) continue;
    x.merge(1, row, 14, row, fuelTitle[fuel], style({ bold: true, h: 'center' }));
    x.put(0, row, null);
    row++;
    const sumRows = [], distRows = [];
    let n = 0;
    for (const v of list) {
      n++;
      const st = ctx.calc.vehicleStats(v, ctx.from, ctx.to);
      const fuelCells = (r, f) => {
        x.put(7, r, f.norm, S.num, 3);
        x.put(8, r, f.startBalance, S.num);
        x.put(9, r, f.given, S.num);
        x.put(10, r, f.actual, S.num);
        x.put(11, r, f.byNorm, S.num);
        x.put(12, r, f.endBalance, S.num);
        x.put(13, r, f.economy === 0 ? null : -f.economy, S.num);
        x.put(14, r, f.shortage === 0 ? null : f.shortage, S.num);
        sumRows.push(r);
      };
      x.put(0, row, n, S.textC);
      x.put(1, row, v.model);
      x.put(2, row, v.plate);
      x.put(3, row, st.workDays || null, S.textC);
      x.put(4, row, st.odoStart, S.num);
      x.put(5, row, st.odoEnd, S.num);
      x.put(6, row, st.distance, S.num);
      distRows.push(row);
      if (!v.fuel2) {
        fuelCells(row, st.fuels[0]);
        row++;
      } else {
        x.put(3, row, 'умумий', S.textC);
        x.blankRow(row, 7, 14);
        row++;
        for (const f of st.fuels) {
          x.put(0, row, null); x.put(1, row, null); x.put(2, row, null);
          x.put(3, row, fuelShort[f.fuel], S.textC);
          const own = f.fuel === v.fuel2 || splitMeters(v);
          x.put(4, row, own ? f.kmStart : null, S.num);
          x.put(5, row, own ? f.kmEnd : null, S.num);
          x.put(6, row, f.distance, S.num);
          fuelCells(row, f);
          row++;
        }
      }
      if (v.ton_km_norm != null && st.tonKm > 0) {
        x.blankRow(row, 0, 14);
        x.put(2, row, '100 тн/км', S.textC);
        x.put(6, row, st.tonKm / 100, S.num);
        x.put(7, row, v.ton_km_norm, S.num, 3);
        row++;
      }
    }
    x.blankRow(row, 0, 14, S.bold);
    x.put(2, row, 'ЖАЪМИ:', S.bold);
    for (const c of [6, 8, 9, 10, 11, 12, 13, 14]) {
      const refs = (c === 6 ? distRows : sumRows).map((r) => `${colName(c)}${r + 1}`).join(',');
      x.put(c, row, refs ? `=SUM(${refs})` : 0, S.boldNum);
    }
    row += 2;
  }
  signatures(x, row + 1, ctx);
}

// 2. Qoldiq dalolatnomasi
function buildAct(x, ctx) {
  widths(x, [5, 14, 12, 8, 5, 14, 12, 8, 5, 14, 12, 8]);
  const next = addDays(ctx.to, 1);
  const nextText = `${next.slice(0, 4)} йил ${Number(next.slice(8, 10))} ${uzMonths[ctx.monthIdx(next)]}`;
  x.merge(1, 0, 11, 0, `${ctx.setting('org_name')}    ${ctx.setting('org_branch')}`, S.plainBold);
  x.merge(3, 1, 9, 1, `Д А Л О Л  А Т Н О М А     № ${ctx.setting('act_number')}`, S.title);
  x.merge(1, 2, 5, 2, ctx.setting('city'), S.plain);
  x.merge(8, 2, 11, 2, `${fmtDate(ctx.to)} йил`, S.plain);
  const para = `Бизларким куйида далолатнома тузиб имзо чекувчилар ${ctx.signers().join(', ')} шул хакдаким ` +
    'ГТФ ихтиёридаги автотранспорт ва механизмларнинг ёнилги сигимларидаги колдик микдори текширилганда ' +
    `${nextText} холатига куйидагиларни аникладик:`;
  x.merge(0, 3, 11, 6, para, style({ border: false, wrap: true, v: 'top' }));
  let row = 8, sec = 0;
  for (const fuel of FUELS) {
    const list = ctx.vehicles.filter((v) => fuelsOf(v).includes(fuel));
    if (!list.length) continue;
    sec++;
    x.merge(1, row, 11, row, `${sec}. ${fuelAct[fuel]}`, style({ border: false, bold: true }));
    row++;
    for (let b = 0; b < 3; b++) {
      x.put(b * 4, row, '№/№', S.head);
      x.put(b * 4 + 1, row, 'русуми', S.head);
      x.put(b * 4 + 2, row, 'д/раками', S.head);
      x.put(b * 4 + 3, row, 'колдик', S.head);
    }
    row++;
    const perCol = Math.ceil(list.length / 3);
    let total = 0;
    for (let i = 0; i < perCol; i++) {
      for (let b = 0; b < 3; b++) {
        const idx = b * perCol + i;
        if (idx >= list.length) { x.blankRow(row + i, b * 4, b * 4 + 3); continue; }
        const v = list[idx];
        const bal = ctx.calc.balanceAt(v, fuel, ctx.to);
        total += bal;
        x.put(b * 4, row + i, idx + 1, S.textC);
        x.put(b * 4 + 1, row + i, v.model);
        x.put(b * 4 + 2, row + i, v.plate);
        x.put(b * 4 + 3, row + i, bal, S.num);
      }
    }
    row += perCol;
    x.merge(9, row, 10, row, 'ЖАЪМИ:', S.bold);
    x.put(11, row, total, S.boldNum);
    row += 2;
  }
  signatures(x, row, ctx, 1, 5, 7, 10);
}

// 3. Probeg oylar bo'yicha
function buildMileage(x, ctx) {
  const months = [];
  for (let m = monthStart(ctx.from); m <= ctx.to; m = nextMonthStart(m)) months.push(m);
  x.width(0, 5); x.width(1, 16); x.width(2, 15);
  for (let i = 0; i <= months.length; i++) x.width(3 + i, 12);
  const last = 3 + months.length;
  x.merge(0, 0, last, 0, `${fmtDate(ctx.from)} - ${fmtDate(ctx.to)} даврдаги автотранспорт воситаларининг пробеги`, S.title);
  x.put(0, 2, 'т/р', S.head);
  x.put(1, 2, 'Давлат белгиси', S.head);
  x.put(2, 2, 'Автомашина русуми', S.head);
  months.forEach((m, i) => x.put(3 + i, 2, `пробег ${uzMonths[ctx.monthIdx(m)]}`, S.head));
  x.put(last, 2, 'жаъми', S.head);
  x.height(2, 30);
  let row = 3, n = 0;
  for (const v of ctx.vehicles) {
    n++;
    x.put(0, row, n, S.textC);
    x.put(1, row, v.plate);
    x.put(2, row, v.model);
    let sum = 0;
    months.forEach((m, i) => {
      const s = m < ctx.from ? ctx.from : m;
      const e = monthEnd(m) > ctx.to ? ctx.to : monthEnd(m);
      const km = ctx.calc.totalOdometerAt(v, e) - ctx.calc.totalOdometerAt(v, addDays(s, -1));
      sum += km;
      x.put(3 + i, row, km === 0 ? null : km, S.num);
    });
    x.put(last, row, sum, S.boldNum);
    row++;
  }
  x.blankRow(row, 0, last, S.bold);
  x.put(2, row, 'ЖАЪМИ:', S.bold);
  for (let c = 3; c <= last; c++) x.put(c, row, `=SUM(${colName(c)}4:${colName(c)}${row})`, S.boldNum);
}

// 4. "Hududgaz Namangan" tahlili
function buildHududgaz(x, ctx) {
  const blockFuels = ['benzin', 'dizel', 'elektr', 'metan'];
  const blockNames = ['Бензин', 'Диз.ёқилғи ', 'Электр', 'Сиқилган газ'];
  const blockCol = [18, 25, 32, 38];
  x.width(0, 4); x.width(1, 16); x.width(2, 13);
  for (let c = 3; c <= 48; c++) x.width(c, 8.5);
  x.width(45, 14); x.width(48, 12);
  const mi = ctx.monthIdx(ctx.from);
  const mName = uzMonths[mi][0].toUpperCase() + uzMonths[mi].slice(1);
  const title = '"Худудгаз Наманган" газ таъминоти филиали тизимидаги автотранспортларнинг ' +
    (ctx.isWholeMonth ? `${ctx.year(ctx.from)} йил ${mName} ойида` : `${fmtDate(ctx.from)} - ${fmtDate(ctx.to)} даврда`) +
    ' бажарган иши тахлили';
  x.merge(0, 6, 47, 6, title, S.title);
  const r0 = 8;
  x.merge(0, r0, 0, r0 + 2, '№');
  x.merge(1, r0, 1, r0 + 2, 'Транспорт тури ');
  x.merge(2, r0, 2, r0 + 2, 'Давлат рақами ');
  x.merge(3, r0, 3, r0 + 2, 'Ишлаб чиқа рилган йили ');
  x.merge(4, r0, 4, r0 + 2, 'Кун ');
  x.merge(5, r0, 5, r0 + 2, 'ишлаган кун ');
  x.merge(6, r0, 7, r0 + 1, 'Транспорт спидометр курсатгичи (км)');
  x.put(6, r0 + 2, 'Ой бошига (км)', S.head);
  x.put(7, r0 + 2, 'Ой охирига (км)', S.head);
  x.merge(8, r0, 8, r0 + 2, 'Ташил ган юк тн/км ');
  x.merge(9, r0, 17, r0, 'Масофа ');
  x.merge(9, r0 + 1, 9, r0 + 2, 'Жаъми ');
  x.merge(10, r0 + 1, 10, r0 + 2, 'ўртача 100 км меёр сарф Бензин ');
  x.merge(11, r0 + 1, 11, r0 + 2, 'ўртача 100 км меёр сарф Д-ёқилғи');
  x.merge(12, r0 + 1, 12, r0 + 2, 'ўртача 100 км меёр сарф электр');
  x.merge(13, r0 + 1, 13, r0 + 2, 'ўртача 100 км меёр сарф сиқил ган газ');
  x.merge(14, r0 + 1, 17, r0 + 1, 'Шу жумладан ');
  x.put(14, r0 + 2, 'Бензин (км)', S.head);
  x.put(15, r0 + 2, 'Диз. Ёқилғи (км)', S.head);
  x.put(16, r0 + 2, 'Электр (км) ', S.head);
  x.put(17, r0 + 2, 'сиқилган газ (км)', S.head);
  x.merge(18, r0, 44, r0, 'Ёқилғи харажати ');
  for (let b = 0; b < 4; b++) {
    const c = blockCol[b];
    const heads = blockFuels[b] !== 'elektr'
      ? ['Ой бошига қолдиқ ', 'Кирим ', 'Накд кирим', 'Норма бўйича ', 'Факт', 'Ой охирига қолдиқ', ' Фарқи (+/-)']
      : ['Ой бошига қолдиқ ', 'Кирим ', 'Норма бўйича ', 'Факт', 'Ой охирига қолдиқ', 'Факт  (+/-)'];
    x.merge(c, r0 + 1, c + heads.length - 1, r0 + 1, blockNames[b]);
    heads.forEach((h, i) => x.put(c + i, r0 + 2, h, S.head));
  }
  x.merge(45, r0, 45, r0 + 2, 'Бириктирилган худуд');
  x.merge(46, r0, 46, r0 + 2, 'Техник холати ');
  x.merge(47, r0, 47, r0 + 2, 'Ёқилғи тури ');
  x.merge(48, r0, 48, r0 + 2, 'Бирикти рилган бўлим ');
  x.height(r0 + 2, 54);

  const days = daysBetween(ctx.from, ctx.to) + 1;
  let row = r0 + 4;
  const counts = {};
  for (const g of GROUPS) {
    const list = ctx.vehicles.filter((v) => v.grp === g);
    if (!list.length) continue;
    counts[g] = list.length;
    x.merge(1, row, 44, row, groupUz[g], style({ bold: true }));
    row++;
    let n = 0;
    for (const v of list) {
      n++;
      const st = ctx.calc.vehicleStats(v, ctx.from, ctx.to);
      const of = (f) => st.fuels.find((s) => s.fuel === f);
      x.put(0, row, n, S.textC);
      x.put(1, row, v.model);
      x.put(2, row, v.plate);
      x.put(3, row, v.year, S.textC);
      x.put(4, row, days, S.textC);
      x.put(5, row, st.workDays, S.textC);
      x.put(6, row, st.odoStart, S.num);
      x.put(7, row, st.odoEnd, S.num);
      x.put(8, row, st.tonKm || null, S.num);
      x.put(9, row, st.distance, S.num);
      for (let b = 0; b < 4; b++) {
        const f = of(blockFuels[b]);
        x.put(10 + b, row, f?.norm, S.num, 3);
        x.put(14 + b, row, f?.distance, S.num);
        const c = blockCol[b];
        if (blockFuels[b] !== 'elektr') {
          x.put(c, row, f?.startBalance, S.num);
          x.put(c + 1, row, f ? f.given - f.givenCash : null, S.num);
          x.put(c + 2, row, f?.givenCash, S.num);
          x.put(c + 3, row, f?.byNorm, S.num);
          x.put(c + 4, row, f?.actual, S.num);
          x.put(c + 5, row, f?.endBalance, S.num);
          x.put(c + 6, row, f?.diff, S.num);
        } else {
          x.put(c, row, f?.startBalance, S.num);
          x.put(c + 1, row, f?.given, S.num);
          x.put(c + 2, row, f?.byNorm, S.num);
          x.put(c + 3, row, f?.actual, S.num);
          x.put(c + 4, row, f?.endBalance, S.num);
          x.put(c + 5, row, f?.diff, S.num);
        }
      }
      x.put(45, row, ctx.districtName(v.district_id));
      x.put(46, row, v.working ? 'соз' : 'носоз', S.textC);
      x.put(47, row, fuelsOf(v).map((f) => fuelShort[f]).join('+'), S.textC);
      x.put(48, row, v.department);
      row++;
    }
  }
  row++;
  for (const g of GROUPS) {
    x.merge(0, row, 1, row, groupUz[g], S.text);
    x.put(2, row, counts[g] || 0, S.textC);
    row++;
  }
  x.merge(0, row, 1, row, 'Жаъми сони ', S.bold);
  x.put(2, row, Object.values(counts).reduce((a, b) => a + b, 0), S.boldNum);
}

// 5. Dizel texnika (ruscha)
function buildDiesel(x, ctx) {
  const heads = [
    '№', 'Транспорт тури', 'Давлат рақами', 'Спидометр на начало', 'Спидометр на конец', 'Кун', 'Ишлаган куни',
    'ПРОБЕГ', 'Норма на 100 км', 'Расход на пробег по норме', 'Отработанные м/ч, т·км', 'Норма на м/ч, 100 т·км',
    'Расход на м/ч, т·км по норме', 'Остаток на начало', 'Выдано', 'в т.ч. наличными', 'По норме', 'Факт',
    'Остаток на конец', 'Факт (-+)', 'За кем закреплён', 'Техсостояние', 'Дислокация',
  ];
  widths(x, [4, 16, 13, 11, 11, 5, 7, 9, 8, 9, 9, 8, 9, 9, 9, 9, 9, 9, 9, 8, 16, 9, 12]);
  const L = heads.length - 1;
  x.merge(0, 0, L, 0, `"Худудгаз Наманган" газ таъминоти филиали тизимидаги дизел ёқилғисида ишловчи техникалар ҳисоботи (${ctx.periodRu()})`, S.title);
  heads.forEach((h, i) => x.put(i, 2, h, S.head));
  x.height(2, 66);
  heads.forEach((_, i) => x.put(i, 3, i + 1, S.textC));
  const days = daysBetween(ctx.from, ctx.to) + 1;
  const sumCols = [7, 9, 10, 12, 13, 14, 15, 16, 17, 18, 19];
  let row = 4;
  const totalRows = [];
  for (const g of GROUPS) {
    const list = ctx.vehicles.filter((v) => v.grp === g && fuelsOf(v).includes('dizel'));
    if (!list.length) continue;
    x.merge(0, row, L, row, groupRu[g], style({ bold: true }));
    row++;
    const first = row;
    let n = 0;
    for (const v of list) {
      n++;
      const st = ctx.calc.vehicleStats(v, ctx.from, ctx.to);
      const f = st.fuels.find((s) => s.fuel === 'dizel');
      const hours = v.meter === 'soat';
      const distNorm = hours ? 0 : (f.distance * f.norm) / 100;
      x.put(0, row, n, S.textC);
      x.put(1, row, v.model);
      x.put(2, row, v.plate);
      x.put(3, row, f.kmStart, S.num);
      x.put(4, row, f.kmEnd, S.num);
      x.put(5, row, days, S.textC);
      x.put(6, row, st.workDays, S.textC);
      x.put(7, row, hours ? null : f.distance, S.num);
      x.put(8, row, hours ? null : f.norm, S.num, 3);
      x.put(9, row, hours ? null : distNorm, S.num);
      x.put(10, row, hours ? f.distance : st.tonKm || null, S.num);
      x.put(11, row, hours ? f.norm : v.ton_km_norm, S.num, 3);
      x.put(12, row, hours ? f.byNorm : st.tonKm === 0 ? null : f.byNorm - distNorm, S.num);
      x.put(13, row, f.startBalance, S.num);
      x.put(14, row, f.given, S.num);
      x.put(15, row, f.givenCash || null, S.num);
      x.put(16, row, f.byNorm, S.num);
      x.put(17, row, f.actual, S.num);
      x.put(18, row, f.endBalance, S.num);
      x.put(19, row, f.diff, S.num);
      x.put(20, row, v.assigned_person);
      x.put(21, row, v.working ? 'исп' : 'неисп', S.textC);
      x.put(22, row, ctx.districtName(v.district_id));
      row++;
    }
    x.blankRow(row, 0, L, S.bold);
    x.put(1, row, 'ИТОГО', S.bold);
    for (const c of sumCols) x.put(c, row, `=SUM(${colName(c)}${first + 1}:${colName(c)}${row})`, S.boldNum);
    totalRows.push(row);
    row++;
  }
  if (totalRows.length) {
    x.blankRow(row, 0, L, S.bold);
    x.put(1, row, 'ВСЕГО ПО дизел', S.bold);
    for (const c of sumCols) x.put(c, row, '=' + totalRows.map((r) => `${colName(c)}${r + 1}`).join('+'), S.boldNum);
  }
}

// 6. Gaz ballon sinovi reyestri
function buildBalloon(x, ctx) {
  const heads = ['т/р', 'Автомашина русуми', 'Давлат белгиси', 'газ балон сиғими (литр)', 'газ балон сони (дона)',
    'газ балонни ишлаб чиқарилган санаси', 'синовдан ўтган санаси', 'навбатдаги синов вақти'];
  widths(x, [5, 18, 15, 11, 10, 14, 14, 14]);
  x.merge(0, 0, 7, 0, `${ctx.setting('org_name')} автотранспорт воситаларининг газ балонларини синовдан ўтказиш реестри`, S.title);
  x.height(0, 32);
  heads.forEach((h, i) => x.put(i, 2, h, S.head));
  x.height(2, 45);
  const byVehicle = new Map();
  for (const d of ctx.s.docs.filter((d) => d.type === 'gaz_ballon')) {
    const cur = byVehicle.get(d.vehicle_id);
    if (!cur || d.next_date > cur.next_date) byVehicle.set(d.vehicle_id, d);
  }
  const overdue = style({ h: 'center', bold: true, bg: 'FFFFC7CE' });
  const t = today();
  let row = 3, n = 0;
  for (const v of ctx.vehicles) {
    const d = byVehicle.get(v.id);
    if (!d) continue;
    n++;
    x.put(0, row, n, S.textC);
    x.put(1, row, v.model);
    x.put(2, row, v.plate);
    x.put(3, row, d.balloon_capacity, S.textC);
    x.put(4, row, d.balloon_count, S.textC);
    x.put(5, row, d.balloon_made, S.textC);
    x.put(6, row, fmtDate(d.issued_date), S.textC);
    x.put(7, row, fmtDate(d.next_date), d.next_date <= t ? overdue : S.textC);
    row++;
  }
}

// 7. Servis xarajatlari
function buildService(x, ctx) {
  const heads = ['т/р', 'Автомашина русуми', 'Давлат белгиси', 'Сана', 'Қисм / иш тури', 'Спидометр', 'Нархи (сўм)', 'Изоҳ'];
  widths(x, [5, 18, 15, 12, 28, 12, 14, 30]);
  x.merge(0, 0, 7, 0, `${fmtDate(ctx.from)} - ${fmtDate(ctx.to)} даврдаги сервис ва таъмирлаш харажатлари`, S.title);
  heads.forEach((h, i) => x.put(i, 2, h, S.head));
  let row = 3, n = 0;
  const subRows = [];
  for (const v of ctx.s.vehicles) {
    const recs = ctx.s.records.filter((r) => r.vehicle_id === v.id && r.date >= ctx.from && r.date <= ctx.to).sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!recs.length) continue;
    n++;
    const first = row;
    recs.forEach((r, i) => {
      x.put(0, row, i === 0 ? n : null, S.textC);
      x.put(1, row, i === 0 ? v.model : null);
      x.put(2, row, i === 0 ? v.plate : null);
      x.put(3, row, fmtDate(r.date), S.textC);
      x.put(4, row, r.part);
      x.put(5, row, r.odometer, S.num);
      x.put(6, row, r.cost, S.num);
      x.put(7, row, r.note);
      row++;
    });
    x.blankRow(row, 0, 7, S.bold);
    x.put(4, row, `Жаъми ${v.plate}`, S.bold);
    x.put(6, row, `=SUM(G${first + 1}:G${row})`, S.boldNum);
    subRows.push(row);
    row++;
  }
  x.blankRow(row, 0, 7, S.bold);
  x.put(4, row, 'ЖАЪМИ:', S.bold);
  x.put(6, row, subRows.length ? '=' + subRows.map((r) => `G${r + 1}`).join('+') : 0, S.boldNum);
}

const catCyr = { zapchast: 'Эҳтиёт қисмлар', akkumulyator: 'Аккумуляторлар', moy: 'Мой ва суюқликлар', shina: 'Шиналар', boshqa: 'Бошқалар' };
const unitCyr = { dona: 'дона', litr: 'литр', kg: 'кг', komplekt: 'комплект', metr: 'метр', juft: 'жуфт' };

// 8. Ombor aylanma qaydnomasi: boshlang'ich qoldiq, kirim, chiqim, oxirgi qoldiq (soni va summasi)
function buildStock(x, ctx) {
  const s = ctx.s;
  widths(x, [5, 34, 9, 10, 14, 10, 14, 10, 14, 10, 14]);
  x.merge(0, 0, 10, 0, `${ctx.setting('org_name')} ${ctx.setting('org_branch')}`, S.title);
  x.merge(0, 1, 10, 1, `${fmtDate(ctx.from)} - ${fmtDate(ctx.to)} даврдаги омбор айланма қайдномаси`, S.title);
  x.height(1, 22);
  x.merge(0, 3, 0, 4, 'т/р');
  x.merge(1, 3, 1, 4, 'Номи');
  x.merge(2, 3, 2, 4, 'Ўлчов бирлиги');
  [['Давр бошига қолдиқ', 3], ['Кирим', 5], ['Чиқим', 7], ['Давр охирига қолдиқ', 9]].forEach(([h, c]) => {
    x.merge(c, 3, c + 1, 3, h);
    x.put(c, 4, 'миқдори', S.head);
    x.put(c + 1, 4, 'суммаси', S.head);
  });
  const begin = stockBalances(s, addDays(ctx.from, -1));
  const docs = new Map(s.stockDocs.map((d) => [d.id, d]));
  const mov = new Map();
  for (const l of s.stockLines) {
    const d = docs.get(l.doc_id);
    if (!d || d.date < ctx.from || d.date > ctx.to) continue;
    const m = mov.get(l.item_id) || { inQ: 0, inS: 0, outQ: 0, outS: 0 };
    if (d.kind === 'in') { m.inQ += l.qty; m.inS += l.qty * l.price; } else { m.outQ += l.qty; m.outS += l.qty * l.price; }
    mov.set(l.item_id, m);
  }
  let row = 5, n = 0;
  const subRows = [];
  for (const cat of STOCK_CATS) {
    const items = s.stockItems.filter((i) => i.category === cat).filter((i) => {
      const b = begin.get(i.id), m = mov.get(i.id);
      return (b && Math.abs(b.qty) > 1e-9) || m;
    });
    if (!items.length) continue;
    x.merge(0, row, 10, row, catCyr[cat], S.bold);
    row++;
    const first = row;
    for (const i of items) {
      const b = begin.get(i.id) || { qty: 0, avgPrice: 0 };
      const m = mov.get(i.id) || { inQ: 0, inS: 0, outQ: 0, outS: 0 };
      const bSum = b.qty * b.avgPrice;
      const r = row + 1;
      x.put(0, row, ++n, S.textC);
      x.put(1, row, i.name + (i.code ? ` (${i.code})` : ''));
      x.put(2, row, unitCyr[i.unit] || i.unit, S.textC);
      x.put(3, row, b.qty, S.num, 3);
      x.put(4, row, bSum, S.num, 0);
      x.put(5, row, m.inQ, S.num, 3);
      x.put(6, row, m.inS, S.num, 0);
      x.put(7, row, m.outQ, S.num, 3);
      x.put(8, row, m.outS, S.num, 0);
      x.put(9, row, `=D${r}+F${r}-H${r}`, S.num);
      x.put(10, row, `=E${r}+G${r}-I${r}`, S.num);
      row++;
    }
    x.blankRow(row, 0, 10, S.bold);
    x.put(1, row, `Жаъми: ${catCyr[cat].toLowerCase()}`, S.bold);
    for (const c of [4, 6, 8, 10]) x.put(c, row, `=SUM(${colName(c)}${first + 1}:${colName(c)}${row})`, S.boldNum);
    subRows.push(row);
    row++;
  }
  x.blankRow(row, 0, 10, S.bold);
  x.put(1, row, 'ЖАЪМИ:', S.bold);
  for (const c of [4, 6, 8, 10]) x.put(c, row, subRows.length ? '=' + subRows.map((r) => `${colName(c)}${r + 1}`).join('+') : 0, S.boldNum);
  row += 2;
  signatures(x, row, ctx, 1, 4, 6, 9);
}

// 9. Ombordan chiqim: texnikalar bo'yicha kimga, nima, qancha berilgani
function buildStockIssue(x, ctx) {
  const s = ctx.s;
  widths(x, [5, 18, 15, 12, 10, 32, 9, 10, 14, 22]);
  x.merge(0, 0, 9, 0, `${fmtDate(ctx.from)} - ${fmtDate(ctx.to)} даврда омбордан берилган эҳтиёт қисм ва материаллар`, S.title);
  x.height(0, 22);
  ['т/р', 'Автомашина русуми', 'Давлат белгиси', 'Сана', 'Ҳужжат №', 'Номи', 'Ўлчов бирлиги', 'Миқдори', 'Суммаси (сўм)', 'Кимга берилди'].forEach((h, i) => x.put(i, 2, h, S.head));
  const items = new Map(s.stockItems.map((i) => [i.id, i]));
  const docs = s.stockDocs.filter((d) => d.kind === 'out' && d.date >= ctx.from && d.date <= ctx.to);
  const linesOf = (d) => s.stockLines.filter((l) => l.doc_id === d.id);
  const groups = [];
  for (const v of s.vehicles) {
    const ds = docs.filter((d) => d.vehicle_id === v.id);
    if (ds.length) groups.push({ model: v.model, plate: v.plate, ds });
  }
  const other = docs.filter((d) => !d.vehicle_id);
  if (other.length) groups.push({ model: 'Бошқа эҳтиёжлар', plate: '', ds: other });
  let row = 3, n = 0;
  const subRows = [];
  for (const g of groups) {
    n++;
    const first = row;
    let firstLine = true;
    for (const d of g.ds.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id))) {
      for (const l of linesOf(d)) {
        const it = items.get(l.item_id);
        x.put(0, row, firstLine ? n : null, S.textC);
        x.put(1, row, firstLine ? g.model : null);
        x.put(2, row, firstLine ? g.plate : null);
        x.put(3, row, fmtDate(d.date), S.textC);
        x.put(4, row, d.number, S.textC);
        x.put(5, row, it.name + (l.serial ? ` (${l.serial})` : ''));
        x.put(6, row, unitCyr[it.unit] || it.unit, S.textC);
        x.put(7, row, l.qty, S.num, 3);
        x.put(8, row, l.qty * l.price, S.num, 0);
        x.put(9, row, d.partner);
        firstLine = false;
        row++;
      }
    }
    x.blankRow(row, 0, 9, S.bold);
    x.put(5, row, `Жаъми ${g.plate}`.trim(), S.bold);
    x.put(8, row, `=SUM(I${first + 1}:I${row})`, S.boldNum);
    subRows.push(row);
    row++;
  }
  x.blankRow(row, 0, 9, S.bold);
  x.put(5, row, 'ЖАЪМИ:', S.bold);
  x.put(8, row, subRows.length ? '=' + subRows.map((r) => `I${r + 1}`).join('+') : 0, S.boldNum);
}

// 10. Tumanlar kesimida: texnikalar soni, yurgan yo'li, yoqilg'i (berilgan / me'yor / haqiqiy / farq), servis va ombor xarajati
function buildDistricts(x, ctx) {
  const s = ctx.s;
  const vs = ctx.vehicles;
  const fuels = FUELS.filter((f) => vs.some((v) => fuelsOf(v).includes(f)));
  const groups = [...s.districts.map((d) => ({ id: d.id, name: d.name })), { id: null, name: 'Бириктирилмаган' }]
    .map((g) => ({ ...g, list: vs.filter((v) => (v.district_id ?? null) === g.id) }))
    .filter((g) => g.list.length);
  const fc = 6; // yoqilg'i ustunlari shu ustundan boshlanadi
  const last = fc + fuels.length * 4 + 1;
  widths(x, [5, 18, 9, 7, 8, 12, ...fuels.flatMap(() => [11, 11, 11, 10]), 14, 14]);
  x.merge(0, 0, last, 0, `${ctx.setting('org_name')} ${ctx.setting('org_branch')}`, S.title);
  x.merge(0, 1, last, 1, `${ctx.periodUz()} автотранспорт воситалари фаолияти туманлар кесимида`, S.title);
  x.height(1, 22);
  x.merge(0, 3, 0, 4, 'т/р');
  x.merge(1, 3, 1, 4, 'Ҳудуд');
  x.merge(2, 3, 4, 3, 'Техника сони');
  x.put(2, 4, 'жами', S.head); x.put(3, 4, 'соз', S.head); x.put(4, 4, 'носоз', S.head);
  x.merge(5, 3, 5, 4, 'Юрган масофа, км');
  fuels.forEach((f, i) => {
    const c = fc + i * 4;
    x.merge(c, 3, c + 3, 3, fuelTitle[f]);
    ['берилган', 'меъёр бўйича', 'ҳақиқий сарф', 'фарқ (+/-)'].forEach((h, k) => x.put(c + k, 4, h, S.head));
  });
  x.merge(last - 1, 3, last - 1, 4, 'Сервис харажати, сўм');
  x.merge(last, 3, last, 4, 'Омбордан берилган, сўм');
  x.height(4, 30);
  const docs = new Map(s.stockDocs.map((d) => [d.id, d]));
  const stockBy = new Map();
  for (const l of s.stockLines) {
    const d = docs.get(l.doc_id);
    if (!d || d.kind !== 'out' || !d.vehicle_id || d.date < ctx.from || d.date > ctx.to) continue;
    stockBy.set(d.vehicle_id, (stockBy.get(d.vehicle_id) || 0) + l.qty * l.price);
  }
  let row = 5;
  groups.forEach((g, n) => {
    let km = 0, cost = 0, stock = 0;
    const per = fuels.map(() => ({ given: 0, byNorm: 0, actual: 0 }));
    for (const v of g.list) {
      if (v.meter !== 'soat') km += ctx.calc.totalOdometerAt(v, ctx.to) - ctx.calc.totalOdometerAt(v, addDays(ctx.from, -1));
      fuels.forEach((f, i) => {
        if (!fuelsOf(v).includes(f)) return;
        const st = ctx.calc.fuelStats(v, f, ctx.from, ctx.to);
        per[i].given += st.given; per[i].byNorm += st.byNorm; per[i].actual += st.actual;
      });
      for (const r of s.records) if (r.vehicle_id === v.id && r.date >= ctx.from && r.date <= ctx.to) cost += r.cost;
      stock += stockBy.get(v.id) || 0;
    }
    const r = row + 1;
    x.put(0, row, n + 1, S.textC);
    x.put(1, row, g.name);
    x.put(2, row, g.list.length, S.num);
    x.put(3, row, g.list.filter((v) => v.working).length, S.num);
    x.put(4, row, g.list.filter((v) => !v.working).length, S.num);
    x.put(5, row, km, S.num, 0);
    per.forEach((p, i) => {
      const c = fc + i * 4;
      x.put(c, row, p.given, S.num, 1);
      x.put(c + 1, row, p.byNorm, S.num, 1);
      x.put(c + 2, row, p.actual, S.num, 1);
      x.put(c + 3, row, `=${colName(c + 2)}${r}-${colName(c + 1)}${r}`, S.num);
    });
    x.put(last - 1, row, cost, S.num, 0);
    x.put(last, row, stock, S.num, 0);
    row++;
  });
  x.blankRow(row, 0, last, S.bold);
  x.put(1, row, 'ЖАЪМИ:', S.bold);
  for (let c = 2; c <= last; c++) x.put(c, row, groups.length ? `=SUM(${colName(c)}6:${colName(c)}${row})` : 0, S.boldNum);
  row += 2;
  signatures(x, row, ctx, 1, 4, 6, 9);
}

const builders = { monthly: buildMonthly, act: buildAct, mileage: buildMileage, hududgaz: buildHududgaz, diesel: buildDiesel, balloon: buildBalloon, service: buildService, stock: buildStock, stock_issue: buildStockIssue, districts: buildDistricts };
