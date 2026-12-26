import { useState, useEffect } from 'preact/hooks';
import type { StoreState } from './types';
import { t, tn, srv, LANG } from './i18n';
import { debounce } from './utils';

export const CONSENT = location.pathname === '/oauth/authorize';
export const OFFLINE = 'papiro-offline';
export const pushReady = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// ───────────── estado global ─────────────
export const parseHash = () => {
  const p = new URLSearchParams(location.hash.replace(/^#\/?\??/, ''));
  const num = (k) => (p.get(k) ? Number(p.get(k)) : null);
  return { view: p.get('view') || 'all', q: p.get('q') || '', tags: (p.get('tags') || '').split(',').filter(Boolean).map(Number), c: num('c'), t: num('t'), f: num('f'),
    from: p.get('from') || '', to: p.get('to') || '', doc: num('doc'), sort: p.get('sort') || '' };
};
/** Lo que se limpia al cambiar de vista. */
export const HOME = { doc: null, tags: [], c: null, t: null, q: '', from: '', to: '', f: null };
export const touch = matchMedia('(hover: none)').matches;
const savedLayout = localStorage.layout;
const initialLayout: 'list' | 'cards' = savedLayout === 'cards' ? 'cards' : savedLayout === 'list' ? 'list' : (savedLayout === 'grid' || localStorage.grid === '1') ? 'cards' : 'list';
export const store = {
  state: { ready: false, setup: false, user: null, llm: false, labels: { tag: [], correspondent: [], doctype: [] }, folders: [], meta: false, stats: {}, route: parseHash(), docs: [], total: 0,
    loading: false, cur: 0, picked: new Set(), fresh: new Set(), views: [], review: false, scan: false, jobs: [], toasts: [], modal: null, palette: false, layout: initialLayout, menu: false, jobsOpen: false,
    open: new Set(JSON.parse(localStorage.open || '[]')), dialog: null, sheet: null, install: null, online: navigator.onLine } as StoreState,
  subs: new Set(),
  set(patch) { Object.assign(this.state, typeof patch === 'function' ? patch(this.state) : patch); this.subs.forEach((f) => f()); },
};
export const S = () => store.state;
export function useStore() {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((x) => x + 1); store.subs.add(f); return () => store.subs.delete(f); }, []);
  return store.state;
}
/** `still`: cambia de ruta sin transición (el gesto ya hizo la animación). */
export function nav(patch: any, replace?: boolean, still?: boolean) {
  const prev = S().route, r = { ...prev, ...patch }, p = new URLSearchParams();
  if (r.view !== 'all') { p.set('view', r.view); r.f = null; }
  for (const k of ['q', 'c', 't', 'f', 'from', 'to', 'doc', 'sort']) if (r[k]) p.set(k, r[k]);
  if (r.tags.length) p.set('tags', r.tags.join(','));
  const h = '#/' + (p.toString() ? '?' + p : '');
  replace ? history.replaceState(null, '', h) : history.pushState(null, '', h);
  return still ? routeAndPlace(prev, parseHash()) : go(prev, parseHash());
}
export function onRoute() {
  const prev = S().route, route = parseHash();
  store.set({ route, menu: false });
  if (['view', 'q', 'tags', 'c', 't', 'f', 'from', 'to', 'sort'].some((k) => String(prev[k]) !== String(route[k]))) { store.set({ picked: new Set(), cur: 0, fresh: new Set() }); return loadDocs(); }
  return Promise.resolve();
}

