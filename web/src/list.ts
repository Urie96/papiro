import { html } from 'htm/preact';
import { useState, useEffect, useRef, useMemo } from 'preact/hooks';
import { t, tn } from './i18n';
import { cls, debounce, fmtDate } from './utils';
import { Icon } from './icons';
import { S, useStore, store, nav, HOME, here, kids, folderOf, labelOf, openFolder, back, canWrite, touch, suggestions, DND, dropOn, armCarry, newFolder, folderMenu, addDocs, loadDocs } from './core';
import { Tag, Picker, MenuButton, Layer, usePop } from './ui';
import { Avatar, PeopleChips } from './people';
import { currentView, saveView, deleteView, ViewCard } from './smart-views';

// ───────────── lista ─────────────
function Snippet({ text }) {
  return text.split(/\u0001(.*?)\u0002/s).map((part, i) => (i % 2 ? html`<mark>${part}</mark>` : part));
}
let pressTimer: any = 0, pressed = false;
function DocRow({ d, i }) {
  const s = S(), open = s.route.doc === d.id, picked = s.picked.has(d.id);
  const corr = labelOf('correspondent', d.correspondent_id), type = labelOf('doctype', d.doctype_id), folder = d.folder_id !== here()?.id && folderOf(d.folder_id);
  const click = (e) => {
    if (pressed) { pressed = false; return; }
    if (e.metaKey || e.ctrlKey || e.target.closest('.check') || (touch && s.picked.size)) return togglePick(d.id, i, e.shiftKey);
    if (e.shiftKey) return togglePick(d.id, i, true);
    store.set({ cur: i }); nav({ doc: d.id });
  };
  // En pantallas táctiles, mantener pulsado selecciona; después cada toque añade o quita.
  const down = (e) => { const { clientX: x, clientY: y } = e; if (e.pointerType !== 'mouse' && canWrite()) pressTimer = setTimeout(() => { pressed = true; navigator.vibrate?.(10); if (!S().picked.has(d.id)) togglePick(d.id, i); armCarry(x, y); }, 480); };
  const up = () => clearTimeout(pressTimer);
  const drag = (e) => { const ids = picked ? [...s.picked] : [d.id]; e.dataTransfer.setData(DND, ids.join(',')); e.dataTransfer.effectAllowed = 'move'; };
  return html`<div class=${cls('doc', i === s.cur && 'cur', open && 'open', picked && 'picked', i < 18 && 'enter', s.fresh.has(d.id) && 'fresh')} style=${i < 18 ? `--i:${i}` : ''} data-i=${i} onClick=${click} draggable=${!touch && canWrite()} onDragStart=${drag}
      onPointerDown=${down} onPointerUp=${up} onPointerCancel=${up} onPointerLeave=${up} onContextMenu=${(e) => touch && e.preventDefault()}>
    ${d.has_thumb ? html`<img class="thumb" loading="lazy" draggable=${false} src=${`/api/documents/${d.id}/thumb?v=2`} alt="" />` : html`<div class="thumb">${d.original_name.split('.').pop()}</div>`}
    <span class="check"><${Icon} n="check" /></span>
    <div class="body"><div class="title">${d.is_private && html`<${Icon} n="lock" />`}${s.layout === 'cards' && corr && html`<span class="corr" style=${`--c:${corr.color}`}>${corr.name}: </span>`}${d.title}${suggestions(d).pend.length > 0 && html`<span class="hint-dot" title=${t('Has suggestions')}><${Icon} n="spark" /></span>`}</div>
      ${s.layout === 'cards'
        ? (type && html`<div class="sub card-type"><${Icon} n="type" />${type.name}</div>`)
        : (d.snippet ? html`<div class="snip"><${Snippet} text=${d.snippet} /></div>` : html`<div class="sub">${folder && html`<${Icon} n="folder" />`}${[folder?.name, corr?.name, type?.name, d.pages > 1 && tn(d.pages, '{n} page', '{n} pages')].filter(Boolean).join(' · ') || d.original_name}</div>`)}
      ${d.tags.length > 0 && html`<div class="tags">${d.tags.map((x) => labelOf('tag', x)).filter(Boolean).sort((a, b) => b.is_person - a.is_person).map((l) => l.is_person ? html`<${Avatar} l=${l} key=${l.id} size=${20} />` : html`<${Tag} l=${l} key=${l.id} />`)}</div>`}
      ${s.layout === 'cards' && html`<div class="date"><${Icon} n="cal" />${fmtDate(d.created)}</div>`}
    </div>${s.layout !== 'cards' && html`<div class="date">${fmtDate(d.created)}</div>`}</div>`;
}
let anchor = 0;
export function togglePick(id: any, i: number, range?: boolean) {
  const { picked, docs } = S(), next = new Set(picked);
  if (range) for (let k = Math.min(anchor, i); k <= Math.max(anchor, i); k++) next.add(docs[k].id);
  else { next.has(id) ? next.delete(id) : next.add(id); anchor = i; }
  store.set({ picked: next, cur: i });
}
/** Una carpeta que parece carpeta: los últimos documentos asoman por arriba y al tocarla se abre. */
function FolderCard({ f }) {
  const sub = kids(f.id).length, papers = f.preview || [];
  const hide = (e) => e.target.remove();
  return html`<button class="fcard" data-folder=${f.id} onClick=${() => openFolder(f.id)} ...${dropOn(f.id)} title=${f.path}>
    <span class="fc-back" />
    <span class="fc-papers">${papers.map((id, k) => html`<i key=${id} style=${`--k:${k};--n:${papers.length}`}><img loading="lazy" decoding="async" draggable=${false} src=${`/api/documents/${id}/thumb?v=2`} alt="" onError=${hide} /></i>`)}</span>
    <span class="fc-front"><span class="name">${f.name}</span>
      <small>${tn(f.document_count, '{n} document', '{n} documents')}${sub ? ' · ' + tn(sub, '{n} folder', '{n} folders') : ''}</small></span></button>`;
}
function Crumbs({ f }) {
  const chain = [];
  for (let x = f; x && chain.length < 64; x = folderOf(x.parent_id)) chain.unshift(x);
  return html`<div class="crumbs"><button onClick=${() => nav({ f: null, doc: null })} ...${dropOn(null)}>${t('Archive')}</button>
    ${chain.slice(0, -1).map((x) => html`<${Icon} n="chev" /><button onClick=${() => nav({ f: x.id, doc: null })} ...${dropOn(x.id)}>${x.name}</button>`)}<${Icon} n="chev" /></div>`;
}

