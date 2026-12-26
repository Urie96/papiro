import { html } from 'htm/preact';
import { useState, useEffect, useRef } from 'preact/hooks';
import { t } from './i18n';
import { cls } from './utils';
import { Icon } from './icons';

export function PageImg({ id, n }) {
  const [bad, setBad] = useState(false);
  if (bad) return html`<div class="page-error"><${Icon} n="help" /><b>${t('Couldn’t show page {n}', { n })}</b>
    <span>${t('The extracted text is still available in the Text tab. If the problem continues, an admin can check it in Settings → Health.')}</span>
    <button class="btn sm" onClick=${() => setBad(false)}>${t('Retry')}</button></div>`;
  return html`<img loading=${n > 1 ? 'lazy' : 'eager'} decoding="async" src=${`/api/documents/${id}/pages/${n}?v=2`} alt=${t('Page {n}', { n })} onLoad=${(e) => e.target.classList.add('loaded')} onError=${() => setBad(true)} />`;
}

// ───────────── visor de páginas: pellizcar para ampliar, doble toque, indicador de página ─────────────
export function Pages({ id, n }) {
  const box = useRef<any>(), inner = useRef<any>(), zoom = useRef(1), [z, setZ] = useState(1), [page, setPage] = useState(1), [show, setShow] = useState(false);
  const apply = (nz, cx, cy) => {
    // ampliar alrededor del punto (cx, cy) de la pantalla: el contenido bajo el dedo no se mueve
    const el = box.current, old = zoom.current; nz = Math.max(1, Math.min(4, nz));
    const px = el.scrollLeft + cx, py = el.scrollTop + cy;
    zoom.current = nz; inner.current.style.transform = ''; inner.current.style.setProperty('--zoom', nz); el.classList.toggle('zoomed', nz > 1.01); setZ(nz);
    requestAnimationFrame(() => { el.scrollLeft = px * (nz / old) - cx; el.scrollTop = py * (nz / old) - cy; });
  };
  useEffect(() => {
    const el = box.current; let pinch: any = null, lastTap = 0, hide: any = 0;
    const d2 = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const start = (e) => {
      if (e.touches.length === 2) { const r = el.getBoundingClientRect(); const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, cy = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
        pinch = { d: d2(e.touches), cx, cy, k: 1 }; inner.current.style.transformOrigin = `${el.scrollLeft + cx}px ${el.scrollTop + cy}px`; }
      else if (e.touches.length === 1) { const now = performance.now(), r = el.getBoundingClientRect();
        if (now - lastTap < 280) { apply(zoom.current > 1.2 ? 1 : 2.5, e.touches[0].clientX - r.left, e.touches[0].clientY - r.top); lastTap = 0; } else lastTap = now; }
    };
    const moveT = (e) => { if (!pinch || e.touches.length !== 2) return; e.preventDefault(); const k = Math.max(1 / zoom.current, Math.min(4 / zoom.current, d2(e.touches) / pinch.d)); pinch.k = k; inner.current.style.transform = `scale(${k})`; };
    const end = (e) => { if (pinch && e.touches.length < 2) { const p = pinch; pinch = null; apply(zoom.current * p.k, p.cx, p.cy); } };
    const noGesture = (e) => e.preventDefault();
    const dbl = (e) => { const r = el.getBoundingClientRect(); apply(zoom.current > 1.2 ? 1 : 2, e.clientX - r.left, e.clientY - r.top); };
    const scroll = () => { setShow(true); clearTimeout(hide); hide = setTimeout(() => setShow(false), 900); };
    el.addEventListener('touchstart', start, { passive: true }); el.addEventListener('touchmove', moveT, { passive: false }); el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
    el.addEventListener('gesturestart', noGesture); el.addEventListener('dblclick', dbl); el.addEventListener('scroll', scroll, { passive: true });
    const io = new IntersectionObserver((es) => { for (const x of es) if (x.isIntersecting) setPage(Number((x.target as HTMLElement).dataset.n)); }, { root: el, threshold: 0.5 });
    el.querySelectorAll('[data-n]').forEach((x: any) => io.observe(x));
    return () => { io.disconnect(); clearTimeout(hide); ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'gesturestart', 'dblclick', 'scroll'].forEach((t) => el.removeEventListener(t, { touchstart: start, touchmove: moveT, touchend: end, touchcancel: end, gesturestart: noGesture, dblclick: dbl, scroll }[t])); };
  }, [id]);
  return html`<div class="pages-wrap"><div class="pages scroll" ref=${box} key=${id}><div class="pages-inner" ref=${inner} style="--zoom:1">
      ${Array.from({ length: Math.max(n, 1) }, (_, i) => html`<div class="pg" data-n=${i + 1}><${PageImg} id=${id} n=${i + 1} /></div>`)}</div></div>
    ${n > 1 && html`<span class=${cls('pg-pill', (show || z > 1) && 'on')}>${page} / ${n}</span>`}
    ${z > 1.01 && html`<button class="pg-reset" onClick=${() => apply(1, 0, 0)}>${Math.round(z * 100)} % · ${t('Fit')}</button>`}</div>`;
}

