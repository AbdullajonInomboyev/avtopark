import { useState } from 'react';
import { download, get, post, put, del, ApiError } from '../api.js';
import { useApp, SECTIONS } from '../App.jsx';
import { LANGS } from '../i18n.js';
import { GroupNormsEditor } from './GroupNorms.jsx';
import { fmtDate } from '../format.js';
import { Check, Field, FormModal, Icon, Input, Loading, NumInput, Select, useConfirm, useLoad, useToast } from '../ui.jsx';

function OrgForm() {
  const { t, meta, isAdmin, refresh } = useApp();
  const toast = useToast();
  const keys = ['org_name', 'org_branch', 'org_branch_sug', 'approver', 'city', 'act_number', 'signers', 'warn_km', 'warn_days', 'warn_doc_days'];
  const [f, setF] = useState(() => Object.fromEntries(keys.map((k) => [k, meta.settings[k] ?? ''])));
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await put('/api/settings', f); refresh(); toast(t('saved')); } catch (ex) { toast(t.err(ex), true); }
    setBusy(false);
  };
  return (
    <form className="card" onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2>{t('org')}</h2>
      <fieldset disabled={!isAdmin} style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="grid2">
          <Field label={t('org_name')}><Input value={f.org_name} onChange={set('org_name')} /></Field>
          <Field label={t('org_branch')}><Input value={f.org_branch} onChange={set('org_branch')} /></Field>
          <Field label={t('org_branch_sug')}><Input value={f.org_branch_sug} onChange={set('org_branch_sug')} /></Field>
          <Field label={t('approver')}><Input value={f.approver} onChange={set('approver')} /></Field>
          <Field label={t('city')}><Input value={f.city} onChange={set('city')} /></Field>
          <Field label={t('act_number')}><Input value={f.act_number} onChange={set('act_number')} /></Field>
        </div>
        <Field label={t('signers')}><textarea className="input" rows={5} value={f.signers} onChange={(e) => set('signers')(e.target.value)} /></Field>
        <h2 style={{ marginTop: 8 }}>{t('thresholds')}</h2>
        <div className="grid3">
          <Field label={t('warn_km')}><NumInput value={f.warn_km} onChange={set('warn_km')} /></Field>
          <Field label={t('warn_days')}><NumInput value={f.warn_days} onChange={set('warn_days')} /></Field>
          <Field label={t('warn_doc_days')}><NumInput value={f.warn_doc_days} onChange={set('warn_doc_days')} /></Field>
        </div>
      </fieldset>
      {isAdmin ? <div><button className="btn primary" disabled={busy}>{t('save')}</button></div> : <span className="muted">{t('admin_only')}</span>}
    </form>
  );
}

function UserModal({ item, onClose, onSaved }) {
  const { t } = useApp();
  const [f, setF] = useState(item ? { ...item, password: '', active: !!item.active, section: item.section || '' } : { username: '', full_name: '', password: '', role: 'operator', active: true, section: '' });
  const set = (k) => (v) => setF((s) => ({ ...s, [k]: v }));
  const save = async () => {
    if (item) await put(`/api/users/${item.id}`, { full_name: f.full_name, role: f.role, active: f.active, section: f.section, password: f.password || undefined });
    else await post('/api/users', f);
    onSaved();
  };
  return (
    <FormModal title={item ? t('edit') : t('new_user')} onClose={onClose} onSubmit={save}>
      <div className="grid2">
        <Field label={t('username')}><Input value={f.username} onChange={set('username')} required disabled={!!item} autoComplete="off" /></Field>
        <Field label={t('full_name')}><Input value={f.full_name} onChange={set('full_name')} required /></Field>
        <Field label={t('password')} hint={item ? t('password_keep') : undefined}><Input type="password" value={f.password} onChange={set('password')} required={!item} autoComplete="new-password" /></Field>
        <Field label={t('role')} hint={t('role_hint')}><Select value={f.role} onChange={set('role')} options={['operator', 'admin'].map((r) => ({ value: r, label: t('role_' + r) }))} /></Field>
        {SECTIONS.length > 1 && <Field label={t('section')} hint={f.section ? t('section_user_hint') : undefined}>
          <Select value={f.section} onChange={set('section')} options={[{ value: '', label: t('sections_all') }, ...SECTIONS.map((k) => ({ value: k, label: t('sec_' + k) }))]} />
        </Field>}
      </div>
      {item && <Check checked={f.active} onChange={set('active')} label={t('user_active')} />}
    </FormModal>
  );
}

function Users() {
  const { t } = useApp();
  const toast = useToast();
  const st = useLoad(() => get('/api/users'), []);
  const [modal, setModal] = useState(null);
  return (
    <section className="card">
      <div className="card-head"><h2>{t('users')}</h2><button type="button" className="btn sm right" onClick={() => setModal({})}>+ {t('new_user')}</button></div>
      <Loading state={st}>{(rows) => (
        <div className="list">
          {rows.map((u) => (
            <div key={u.id} className="list-item">
              <div style={{ flex: 1 }}><b>{u.full_name}</b><div className="muted" style={{ fontSize: 13 }}>{u.username} · {t('role_' + u.role)}{SECTIONS.length > 1 ? ` · ${u.section ? t('sec_' + u.section) : t('sections_all')}` : ''}</div></div>
              {!u.active && <span className="tag gray">{t('no')}</span>}
              <button type="button" className="icon-btn" onClick={() => setModal({ item: u })} aria-label={t('edit')}><Icon name="edit" size={18} /></button>
            </div>
          ))}
        </div>
      )}</Loading>
      {modal && <UserModal item={modal.item} onClose={() => setModal(null)} onSaved={() => { setModal(null); st.reload(); toast(t('saved')); }} />}
    </section>
  );
}

