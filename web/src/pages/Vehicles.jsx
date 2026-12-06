import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post, put } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtNum, parseNum } from '../format.js';
import { Check, FUELS, Field, FormModal, GROUPS, Icon, Input, Loading, NumInput, Select, useLoad, useToast } from '../ui.jsx';

const num = (t, v, label, required = false) => {
  const n = parseNum(v);
  if (n === null) { if (required) throw `${t('e_required')}: ${label}`; return null; }
  if (Number.isNaN(n)) throw `${t('e_number')}: ${label}`;
  return n;
};

export function VehicleModal({ vehicle, onClose, onSaved }) {
  const { t, meta } = useApp();
  const toast = useToast();
  const isNew = !vehicle;
  const [f, setF] = useState(() => vehicle ? {
    ...vehicle,
    year: vehicle.year ?? '', ton_km_norm: vehicle.ton_km_norm ?? '', district_id: vehicle.district_id ? String(vehicle.district_id) : '',
    fuel2: vehicle.fuel2 || '', working: !!vehicle.working, archived: !!vehicle.archived, tire_count: vehicle.tire_count ?? '',
  } : {
    model: '', plate: '', year: '', grp: 'yengil', fuel1: 'benzin', fuel2: '', meter: 'km', ton_km_norm: '', district_id: '',
    department: '', assigned_person: '', working: true, start_date: meta.today, start_odometer: '', start_odometer2: '',
    start_balance1: '', start_balance2: '', notes: '', archived: false, norm1: '', norm2: '', tire_count: '',
  });
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const fuelOpts = FUELS.map((x) => ({ value: x, label: t('fuel_' + x) }));
  const split = f.fuel2 === 'elektr' && f.meter !== 'soat';
  const normLabel = f.meter === 'soat' ? t('norm_per_hour') : t('norm_per100');

  const save = async () => {
    const body = {
      model: f.model, plate: f.plate, year: num(t, f.year, t('year')), grp: f.grp, fuel1: f.fuel1, fuel2: f.fuel2 || null,
      meter: f.meter, ton_km_norm: num(t, f.ton_km_norm, t('ton_km_norm')), district_id: f.district_id ? Number(f.district_id) : null,
      department: f.department, assigned_person: f.assigned_person, working: f.working, start_date: f.start_date,
      start_odometer: num(t, f.start_odometer, t('start_odometer'), true) ?? 0, start_odometer2: num(t, f.start_odometer2, t('start_odometer2')) ?? 0,
      start_balance1: num(t, f.start_balance1, t('start_balance1')) ?? 0, start_balance2: num(t, f.start_balance2, t('start_balance2')) ?? 0,
      notes: f.notes, archived: f.archived, tire_count: num(t, f.tire_count, t('tire_count')),
    };
    let id = vehicle?.id;
    if (isNew) {
      const norms = [{ fuel: f.fuel1, value: num(t, f.norm1, normLabel) }];
      if (f.fuel2) norms.push({ fuel: f.fuel2, value: num(t, f.norm2, normLabel) });
      id = (await post('/api/vehicles/full', { vehicle: body, norms: norms.filter((n) => n.value !== null) })).id;
    } else {
      await put(`/api/vehicles/${id}`, body);
    }
    toast(t('saved'));
    onSaved(id);
  };

  return (
    <FormModal wide title={isNew ? t('new_vehicle') : t('edit_vehicle')} onClose={onClose} onSubmit={save}>
      <h3 className="muted" style={{ fontSize: 13 }}>{t('section_main')}</h3>
      <div className="grid3">
        <Field label={t('plate')}><Input value={f.plate} onChange={set('plate')} required autoFocus placeholder="50 123 AAA" /></Field>
        <Field label={t('model')}><Input value={f.model} onChange={set('model')} required placeholder="Damas, Isuzu…" /></Field>
        <Field label={t('year')}><NumInput value={f.year} onChange={set('year')} /></Field>
        <Field label={t('group')}><Select value={f.grp} onChange={set('grp')} options={GROUPS.map((g) => ({ value: g, label: t('group_' + g) }))} /></Field>
        <Field label={t('fuel1')}><Select value={f.fuel1} onChange={set('fuel1')} options={fuelOpts} /></Field>
        <Field label={t('fuel2')}><Select value={f.fuel2} onChange={set('fuel2')} placeholder={t('none')} options={fuelOpts.filter((o) => o.value !== f.fuel1)} /></Field>
        <Field label={t('meter')}><Select value={f.meter} onChange={set('meter')} options={[{ value: 'km', label: t('meter_km') }, { value: 'soat', label: t('meter_soat') }]} /></Field>
        {isNew && <Field label={`${normLabel} (${t('fs_' + f.fuel1)})`}><NumInput value={f.norm1} onChange={set('norm1')} /></Field>}
        {isNew && f.fuel2 && <Field label={`${normLabel} (${t('fs_' + f.fuel2)})`}><NumInput value={f.norm2} onChange={set('norm2')} /></Field>}
        <Field label={t('ton_km_norm')}><NumInput value={f.ton_km_norm} onChange={set('ton_km_norm')} placeholder="MAN, KAMAZ: 1,3" /></Field>
        <Field label={t('tire_count')}><NumInput value={f.tire_count} onChange={set('tire_count')} placeholder={String(f.grp === 'moto' ? 2 : f.grp === 'yengil' ? 4 : 6)} /></Field>
      </div>
      <h3 className="muted" style={{ fontSize: 13 }}>{t('section_extra')}</h3>
      <div className="grid3">
        <Field label={t('district')}><Select value={f.district_id} onChange={set('district_id')} placeholder="—" options={meta.districts.map((d) => ({ value: String(d.id), label: d.name }))} /></Field>
        <Field label={t('department')}><Input value={f.department} onChange={set('department')} /></Field>
        <Field label={t('assigned')}><Input value={f.assigned_person} onChange={set('assigned_person')} /></Field>
      </div>
      <h3 className="muted" style={{ fontSize: 13 }}>{t('section_start')}</h3>
      <div className="grid3">
        <Field label={t('start_date')}><Input type="date" value={f.start_date} onChange={set('start_date')} required /></Field>
        <Field label={split ? t('start_odometer_fuel', { f: t('fs_' + f.fuel1) }) : t('start_odometer')}><NumInput value={f.start_odometer} onChange={set('start_odometer')} required /></Field>
        <Field label={t('start_balance1')}><NumInput value={f.start_balance1} onChange={set('start_balance1')} /></Field>
        {f.fuel2 && <Field label={split ? t('start_odometer_fuel', { f: t('fs_' + f.fuel2) }) : t('start_odometer2')} hint={split ? t('split_hint') : undefined}><NumInput value={f.start_odometer2} onChange={set('start_odometer2')} /></Field>}
        {f.fuel2 && <Field label={t('start_balance2')}><NumInput value={f.start_balance2} onChange={set('start_balance2')} /></Field>}
      </div>
      <Field label={t('notes')}><Input value={f.notes} onChange={set('notes')} /></Field>
      <div className="toolbar">
        <Check checked={f.working} onChange={set('working')} label={t('working')} />
        {!isNew && <Check checked={f.archived} onChange={set('archived')} label={t('archived')} />}
      </div>
    </FormModal>
  );
}

