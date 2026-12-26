import { html } from 'htm/preact';
import { useState, useEffect } from 'preact/hooks';
import { t, tn, srv, LANG, LOCALE, setLang } from './i18n';
import { cls, fmtDate, fmtSize, fmtWhen } from './utils';
import { Icon } from './icons';
import { useStore, store, api, nav, attempt, ask, toast, buzz, refresh, loadMeta, canWrite, isAdmin, folderOf, logout, pushReady } from './core';
import { Titles } from './titles';

// ───────────── ajustes ─────────────
const ALGOS = [['none', t('No rule')], ['any', t('Any word')], ['all', t('All words')], ['literal', t('Exact phrase')], ['regex', t('Regular expression')]];
function Labels({ kind, path, title, blurb }) {
  const s = useStore(), [name, setName] = useState('');
  const patch = (l, json) => attempt(api(`/${path}/${l.id}`, { method: 'PATCH', json })).then(loadMeta);
  const add = async (e) => { e.preventDefault(); if (await attempt(api('/' + path, { json: { name } }))) { setName(''); loadMeta(); } };
  return html`<h2>${title}</h2><p>${blurb}</p>
    <form class="row" style="margin-bottom:12px" onSubmit=${add}><input class="input" placeholder=${t('New name…')} value=${name} onInput=${(e) => setName(e.target.value)} required /><button class="btn primary">${t('Add')}</button></form>
    <table class="table"><tr><th></th><th>${t('Name')}</th><th>${t('Assign if the text contains')}</th><th>${t('Rule')}</th>${kind === 'tag' && html`<th title=${t('Added to every new document')}>${t('short|Inbox')}</th><th title=${t('Shows as an avatar and a one-tap filter')}>${t('Person')}</th>`}<th>Docs</th><th></th></tr>
    ${s.labels[kind].map((l) => html`<tr key=${l.id}>
      <td><input type="color" value=${l.color} onChange=${(e) => patch(l, { color: e.target.value })} /></td>
      <td><input class="input" defaultValue=${l.name} onBlur=${(e) => e.target.value.trim() && e.target.value !== l.name && patch(l, { name: e.target.value.trim() })} /></td>
      <td><input class="input" defaultValue=${l.match} placeholder=${t('e.g. ACME electricity')} onBlur=${(e) => e.target.value !== l.match && patch(l, { match: e.target.value, algo: l.algo === 'none' && e.target.value ? 'any' : l.algo })} /></td>
      <td><select class="input" value=${ALGOS.some(([v]) => v === l.algo) ? l.algo : 'all'} onChange=${(e) => patch(l, { algo: e.target.value })}>${ALGOS.map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select></td>
      ${kind === 'tag' && html`<td style="text-align:center"><input type="checkbox" checked=${l.is_inbox} onChange=${(e) => patch(l, { is_inbox: e.target.checked })} /></td>
        <td style="text-align:center"><input type="checkbox" checked=${l.is_person} onChange=${(e) => patch(l, { is_person: e.target.checked })} /></td>`}
      <td class="muted">${l.document_count}</td>
      <td><button class="btn icon ghost sm" title=${t('Delete')} onClick=${async () => await ask({ title: t('Delete “{name}”?', { name: l.name }), text: t('The documents are kept; they only lose this assignment.'), ok: t('Delete'), danger: true }) && attempt(api(`/${path}/${l.id}`, { method: 'DELETE' })).then(refresh)}><${Icon} n="trash" /></button></td></tr>`)}</table>`;
}
/** Elegir carpetas: marcar una incluye sus subcarpetas (se ven marcadas y bloqueadas). */
function FolderChecks({ folders, value, onChange }) {
  const chosen = new Set(value), byId: any = new Map(folders.map((f: any) => [f.id, f]));
  const covered = (f) => { for (let x = byId.get(f.parent_id); x; x = byId.get(x.parent_id)) if (chosen.has(x.id)) return true; return false; };
  if (!folders.length) return html`<p class="faint">${t('No folders yet')}</p>`;
  return html`<div class="fchecks scroll">${folders.map((f) => {
    const inherited = covered(f);
    return html`<label class=${cls('fcheck', inherited && 'inherited')} style=${`--d:${f.path.split('/').length - 1}`} key=${f.id}>
      <input type="checkbox" checked=${inherited || chosen.has(f.id)} disabled=${inherited} onChange=${(e) => onChange(e.target.checked ? [...value, f.id] : value.filter((x) => x !== f.id))} />
      <${Icon} n="folder" /><span class="grow">${f.name}</span><small>${f.document_count}</small></label>`;
  })}</div>`;
}
/** Todo el archivo, o solo algunas carpetas. `value`: null = todo. */
function Reach({ folders, value, onChange }) {
  return html`<div class="reach">
    <label class=${cls('choice', value === null && 'on')}><input type="radio" checked=${value === null} onChange=${() => onChange(null)} /><span><b>${t('The whole archive')}</b><small>${t('Every folder, now and in the future')}</small></span></label>
    <label class=${cls('choice', value !== null && 'on')}><input type="radio" checked=${value !== null} onChange=${() => onChange(value || [])} /><span><b>${t('Only some folders')}</b><small>${t('And everything inside them')}</small></span></label>
    ${value !== null && html`<${FolderChecks} folders=${folders} value=${value} onChange=${onChange} />`}</div>`;
}

/** Pantalla de inicio de sesión OAuth: una app (Claude, ChatGPT…) pide acceso al archivo. */
export function Consent() {
  const s = useStore(), q = location.search.slice(1), [info, setInfo] = useState(null), [err, setErr] = useState(''), [folders, setFolders] = useState([]);
  const [write, setWrite] = useState(true), [reach, setReach] = useState(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    api('/oauth/request?' + q).then((i) => { setInfo(i); setWrite(i.write && canWrite()); }).catch((e) => setErr(e.message));
    api('/folders').then(setFolders).catch(() => {});
  }, []);
  const decide = async (approve) => {
    setBusy(true);
    try {
      const params = Object.fromEntries(new URLSearchParams(q));
      const r = await api('/oauth/decide', { json: { ...params, approve, read_only: !write, folders: reach } });
      buzz(); location.href = r.redirect;
    } catch (e) { setErr(e.message); setBusy(false); }
  };
  if (err && !info) return html`<div class="auth"><div class="consent"><div class="brand"><img class="logo" src="/assets/icon.svg" alt="" />Papiro</div><h1>${t('This connection can’t continue')}</h1><p class="err">${err}</p></div></div>`;
  if (!info) return html`<div class="auth"><span class="spinner" /></div>`;
  const ready = reach === null || reach.length > 0;
  return html`<div class="auth"><div class="consent">
    <div class="pair"><span class="app-badge">${info.client_name[0]}</span><span class="link-dots"><i /><i /><i /></span><img class="logo" src="/assets/icon.svg" alt="" /></div>
    <h1>${t('{app} wants to use your Papiro', { app: info.client_name })}</h1>
    <p class="muted">${t('Signed in as {user}. After you decide, you’ll go back to {host}.', { user: html`<b>${s.user.username}</b>`, host: html`<b>${info.redirect_host}</b>` })}</p>
    <h5>${t('What it can do')}</h5>
    <div class="reach">
      <label class=${cls('choice', !write && 'on')}><input type="radio" checked=${!write} onChange=${() => setWrite(false)} /><span><b>${t('Read only')}</b><small>${t('Search, read and look at documents')}</small></span></label>
      <label class=${cls('choice', write && 'on', !canWrite() && 'off')}><input type="radio" checked=${write} disabled=${!canWrite()} onChange=${() => setWrite(true)} /><span><b>${t('Read and add')}</b><small>${t('Also upload documents, create folders and edit tags. It can never delete.')}</small></span></label>
    </div>
    <h5>${t('Where')}</h5>
    <${Reach} folders=${folders} value=${reach} onChange=${setReach} />
    ${err && html`<p class="err">${err}</p>`}
    <div class="row end"><button class="btn" disabled=${busy} onClick=${() => decide(false)}>${t('Deny')}</button>
      <button class="btn primary" disabled=${busy || !ready} onClick=${() => decide(true)}>${busy ? html`<span class="spinner" />` : html`<${Icon} n="shield" />`}${t('Allow')}</button></div>
    <small class="faint">${t('You can disconnect it at any time in Settings → Tokens & MCP.')}</small>
  </div></div>`;
}