// ───────────── movimiento ─────────────
// Las transiciones son del navegador (View Transitions) y de CSS: solo transform y opacity, en la GPU.
// La página nueva se pinta ya con sus documentos: el cambio espera a la API (como mucho 450 ms).
export const narrow = matchMedia('(max-width: 760px)'), calm = matchMedia('(prefers-reduced-motion: reduce)');
export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
export const buzz = (ms = 8) => navigator.vibrate?.(ms);
export const depth = (id) => { let n = 0; for (let x = folderOf(id); x && n < 64; x = folderOf(x.parent_id)) n++; return n; };
/** push (entrar en una carpeta), pop (salir), fade (otra vista) o null (filtros, búsqueda: sin animación). */
export function motion(a, b) {
  if (a.view !== b.view) return 'fade';
  if ((a.f || null) === (b.f || null)) return null;
  const da = depth(a.f), db = depth(b.f);
  return db > da ? 'push' : db < da ? 'pop' : 'fade';
}
let moving = false, hero = null;
// Cada carpeta recuerda hasta dónde bajaste: al volver, la lista está donde la dejaste.
const scrolls = new Map(), placeKey = (r) => `${r.view}:${r.f || ''}`;
export async function routeAndPlace(prev, next) {
  const list = document.querySelector('.list'), moved = placeKey(prev) !== placeKey(next);
  if (list && moved) scrolls.set(placeKey(prev), list.scrollTop);
  await onRoute();
  if (!moved) return;
  await tick();
  const now = document.querySelector('.list');
  if (now) now.scrollTop = scrolls.get(placeKey(next)) || 0;
}
export const heroName = (el) => el && (el.style.viewTransitionName = 'hero');
export async function go(prev, next) {
  moving = true;
  // Cerrar un documento en el móvil: primero se desliza fuera y luego cambia la ruta.
  if (prev.doc && !next.doc && narrow.matches && !calm.matches && document.querySelector('.detail:not(.leaving):not(.gone)')) await leaveDoc();
  const kind = motion(prev, next);
  if (!kind || !document.startViewTransition || calm.matches || document.hidden) { moving = false; return routeAndPlace(prev, next); }
  const root = document.documentElement;
  root.dataset.motion = kind;
  // Elemento compartido: el nombre de la carpeta vuela de su tarjeta al título (y de vuelta).
  if (kind === 'push' && hero) heroName(document.querySelector(`[data-folder="${hero}"] .name`));
  if (kind === 'pop') heroName(document.querySelector('.list-head h1'));
  const vt = document.startViewTransition(async () => {
    await Promise.race([routeAndPlace(prev, next), tick(450)]);
    await tick();
    document.querySelectorAll('[style*="view-transition-name"]').forEach((e) => ((e as HTMLElement).style.viewTransitionName = ''));
    if (kind === 'push') heroName(document.querySelector('.list-head h1'));
    if (kind === 'pop' && prev.f) heroName(document.querySelector(`[data-folder="${prev.f}"] .name`));
  });
  vt.finished.finally(() => { delete root.dataset.motion; moving = false; hero = null; document.querySelectorAll('[style*="view-transition-name"]').forEach((e) => ((e as HTMLElement).style.viewTransitionName = '')); });
}
/** El documento abierto sale deslizándose hacia la derecha (y la lista vuelve a su sitio). */
export function leaveDoc() {
  const d = document.querySelector('.detail'); if (!d) return Promise.resolve();
  d.classList.add('leaving'); document.querySelector('.shell')?.classList.add('closing');
  return new Promise((r) => { d.addEventListener('animationend', r, { once: true }); setTimeout(r, 400); });
}
export const openFolder = (id) => { hero = id; buzz(); nav({ f: id, doc: null }); };
/** Volver: cerrar el documento o subir a la carpeta superior. */
export const back = () => { const r = S().route; r.doc ? nav({ doc: null }) : r.f && nav({ f: folderOf(r.f)?.parent_id || null, doc: null }); };
export const filteredRoute = (r) => r.q || r.tags.length || r.c || r.t || r.from || r.to;

