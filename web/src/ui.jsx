import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useT, unitOf, latinToCyrillic } from './i18n.js';
import { fmtNum, monthStart, monthEnd, addMonths, todayStr } from './format.js';

// ---------------- Ikonkalar ----------------
const P = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  truck: 'M3 6h11v10H3zM14 9h4l3 3v4h-7M7 18.5a1.8 1.8 0 1 0 0-.01M17 18.5a1.8 1.8 0 1 0 0-.01',
  fuel: 'M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M6 9h6M14 8h2a2 2 0 0 1 2 2v6a1.5 1.5 0 0 0 3 0V8l-3-3',
  gauge: 'M12 14l4-4M3.5 16a9 9 0 1 1 17 0M12 14a1 1 0 1 0 0 .01',
  calendar: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4M8 14h3M8 17h6',
  wrench: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z',
  doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  table: 'M3 5h18v14H3zM3 10h18M3 15h18M9 5v14',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M18 6L6 18',
  menu: 'M4 7h16M4 12h16M4 17h16',
  check: 'M5 12l5 5L20 7',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
  chevL: 'M15 6l-6 6 6 6',
  chevR: 'M9 6l6 6-6 6',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9a1 1 0 1 0 0 .01',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  box: 'M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zM3 7.5l9 4.5 9-4.5M12 12v9',
  minus: 'M5 12h14',
};
export function Icon({ name, size = 20, ...rest }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      <path d={P[name]} />
    </svg>
  );
}

// ---------------- Xabarlar ----------------
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [msg, setMsg] = useState(null);
  const timer = useRef();
  const show = useCallback((text, err = false) => {
    clearTimeout(timer.current);
    setMsg({ text, err });
    timer.current = setTimeout(() => setMsg(null), err ? 5000 : 2500);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && <div className={'toast' + (msg.err ? ' err' : '')} role="status">{msg.text}</div>}
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

// ---------------- Ma'lumot yuklash ----------------
export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    fn().then((data) => alive && setState({ data, error: null, loading: false }),
      (error) => alive && setState({ data: null, error, loading: false }));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { ...state, reload: () => setN((x) => x + 1) };
}

export function Loading({ state, children }) {
  const t = useT();
  if (state.error) return <div className="card form-err">{t.err(state.error)}</div>;
  if (state.data === null) return <div className="spinner" aria-label={t('loading')} />;
  return children(state.data);
}

// ---------------- Modal ----------------
export function Modal({ title, onClose, children, footer, wide }) {
  const t = useT();
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('close')}><Icon name="x" /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/// Forma oynasi: saqlashda xatoni ko'rsatadi.
export function FormModal({ title, onClose, onSubmit, children, wide, extraLeft, submitLabel, extraButtons }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e, mode) => {
    e?.preventDefault();
    setBusy(true); setErr('');
    try { await onSubmit(mode); } catch (ex) { setErr(typeof ex === 'string' ? ex : t.err(ex)); }
    setBusy(false);
  };
  return (
    <Modal title={title} onClose={onClose} wide={wide} footer={
      <>
        {extraLeft && <div className="left">{extraLeft}</div>}
        <button type="button" className="btn" onClick={onClose}>{t('cancel')}</button>
        {extraButtons?.(submit, busy)}
        <button type="submit" form="modal-form" className="btn primary" disabled={busy}>{submitLabel || t('save')}</button>
      </>
    }>
      <form id="modal-form" onSubmit={submit} style={{ display: 'contents' }}>
        {err && <div className="form-err">{err}</div>}
        {children}
      </form>
    </Modal>
  );
}

export function useConfirm() {
  const t = useT();
  return (text) => window.confirm(text || t('confirm_delete'));
}

// ---------------- Maydonlar ----------------
export function Field({ label, hint, children, className }) {
  return (
    <label className={'field ' + (className || '')}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Input({ value, onChange, ...rest }) {
  return <input className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest} />;
}

export function NumInput({ value, onChange, ...rest }) {
  return <input className="input num-in" inputMode="decimal" value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest} />;
}

