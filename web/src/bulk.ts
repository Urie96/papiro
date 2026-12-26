import { html } from 'htm/preact';
import { useState } from 'preact/hooks';
import { t, tn } from './i18n';
import { Icon } from './icons';
import { useStore, store, api, attempt, ask, toast, refresh, bulk, bulkApi, restoreField, docById, inboxIds, markReviewed, trashDocs, moveTo, suggestions, isAdmin } from './core';
import { FolderPicker, Picker } from './ui';
import { retitle } from './titles';

// ───────────── edición masiva ─────────────
export function BulkBar() {
  const s = useStore(), [pop, setPop] = useState(null), ids = s.picked, trash = s.route.view === 'trash';
  const btn = (key, icon, label, kind, apply?) => html`<span class="rel"><button class="btn sm" onClick=${() => setPop(pop === key ? null : key)}><${Icon} n=${icon} />${label}</button>
    ${pop === key && (kind === 'folder' ? html`<${FolderPicker} value=${-1} onClose=${() => setPop(null)} onChange=${(v) => moveTo(ids, v)} />`
      : html`<${Picker} kind=${kind} multi=${kind === 'tag'} value=${kind === 'tag' ? [] : null} onClose=${() => setPop(null)} onChange=${(v, l) => { apply(v, l); setPop(null); }} />`)}</span>`;
  const withSug = s.docs.filter((d) => ids.has(d.id) && suggestions(d).pend.length);
  const acceptAll = async () => { await Promise.all(withSug.map((d) => attempt(api(`/documents/${d.id}/suggest`, { json: { action: 'accept' } })))); toast(tn(withSug.length, 'Suggestions accepted on {n} document', 'Suggestions accepted on {n} documents')); store.set({ picked: new Set() }); refresh(); };
  const purge = async () => await ask({ title: tn(ids.size, 'Permanently delete {n} document?', 'Permanently delete {n} documents?'), text: t('They’ll be removed from the server along with their files. This can’t be undone.'), ok: t('Delete forever'), danger: true }) && bulk(ids, { action: 'purge' }, t('Documents permanently deleted'));
  return html`<div class="bulk"><span>${tn(ids.size, '{n} document selected', '{n} documents selected')}</span><span class="sep" />
    ${trash ? html`<button class="btn sm" onClick=${() => bulk(ids, { action: 'restore' }, t('Documents restored'))}><${Icon} n="restore" />${t('Restore')}</button>
      ${isAdmin() && html`<button class="btn sm" onClick=${purge}><${Icon} n="trash" />${t('Delete forever')}</button>`}`
    : html`${withSug.length > 0 && html`<button class="btn sm" onClick=${acceptAll}><${Icon} n="spark" />${t('Accept suggestions')}</button>`}${btn('f', 'folder', t('Move'), 'folder')}
      ${btn('tag', 'tag', t('Add tag'), 'tag', (v, l) => { const fresh = [...ids].filter((id) => !docById(id)?.tags.includes(l.id)); bulk(ids, { add_tags: [l.id] }, t('Tag “{name}” added', { name: l.name }), () => bulkApi(fresh, { remove_tags: [l.id] })); })}
      ${btn('c', 'user', t('Correspondent'), 'correspondent', (v, l) => bulk(ids, { correspondent_id: l.id }, t('Correspondent: {name}', { name: l.name }), restoreField([...ids], 'correspondent_id')))}
      ${btn('t', 'type', t('Type'), 'doctype', (v, l) => bulk(ids, { doctype_id: l.id }, t('Type: {name}', { name: l.name }), restoreField([...ids], 'doctype_id')))}
      ${inboxIds().length > 0 && html`<button class="btn sm" onClick=${() => markReviewed(ids)}><${Icon} n="check" />${t('Reviewed')}</button>`}
      <button class="btn sm" title=${t('Apply the title template (Settings → Titles)')} onClick=${() => retitle(ids)}><${Icon} n="edit" />${t('Auto title')}</button>
      <button class="btn sm" onClick=${() => trashDocs(ids)}><${Icon} n="trash" />${t('Trash')}</button>`}
    <span class="sep" /><button class="btn icon sm" title=${t('Clear selection (Esc)')} onClick=${() => store.set({ picked: new Set() })}><${Icon} n="x" /></button></div>`;
}

