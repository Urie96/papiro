import { html } from 'htm/preact';
import { useState } from 'preact/hooks';
import { t, tn } from './i18n';
import { cls } from './utils';
import { srv } from './i18n';
import { Icon, ICONS } from './icons';
import { S, useStore, store, nav, HOME, kids, here, canWrite, folderMenu, toggleOpen, dropOn, newFolder, pickFiles, openJobs, isDark, setTheme, pushReady, attempt, api } from './core';
import { currentView, openRoute } from './smart-views';
import { Menu } from './ui';

function FolderNode({ f, depth }) {
  const s = S(), sub = kids(f.id), on = here()?.id === f.id, open = s.open.has(f.id), [menu, setMenu] = useState(false);
  return html`<div class="rel"><div class=${cls('nav folder', on && 'on')} style=${`padding-left:${10 + depth * 16}px`} role="button" tabindex="0" ...${dropOn(f.id)}
      onClick=${() => { nav({ ...HOME, view: 'all', f: f.id }); sub.length && toggleOpen(f.id, true); }} onKeyDown=${(e) => e.key === 'Enter' && e.target === e.currentTarget && nav({ ...HOME, view: 'all', f: f.id })}>
      <button class=${cls('twist', open && 'open', !sub.length && 'none')} title=${open ? t('Collapse') : t('Expand')} onClick=${(e) => { e.stopPropagation(); toggleOpen(f.id); }}><svg class="i t" viewBox="0 0 24 24"><path d=${ICONS.chev} /></svg></button>
      <${Icon} n="folder" /><span class="name">${f.name}</span><span class="count">${f.document_count || ''}</span>
      ${canWrite() && html`<button class="more" title=${t('Folder options')} onClick=${(e) => { e.stopPropagation(); setMenu(!menu); }}><${Icon} n="dots" /></button>`}</div>
    ${menu && html`<${Menu} items=${folderMenu(f)} onClose=${() => setMenu(false)} />`}
    ${open && sub.map((c) => html`<${FolderNode} f=${c} depth=${depth + 1} key=${c.id} />`)}</div>`;
}
export function Sidebar() {
  const s = useStore(), r = s.route, active = s.jobs.filter((j) => j.status === 'queued' || j.status === 'running').length, roots = kids(null);
  const group = (title, kind, key?, icon?) => {
    const items = s.labels[kind].filter((l) => l.document_count > 0 || kind === 'tag');
    return items.length > 0 && html`<details open=${kind === 'tag' || items.length <= 6}><summary>${title}</summary>${items.map((l) => {
      const on = kind === 'tag' ? r.tags.includes(l.id) : r[key] === l.id;
      const go = () => nav(kind === 'tag' ? { tags: on ? r.tags.filter((x) => x !== l.id) : [...r.tags, l.id], doc: null } : { [key]: on ? null : l.id, doc: null });
      return html`<button class=${cls('nav', on && 'on')} onClick=${go}>${kind === 'tag' ? html`<i class="dot" style=${`background:${l.color}`} />` : html`<${Icon} n=${icon} />`}
        <span class="name">${l.name}</span><span class="count">${l.document_count || ''}</span></button>`;
    })}</details>`;
  };
  const view = (v, icon, label, count) => html`<button class=${cls('nav', r.view === v && !here() && 'on')} onClick=${() => nav({ ...HOME, view: v })} ...${v === 'all' ? dropOn(null) : {}}>
    <${Icon} n=${icon} /><span class="name">${label}</span><span class="count">${count || ''}</span></button>`;
  return html`<nav class=${cls('side', s.menu && 'open')}>
    <div class="side-head"><div class="brand"><img class="logo" src="/assets/icon.svg" alt="" />Papiro</div>
      <button class="btn icon ghost only-narrow" title=${t('Close')} onClick=${() => store.set({ menu: false })}><${Icon} n="x" /></button></div>
    ${canWrite() && html`<button class="btn primary big only-wide" onClick=${() => pickFiles()} title=${t('Upload documents (U)')}><${Icon} n="upload" />${t('Upload documents')}<kbd>U</kbd></button>`}
    <div class="side-body scroll">
      ${view('inbox', 'inbox', t('Inbox'), s.stats.inbox)}${view('all', 'files', t('All documents'), s.stats.documents)}
      ${(s.stats.expiring > 0 || r.view === 'expiring') && view('expiring', 'clock', t('Due dates'), s.stats.expiring)}${view('trash', 'trash', t('Trash'), s.stats.trash)}
      <button class="nav" onClick=${() => store.set({ bundles: 'list', menu: false })}><${Icon} n="files" /><span class="name">${t('Bundles')}</span></button>
      <h4>${t('Folders')}${canWrite() && html`<button title=${t('New folder')} onClick=${() => newFolder()}><${Icon} n="plus" /></button>`}</h4>
      ${roots.map((f) => html`<${FolderNode} f=${f} depth=${0} key=${f.id} />`)}
      ${!roots.length && s.meta && html`<button class="nav hint" disabled=${!canWrite()} onClick=${() => newFolder()}><${Icon} n="folder" /><span class="name">${canWrite() ? t('Create your first folder') : t('No folders yet')}</span></button>`}
      ${s.views.length > 0 && html`<h4>${t('Smart folders')}</h4>${s.views.map((v) => html`<button class=${cls('nav', currentView()?.id === v.id && 'on')} key=${v.id} onClick=${() => { store.set({ menu: false }); openRoute(v.route); }}>
        <span class="view-ico"><${Icon} n="spark" /></span><span class="name">${v.name}</span><span class="count">${v.count || ''}</span></button>`)}`}
      ${group(t('Tags'), 'tag')}${group(t('Correspondents'), 'correspondent', 'c', 'user')}${group(t('Types'), 'doctype', 't', 'type')}
    </div>
    <div class="side-foot">
      <button class="nav only-wide" onClick=${openJobs}>${active ? html`<span class="spinner" />` : html`<${Icon} n="activity" />`}
        <span class="name">${active ? t('Processing {n}…', { n: active }) : t('Activity')}</span>${s.stats.failed > 0 && html`<span class="count" style="color:var(--danger)" title=${t('Failed jobs')}>${s.stats.failed}</span>`}</button>
      ${s.install && html`<button class="nav" onClick=${() => { s.install.prompt(); store.set({ install: null, menu: false }); }}><${Icon} n="install" /><span class="name">${t('Install Papiro')}</span></button>`}
      ${pushReady() && html`<button class="nav only-narrow" onClick=${() => store.set({ modal: 'settings:notifications', menu: false })}><${Icon} n="bell" /><span class="name">${t('Notifications')}</span></button>`}
      <button class="nav" onClick=${() => store.set({ modal: 'settings', menu: false })}><${Icon} n="settings" /><span class="name">${t('Settings')}</span><span class="count only-wide"><kbd>,</kbd></span></button>
      <button class="nav" onClick=${() => setTheme(isDark() ? 'light' : 'dark')}><${Icon} n=${isDark() ? 'sun' : 'moon'} /><span class="name">${isDark() ? t('Light mode') : t('Dark mode')}</span></button>
    </div></nav>`;
}

