import { html } from 'htm/preact';
import { render } from 'preact';
import { useState, useEffect, useRef, useMemo } from 'preact/hooks';
import { t } from './i18n';
import { cls } from './utils';
import { touch, narrow, store, useStore, canWrite, attempt, api, loadMeta } from './core';
import { Icon } from './icons';

export const Tag = ({ l, onRemove }) => html`<span class="tag" style=${`--c:${l.color}`}>${l.name}${onRemove && html`<button onClick=${(e) => { e.stopPropagation(); onRemove(); }} title=${t('Remove')}>×</button>`}</span>`;

/** En el móvil, menús y selectores se dibujan directamente en <body>: así ningún ancestro (una barra
 * sticky con z-index, un transform, un filtro) puede atraparlos ni dejarlos debajo de la barra inferior.
 * En pantalla grande siguen dentro de su botón, como desplegables anclados a él. */
export function Layer({ children }) {
  const host = useMemo(() => (narrow.matches ? document.createElement('div') : null), []);
  useEffect(() => { if (!host) return; document.body.appendChild(host); return () => { render(null, host); host.remove(); }; }, []);
  useEffect(() => { if (host) render(children, host); });
  return host ? null : children;
}
/** Cierra un desplegable al tocar fuera de él. */
export function usePop(onClose) {
  const ref = useRef<any>();
  useEffect(() => {
    const out = (e) => ref.current && !ref.current.contains(e.target) && onClose();
    // Esc cierra primero el menú abierto (y no la pantalla que hay debajo)
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    const t = setTimeout(() => addEventListener('pointerdown', out));
    addEventListener('keydown', esc, true);
    return () => { clearTimeout(t); removeEventListener('pointerdown', out); removeEventListener('keydown', esc, true); };
  }, []);
  return ref;
}
const listKeys = (n, hi, setHi, choose, onClose) => (e) => {
  if (e.key === 'ArrowDown') { setHi((hi + 1) % Math.max(n, 1)); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { setHi((hi - 1 + n) % Math.max(n, 1)); e.preventDefault(); }
  else if (e.key === 'Enter') { choose(hi); e.preventDefault(); }
  else if (e.key === 'Escape') { onClose(); e.stopPropagation(); }
};

/** Selector con filtro y «crear»: sirve para etiquetas (multi), corresponsal y tipo. */
export function Picker({ kind, value, multi, onChange, onClose }) {
  const s = useStore(), [q, setQ] = useState(''), [hi, setHi] = useState(0), input = useRef<any>(), ref = usePop(onClose);
  const sel = new Set(multi ? value : value ? [value] : []);
  const list = s.labels[kind].filter((l) => l.name.toLowerCase().includes(q.trim().toLowerCase()));
  const canCreate = canWrite() && q.trim() && !s.labels[kind].some((l) => l.name.toLowerCase() === q.trim().toLowerCase());
  const n = list.length + (canCreate ? 1 : 0);
  useEffect(() => { touch || input.current.focus(); }, []);
  const choose = async (i) => {
    let l = list[i];
    if (!l && canCreate) { l = await attempt(api('/' + ({ tag: 'tags', correspondent: 'correspondents', doctype: 'doctypes' })[kind], { json: { name: q.trim() } })); if (!l) return; await loadMeta(); }
    if (!l) return;
    if (multi) { sel.has(l.id) ? sel.delete(l.id) : sel.add(l.id); onChange([...sel], l); setQ(''); } else { onChange(sel.has(l.id) ? null : l.id, l); onClose(); }
  };
  return html`<${Layer}><div class="pop-scrim" /><div class="pop" ref=${ref} onClick=${(e) => e.stopPropagation()}>
    <input ref=${input} value=${q} placeholder=${canWrite() ? t('Search or create…') : t('Search…')} onInput=${(e) => { setQ(e.target.value); setHi(0); }} onKeyDown=${listKeys(n, hi, setHi, choose, onClose)} />
    <div class="opts scroll">
      ${list.map((l, i) => html`<button class=${cls('opt', i === hi && 'hi')} onMouseEnter=${() => setHi(i)} onClick=${() => choose(i)}>
        <i class="dot" style=${`background:${l.color}`} /><span>${l.name}</span>${sel.has(l.id) && html`<span class="tick"><${Icon} n="check" /></span>`}</button>`)}
      ${canCreate && html`<button class=${cls('opt', hi === list.length && 'hi')} onMouseEnter=${() => setHi(list.length)} onClick=${() => choose(list.length)}><${Icon} n="plus" /><span>${t('Create “{name}”', { name: q.trim() })}</span></button>`}
      ${!n && html`<div class="opt muted">${t('No results')}</div>`}
    </div></div><//>`;
}

/** Selector de carpeta: filtra por ruta, permite sacar el documento de su carpeta y crear una nueva. */
export function FolderPicker({ value, onChange, onClose }) {
  const s = useStore(), [q, setQ] = useState(''), [hi, setHi] = useState(0), input = useRef<any>(), ref = usePop(onClose), needle = q.trim().toLowerCase();
  const list = s.folders.filter((f) => f.path.toLowerCase().includes(needle));
  const items: any[] = [...(value && !needle ? [{ id: null, none: true }] : []), ...list];
  const canCreate = needle && !q.includes('/') && !s.folders.some((f) => !f.parent_id && f.name.toLowerCase() === needle);
  const n = items.length + (canCreate ? 1 : 0);
  useEffect(() => { touch || input.current.focus(); }, []);
  const choose = async (i) => {
    let f = items[i];
    if (!f && canCreate) { f = await attempt(api('/folders', { json: { name: q.trim() } })); if (!f) return; await loadMeta(); }
    if (f) { onChange(f.id, f); onClose(); }
  };
  return html`<${Layer}><div class="pop-scrim" /><div class="pop" ref=${ref} onClick=${(e) => e.stopPropagation()}>
    <input ref=${input} value=${q} placeholder=${t('Search or create a folder…')} onInput=${(e) => { setQ(e.target.value); setHi(0); }} onKeyDown=${listKeys(n, hi, setHi, choose, onClose)} />
    <div class="opts scroll">
      ${items.map((f, i) => html`<button class=${cls('opt fold', i === hi && 'hi')} onMouseEnter=${() => setHi(i)} onClick=${() => choose(i)}>
        ${f.none ? html`<${Icon} n="x" /><span>${t('No folder')}</span>` : html`<${Icon} n="folder" /><span>${f.path.replaceAll('/', ' › ')}</span>${f.id === value && html`<span class="tick"><${Icon} n="check" /></span>`}`}</button>`)}
      ${canCreate && html`<button class=${cls('opt', hi === items.length && 'hi')} onMouseEnter=${() => setHi(items.length)} onClick=${() => choose(items.length)}><${Icon} n="plus" /><span>${t('Create folder “{name}”', { name: q.trim() })}</span></button>`}
      ${!n && html`<div class="opt muted">${t('No folders yet: type a name to create the first one')}</div>`}
    </div></div><//>`;
}

/** Menú de acciones: [icono, texto, acción, peligrosa]. */
export function Menu({ items, onClose, right }) {
  const ref = usePop(onClose);
  return html`<${Layer}><div class="pop-scrim" /><div class=${cls('pop menu', right && 'right')} ref=${ref} onClick=${(e) => e.stopPropagation()}>${items.filter(Boolean).map(([icon, label, fn, danger]) =>
    html`<button class=${cls('opt', danger && 'danger')} onClick=${() => { onClose(); fn(); }}><${Icon} n=${icon} /><span>${label}</span></button>`)}</div><//>`;
}
/** Botón que abre un menú. */
export function MenuButton({ items, icon = 'dots', title, right, cls: c = 'btn icon ghost sm', children }) {
  const [open, setOpen] = useState(false);
  return html`<span class="rel"><button class=${c} title=${title} onClick=${(e) => { e.stopPropagation(); setOpen(!open); }}><${Icon} n=${icon} />${children}</button>
    ${open && html`<${Menu} items=${items} right=${right} onClose=${() => setOpen(false)} />`}</span>`;
}
export function Dialog({ d }) {
  const [v, setV] = useState(d.value || '');
  const done = (r) => { store.set({ dialog: null }); d.resolve(r); };
  return html`<div class="veil center" onMouseDown=${(e) => e.target === e.currentTarget && done(null)}><form class="dialog" onSubmit=${(e) => { e.preventDefault(); done(d.input ? v.trim() || null : true); }}>
    <h3>${d.title}</h3>${d.text && html`<p>${d.text}</p>`}
    ${d.input && html`<input class="input" ref=${(el) => el && !el.dataset.f && (el.dataset.f = 1, el.focus(), el.select())} type=${d.type || 'text'} minlength=${d.minlength} value=${v} placeholder=${d.placeholder || ''} onInput=${(e) => setV(e.target.value)} required />`}
    <div class="row end"><button type="button" class="btn" onClick=${() => done(null)}>${t('Cancel')}</button><button class=${cls('btn primary', d.danger && 'danger')}>${d.ok || t('OK')}</button></div></form></div>`;
}

