import { html } from 'htm/preact';
import { useState, useEffect, useRef } from 'preact/hooks';
import { t, tn } from './i18n';
import { cls, fmtDate, fmtMoney } from './utils';
import { Icon } from './icons';
import { store, api, nav, refresh, attempt, suggestions, inboxIds, folderOf, buzz } from './core';

export function Review() {
  const [list, setList] = useState(null), [i, setI] = useState(0), [fly, setFly] = useState(null), [last, setLast] = useState(null), card = useRef<any>(), g = useRef(null);
  const close = () => { store.set({ review: false }); refresh(); };
  useEffect(() => { api('/documents?inbox=true&limit=200&sort=added&order=asc').then((r) => setList(r.items)).catch(() => setList([])); }, []);
  const d = list?.[i], next = list?.[i + 1];
  const go = (dir) => setFly(dir);
  useEffect(() => {
    if (!fly || !d) return;
    const done = async () => {
      if (fly === 'right') {
        const sg = suggestions(d).pend.length;
        if (sg) await attempt(api(`/documents/${d.id}/suggest`, { json: { action: 'accept' } }));
        const inbox = d.tags.filter((x) => inboxIds().includes(x));
        if (await attempt(api(`/documents/${d.id}`, { method: 'PATCH', json: { remove_tags: inbox } }))) setLast({ d, inbox });
      } else if (fly === 'up') { store.set({ review: false }); nav({ doc: d.id }); return; }
      else setLast(null);
      setFly(null); setI(i + 1); buzz();
    };
    const tm = setTimeout(done, 260); return () => clearTimeout(tm);
  }, [fly]);
  const undo = async () => { if (!last) return; await attempt(api(`/documents/${last.d.id}`, { method: 'PATCH', json: { add_tags: last.inbox } })); setLast(null); setI(Math.max(0, i - 1)); };
  // arrastre con el dedo o el ratón
  const down = (e) => { if (fly) return; g.current = { x: e.clientX, y: e.clientY, t: performance.now() }; e.currentTarget.setPointerCapture(e.pointerId); card.current.classList.add('dragging'); };
  const move = (e) => { if (!g.current) return; const dx = e.clientX - g.current.x, dy = Math.min(0, e.clientY - g.current.y); g.current.dx = dx; g.current.dy = dy;
    card.current.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 18}deg)`; card.current.style.setProperty('--yes', Math.max(0, Math.min(1, dx / 110))); card.current.style.setProperty('--no', Math.max(0, Math.min(1, -dx / 110))); card.current.style.setProperty('--up', Math.max(0, Math.min(1, -dy / 120))); };
  const up = () => { const x = g.current; g.current = null; if (!x) return; card.current.classList.remove('dragging');
    const fast = Math.abs(x.dx || 0) / (performance.now() - x.t) > 0.5;
    if ((x.dx || 0) > 110 || (fast && x.dx > 40)) go('right'); else if ((x.dx || 0) < -110 || (fast && x.dx < -40)) go('left'); else if ((x.dy || 0) < -130) go('up');
    else { card.current.style.transform = ''; card.current.style.setProperty('--yes', 0); card.current.style.setProperty('--no', 0); card.current.style.setProperty('--up', 0); } };
  useEffect(() => { const k = (e) => { if (e.key === 'ArrowRight') go('right'); else if (e.key === 'ArrowLeft') go('left'); else if (e.key === 'ArrowUp') go('up'); else if (e.key === 'Escape') close(); }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true); });
  const face = (x, behind?) => {
    const sg = suggestions(x), folder = folderOf(x.folder_id), pdf = (x.has_archive || x.mime === 'application/pdf') && x.pages > 0;
    return html`<div class=${cls('rcard', behind && 'behind', !behind && fly && `fly-${fly}`)} ref=${behind ? null : card} key=${x.id}
        onPointerDown=${behind ? null : down} onPointerMove=${behind ? null : move} onPointerUp=${behind ? null : up} onPointerCancel=${behind ? null : up}>
      <div class="rimg">${pdf ? html`<img draggable=${false} src=${`/api/documents/${x.id}/pages/1?v=2`} alt="" />` : x.has_thumb ? html`<img draggable=${false} src=${`/api/documents/${x.id}/thumb?v=2`} alt="" />` : html`<span>${x.original_name.split('.').pop()}</span>`}
        <i class="stamp yes">${t('File it')}</i><i class="stamp no">${t('Later')}</i><i class="stamp up">${t('Edit')}</i></div>
      <div class="rinfo"><b>${x.title}</b><small>${[fmtDate(x.created), x.amount != null && fmtMoney(x.amount), x.pages > 1 && tn(x.pages, '{n} page', '{n} pages')].filter(Boolean).join(' · ')}</small>
        <div class="rchips">${sg.pend.map((p) => html`<span class="rchip sug"><${Icon} n=${p.icon} />${p.name}</span>`)}
          ${!sg.pend.length && folder && html`<span class="rchip"><${Icon} n="folder" />${folder.name}</span>`}
          ${!sg.pend.length && !folder && html`<span class="rchip faint">${t('No suggestions: it stays where it is')}</span>`}</div></div></div>`;
  };
  return html`<div class="review"><div class="scan-bar"><button class="btn ghost" onClick=${close}>${t('Close')}</button>
      <b class="grow">${list ? (d ? t('{n} of {total}', { n: i + 1, total: list.length }) : t('Inbox')) : ''}</b>
      <button class="btn icon ghost" title=${t('Undo')} disabled=${!last} onClick=${undo}><${Icon} n="restore" /></button></div>
    <div class="rstage">${!list ? html`<span class="spinner" />` : d ? html`${next && face(next, true)}${face(d)}`
      : html`<div class="empty"><div><div class="big"><${Icon} n="check" /></div><h3>${t('Inbox zero')}</h3><div>${t('Everything is filed. New documents will wait for you here.')}</div>
        <button class="btn primary" onClick=${close}>${t('Done')}</button></div></div>`}</div>
    ${d && html`<div class="ractions"><button class="rbtn no" title=${t('Later')} onClick=${() => go('left')}><${Icon} n="x" /></button>
      <button class="rbtn up" title=${t('Edit')} onClick=${() => go('up')}><${Icon} n="edit" /></button>
      <button class="rbtn yes" title=${t('File it')} onClick=${() => go('right')}><${Icon} n="check" /></button></div>
      <p class="rhint">${t('Swipe right to accept the suggestions and file it, left to leave it for later, up to edit it.')}</p>`}</div>`;
}

