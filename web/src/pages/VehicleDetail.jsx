import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { get, post, put, del } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtDate, fmtNum, parseNum, addMonths } from '../format.js';
import { Amount, Field, FormModal, Icon, Input, Loading, NumInput, Select, Progress, reminderLeft, reminderTitle, statusColor, useConfirm, useLoad, useToast } from '../ui.jsx';
import { VehicleModal } from './Vehicles.jsx';
import { FuelModal } from './Fuel.jsx';
import { RecordModal, DoneModal } from './Service.jsx';
import { DocModal } from './Docs.jsx';
import { usageCalc, Diff, NormCell } from './Month.jsx';
import { unitOf } from '../i18n.js';

function VehicleUsage({ v, onSaved }) {
  const { t, meta } = useApp();
  const toast = useToast();
  const st = useLoad(() => get(`/api/usage?vehicle_id=${v.id}`), [v.id]);
  const [month, setMonth] = useState(meta.today.slice(0, 8) + '01');
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const months = st.data?.months || [];
  const cur = months.find((m) => m.month === month);

  useEffect(() => {
    if (cur) setForm(cur.fuels.map((f) => ({ ...f, km: f.km ?? '', consumed: f.consumed ?? '' })));
  }, [st.data, month]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setBusy(true);
    try {
      await put('/api/usage', { vehicle_id: v.id, month, fuels: form.map((f) => ({ fuel: f.fuel, km: f.km, consumed: f.consumed })) });
      toast(t('saved')); st.reload(); onSaved?.();
    } catch (e) { toast(t.err(e), true); }
    setBusy(false);
  };
  const shift = (k) => {
    const m = addMonths(month, k);
    if (months.some((x) => x.month === m)) setMonth(m);
  };
  const fmtMonth = (m) => `${t('mon_' + Number(m.slice(5, 7)))} ${m.slice(0, 4)}`;
  const kmLabel = v.meter === 'soat' ? t('hours_worked') : t('km_driven');

  return (
    <Loading state={st}>{() => (
      <>
        <div className="card" style={{ padding: 16, marginBottom: 16 }}>
          <div className="toolbar" style={{ marginBottom: 8 }}>
            <button type="button" className="icon-btn" onClick={() => shift(-1)} aria-label="-1"><Icon name="chevL" /></button>
            <b style={{ minWidth: 130, textAlign: 'center' }}>{fmtMonth(month)}</b>
            <button type="button" className="icon-btn" onClick={() => shift(1)} aria-label="+1"><Icon name="chevR" /></button>
          </div>
          <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>{t('usage_hint')}</div>
          {form && form.map((f, i) => {
            const c = usageCalc(f, v.meter);
            const set = (patch) => setForm(form.map((x, j) => (j === i ? { ...x, ...patch } : x)));
            return (
              <div key={f.fuel} className="usage-form">
                {form.length > 1 && <div className="strong" style={{ marginBottom: 6 }}>{t('fs_' + f.fuel)}</div>}
                <div className="grid3">
                  <Field label={kmLabel} hint={f.km_auto > 0 ? t('km_auto', { n: fmtNum(f.km_auto, 0) }) : undefined}>
                    <NumInput value={f.km} onChange={(x) => set({ km: x })} placeholder={f.km_auto ? fmtNum(f.km_auto, 0) : ''} />
                  </Field>
                  {f.fuel !== 'elektr' && <Field label={`${t('consumed')}, ${t(unitOf(f.fuel))}`}><NumInput value={f.consumed} onChange={(x) => set({ consumed: x })} /></Field>}
                  {f.fuel !== 'elektr' && <div className="usage-res">
                    <div><span className="muted">{t('norm')}:</span> <NormCell f={f} meter={v.meter} /></div>
                    <div><span className="muted">{t('by_norm')}:</span> <b>{fmtNum(c.byNorm)}</b> {t(unitOf(f.fuel))}</div>
                    <div><span className="muted">{t('diff')}:</span> <Diff v={c.diff} fuel={f.fuel} /></div>
                  </div>}
                </div>
              </div>
            );
          })}
          <button type="button" className="btn primary" disabled={busy || !form} onClick={save}>{t('save')}</button>
        </div>
        <h3 style={{ margin: '4px 0 8px' }}>{t('usage_history')}</h3>
        <div className="table-wrap"><table className="t">
          <thead><tr><th>{t('usage_month')}</th>{v.fuel2 && <th>{t('fuel_type')}</th>}<th className="num">{kmLabel}</th><th className="num">{t('norm')}</th><th className="num">{t('by_norm')}</th><th className="num">{t('consumed')}</th><th className="num">{t('diff')}</th></tr></thead>
          <tbody>
            {months.flatMap((m) => m.fuels.map((f) => (
              <tr key={m.month + f.fuel} onClick={() => setMonth(m.month)} style={{ cursor: 'pointer', background: m.month === month ? 'var(--accent-soft)' : undefined }}>
                <td className="nowrap">{fmtMonth(m.month)}</td>
                {v.fuel2 && <td>{t('fs_' + f.fuel)}</td>}
                <td className="num">{f.km != null ? fmtNum(f.km, 0) : <span className="muted">{fmtNum(f.km_auto, 0)}</span>}</td>
                {f.fuel === 'elektr' ? <td colSpan={4} className="muted">{t('elektr_km_only')}</td> : <>
                  <td className="num">{fmtNum(f.norm, 2)}</td>
                  <td className="num">{fmtNum(f.byNorm)}</td>
                  <td className="num">{f.consumed != null ? fmtNum(f.consumed) : <span className="muted">—</span>}</td>
                  <td className="num"><Diff v={f.diff} fuel={f.fuel} /></td>
                </>}
              </tr>
            )))}
          </tbody>
        </table></div>
      </>
    )}</Loading>
  );
}

