import { html } from 'htm/preact';
import { useState, useEffect } from 'preact/hooks';
import { t } from './i18n';
import { cls } from './utils';
import { Icon } from './icons';
import { S, useStore, store, nav, HOME, gestures, boot, upload, pickFiles, newFolder, markReviewed, trashDocs, inboxIds, canWrite, setTheme, isDark, here, CONSENT, dropToast } from './core';
import { Dialog, usePop } from './ui';
import { Auth } from './auth';
import { Consent, Settings, Help } from './settings';
import { Sidebar, Tabbar, UploadSheet, Jobs } from './shell';
import { Main, togglePick, cycleLayout } from './list';
import { Detail } from './detail';
import { BulkBar } from './bulk';
import { Palette } from './palette';
import { Scanner } from './scanner';
import { Review } from './review';
import { OfflineShelf } from './offline';
import { RemindSheet, ShareSheet } from './sheets';
import { TemplatePick, Bundles, AddToBundle } from './bundles';

// ───────────── raíz y teclado ─────────────
let gPending = 0;
function onKey(e) {
  const s = S(), el = e.target, typing = /INPUT|TEXTAREA|SELECT/.test(el.tagName) || el.isContentEditable, mod = e.metaKey || e.ctrlKey;
  if (s.dialog) { if (e.key === 'Escape') { s.dialog.resolve(null); store.set({ dialog: null }); } return; }
  // El escáner y la revisión de la bandeja tienen su propio teclado.
  if (s.review || (s.bundles && e.key !== 'Escape')) return;
  if (s.scan) { if (e.key === 'Escape') store.set({ scan: false }); return; }
  if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); return store.set({ palette: !s.palette }); }
  if (e.key === 'Escape') {
    if (s.pickTemplate) { s.pickTemplate([]); return store.set({ pickTemplate: null }); }
    if (s.remindDoc || s.bundleDoc) return store.set({ remindDoc: null, bundleDoc: null });
    if (s.palette || s.modal || s.jobsOpen || s.sheet || s.menu || s.shareDoc) return store.set({ palette: false, modal: null, jobsOpen: false, sheet: null, menu: false, shareDoc: null });
    if (s.bundles) return store.set({ bundles: typeof s.bundles === 'number' ? 'list' : null });
    if (typing) return el.blur();
    if (s.picked.size) return store.set({ picked: new Set() });
    if (s.route.doc) return nav({ doc: null });
    return;
  }
  if (typing || s.palette || s.modal || !s.user || e.altKey) return;
  const cur = s.docs[s.cur], targets = s.picked.size ? s.picked : s.route.doc ? new Set([s.route.doc]) : cur ? new Set([cur.id]) : new Set();
  const move = (d) => { const i = Math.max(0, Math.min(s.docs.length - 1, s.cur + d)); store.set({ cur: i }); if (s.route.doc && s.docs[i]) nav({ doc: s.docs[i].id }, true); };
  if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); return store.set({ picked: new Set(s.docs.map((d) => d.id)) }); }
  if (mod) return;
  if (gPending && Date.now() - gPending < 900) { gPending = 0; const v = { i: 'inbox', a: 'all', t: 'trash' }[e.key.toLowerCase()]; if (v) { e.preventDefault(); return nav({ ...HOME, view: v }); } }
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key, prop = (name) => () => s.route.doc && dispatchEvent(new CustomEvent('open-prop', { detail: name }));
  const map = {
    '/': () => document.getElementById('q')?.focus(), j: () => move(1), ArrowDown: () => move(1), k: () => move(-1), ArrowUp: () => move(-1),
    Enter: () => cur && nav({ doc: cur.id }), o: () => cur && nav({ doc: cur.id }), x: () => cur && togglePick(cur.id, s.cur), g: () => { gPending = Date.now(); },
    u: () => pickFiles(), v: cycleLayout, d: () => setTheme(isDark() ? 'light' : 'dark'), ',': () => store.set({ modal: 'settings' }), '?': () => store.set({ modal: 'help' }),
    n: () => canWrite() && s.route.view === 'all' && newFolder(s.route.f),
    e: () => targets.size && inboxIds().length && markReviewed(targets, t('Marked as reviewed')),
    '#': () => targets.size && s.route.view !== 'trash' && trashDocs(targets, t('Moved to trash')), Delete: () => map['#'](),
    t: prop(t('Tags')), c: prop(t('Correspondent')), m: prop(t('Folder')),
  };
  if (map[k]) { e.preventDefault(); map[k](); }
}
export function App() {
  const s = useStore(), [drag, setDrag] = useState(false);
  useEffect(() => {
    let depth = 0;
    const has = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    const enter = (e) => { if (has(e)) { depth++; setDrag(true); e.preventDefault(); } }, leave = () => { if (--depth <= 0) { depth = 0; setDrag(false); } };
    const over = (e) => has(e) && e.preventDefault(), drop = (e) => { if (has(e)) { e.preventDefault(); depth = 0; setDrag(false); S().user && upload(e.dataTransfer.files); } };
    addEventListener('keydown', onKey); addEventListener('dragenter', enter); addEventListener('dragleave', leave); addEventListener('dragover', over); addEventListener('drop', drop);
    addEventListener('paste', (e) => S().user && !/INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName) && e.clipboardData.files.length && upload(e.clipboardData.files));
    gestures(); boot();
  }, []);
  if (!s.ready) return html`<div class="auth"><span class="spinner" /></div>`;
  if (s.down) return html`<div class="auth"><div class="empty"><div><div class="big"><${Icon} n="activity" /></div><h3>${t('No connection to Papiro')}</h3>
    <div>${t('Your documents are on your server: you need a connection to see them. It retries by itself as soon as it’s back.')}</div>
    <button class="btn primary" onClick=${() => { store.set({ ready: false }); boot(); }}>${t('Retry')}</button><${OfflineShelf} /></div></div></div>`;
  if (s.setup || !s.user) return html`<${Auth} setup=${s.setup} /><${Toasts} />`;
  if (CONSENT) return html`<${Consent} /><${Toasts} />`;
  const [modal, tab] = (s.modal || '').split(':'), folder = here();
  return html`${!s.online && html`<div class="offline">${t('Offline: you’re seeing what was last loaded')}</div>`}
    <div class=${cls('shell', s.route.doc && 'has-doc')}>
    <${Sidebar} /><${Main} />${s.route.doc && html`<${Detail} id=${s.route.doc} key=${s.route.doc} />`}</div>
    ${s.menu && html`<div class="scrim only-narrow" onClick=${() => store.set({ menu: false })} />`}
    ${!s.route.doc && html`<${Tabbar} />`}
    ${s.picked.size > 0 && canWrite() && html`<${BulkBar} />`}${s.jobsOpen && html`<${Jobs} />`}${s.sheet === 'upload' && html`<${UploadSheet} />`}${s.palette && html`<${Palette} />`}${s.scan && html`<${Scanner} />`}${s.bundles && html`<${Bundles} />`}${s.remindDoc && html`<${RemindSheet} d=${s.remindDoc} key=${'r' + s.remindDoc.id} onClose=${() => store.set({ remindDoc: null })} />`}${s.bundleDoc && html`<${AddToBundle} d=${s.bundleDoc} onClose=${() => store.set({ bundleDoc: null })} />`}${s.pickTemplate && html`<${TemplatePick} />`}${s.shareDoc && html`<${ShareSheet} d=${s.shareDoc} key=${s.shareDoc.id} onClose=${() => store.set({ shareDoc: null })} />`}${s.review && html`<${Review} />`}
    ${modal === 'settings' && html`<${Settings} tab=${tab} />`}${modal === 'help' && html`<${Help} />`}${s.dialog && html`<${Dialog} d=${s.dialog} key=${s.dialog.id} />`}
    ${drag && html`<div class="drop"><div>${folder ? t('Drop to add to “{name}”', { name: folder.name }) : t('Drop to add to Papiro')}<small>${t('PDF, images, Word, Excel, PowerPoint, text')}</small></div></div>`}<${Toasts} />`;
}
function Toasts() {
  const s = useStore(), icon = { ok: 'check', bad: 'x', warn: 'help' };
  return html`<div class="toasts">${s.toasts.map((x) => html`<div class=${cls('toast', x.kind === 'bad' && 'bad', x.action && 'has-action')} key=${x.id}><span class=${x.kind}><${Icon} n=${icon[x.kind]} /></span><span class="grow">${x.text}</span>
    ${x.action && html`<button class="toast-btn" onClick=${() => { dropToast(x.id); x.action.fn(); }}>${x.action.label}</button>`}</div>`)}</div>`;
}