function Districts() {
  const { t, meta, refresh } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState('');
  const add = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    try { await post('/api/districts', { name }); setName(''); refresh(); } catch (ex) { toast(t.err(ex), true); }
  };
  const remove = async (d) => {
    if (!confirm()) return;
    try { await del(`/api/districts/${d.id}`); refresh(); } catch (ex) { toast(t.err(ex), true); }
  };
  return (
    <section className="card">
      <h2 style={{ marginBottom: 12 }}>{t('districts')}</h2>
      <div className="chips" style={{ marginBottom: 12 }}>
        {meta.districts.map((d) => (
          <span key={d.id} className="chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'default' }}>
            {d.name}<button type="button" className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => remove(d)} aria-label={`${t('delete')} ${d.name}`}><Icon name="x" size={14} /></button>
          </span>
        ))}
      </div>
      <form className="toolbar" onSubmit={add}>
        <input className="input" style={{ maxWidth: 260 }} value={name} onChange={(e) => setName(e.target.value)} aria-label={t('districts')} />
        <button className="btn">{t('add')}</button>
      </form>
    </section>
  );
}

function Backups() {
  const { t, refresh } = useApp();
  const toast = useToast();
  const st = useLoad(() => get('/api/backups'), []);
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    try { await post('/api/backups'); st.reload(); toast(t('saved')); } catch (e) { toast(t.err(e), true); }
    setBusy(false);
  };
  const restore = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || !window.confirm(t('restore_confirm'))) return;
    setBusy(true);
    try {
      const res = await fetch('/api/backups/restore', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file, credentials: 'same-origin' });
      if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error || 'server_error');
      toast(t('restored')); st.reload(); refresh();
    } catch (ex) { toast(t.err(ex), true); }
    setBusy(false);
  };
  return (
    <section className="card">
      <div className="card-head">
        <h2>{t('backups')}</h2>
        <div className="right toolbar">
          <label className="btn sm" style={{ cursor: 'pointer' }}><Icon name="upload" size={16} />{t('restore')}<input type="file" accept=".db" onChange={restore} hidden disabled={busy} /></label>
          <button type="button" className="btn sm primary" onClick={make} disabled={busy}>{t('backup_now')}</button>
        </div>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>{t('backups_hint')}</p>
      <Loading state={st}>{(rows) => (
        <div className="list">
          {rows.slice(0, 15).map((b) => (
            <div key={b.name} className="list-item">
              <div style={{ flex: 1, minWidth: 0 }}><b style={{ wordBreak: 'break-all' }}>{b.name}</b><div className="muted" style={{ fontSize: 13 }}>{fmtDate(b.at)} · {(b.size / 1024).toFixed(0)} KB</div></div>
              <button type="button" className="icon-btn" onClick={() => download(`/api/backups/${b.name}`, b.name).catch((e) => toast(t.err(e), true))} aria-label={t('download')}><Icon name="download" size={18} /></button>
            </div>
          ))}
        </div>
      )}</Loading>
    </section>
  );
}

function Password() {
  const { t } = useApp();
  const toast = useToast();
  const [f, setF] = useState({ old_password: '', new_password: '', again: '' });
  const save = async (e) => {
    e.preventDefault();
    if (f.new_password !== f.again) return toast(t('e_passwords_mismatch'), true);
    try { await post('/api/auth/password', f); setF({ old_password: '', new_password: '', again: '' }); toast(t('saved')); } catch (ex) { toast(t.err(ex), true); }
  };
  return (
    <form className="card" onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h2>{t('change_password')}</h2>
      <Field label={t('old_password')}><Input type="password" value={f.old_password} onChange={(v) => setF({ ...f, old_password: v })} required autoComplete="current-password" /></Field>
      <Field label={t('new_password')}><Input type="password" value={f.new_password} onChange={(v) => setF({ ...f, new_password: v })} required autoComplete="new-password" /></Field>
      <Field label={t('password2')}><Input type="password" value={f.again} onChange={(v) => setF({ ...f, again: v })} required autoComplete="new-password" /></Field>
      <div><button className="btn primary">{t('save')}</button></div>
    </form>
  );
}

export default function Settings() {
  const { t, isAdmin, lang, setLang } = useApp();
  return (
    <>
      <div className="page-head"><div className="grow"><h1>{t('settings_title')}</h1></div></div>
      <div className="cols">
        <div className="col-main">
          <OrgForm />
          <section className="card"><h2 style={{ marginBottom: 8 }}>{t('group_norms')}</h2><GroupNormsEditor /></section>
          {isAdmin && <Backups />}
        </div>
        <div className="col-side">
          <section className="card">
            <h2 style={{ marginBottom: 12 }}>{t('language')}</h2>
            <div className="chips">{LANGS.map((l) => <button key={l.code} type="button" className={'chip' + (lang === l.code ? ' on' : '')} onClick={() => setLang(l.code)}>{l.label}</button>)}</div>
          </section>
          <Password />
          {isAdmin && <Users />}
          {isAdmin && <Districts />}
        </div>
      </div>
    </>
  );
}
