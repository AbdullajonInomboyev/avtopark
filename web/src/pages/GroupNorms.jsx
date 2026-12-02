import { useEffect, useState } from 'react';
import { get, put } from '../api.js';
import { useApp } from '../App.jsx';
import { fmtNum } from '../format.js';
import { GROUPS, Loading, Modal, fuelTabsOf, useLoad, useToast } from '../ui.jsx';

/// Guruh (yengil, yuk, maxsus, moto) va yoqilg'i bo'yicha me'yorlar jadvali.
export function GroupNormsEditor({ onSaved }) {
  const { t, meta, isAdmin } = useApp();
  const toast = useToast();
  const st = useLoad(() => get('/api/group-norms'), []);
  const fuels = fuelTabsOf(meta.vehicles);
  const groups = GROUPS.filter((g) => meta.vehicles.some((v) => v.grp === g && !v.archived));
  const [vals, setVals] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!st.data) return;
    const o = {};
    for (const n of st.data) o[`${n.grp}|${n.fuel}`] = fmtNum(n.value, 3);
    setVals(o);
  }, [st.data]);
  const save = async () => {
    setBusy(true);
    try {
      const norms = [];
      for (const g of groups) for (const f of fuels) norms.push({ grp: g, fuel: f, value: vals[`${g}|${f}`] ?? '' });
      await put('/api/group-norms', { norms });
      toast(t('saved')); st.reload(); onSaved?.();
    } catch (e) { toast(t.err(e), true); }
    setBusy(false);
  };
  const counts = (g, f) => meta.vehicles.filter((v) => !v.archived && v.grp === g && (v.fuel1 === f || v.fuel2 === f)).length;
  return (
    <Loading state={st}>{() => (
      <>
        <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>{t('group_norms_hint')}</div>
        <div className="table-wrap"><table className="t">
          <thead><tr><th />{fuels.map((f) => <th key={f}>{t('fs_' + f)}</th>)}</tr></thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g}>
                <td className="strong">{t('group_' + g)}</td>
                {fuels.map((f) => {
                  const n = counts(g, f);
                  return (
                    <td key={f}>{n ? (
                      <>
                        <input className="input num-in" inputMode="decimal" style={{ maxWidth: 100 }} disabled={!isAdmin}
                          value={vals[`${g}|${f}`] ?? ''} onChange={(e) => setVals({ ...vals, [`${g}|${f}`]: e.target.value })}
                          aria-label={`${t('group_' + g)} ${t('fs_' + f)}`} />
                        <span className="norm-src">{n} {t('units_vehicles')}</span>
                      </>
                    ) : <span className="muted">—</span>}</td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table></div>
        {isAdmin && <button type="button" className="btn primary" style={{ marginTop: 12 }} disabled={busy} onClick={save}>{t('save')}</button>}
      </>
    )}</Loading>
  );
}

export function GroupNormsModal({ onClose, onSaved }) {
  const { t } = useApp();
  return <Modal title={t('group_norms')} onClose={onClose} wide><GroupNormsEditor onSaved={() => { onSaved?.(); onClose(); }} /></Modal>;
}