// ───────────── notificaciones push ─────────────
const b64key = (s) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
async function currentSub() { if (!pushReady()) return null; const reg = await navigator.serviceWorker.ready; return reg.pushManager.getSubscription(); }
async function enablePush(folders, reminders = true) {
  if (await Notification.requestPermission() !== 'granted') throw new Error(t('Notifications are blocked for Papiro in this browser’s settings.'));
  const reg = await navigator.serviceWorker.ready, { public_key } = await api('/push');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64key(public_key) });
  await api('/push/subscriptions', { json: { ...sub.toJSON(), folders, lang: LANG, reminders } });
}
export function Notifications() {
  const [st, setSt] = useState(null), [busy, setBusy] = useState(false), [reach, setReach] = useState(null), [rem, setRem] = useState(true), [cal, setCal] = useState(null), s = useStore();
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent), installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const load = async () => { const sub = await currentSub().catch(() => null); const r = await api('/push' + (sub ? '?endpoint=' + encodeURIComponent(sub.endpoint) : '')); setSt(r); setReach(r.folders ?? null); setRem(r.reminders); };
  useEffect(() => { load(); }, []);
  const run = (f, msg) => async () => { setBusy(true); await attempt(f(), msg); setBusy(false); load(); };
  const on = run(() => enablePush(reach, rem), t('Notifications turned on'));
  const testDue = run(() => api('/push/test?reminders=true', { method: 'POST' }).then((r) => r.devices || Promise.reject(new Error(t('Nothing is due today, tomorrow, in 7 or in 30 days')))), t('Reminder sent'));
  const newCal = run(async () => { const r = await api('/calendar', { method: 'POST' }); setCal(r.url); }, null);
  const offCal = run(async () => { await api('/calendar', { method: 'DELETE' }); setCal(null); }, t('Calendar link revoked'));
  const copyCal = async () => { try { await navigator.clipboard.writeText(cal); toast(t('Link copied')); } catch { toast(cal, 'warn', 9000); } };
  const off = run(async () => { const sub = await currentSub(); if (sub) { await api('/push/unsubscribe', { json: { endpoint: sub.endpoint } }); await sub.unsubscribe(); } }, t('Notifications turned off'));
  const test = run(() => api('/push/test', { method: 'POST' }).then((r) => r.devices || Promise.reject(new Error(t('No device has notifications on yet')))), t('Test sent: it should arrive in a few seconds'));
  return html`<h2>${t('Notifications')}</h2><p>${t('Get a notification when a new document arrives: by email, in the watched folder, from an AI agent, the API or another person. Not for what you upload yourself from here.')}</p>
    ${!pushReady() ? html`<div class="health"><div class="card warn"><b>${t('Not available here')}</b>
        <span>${ios && !installed ? t('On iPhone and iPad, add Papiro to your Home Screen first (Share → Add to Home Screen) and open it from there. Requires iOS 16.4 or later.') : t('This browser doesn’t support push notifications, or Papiro isn’t served over HTTPS.')}</span></div></div>`
      : !st ? html`<span class="spinner" />` : html`<div class=${cls('push-card', st.subscribed && 'on')}>
        <span class="bell"><${Icon} n="bell" /></span><div class="grow"><b>${st.subscribed ? t('On for this device') : t('Off for this device')}</b>
          <small>${tn(st.devices, '{n} device of yours receives them', '{n} devices of yours receive them')}${st.last_status && !st.last_status.startsWith('2') ? ' · ' + t('last delivery: {status}', { status: st.last_status }) : ''}</small></div>
        ${st.subscribed ? html`<button class="btn" disabled=${busy} onClick=${off}>${t('Turn off')}</button>` : html`<button class="btn primary" disabled=${busy || (reach !== null && !reach.length)} onClick=${on}>${busy ? html`<span class="spinner" />` : null}${t('Turn on')}</button>`}</div>
      <h5 class="sub-h">${t('About which documents')}</h5>
      <${Reach} folders=${s.folders} value=${reach} onChange=${setReach} />
      <h5 class="sub-h">${t('Due dates')}</h5>
      <label class=${cls('choice', rem && 'on')}><input type="checkbox" checked=${rem} onChange=${(e) => setRem(e.target.checked)} /><span><b>${t('Daily due-date reminder')}</b>
        <small>${t('At 9:00, one notification with what is due today, tomorrow, in 7 and in 30 days (IDs, insurance, contracts…).')}</small></span></label>
      <div class="row wrap" style="margin-top:12px">${st.subscribed && html`<button class="btn" disabled=${busy || (reach !== null && !reach.length)} onClick=${on}>${t('Save')}</button>`}
        <button class="btn ghost" disabled=${busy || !st.devices} onClick=${test}><${Icon} n="bell" />${t('Send a test')}</button>
        <button class="btn ghost" disabled=${busy || !st.devices} onClick=${testDue}><${Icon} n="clock" />${t('Send today’s reminder')}</button></div>`}
    <h2 style="margin-top:28px">${t('Calendar')}</h2><p>${t('Subscribe from your phone’s calendar (Apple, Google, Outlook) and every due date shows up there, with an alert 7 days before. It updates by itself.')}</p>
    ${cal ? html`<div class="code share-url">${cal}</div><div class="row wrap"><a class="btn primary" href=${cal.replace(/^https?:/, 'webcal:')}><${Icon} n="cal" />${t('Add to my calendar')}</a>
        <button class="btn" onClick=${copyCal}>${t('Copy link')}</button></div><p class="faint" style="margin-top:8px">${t('Keep this link private: it shows your due dates to whoever has it.')}</p>`
      : html`<div class="row wrap"><button class="btn" disabled=${busy} onClick=${newCal}><${Icon} n="cal" />${st?.calendar ? t('Create a new link (revokes the old one)') : t('Create calendar link')}</button>
        ${st?.calendar && html`<button class="btn ghost danger" disabled=${busy} onClick=${offCal}>${t('Turn off')}</button>`}</div>`}
    <${Upcoming} />`;
}
/** Recordatorios pendientes de todos tus documentos. */
export function Upcoming() {
  const [list, setList] = useState([]);
  const load = () => api('/reminders').then(setList).catch(() => {}); useEffect(() => { load(); }, []);
  if (!list.length) return null;
  return html`<h2 style="margin-top:28px">${t('Pending reminders')}</h2>${list.map((r) => html`<div class="app-row" key=${r.id} style="margin-bottom:6px"><${Icon} n="clock" />
    <button class="grow linkish" style="text-align:left" onClick=${() => { store.set({ modal: null }); nav({ doc: r.doc_id }); }}><b>${r.title}</b><small>${fmtWhen(r.at)}${r.note ? ' · ' + r.note : ''}</small></button>
    <button class="btn ghost sm danger" onClick=${() => attempt(api(`/reminders/${r.id}`, { method: 'DELETE' }), t('Reminder cancelled')).then(load)}>${t('Cancel')}</button></div>`)}`;
}

