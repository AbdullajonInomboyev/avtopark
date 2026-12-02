import { useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post, put, del } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtDate, fmtNum, monthStart, monthEnd, parseNum, todayStr, addDays } from '../format.js';
import { Check, Field, FormModal, Icon, Input, Loading, NumInput, PeriodPicker, VehicleSelect, statusClass, useConfirm, useLoad, useToast } from '../ui.jsx';
import { ReminderRow } from './Dashboard.jsx';

function readImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      // Katta rasmni kichraytiramiz (telefon kamerasi 10+ MB beradi)
      const max = 1600;
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = reject;
    img.src = url;
  });
}

export function RecordModal({ item, vehicleId, part, onClose, onSaved }) {
  const { t, meta } = useApp();
  const [f, setF] = useState(item ? {
    ...item, vehicle_id: String(item.vehicle_id), odometer: item.odometer ?? '', cost: item.cost || '',
  } : { vehicle_id: vehicleId ? String(vehicleId) : '', date: todayStr(), part: part || '', odometer: '', cost: '', note: '' });
  const [photo, setPhoto] = useState(null);
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const parts = [...new Set(meta.rules.map((r) => r.part))];

  const save = async () => {
    if (!f.vehicle_id) throw `${t('e_required')}: ${t('vehicle')}`;
    const odo = parseNum(f.odometer), cost = parseNum(f.cost);
    if (Number.isNaN(odo) || Number.isNaN(cost)) throw t('e_number');
    const body = { vehicle_id: Number(f.vehicle_id), date: f.date, part: f.part, odometer: odo, cost: cost ?? 0, note: f.note };
    let id = item?.id;
    if (id) await put(`/api/records/${id}`, body);
    else id = (await post('/api/records', body)).id;
    if (photo) await post(`/api/records/${id}/photo`, { data: await readImage(photo) });
    onSaved();
  };

  return (
    <FormModal title={t('new_record')} onClose={onClose} onSubmit={save}>
      <Field label={t('vehicle')}><VehicleSelect vehicles={meta.vehicles} value={f.vehicle_id} onChange={set('vehicle_id')} required /></Field>
      <div className="grid2">
        <Field label={t('date')}><Input type="date" value={f.date} onChange={set('date')} required /></Field>
        <Field label={t('part')}>
          <input className="input" list="parts-list" value={f.part} onChange={(e) => set('part')(e.target.value)} required />
          <datalist id="parts-list">{parts.map((p) => <option key={p} value={p} />)}</datalist>
        </Field>
        <Field label={t('odometer')}><NumInput value={f.odometer} onChange={set('odometer')} /></Field>
        <Field label={t('cost')}><NumInput value={f.cost} onChange={set('cost')} /></Field>
      </div>
      <Field label={t('note')}><Input value={f.note} onChange={set('note')} /></Field>
      <Field label={t('photo')}>
        <input type="file" accept="image/*" capture="environment" onChange={(e) => setPhoto(e.target.files[0] || null)} />
        {item?.photo && !photo && <a href={`/api/uploads/${item.photo}`} target="_blank" rel="noreferrer">{t('photo_view')}</a>}
      </Field>
    </FormModal>
  );
}

/// Eslatmani bajarildi qilish: servis yozuvi yoki hujjat muddatini yangilash.
export function DoneModal({ r, onClose, onSaved }) {
  const { t } = useApp();
  const today = todayStr();
  const [f, setF] = useState({ date: today, odometer: '', cost: '', note: '', next_date: addDays(today, 365) });
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const save = async () => {
    if (r.isDoc) {
      await put(`/api/docs/${r.docId}`, { issued_date: f.date, next_date: f.next_date });
    } else {
      const odo = parseNum(f.odometer), cost = parseNum(f.cost);
      if (Number.isNaN(odo) || Number.isNaN(cost)) throw t('e_number');
      await post('/api/reminders/done', { vehicle_id: r.vehicleId, part: r.title, date: f.date, odometer: odo, cost: cost ?? 0, note: f.note });
    }
    onSaved();
  };
  return (
    <FormModal title={`${r.plate}: ${r.isDoc ? t('renew_doc') : r.title}`} onClose={onClose} onSubmit={save} submitLabel={r.isDoc ? t('save') : t('done')}>
      {!r.isDoc && <p className="muted" style={{ margin: 0 }}>{t('done_hint')}</p>}
      <div className="grid2">
        <Field label={r.isDoc ? t('issued') : t('date')}><Input type="date" value={f.date} onChange={set('date')} required /></Field>
        {r.isDoc
          ? <Field label={t('next_date')}><Input type="date" value={f.next_date} onChange={set('next_date')} required /></Field>
          : <Field label={t('odometer')} hint={t('current_odometer')}><NumInput value={f.odometer} onChange={set('odometer')} /></Field>}
        {!r.isDoc && <Field label={t('cost')}><NumInput value={f.cost} onChange={set('cost')} /></Field>}
        {!r.isDoc && <Field label={t('note')}><Input value={f.note} onChange={set('note')} /></Field>}
      </div>
    </FormModal>
  );
}