/** Barra inferior del móvil. */
export function Tabbar() {
  const s = useStore(), r = s.route, active = s.jobs.filter((j) => j.status === 'queued' || j.status === 'running').length;
  const go = (v) => { store.set({ jobsOpen: false }); nav({ ...HOME, view: v }); };
  return html`<nav class="tabbar only-narrow">
    <button class=${cls('tab', r.view === 'all' && !s.jobsOpen && !s.menu && 'on')} onClick=${() => go('all')}><${Icon} n="files" /><span>${t('Archive')}</span></button>
    <button class=${cls('tab', r.view === 'inbox' && !s.jobsOpen && !s.menu && 'on')} onClick=${() => go('inbox')}><${Icon} n="inbox" /><span>${t('short|Inbox')}</span>${s.stats.inbox > 0 && html`<i class="badge">${s.stats.inbox}</i>`}</button>
    ${canWrite() ? html`<button class="fab" title=${t('Add documents')} onClick=${() => store.set({ sheet: 'upload' })}><${Icon} n="plus" /></button>` : html`<span />`}
    <button class=${cls('tab', s.jobsOpen && 'on')} onClick=${openJobs}>${active ? html`<span class="spinner" />` : html`<${Icon} n="activity" />`}<span>${t('Activity')}</span>${s.stats.failed > 0 && html`<i class="badge bad">${s.stats.failed}</i>`}</button>
    <button class=${cls('tab', s.menu && 'on')} onClick=${() => store.set({ menu: true })}><${Icon} n="menu" /><span>${t('More')}</span></button></nav>`;
}
export function UploadSheet() {
  const close = () => store.set({ sheet: null }), folder = here();
  return html`<div class="veil bottom" onMouseDown=${(e) => e.target === e.currentTarget && close()}><div class="sheet"><div class="grabber" />
    <h3>${folder ? t('Add to “{name}”', { name: folder.name }) : t('Add to Papiro')}</h3>
    <button class="big-opt" onClick=${() => { close(); store.set({ scan: true }); }}><span class="ico"><${Icon} n="camera" /></span><span><b>${t('Scan a document')}</b><small>${t('Finds the edges, straightens the page and joins several pages into one PDF.')}</small></span></button>
    <button class="big-opt" onClick=${() => { close(); pickFiles(); }}><span class="ico"><${Icon} n="upload" /></span><span><b>${t('Choose files')}</b><small>${t('PDF, photos, Word, Excel, PowerPoint or text.')}</small></span></button>
    <p class="hint">${t('With Papiro installed on your phone, you can also use “Share” from any other app.')}</p></div></div>`;
}