/** Gestos táctiles del móvil. Todo se mueve con transform dentro de requestAnimationFrame: nada de layout. */
export function gestures() {
  // En Safari (no instalada), el borde izquierdo ya es el «atrás» del navegador: no se le hace competencia.
  const browserEdge = /iP(hone|ad|od)/.test(navigator.userAgent) && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches;
  let g = null, frame = 0;
  const paint = (f) => { cancelAnimationFrame(frame); frame = requestAnimationFrame(f); };
  const settle = (els, ms = 280) => { els.forEach((e) => e && e.classList.add('settle')); setTimeout(() => els.forEach((e) => e && e.classList.remove('settle', 'dragging')), ms); };
  addEventListener('touchstart', (e) => {
    const s = S(), t = e.touches[0];
    if (!narrow.matches || e.touches.length !== 1 || s.dialog || s.modal || s.palette) return (g = null);
    const sheet = (e.target as Element).closest?.('.sheet, .jobs');
    if (sheet) {
      // Hojas: se arrastran desde su cabecera hacia abajo para cerrarlas.
      if (t.clientY - sheet.getBoundingClientRect().top < 64) g = { kind: 'sheet', el: sheet, x: t.clientX, y: t.clientY, t: performance.now() };
      return;
    }
    if (s.sheet || s.jobsOpen || s.menu || s.shareDoc || s.remindDoc || s.bundleDoc || s.bundles || s.scan || s.review || s.picked.size) return (g = null);
    const r = s.route, list = document.querySelector('.list');
    if (t.clientX < 28 && !browserEdge && (r.doc || (r.view === 'all' && r.f && !filteredRoute(r)))) {
      const el = document.querySelector(r.doc ? '.detail' : '.list');
      g = { kind: 'edge', el, under: r.doc ? document.querySelector('.main') : null, doc: !!r.doc, x: t.clientX, y: t.clientY, t: performance.now(), w: innerWidth };
    } else if (!r.doc && list && list.contains(e.target as Node) && list.scrollTop <= 0) {
      g = { kind: 'pull', el: list.querySelector('.ptr'), x: t.clientX, y: t.clientY, t: performance.now() };
    } else g = null;
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (carry) return (g = null);
    if (!g || !g.el) return;
    const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
    if (g.lock === undefined) {
      if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
      g.lock = g.kind === 'edge' ? dx > Math.abs(dy) * 1.1 : dy > Math.abs(dx);
      if (!g.lock) return (g = null);
      g.el.classList.add('dragging'); g.under?.classList.add('dragging');
    }
    if (g.kind === 'edge') {
      g.dx = Math.max(0, dx);
      paint(() => { g && (g.el.style.transform = `translateX(${g.dx}px)`, g.under && (g.under.style.transform = `translateX(${-24 * (1 - g.dx / g.w)}%)`)); });
    } else if (g.kind === 'sheet') {
      g.dy = Math.max(0, dy);
      paint(() => { g && (g.el.style.transform = `translateY(${g.dy}px)`); });
    } else {
      // Resistencia: el indicador se mueve la mitad que el dedo y se detiene en 110 px.
      const pull = Math.min(110, Math.max(0, dy) * 0.5), armed = pull >= 64;
      if (armed && !g.armed) buzz(10);
      g.pull = pull; g.armed = armed;
      paint(() => { if (!g) return; g.el.style.transform = `translateY(${pull}px) rotate(${pull * 3.2}deg)`; g.el.style.opacity = Math.min(1, pull / 50); g.el.classList.toggle('armed', armed); });
    }
  }, { passive: true });
  const end = () => {
    const x = g; g = null;
    if (!x?.lock || !x.el) return;
    cancelAnimationFrame(frame);
    const fast = (d) => d / Math.max(1, performance.now() - x.t) > 0.45;
    if (x.kind === 'edge') {
      const commit = x.dx > x.w * 0.33 || (fast(x.dx) && x.dx > 40);
      settle([x.el, x.under]);
      if (!commit) { x.el.style.transform = ''; x.under && (x.under.style.transform = ''); return; }
      buzz(); x.el.style.transform = `translateX(${x.w}px)`; x.under && (x.under.style.transform = 'translateX(0)');
      setTimeout(() => {
        if (x.doc) { x.el.classList.add('gone'); x.under && (x.under.style.transform = ''); nav({ doc: null }); return; }
        // La carpeta superior entra desde la izquierda, como si estuviera debajo.
        nav({ f: folderOf(S().route.f)?.parent_id || null, doc: null }, false, true).then(() => {
          x.el.style.transform = ''; x.el.classList.remove('settle'); x.el.classList.add('pop-in'); setTimeout(() => x.el.classList.remove('pop-in'), 420);
        });
      }, 230);
    } else if (x.kind === 'sheet') {
      const commit = x.dy > 90 || (fast(x.dy) && x.dy > 30);
      settle([x.el], 240);
      x.el.style.transform = commit ? 'translateY(110%)' : '';
      if (commit) setTimeout(() => store.set({ sheet: null, jobsOpen: false, shareDoc: null, remindDoc: null, bundleDoc: null }), 200);
    } else {
      x.el.classList.remove('dragging');
      if (!x.armed) { settle([x.el]); x.el.style.transform = ''; x.el.style.opacity = 0; return; }
      x.el.classList.add('spin'); x.el.style.transform = 'translateY(64px)';
      quietRefresh = true;
      Promise.all([loadDocs(), loadMeta(), tick(500)]).finally(() => { quietRefresh = false; settle([x.el]); x.el.classList.remove('spin', 'armed'); x.el.style.transform = ''; x.el.style.opacity = 0; });
    }
  };
  addEventListener('touchend', end, { passive: true }); addEventListener('touchcancel', end, { passive: true });
}
addEventListener('popstate', () => go(S().route, parseHash()));
// popstate ya cubre atrás/adelante; esto solo atiende a quien edita la URL a mano.
addEventListener('hashchange', () => { if (location.hash.includes('action=')) return takeAction(); if (!moving && JSON.stringify(parseHash()) !== JSON.stringify(S().route)) onRoute(); });

