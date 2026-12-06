import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtNum, addMonths, parseNum, matchVehicle } from '../format.js';
import { FuelTabs, Icon, Loading, useLoad, useToast } from '../ui.jsx';
import { unitOf } from '../i18n.js';
import { GroupNormsModal } from './GroupNorms.jsx';

const FUEL_ORDER = ['metan', 'dizel', 'propan', 'benzin', 'elektr'];
const numOrNull = (x) => {
  if (x === '' || x === null || x === undefined) return null;
  const n = parseNum(x);
  return Number.isNaN(n) ? null : n;
};

/// Bir qator (texnika + yoqilg'i) uchun jonli hisob: me'yor bo'yicha sarf va farq.
export function usageCalc(f, meter) {
  const km = numOrNull(f.km);
  const kmUsed = km ?? f.km_auto ?? 0;
  const byNorm = (kmUsed * (f.norm || 0)) / (meter === 'soat' ? 1 : 100);
  const consumed = numOrNull(f.consumed);
  return { km, kmUsed, byNorm, consumed, diff: consumed != null ? consumed - byNorm : null };
}

export function Diff({ v, fuel }) {
  const { t } = useApp();
  if (v == null) return <span className="muted">—</span>;
  const r = Math.round(v * 10) / 10;
  if (r === 0) return <span>0</span>;
  return (
    <span className={r > 0 ? 'diff-pos' : 'diff-neg'}>
      {r > 0 ? '+' : '−'}{fmtNum(Math.abs(r))} {t(unitOf(fuel))}
      <span className="norm-src">{r > 0 ? t('diff_over') : t('diff_economy')}</span>
    </span>
  );
}

export function NormCell({ f, meter }) {
  const { t } = useApp();
  if (!f.norm) return <span className="muted" style={{ fontSize: 12 }}>{t('norm_src_none')}</span>;
  return <>{fmtNum(f.norm, 2)}<span className="norm-src">{meter === 'soat' ? '1 m/s' : '100 km'} · {t('norm_src_' + f.norm_source)}</span></>;
}

