import { useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post, put, del } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtDate, parseNum } from '../format.js';
import { DOC_TYPES, Field, FormModal, Icon, Input, Loading, NumInput, Select, VehicleSelect, useConfirm, useLoad, useToast } from '../ui.jsx';

export function DocModal({ item, vehicleId, onClose, onSaved }) {
  const { t, meta } = useApp();
  const [f, setF] = useState(item ? {
    ...item, vehicle_id: String(item.vehicle_id), issued_date: item.issued_date || '', balloon_capacity: item.balloon_capacity ?? '', balloon_count: item.balloon_count ?? '',
  } : { vehicle_id: vehicleId ? String(vehicleId) : '', type: 'gaz_ballon', title: '', issued_date: '', next_date: '', balloon_capacity: '', balloon_count: '', balloon_made: '', note: '' });
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const save = async () => {
    if (!f.vehicle_id) throw `${t('e_required')}: ${t('vehicle')}`;
    const cap = parseNum(f.balloon_capacity), cnt = parseNum(f.balloon_count);
    if (Number.isNaN(cap) || Number.isNaN(cnt)) throw t('e_number');
    const body = { vehicle_id: Number(f.vehicle_id), type: f.type, title: f.title || t('doc_' + f.type), issued_date: f.issued_date || null, next_date: f.next_date,
      balloon_capacity: cap, balloon_count: cnt, balloon_made: f.balloon_made, note: f.note };
    if (item) await put(`/api/docs/${item.id}`, body); else await post('/api/docs', body);
    onSaved();
  };
  return (
    <FormModal title={item ? t('edit') : t('new_doc')} onClose={onClose} onSubmit={save}>
      <Field label={t('vehicle')}><VehicleSelect vehicles={meta.vehicles} value={f.vehicle_id} onChange={set('vehicle_id')} required /></Field>
      <div className="grid2">
        <Field label={t('doc_type')}><Select value={f.type} onChange={set('type')} options={DOC_TYPES.map((d) => ({ value: d, label: t('doc_' + d) }))} /></Field>
        <Field label={t('title')}><Input value={f.title} onChange={set('title')} placeholder={t('doc_' + f.type)} /></Field>
        <Field label={t('issued')}><Input type="date" value={f.issued_date} onChange={set('issued_date')} /></Field>
        <Field label={t('next_date')}><Input type="date" value={f.next_date} onChange={set('next_date')} required /></Field>
        {f.type === 'gaz_ballon' && <>
          <Field label={t('balloon_capacity')}><NumInput value={f.balloon_capacity} onChange={set('balloon_capacity')} /></Field>
          <Field label={t('balloon_count')}><NumInput value={f.balloon_count} onChange={set('balloon_count')} /></Field>
          <Field label={t('balloon_made')}><Input value={f.balloon_made} onChange={set('balloon_made')} placeholder="09.2012" /></Field>
        </>}
      </div>
      <Field label={t('note')}><Input value={f.note} onChange={set('note')} /></Field>
    </FormModal>
  );
}

export default function Docs() {
  const app = useApp();
  const { t, meta, isAdmin } = app;
  const toast = useToast();
  const confirm = useConfirm();
  const [type, setType] = useState('');
  const [modal, setModal] = useState(null);
  const st = useLoad(() => get('/api/docs'), []);
  const warn = Number(meta.settings.warn_doc_days) || 30;
  const saved = () => { setModal(null); st.reload(); app.refresh(); toast(t('saved')); };
  const remove = async (d) => {
    if (!confirm()) return;
    try { await del(`/api/docs/${d.id}`); saved(); } catch (e) { toast(t.err(e), true); }
  };
  const daysTo = (s) => Math.round((new Date(s) - new Date(meta.today)) / 86400000);

  return (
    <>
      <div className="page-head">
        <div className="grow"><h1>{t('docs_title')}</h1></div>
        <div className="actions"><button type="button" className="btn primary" onClick={() => setModal({})}><Icon name="plus" size={18} />{t('new_doc')}</button></div>
      </div>
      <div className="chips">
        <button type="button" className={'chip' + (!type ? ' on' : '')} onClick={() => setType('')}>{t('all')}</button>
        {DOC_TYPES.map((d) => <button key={d} type="button" className={'chip' + (type === d ? ' on' : '')} onClick={() => setType(d)}>{t('doc_' + d)}</button>)}
      </div>
      <Loading state={st}>{(rows) => {
        const list = rows.filter((d) => !type || d.type === type);
        return (
          <div className="table-wrap"><table className="t">
            <thead><tr><th>{t('vehicle')}</th><th>{t('doc_type')}</th><th className="hide-mobile">{t('issued')}</th><th>{t('next_date')}</th><th /><th /></tr></thead>
            <tbody>
              {list.length === 0 && <tr><td colSpan={6} className="empty">{t('nothing')}</td></tr>}
              {list.map((d) => {
                const n = daysTo(d.next_date);
                const cls = n <= 0 ? 'danger' : n <= warn ? 'warn' : 'ok';
                return (
                  <tr key={d.id}>
                    <td><Link to={`/texnikalar/${d.vehicle_id}`} className="strong" style={{ color: 'inherit', textDecoration: 'none' }}>{d.plate}</Link><div className="muted" style={{ fontSize: 12 }}>{d.model}</div></td>
                    <td>{d.title || t('doc_' + d.type)}</td>
                    <td className="hide-mobile">{fmtDate(d.issued_date)}</td>
                    <td className="strong nowrap">{fmtDate(d.next_date)}</td>
                    <td><span className={'tag ' + cls}>{n <= 0 ? t('days_over', { n: -n }) : t('days_left', { n })}</span></td>
                    <td className="act">
                      <button type="button" className="icon-btn" onClick={() => setModal({ item: d })} aria-label={t('edit')}><Icon name="edit" size={18} /></button>
                      {isAdmin && <button type="button" className="icon-btn" onClick={() => remove(d)} aria-label={t('delete')}><Icon name="trash" size={18} /></button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        );
      }}</Loading>
      {modal && <DocModal item={modal.item} onClose={() => setModal(null)} onSaved={saved} />}
    </>
  );
}