function RuleModal({ item, onClose, onSaved }) {
  const { t } = useApp();
  const [f, setF] = useState(item ? { ...item, km_interval: item.km_interval ?? '', days_interval: item.days_interval ?? '', active: !!item.active } : { part: '', km_interval: '', days_interval: '', model: '', active: true });
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const save = async () => {
    const km = parseNum(f.km_interval), days = parseNum(f.days_interval);
    if (Number.isNaN(km) || Number.isNaN(days)) throw t('e_number');
    if (km === null && days === null) throw `${t('e_required')}: ${t('km_interval')} / ${t('days_interval')}`;
    const body = { part: f.part, km_interval: km, days_interval: days, model: f.model, active: f.active };
    if (item) await put(`/api/rules/${item.id}`, body); else await post('/api/rules', body);
    onSaved();
  };
  return (
    <FormModal title={item ? t('edit') : t('new_rule')} onClose={onClose} onSubmit={save}>
      <p className="muted" style={{ margin: 0 }}>{t('rules_hint')}</p>
      <Field label={t('part')}><Input value={f.part} onChange={set('part')} required autoFocus /></Field>
      <div className="grid2">
        <Field label={t('km_interval')}><NumInput value={f.km_interval} onChange={set('km_interval')} /></Field>
        <Field label={t('days_interval')}><NumInput value={f.days_interval} onChange={set('days_interval')} /></Field>
      </div>
      <Field label={t('rule_model')}><Input value={f.model} onChange={set('model')} placeholder="Isuzu" /></Field>
      <Check checked={f.active} onChange={set('active')} label={t('active')} />
    </FormModal>
  );
}