function NormModal({ v, onClose, onSaved }) {
  const { t, meta } = useApp();
  const fuels = [v.fuel1, v.fuel2].filter(Boolean);
  const [f, setF] = useState({ fuel: fuels[0], value: '', valid_from: meta.today.slice(0, 8) + '01' });
  const save = async () => {
    const n = parseNum(f.value);
    if (!n || Number.isNaN(n)) throw t('e_number');
    await post('/api/norms', { vehicle_id: v.id, fuel: f.fuel, value: n, valid_from: f.valid_from });
    onSaved();
  };
  return (
    <FormModal title={t('new_norm')} onClose={onClose} onSubmit={save}>
      <div className="grid3">
        <Field label={t('fuel_type')}><Select value={f.fuel} onChange={(x) => setF({ ...f, fuel: x })} options={fuels.map((x) => ({ value: x, label: t('fs_' + x) }))} /></Field>
        <Field label={v.meter === 'soat' ? t('norm_per_hour') : t('norm_per100')}><NumInput value={f.value} onChange={(x) => setF({ ...f, value: x })} required autoFocus /></Field>
        <Field label={t('valid_from')}><Input type="date" value={f.valid_from} onChange={(x) => setF({ ...f, valid_from: x })} required /></Field>
      </div>
    </FormModal>
  );
}

