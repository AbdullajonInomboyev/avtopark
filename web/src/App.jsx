import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { BrowserRouter, NavLink, Route, Routes, useLocation, useNavigate, Navigate } from 'react-router-dom';
import { get, post, put, setUnauthorizedHandler, setApiSection } from './api.js';
import { I18n, makeT, LANGS, useT } from './i18n.js';
import { Icon, ToastProvider } from './ui.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Vehicles from './pages/Vehicles.jsx';
import VehicleDetail from './pages/VehicleDetail.jsx';
import Odometer from './pages/Odometer.jsx';
import Month from './pages/Month.jsx';
import Service from './pages/Service.jsx';
import Docs from './pages/Docs.jsx';
import Reports from './pages/Reports.jsx';
import Settings from './pages/Settings.jsx';
import Stock from './pages/Stock.jsx';

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

const NAV = [
  ['/', 'home', 'nav_home'],
  ['/texnikalar', 'truck', 'nav_vehicles'],
  ['/spidometr', 'gauge', 'nav_odometer'],
  ['/oy-yakuni', 'calendar', 'nav_month'],
  ['/servis', 'wrench', 'nav_service'],
  ['/hujjatlar', 'doc', 'nav_docs'],
  ['/ombor', 'box', 'nav_stock'],
  ['/hisobotlar', 'table', 'nav_reports'],
  ['/sozlamalar', 'gear', 'nav_settings'],
];
const BOTTOM = ['/', '/texnikalar', '/servis', '/ombor', '/hisobotlar'];

// Faol bo'limlar. Tabiiy gaz bo'limi hozircha yashirilgan (ma'lumotlari serverda saqlanib qoladi);
// qayta yoqish uchun ro'yxatga 'tabiiy' ni qo'shish kifoya.
export const SECTIONS = ['sug'];
const sectionsOf = (u) => (u?.section && SECTIONS.includes(u.section) ? [u.section] : SECTIONS);

/// Kirgandan keyin bo'lim tanlash: tabiiy gaz yoki suyuq gaz
function SectionPicker({ allowed, onPick, onLogout }) {
  const t = useT();
  const [counts, setCounts] = useState({});
  useEffect(() => { get('/api/sections').then((r) => setCounts(Object.fromEntries(r.map((x) => [x.key, x.vehicles])))).catch(() => {}); }, []);
  return (
    <div className="auth-wrap">
      <div className="section-pick">
        <div className="brand"><div className="brand-mark"><Icon name="truck" /></div><div><b>{t('app')}</b><span>{t('dept')}</span></div></div>
        <h1>{t('choose_section')}</h1>
        <div className="section-cards">
          {allowed.map((k) => (
            <button key={k} type="button" className={'section-card ' + k} onClick={() => onPick(k)}>
              <span className="section-icon"><Icon name={k === 'sug' ? 'fuel' : 'gauge'} size={26} /></span>
              <b>{t('sec_' + k)}</b>
              <span className="muted">{t('sec_' + k + '_sub')}</span>
              {counts[k] != null && <span className="section-count">{t('kpi_vehicles')}: {counts[k]}</span>}
            </button>
          ))}
        </div>
        <button type="button" className="btn ghost" onClick={onLogout}><Icon name="logout" />{t('logout')}</button>
      </div>
    </div>
  );
}

function SectionSwitch() {
  const app = useApp();
  const t = app.t;
  const nav = useNavigate();
  if (app.sections.length < 2) return <div className="section-switch single"><span className={'on ' + app.section}>{t('sec_' + app.section)}</span></div>;
  return (
    <div className="section-switch" role="group" aria-label={t('switch_section')}>
      {app.sections.map((k) => (
        <button key={k} type="button" className={app.section === k ? 'on ' + k : ''} aria-pressed={app.section === k}
          onClick={() => { if (k !== app.section) { app.setSection(k); nav('/'); } }}>{t('sec_' + k)}</button>
      ))}
    </div>
  );
}

