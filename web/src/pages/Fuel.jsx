import { useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post, put, del } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtDate, monthStart, monthEnd, parseNum, todayStr } from '../format.js';
import { Amount, Check, Field, FormModal, FuelTabs, Icon, Input, Loading, NumInput, PeriodPicker, Select, VehicleSelect, fuelTabsOf, useConfirm, useLoad, useToast } from '../ui.jsx';
import { unitOf } from '../i18n.js';

export function FuelModal({ entry, vehicleId, fuelFilter, onClose, onSaved }) {
  const { t, meta } = useApp();
  const toast = useToast();
  const init = entry
    ? { ...entry, vehicle_id: String(entry.vehicle_id), amount: String(entry.amount), odometer: '' }
    : { vehicle_id: vehicleId ? String(vehicleId) : '', date: todayStr(), fuel: fuelFilter || '', amount: '', cash: false, note: '', odometer: '' };
  const vehicles = fuelFilter && !entry ? meta.vehicles.filter((x) => x.fuel1 === fuelFilter || x.fuel2 === fuelFilter) : meta.vehicles;
  const [f, setF] = useState(init);
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const v = meta.vehicles.find((x) => String(x.id) === f.vehicle_id);
  const fuels = v ? [v.fuel1, v.fuel2].filter(Boolean) : [];
  const fuel = fuels.includes(f.fuel) ? f.fuel : fuels[0] || '';

  const save = async (mode) => {
    if (!f.vehicle_id) throw t('e_required') + ': ' + t('vehicle');
    const amount = parseNum(f.amount);
    if (!amount || Number.isNaN(amount)) throw t('e_number') + ': ' + t('amount');
    const body = { vehicle_id: Number(f.vehicle_id), date: f.date, fuel, amount, cash: f.cash, note: f.note };
    if (entry) await put(`/api/fuel/${entry.id}`, body);
    else await post('/api/fuel', body);
    const odo = parseNum(f.odometer);
    if (f.odometer && !Number.isNaN(odo)) await post('/api/readings', { vehicle_id: body.vehicle_id, date: f.date, value: odo, meter: 1 });
    onSaved?.();
    toast(t('saved'));
    if (mode === 'again') setF({ ...init, vehicle_id: '', date: f.date });
    else onClose();
  };

  return (
    <FormModal title={entry ? t('edit') : t('new_fuel')} onClose={onClose} onSubmit={save}
      extraButtons={!entry ? (submit, busy) => <button type="button" className="btn hide-mobile" disabled={busy} onClick={(e) => submit(e, 'again')}>{t('save_and_new')}</button> : undefined}>
      <Field label={t('vehicle')}><VehicleSelect vehicles={vehicles} value={f.vehicle_id} onChange={set('vehicle_id')} required autoFocus={!vehicleId} /></Field>
      <div className="grid2">
        <Field label={t('date')}><Input type="date" value={f.date} onChange={set('date')} required /></Field>
        <Field label={t('fuel_type')}>
          <Select value={fuel} onChange={set('fuel')} options={fuels.map((x) => ({ value: x, label: t('fuel_' + x) }))} disabled={fuels.length < 2} />
        </Field>
        <Field label={`${t('amount')}${fuel ? ', ' + t(unitOf(fuel)) : ''}`}><NumInput value={f.amount} onChange={set('amount')} required /></Field>
        {!entry && <Field label={t('odometer_opt')} hint={t('odometer_hint')}><NumInput value={f.odometer} onChange={set('odometer')} /></Field>}
      </div>
      <Check checked={f.cash} onChange={set('cash')} label={t('cash')} />
      <Field label={t('note')}><Input value={f.note} onChange={set('note')} /></Field>
    </FormModal>
  );
}