export default function Month() {
  const { t, meta, refresh } = useApp();
  const toast = useToast();
  const [month, setMonth] = useState(meta.today.slice(0, 7));
  const st = useLoad(() => get(`/api/month?month=${month}`), [month]);
  const [rows, setRows] = useState([]);
  const [dirty, setDirty] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [extra, setExtra] = useState(false);
  const [normsOpen, setNormsOpen] = useState(false);
  const [fuelSel, setFuelSel] = useState(() => { try { return localStorage.getItem('fuelTab') || ''; } catch { return ''; } });

  useEffect(() => {
    if (!st.data) return;
    setRows(st.data.rows.map((r) => ({
      ...r, work_days: r.work_days ?? '', ton_km: r.ton_km ? r.ton_km : '',
      fuels: r.fuels.map((f) => ({ ...f, km: f.km ?? '', consumed: f.consumed ?? '', measured: f.measured ?? '' })),
    })));
    setDirty(new Set());
  }, [st.data]);

  const fuels = useMemo(() => {
    const set = new Set();
    for (const r of rows) for (const f of r.fuels) set.add(f.fuel);
    return FUEL_ORDER.filter((f) => set.has(f));
  }, [rows]);
  const fuel = fuels.includes(fuelSel) ? fuelSel : fuels[0] || '';
  const pickFuel = (f) => { setFuelSel(f); try { localStorage.setItem('fuelTab', f); } catch { /* */ } };

  const counts = {};
  for (const r of rows) for (const f of r.fuels) counts[f.fuel] = (counts[f.fuel] || 0) + 1;

  const upd = (id, patch) => { setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r))); setDirty((d) => new Set(d).add(id)); };
  const updFuel = (id, fu, patch) => {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, fuels: r.fuels.map((f) => (f.fuel === fu ? { ...f, ...patch } : f)) } : r)));
    setDirty((d) => new Set(d).add(id));
  };

  const save = async () => {
    setBusy(true);
    try {
      const changed = rows.filter((r) => dirty.has(r.id));
      await post('/api/month', {
        month: `${month}-01`,
        rows: changed.map((r) => ({ id: r.id, work_days: r.work_days, ton_km: r.ton_km, fuels: r.fuels.map((f) => ({ fuel: f.fuel, km: f.km, consumed: f.consumed, measured: f.measured })) })),
      });
      toast(t('month_saved_n', { n: changed.length })); st.reload(); refresh();
    } catch (e) { toast(t.err(e), true); }
    setBusy(false);
  };
  const shift = (k) => {
    if (dirty.size && !window.confirm(t('unsaved_leave'))) return;
    setMonth(addMonths(`${month}-01`, k).slice(0, 7));
  };

  const visible = rows
    .filter((r) => r.fuels.some((f) => f.fuel === fuel))
    .filter((r) => !q.trim() || matchVehicle(r, q));
  let sumKm = 0, sumNorm = 0, sumCons = 0, sumDiff = 0, filled = 0;
  const lines = visible.map((r) => {
    const f = r.fuels.find((x) => x.fuel === fuel);
    const c = usageCalc(f, r.meter);
    sumKm += c.kmUsed; sumNorm += c.byNorm;
    if (c.consumed != null) { sumCons += c.consumed; sumDiff += c.diff; filled++; }
    return { r, f, c };
  });
  const unit = t(unitOf(fuel));
  const kmOnly = fuel === 'elektr'; // elektr energiyasi hisoblanmaydi, faqat yurgan km

  return (
    <>
      <div className="page-head">
        <div className="grow"><h1>{t('month_title')}</h1><div className="sub">{t('month_sub')}</div></div>
      </div>
      <FuelTabs fuels={fuels} value={fuel} onChange={pickFuel} counts={counts} />
      <div className="toolbar">
        <button type="button" className="icon-btn" onClick={() => shift(-1)} aria-label="-1"><Icon name="chevL" /></button>
        <input type="month" className="input" style={{ width: 170 }} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label={t('month')} />
        <button type="button" className="icon-btn" onClick={() => shift(1)} aria-label="+1"><Icon name="chevR" /></button>
        <input className="input" style={{ maxWidth: 220 }} placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('search')} />
        <label className="muted hide-mobile" style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
          <input type="checkbox" checked={extra} onChange={(e) => setExtra(e.target.checked)} />{t('extra_cols')}
        </label>
        <button type="button" className="btn" style={{ marginLeft: 'auto' }} onClick={() => setNormsOpen(true)}>{t('group_norms')}</button>
        <button type="button" className="btn primary" disabled={!dirty.size || busy} onClick={save}>{t('save')}</button>
      </div>
      <Loading state={st}>{() => (
        <>
          {lines.length > 0 && (
            <div className="kpis">
              <div className="kpi"><span className="label">{t('km_driven')}</span><span className="value">{fmtNum(sumKm, 0)}</span><span className="sub">{t('filled_n', { n: filled, m: lines.length })}</span></div>
              {!kmOnly && <><div className="kpi"><span className="label">{t('by_norm')}</span><span className="value">{fmtNum(sumNorm, 0)}</span><span className="sub">{unit}</span></div>
              <div className="kpi"><span className="label">{t('consumed')}</span><span className="value">{fmtNum(sumCons, 0)}</span><span className="sub">{unit}</span></div>
              <div className="kpi"><span className="label">{t('diff')}</span><span className="value"><Diff v={filled ? sumDiff : null} fuel={fuel} /></span></div></>}
            </div>
          )}
          <div className="table-wrap"><table className="t usage-t">
            <thead><tr>
              <th>{t('vehicle')}</th>
              <th>{t('km_driven')}</th>
              {!kmOnly && <>
                <th className="num">{t('norm')}</th>
                <th className="num">{t('by_norm')}, {unit}</th>
                <th>{t('consumed')}, {unit}</th>
                <th className="num">{t('diff')}</th>
              </>}
              {extra && <><th>{t('work_days')}</th><th>{t('ton_km')}</th><th>{t('measured')}</th></>}
            </tr></thead>
            <tbody>
              {lines.length === 0 && <tr><td colSpan={(extra ? 9 : 6) - (kmOnly ? 4 : 0)} className="empty">{t('nothing')}</td></tr>}
              {lines.map(({ r, f, c }) => (
                <tr key={r.id}>
                  <td><Link to={`/texnikalar/${r.id}`} className="strong" style={{ textDecoration: 'none', color: 'inherit' }}>{r.plate}</Link><div className="muted" style={{ fontSize: 12 }}>{r.model}</div></td>
                  <td>
                    <input className="input num-in" inputMode="decimal" value={f.km} placeholder={f.km_auto ? fmtNum(f.km_auto, 0) : '0'}
                      onChange={(e) => updFuel(r.id, f.fuel, { km: e.target.value })} aria-label={`${r.plate} ${t('km_driven')}`} />
                    {f.km_auto > 0 && f.km === '' && <span className="norm-src">{t('km_auto', { n: fmtNum(f.km_auto, 0) })}</span>}
                  </td>
                  {!kmOnly && <>
                    <td className="num"><NormCell f={f} meter={r.meter} /></td>
                    <td className="num">{fmtNum(c.byNorm)}</td>
                    <td><input className="input num-in" inputMode="decimal" value={f.consumed} onChange={(e) => updFuel(r.id, f.fuel, { consumed: e.target.value })} aria-label={`${r.plate} ${t('consumed')}`} /></td>
                    <td className="num"><Diff v={c.diff} fuel={f.fuel} /></td>
                  </>}
                  {extra && <>
                    <td><input className="input num-in" inputMode="numeric" style={{ maxWidth: 80 }} value={r.work_days} onChange={(e) => upd(r.id, { work_days: e.target.value })} aria-label={`${r.plate} ${t('work_days')}`} /></td>
                    <td>{r.ton_km_norm != null
                      ? <input className="input num-in" inputMode="decimal" value={r.ton_km} onChange={(e) => upd(r.id, { ton_km: e.target.value })} aria-label={`${r.plate} ${t('ton_km')}`} />
                      : <span className="muted">—</span>}</td>
                    <td><input className="input num-in" inputMode="decimal" value={f.measured} placeholder={fmtNum(f.calculated)} onChange={(e) => updFuel(r.id, f.fuel, { measured: e.target.value })} aria-label={`${r.plate} ${t('measured')}`} /></td>
                  </>}
                </tr>
              ))}
            </tbody>
          </table></div>
        </>
      )}</Loading>
      {normsOpen && <GroupNormsModal onClose={() => setNormsOpen(false)} onSaved={() => { if (!dirty.size) st.reload(); }} />}
      {dirty.size > 0 && <button type="button" className="btn primary fab" disabled={busy} onClick={save}>{t('save')}</button>}
    </>
  );
}