function Shell() {
  const app = useApp();
  const t = app.t;
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [loc.pathname]);
  const current = NAV.find(([p]) => (p === '/' ? loc.pathname === '/' : loc.pathname.startsWith(p)));
  const badge = { '/servis': app.counts.serviceOverdue, '/hujjatlar': app.counts.docOverdue, '/ombor': app.meta.stockLow };

  return (
    <div className="layout">
      <div className="mobile-top">
        <button type="button" className="icon-btn" onClick={() => setOpen(true)} aria-label={t('menu')}><Icon name="menu" /></button>
        <b>{current ? t(current[2]) : t('app')}</b>
        <span className={'sec-tag ' + app.section}>{app.section === 'sug' ? 'SUG' : t('sec_tabiiy')}</span>
      </div>
      <nav className={'side' + (open ? ' open' : '')} aria-label={t('menu')} onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
        <div className="brand">
          <div className="brand-mark"><Icon name="truck" /></div>
          <div><b>{t('app')}</b><span>{t('dept')}</span></div>
        </div>
        <SectionSwitch />
        {NAV.map(([p, icon, key]) => (
          <NavLink key={p} to={p} end={p === '/'} className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}>
            <Icon name={icon} />{t(key)}
            {badge[p] > 0 && <span className="nav-badge">{badge[p]}</span>}
          </NavLink>
        ))}
        <div className="side-foot">
          <select className="input" value={app.lang} onChange={(e) => app.setLang(e.target.value)} aria-label={t('language')}>
            {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
          <div className="side-user">
            <b>{app.user.full_name}</b>
            <div className="muted">{t('role_' + app.user.role)}</div>
          </div>
          <button type="button" className="btn ghost" onClick={app.logout} style={{ justifyContent: 'flex-start' }}><Icon name="logout" />{t('logout')}</button>
        </div>
      </nav>
      <main className="main">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/texnikalar" element={<Vehicles />} />
          <Route path="/texnikalar/:id" element={<VehicleDetail />} />
          <Route path="/yoqilgi" element={<Navigate to="/texnikalar" replace />} />
          <Route path="/spidometr" element={<Odometer />} />
          <Route path="/oy-yakuni" element={<Month />} />
          <Route path="/servis" element={<Service />} />
          <Route path="/hujjatlar" element={<Docs />} />
          <Route path="/ombor" element={<Stock />} />
          <Route path="/hisobotlar" element={<Reports />} />
          <Route path="/sozlamalar" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <nav className="bottom-nav" aria-label={t('menu')}>
        {BOTTOM.map((p) => {
          const [, icon, key] = NAV.find((n) => n[0] === p);
          return <NavLink key={p} to={p} end={p === '/'} className={({ isActive }) => (isActive ? 'active' : '')}><Icon name={icon} size={22} />{t(key)}</NavLink>;
        })}
      </nav>
    </div>
  );
}

export default function App() {
  const [auth, setAuth] = useState(null); // {needsSetup, user, lang}
  const [lang, setLangState] = useState(() => { try { return localStorage.getItem('lang') || 'uz'; } catch { return 'uz'; } });
  const [meta, setMeta] = useState(null);
  const [counts, setCounts] = useState({ serviceOverdue: 0, docOverdue: 0 });
  const [section, setSectionState] = useState(() => { try { return localStorage.getItem('section') || ''; } catch { return ''; } });
  const t = useMemo(() => makeT(lang), [lang]);

  const loadAuth = useCallback(() => get('/api/auth/state').then((s) => {
    setAuth(s);
    if (s.lang) setLangState(s.lang);
  }).catch(() => setAuth({ error: true })), []);

  const loadMeta = useCallback(async () => {
    const m = await get('/api/meta');
    setMeta(m);
    return m;
  }, []);

  useEffect(() => { loadAuth(); }, [loadAuth]);
  useEffect(() => { setUnauthorizedHandler(() => setAuth((a) => ({ ...a, user: null }))); }, []);
  // Bo'lim: foydalanuvchiga biriktirilgan bo'lsa o'sha, aks holda saqlangani (yo'q bo'lsa tanlash oynasi)
  const allowed = sectionsOf(auth?.user);
  const activeSection = auth?.user ? (allowed.includes(section) ? section : allowed.length === 1 ? allowed[0] : '') : '';
  setApiSection(activeSection);
  const setSection = useCallback((k) => {
    setMeta(null);
    setSectionState(k);
    try { localStorage.setItem('section', k); } catch { /* */ }
  }, []);
  useEffect(() => { if (auth?.user && activeSection) loadMeta().catch(() => {}); }, [auth?.user, activeSection, loadMeta]);
  useEffect(() => { document.documentElement.lang = lang === 'ru' ? 'ru' : 'uz'; }, [lang]);

  const refresh = useCallback(() => {
    loadMeta().catch(() => {});
    get('/api/reminders').then((rs) => setCounts({
      serviceOverdue: rs.filter((r) => r.status === 'overdue' && !r.isDoc).length,
      docOverdue: rs.filter((r) => r.status === 'overdue' && r.isDoc).length,
    })).catch(() => {});
  }, [loadMeta]);
  useEffect(() => { if (auth?.user && activeSection) refresh(); }, [auth?.user, activeSection, refresh]);

  const setLang = (l) => {
    setLangState(l);
    try { localStorage.setItem('lang', l); } catch { /* */ }
    put('/api/settings/lang', { lang: l }).catch(() => {});
  };
  const logout = async () => {
    await post('/api/auth/logout').catch(() => {});
    setAuth((a) => ({ ...a, user: null })); setMeta(null);
    // Keyingi kirishda bo'lim yana so'raladi
    setSectionState(''); try { localStorage.removeItem('section'); } catch { /* */ }
  };

  if (!auth) return <div className="spinner" />;
  if (auth.error) return <div className="auth-wrap"><div className="auth-card form-err">{t('e_network')}</div></div>;

  return (
    <I18n.Provider value={t}>
      <ToastProvider>
        {!auth.user ? (
          <Login needsSetup={auth.needsSetup} onDone={loadAuth} lang={lang} setLang={setLang} />
        ) : !activeSection ? (
          <SectionPicker allowed={allowed} onPick={setSection} onLogout={logout} />
        ) : !meta ? (
          <div className="spinner" />
        ) : (
          <AppCtx.Provider value={{ user: auth.user, isAdmin: auth.user.role === 'admin', meta, refresh, t, lang, setLang, logout, counts, section: activeSection, sections: allowed, setSection }}>
            <BrowserRouter><Shell /></BrowserRouter>
          </AppCtx.Provider>
        )}
      </ToastProvider>
    </I18n.Provider>
  );
}
