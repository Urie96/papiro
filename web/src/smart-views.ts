import { html } from 'htm/preact';
import { t, tn } from './i18n';
import { Icon } from './icons';
import { S, store, api, nav, parseHash, go, buzz, ask, attempt, undoable, loadMeta, queryOf, labelOf } from './core';

export const routeString = (r) => { const p = new URLSearchParams(); if (r.view !== 'all') p.set('view', r.view); for (const k of ['q', 'c', 't', 'f', 'from', 'to', 'sort']) if (r[k]) p.set(k, r[k]); if (r.tags.length) p.set('tags', r.tags.join(',')); return p.toString(); };
export const currentView = () => { const now = routeString(S().route); return now && S().views.find((v) => v.route === now); };
export function openRoute(str) { const prev = S().route; history.pushState(null, '', '#/?' + str); buzz(); go(prev, parseHash()); }
export async function saveView() {
  const r = S().route, guess = [r.q, labelOf('correspondent', r.c)?.name, labelOf('doctype', r.t)?.name, ...r.tags.map((x) => labelOf('tag', x)?.name)].filter(Boolean).join(' · ');
  const name = await ask({ title: t('Save this search'), text: t('It shows up as a smart folder that is always up to date.'), input: true, value: guess, placeholder: t('Name'), ok: t('Save') });
  if (!name) return;
  if (await attempt(api('/views', { json: { name, query: queryOf(r).toString(), route: routeString(r) } }), t('Saved as a smart folder'))) loadMeta();
}
export async function deleteView(v) {
  if (await attempt(api(`/views/${v.id}`, { method: 'DELETE' }))) {
    undoable(t('Smart folder deleted'), () => api('/views', { json: { name: v.name, query: v.query, route: v.route } }));
    loadMeta();
  }
}
export function ViewCard({ v }) {
  return html`<button class="fcard smart" onClick=${() => openRoute(v.route)} title=${v.name}><span class="fc-back" />
    <span class="fc-front"><span class="spark"><${Icon} n="spark" /></span><span class="name">${v.name}</span><small>${tn(v.count, '{n} document', '{n} documents')}</small></span></button>`;
}