export default function Fuel() {
  const app = useApp();
  const { t, meta, isAdmin } = app;
  const toast = useToast();
  const confirm = useConfirm();
  const [range, setRange] = useState({ from: monthStart(meta.today), to: monthEnd(meta.today) });
  const [vid, setVid] = useState('');
  const [edit, setEdit] = useState(null);
  const fuels = fuelTabsOf(meta.vehicles);
  const [fuelSel, setFuelSel] = useState(() => { try { return localStorage.getItem('fuelTab') || ''; } catch { return ''; } });
  const fuel = fuels.includes(fuelSel) ? fuelSel : fuels[0] || '';
  const pickFuel = (f) => { setFuelSel(f); setVid(''); try { localStorage.setItem('fuelTab', f); } catch { /* */ } };
  const tabVehicles = fuels.length > 1 ? meta.vehicles.filter((x) => x.fuel1 === fuel || x.fuel2 === fuel) : meta.vehicles;
  const st = useLoad(() => get(`/api/fuel?from=${range.from}&to=${range.to}${vid ? `&vehicle_id=${vid}` : ''}`), [range.from, range.to, vid]);

  const remove = async (e) => {
    if (!confirm()) return;
    try { await del(`/api/fuel/${e.id}`); toast(t('deleted')); st.reload(); } catch (ex) { toast(t.err(ex), true); }
  };

  return (
    <>
      <div className="page-head">
        <div className="grow"><h1>{t('fuel_entries')}</h1></div>
        <div className="actions"><button type="button" className="btn primary" onClick={() => setEdit({})}><Icon name="plus" size={18} />{t('new_fuel')}</button></div>
      </div>
      <FuelTabs fuels={fuels} value={fuel} onChange={pickFuel} />
      <div className="toolbar">
        <PeriodPicker from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
        <div style={{ minWidth: 220 }}><VehicleSelect vehicles={tabVehicles} value={vid} onChange={setVid} allowAll aria-label={t('vehicle')} /></div>
      </div>
      <Loading state={st}>{(all) => {
        const rows = fuels.length > 1 ? all.filter((r) => r.fuel === fuel) : all;
        const totals = {};
        for (const r of rows) totals[r.fuel] = (totals[r.fuel] || 0) + r.amount;
        return (
          <>
            {rows.length > 0 && (
              <div className="kpis">
                {Object.entries(totals).map(([f, v]) => (
                  <div key={f} className="kpi"><span className="label">{t('fuel_' + f)}</span><span className="value"><Amount v={v} fuel={f} digits={0} /></span></div>
                ))}
              </div>
            )}
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>{t('date')}</th><th>{t('vehicle')}</th><th>{t('fuel_type')}</th><th className="num">{t('amount')}</th><th className="hide-mobile">{t('note')}</th><th className="hide-mobile">{t('entered_by')}</th><th /></tr></thead>
                <tbody>
                  {rows.length === 0 && <tr><td colSpan={7} className="empty">{t('nothing')}</td></tr>}
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className="nowrap">{fmtDate(r.date)}</td>
                      <td><Link to={`/texnikalar/${r.vehicle_id}`} className="strong" style={{ textDecoration: 'none', color: 'inherit' }}>{r.plate}</Link><div className="muted" style={{ fontSize: 12 }}>{r.model}</div></td>
                      <td>{t('fs_' + r.fuel)}{r.cash ? <span className="tag warn" style={{ marginLeft: 8 }}>{t('cash_short')}</span> : null}</td>
                      <td className="num strong"><Amount v={r.amount} fuel={r.fuel} /></td>
                      <td className="hide-mobile muted">{r.note}</td>
                      <td className="hide-mobile muted">{r.created_by_name || ''}</td>
                      <td className="act">
                        <button type="button" className="icon-btn" onClick={() => setEdit(r)} aria-label={t('edit')}><Icon name="edit" size={18} /></button>
                        {isAdmin && <button type="button" className="icon-btn" onClick={() => remove(r)} aria-label={t('delete')}><Icon name="trash" size={18} /></button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        );
      }}</Loading>
      <button type="button" className="btn primary fab" onClick={() => setEdit({})}>{t('add_fuel')}</button>
      {edit && <FuelModal entry={edit.id ? edit : null} fuelFilter={fuels.length > 1 ? fuel : ''} onClose={() => setEdit(null)} onSaved={() => { st.reload(); app.refresh(); }} />}
    </>
  );
}
