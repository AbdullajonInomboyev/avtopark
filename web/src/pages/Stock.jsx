import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { get, post, put, del } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtDate, fmtNum, monthStart, monthEnd, parseNum } from '../format.js';
import {
  Check, Field, FormModal, Icon, Input, Loading, NumInput, PeriodPicker, STOCK_CATS, STOCK_UNITS, Select, VehicleSelect,
  useConfirm, useLoad, useToast,
} from '../ui.jsx';

const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

export function ItemModal({ item, onClose, onSaved }) {
  const { t, isAdmin } = useApp();
  const confirm = useConfirm();
  const toast = useToast();
  const [f, setF] = useState(item ? { ...item, min_qty: item.min_qty || '', archived: !!item.archived }
    : { name: '', category: 'zapchast', unit: 'dona', code: '', min_qty: '', notes: '', archived: false });
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const save = async () => {
    const mq = parseNum(f.min_qty);
    if (Number.isNaN(mq)) throw `${t('e_number')}: ${t('min_qty')}`;
    const body = { name: f.name, category: f.category, unit: f.unit, code: f.code, min_qty: mq, notes: f.notes, archived: f.archived };
    if (item) await put(`/api/stock/items/${item.id}`, body); else await post('/api/stock/items', body);
    onSaved();
  };
  const remove = async () => {
    if (!confirm()) return;
    await del(`/api/stock/items/${item.id}`);
    onSaved();
  };
  return (
    <FormModal title={item ? t('edit_item') : t('new_item')} onClose={onClose} onSubmit={save}
      extraLeft={item && isAdmin ? <button type="button" className="btn ghost danger" onClick={() => remove().catch((e) => toast(t.err(e), true))}><Icon name="trash" size={18} />{t('delete')}</button> : null}>
      <Field label={t('item_name')}><Input value={f.name} onChange={set('name')} required autoFocus placeholder="Moy 10W-40, akkumulyator 190A…" /></Field>
      <div className="grid2">
        <Field label={t('category')}><Select value={f.category} onChange={set('category')} options={STOCK_CATS.map((c) => ({ value: c, label: t('cat_' + c) }))} /></Field>
        <Field label={t('unit')}><Select value={f.unit} onChange={set('unit')} options={STOCK_UNITS.map((u) => ({ value: u, label: t('u_' + u) }))} /></Field>
        <Field label={t('item_code')}><Input value={f.code} onChange={set('code')} /></Field>
        <Field label={t('min_qty')} hint={t('min_qty_hint')}><NumInput value={f.min_qty} onChange={set('min_qty')} /></Field>
      </div>
      <Field label={t('notes')}><Input value={f.notes} onChange={set('notes')} /></Field>
      {item && <Check checked={f.archived} onChange={set('archived')} label={t('archived')} />}
    </FormModal>
  );
}

const emptyLine = () => ({ key: Math.random(), name: '', item_id: '', category: 'zapchast', unit: 'dona', qty: '', price: '', serial: '' });