export default function VehicleDetail() {
  const app = useApp();
  const { t, isAdmin } = app;
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const st = useLoad(() => get(`/api/vehicles/${id}`), [id]);
  const [modal, setModal] = useState(null);
  const [tab, setTab] = useState('usage');
  const reload = () => { st.reload(); app.refresh(); };
  const close = () => setModal(null);
  const saved = () => { close(); reload(); toast(t('saved')); };

  const removeVehicle = async (v) => {
    if (!confirm()) return;
    try { await del(`/api/vehicles/${v.id}`); app.refresh(); nav('/texnikalar'); } catch (e) { toast(t.err(e), true); }
  };
  const archive = async (v) => {
    try { await put(`/api/vehicles/${v.id}`, { archived: !v.archived }); reload(); } catch (e) { toast(t.err(e), true); }
  };
  const delItem = async (url) => {
    if (!confirm()) return;
    try { await del(url); reload(); toast(t('deleted')); } catch (e) { toast(t.err(e), true); }
  };

  return (
    <Loading state={st}>{(d) => {
      const v = d.vehicle;
      const unit = v.meter === 'soat' ? 'm/s' : 'km';
      return (
        <>
          <div className="page-head">
            <div className="grow">
              <Link to="/texnikalar" className="muted" style={{ textDecoration: 'none', fontSize: 13 }}>← {t('nav_vehicles')}</Link>
              <h1 style={{ marginTop: 6 }}>{v.plate} <span className="muted" style={{ fontWeight: 500 }}>{v.model}</span></h1>
              <div className="sub">
                {v.archived ? <span className="tag gray">{t('archived')}</span> : v.working ? <span className="tag ok">{t('working')}</span> : <span className="tag danger">{t('broken')}</span>}
                {' '}{t('fs_' + v.fuel1)}{v.fuel2 ? ` + ${t('fs_' + v.fuel2)}` : ''}{v.district ? ` · ${v.district}` : ''}{v.assigned_person ? ` · ${v.assigned_person}` : ''}
              </div>
            </div>
            <div className="actions">
              <button type="button" className="btn" onClick={() => setModal({ k: 'edit' })}><Icon name="edit" size={18} />{t('edit')}</button>
              <button type="button" className="btn" onClick={() => archive(v)}>{v.archived ? t('from_archive') : t('to_archive')}</button>
              {isAdmin && <button type="button" className="btn danger" onClick={() => removeVehicle(v)}><Icon name="trash" size={18} /></button>}
            </div>
          </div>

          <div className="kpis">
            <div className="kpi"><span className="label">{t('current_odometer')}</span><span className="value">{fmtNum(d.odometer, 0)}</span><span className="sub">{unit}{d.split ? ` · ${t('fs_' + v.fuel1)}: ${fmtNum(d.odometer1, 0)} · ${t('fs_' + v.fuel2)}: ${fmtNum(d.odometer2, 0)}` : d.odometer2 != null ? ` · ${t('fs_' + v.fuel2)}: ${fmtNum(d.odometer2, 0)}` : ''}</span></div>
            <div className="kpi"><span className="label">{t('this_month_km')}</span><span className="value">{fmtNum(d.month.distance, 0)}</span><span className="sub">{unit}</span></div>
            {d.balances.map((b) => (
              <div key={b.fuel} className="kpi"><span className="label">{t('balance_now')}: {t('fs_' + b.fuel)}</span><span className="value"><Amount v={b.value} fuel={b.fuel} /></span><span className="sub">{t('norm')}: {fmtNum(b.norm, 3)}</span></div>
            ))}
          </div>

          <div className="toolbar">
            <button type="button" className="btn primary" onClick={() => setModal({ k: 'fuel' })}>{t('add_fuel')}</button>
            <button type="button" className="btn" onClick={() => setModal({ k: 'record' })}>+ {t('new_record')}</button>
            <button type="button" className="btn" onClick={() => setModal({ k: 'doc' })}>+ {t('new_doc')}</button>
          </div>

          <div className="tabs" role="tablist">
            {[['usage', 'usage_tab'], ['parts', 'parts_status'], ['service', 'service_history'], ['fuel', 'recent_fuel'], ['odo', 'recent_readings'], ['docs', 'nav_docs'], ['stock', 'issued_from_stock'], ['info', 'details']].map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={'tab' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>{t(l)}</button>
            ))}
          </div>

          {tab === 'usage' && <VehicleUsage v={v} onSaved={reload} />}
          {tab === 'parts' && (
            <section className="card">
              {d.reminders.length === 0 && <div className="empty">{t('nothing')}</div>}
              {d.reminders.map((r, i) => (
                <div key={i} className="part-row">
                  <b>{reminderTitle(t, r)}</b>
                  <Progress big value={r.progress} color={statusColor[r.status]} />
                  <span className="left" style={{ color: statusColor[r.status] }}>{reminderLeft(t, r) || '—'}</span>
                  <button type="button" className="icon-btn" onClick={() => setModal({ k: 'done', r })} title={t('mark_done')} aria-label={t('mark_done')}><Icon name="check" size={18} /></button>
                </div>
              ))}
            </section>
          )}

          {tab === 'service' && (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>{t('date')}</th><th>{t('part')}</th><th className="num">{t('odometer')}</th><th className="num">{t('cost')}</th><th className="hide-mobile">{t('note')}</th><th /></tr></thead>
              <tbody>
                {d.records.length === 0 && <tr><td colSpan={6} className="empty">{t('nothing')}</td></tr>}
                {d.records.map((r) => (
                  <tr key={r.id}>
                    <td className="nowrap">{fmtDate(r.date)}</td><td>{r.part}{r.qty ? ` · ${t('pcs_n', { n: r.qty })}` : ''}</td><td className="num">{fmtNum(r.odometer, 0)}</td><td className="num">{fmtNum(r.cost, 0)}</td>
                    <td className="hide-mobile muted">{r.note}{r.photo && <> · <a href={`/api/uploads/${r.photo}`} target="_blank" rel="noreferrer">{t('photo_view')}</a></>}</td>
                    <td className="act">
                      <button type="button" className="icon-btn" onClick={() => setModal({ k: 'record', item: r })} aria-label={t('edit')}><Icon name="edit" size={18} /></button>
                      {isAdmin && <button type="button" className="icon-btn" onClick={() => delItem(`/api/records/${r.id}`)} aria-label={t('delete')}><Icon name="trash" size={18} /></button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}

          {tab === 'fuel' && (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>{t('date')}</th><th>{t('fuel_type')}</th><th className="num">{t('amount')}</th><th className="hide-mobile">{t('note')}</th><th /></tr></thead>
              <tbody>
                {d.fuel.length === 0 && <tr><td colSpan={5} className="empty">{t('nothing')}</td></tr>}
                {d.fuel.map((r) => (
                  <tr key={r.id}>
                    <td className="nowrap">{fmtDate(r.date)}</td><td>{t('fs_' + r.fuel)}{r.cash ? <span className="tag warn" style={{ marginLeft: 8 }}>{t('cash_short')}</span> : null}</td>
                    <td className="num strong"><Amount v={r.amount} fuel={r.fuel} /></td><td className="hide-mobile muted">{r.note}</td>
                    <td className="act">
                      <button type="button" className="icon-btn" onClick={() => setModal({ k: 'fuel', item: r })} aria-label={t('edit')}><Icon name="edit" size={18} /></button>
                      {isAdmin && <button type="button" className="icon-btn" onClick={() => delItem(`/api/fuel/${r.id}`)} aria-label={t('delete')}><Icon name="trash" size={18} /></button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}

          {tab === 'odo' && (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>{t('date')}</th><th>{t('meter')}</th><th className="num">{t('value')}</th><th /></tr></thead>
              <tbody>
                <tr><td className="muted">{fmtDate(v.start_date)}</td><td className="muted">{t('start_odometer')}</td><td className="num muted">{fmtNum(v.start_odometer, 0)}</td><td /></tr>
                {d.readings.map((r) => (
                  <tr key={r.id}>
                    <td className="nowrap">{fmtDate(r.date)}</td><td>{r.meter === 2 ? t('value2') : t('odometer')}</td><td className="num strong">{fmtNum(r.value, 0)}</td>
                    <td className="act">{isAdmin && <button type="button" className="icon-btn" onClick={() => delItem(`/api/readings/${r.id}`)} aria-label={t('delete')}><Icon name="trash" size={18} /></button>}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}

          {tab === 'stock' && (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>{t('date')}</th><th>{t('stock_item')}</th><th className="num">{t('qty')}</th><th className="num">{t('sum')}</th><th className="num hide-mobile">km</th><th className="hide-mobile">{t('receiver')}</th></tr></thead>
              <tbody>
                {d.stock.length === 0 && <tr><td colSpan={6} className="empty">{t('nothing')}</td></tr>}
                {d.stock.map((r, i) => (
                  <tr key={i}>
                    <td className="nowrap">{fmtDate(r.date)}</td>
                    <td>{r.name}{r.serial && <span className="muted"> · {r.serial}</span>}</td>
                    <td className="num strong">{fmtNum(r.qty, 2)} {t('u_' + r.unit)}</td>
                    <td className="num">{fmtNum(r.qty * r.price, 0)}</td>
                    <td className="num hide-mobile">{r.odometer != null ? fmtNum(r.odometer, 0) : ''}</td>
                    <td className="hide-mobile muted">{r.partner}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}

          {tab === 'docs' && (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>{t('doc_type')}</th><th>{t('issued')}</th><th>{t('next_date')}</th><th /></tr></thead>
              <tbody>
                {d.docs.length === 0 && <tr><td colSpan={4} className="empty">{t('nothing')}</td></tr>}
                {d.docs.map((r) => (
                  <tr key={r.id}>
                    <td>{r.title || t('doc_' + r.type)}</td><td>{fmtDate(r.issued_date)}</td><td className="strong">{fmtDate(r.next_date)}</td>
                    <td className="act">
                      <button type="button" className="icon-btn" onClick={() => setModal({ k: 'doc', item: r })} aria-label={t('edit')}><Icon name="edit" size={18} /></button>
                      {isAdmin && <button type="button" className="icon-btn" onClick={() => delItem(`/api/docs/${r.id}`)} aria-label={t('delete')}><Icon name="trash" size={18} /></button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}

          {tab === 'info' && (
            <>
              <section className="card">
                <div className="info-grid">
                  {[['plate', v.plate], ['model', v.model], ['year', v.year], ['group', t('group_' + v.grp)], ['meter', t('meter_' + v.meter)],
                    ['ton_km_norm', fmtNum(v.ton_km_norm, 3)], ['district', v.district], ['department', v.department], ['assigned', v.assigned_person],
                    ['tire_count', v.tire_count || '—'], ['start_date', fmtDate(v.start_date)], ['start_odometer', fmtNum(v.start_odometer, 0)], ['start_balance1', fmtNum(v.start_balance1)], ['notes', v.notes]]
                    .map(([k, val]) => <div key={k}><span>{t(k)}</span><b>{val || '—'}</b></div>)}
                </div>
              </section>
              <section className="card">
                <div className="card-head"><h2>{t('norms_history')}</h2><button type="button" className="btn sm right" onClick={() => setModal({ k: 'norm' })}>+ {t('new_norm')}</button></div>
                <table className="t">
                  <thead><tr><th>{t('valid_from')}</th><th>{t('fuel_type')}</th><th className="num">{t('norm')}</th><th /></tr></thead>
                  <tbody>
                    {d.norms.length === 0 && <tr><td colSpan={4} className="empty">{t('nothing')}</td></tr>}
                    {d.norms.map((n) => (
                      <tr key={n.id}><td>{fmtDate(n.valid_from)}</td><td>{t('fs_' + n.fuel)}</td><td className="num strong">{fmtNum(n.value, 3)}</td>
                        <td className="act">{isAdmin && <button type="button" className="icon-btn" onClick={() => delItem(`/api/norms/${n.id}`)} aria-label={t('delete')}><Icon name="trash" size={18} /></button>}</td></tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </>
          )}

          {modal?.k === 'edit' && <VehicleModal vehicle={v} onClose={close} onSaved={saved} />}
          {modal?.k === 'fuel' && <FuelModal entry={modal.item} vehicleId={v.id} onClose={close} onSaved={reload} />}
          {modal?.k === 'record' && <RecordModal item={modal.item} vehicleId={v.id} onClose={close} onSaved={saved} />}
          {modal?.k === 'doc' && <DocModal item={modal.item} vehicleId={v.id} onClose={close} onSaved={saved} />}
          {modal?.k === 'norm' && <NormModal v={v} onClose={close} onSaved={saved} />}
          {modal?.k === 'done' && <DoneModal r={{ ...modal.r, vehicleId: v.id, plate: v.plate }} onClose={close} onSaved={saved} />}
        </>
      );
    }}</Loading>
  );
}