/** Un solo botón de fecha: abre los dos campos (desde / hasta) en un desplegable. */
function DateRangePicker({ from, to, onChange, onClose }) {
  const ref = usePop(onClose);
  return html`<${Layer}><div class="pop-scrim" /><div class="pop date-pop" ref=${ref} onClick=${(e) => e.stopPropagation()}>
    <label class="date-row" onPointerDown=${openDatePicker}><span>${t('From')}</span><input type="date" value=${from} onChange=${(e) => onChange({ from: e.target.value })} /></label>
    <label class="date-row" onPointerDown=${openDatePicker}><span>${t('To')}</span><input type="date" value=${to} onChange=${(e) => onChange({ to: e.target.value })} /></label>
  </div><//>`;
}
export function Main() {
  const s = useStore(), r = s.route, input = useRef<any>(), [pop, setPop] = useState(null), folder = here();
  const setQ = useMemo(() => debounce((q) => nav({ q, doc: S().route.doc }, true), 110), []);
  useEffect(() => { if (input.current && input.current.value !== r.q && document.activeElement !== input.current) input.current.value = r.q; }, [r.q]);
  useEffect(() => { !touch && document.querySelector(`.doc[data-i="${s.cur}"]`)?.scrollIntoView({ block: 'nearest' }); }, [s.cur]);
  // Una carpeta borrada (aquí o en otro dispositivo) deja de existir: se vuelve a la raíz.
  // (Se lee el estado vivo: el efecto corre después del render y las carpetas pueden haber llegado entretanto.)
  useEffect(() => { const now = S().route; if (S().meta && now.f && now.view === 'all' && !folderOf(now.f)) nav({ f: null }, true); });
  const more = useRef<any>();
  useEffect(() => { const io = new IntersectionObserver((e) => e[0].isIntersecting && !S().loading && S().docs.length < S().total && loadDocs(true)); more.current && io.observe(more.current); return () => io.disconnect(); });
  const view = currentView();
  const title = view ? view.name : folder ? folder.name : { inbox: t('Inbox'), all: t('All documents'), trash: t('Trash') }[r.view];
  const filtered = r.q || r.tags.length || r.c || r.t || r.from || r.to;
  const browsing = r.view === 'all' && !filtered, tiles = browsing ? kids(r.f) : [];
  const corr = labelOf('correspondent', r.c), type = labelOf('doctype', r.t);
  const sorts = [['', r.q ? t('Relevance') : t('Newest')], ['created:asc', t('Oldest')], ['added:desc', t('Recently added')], ['title:asc', t('Title A–Z')]];
  const filter = (key, kind, icon, label, value, onChange, multi?) => html`<span class="rel"><button class="chip" onClick=${() => setPop(pop === key ? null : key)}><${Icon} n=${icon} />${label}</button>
    ${pop === key && html`<${Picker} kind=${kind} multi=${multi} value=${value} onChange=${onChange} onClose=${() => setPop(null)} />`}</span>`;
  const empty = filtered ? ['search', t('Nothing matches your search'), t('Try other words or remove a filter.')]
    : folder ? ['folder', t('This folder is empty'), canWrite() ? t('Anything you upload while here is saved in this folder. You can also move documents from their details.') : t('There are no documents here yet.')]
    : r.view === 'inbox' ? ['inbox', t('Inbox zero'), t('New items you haven’t reviewed yet will show up here.')]
    : r.view === 'trash' ? ['trash', t('The trash is empty'), t('What you delete stays here until you restore it or delete it for good.')]
    : ['upload', t('Your archive is empty'), touch ? t('Tap + to photograph a document or choose files.') : t('Drag your PDFs, photos or Office documents here to get started.')];
  return html`<main class="main">
    <div class="topbar">
      <div class="row"><div class="search grow"><${Icon} n="search" />
          <input ref=${input} id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder=${folder ? t('Search in {name}…', { name: folder.name }) : t('Search documents…')} defaultValue=${r.q} onInput=${(e) => setQ(e.target.value)}
            onKeyDown=${(e) => { if (e.key === 'Escape' || e.key === 'ArrowDown' || e.key === 'Enter') { e.target.blur(); e.preventDefault(); } }} />
          <span class="hint"><kbd>/</kbd><kbd>⌘K</kbd></span></div>
        <button class="avatar only-narrow" title=${t('{user}: settings', { user: s.user.username })} onClick=${() => store.set({ modal: 'settings:account' })}>${s.user.username[0]}</button></div>
      <div class="filters">
        ${r.tags.map((id) => labelOf('tag', id)).filter((l) => l && !l.is_person).map((l) => html`<${Tag} l=${l} onRemove=${() => nav({ tags: r.tags.filter((x) => x !== l.id) })} />`)}
        ${corr && html`<button class="chip on" onClick=${() => nav({ c: null })}><${Icon} n="user" /><span>${corr.name}</span>×</button>`}
        ${type && html`<button class="chip on" onClick=${() => nav({ t: null })}><${Icon} n="type" /><span>${type.name}</span>×</button>`}
        <${PeopleChips} />
        ${filter('tag', 'tag', 'tag', t('Tag'), r.tags, (tags) => nav({ tags }), true)}
        ${filter('c', 'correspondent', 'user', t('Correspondent'), r.c, (c) => nav({ c }))}
        ${filter('t', 'doctype', 'type', t('Type'), r.t, (x) => nav({ t: x }))}
        <span class="rel"><button class=${cls('chip', (r.from || r.to) && 'on')} onClick=${() => setPop(pop === 'date' ? null : 'date')}><${Icon} n="cal" />${t('Date')}</button>
          ${pop === 'date' && html`<${DateRangePicker} from=${r.from} to=${r.to} onChange=${(v) => nav(v)} onClose=${() => setPop(null)} />`}</span>
        ${filtered && !view && html`<button class="btn ghost sm" onClick=${saveView}><${Icon} n="spark" />${t('Save search')}</button>`}
        ${filtered && html`<button class="btn ghost sm" onClick=${() => { input.current.value = ''; nav({ q: '', tags: [], c: null, t: null, from: '', to: '' }); }}>${t('Clear')}</button>`}
      </div>
    </div>
    <div class=${cls('list scroll', s.picked.size && 'selecting')} onScroll=${onListScroll}>
      <i class="ptr" aria-hidden="true"><${Icon} n="restore" /></i>
      ${folder && html`<div class="navbar only-narrow"><button class="back-btn" onClick=${back} ...${dropOn(folder.parent_id || null)}><${Icon} n="chev" /><span>${folderOf(folder.parent_id)?.name || t('Archive')}</span></button>
        <b class="mini-title">${folder.name}</b>${canWrite() && html`<${MenuButton} items=${folderMenu(folder)} title=${t('Folder options')} right cls="btn icon ghost sm" />`}</div>`}
      <div class="list-head">${folder && html`<span class="only-wide"><${Crumbs} f=${folder} /></span>`}
        <div class="row"><h1 class="grow">${view && html`<span class="view-ico"><${Icon} n="spark" /></span>`}${title}</h1>
          ${view && html`<${MenuButton} items=${[['trash', t('Delete smart folder'), () => deleteView(view), true]]} title=${t('Options')} right cls="btn icon ghost" />`}
          ${r.view === 'inbox' && s.total > 0 && canWrite() && html`<button class="btn primary sm" onClick=${() => store.set({ review: true })}><${Icon} n="check" />${t('Review')}</button>`}
          ${folder && !view && canWrite() && html`<span class="only-wide"><${MenuButton} items=${folderMenu(folder)} title=${t('Folder options')} right cls="btn icon ghost" /></span>`}</div>
        <div class="row"><span class="sub grow">${tn(s.total, '{n} document', '{n} documents')}</span>
          <select title=${t('Sort')} value=${r.sort} onChange=${(e) => nav({ sort: e.target.value })}>${sorts.map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select>
          <div class="seg view-switch" role="group" aria-label=${t('Change layout (V)')}>
            <button class=${s.layout === 'list' ? 'on' : ''} title=${t('List view')} aria-pressed=${s.layout === 'list'} onClick=${() => setLayout('list')}><${Icon} n="rows" /></button>
            <button class=${s.layout === 'cards' ? 'on' : ''} title=${t('Card view')} aria-pressed=${s.layout === 'cards'} onClick=${() => setLayout('cards')}><${Icon} n="cards" /></button>
          </div></div></div>
      ${browsing && (tiles.length > 0 || canWrite() || (!r.f && s.views.length > 0)) && html`<div class="folders">
        ${!r.f && s.views.map((v) => html`<${ViewCard} v=${v} key=${'v' + v.id} />`)}
        ${tiles.map((f) => html`<${FolderCard} f=${f} key=${f.id} />`)}
        ${canWrite() && html`<button class="fcard new" onClick=${() => newFolder(r.f)}><span class="fc-back" /><span class="fc-front"><${Icon} n="plus" /><span class="name">${t('New folder')}</span></span></button>`}</div>`}
      ${!s.docs.length && !s.loading ? html`<div class="empty"><div><div class="big"><${Icon} n=${empty[0]} /></div><h3>${empty[1]}</h3><div>${empty[2]}</div>
          ${!filtered && r.view === 'all' && canWrite() && html`<button class="btn primary" onClick=${addDocs}><${Icon} n="upload" />${t('Add documents')}</button>`}</div></div>`
        : html`<div class=${s.layout === 'cards' ? 'cards' : ''}>${s.docs.map((d, i) => html`<${DocRow} d=${d} i=${i} key=${d.id} />`)}</div><div ref=${more} style="height:1px" />`}
    </div></main>`;
}
/** Abre el selector nativo al pulsar cualquier parte del chip, sin dejar seleccionado un segmento (mm/dd). */
function openDatePicker(e) {
  if (e.pointerType && e.pointerType !== 'mouse') return;
  if (e.button !== 0) return;
  const el = e.currentTarget.querySelector('input[type=date]');
  if (!el) return;
  e.preventDefault();
  try { el.showPicker ? el.showPicker() : el.focus(); } catch { el.focus(); }
}
/** El título grande se recoge en la barra al desplazarse (sin re-renderizar: solo una clase). */
let scrollFrame: any = 0;
function onListScroll(e) {
  const el = e.currentTarget;
  cancelAnimationFrame(scrollFrame);
  scrollFrame = requestAnimationFrame(() => el.parentElement?.classList.toggle('scrolled', el.scrollTop > 52));
}
export function setLayout(layout: 'list' | 'cards') {
  localStorage.layout = layout; localStorage.removeItem('grid');
  store.set({ layout });
}
export function cycleLayout() {
  setLayout(S().layout === 'list' ? 'cards' : 'list');
}