export function Jobs() {
  const s = useStore();
  const icon = { queued: html`<span class="faint">◦</span>`, running: html`<span class="spinner" />`, done: html`<span class="ok"><${Icon} n="check" /></span>`, duplicate: html`<span class="warn">⧉</span>`, failed: html`<span class="bad"><${Icon} n="x" /></span>` };
  const label = { queued: t('Queued'), running: t('Extracting text…'), done: t('Done'), duplicate: t('Already in the archive'), failed: t('Failed') };
  const reload = () => api('/jobs').then((jobs) => store.set({ jobs }));
  const close = () => store.set({ jobsOpen: false });
  return html`<div class="veil bottom" onMouseDown=${(e) => e.target === e.currentTarget && close()}><div class="jobs scroll"><div class="grabber" />
    <div class="jobs-head"><b>${t('Activity')}</b><button class="btn icon ghost sm" onClick=${close} title=${t('Close')}><${Icon} n="x" /></button></div>
    ${!s.jobs.length && html`<div class="job muted"><span /><div>${t('Nothing has been processed yet. Upload a file to get started.')}</div></div>`}
    ${s.jobs.slice(0, 40).map((j) => html`<div class="job" key=${j.id}>${icon[j.status]}<div class="grow"><div class="name">${j.filename}</div>
      <small>${label[j.status]}${j.error && j.status === 'failed' ? ` — ${srv(j.error.split('\n')[0])}` : ''}
        ${j.doc_id ? html` · <a href="#" onClick=${(e) => { e.preventDefault(); nav({ doc: j.doc_id }); close(); }}>${t('open')}</a>` : ''}</small>
      ${j.status === 'failed' && canWrite() && html`<div class="row wrap" style="margin-top:7px">
        ${j.can_retry && html`<button class="btn sm" onClick=${() => attempt(api(`/jobs/${j.id}/retry`, { method: 'POST' }), t('Retrying…')).then(reload)}>${t('Retry')}</button>`}
        <button class="btn ghost sm" onClick=${() => attempt(api(`/jobs/${j.id}`, { method: 'DELETE' })).then(reload)}>${t('Dismiss')}</button>
        ${j.can_retry && html`<span class="faint">${t('The file was kept')}</span>`}</div>`}
    </div></div>`)}
  </div></div>`;
}

