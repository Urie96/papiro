import { html } from 'htm/preact';
import { useState, useEffect } from 'preact/hooks';
import { t, tn } from './i18n';
import { fmtDate } from './utils';
import { Icon } from './icons';
import { store, api, toast, OFFLINE } from './core';
import { Pages } from './pages';

const offlineList = () => { try { return JSON.parse(localStorage.offline || '[]'); } catch { return []; } };
export const isOffline = (id) => offlineList().some((x) => x.id === id);
const offlineUrls = (d) => {
  const pdf = (d.has_archive || d.mime === 'application/pdf') && d.pages > 0;
  return [`/api/documents/${d.id}`, `/api/documents/${d.id}/thumb?v=2`, ...(pdf ? Array.from({ length: Math.min(d.pages, 40) }, (_, i) => `/api/documents/${d.id}/pages/${i + 1}?v=2`) : []),
    ...(!pdf && d.mime.startsWith('image/') ? [`/api/documents/${d.id}/file?variant=original`] : [])];
};
export async function keepOffline(d, on) {
  if (!('caches' in window)) return toast(t('This browser can’t keep documents offline'), 'warn');
  const c = await caches.open(OFFLINE), urls = offlineUrls(d);
  if (on) {
    toast(t('Saving “{title}” on this device…', { title: d.title }));
    try { await c.addAll(urls); } catch { return toast(t('Couldn’t save it offline; try again with a connection'), 'bad'); }
    localStorage.offline = JSON.stringify([...offlineList().filter((x) => x.id !== d.id), { id: d.id, title: d.title, pages: d.pages, mime: d.mime, has_archive: d.has_archive, created: d.created, has_thumb: d.has_thumb, original_name: d.original_name }]);
    toast(t('Available offline'));
  } else {
    await Promise.all(urls.map((u) => c.delete(u)));
    localStorage.offline = JSON.stringify(offlineList().filter((x) => x.id !== d.id));
    toast(t('Removed from this device'));
  }
  store.set({});
}
/** Sin conexión con el servidor: lo guardado en el teléfono sigue a mano. */
export function OfflineShelf() {
  const [open, setOpen] = useState(null), [doc, setDoc] = useState(null), list = offlineList();
  useEffect(() => { if (open) api(`/documents/${open.id}`).then(setDoc).catch(() => setDoc({ ...open, content: '' })); else setDoc(null); }, [open]);
  if (open) {
    const pdf = (open.has_archive || open.mime === 'application/pdf') && open.pages > 0;
    return html`<div class="offline-doc"><div class="scan-bar"><button class="btn ghost" onClick=${() => setOpen(null)}><${Icon} n="back" /></button><b class="grow">${open.title}</b></div>
      ${pdf ? html`<${Pages} id=${open.id} n=${Math.min(open.pages, 40)} />` : open.mime.startsWith('image/') ? html`<div class="pages scroll"><img src=${`/api/documents/${open.id}/file?variant=original`} alt="" class="loaded" /></div>`
        : html`<div class="textview scroll">${doc?.content || ''}</div>`}</div>`;
  }
  if (!list.length) return null;
  return html`<div class="shelf"><h5 class="sub-h">${t('Saved on this device')}</h5>${list.map((d) => html`<button class="app-row" key=${d.id} onClick=${() => setOpen(d)}>
    ${d.has_thumb ? html`<img class="thumb" src=${`/api/documents/${d.id}/thumb?v=2`} alt="" />` : html`<div class="thumb">${(d.original_name || '').split('.').pop()}</div>`}
    <div class="grow" style="text-align:left"><b>${d.title}</b><small>${fmtDate(d.created)}${d.pages > 1 ? ' · ' + tn(d.pages, '{n} page', '{n} pages') : ''}</small></div></button>`)}</div>`;
}

