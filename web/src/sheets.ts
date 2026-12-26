import { html } from 'htm/preact';
import { useState, useEffect } from 'preact/hooks';
import { t, tn } from './i18n';
import { cls, fmtDate, fmtSize, fmtWhen, localStamp, useEsc } from './utils';
import { Icon } from './icons';
import { api, attempt, toast, buzz, store } from './core';

export function RemindSheet({ d, onClose }) {
  useEsc(onClose);
  const [list, setList] = useState([]), [note, setNote] = useState(''), [custom, setCustom] = useState(''), [busy, setBusy] = useState(false);
  const load = () => api(`/documents/${d.id}/reminders`).then(setList).catch(() => {}); useEffect(() => { load(); }, []);
  const at9 = (days) => { const x = new Date(); x.setDate(x.getDate() + days); x.setHours(9, 0, 0, 0); return x; };
  const nextMonday = () => { const x = at9(1); while (x.getDay() !== 1) x.setDate(x.getDate() + 1); return x; };
  const quick = [[t('Tomorrow'), at9(1)], [t('In 3 days'), at9(3)], [t('Next week'), nextMonday()], [t('In a month'), (() => { const x = at9(0); x.setMonth(x.getMonth() + 1); return x; })()]];
  const save = async (when) => {
    setBusy(true);
    const r = await attempt(api(`/documents/${d.id}/reminders`, { json: { at: typeof when === 'string' ? when.replace('T', ' ') : localStamp(when), note } }));
    setBusy(false);
    if (r) { buzz(); toast(t('I’ll remind you {when}', { when: fmtWhen(r.at) })); onClose(); }
  };
  return html`<div class="veil bottom" onMouseDown=${(e) => e.target === e.currentTarget && onClose()}><div class="sheet"><div class="grabber" />
    <h3 class="sheet-title"><small>${t('Remind me')}</small><span class="clamp">${d.title}</span></h3>
    <p class="hint" style="padding-top:0">${t('At that moment it goes back to your inbox and you get a notification.')}</p>
    <div class="quick">${quick.map(([label, when]) => html`<button class="big-opt sm" disabled=${busy} onClick=${() => save(when)}><b>${label}</b><small>${fmtWhen(localStamp(when))}</small></button>`)}</div>
    <label class="field">${t('Another date')}<div class="row"><input class="input" type="datetime-local" value=${custom} onInput=${(e) => setCustom(e.target.value)} />
      <button class="btn primary" disabled=${!custom || busy} onClick=${() => save(custom)}>${t('Save')}</button></div></label>
    <input class="input" placeholder=${t('Note (optional): what to do')} value=${note} maxlength="300" onInput=${(e) => setNote(e.target.value)} />
    ${list.length > 0 && html`<h5 class="sub-h" style="margin:8px 6px 0">${t('Pending reminders')}</h5>${list.map((r) => html`<div class="app-row" key=${r.id}><${Icon} n="clock" /><div class="grow"><b>${fmtWhen(r.at)}</b>${r.note && html`<small>${r.note}</small>`}</div>
      <button class="btn ghost sm danger" onClick=${() => attempt(api(`/reminders/${r.id}`, { method: 'DELETE' }), t('Reminder cancelled')).then(load)}>${t('Cancel')}</button></div>`)}`}
  </div></div>`;
}