export function Tokens() {
  const s = useStore(), blank = { name: '', read_only: false, expires_days: '', folders: null };
  const [list, setList] = useState([]), [apps, setApps] = useState([]), [f, setF] = useState(blank), [fresh, setFresh] = useState(null);
  const load = () => { api('/tokens').then(setList); api('/oauth/grants').then(setApps).catch(() => {}); }; useEffect(() => { load(); }, []);
  const add = async (e) => { e.preventDefault(); const t = await attempt(api('/tokens', { json: { ...f, expires_days: f.expires_days ? Number(f.expires_days) : null } })); if (t) { setFresh(t.token); setF(blank); load(); } };
  const tok = fresh || t('ppr_YOUR_TOKEN');
  const where = (ids) => ids ? ids.map((id) => folderOf(id)?.name).filter(Boolean).join(', ') || '—' : t('Everything');
  return html`<h2>${t('API tokens and MCP')}</h2><p>${t('A token gives scripts, automations or AI assistants access to your archive. It’s shown only once; the server stores only a hash of it.')}</p>
    <form style="display:grid;gap:8px;margin-bottom:12px" onSubmit=${add}><input class="input" placeholder=${t('What is it for? (e.g. n8n, Claude)')} value=${f.name} onInput=${(e) => setF({ ...f, name: e.target.value })} required />
      <div class="row" style="flex-wrap:wrap"><label class="row"><input type="checkbox" checked=${f.read_only} onChange=${(e) => setF({ ...f, read_only: e.target.checked })} />${t('Read-only')}</label>
        <select class="input" style="width:auto" value=${f.expires_days} onChange=${(e) => setF({ ...f, expires_days: e.target.value })}><option value="">${t('Never expires')}</option><option value="30">${t('Expires in {n} days', { n: 30 })}</option><option value="90">${t('Expires in {n} days', { n: 90 })}</option><option value="365">${t('Expires in 1 year')}</option></select>
</div>
      <${Reach} folders=${s.folders} value=${f.folders} onChange=${(folders) => setF({ ...f, folders })} />
      <button class="btn primary" style="justify-self:start" disabled=${f.folders !== null && !f.folders.length}>${t('Create token')}</button></form>
    ${fresh && html`<div class="section" style="border:0;padding:0;margin-bottom:14px"><b>${t('Copy your token now; it won’t be shown again:')}</b><div class="code">${fresh}</div></div>`}
    <table class="table cards"><tr><th>${t('Name')}</th><th>${t('Access')}</th><th>${t('Folders')}</th><th>${t('Expires')}</th><th>${t('Last used')}</th><th></th></tr>${list.map((k) => html`<tr><td>${k.name}</td><td class="muted">${k.read_only ? t('Read-only') : t('Full')}</td><td class="muted">${where(k.folders)}</td><td class="muted">${k.expires ? fmtDate(k.expires) : t('Never')}</td><td class="muted">${k.last_used ? fmtDate(k.last_used) : t('Never')}</td>
      <td><button class="btn ghost sm danger" onClick=${() => attempt(api(`/tokens/${k.id}`, { method: 'DELETE' }), t('Token revoked')).then(load)}>${t('Revoke')}</button></td></tr>`)}</table>
    <h2 style="margin-top:26px">${t('Connect an AI (MCP)')}</h2><p>${t('Papiro includes an MCP server so an assistant can browse folders, search, read, look at pages, upload and organize documents. It never deletes anything.')}</p>
    <div class="steps"><div><b>${t('Claude, ChatGPT and other apps')}</b><span>${t('Add a custom connector with this URL. The app opens Papiro so you sign in and choose what it can read and in which folders. No token to copy.')}</span><div class="code">${location.origin}/mcp</div></div>
      <div><b>Claude Code</b><span>${t('Same thing from the terminal; it opens the browser to sign in:')}</span><div class="code">claude mcp add --transport http papiro ${location.origin}/mcp</div></div>
      <div><b>${t('With a token')}</b><span>${t('For scripts and clients without sign-in, use a token from above:')}</span><div class="code">claude mcp add --transport http papiro ${location.origin}/mcp --header "Authorization: Bearer ${tok}"</div></div></div>
    <p style="margin:14px 0 6px" class="muted">${t('Or through the REST API:')}</p>
    <div class="code">curl -H "Authorization: Bearer ${tok}" "${location.origin}/api/documents?q=${t('invoice')}"</div>
    <h2 style="margin-top:26px">${t('Connected apps')}</h2><p>${t('Apps you allowed by signing in. Disconnecting one revokes its access immediately.')}</p>
    ${apps.length ? html`<div class="apps">${apps.map((a) => html`<div class="app-row" key=${a.id}><span class="app-badge sm">${a.name[0]}</span><div class="grow"><b>${a.name}</b>
        <small>${a.read_only ? t('Read-only') : t('Read and add')} · ${where(a.folders)} · ${t('last used {date}', { date: a.last_used ? fmtDate(a.last_used) : t('Never').toLowerCase() })}</small></div>
        <button class="btn ghost sm danger" onClick=${async () => await ask({ title: t('Disconnect {app}?', { app: a.name }), text: t('It will lose access right away. You can connect it again later.'), ok: t('Disconnect'), danger: true }) && attempt(api(`/oauth/grants/${a.id}`, { method: 'DELETE' }), t('Disconnected')).then(load)}>${t('Disconnect')}</button></div>`)}</div>`
      : html`<p class="faint">${t('No apps connected yet.')}</p>`}
`;
}
export function Webhooks() {
  const [list, setList] = useState([]), [f, setF] = useState({ url: '', events: '*', secret: '' });
  const load = () => api('/webhooks').then(setList).catch(() => {}); useEffect(() => { load(); }, []);
  const add = async (e) => { e.preventDefault(); if (await attempt(api('/webhooks', { json: f }), t('Webhook created'))) { setF({ url: '', events: '*', secret: '' }); load(); } };
  return html`<h2>Webhooks</h2><p>${t('Papiro sends an HTTP POST when a document is created, changed or deleted. With a secret, each delivery is signed (X-Papiro-Signature header, HMAC-SHA256).')}</p>
    <form style="display:grid;gap:8px;margin-bottom:14px" onSubmit=${add}><input class="input" type="url" placeholder=${t('https://your-server/webhook')} value=${f.url} onInput=${(e) => setF({ ...f, url: e.target.value })} required />
      <div class="row"><select class="input" value=${f.events} onChange=${(e) => setF({ ...f, events: e.target.value })}><option value="*">${t('All events')}</option><option value="document.created">${t('New documents only')}</option><option value="document.created,document.updated">${t('New and changed')}</option></select>
        <input class="input" placeholder=${t('Signing secret (optional)')} value=${f.secret} onInput=${(e) => setF({ ...f, secret: e.target.value })} /><button class="btn primary">${t('Add')}</button></div></form>
    <table class="table cards"><tr><th>URL</th><th>${t('Events')}</th><th>${t('Last delivery')}</th><th></th></tr>${list.map((w) => html`<tr><td style="overflow-wrap:anywhere">${w.url}${w.signed && html` <span class="chip">${t('signed')}</span>`}</td><td class="muted">${w.events === '*' ? t('all') : w.events}</td>
      <td class="muted">${w.last_status ? `${w.last_status} · ${fmtDate(w.last_at)}` : '—'}</td>
      <td class="row"><button class="btn ghost sm" onClick=${() => attempt(api(`/webhooks/${w.id}/test`, { method: 'POST' })).then((r) => { r && toast(t('Response: {status}', { status: r.status }), r.status.startsWith('2') ? 'ok' : 'bad'); load(); })}>${t('Test')}</button>
        <button class="btn icon ghost sm" onClick=${() => attempt(api(`/webhooks/${w.id}`, { method: 'DELETE' })).then(load)}><${Icon} n="trash" /></button></td></tr>`)}</table>`;
}
const ROLES = [['admin', t('Admin'), t('everything, including permanent deletion and managing users')], ['editor', 'Editor', t('uploads and edits; can’t delete permanently')], ['viewer', t('Viewer'), t('only searches, reads and downloads')]];
export function Account() {
  const s = useStore(), [users, setUsers] = useState([]), [pw, setPw] = useState({ current: '', new: '' }), [nu, setNu] = useState({ username: '', password: '', role: 'editor' });
  const load = () => isAdmin() && api('/users').then(setUsers); useEffect(() => { load(); }, []);
  const change = async (e) => { e.preventDefault(); await attempt(api('/auth/password', { json: pw }).then(() => setPw({ current: '', new: '' })), t('Password updated')); };
  const add = async (e) => { e.preventDefault(); if (await attempt(api('/users', { json: nu }), t('User created'))) { setNu({ username: '', password: '', role: 'editor' }); load(); } };
  const reset = async (u) => { const p = await ask({ title: t('New password for {user}', { user: u.username }), text: t('At least 8 characters. Their open sessions will be signed out.'), input: true, type: 'password', minlength: 8, ok: t('Reset') }); if (p) await attempt(api(`/users/${u.id}`, { method: 'PATCH', json: { password: p } }), t('Password reset')); };
  return html`<h2>${t('Account')}</h2><p>${t('Signed in as {user} ({role}).', { user: html`<b>${s.user.username}</b>`, role: ROLES.find((r) => r[0] === s.user.role)?.[1] })} <a href="#" onClick=${(e) => { e.preventDefault(); logout(); }}>${t('Sign out')}</a></p>
    <form class="row" style="flex-wrap:wrap" onSubmit=${change}><input class="input" style="flex:1;min-width:150px" type="password" placeholder=${t('Current password')} value=${pw.current} onInput=${(e) => setPw({ ...pw, current: e.target.value })} required />
      <input class="input" style="flex:1;min-width:150px" type="password" placeholder=${t('New (min. 8)')} minlength="8" value=${pw.new} onInput=${(e) => setPw({ ...pw, new: e.target.value })} required /><button class="btn">${t('Change')}</button></form>
    <h2 style="margin-top:26px">${t('Language')}</h2><select class="input" style="width:auto" value=${LANG} onChange=${(e) => setLang(e.target.value)}><option value="en">English</option><option value="es">Español</option><option value="zh">中文</option></select>
    ${isAdmin() && html`<h2 style="margin-top:26px">${t('Users')}</h2><p>${ROLES.map(([, n, d]) => html`<b>${n}</b>: ${d}. `)}${t('A document marked as private can only be seen by its uploader and admins.')}</p>
      <form class="row" style="margin-bottom:12px;flex-wrap:wrap" onSubmit=${add}><input class="input" style="flex:1;min-width:120px" placeholder=${t('Username')} value=${nu.username} onInput=${(e) => setNu({ ...nu, username: e.target.value })} required />
        <input class="input" style="flex:1;min-width:120px" type="password" placeholder=${t('Password')} minlength="8" value=${nu.password} onInput=${(e) => setNu({ ...nu, password: e.target.value })} required />
        <select class="input" style="width:auto" value=${nu.role} onChange=${(e) => setNu({ ...nu, role: e.target.value })}>${ROLES.map(([v, n]) => html`<option value=${v}>${n}</option>`)}</select><button class="btn primary">${t('Add')}</button></form>
      <table class="table cards">${users.map((u) => html`<tr><td>${u.username}</td>
        <td><select class="input" style="width:auto" value=${u.role} disabled=${u.id === s.user.id} onChange=${(e) => attempt(api(`/users/${u.id}`, { method: 'PATCH', json: { role: e.target.value } }), t('Role updated')).then(load)}>${ROLES.map(([v, n]) => html`<option value=${v}>${n}</option>`)}</select></td>
        <td style="text-align:right;white-space:nowrap"><button class="btn ghost sm" onClick=${() => reset(u)}>${t('Reset password')}</button>
          ${u.id !== s.user.id && html`<button class="btn ghost sm danger" onClick=${async () => await ask({ title: t('Delete the user {user}?', { user: u.username }), text: t('Their documents are kept.'), ok: t('Delete user'), danger: true }) && attempt(api(`/users/${u.id}`, { method: 'DELETE' })).then(load)}>${t('Delete')}</button>`}</td></tr>`)}</table>`}`;
}
export function Health() {
  const [st, setSt] = useState(null), [busy, setBusy] = useState(false);
  const load = () => api('/status').then(setSt); useEffect(() => { load(); }, []);
  if (!st) return html`<span class="spinner" />`;
  const v = st.last_verify, b = st.last_backup, ok = v && !v.problems.length && v.database === 'ok' && v.search_index_ok;
  const verify = async () => { setBusy(true); await attempt(api('/verify', { method: 'POST' }), t('Check finished')); setBusy(false); load(); };
  return html`<h2>${t('Archive health')}</h2><p>${t(st.ocr_rotate ? 'Papiro {version} · schema {schema} · OCR {langs} with rotated-page correction.' : 'Papiro {version} · schema {schema} · OCR {langs}.', { version: st.version, schema: st.schema, langs: st.ocr_langs })}</p>
    <div class="health">
      <div class=${cls('card', v ? (ok ? 'good' : 'bad') : '')}><b>${t('Integrity')}</b>
        ${v ? html`<span>${ok ? tn(v.documents, 'The only document has its file and its SHA-256 fingerprint matches.', 'All {n} documents have their file and their SHA-256 fingerprints match.') : tn(v.problems.length, '{n} document has problems.', '{n} documents have problems.')}</span>
          <small>${t('Last check: {date} ({secs} s) · database: {db} · search index: {index}', { date: fmtDate(v.at), secs: v.seconds, db: v.database, index: v.search_index_ok ? 'ok' : t('damaged') })}</small>`
          : html`<span>${t('Not checked yet. It runs by itself every day; you can also start it now.')}</span>`}
        <button class="btn sm" style="justify-self:start" disabled=${busy} onClick=${verify}>${busy ? html`<span class="spinner" />` : null}${t('Check now')}</button></div>
      <div class=${cls('card', st.backup_every_hours ? (b?.ok === false ? 'bad' : b ? 'good' : '') : 'warn')}><b>${t('Backup')}</b>
        ${st.backup_every_hours ? html`<span>${t('Automatic every {n} h.', { n: st.backup_every_hours })}</span>` : html`<span>${t('Automatic backup is {off}. Set {dir} to another volume or disk, or run {cmd} from your own scheduler.', { off: html`<b>${t('turned off')}</b>`, dir: html`<code>PAPIRO_BACKUP_DIR</code>`, cmd: html`<code>papiro backup</code>` })}</span>`}
        ${b && html`<small>${b.ok === false ? t('Last attempt failed: {error}', { error: srv(b.error) }) : tn(b.documents, 'Last backup: {date} · {n} document · {size} in {dest}', 'Last backup: {date} · {n} documents · {size} in {dest}', { date: fmtDate(b.at), size: fmtSize(b.bytes), dest: b.dest }) + (b.history ? ' · ' + tn(b.history, '{n} daily copy of the database', '{n} daily copies of the database') : '')}</small>`}</div>
      <div class=${cls('card', st.failed_jobs ? 'warn' : 'good')}><b>${t('Ingestion')}</b><span>${t(st.failed_jobs ? '{queued} queued · {failed} failed (their files were kept: review them in Activity) · {hooks} pending webhook deliveries.' : '{queued} queued · {failed} failed · {hooks} pending webhook deliveries.', { queued: st.queued, failed: st.failed_jobs, hooks: st.pending_webhooks })}</span></div>
    </div>
    ${v?.problems.length > 0 && html`<h2 style="margin-top:22px">${t('Documents with problems')}</h2><p>${t('If you still have the file, upload it again: Papiro recognizes it’s the same one and replaces the damaged copy.')}</p>
      <table class="table cards">${v.problems.map((p) => html`<tr><td><a href="#" onClick=${(e) => { e.preventDefault(); store.set({ modal: null }); nav({ doc: p.document_id }); }}>${p.title}</a></td><td class="err">${srv(p.problem)}</td></tr>`)}</table>`}`;
}
export function Audit() {
  const [rows, setRows] = useState(null); useEffect(() => { api('/audit?limit=200').then(setRows); }, []);
  if (!rows) return html`<span class="spinner" />`;
  return html`<h2>${t('Audit log')}</h2><p>${t('Who did what and from where: sign-ins, uploads, edits, deletions and admin changes.')}</p>
    <table class="table cards"><tr><th>${t('When')}</th><th>${t('Who')}</th><th>${t('What')}</th><th>${t('Target')}</th><th>IP</th></tr>
    ${rows.map((r) => html`<tr><td class="muted" style="white-space:nowrap">${new Date(r.at.replace(' ', 'T') + 'Z').toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' })}</td><td>${r.username}</td><td>${srv(r.action)}</td>
      <td class="muted" style="overflow-wrap:anywhere">${r.target}${r.detail ? ` — ${r.detail}` : ''}</td><td class="faint">${r.ip}</td></tr>`)}</table>`;
}
export function ApiDocs() {
  const [spec, setSpec] = useState<any>(null); useEffect(() => { api('/openapi.json').then(setSpec); }, []);
  if (!spec) return html`<span class="spinner" />`;
  const groups: any = {};
  for (const [path, ops] of Object.entries(spec.paths)) for (const [m, op] of Object.entries(ops)) (groups[op.tags?.[0] || t('other')] ||= []).push({ path, m, op });
  const schema = (c: any): any => { const sc = c && (Object.values(c)[0] as any)?.schema; return sc ? JSON.stringify(deref(sc), null, 1) : null; };
  const deref = (sc: any, depth = 0): any => { if (!sc || typeof sc !== 'object' || depth > 4) return sc; if (sc.$ref) return deref(spec.components.schemas[sc.$ref.split('/').pop()], depth + 1);
    return Array.isArray(sc) ? sc.map((x) => deref(x, depth)) : Object.fromEntries(Object.entries(sc).map(([k, v]) => [k, deref(v, depth + 1)])); };
  return html`<div class="apidoc"><h2>${spec.info.title} <small class="muted">v${spec.info.version}</small></h2><p style="white-space:pre-wrap">${spec.info.description}</p>
    <p>${t('OpenAPI 3.1 spec:')} <a href="/api/openapi.json" target="_blank">/api/openapi.json</a></p>
    ${(Object.entries(groups) as [string, any][]).map(([tag, ops]) => html`<h3>${tag}</h3>${ops.map(({ path, m, op }) => html`<details class="op"><summary><span class=${`method ${m}`}>${m}</span><span class="path">${path}</span><span class="muted grow">${op.summary}</span></summary>
      <div class="opbody">${op.description && html`<p>${op.description}</p>`}
        ${op.parameters?.length > 0 && html`<table class="table">${op.parameters.map((p) => html`<tr><td><code>${p.name}</code></td><td class="muted">${p.in}${p.required ? ` · ${t('required')}` : ''}</td><td>${p.description || ''}</td></tr>`)}</table>`}
        ${op.requestBody && html`<p><b>${t('Body')}</b> (${Object.keys(op.requestBody.content)[0]})</p><div class="code">${schema(op.requestBody.content)}</div>`}
        <p><b>${t('Responses')}</b></p>${(Object.entries(op.responses) as [string, any][]).map(([code, r]) => html`<details><summary><span class="method">${code}</span><span class="muted">${r.description || (r.content ? Object.keys(r.content)[0] : '')}</span></summary>${schema(r.content) && html`<div class="code">${schema(r.content)}</div>`}</details>`)}
        <p><b>${t('Example')}</b></p><div class="code">curl -X ${m.toUpperCase()} -H "Authorization: Bearer $PAPIRO_TOKEN" "${location.origin}${path}"</div></div></details>`)}`)}</div>`;
}
export function Settings({ tab }) {
  const [tb, setT] = useState(tab || 'tags'), s = useStore();
  useEffect(() => { document.querySelector('.modal aside .nav.on')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [tb]);
  const tabs = [['tags', 'tag', t('Tags')], ['correspondents', 'user', t('Correspondents')], ['doctypes', 'type', t('Types')], ['notifications', 'bell', t('Notifications')], ['titles', 'edit', t('Titles')], ['tokens', 'key', t('Tokens & MCP')], ...(isAdmin() ? [['webhooks', 'hook', 'Webhooks'], ['health', 'activity', t('Health')], ['audit', 'rows', t('Audit log')]] : []), ['api', 'code', 'API'], ['account', 'settings', t('Account')]];
  return html`<div class="veil full" onMouseDown=${(e) => e.target === e.currentTarget && store.set({ modal: null })}><div class="modal">
    <aside><button class="btn icon ghost close" title=${t('Close')} onClick=${() => store.set({ modal: null })}><${Icon} n="back" /></button><h3>${t('Settings')}</h3>${tabs.map(([k, icon, label]) => html`<button class=${cls('nav', tb === k && 'on')} onClick=${() => setT(k)}><${Icon} n=${icon} /><span class="name">${label}</span></button>`)}</aside>
    <section class="scroll">${tb === 'tags' ? html`<${Labels} kind="tag" path="tags" title=${t('Tags')} blurb=${t('Tags marked as “Inbox” are added automatically to every new document; remove them once you’ve reviewed it.')} />`
      : tb === 'correspondents' ? html`<${Labels} kind="correspondent" path="correspondents" title=${t('Correspondents')} blurb=${t('Who issues or sends the document: companies, banks, agencies, people.')} />`
      : tb === 'doctypes' ? html`<${Labels} kind="doctype" path="doctypes" title=${t('Document types')} blurb=${t('Invoice, contract, receipt, policy… Rules assign the type on ingestion.')} />`
      : tb === 'tokens' ? html`<${Tokens} />` : tb === 'notifications' ? html`<${Notifications} />` : tb === 'titles' ? html`<${Titles} />` : tb === 'webhooks' ? html`<${Webhooks} />` : tb === 'health' ? html`<${Health} />` : tb === 'audit' ? html`<${Audit} />` : tb === 'api' ? html`<${ApiDocs} />` : html`<${Account} />`}</section></div></div>`;
}
export function Help() {
  const keys = [['/', t('Search')], ['⌘K · Ctrl K', t('Command palette')], ['J · ↓', t('Next document')], ['K · ↑', t('Previous document')], ['↵ · O', t('Open preview')], ['Esc', t('Close / clear selection')],
    ['X', t('Select')], [t('Shift + click'), t('Select range')], ['⌘A · Ctrl A', t('Select all')], ['E', t('Mark as reviewed')], ['T', t('Add tag')], ['C', t('Correspondent')], ['M', t('Move to a folder')], ['N', t('New folder')],
    [t('#  ·  Del'), t('Move to trash')], ['U', t('Upload documents')], ['V', t('List / grid')], ['D', t('Light / dark mode')], [t('G then I · A · T'), t('Inbox · All · Trash')], [',', t('Settings')], ['?', t('This help')]];
  return html`<div class="veil center" onMouseDown=${(e) => e.target === e.currentTarget && store.set({ modal: null })}><div class="modal narrow scroll" style="width:min(640px,100%)"><div class="row"><h2 class="grow">${t('Keyboard shortcuts')}</h2><button class="btn icon ghost sm" title=${t('Close')} onClick=${() => store.set({ modal: null })}><${Icon} n="x" /></button></div><p class="muted">${t('You can do everything without leaving the keyboard.')}</p>
    <div class="keys">${keys.map(([k, l]) => html`<div><span>${l}</span><kbd>${k}</kbd></div>`)}</div></div></div>`;
}