export async function api(path: string, o: any = {}): Promise<any> {
  const init: any = { method: o.method || (o.json !== undefined || o.body ? 'POST' : 'GET'), headers: { 'X-Requested-With': 'papiro' }, credentials: 'same-origin' };
  if (o.json !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(o.json); }
  if (o.body) init.body = o.body;
  const r = await fetch('/api' + path, init).catch(() => { throw new Error(o.body && navigator.onLine ? t('The upload was cut off before it finished. Please try again.') : t('No connection to Papiro')); });
  if (r.status === 401 && !o.quiet) store.set({ user: null });
  const data = r.status === 204 ? null : await r.json().catch(() => null);
  if (!r.ok) throw new Error(srv(data?.error) || `Error ${r.status}`);
  return data;
}
/** Aviso breve; con `action` ({label, fn}) lleva un botón (Deshacer) y dura un poco más. */
export function toast(text: any, kind = 'ok', ms = 4200, action?: any) {
  const id = Math.random();
  store.set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind, action }] }));
  setTimeout(() => dropToast(id), action ? Math.max(ms, 6500) : ms);
  return id;
}
export const dropToast = (id: any) => store.set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
/** En vez de preguntar «¿seguro?», se hace y se ofrece deshacer. */
export const undoable = (text: string, undo: () => any) => toast(text, 'ok', 6500, { label: t('Undo'), fn: async () => { if (await attempt(undo())) { buzz(); toast(t('Undone')); } refresh(); } });
export const attempt = (p: Promise<any>, okMsg?: string) => p.then((v) => { okMsg && toast(okMsg); return v; }).catch((e) => { toast(e.message, 'bad', 6500); });
/** Diálogo propio en lugar de confirm()/prompt(): devuelve true, el texto escrito o null si se cancela. */
export const ask = (d: any) => new Promise((resolve) => store.set({ dialog: { ...d, resolve, id: Math.random() } }));