export function StockDocModal({ kind, vehicleId, onClose, onSaved }) {
  const { t, meta } = useApp();
  const isIn = kind === 'in';
  const items = useLoad(() => get('/api/stock/items'), []);
  const [f, setF] = useState({ date: meta.today, number: '', partner: '', vehicle_id: vehicleId ? String(vehicleId) : '', service_part: '', odometer: '', note: '' });
  const [lines, setLines] = useState([emptyLine()]);
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const list = items.data || [];
  const byName = useMemo(() => new Map(list.map((i) => [norm(i.name), i])), [list]);
  const byId = useMemo(() => new Map(list.map((i) => [String(i.id), i])), [list]);
  const parts = [...new Set(meta.rules.map((r) => r.part))];
  // Chiqimda mahsulotga qarab servis qismi o'zi tanlanadi (moy -> Motor moyi, shina -> Shina...), foydalanuvchi o'zgartirishi mumkin
  const [partTouched, setPartTouched] = useState(false);
  const guessPart = (it) => {
    if (!it) return '';
    const n = norm(it.name);
    const find = (re) => parts.find((p) => re.test(norm(p))) || '';
    if (/antifri|антифри|tosol|тосол/.test(n)) return find(/antifri/);
    if (it.category === 'akkumulyator' || /akkum|аккум/.test(n)) return find(/akkum/);
    if (it.category === 'shina' || /shina|шина|pokrishka|покрышка/.test(n)) return find(/^shina$/);
    if (it.category === 'moy' || /moy|мой|масло/.test(n)) return find(/motor moy/);
    return '';
  };
  const suggested = !isIn ? lines.map((l) => guessPart(byId.get(l.item_id))).find(Boolean) || '' : '';
  useEffect(() => {
    if (!partTouched && f.vehicle_id) setF((s) => (s.service_part === suggested ? s : { ...s, service_part: suggested }));
  }, [suggested, partTouched, f.vehicle_id]);

  // Texnika tanlanganda km maydoniga uning joriy spidometr ko'rsatkichi qo'yiladi (o'zgartirish mumkin)
  const [odoTouched, setOdoTouched] = useState(false);
  useEffect(() => {
    if (isIn || !f.vehicle_id || odoTouched) return;
    let live = true;
    get(`/api/vehicles/${f.vehicle_id}`).then((d) => { if (live) setF((s) => ({ ...s, odometer: d.odometer ? String(Math.round(d.odometer)) : '' })); }).catch(() => {});
    return () => { live = false; };
  }, [f.vehicle_id, isIn, odoTouched]);

  const setLine = (i, patch) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const onName = (i, name) => {
    const it = byName.get(norm(name));
    setLine(i, it ? { name, item_id: String(it.id), category: it.category, unit: it.unit, price: lines[i].price || (it.avg_price ? String(Math.round(it.avg_price)) : '') } : { name, item_id: '' });
  };
  const total = lines.reduce((a, l) => {
    const q = parseNum(l.qty), p = isIn ? parseNum(l.price) : byId.get(l.item_id)?.avg_price;
    return a + (Number.isFinite(q) && Number.isFinite(p) ? q * p : 0);
  }, 0);

  const save = async () => {
    const used = lines.filter((l) => l.name.trim() || l.item_id || l.qty);
    if (!used.length) throw t('e_no_lines');
    const odo = !isIn && f.vehicle_id ? parseNum(f.odometer) : null;
    if (Number.isNaN(odo) || (odo != null && odo < 0)) throw `${t('e_number')}: ${t('km_at_issue')}`;
    const body = {
      kind, date: f.date, number: f.number, partner: f.partner, note: f.note,
      vehicle_id: !isIn && f.vehicle_id ? Number(f.vehicle_id) : null,
      service_part: !isIn && f.vehicle_id ? f.service_part : '',
      odometer: odo,
      lines: used.map((l) => {
        const q = parseNum(l.qty);
        if (q === null || Number.isNaN(q) || q <= 0) throw `${t('e_number')}: ${t('qty')}`;
        const p = parseNum(l.price);
        if (Number.isNaN(p)) throw `${t('e_number')}: ${t('price')}`;
        if (!l.item_id && !(isIn && l.name.trim())) throw t('e_item');
        return {
          item_id: l.item_id ? Number(l.item_id) : null,
          new_item: !l.item_id ? { name: l.name.trim(), category: l.category, unit: l.unit } : undefined,
          qty: q, price: isIn ? p : null, serial: l.serial,
        };
      }),
    };
    await post('/api/stock/docs', body);
    onSaved();
  };

  const outOptions = list.filter((i) => i.qty > 0).map((i) => ({ value: String(i.id), label: `${i.name} — ${fmtNum(i.qty, 2)} ${t('u_' + i.unit)}` }));

  return (
    <FormModal wide title={isIn ? t('stock_in_title') : t('stock_out_title')} onClose={onClose} onSubmit={save}>
      <div className="grid3">
        <Field label={t('date')}><Input type="date" value={f.date} onChange={set('date')} required /></Field>
        <Field label={t('doc_number')}><Input value={f.number} onChange={set('number')} /></Field>
        <Field label={isIn ? t('supplier') : t('receiver')}><Input value={f.partner} onChange={set('partner')} /></Field>
        {!isIn && <Field label={t('vehicle_opt')}><VehicleSelect vehicles={meta.vehicles} value={f.vehicle_id} onChange={(v) => { setOdoTouched(false); set('vehicle_id')(v); }} /></Field>}
        {!isIn && f.vehicle_id && (
          <Field label={t('km_at_issue')} hint={t('km_at_issue_hint')}>
            <NumInput value={f.odometer} onChange={(v) => { setOdoTouched(true); set('odometer')(v); }} />
          </Field>
        )}
        {!isIn && f.vehicle_id && (
          <Field label={t('service_part_opt')} hint={t('service_part_hint')}>
            <Select value={f.service_part} onChange={(x) => { setPartTouched(true); set('service_part')(x); }} placeholder={t('no')} options={parts.map((p) => ({ value: p, label: p }))} />
          </Field>
        )}
      </div>

      <datalist id="stock-names">{list.map((i) => <option key={i.id} value={i.name} />)}</datalist>
      <div className="lines">
        <div className="line line-head">
          <span>{t('stock_item')}</span><span>{t('qty')}</span><span>{isIn ? t('price') : t('avg_price')}</span><span>{t('serial')}</span><span />
        </div>
        {lines.map((l, i) => {
          const it = byId.get(l.item_id);
          return (
            <div key={l.key} className="line">
              <div className="line-item">
                {isIn ? (
                  <input className="input" list="stock-names" value={l.name} onChange={(e) => onName(i, e.target.value)} placeholder={t('type_to_search')} aria-label={t('stock_item')} />
                ) : (
                  <Select value={l.item_id} onChange={(v) => setLine(i, { item_id: v })} placeholder={t('choose')} options={outOptions} aria-label={t('stock_item')} />
                )}
                {isIn && l.name.trim() && !l.item_id && (
                  <div className="line-new">
                    <small className="muted">{t('item_new_hint')}</small>
                    <select className="input sm" value={l.category} onChange={(e) => setLine(i, { category: e.target.value })} aria-label={t('category')}>
                      {STOCK_CATS.map((c) => <option key={c} value={c}>{t('cat_' + c)}</option>)}
                    </select>
                    <select className="input sm" value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })} aria-label={t('unit')}>
                      {STOCK_UNITS.map((u) => <option key={u} value={u}>{t('u_' + u)}</option>)}
                    </select>
                  </div>
                )}
                {!isIn && it && <small className="muted">{t('available', { n: `${fmtNum(it.qty, 2)} ${t('u_' + it.unit)}` })}</small>}
              </div>
              <NumInput value={l.qty} onChange={(v) => setLine(i, { qty: v })} aria-label={t('qty')} placeholder={it ? t('u_' + it.unit) : isIn && l.name ? t('u_' + l.unit) : t('qty')} />
              {isIn ? <NumInput value={l.price} onChange={(v) => setLine(i, { price: v })} aria-label={t('price')} placeholder={t('price')} />
                : <span className="num muted line-price">{it ? fmtNum(it.avg_price, 0) : ''}</span>}
              <Input value={l.serial} onChange={(v) => setLine(i, { serial: v })} aria-label={t('serial')} placeholder={t('serial')} />
              <button type="button" className="icon-btn" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, k) => k !== i) : [emptyLine()]))} aria-label={t('delete')}><Icon name="x" size={18} /></button>
            </div>
          );
        })}
        <div className="toolbar" style={{ justifyContent: 'space-between' }}>
          <button type="button" className="btn sm" onClick={() => setLines((ls) => [...ls, emptyLine()])}>{t('add_line')}</button>
          <span>{t('lines_total')}: <b>{fmtNum(total, 0)} so'm</b></span>
        </div>
      </div>
      <Field label={t('note')}><Input value={f.note} onChange={set('note')} /></Field>
    </FormModal>
  );
}

