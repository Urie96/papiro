import { html } from 'htm/preact';
import { useState, useEffect, useMemo } from 'preact/hooks';
import { t, tn, LANG } from './i18n';
import { cls, debounce, fmtDate, useEsc } from './utils';
import { Icon } from './icons';
import { useStore, store, api, nav, attempt, ask, toast, buzz, undoable, folderOf } from './core';
import { MenuButton } from './ui';

const BUNDLE_TEMPLATES = () => [
  [t('Renting a place'), [t('ID'), t('Proof of address'), t('Last 3 pay slips'), t('Bank statements'), t('Guarantor ID')]],
  [t('Loan or credit'), [t('ID'), t('Proof of address'), t('Bank statements'), t('Tax return'), t('Proof of income')]],
  [t('Visa or passport'), [t('Passport'), t('Photo'), t('Bank statements'), t('Proof of employment'), t('Itinerary')]],
  [t('Empty'), []],
];
async function newBundle() {
  const name = await ask({ title: t('New bundle'), text: t('A bundle gathers what a procedure asks for: you check off what you have and send it all at once.'), input: true, placeholder: t('e.g. Renting the apartment'), ok: t('Next') });
  if (!name) return null;
  const tpl = await new Promise((resolve) => store.set({ pickTemplate: resolve }));
  const b = await attempt(api('/bundles', { json: { name, items: tpl || [] } }));
  if (b) store.set({ bundles: b.id });
  return b;
}
export function TemplatePick() {
  const s = useStore(), done = (v) => { s.pickTemplate(v); store.set({ pickTemplate: null }); };
  return html`<div class="veil bottom" onMouseDown=${(e) => e.target === e.currentTarget && done([])}><div class="sheet"><div class="grabber" />
    <h3>${t('Start from a checklist?')}</h3>
    ${BUNDLE_TEMPLATES().map(([name, items]) => html`<button class="big-opt" onClick=${() => done(items)}><span class="ico"><${Icon} n=${items.length ? 'check' : 'plus'} /></span>
      <span><b>${name}</b><small>${items.length ? items.join(' · ') : t('You add the requirements yourself')}</small></span></button>`)}</div></div>`;
}
/** Buscar un documento para un requisito. */
function DocChooser({ title, onPick, onClose }) {
  useEsc(onClose);
  const [q, setQ] = useState(''), [items, setItems] = useState([]);
  const search = useMemo(() => debounce((q) => api(`/documents?limit=30${q ? '&q=' + encodeURIComponent(q) : ''}`).then((r) => setItems(r.items)).catch(() => {}), 160), []);
  useEffect(() => { search(q); }, [q]);
  return html`<div class="veil bottom" onMouseDown=${(e) => e.target === e.currentTarget && onClose()}><div class="sheet chooser"><div class="grabber" />
    <h3 class="sheet-title"><small>${t('Choose a document')}</small><span class="clamp">${title}</span></h3>
    <div class="search"><${Icon} n="search" /><input type="search" placeholder=${t('Search documents…')} value=${q} onInput=${(e) => setQ(e.target.value)} /></div>
    <div class="choose-list scroll">${items.map((d) => html`<button class="app-row" key=${d.id} onClick=${() => onPick(d)}>
        ${d.has_thumb ? html`<img class="thumb" src=${`/api/documents/${d.id}/thumb?v=2`} alt="" />` : html`<div class="thumb">${d.original_name.split('.').pop()}</div>`}
        <span class="grow" style="text-align:left"><b>${d.title}</b><small>${fmtDate(d.created)}${d.folder_id && folderOf(d.folder_id) ? ' · ' + folderOf(d.folder_id).name : ''}</small></span></button>`)}
      ${!items.length && html`<p class="faint" style="padding:12px 6px">${t('No results')}</p>`}</div></div></div>`;
}
export function Bundles() {
  const s = useStore(), [list, setList] = useState(null), [b, setB] = useState(null), [choose, setChoose] = useState(null), [label, setLabel] = useState(''), [share, setShare] = useState(false);
  const id = typeof s.bundles === 'number' ? s.bundles : null;
  const close = () => store.set({ bundles: null });
  const loadList = () => api('/bundles').then(setList).catch(() => setList([]));
  const load = () => id && api(`/bundles/${id}`).then(setB).catch(() => store.set({ bundles: 'list' }));
  useEffect(() => { setB(null); id ? load() : loadList(); }, [id]);
  const patchItem = async (item, json) => { const nb = await attempt(api(`/bundle-items/${item.id}`, { method: 'PATCH', json })); nb && setB(nb); };
  const addItem = async (e) => { e.preventDefault(); if (!label.trim()) return; const nb = await attempt(api(`/bundles/${id}/items`, { json: { label } })); if (nb) { setB(nb); setLabel(''); } };
  const removeItem = async (item) => { const nb = await attempt(api(`/bundle-items/${item.id}`, { method: 'DELETE' })); if (nb) { setB(nb); undoable(t('Requirement removed'), () => api(`/bundles/${id}/items`, { json: { label: item.label, doc_id: item.document?.id ?? null } }).then(load)); } };
  const rename = async () => { const name = await ask({ title: t('Rename'), input: true, value: b.name, ok: t('Save') }); if (name) { const nb = await attempt(api(`/bundles/${id}`, { method: 'PATCH', json: { name } })); nb && setB(nb); } };
  const remove = async () => { if (await ask({ title: t('Delete the bundle “{name}”?', { name: b.name }), text: t('Its documents are kept; only the checklist is deleted.'), ok: t('Delete'), danger: true })) { await attempt(api(`/bundles/${id}`, { method: 'DELETE' }), t('Bundle deleted')); store.set({ bundles: 'list' }); } };
  const open = (d) => { close(); nav({ doc: d.id }); };
  if (!id) return html`<div class="fullpage"><div class="scan-bar light"><button class="btn icon ghost" title=${t('Close')} onClick=${close}><${Icon} n="back" /></button><b class="grow">${t('Bundles')}</b>
      <button class="btn primary sm" onClick=${newBundle}><${Icon} n="plus" />${t('New')}</button></div>
    <div class="fp-body scroll">${!list ? html`<span class="spinner" />` : !list.length ? html`<div class="empty"><div><div class="big"><${Icon} n="files" /></div><h3>${t('No bundles yet')}</h3>
        <div>${t('Renting a place, a loan, a visa: put together the documents a procedure asks for, see what’s missing and send them all as a .zip or a link.')}</div>
        <button class="btn primary" onClick=${newBundle}><${Icon} n="plus" />${t('New bundle')}</button></div></div>`
      : list.map((x) => html`<button class="bundle-card" key=${x.id} onClick=${() => store.set({ bundles: x.id })}><span class="grow"><b>${x.name}</b>
          <small>${x.total ? t('{done} of {total} ready', { done: x.done, total: x.total }) : t('Empty')} · ${fmtDate(x.updated)}</small>
          <span class="bar"><i style=${`width:${x.total ? (x.done / x.total) * 100 : 0}%`} /></span></span><${Icon} n="chev" /></button>`)}</div></div>`;
  if (!b) return html`<div class="fullpage"><div class="scan-bar light"><button class="btn icon ghost" onClick=${() => store.set({ bundles: 'list' })}><${Icon} n="back" /></button></div><div class="fp-body"><span class="spinner" /></div></div>`;
  const done = b.items.filter((i) => i.document).length, lang = LANG;
  return html`<div class="fullpage"><div class="scan-bar light"><button class="btn icon ghost" title=${t('Bundles')} onClick=${() => store.set({ bundles: 'list' })}><${Icon} n="back" /></button>
      <b class="grow" onClick=${rename}>${b.name}</b><${MenuButton} items=${[['edit', t('Rename'), rename], ['trash', t('Delete bundle'), remove, true]]} title=${t('Options')} right cls="btn icon ghost" /></div>
    <div class="fp-body scroll">
      <div class="progress"><b>${b.items.length ? t('{done} of {total} ready', { done, total: b.items.length }) : t('Add what the procedure asks for')}</b><span class="bar"><i style=${`width:${b.items.length ? (done / b.items.length) * 100 : 0}%`} /></span></div>
      <div class="checklist">${b.items.map((it) => html`<div class=${cls('check-row', it.document && 'ok')} key=${it.id}>
          <span class="tick">${it.document ? html`<${Icon} n="check" />` : ''}</span>
          <div class="grow"><b>${it.label}</b>${it.document ? html`<button class="linkish" onClick=${() => open(it.document)}>${it.document.title}</button>` : html`<small>${t('Missing')}</small>`}</div>
          ${it.document ? html`<${MenuButton} items=${[['files', t('Choose another document'), () => setChoose(it)], ['x', t('Leave it pending'), () => patchItem(it, { doc_id: null })], ['trash', t('Remove requirement'), () => removeItem(it), true]]} title=${t('Options')} right />`
            : html`<button class="btn sm" onClick=${() => setChoose(it)}>${t('Choose')}</button>`}</div>`)}</div>
      <form class="row add-req" onSubmit=${addItem}><input class="input" placeholder=${t('Add a requirement (e.g. Proof of address)')} value=${label} onInput=${(e) => setLabel(e.target.value)} /><button class="btn" disabled=${!label.trim()}><${Icon} n="plus" /></button></form>
      ${b.shares.length > 0 && html`<h5 class="sub-h">${t('Active links')}</h5>${b.shares.map((x) => html`<div class="app-row" key=${x.id}><div class="grow"><b>${t('Expires {date}', { date: fmtDate(x.expires) })}</b>
        <small>${tn(x.views, 'Opened {n} time', 'Opened {n} times')}</small></div><button class="btn ghost sm danger" onClick=${() => attempt(api(`/bundle-shares/${x.id}`, { method: 'DELETE' }), t('Link revoked')).then(load)}>${t('Revoke')}</button></div>`)}`}
    </div>
    <div class="fp-foot"><a class=${cls('btn', !done && 'disabled')} href=${done ? `/api/bundles/${id}/zip?lang=${lang}` : null} onClick=${(e) => !done && e.preventDefault()}><${Icon} n="down" />${t('Download .zip')}</a>
      <button class="btn primary" disabled=${!done} onClick=${() => setShare(true)}><${Icon} n="share" />${t('Share a link')}</button></div>
    ${choose && html`<${DocChooser} title=${choose.label} onClose=${() => setChoose(null)} onPick=${(d) => { setChoose(null); patchItem(choose, { doc_id: d.id }); buzz(); }} />`}
    ${share && html`<${LinkSheet} title=${b.name} create=${(days) => api(`/bundles/${id}/shares`, { json: { days } })} onClose=${() => { setShare(false); load(); }}
      text=${t('Whoever has the link sees the documents you checked off and can download them one by one or all as a .zip, until it expires.')} />`}</div>`;
}
/** Crear un enlace que caduca (expedientes). */
function LinkSheet({ title, text, create, onClose }) {
  useEsc(onClose);
  const [days, setDays] = useState(7), [url, setUrl] = useState(null), [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); const r = await attempt(create(days)); setBusy(false); if (r) { setUrl(r.url); buzz(); } };
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast(t('Link copied')); } catch { toast(url, 'warn', 9000); } };
  return html`<div class="veil bottom" onMouseDown=${(e) => e.target === e.currentTarget && onClose()}><div class="sheet"><div class="grabber" />
    <h3 class="sheet-title"><small>${t('Share a link')}</small><span class="clamp">${title}</span></h3><p class="hint" style="padding-top:0">${text}</p>
    ${url ? html`<div class="code share-url">${url}</div><div class="row wrap">${'share' in navigator && html`<button class="btn primary" onClick=${() => navigator.share({ title, url }).catch(() => {})}><${Icon} n="share" />${t('Send…')}</button>`}
        <button class=${cls('btn', !('share' in navigator) && 'primary')} onClick=${copy}><${Icon} n="check" />${t('Copy link')}</button></div>`
      : html`<div class="seg" style="justify-self:start">${[[1, t('1 day')], [7, t('7 days')], [30, t('30 days')]].map(([v, l]) => html`<button class=${days === v ? 'on' : ''} onClick=${() => setDays(v)}>${l}</button>`)}</div>
        <button class="btn primary big" disabled=${busy} onClick=${go}>${busy ? html`<span class="spinner" />` : html`<${Icon} n="share" />`}${t('Create link')}</button>`}</div></div>`;
}
/** Desde un documento: añadirlo a un expediente (a un requisito pendiente, o como requisito nuevo). */
export function AddToBundle({ d, onClose }) {
  useEsc(onClose);
  const [list, setList] = useState(null), [b, setB] = useState(null);
  useEffect(() => { api('/bundles').then(setList).catch(() => setList([])); }, []);
  useEffect(() => { b?.id && !b.items && api(`/bundles/${b.id}`).then(setB); }, [b?.id]);
  const attach = async (item) => {
    const r = item ? await attempt(api(`/bundle-items/${item.id}`, { method: 'PATCH', json: { doc_id: d.id } })) : await attempt(api(`/bundles/${b.id}/items`, { json: { doc_id: d.id } }));
    if (r) { buzz(); toast(t('Added to “{name}”', { name: b.name })); onClose(); }
  };
  return html`<div class="veil bottom" onMouseDown=${(e) => e.target === e.currentTarget && onClose()}><div class="sheet"><div class="grabber" />
    <h3 class="sheet-title"><small>${t('Add to a bundle')}</small><span class="clamp">${b ? b.name : d.title}</span></h3>
    ${!list ? html`<span class="spinner" />` : !b ? html`${list.map((x) => html`<button class="big-opt" key=${x.id} onClick=${() => setB(x)}><span class="ico"><${Icon} n="files" /></span>
          <span><b>${x.name}</b><small>${t('{done} of {total} ready', { done: x.done, total: x.total })}</small></span></button>`)}
        <button class="big-opt" onClick=${async () => { onClose(); const nb = await newBundle(); nb && api(`/bundles/${nb.id}/items`, { json: { doc_id: d.id } }); }}><span class="ico"><${Icon} n="plus" /></span><span><b>${t('New bundle')}</b><small>${t('And add this document to it')}</small></span></button>`
      : !b.items ? html`<span class="spinner" />` : html`<p class="hint" style="padding-top:0">${t('Which requirement does it fulfil?')}</p>
        ${b.items.filter((i) => !i.document).map((i) => html`<button class="big-opt" key=${i.id} onClick=${() => attach(i)}><span class="ico"><${Icon} n="check" /></span><span><b>${i.label}</b><small>${t('Missing')}</small></span></button>`)}
        <button class="big-opt" onClick=${() => attach(null)}><span class="ico"><${Icon} n="plus" /></span><span><b>${t('As a new requirement')}</b><small>${d.title}</small></span></button>`}
  </div></div>`;
}

