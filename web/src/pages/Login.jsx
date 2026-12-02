import { useState } from 'react';
import { post } from '../api.js';
import { useT, LANGS } from '../i18n.js';
import { Field, Icon, Input } from '../ui.jsx';

export default function Login({ needsSetup, onDone, lang, setLang }) {
  const t = useT();
  const [f, setF] = useState({ username: '', full_name: '', password: '', password2: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (needsSetup && f.password !== f.password2) return setErr(t('e_passwords_mismatch'));
    setBusy(true);
    try {
      if (needsSetup) await post('/api/auth/setup', f);
      else await post('/api/auth/login', { username: f.username, password: f.password });
      await onDone();
    } catch (ex) { setErr(t.err(ex)); }
    setBusy(false);
  };

  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand" style={{ padding: 0 }}>
          <div className="brand-mark"><Icon name="truck" /></div>
          <div><b>{t('app')}</b><span>{t('dept')}</span></div>
          <select className="input" style={{ width: 'auto', marginLeft: 'auto', height: 36 }} value={lang} onChange={(e) => setLang(e.target.value)} aria-label={t('language')}>
            {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
        </div>
        {needsSetup && <p className="muted" style={{ margin: 0 }}>{t('first_setup')}</p>}
        {err && <div className="form-err">{err}</div>}
        <Field label={t('username')}><Input value={f.username} onChange={set('username')} autoComplete="username" required autoFocus /></Field>
        {needsSetup && <Field label={t('full_name')}><Input value={f.full_name} onChange={set('full_name')} required /></Field>}
        <Field label={t('password')}><Input type="password" value={f.password} onChange={set('password')} autoComplete={needsSetup ? 'new-password' : 'current-password'} required /></Field>
        {needsSetup && <Field label={t('password2')}><Input type="password" value={f.password2} onChange={set('password2')} autoComplete="new-password" required /></Field>}
        <button className="btn primary" disabled={busy} style={{ height: 46 }}>{needsSetup ? t('create') : t('login')}</button>
      </form>
    </div>
  );
}