export function Select({ value, onChange, options, placeholder, ...rest }) {
  return (
    <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Check({ checked, onChange, label }) {
  return (
    <label className="check">
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function VehicleSelect({ vehicles, value, onChange, allowAll, ...rest }) {
  const t = useT();
  const list = vehicles.filter((v) => !v.archived || String(v.id) === String(value));
  return (
    <Select value={value} onChange={onChange} placeholder={allowAll ? t('all') : t('choose')} {...rest}
      options={list.map((v) => ({ value: String(v.id), label: `${v.plate} · ${v.model}` }))} />
  );
}

export const FUELS = ['benzin', 'metan', 'propan', 'dizel', 'elektr'];
export const GROUPS = ['yukli', 'yengil', 'maxsus', 'moto'];
export const DOC_TYPES = ['gaz_ballon', 'sugurta', 'texosmotr', 'boshqa'];
export const STOCK_CATS = ['zapchast', 'akkumulyator', 'moy', 'shina', 'boshqa'];
export const STOCK_UNITS = ['dona', 'litr', 'kg', 'komplekt', 'metr', 'juft'];

export function Amount({ v, fuel, digits = 1 }) {
  const t = useT();
  if (v === null || v === undefined) return null;
  return <span className="nowrap">{fmtNum(v, digits)} {t(unitOf(fuel))}</span>;
}

// ---------------- Davr tanlash ----------------
export function PeriodPicker({ from, to, onChange }) {
  const t = useT();
  const today = todayStr();
  const presets = [
    { k: 'this_month', f: monthStart(today), t: monthEnd(today) },
    { k: 'last_month', f: addMonths(today, -1), t: monthEnd(addMonths(today, -1)) },
  ];
  const shift = (k) => {
    const f = addMonths(from, k);
    onChange(f, monthEnd(f));
  };
  return (
    <div className="toolbar">
      <button type="button" className="icon-btn" onClick={() => shift(-1)} aria-label="-1"><Icon name="chevL" /></button>
      <input type="date" className="input" style={{ width: 160 }} value={from} onChange={(e) => e.target.value && onChange(e.target.value, to < e.target.value ? e.target.value : to)} aria-label={t('from')} />
      <span className="muted">—</span>
      <input type="date" className="input" style={{ width: 160 }} value={to} onChange={(e) => e.target.value && onChange(from > e.target.value ? e.target.value : from, e.target.value)} aria-label={t('to')} />
      <button type="button" className="icon-btn" onClick={() => shift(1)} aria-label="+1"><Icon name="chevR" /></button>
      {presets.map((p) => (
        <button key={p.k} type="button" className={'chip' + (from === p.f && to === p.t ? ' on' : '')} onClick={() => onChange(p.f, p.t)}>{t(p.k)}</button>
      ))}
    </div>
  );
}

// ---------------- Eslatma matni ----------------
export const statusClass = { overdue: 'danger', soon: 'warn', ok: 'ok' };
export const statusColor = { overdue: 'var(--danger)', soon: 'var(--warn)', ok: 'var(--ok)' };

export function reminderLeft(t, r) {
  const parts = [];
  if (r.remainingKm != null) parts.push(r.remainingKm >= 0 ? t('km_left', { n: fmtNum(r.remainingKm, 0) }) : t('km_over', { n: fmtNum(-r.remainingKm, 0) }));
  if (r.remainingDays != null && (r.isDoc || r.remainingKm == null || r.remainingDays <= 60)) {
    parts.push(r.remainingDays === 0 ? t('today_due') : r.remainingDays > 0 ? t('days_left', { n: r.remainingDays }) : t('days_over', { n: -r.remainingDays }));
  }
  return parts.join(' · ');
}

export function reminderTitle(t, r) {
  let s = r.isDoc ? (r.title && r.title !== r.docType ? r.title : t('doc_' + r.docType)) : r.title;
  if (!r.isDoc && r.qty) s += ` · ${t('pcs_n', { n: r.qty })}${r.installedOdo != null ? ` (${t('installed_at', { n: fmtNum(r.installedOdo, 0) })})` : ''}`;
  return t.lang === 'uzc' && /[A-Za-z]/.test(s) ? latinToCyrillic(s) : s;
}

export function Progress({ value, color, big }) {
  return (
    <div className={'progress' + (big ? ' big' : '')}>
      <div style={{ width: `${Math.round(Math.max(0.03, Math.min(1, value)) * 100)}%`, background: color }} />
    </div>
  );
}

export function useIsMobile() {
  const q = '(max-width: 860px)';
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const h = () => setM(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, []);
  return m;
}

// Yoqilg'i turlari bo'yicha bo'limlar (metan, dizel birinchi).
const FUEL_ORDER = ['metan', 'dizel', 'propan', 'benzin', 'elektr'];
export function fuelTabsOf(vehicles) {
  const set = new Set();
  for (const v of vehicles) { if (v.archived) continue; set.add(v.fuel1); if (v.fuel2) set.add(v.fuel2); }
  return FUEL_ORDER.filter((f) => set.has(f));
}
export function FuelTabs({ fuels, value, onChange, counts }) {
  const t = useT();
  if (fuels.length < 2) return null;
  return (
    <div className="tabs fuel-tabs" role="tablist">
      {fuels.map((f) => (
        <button key={f} type="button" role="tab" aria-selected={value === f} className={'tab' + (value === f ? ' on' : '')} onClick={() => onChange(f)}>
          {t('fs_' + f)}{counts && counts[f] != null ? <span className="tab-count">{counts[f]}</span> : null}
        </button>
      ))}
    </div>
  );
}