// ───────────── versiones ─────────────
export function Versions({ d, ro }) {
  const [list, setList] = useState([]), [busy, setBusy] = useState(false);
  const load = () => api(`/documents/${d.id}/versions`).then(setList).catch(() => {}); useEffect(() => { load(); }, [d.id, d.sha256]);
  const pick = () => {
    const i = Object.assign(document.createElement('input'), { type: 'file' });
    i.onchange = async () => {
      const f = i.files[0]; if (!f) return;
      const body = new FormData(); body.append('file', f, f.name); setBusy(true);
      const r = await attempt(api(`/documents/${d.id}/versions`, { body }));
      setBusy(false);
      if (r) toast(t('New version received; it will replace the file when it’s processed'));
    };
    i.click();
  };
  return html`<div class="versions"><div class="row"><b class="grow">${list.length ? tn(list.length + 1, '{n} version', '{n} versions') : t('Only version')}</b>
      ${!ro && html`<button class="btn sm" disabled=${busy} onClick=${pick}>${busy ? html`<span class="spinner" />` : html`<${Icon} n="upload" />`}${t('Upload new version')}</button>`}</div>
    ${list.length > 0 && html`<div class="vlist"><div class="vrow current"><span class="vn">v${list.length + 1}</span><span class="grow"><b>${d.original_name}</b><small>${t('Current')} · ${fmtSize(d.size)}</small></span></div>
      ${list.map((v) => html`<div class="vrow" key=${v.n}><span class="vn">v${v.n}</span><span class="grow"><b>${v.original_name}</b><small>${t('Until {date}', { date: fmtDate(v.replaced) })} · ${fmtSize(v.size)}</small></span>
        <a class="btn icon ghost sm" title=${t('Download')} href=${`/api/documents/${d.id}/versions/${v.n}/file`}><${Icon} n="down" /></a></div>`)}</div>`}</div>`;
}


// ───────────── compartir con un enlace que caduca ─────────────
export function ShareSheet({ d, onClose }) {
  useEsc(onClose);
  const [list, setList] = useState([]), [days, setDays] = useState(7), [url, setUrl] = useState(null), [busy, setBusy] = useState(false);
  const load = () => api(`/documents/${d.id}/shares`).then(setList).catch(() => {}); useEffect(() => { load(); }, []);
  const create = async () => { setBusy(true); const r = await attempt(api(`/documents/${d.id}/shares`, { json: { days } })); setBusy(false); if (r) { setUrl(r.url); load(); buzz(); } };
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast(t('Link copied')); } catch { toast(url, 'warn', 9000); } };
  const share = () => navigator.share?.({ title: d.title, url }).catch(() => {});
  return html`<div class="veil bottom" onMouseDown=${(e) => e.target === e.currentTarget && onClose()}><div class="sheet"><div class="grabber" />
    <h3 class="sheet-title"><small>${t('Share a link')}</small><span class="clamp">${d.title}</span></h3>
    <p class="hint" style="padding-top:0">${t('Anyone with the link can view and download this document, without an account, until it expires.')}</p>
    ${url ? html`<div class="code share-url">${url}</div><div class="row wrap">${'share' in navigator && html`<button class="btn primary" onClick=${share}><${Icon} n="share" />${t('Send…')}</button>`}
        <button class=${cls('btn', !('share' in navigator) && 'primary')} onClick=${copy}><${Icon} n="check" />${t('Copy link')}</button><button class="btn ghost" onClick=${() => setUrl(null)}>${t('Another link')}</button></div>`
      : html`<div class="seg" style="justify-self:start">${[[1, t('1 day')], [7, t('7 days')], [30, t('30 days')]].map(([v, l]) => html`<button class=${days === v ? 'on' : ''} onClick=${() => setDays(v)}>${l}</button>`)}</div>
        <button class="btn primary big" disabled=${busy} onClick=${create}>${busy ? html`<span class="spinner" />` : html`<${Icon} n="share" />`}${t('Create link')}</button>`}
    ${list.length > 0 && html`<h5 class="sub-h" style="margin:10px 6px 2px">${t('Active links')}</h5>${list.map((x) => html`<div class="app-row" key=${x.id}><div class="grow"><b>${t('Expires {date}', { date: fmtDate(x.expires) })}</b>
        <small>${tn(x.views, 'Opened {n} time', 'Opened {n} times')} · ${t('created {date}', { date: fmtDate(x.created) })}</small></div>
        <button class="btn ghost sm danger" onClick=${() => attempt(api(`/shares/${x.id}`, { method: 'DELETE' }), t('Link revoked')).then(load)}>${t('Revoke')}</button></div>`)}`}
  </div></div>`;
}

