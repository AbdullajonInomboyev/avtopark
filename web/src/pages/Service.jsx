import { useEffect, useState } from 'react';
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

export const isTire = (p) => String(p || '').trim().toLowerCase() === 'shina';

/// Tanlangan texnika va qism uchun: joriy ko'rsatkich, shu qism oxirgi almashtirilgan payt, shina guruhlari.
function useRecordHint(vehicleId, part, date, exclude) {
  const [hint, setHint] = useState(null);
  useEffect(() => {
    if (!vehicleId) { setHint(null); return undefined; }
    let alive = true;
    const q = new URLSearchParams({ vehicle_id: vehicleId, part: part || '', date: date || '', exclude: exclude || '' });
    const h = setTimeout(() => get(`/api/records/hint?${q}`).then((x) => alive && setHint(x)).catch(() => {}), 200);
    return () => { alive = false; clearTimeout(h); };
  }, [vehicleId, part, date, exclude]);
  return hint;
}

function TireBatches({ hint }) {
  const { t } = useApp();
  if (!hint?.batches?.length) return null;
  return (
    <div className="muted" style={{ fontSize: 13 }}>
      {t('tires_now', { n: hint.tire_count })}{' '}
      {hint.batches.map((b, i) => (
        <span key={i}>{i ? '; ' : ''}{t('pcs_n', { n: b.qty })}: {b.initial && !b.known ? t('tires_unknown') : `${fmtDate(b.date)}, ${fmtNum(b.odometer, 0)} km`}</span>
      ))}
    </div>
  );
}