export const PAGE = 60;
let seq = 0;
/** Parámetros de la API para una ruta de la interfaz (los mismos sirven para guardar una vista). */
export function queryOf(r) {
  const p = new URLSearchParams();
  if (r.q) p.set('q', r.q);
  if (r.tags.length) p.set('tags', r.tags.join(','));
  if (r.c) p.set('correspondent', r.c);
  if (r.t) p.set('doctype', r.t);
  if (r.f && r.view === 'all') p.set('folder', r.f);
  if (r.from) p.set('from', r.from);
  if (r.to) p.set('to', r.to);
  if (r.view === 'inbox') p.set('inbox', 'true');
  if (r.view === 'trash') p.set('trash', 'true');
  if (r.sort) { const [s, o] = r.sort.split(':'); p.set('sort', s); p.set('order', o || 'desc'); }
  return p;
}
export async function loadDocs(more?: boolean) {
  const { route: r, docs } = S(), my = ++seq, p = queryOf(r);
  p.set('limit', String(PAGE)); p.set('offset', String(more ? docs.length : 0));
  store.set({ loading: true });
  try {
    const res = await api('/documents?' + p);
    if (my !== seq) return;
    // Lo que llega en vivo (otra pestaña, correo, carpeta vigilada, un agente) brilla un momento.
    const known = new Set(docs.map((d) => d.id)), fresh = quietRefresh && docs.length ? new Set(res.items.filter((d) => !known.has(d.id)).map((d) => d.id)) : S().fresh;
    store.set({ docs: more ? [...docs, ...res.items] : res.items, total: res.total, loading: false, fresh });
  } catch { if (my === seq) store.set({ loading: false }); }
}
let quietRefresh = false;
export async function loadMeta() {
  const [tag, correspondent, doctype, folders, stats, views] = await Promise.all([api('/tags'), api('/correspondents'), api('/doctypes'), api('/folders'), api('/stats'), api('/views').catch(() => [])]);
  store.set({ labels: { tag, correspondent, doctype }, folders, stats, views, meta: true });
  // El ícono de la app muestra cuántos documentos esperan revisión (Android, iOS instalada, escritorio).
  if ('setAppBadge' in navigator) (stats.inbox ? navigator.setAppBadge(stats.inbox) : navigator.clearAppBadge()).catch(() => {});
}
export const refresh = debounce(() => { quietRefresh = true; loadDocs().finally(() => (quietRefresh = false)); loadMeta(); }, 250);
export const labelOf = (kind: any, id: any) => S().labels[kind].find((l) => l.id === id);
export const folderOf = (id: any) => (id ? S().folders.find((f) => f.id === id) : undefined);
export const kids = (id: any) => S().folders.filter((f) => (f.parent_id ?? null) === (id ?? null));
export const here = () => { const r = S().route; return r.view === 'all' ? folderOf(r.f) : undefined; };
/** Sugerencias del análisis local: `pend` son las que esperan respuesta; `auto`, las que se aplicaron solas. */
export function suggestions(d: any) {
  const s = d.suggest || {}, pend = [], auto = [];
  const add = (key, icon, label, kind, x) => {
    const name = kind === 'folder' ? folderOf(x.value)?.path.replaceAll('/', ' › ') : labelOf(kind, x.value)?.name;
    if (name) (x.applied ? auto : pend).push({ key, icon, label, name, similar: x.similar });
  };
  if (s.folder_id) add('folder_id', 'folder', t('Folder'), 'folder', s.folder_id);
  if (s.doctype_id) add('doctype_id', 'type', t('Type'), 'doctype', s.doctype_id);
  if (s.correspondent_id) add('correspondent_id', 'user', t('Correspondent'), 'correspondent', s.correspondent_id);
  for (const x of s.tags || []) add(`tag:${x.value}`, 'tag', t('Tag'), 'tag', x);
  return { pend, auto };
}

