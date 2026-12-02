import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { get, download } from '../api.js';
import { useApp } from '../App.jsx';
import { unitOf } from '../i18n.js';
import { fmtNum, fmtDate, monthStart, monthEnd, matchVehicle, plateKey } from '../format.js';
import { Icon, Loading, Progress, reminderLeft, reminderTitle, statusColor, useLoad, useToast } from '../ui.jsx';
import { DoneModal } from './Service.jsx';
import { FuelModal } from './Fuel.jsx';

export function ReminderRow({ r, onDone, showVehicle = true }) {
  const { t } = useApp();
  return (
    <div className="rem">
      {showVehicle ? (
        <div className="who">
          <Link to={`/texnikalar/${r.vehicleId}`}>{r.plate}</Link>
          <span className="muted" style={{ fontSize: 12 }}>{r.model}</span>
        </div>
      ) : <div className="who"><b>{reminderTitle(t, r)}</b></div>}
      <div className="what">
        {showVehicle && <span style={{ fontWeight: 500 }}>{reminderTitle(t, r)}{r.noHistory && <span className="muted" style={{ fontSize: 12 }}> · {t('no_history')}</span>}</span>}
        <Progress value={r.progress} color={statusColor[r.status]} />
      </div>
      <span className="left" style={{ color: statusColor[r.status] }}>{reminderLeft(t, r)}</span>
      <div className="rem-act">
        {onDone && <button type="button" className="btn sm" onClick={() => onDone(r)}><Icon name="check" size={16} />{r.isDoc ? t('renew') : t('done')}</button>}
      </div>
    </div>
  );
}

