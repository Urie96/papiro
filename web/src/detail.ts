import { html } from 'htm/preact';
import { useState, useEffect } from 'preact/hooks';
import { t, tn } from './i18n';
import { cls, autosize, fmtDate, fmtSize } from './utils';
import { Icon } from './icons';
import { useStore, store, api, nav, attempt, ask, undoable, toast, refresh, canWrite, isAdmin, labelOf, folderOf, inboxIds, suggestions } from './core';
import { Tag, Picker, FolderPicker, MenuButton } from './ui';
import { Pages } from './pages';
import { Versions } from './sheets';
import { isOffline, keepOffline } from './offline';

function Prop({ k, icon, children, picker }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { const f = (e) => e.detail === k && setOpen(true); addEventListener('open-prop', f); return () => removeEventListener('open-prop', f); }, []);
  return html`<div class="prop"><div class="k"><${Icon} n=${icon} />${k}</div>
    ${picker && canWrite() ? html`<button class="v" onClick=${() => setOpen(true)}>${children}</button>${open && picker(() => setOpen(false))}` : picker ? html`<div class="v">${children}</div>` : children}</div>`;
}
export function Detail({ id }) {
  const s = useStore(), [d, setD] = useState(null), [tab, setTab] = useState('doc'), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const load = () => api(`/documents/${id}`).then(setD).catch(() => { toast(t('That document no longer exists'), 'bad'); nav({ doc: null }, true); });
  useEffect(() => { setD(null); setTab('doc'); load(); const f = (e) => e.detail.id === id && e.detail.type === 'document.updated' && load(); addEventListener('doc-changed', f); return () => removeEventListener('doc-changed', f); }, [id]);
  if (!d) return html`<section class="detail"><div class="viewer"><div class="viewer-bar"><button class="btn icon ghost" onClick=${() => nav({ doc: null })} title=${t('Back')}><${Icon} n="back" /></button></div><div class="empty"><span class="spinner" /></div></div></section>`;
  const save = async (patch) => { const nd = await attempt(api(`/documents/${id}`, { method: 'PATCH', json: patch })); if (nd) { setD(nd); refresh(); } };
  const pdf = (d.has_archive || d.mime === 'application/pdf') && d.pages > 0, trashed = !!d.deleted_at, ro = !canWrite();
  const mine = isAdmin() || d.owner_id === s.user.id;
  const corr = labelOf('correspondent', d.correspondent_id), type = labelOf('doctype', d.doctype_id), folder = folderOf(d.folder_id);
  const inbox = d.tags.filter((t) => inboxIds().includes(t));
  const words = s.route.q.replace(/"/g, ' ').split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const text = () => words.length ? d.content.split(new RegExp(`(${words.join('|')})`, 'gi')).map((p, i) => (i % 2 ? html`<mark>${p}</mark>` : p)) : d.content;
  const ai = async () => { if (!s.llm) { toast(t('No LLM is configured (PAPIRO_LLM_API_KEY)'), 'warn'); return; } setBusy(true); const nd = await attempt(api(`/documents/${id}/ai`, { method: 'POST' }), t('Classified with AI')); nd && setD(nd); setBusy(false); refresh(); };
  const addNote = async () => { if (note.trim() && await attempt(api(`/documents/${id}/notes`, { json: { text: note } }))) { setNote(''); load(); } };
  const del = async () => {
    if (trashed && !await ask({ title: t('Delete permanently?'), text: t('“{title}” and its files will be removed from the server. This can’t be undone.', { title: d.title }), ok: t('Delete forever'), danger: true })) return;
    const ok = await attempt(api(`/documents/${id}${trashed ? '?permanent=true' : ''}`, { method: 'DELETE' }), trashed ? t('Permanently deleted') : null);
    if (ok !== undefined && !trashed) undoable(t('Moved to trash'), () => api(`/documents/${id}/restore`, { method: 'POST' }));
    nav({ doc: null }, true); refresh();
  };
  const sg = suggestions(d);
  const suggest = async (action, fields?) => {
    const nd = await attempt(api(`/documents/${id}/suggest`, { json: { action, fields } }));
    if (!nd) return;
    setD(nd); refresh();
    if (action === 'refresh' && !suggestions(nd).pend.length) toast(suggestions(nd).auto.length ? t('What was clear has been applied; no suggestions left') : t('No suggestions: there are no similar filed documents yet'), 'warn');
  };
  const file = `/api/documents/${id}/file`, view = tab === 'meta' ? 'doc' : tab;
  const files = [pdf && ['ext', t('Open the PDF in a new tab'), () => window.open(file, '_blank')], ['down', t('Download the original ({size})', { size: fmtSize(d.size) }), () => { location.href = `${file}?variant=original&download=true`; }],
    d.has_archive && ['down', t('Download the PDF with text (OCR)'), () => { location.href = `${file}?variant=archive&download=true`; }],
    ['install', isOffline(id) ? t('Remove from this device') : t('Keep offline on this device'), () => keepOffline(d, !isOffline(id))]];
  return html`<section class=${`detail tab-${tab}`}>
    <div class="viewer">
      <div class="viewer-bar"><button class="btn icon ghost" onClick=${() => nav({ doc: null })} title=${t('Back (Esc)')}><${Icon} n="back" /></button>
        <div class=${cls('seg', !pdf && 'only-narrow')}>${pdf && html`<button class=${tab === 'doc' ? 'on' : ''} onClick=${() => setTab('doc')}>${t('Pages')}</button>`}
          <button class=${tab === 'text' || (!pdf && tab === 'doc') ? 'on' : ''} onClick=${() => setTab(pdf ? 'text' : 'doc')}>${t('Text')}</button>
          <button class=${cls('only-narrow', tab === 'meta' && 'on')} onClick=${() => setTab('meta')}>${t('Details')}</button></div>
        <span class="grow" />
        ${!trashed && html`<button class="btn ghost sm bar-btn" title=${t('Remind me')} onClick=${() => store.set({ remindDoc: d })}><${Icon} n="clock" /><span class="only-wide">${t('Remind me')}</span></button>`}
        ${!ro && !trashed && html`<button class="btn ghost sm bar-btn" title=${t('Share a link')} onClick=${() => store.set({ shareDoc: d })}><${Icon} n="share" /><span class="only-wide">${t('Share')}</span></button>`}
        <${MenuButton} items=${files} icon="down" title=${t('Download')} right cls="btn ghost sm bar-btn"><span class="only-wide">${t('Download')}</span><//></div>
      ${view === 'text' || !pdf ? html`<div class="textview scroll">${d.content ? text() : html`<span class="muted">${t('This document has no extracted text.')}</span>`}</div>`
        : html`<${Pages} id=${id} n=${d.pages} key=${id} />`}
    </div>
    <div class="meta scroll">
      <textarea class="title-input" rows="1" key=${id} defaultValue=${d.title} ref=${autosize} onInput=${(e) => autosize(e.target)} title=${t('Title (tap to edit)')} readonly=${ro} enterkeyhint="done"
        onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }} onBlur=${(e) => !ro && e.target.value.trim() && e.target.value !== d.title && save({ title: e.target.value.trim() })} />
      ${trashed && html`<div class="row"><span class="chip on">${t('In the trash')}</span>${!ro && html`<button class="btn sm" onClick=${async () => { await attempt(api(`/documents/${id}/restore`, { method: 'POST' }), t('Restored')); load(); refresh(); }}><${Icon} n="restore" />${t('Restore')}</button>`}</div>`}
      ${inbox.length > 0 && !trashed && !ro && html`<button class="btn primary" onClick=${() => save({ remove_tags: inbox })}><${Icon} n="check" />${t('Mark as reviewed')} <kbd class="only-wide" style="background:none;border-color:currentColor;color:inherit;opacity:.7">E</kbd></button>`}
      ${sg.pend.length > 0 && !ro && !trashed && html`<div class="suggest"><h5><span class="row"><${Icon} n="spark" />${t('Suggestions')}</span>
          ${sg.pend.length > 1 && html`<button class="btn primary sm" onClick=${() => suggest('accept')}>${t('Accept all')}</button>`}</h5>
        ${sg.pend.map((x) => html`<div class="sg" key=${x.key}><${Icon} n=${x.icon} /><span class="grow"><small>${tn(x.similar, '{label} · {n} match', '{label} · {n} matches', { label: x.label })}</small><b>${x.name}</b></span>
          <button class="btn icon sm ok" title=${t('Accept')} onClick=${() => suggest('accept', [x.key])}><${Icon} n="check" /></button>
          <button class="btn icon ghost sm" title=${t('Dismiss')} onClick=${() => suggest('dismiss', [x.key])}><${Icon} n="x" /></button></div>`)}
        <small class="faint">${t('Based on similar documents you already filed. Computed on your server.')}</small></div>`}
      <div class="props">
        <${Prop} k=${t('Folder')} icon="folder" picker=${(close) => html`<${FolderPicker} value=${d.folder_id} onChange=${(v) => save({ folder_id: v })} onClose=${close} />`}>${folder ? folder.path.replaceAll('/', ' › ') : html`<span class="faint">${t('No folder')}</span>`}<//>
        <${Prop} k=${t('Date')} icon="cal"><input class="v" type="date" value=${d.created} disabled=${ro} onChange=${(e) => e.target.value && save({ created: e.target.value })} /><//>
        <${Prop} k=${t('Correspondent')} icon="user" picker=${(close) => html`<${Picker} kind="correspondent" value=${d.correspondent_id} onChange=${(v) => save({ correspondent_id: v })} onClose=${close} />`}>${corr ? corr.name : html`<span class="faint">${t('Unassigned')}</span>`}<//>
        <${Prop} k=${t('Type')} icon="type" picker=${(close) => html`<${Picker} kind="doctype" value=${d.doctype_id} onChange=${(v) => save({ doctype_id: v })} onClose=${close} />`}>${type ? type.name : html`<span class="faint">${t('Unassigned')}</span>`}<//>
        <${Prop} k=${t('Tags')} icon="tag" picker=${(close) => html`<${Picker} kind="tag" multi value=${d.tags} onChange=${(tags) => save({ tags })} onClose=${close} />`}>
          ${d.tags.length ? d.tags.map((x) => labelOf('tag', x)).filter(Boolean).map((l) => html`<${Tag} l=${l} key=${l.id} onRemove=${!ro && (() => save({ remove_tags: [l.id] }))} />`) : html`<span class="faint">${ro ? t('None') : t('Add…')}</span>`}<//>
        <${Prop} k=${t('Due date')} icon="clock"><input class="v" type="date" value=${d.expires || ''} disabled=${ro} onChange=${(e) => save({ expires: e.target.value || null })} /><//>
        <${Prop} k=${t('Amount')} icon="cash"><input class="v" type="number" inputmode="decimal" step="0.01" min="0" placeholder="—" key=${`${id}-${d.amount}`} disabled=${ro} defaultValue=${d.amount ?? ''} onBlur=${(e) => String(d.amount ?? '') !== e.target.value && save({ amount: e.target.value ? Number(e.target.value) : null })} /><//>
        <${Prop} k=${t('Archive no.')} icon="key"><input class="v" type="number" inputmode="numeric" min="0" placeholder="—" key=${id} disabled=${ro} defaultValue=${d.asn ?? ''} onBlur=${(e) => String(d.asn ?? '') !== e.target.value && save({ asn: e.target.value ? Number(e.target.value) : null })} /><//>
        ${(d.is_private || (mine && !ro)) && html`<${Prop} k=${t('Private')} icon="lock"><label class="v" title=${t('Only the uploader and admins can see it')}><input type="checkbox" checked=${d.is_private} disabled=${!mine || ro} onChange=${(e) => save({ is_private: e.target.checked })} /> ${d.is_private ? t('Only you and admins') : t('Visible to all users')}</label><//>`}
      </div>
      ${!ro && !trashed && html`<div class="row wrap auto-note">${sg.auto.length > 0 && html`<small class="faint grow">${t('Assigned by similarity only: {list}.', { list: sg.auto.map((x) => t('{label} “{name}”', { label: x.label.toLowerCase(), name: x.name })).join(', ') })}</small>`}
        ${!sg.pend.length && html`<button class="btn ghost sm" onClick=${() => suggest('refresh')}><${Icon} n="spark" />${t('Find suggestions')}</button>`}</div>`}
      ${(d.summary || !ro) && html`<div class="section"><h5>${t('Summary')} ${!ro && html`<button class="btn ghost sm" disabled=${busy} onClick=${ai}>${busy ? html`<span class="spinner" />` : html`<${Icon} n="spark" />`}${d.summary ? t('Regenerate') : t('Classify with AI')}</button>`}</h5>
        ${d.summary && html`<div class="summary">${d.summary}</div>`}</div>`}
      ${Object.keys(d.custom).length > 0 && html`<div class="section"><h5>${t('Fields')}</h5><div class="facts">${Object.entries(d.custom).map(([k, v]) => html`<div>${k}: <b>${String(v)}</b></div>`)}</div></div>`}
      <div class="section"><h5>${t('Notes')}</h5>
        ${d.notes.map((n) => html`<div class="note" key=${n.id}>${n.text}<small>${fmtDate(n.created)}</small>${!ro && html`<button title=${t('Delete note')} onClick=${async () => { await attempt(api(`/notes/${n.id}`, { method: 'DELETE' })); load(); }}><${Icon} n="x" /></button>`}</div>`)}
        ${!ro && html`<textarea class="input" rows="2" placeholder=${t('Write a note…')} value=${note} onInput=${(e) => setNote(e.target.value)} onKeyDown=${(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && addNote()} />`}
        ${ro && !d.notes.length && html`<span class="faint">${t('No notes')}</span>`}
        ${note.trim() && html`<button class="btn sm" style="justify-self:start" onClick=${addNote}>${t('Save note')}</button>`}</div>
      <div class="section"><h5>${t('File')}</h5><div class="facts">
        <div><b>${d.original_name}</b></div><div>${fmtSize(d.size)} · ${tn(d.pages, '{n} page', '{n} pages')} · ${d.mime}</div>
        <div>${t('Added {date}', { date: fmtDate(d.added) })}</div><div class="faint" title=${t('SHA-256 of the original')}>${d.sha256.slice(0, 16)}…</div></div>
        ${!trashed && html`<${Versions} d=${d} ro=${ro} />`}
        ${!trashed && html`<button class="btn sm" style="justify-self:start" onClick=${() => store.set({ bundleDoc: d })}><${Icon} n="files" />${t('Add to a bundle')}</button>`}
        ${!ro && (!trashed || isAdmin()) && html`<button class="btn danger sm" style="justify-self:start" onClick=${del}><${Icon} n="trash" />${trashed ? t('Delete permanently') : t('Move to trash')}</button>`}</div>
    </div></section>`;
}

