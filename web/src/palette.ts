import { html } from 'htm/preact';
import { useState, useMemo } from 'preact/hooks';
import { t, LANG, LANGS, LANG_NAMES, setLang } from './i18n';
import { cls, debounce, fmtDate } from './utils';
import { Icon } from './icons';
import { useStore, store, api, nav, HOME, canWrite, here, newFolder, isDark, setTheme, isAdmin, logout, pickFiles } from './core';

// ───────────── paleta de comandos ─────────────
export function Palette() {
  const s = useStore(), [q, setQ] = useState(''), [hi, setHi] = useState(0), [found, setFound] = useState([]);
  const close = () => store.set({ palette: false });
  const search = useMemo(() => debounce(async (q) => setFound(q.trim().length > 1 ? (await api('/documents?limit=6&q=' + encodeURIComponent(q))).items : []), 90), []);
  const actions = [
    [t('Upload documents'), 'upload', () => pickFiles(), 'U'], [t('Go to the inbox'), 'inbox', () => nav({ ...HOME, view: 'inbox' }), 'G I'], [t('Go to all documents'), 'files', () => nav({ ...HOME, view: 'all' }), 'G A'],
    [t('Go to the trash'), 'trash', () => nav({ ...HOME, view: 'trash' }), 'G T'], [t('Go to due dates'), 'clock', () => nav({ ...HOME, view: 'expiring' })], ...(canWrite() ? [[t('New folder'), 'folder', () => newFolder(here()?.id), 'N']] : []), [isDark() ? t('Switch to light mode') : t('Switch to dark mode'), isDark() ? 'sun' : 'moon', () => setTheme(isDark() ? 'light' : 'dark'), 'D'],
    [t('Settings'), 'settings', () => store.set({ modal: 'settings' }), ','], [t('API tokens and MCP'), 'key', () => store.set({ modal: 'settings:tokens' })], ...(isAdmin() ? [[t('Archive health'), 'activity', () => store.set({ modal: 'settings:health' })]] : []), [t('API documentation'), 'code', () => store.set({ modal: 'settings:api' })],
    [t('Keyboard shortcuts'), 'help', () => store.set({ modal: 'help' }), '?'], [t('Language: {name}', { name: LANG_NAMES[LANGS[(LANGS.indexOf(LANG) + 1) % LANGS.length]] }), 'globe', () => setLang(LANGS[(LANGS.indexOf(LANG) + 1) % LANGS.length])], [t('Sign out'), 'logout', logout],
    ...s.folders.map((f) => [t('Folder: {name}', { name: f.path.replaceAll('/', ' › ') }), 'folder', () => nav({ ...HOME, view: 'all', f: f.id })]),
    ...s.labels.tag.map((l) => [t('Tag: {name}', { name: l.name }), 'tag', () => nav({ tags: [l.id], doc: null })]),
    ...s.labels.correspondent.map((l) => [t('Correspondent: {name}', { name: l.name }), 'user', () => nav({ c: l.id, doc: null })]),
    ...s.labels.doctype.map((l) => [t('Type: {name}', { name: l.name }), 'type', () => nav({ t: l.id, doc: null })]),
  ].filter(([l]) => l.toLowerCase().includes(q.trim().toLowerCase())).slice(0, q ? 7 : 9);
  const items = [...found.map((d) => [d.title, 'files', () => nav({ doc: d.id }), fmtDate(d.created)]), ...actions];
  const run = (i) => { close(); items[i]?.[2](); };
  const key = (e) => {
    if (e.key === 'ArrowDown') { setHi((hi + 1) % items.length); e.preventDefault(); } else if (e.key === 'ArrowUp') { setHi((hi - 1 + items.length) % items.length); e.preventDefault(); }
    else if (e.key === 'Enter') run(hi); else if (e.key === 'Escape') close();
  };
  return html`<div class="veil" onMouseDown=${(e) => e.target === e.currentTarget && close()}><div class="palette">
    <input autofocus ref=${(el) => el?.focus()} placeholder=${t('Search for a document or type an action…')} value=${q} onInput=${(e) => { setQ(e.target.value); setHi(0); search(e.target.value); }} onKeyDown=${key} />
    <div class="opts scroll">${items.map(([label, icon, , hint], i) => html`<button class=${cls('opt', i === hi && 'hi')} onMouseEnter=${() => setHi(i)} onClick=${() => run(i)}><${Icon} n=${icon} /><span>${label}</span>${hint && html`<small>${hint}</small>`}</button>`)}
      ${!items.length && html`<div class="opt muted">${t('No matches')}</div>`}</div></div></div>`;
}