export default function Vehicles() {
  const app = useApp();
  const { t } = app;
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [fuel, setFuel] = useState('');
  const [arch, setArch] = useState(false);
  const [dist, setDist] = useState('');
  const [state, setState] = useState('');
  const [adding, setAdding] = useState(false);
  const st = useLoad(() => get(`/api/vehicles${arch ? '?archived=1' : ''}`), [arch]);

  const filtered = useMemo(() => {
    if (!st.data) return [];
    const s = q.trim().toLowerCase().replace(/\s/g, '');
    return st.data.filter((v) => (!fuel || v.fuel1 === fuel || v.fuel2 === fuel) &&
      (!dist || String(v.district_id) === dist) && (!state || (state === 'ok' ? v.working : !v.working)) &&
      (!s || [v.plate, v.model, v.assigned_person, v.district, v.department].some((x) => String(x || '').toLowerCase().replace(/\s/g, '').includes(s))));
  }, [st.data, q, fuel, dist, state]);

  return (
    <>
      <div className="page-head">
        <div className="grow"><h1>{t('nav_vehicles')}</h1>{st.data && <div className="sub">{t('vehicles_n', { n: filtered.length })}</div>}</div>
        <div className="actions"><button type="button" className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" size={18} />{t('new_vehicle')}</button></div>
      </div>
      <div className="toolbar">
        <label className="search"><Icon name="search" size={16} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search_ph')} aria-label={t('search')} /></label>
        <div className="chips">
          <button type="button" className={'chip' + (!fuel ? ' on' : '')} onClick={() => setFuel('')}>{t('all')}</button>
          {FUELS.map((f) => <button key={f} type="button" className={'chip' + (fuel === f ? ' on' : '')} onClick={() => setFuel(f)}>{t('fs_' + f)}</button>)}
          <button type="button" className={'chip' + (arch ? ' on' : '')} onClick={() => setArch(!arch)}>{t('show_archived')}</button>
        </div>
        <Select value={dist} onChange={setDist} placeholder={`${t('district')}: ${t('all')}`} style={{ maxWidth: 230 }} aria-label={t('district')}
          options={app.meta.districts.map((d) => ({ value: String(d.id), label: d.name }))} />
        <Select value={state} onChange={setState} placeholder={`${t('status')}: ${t('all')}`} style={{ maxWidth: 200 }} aria-label={t('status')}
          options={[{ value: 'ok', label: t('working') }, { value: 'bad', label: t('broken') }]} />
      </div>
      <Loading state={st}>{() => (
        <div className="table-wrap">
          <table className="t">
            <thead><tr>
              <th>{t('plate')}</th><th className="hide-mobile">{t('model')}</th><th className="hide-mobile">{t('fuel_type')}</th>
              <th className="num">{t('current_odometer')}</th><th className="hide-mobile">{t('district')}</th><th className="hide-mobile">{t('assigned')}</th><th>{t('status')}</th>
            </tr></thead>
            <tbody>
              {filtered.length === 0 && <tr><td colSpan={7} className="empty">{st.data.length ? t('nothing') : t('no_vehicles')}</td></tr>}
              {filtered.map((v) => (
                <tr key={v.id} className="click" onClick={() => nav(`/texnikalar/${v.id}`)}>
                  <td><a href={`/texnikalar/${v.id}`} onClick={(e) => e.preventDefault()} className="strong" style={{ color: 'inherit', textDecoration: 'none' }}>{v.plate}</a><div className="muted only-mobile" style={{ fontSize: 12 }}>{v.model}</div></td>
                  <td className="hide-mobile">{v.model}</td>
                  <td className="hide-mobile">{t('fs_' + v.fuel1)}{v.fuel2 ? ` + ${t('fs_' + v.fuel2)}` : ''}</td>
                  <td className="num">{fmtNum(v.odometer, 0)} {v.meter === 'soat' ? 'm/s' : ''}</td>
                  <td className="hide-mobile">{v.district}</td>
                  <td className="hide-mobile">{v.assigned_person}</td>
                  <td className="nowrap">
                    {v.archived ? <span className="tag gray">{t('archived')}</span> : v.working ? <span className="tag ok">{t('working')}</span> : <span className="tag danger">{t('broken')}</span>}
                    {v.overdue > 0 && <span className="tag danger" style={{ marginLeft: 6 }} title={t('st_overdue')}>{v.overdue}</span>}
                    {v.soon > 0 && <span className="tag warn" style={{ marginLeft: 6 }} title={t('st_soon')}>{v.soon}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}</Loading>
      {adding && <VehicleModal onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); app.refresh(); nav(`/texnikalar/${id}`); }} />}
    </>
  );
}
