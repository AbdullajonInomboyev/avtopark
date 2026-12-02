import { useState } from 'react';
import { download, get } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtNum, monthStart, monthEnd } from '../format.js';
import { Check, Field, Icon, Loading, PeriodPicker, Select, useLoad, useToast } from '../ui.jsx';

const KINDS = ['monthly', 'act', 'mileage', 'hududgaz', 'diesel', 'balloon', 'service', 'districts', 'stock', 'stock_issue'];

export default function Reports() {
  const { t, meta } = useApp();
  const toast = useToast();
  const [range, setRange] = useState({ from: monthStart(meta.today), to: monthEnd(meta.today) });
  const [sel, setSel] = useState(['monthly', 'act', 'hududgaz']);
  const [busy, setBusy] = useState(false);
  const [district, setDistrict] = useState('');
  const dq = district ? `&district_id=${district}` : '';
  const st = useLoad(() => get(`/api/reports/stats?from=${range.from}&to=${range.to}${dq}`), [range.from, range.to, district]);

  const toggle = (k) => setSel((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));
  const dl = async (kinds) => {
    setBusy(true);
    try { await download(`/api/reports/xlsx?kinds=${kinds.join(',')}&from=${range.from}&to=${range.to}${dq}`, 'hisobot.xlsx'); }
    catch (e) { toast(t.err(e), true); }
    setBusy(false);
  };

  return (
    <>
      <div className="page-head">
        <div className="grow"><h1>{t('reports_title')}</h1><div className="sub">{t('reports_sub')}</div></div>
      </div>
      <PeriodPicker from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
      <div className="toolbar">
        <Select value={district} onChange={setDistrict} placeholder={t('district_all')} style={{ maxWidth: 260 }} aria-label={t('district')}
          options={meta.districts.map((d) => ({ value: String(d.id), label: d.name }))} />
        <span className="muted" style={{ fontSize: 13 }}>{t('district_filter_hint')}</span>
      </div>
      <div className="cols">
        <section className="card col-side" style={{ gap: 4 }}>
          {KINDS.map((k) => (
            <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ flex: 1 }}><Check checked={sel.includes(k)} onChange={() => toggle(k)} label={t('r_' + k)} /></div>
              <button type="button" className="btn sm ghost" onClick={() => dl([k])} disabled={busy} aria-label={`${t('download')}: ${t('r_' + k)}`}><Icon name="download" size={16} /></button>
            </div>
          ))}
          <div className="toolbar" style={{ marginTop: 12 }}>
            <button type="button" className="btn" onClick={() => setSel(sel.length === KINDS.length ? [] : KINDS)}>{t('select_all')}</button>
            <button type="button" className="btn primary" style={{ flex: 1 }} disabled={busy || !sel.length} onClick={() => dl(KINDS.filter((k) => sel.includes(k)))}><Icon name="download" size={18} />{t('download_xlsx')} ({sel.length})</button>
          </div>
        </section>
        <section className="col-main">
          <h2>{t('preview')}</h2>
          <Loading state={st}>{(rows) => (
            <div className="table-wrap"><table className="t">
              <thead><tr>
                <th>{t('vehicle')}</th><th>{t('fuel_type')}</th><th className="num">{t('distance')}</th><th className="num">{t('start_bal')}</th><th className="num">{t('given')}</th>
                <th className="num">{t('by_norm')}</th><th className="num">{t('actual')}</th><th className="num">{t('end_bal')}</th><th className="num">+/-</th>
              </tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={9} className="empty">{t('nothing')}</td></tr>}
                {rows.map((r) => r.fuels.map((f, k) => (
                  <tr key={`${r.vehicle.id}-${f.fuel}`}>
                    {k === 0 && <td rowSpan={r.fuels.length}><b>{r.vehicle.plate}</b><div className="muted" style={{ fontSize: 12 }}>{r.vehicle.model}</div></td>}
                    <td>{t('fs_' + f.fuel)}</td>
                    <td className="num">{fmtNum(f.distance, 0)}</td><td className="num">{fmtNum(f.startBalance)}</td><td className="num">{fmtNum(f.given)}</td>
                    <td className="num">{fmtNum(f.byNorm)}</td><td className="num">{fmtNum(f.actual)}</td><td className="num">{fmtNum(f.endBalance)}</td>
                    <td className={'num strong ' + (f.diff > 0.05 ? 'danger' : f.diff < -0.05 ? 'ok' : 'muted')}>{f.diff > 0.05 ? '+' : ''}{fmtNum(f.diff)}</td>
                  </tr>
                )))}
              </tbody>
            </table></div>
          )}</Loading>
        </section>
      </div>
    </>
  );
}