export default function Service() {
  const app = useApp();
  const { t, meta, isAdmin } = app;
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState('rem');
  const [status, setStatus] = useState('due');
  const [range, setRange] = useState({ from: monthStart(meta.today), to: monthEnd(meta.today) });
  const [modal, setModal] = useState(null);
  const rem = useLoad(() => get('/api/reminders'), []);
  const recs = useLoad(() => (tab === 'rec' ? get(`/api/records?from=${range.from}&to=${range.to}`) : Promise.resolve([])), [tab, range.from, range.to]);
  const rules = useLoad(() => (tab === 'rules' ? get('/api/rules') : Promise.resolve([])), [tab]);
  const close = () => setModal(null);
  const saved = () => { close(); rem.reload(); recs.reload(); rules.reload(); app.refresh(); toast(t('saved')); };
  const remove = async (url) => {
    if (!confirm()) return;
    try { await del(url); saved(); } catch (e) { toast(t.err(e), true); }
  };

  return (
    <>
      <div className="page-head">
        <div className="grow"><h1>{t('service_title')}</h1></div>
        <div className="actions">
          {tab === 'rules' ? (isAdmin && <button type="button" className="btn primary" onClick={() => setModal({ k: 'rule' })}><Icon name="plus" size={18} />{t('new_rule')}</button>)
            : <button type="button" className="btn primary" onClick={() => setModal({ k: 'rec' })}><Icon name="plus" size={18} />{t('new_record')}</button>}
        </div>
      </div>
      <div className="tabs" role="tablist">
        {[['rem', 'reminders'], ['rec', 'records'], ['rules', 'rules']].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={'tab' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>{t(l)}</button>
        ))}
      </div>

      {tab === 'rem' && (
        <>
          <div className="chips">
            {[['due', 'attention'], ['overdue', 'st_overdue'], ['soon', 'st_soon'], ['all', 'status_all']].map(([k, l]) => (
              <button key={k} type="button" className={'chip' + (status === k ? ' on' : '')} onClick={() => setStatus(k)}>{t(l)}</button>
            ))}
          </div>
          <Loading state={rem}>{(rs) => {
            const list = rs.filter((r) => status === 'all' || (status === 'due' ? r.status !== 'ok' : r.status === status));
            return (
              <section className="card">
                {list.length === 0 ? <div className="empty">{t('all_good')}</div> : list.map((r, i) => <ReminderRow key={i} r={r} onDone={(x) => setModal({ k: 'done', r: x })} />)}
              </section>
            );
          }}</Loading>
        </>
      )}

      {tab === 'rec' && (
        <>
          <PeriodPicker from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
          <Loading state={recs}>{(rows) => (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>{t('date')}</th><th>{t('vehicle')}</th><th>{t('part')}</th><th className="num">{t('odometer')}</th><th className="num">{t('cost')}</th><th className="hide-mobile">{t('note')}</th><th /></tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={7} className="empty">{t('nothing')}</td></tr>}
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="nowrap">{fmtDate(r.date)}</td>
                    <td><Link to={`/texnikalar/${r.vehicle_id}`} className="strong" style={{ color: 'inherit', textDecoration: 'none' }}>{r.plate}</Link><div className="muted" style={{ fontSize: 12 }}>{r.model}</div></td>
                    <td>{r.part}</td><td className="num">{fmtNum(r.odometer, 0)}</td><td className="num">{fmtNum(r.cost, 0)}</td>
                    <td className="hide-mobile muted">{r.note}{r.photo && <> · <a href={`/api/uploads/${r.photo}`} target="_blank" rel="noreferrer">{t('photo_view')}</a></>}</td>
                    <td className="act">
                      <button type="button" className="icon-btn" onClick={() => setModal({ k: 'rec', item: r })} aria-label={t('edit')}><Icon name="edit" size={18} /></button>
                      {isAdmin && <button type="button" className="icon-btn" onClick={() => remove(`/api/records/${r.id}`)} aria-label={t('delete')}><Icon name="trash" size={18} /></button>}
                    </td>
                  </tr>
                ))}
              </tbody>
              {rows.length > 0 && <tfoot><tr><td colSpan={4}>{t('total')}</td><td className="num">{fmtNum(rows.reduce((a, r) => a + r.cost, 0), 0)}</td><td colSpan={2} /></tr></tfoot>}
            </table></div>
          )}</Loading>
        </>
      )}

      {tab === 'rules' && (
        <>
          <p className="muted" style={{ margin: 0 }}>{t('rules_hint')}{!isAdmin && ` ${t('admin_only')}.`}</p>
          <Loading state={rules}>{(rows) => (
            <div className="table-wrap"><table className="t">
              <thead><tr><th>{t('part')}</th><th className="num">{t('km_interval')}</th><th className="num">{t('days_interval')}</th><th>{t('model')}</th><th>{t('active')}</th><th /></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="strong">{r.part}</td><td className="num">{fmtNum(r.km_interval, 0)}</td><td className="num">{fmtNum(r.days_interval, 0)}</td>
                    <td>{r.model || <span className="muted">{t('all')}</span>}</td>
                    <td>{r.active ? <span className={'tag ' + statusClass.ok}>{t('yes')}</span> : <span className="tag gray">{t('no')}</span>}</td>
                    <td className="act">{isAdmin && <>
                      <button type="button" className="icon-btn" onClick={() => setModal({ k: 'rule', item: r })} aria-label={t('edit')}><Icon name="edit" size={18} /></button>
                      <button type="button" className="icon-btn" onClick={() => remove(`/api/rules/${r.id}`)} aria-label={t('delete')}><Icon name="trash" size={18} /></button>
                    </>}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}</Loading>
        </>
      )}

      {modal?.k === 'rec' && <RecordModal item={modal.item} onClose={close} onSaved={saved} />}
      {modal?.k === 'rule' && <RuleModal item={modal.item} onClose={close} onSaved={saved} />}
      {modal?.k === 'done' && <DoneModal r={modal.r} onClose={close} onSaved={saved} />}
    </>
  );
}