function BalanceTab({ onJournal, reloadKey, onEdit, onNew }) {
  const { t } = useApp();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [low, setLow] = useState(false);
  const [arch, setArch] = useState(false);
  const st = useLoad(() => get(`/api/stock/items${arch ? '?archived=1' : ''}`), [arch, reloadKey]);
  return (
    <>
      <div className="toolbar">
        <label className="search"><Icon name="search" size={16} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('item_name')} aria-label={t('search')} /></label>
        <div className="chips">
          <button type="button" className={'chip' + (!cat ? ' on' : '')} onClick={() => setCat('')}>{t('all')}</button>
          {STOCK_CATS.map((c) => <button key={c} type="button" className={'chip' + (cat === c ? ' on' : '')} onClick={() => setCat(c)}>{t('cat_' + c)}</button>)}
          <button type="button" className={'chip' + (low ? ' on' : '')} onClick={() => setLow(!low)}>{t('low_stock')}</button>
          <button type="button" className={'chip' + (arch ? ' on' : '')} onClick={() => setArch(!arch)}>{t('show_archived')}</button>
        </div>
        <button type="button" className="btn sm" onClick={onNew} style={{ marginLeft: 'auto' }}><Icon name="plus" size={16} />{t('new_item')}</button>
      </div>
      <Loading state={st}>{(rows) => {
        const s = norm(q);
        const list = rows.filter((i) => (!cat || i.category === cat) && (!low || i.low) && (!s || norm(`${i.name} ${i.code}`).includes(s)));
        return (
          <div className="table-wrap"><table className="t">
            <thead><tr>
              <th>{t('item_name')}</th><th className="hide-mobile">{t('category')}</th><th className="num">{t('stock_balance')}</th>
              <th className="num hide-mobile">{t('avg_price')}</th><th className="num">{t('stock_value')}</th><th />
            </tr></thead>
            <tbody>
              {list.length === 0 && <tr><td colSpan={6} className="empty">{t('nothing')}</td></tr>}
              {list.map((i) => (
                <tr key={i.id} className="click" onClick={() => onEdit(i)}>
                  <td><b>{i.name}</b>{i.archived ? <span className="tag gray" style={{ marginLeft: 8 }}>{t('archived')}</span> : null}
                    <div className="muted" style={{ fontSize: 12 }}>{i.code}{i.code ? ' · ' : ''}<span className="only-mobile" style={{ display: 'inline' }}>{t('cat_' + i.category)}</span></div></td>
                  <td className="hide-mobile">{t('cat_' + i.category)}</td>
                  <td className="num strong" style={{ color: i.low ? 'var(--danger)' : undefined }}>{fmtNum(i.qty, 2)} {t('u_' + i.unit)}
                    {i.low && <div style={{ fontSize: 11, fontWeight: 600 }}>{t('low_stock')}</div>}</td>
                  <td className="num hide-mobile">{fmtNum(i.avg_price, 0)}</td>
                  <td className="num">{fmtNum(i.value, 0)}</td>
                  <td className="act"><button type="button" className="btn sm ghost" onClick={(e) => { e.stopPropagation(); onJournal(i); }}>{t('journal_for')}</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        );
      }}</Loading>
    </>
  );
}

function JournalTab({ filter, setFilter, reloadKey, onChanged }) {
  const { t, meta, isAdmin } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [range, setRange] = useState({ from: monthStart(meta.today), to: monthEnd(meta.today) });
  const items = useLoad(() => get('/api/stock/items?archived=1'), [reloadKey]);
  const qs = new URLSearchParams({ from: range.from, to: range.to });
  if (filter.kind) qs.set('kind', filter.kind);
  if (filter.item_id) qs.set('item_id', filter.item_id);
  if (filter.vehicle_id) qs.set('vehicle_id', filter.vehicle_id);
  const st = useLoad(() => get(`/api/stock/docs?${qs}`), [qs.toString(), reloadKey]);
  const remove = async (d) => {
    if (!confirm()) return;
    try { await del(`/api/stock/docs/${d.id}`); toast(t('deleted')); onChanged(); } catch (e) { toast(t.err(e), true); }
  };
  return (
    <>
      <PeriodPicker from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
      <div className="toolbar">
        <div className="chips">
          {[['', 'all'], ['in', 'stock_in'], ['out', 'stock_out']].map(([k, l]) => (
            <button key={k} type="button" className={'chip' + (filter.kind === k ? ' on' : '')} onClick={() => setFilter({ ...filter, kind: k })}>{t(l)}</button>
          ))}
        </div>
        <Select value={filter.item_id} onChange={(v) => setFilter({ ...filter, item_id: v })} placeholder={`${t('stock_item')}: ${t('all')}`} style={{ maxWidth: 260 }}
          options={(items.data || []).map((i) => ({ value: String(i.id), label: i.name }))} aria-label={t('stock_item')} />
        <VehicleSelect vehicles={meta.vehicles} value={filter.vehicle_id} onChange={(v) => setFilter({ ...filter, vehicle_id: v })} allowAll style={{ maxWidth: 240 }} aria-label={t('vehicle')} />
      </div>
      <Loading state={st}>{(docs) => (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>{t('date')}</th><th>{t('category')}</th><th>{t('stock_item')}</th><th className="hide-mobile">{t('details')}</th><th className="num">{t('sum')}</th><th /></tr></thead>
          <tbody>
            {docs.length === 0 && <tr><td colSpan={6} className="empty">{t('nothing')}</td></tr>}
            {docs.map((d) => (
              <tr key={d.id}>
                <td className="nowrap">{fmtDate(d.date)}{d.number && <div className="muted" style={{ fontSize: 12 }}>№ {d.number}</div>}</td>
                <td><span className={'tag ' + (d.kind === 'in' ? 'ok' : 'warn')}>{d.kind === 'in' ? t('stock_in') : t('stock_out')}</span></td>
                <td>
                  {d.lines.map((l) => (
                    <div key={l.id} className="nowrap-sm">{l.name} — <b>{fmtNum(l.qty, 2)} {t('u_' + l.unit)}</b>{l.serial && <span className="muted"> · {l.serial}</span>}</div>
                  ))}
                  <div className="muted only-mobile" style={{ fontSize: 12 }}>{[d.plate, d.partner].filter(Boolean).join(' · ')}</div>
                </td>
                <td className="hide-mobile">
                  {d.vehicle_id && <Link to={`/texnikalar/${d.vehicle_id}`} className="strong">{d.plate}</Link>}
                  {d.odometer != null && <div className="muted" style={{ fontSize: 12 }}>{fmtNum(d.odometer, 0)} km</div>}
                  {d.partner && <div>{d.partner}</div>}
                  {d.note && <div className="muted" style={{ fontSize: 12 }}>{d.note}</div>}
                  {d.service_record_id && <div className="muted" style={{ fontSize: 12 }}>{t('nav_service')} ✓</div>}
                </td>
                <td className="num strong">{fmtNum(d.total, 0)}</td>
                <td className="act">{isAdmin && <button type="button" className="icon-btn" onClick={() => remove(d)} aria-label={t('delete')}><Icon name="trash" size={18} /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}</Loading>
    </>
  );
}

export default function Stock() {
  const app = useApp();
  const { t } = app;
  const toast = useToast();
  const [tab, setTab] = useState('balance');
  const [modal, setModal] = useState(null);
  const [filter, setFilter] = useState({ kind: '', item_id: '', vehicle_id: '' });
  const [reloadKey, setReloadKey] = useState(0);
  const summary = useLoad(() => get('/api/stock/items'), [reloadKey]);
  const changed = () => { setReloadKey((k) => k + 1); app.refresh(); };
  const saved = () => { setModal(null); changed(); toast(t('saved')); };
  const value = (summary.data || []).reduce((a, i) => a + i.value, 0);

  return (
    <>
      <div className="page-head">
        <div className="grow">
          <h1>{t('stock_title')}</h1>
          {summary.data && <div className="sub">{t('stock_sub', { n: summary.data.length, v: fmtNum(value, 0) })}</div>}
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={() => setModal({ k: 'out' })}><Icon name="minus" size={18} />{t('stock_out')}</button>
          <button type="button" className="btn primary" onClick={() => setModal({ k: 'in' })}><Icon name="plus" size={18} />{t('stock_in')}</button>
        </div>
      </div>
      <div className="tabs" role="tablist">
        {[['balance', 'stock_balance'], ['journal', 'stock_journal']].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={'tab' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>{t(l)}</button>
        ))}
      </div>
      {tab === 'balance'
        ? <BalanceTab reloadKey={reloadKey} onNew={() => setModal({ k: 'item' })} onEdit={(item) => setModal({ k: 'item', item })} onJournal={(i) => { setFilter({ kind: '', vehicle_id: '', item_id: String(i.id) }); setTab('journal'); }} />
        : <JournalTab filter={filter} setFilter={setFilter} reloadKey={reloadKey} onChanged={changed} />}
      {modal?.k === 'item' && <ItemModal item={modal.item} onClose={() => setModal(null)} onSaved={saved} />}
      {(modal?.k === 'in' || modal?.k === 'out') && <StockDocModal kind={modal.k} onClose={() => setModal(null)} onSaved={saved} />}
    </>
  );
}