/// Davlat raqami (yoki rusum) bo'yicha qidirib, texnika sahifasiga o'tish.
function VehicleSearch() {
  const { t, meta } = useApp();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const k = plateKey(q);
  const found = k ? meta.vehicles
    .filter((v) => matchVehicle(v, q))
    .sort((a, b) => (plateKey(a.plate).startsWith(k) ? 0 : 1) - (plateKey(b.plate).startsWith(k) ? 0 : 1) || a.archived - b.archived)
    .slice(0, 8) : [];
  const go = (v) => { setQ(''); setOpen(false); nav(`/texnikalar/${v.id}`); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((x) => Math.min(x + 1, found.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((x) => Math.max(x - 1, 0)); }
    else if (e.key === 'Enter' && found[sel]) { e.preventDefault(); go(found[sel]); }
    else if (e.key === 'Escape') setOpen(false);
  };
  return (
    <div className="vsearch">
      <span className="ico"><Icon name="search" size={20} /></span>
      <input className="input" type="search" value={q} placeholder={t('find_vehicle_ph')} aria-label={t('find_vehicle')}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setSel(0); }} onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={onKey} autoComplete="off" />
      {open && k && (
        <div className="vsearch-list" role="listbox">
          {found.length === 0 && <div className="vsearch-empty">{t('no_match')}</div>}
          {found.map((v, i) => (
            <button key={v.id} type="button" role="option" aria-selected={i === sel} className={'vsearch-item' + (i === sel ? ' on' : '')}
              onMouseDown={(e) => e.preventDefault()} onClick={() => go(v)}>
              <span className="pl">{v.plate}</span><span className="md">{v.model}</span>
              <span className="muted" style={{ fontSize: 12 }}>{t('fs_' + v.fuel1)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Dashboard() {
  const app = useApp();
  const { t } = app;
  const toast = useToast();
  const st = useLoad(() => get('/api/dashboard'), []);
  const [done, setDone] = useState(null);
  const [fuelOpen, setFuelOpen] = useState(false);
  const reload = () => { st.reload(); app.refresh(); };

  const dl = async (kind) => {
    const d = app.meta.today;
    try { await download(`/api/reports/xlsx?kinds=${kind}&from=${monthStart(d)}&to=${monthEnd(d)}`, `${kind}.xlsx`); }
    catch (e) { toast(t.err(e), true); }
  };

  return (
    <Loading state={st}>{(d) => {
      const max = Math.max(1, ...d.days.map((x) => x.total));
      const docsOver = d.overdueDocs, servOver = d.overdue - d.overdueDocs;
      return (
        <>
          <div className="page-head">
            <div className="grow">
              <h1>{t('hello')}, {app.user.full_name.split(' ')[0]}</h1>
              <div className="sub">{fmtDate(d.today)}. {d.overdue + d.soon > 0 ? t('attention_n', { n: d.overdue + d.soon }) : t('all_good')}</div>
            </div>
            <div className="actions hide-mobile">
              <button type="button" className="btn" onClick={() => dl('monthly')}><Icon name="download" size={18} />{t('r_monthly')}</button>
              <button type="button" className="btn primary" onClick={() => setFuelOpen(true)}>{t('add_fuel')}</button>
            </div>
          </div>
          <VehicleSearch />

          <section className="kpis" aria-label="KPI">
            <Link className="kpi" to="/texnikalar">
              <span className="label">{t('kpi_vehicles')}</span>
              <span className="value">{d.vehicles}</span>
              <span className="sub">{t('kpi_working', { a: d.working, b: d.vehicles - d.working })}</span>
            </Link>
            <Link className="kpi" to="/servis">
              <span className="label">{t('kpi_overdue')}</span>
              <span className="value" style={{ color: d.overdue ? 'var(--danger)' : undefined }}>{d.overdue}</span>
              <span className="sub">{t('kpi_overdue_sub', { a: docsOver, b: servOver })}</span>
            </Link>
            <Link className="kpi" to="/servis">
              <span className="label">{t('kpi_soon')}</span>
              <span className="value" style={{ color: d.soon ? 'var(--warn)' : undefined }}>{d.soon}</span>
              <span className="sub">{t('kpi_soon_sub', { n: app.meta.settings.warn_days })}</span>
            </Link>
            <div className="kpi">
              <span className="label">{t('kpi_km')}</span>
              <span className="value">{fmtNum(d.km, 0)} km</span>
              <span className="sub">{t('kpi_km_sub', { n: fmtNum(d.kmPrev, 0) })}</span>
            </div>
          </section>

          <div className="cols">
            <div className="col-main">
              <section className="card">
                <div className="card-head">
                  <h2>{t('attention')}</h2>
                  <Link className="right" to="/servis" style={{ fontWeight: 600 }}>{t('all_reminders')}</Link>
                </div>
                {d.reminders.length === 0 ? <div className="empty">{t('all_good')}</div> : (
                  <div>{d.reminders.slice(0, 12).map((r, i) => <ReminderRow key={i} r={r} onDone={setDone} />)}</div>
                )}
              </section>
            </div>
            <div className="col-side">
              <section className="card">
                <div className="card-head">
                  <h2>{t('fuel_month')}</h2>
                  <span className="right muted" style={{ fontSize: 13 }}>{t('by_days')}</span>
                </div>
                <div className="bars" role="img" aria-label={t('fuel_month')}>
                  {d.days.map((x) => (
                    <div key={x.date} className={x.date === d.today ? 'today' : ''} style={{ height: `${(x.total / max) * 100}%` }} title={`${fmtDate(x.date)}: ${fmtNum(x.total)}`} />
                  ))}
                </div>
                <div className="bars-x"><span>1</span><span>{Number(d.today.slice(8, 10))}</span></div>
                <div className="fuel-sum">
                  {Object.keys(d.givenByFuel).length === 0 && <span>{t('nothing')}</span>}
                  {Object.entries(d.givenByFuel).map(([f, v]) => (
                    <div key={f}><span>{t('fs_' + f)}</span><b>{fmtNum(v, 0)} {t(unitOf(f))}</b></div>
                  ))}
                </div>
              </section>
              <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <h2>{t('quick_reports')}</h2>
                {['monthly', 'hududgaz', 'act'].map((k) => (
                  <button key={k} type="button" className="quick-link" onClick={() => dl(k)}>{t('r_' + k)} <b>Excel</b></button>
                ))}
                <Link className="quick-link" to="/hisobotlar">{t('nav_reports')} <b>→</b></Link>
              </section>
              <section className="card">
                <div className="muted" style={{ fontSize: 13 }}>{t('service_cost_month')}</div>
                <div style={{ fontSize: 22, fontWeight: 700, margin: '4px 0 12px' }}>{fmtNum(d.serviceCost, 0)} so'm</div>
                {app.meta.stockLow > 0 && <Link to="/ombor" className="quick-link" style={{ marginBottom: 12, color: 'var(--danger)' }}>{t('low_stock_n', { n: app.meta.stockLow })} <b>→</b></Link>}
                <div className="muted" style={{ fontSize: 13 }}>{t('last_backup')}: {d.lastBackup ? `${fmtDate(d.lastBackup)} ${d.lastBackup.slice(11, 16)}` : '—'}</div>
              </section>
            </div>
          </div>
          <button type="button" className="btn primary fab" onClick={() => setFuelOpen(true)}>{t('add_fuel')}</button>
          {done && <DoneModal r={done} onClose={() => setDone(null)} onSaved={() => { setDone(null); reload(); toast(t('saved')); }} />}
          {fuelOpen && <FuelModal onClose={() => setFuelOpen(false)} onSaved={() => { reload(); }} />}
        </>
      );
    }}</Loading>
  );
}