export async function boot() {
  // Sin conexión (o con el servidor caído) la app instalada abre igual y lo dice, en vez de quedarse cargando.
  const st = await api('/auth/status', { quiet: true }).catch(() => null);
  if (!st) return store.set({ ready: true, down: true });
  store.set({ ready: true, down: false, setup: st.setup_required, user: st.user, llm: st.llm, oidc: st.oidc });
  if (st.user && !CONSENT) start();
}
let es;
export function start(): any {
  loadMeta(); loadDocs();
  api('/jobs').then((jobs) => store.set({ jobs }));
  es?.close();
  es = new EventSource('/api/events');
  es.onmessage = (m) => {
    const ev = JSON.parse(m.data);
    if (ev.type === 'job') {
      const j = ev.job;
      store.set((s) => ({ jobs: [j, ...s.jobs.filter((x) => x.id !== j.id)].slice(0, 100) }));
      if (j.status === 'failed') toast(`${j.filename}: ${srv(j.error)}`, 'bad', 9000);
      if (j.status === 'duplicate') toast(t('{file} was already in the archive', { file: j.filename }), 'warn');
    } else { refresh(); window.dispatchEvent(new CustomEvent('doc-changed', { detail: ev })); }
  };
  takeShared();
  if (location.hash.includes('focus=1')) setTimeout(() => document.getElementById('q')?.focus(), 300);
  takeAction();
}
/** Accesos directos del ícono de la app (mantener pulsado): escanear, subir a la última carpeta, revisar. */
export function takeAction() {
  const action = new URLSearchParams(location.hash.replace(/^#\/?\??/, '')).get('action');
  if (action && S().user) {
    history.replaceState(null, '', location.hash.replace(/[?&]action=\w+/, '').replace(/#\/&/, '#/?'));
    if (JSON.stringify(parseHash()) !== JSON.stringify(S().route)) onRoute();
    const last = Number(localStorage.lastFolder) || null;
    if (action === 'scan') store.set({ scan: true });
    if (action === 'review') store.set({ review: true });
    if (action === 'upload') { if (last) nav({ ...HOME, view: 'all', f: last }, true, true); store.set({ sheet: 'upload' }); }
  }
}

export async function upload(files: any) {
  files = [...files];
  if (!files.length) return;
  if (!canWrite()) return toast(t('Your user is read-only'), 'warn');
  const folder = here(), v = { name: files[0].name || t('document'), n: files.length, folder: folder?.name };
  try { folder ? (localStorage.lastFolder = folder.id) : localStorage.removeItem('lastFolder'); } catch {}
  toast(files.length === 1 ? t(folder ? 'Uploading {name} to “{folder}”…' : 'Uploading {name}…', v) : t(folder ? 'Uploading {n} files to “{folder}”…' : 'Uploading {n} files…', v));
  // De tres en tres: el servidor los encola y procesa a su ritmo.
  const queue = files.slice();
  await Promise.all([0, 1, 2].map(async () => {
    for (let f; (f = queue.shift());) {
      const name = f.name || `${t('document')}.${(f.type.split('/')[1] || 'bin').replace('jpeg', 'jpg')}`;
      // Un archivo arrastrado desde otra aplicación (o movido tras elegirlo) puede no ser legible: se avisa antes de enviar nada.
      if (!f.size || !await f.slice(0, 1).arrayBuffer().then(() => true, () => false)) { toast(t('The browser couldn’t read “{name}”. Try the Upload button or copy the file to another folder.', { name }), 'bad', 9000); continue; }
      const body = new FormData(); body.append('file', f, name); if (folder) body.append('folder_id', String(folder.id)); await attempt(api('/documents', { body }));
    }
  }));
}
/** Abre el selector de archivos; con `camera`, la cámara del teléfono. */
export function pickFiles(camera?: boolean) {
  const i = Object.assign(document.createElement('input'), { type: 'file', multiple: !camera });
  if (camera) { i.accept = 'image/*'; i.capture = 'environment'; }
  i.onchange = () => upload(i.files); i.click();
}
export const addDocs = () => (touch ? store.set({ sheet: 'upload', menu: false }) : pickFiles());
/** Edición masiva. Con `undo(ids)`, el aviso ofrece deshacer. */
export async function bulk(ids: any, json: any, msg?: any, undo?: any) {
  ids = [...ids];
  const ok = await attempt(api('/documents/bulk', { json: { ids, ...json } }));
  store.set({ picked: new Set() }); refresh();
  if (ok) undo ? undoable(msg, () => undo(ids)) : msg && toast(msg);
  return ok;
}
export const bulkApi = (ids: any, json: any) => api('/documents/bulk', { json: { ids, ...json } });
export const docById = (id: any) => S().docs.find((d) => d.id === id);
/** Deshacer un cambio de campo: cada documento vuelve a su valor anterior (agrupados por valor). */
export function restoreField(ids: any, field: string) {
  const before = new Map();
  for (const id of ids) { const v = docById(id)?.[field] ?? null; before.set(v, [...(before.get(v) || []), id]); }
  return () => Promise.all([...before].map(([v, group]) => bulkApi(group, { [field]: v })));
}
export const trashDocs = (ids: any, msg = t('Documents moved to trash')) => bulk(ids, { action: 'trash' }, msg, (ids) => bulkApi(ids, { action: 'restore' }));
export const markReviewed = (ids: any, msg = t('Documents marked as reviewed')) => { const inbox = inboxIds(); return bulk(ids, { remove_tags: inbox }, msg, (ids) => bulkApi(ids, { add_tags: inbox })); };
export function setTheme(t: any) { t ? (localStorage.theme = t) : delete localStorage.theme; document.documentElement.dataset.theme = t || ''; themeColor(); store.set({}); }
/** La barra del sistema (y la del navegador en móvil) toma el color de fondo de la app. */
export function themeColor() { const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(); document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]').forEach((m) => { m.content = bg; m.removeAttribute('media'); }); }
if (localStorage.theme) { document.documentElement.dataset.theme = localStorage.theme; themeColor(); }
export const isDark = () => (document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
export const inboxIds = () => S().labels.tag.filter((t) => t.is_inbox).map((t) => t.id);
export const canWrite = () => S().user?.role !== 'viewer';
export const isAdmin = () => S().user?.role === 'admin';
/** Cerrar sesión también borra lo guardado sin conexión en este dispositivo. */
export async function logout() {
  await api('/auth/logout', { method: 'POST' }).catch(() => {});
  try { localStorage.removeItem('offline'); await caches.delete(OFFLINE); } catch {}
  navigator.clearAppBadge?.().catch(() => {});
  location.reload();
}
export const openJobs = () => { api('/jobs').then((jobs) => store.set({ jobs })); store.set({ jobsOpen: true, menu: false }); };

// carpetas
export function toggleOpen(id: any, on?: any) { const open = new Set(S().open); (on ?? !open.has(id)) ? open.add(id) : open.delete(id); localStorage.open = JSON.stringify([...open]); store.set({ open }); }
export async function newFolder(parent_id: any = null): Promise<any> {
  const parent = folderOf(parent_id);
  const name = await ask({ title: parent ? t('New folder in “{name}”', { name: parent.name }) : t('New folder'), input: true, placeholder: t('Folder name'), ok: t('Create') });
  const f = name && await attempt(api('/folders', { json: { name, parent_id } }));
  if (f) { await loadMeta(); parent_id && toggleOpen(parent_id, true); }
  return f;
}
export async function renameFolder(f: any) {
  const name = await ask({ title: t('Rename'), input: true, value: f.name, ok: t('Save') });
  if (name && name !== f.name) { await attempt(api(`/folders/${f.id}`, { method: 'PATCH', json: { name } })); loadMeta(); }
}
export async function deleteFolder(f: any) {
  const sub = kids(f.id).length, parent = folderOf(f.parent_id);
  const text = (parent ? t('Its documents aren’t deleted: they move to “{name}”.', { name: parent.name }) : t('Its documents aren’t deleted: they’re left without a folder.')) + (sub ? ' ' + t('Its subfolders are deleted too.') : '');
  if (!await ask({ title: t('Delete the folder “{name}”?', { name: f.name }), text, ok: t('Delete folder'), danger: true })) return;
  await attempt(api(`/folders/${f.id}`, { method: 'DELETE' }), t('Folder deleted'));
  if (S().route.f === f.id) nav({ f: f.parent_id || null }, true);
  refresh();
}
export const folderMenu = (f: any) => [['folder', t('New subfolder'), () => newFolder(f.id)], ['edit', t('Rename'), () => renameFolder(f)], ['trash', t('Delete folder'), () => deleteFolder(f), true]];
export const moveTo = (ids: any, folder_id: any) => { const undo = restoreField([...ids], 'folder_id'); return bulk(ids, { folder_id }, folder_id ? t('Moved to “{name}”', { name: folderOf(folder_id)?.name }) : t('Removed from its folder'), undo); };
/** Arrastrar documentos de la lista y soltarlos sobre una carpeta los mueve. */
export const DND = 'application/x-papiro-docs';
export const dropOn = (folder_id: any) => canWrite() && {
  'data-drop': String(folder_id ?? 0),
  onDragOver: (e) => { if ([...e.dataTransfer.types].includes(DND)) { e.preventDefault(); e.currentTarget.classList.add('drop-on'); } },
  onDragLeave: (e) => e.currentTarget.classList.remove('drop-on'),
  onDrop: (e) => { e.currentTarget.classList.remove('drop-on'); const ids = e.dataTransfer.getData(DND); if (ids) { e.preventDefault(); moveTo(ids.split(',').map(Number), folder_id); } },
};

// aplicación instalable
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); store.set({ install: e }); });
addEventListener('appinstalled', () => store.set({ install: null }));
addEventListener('online', () => { store.set({ online: true }); S().down ? boot() : S().user && refresh(); });
addEventListener('offline', () => store.set({ online: false }));
/** Archivos que llegaron con «Compartir → Papiro»: el service worker los guardó y aquí se suben. */
export async function takeShared() {
  if (!('caches' in window)) return;
  const cache = await caches.open('papiro-share'), files = [];
  for (const k of await cache.keys()) {
    const r = await cache.match(k);
    files.push(new File([await r.blob()], decodeURIComponent(r.headers.get('X-Name') || t('document')), { type: r.headers.get('Content-Type') || '' }));
    await cache.delete(k);
  }
  upload(files);
}


// ───────────── arrastrar documentos a una carpeta en el móvil ─────────────
// Mantener pulsado un documento lo selecciona; sin soltar, moverlo lo convierte en una ficha que se
// puede dejar sobre una carpeta (tarjeta, «‹ Superior» o carpeta de la barra lateral).
let carry = null;
export function armCarry(x: number, y: number) { carry = { x, y, on: false }; }
export function carryMove(e) {
  if (!carry) return;
  const t0 = e.touches[0]; e.preventDefault(); // mientras se sostiene un documento, la lista no se desplaza
  if (!carry.on && Math.hypot(t0.clientX - carry.x, t0.clientY - carry.y) < 10) return;
  if (!carry.on) {
    carry.on = true; buzz(12);
    carry.ghost = Object.assign(document.createElement('div'), { className: 'carry' });
    carry.ghost.textContent = tn(S().picked.size, '{n} document', '{n} documents');
    document.body.append(carry.ghost);
  }
  carry.ghost.style.transform = `translate(${t0.clientX - 40}px, ${t0.clientY - 56}px)`;
  const under = document.elementFromPoint(t0.clientX, t0.clientY)?.closest('[data-drop]');
  if (under !== carry.target) { carry.target?.classList.remove('drop-on'); under?.classList.add('drop-on'); if (under) buzz(6); carry.target = under; }
  // cerca de los bordes de la lista, se desplaza sola para alcanzar las carpetas
  const list = document.querySelector('.list'), r = list?.getBoundingClientRect();
  carry.scroll = r ? (t0.clientY < r.top + 70 ? -14 : t0.clientY > r.bottom - 90 ? 14 : 0) : 0;
  if (carry.scroll && !carry.raf) { const step = () => { if (!carry?.scroll) { carry && (carry.raf = 0); return; } list.scrollTop += carry.scroll; carry.raf = requestAnimationFrame(step); }; carry.raf = requestAnimationFrame(step); }
}
export function carryEnd() {
  if (!carry) return;
  const c = carry; carry = null; cancelAnimationFrame(c.raf || 0); c.ghost?.remove(); c.target?.classList.remove('drop-on');
  if (c.on && c.target) { const f = c.target.dataset.drop; moveTo(new Set(S().picked), f === '0' ? null : Number(f)); }
}
addEventListener('touchmove', carryMove, { passive: false }); addEventListener('touchend', carryEnd); addEventListener('touchcancel', carryEnd);

