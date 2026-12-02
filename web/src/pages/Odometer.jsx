import { useEffect, useState } from 'react';
import { get, post } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtNum, parseNum, addDays } from '../format.js';
import { Icon, Loading, useLoad, useToast } from '../ui.jsx';

export default function Odometer() {
  const { t, meta, refresh } = useApp();
  const toast = useToast();
  const [date, setDate] = useState(meta.today);
  const [q, setQ] = useState('');
  const st = useLoad(() => get(`/api/odometer?date=${date}`), [date]);
  const [vals, setVals] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!st.data) return;
    const v = {};
    for (const r of st.data) v[r.id] = { value: r.value ?? '', value2: r.value2 ?? '' };
    setVals(v);
  }, [st.data]);

  const changed = (st.data || []).filter((r) => {
    const v = vals[r.id];
    return v && (String(v.value) !== String(r.value ?? '') || String(v.value2) !== String(r.value2 ?? ''));
  });

  const save = async () => {
    const items = [];
    for (const r of changed) {
      const v = vals[r.id];
      const a = parseNum(v.value), b = parseNum(v.value2);
      if (Number.isNaN(a) || Number.isNaN(b)) return toast(`${t('e_number')}: ${r.plate}`, true);
      const it = { id: r.id };
      if (String(v.value) !== String(r.value ?? '')) it.value = a;
      if (r.fuel2 && String(v.value2) !== String(r.value2 ?? '')) it.value2 = b;
      items.push(it);
    }
    setBusy(true);
    try { await post('/api/odometer', { date, items }); toast(t('saved')); st.reload(); refresh(); } catch (e) { toast(t.err(e), true); }
    setBusy(false);
  };

  const set = (id, k, x) => setVals((s) => ({ ...s, [id]: { ...s[id], [k]: x } }));
  const s = q.trim().toLowerCase().replace(/\s/g, '');

  return (
    <>
      <div className="page-head">
        <div className="grow"><h1>{t('odometer_title')}</h1><div className="sub">{t('odometer_sub')}</div></div>
      </div>
      <div className="toolbar">
        <button type="button" className="icon-btn" onClick={() => setDate(addDays(date, -1))} aria-label="-1"><Icon name="chevL" /></button>
        <input type="date" className="input" style={{ width: 170 }} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label={t('date')} />
        <button type="button" className="icon-btn" onClick={() => setDate(addDays(date, 1))} aria-label="+1"><Icon name="chevR" /></button>
        <label className="search"><Icon name="search" size={16} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search_ph')} aria-label={t('search')} /></label>
        <button type="button" className="btn primary" style={{ marginLeft: 'auto' }} disabled={busy || changed.length === 0} onClick={save}>{t('save')}{changed.length ? ` (${changed.length})` : ''}</button>
      </div>
      <Loading state={st}>{(rows) => (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>{t('vehicle')}</th><th className="num">{t('prev_value')}</th><th>{t('new_value')}</th><th className="num">{t('diff_km')}</th></tr></thead>
          <tbody>
            {rows.filter((r) => !s || (r.plate + r.model).toLowerCase().replace(/\s/g, '').includes(s)).map((r) => {
              const v = vals[r.id] || {};
              const n = parseNum(v.value);
              const diff = n != null && !Number.isNaN(n) ? n - r.prev : null;
              const n2 = parseNum(v.value2);
              const diff2 = n2 != null && !Number.isNaN(n2) ? n2 - r.prev2 : null;
              return (
                <tr key={r.id}>
                  <td><b>{r.plate}</b><div className="muted" style={{ fontSize: 12 }}>{r.model}{r.meter === 'soat' ? ' · m/s' : ''}</div></td>
                  <td className="num muted">{fmtNum(r.prev, 0)}{r.fuel2 && <div style={{ fontSize: 12 }}>{t('fs_' + r.fuel2)}: {fmtNum(r.prev2, 0)}</div>}</td>
                  <td>
                    <input className={'input num-in' + (diff != null && diff < 0 ? ' err' : '')} inputMode="decimal" value={v.value ?? ''} onChange={(e) => set(r.id, 'value', e.target.value)} aria-label={`${r.plate} ${t('new_value')}`} style={{ maxWidth: 160 }} />
                    {r.fuel2 && <input className={'input num-in' + (diff2 != null && diff2 < 0 ? ' err' : '')} inputMode="decimal" value={v.value2 ?? ''} onChange={(e) => set(r.id, 'value2', e.target.value)} placeholder={t('fs_' + r.fuel2)} aria-label={`${r.plate} ${t('value2')}`} style={{ maxWidth: 160, marginTop: 6 }} />}
                  </td>
                  <td className="num">
                    {diff != null && <span className={diff < 0 ? 'danger strong' : 'strong'} title={diff < 0 ? t('less_than_prev') : ''}>{diff > 0 ? '+' : ''}{fmtNum(diff, 0)}</span>}
                    {diff2 != null && <div className={diff2 < 0 ? 'danger' : 'muted'} style={{ fontSize: 12 }}>{diff2 > 0 ? '+' : ''}{fmtNum(diff2, 0)}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      )}</Loading>
      {changed.length > 0 && <button type="button" className="btn primary fab" disabled={busy} onClick={save}>{t('save')} ({changed.length})</button>}
    </>
  );
}