export function RecordModal({ item, vehicleId, part, onClose, onSaved }) {
  const { t, meta } = useApp();
  const [f, setF] = useState(item ? {
    ...item, vehicle_id: String(item.vehicle_id), odometer: item.odometer ?? '', cost: item.cost || '', qty: item.qty ?? '', prev_odometer: item.prev_odometer ?? '',
  } : { vehicle_id: vehicleId ? String(vehicleId) : '', date: todayStr(), part: part || '', odometer: '', cost: '', note: '', qty: '', prev_odometer: '' });
  const [photo, setPhoto] = useState(null);
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const parts = [...new Set(meta.rules.map((r) => r.part))];
  const tire = isTire(f.part);
  const hint = useRecordHint(f.vehicle_id, f.part, f.date, item?.id);
  // Shina: almashtiriladigan eng eski shinalar qaysi ko'rsatkichda o'rnatilgani (ma'lum bo'lsa) o'zi qo'yiladi
  const oldest = hint?.batches?.[0];
  const prevAuto = oldest && (!oldest.initial || oldest.known) ? String(Math.round(oldest.odometer)) : '';
  useEffect(() => {
    if (!item && tire && prevAuto) setF((s) => (s.prev_odometer === '' ? { ...s, prev_odometer: prevAuto } : s));
  }, [item, tire, prevAuto]);
  const odoNow = parseNum(f.odometer) ?? hint?.odometer;
  const prevNum = parseNum(f.prev_odometer);
  const ran = tire && prevNum != null && !Number.isNaN(prevNum) && odoNow != null && !Number.isNaN(odoNow) ? odoNow - prevNum : null;

  const save = async () => {
    if (!f.vehicle_id) throw `${t('e_required')}: ${t('vehicle')}`;
    let odo = parseNum(f.odometer);
    const cost = parseNum(f.cost), qty = parseNum(f.qty), prev = parseNum(f.prev_odometer);
    if ([odo, cost, qty, prev].some(Number.isNaN)) throw t('e_number');
    if (odo === null && !item && hint) odo = Math.round(hint.odometer);
    if (tire && qty != null && (qty < 1 || qty > (hint?.tire_count || 99))) throw `${t('tire_qty')}: 1–${hint?.tire_count || ''}`;
    const body = { vehicle_id: Number(f.vehicle_id), date: f.date, part: f.part, odometer: odo, cost: cost ?? 0, note: f.note,
      qty: tire ? qty : null, prev_odometer: tire ? prev : null };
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
        {tire && <Field label={t('tire_qty')}><NumInput value={f.qty} onChange={set('qty')} placeholder={hint ? String(hint.tire_count) : ''} /></Field>}
        {tire && <Field label={t('tire_prev_odo')} hint={ran != null ? t('tire_ran', { n: fmtNum(ran, 0) }) : undefined}><NumInput value={f.prev_odometer} onChange={set('prev_odometer')} /></Field>}
        <Field label={tire ? t('tire_now_odo') : t('odometer')}><NumInput value={f.odometer} onChange={set('odometer')} placeholder={hint ? fmtNum(hint.odometer, 0) : ''} /></Field>
        <Field label={tire ? t('cost_total') : t('cost')}><NumInput value={f.cost} onChange={set('cost')} /></Field>
      </div>
      {tire && <TireBatches hint={hint} />}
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
  const [f, setF] = useState({ date: today, odometer: '', cost: '', note: '', next_date: addDays(today, 365), qty: r.qty ? String(r.qty) : '' });
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const save = async () => {
    if (r.isDoc) {
      await put(`/api/docs/${r.docId}`, { issued_date: f.date, next_date: f.next_date });
    } else {
      const odo = parseNum(f.odometer), cost = parseNum(f.cost), qty = parseNum(f.qty);
      if (Number.isNaN(odo) || Number.isNaN(cost) || Number.isNaN(qty)) throw t('e_number');
      await post('/api/reminders/done', { vehicle_id: r.vehicleId, part: r.title, date: f.date, odometer: odo, cost: cost ?? 0, note: f.note, qty: isTire(r.title) ? qty : null });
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
        {!r.isDoc && isTire(r.title) && <Field label={t('tire_qty')}><NumInput value={f.qty} onChange={set('qty')} /></Field>}
        {!r.isDoc && <Field label={t('cost')}><NumInput value={f.cost} onChange={set('cost')} /></Field>}
        {!r.isDoc && <Field label={t('note')}><Input value={f.note} onChange={set('note')} /></Field>}
      </div>
    </FormModal>
  );
}

// Qoidada muddat oyda kiritiladi, bazada kunda saqlanadi (24 oy = 730 kun).
const monthsToDays = (m) => Math.round((m * 365) / 12);
const daysToMonths = (d) => Math.round((d * 12) / 365 * 10) / 10;

function RuleModal({ item, onClose, onSaved }) {
  const { t } = useApp();
  const [f, setF] = useState(item ? { ...item, km_interval: item.km_interval ?? '', months: item.days_interval != null ? String(daysToMonths(item.days_interval)) : '', active: !!item.active } : { part: '', km_interval: '', months: '', model: '', active: true });
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const save = async () => {
    const km = parseNum(f.km_interval), months = parseNum(f.months);
    if (Number.isNaN(km) || Number.isNaN(months)) throw t('e_number');
    const body = { part: f.part, km_interval: km, days_interval: months == null ? null : monthsToDays(months), model: f.model, active: f.active };
    if (item) await put(`/api/rules/${item.id}`, body); else await post('/api/rules', body);
    onSaved();
  };
  return (
    <FormModal title={item ? t('edit') : t('new_rule')} onClose={onClose} onSubmit={save}>
      <p className="muted" style={{ margin: 0 }}>{t('rules_hint')}</p>
      <Field label={t('part')}><Input value={f.part} onChange={set('part')} required autoFocus /></Field>
      <div className="grid2">
        <Field label={t('km_interval')}><NumInput value={f.km_interval} onChange={set('km_interval')} /></Field>
        <Field label={t('months_interval')}><NumInput value={f.months} onChange={set('months')} /></Field>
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
                    <td>{r.part}{r.qty ? ` · ${t('pcs_n', { n: r.qty })}` : ''}</td><td className="num">{fmtNum(r.odometer, 0)}</td><td className="num">{fmtNum(r.cost, 0)}</td>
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
              <thead><tr><th>{t('part')}</th><th className="num">{t('km_interval')}</th><th className="num">{t('months_interval')}</th><th>{t('model')}</th><th>{t('active')}</th><th /></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="strong">{r.part}</td><td className="num">{fmtNum(r.km_interval, 0)}</td><td className="num">{r.days_interval != null ? fmtNum(daysToMonths(r.days_interval), 0) : ''}</td>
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
