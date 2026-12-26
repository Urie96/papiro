import { useEffect } from 'preact/hooks';
import { t, tn, LOCALE } from './i18n';

export const fmtDate = (d: any) => d ? new Date(d.length === 10 ? d + 'T12:00' : d.replace(' ', 'T') + 'Z').toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
export const fmtSize = (b: number) => b > 1e6 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
export const cls = (...a: any[]) => a.filter(Boolean).join(' ');
// The currency is unknown: a plain number with 2 decimals.
export const fmtMoney = (n: number) => n.toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** «Vencido», «Vence en 12 días»… o null si falta más de 60 días. */
export function dueLabel(d: string) {
  const n = Math.round((new Date(d + 'T12:00').getTime() - new Date(new Date().toDateString() + ' 12:00').getTime()) / 864e5);
  return n < 0 ? ['bad', t('Overdue')] : n === 0 ? ['bad', t('Due today')] : n <= 60 ? ['warn', tn(n, 'Due in {n} day', 'Due in {n} days')] : null;
}
/** Esc cierra la hoja o el menú que está encima (y nada más). */
export function useEsc(onClose: () => void) {
  useEffect(() => { const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true); }, []);
}
/** Un campo de texto que crece con su contenido (Safari no entiende field-sizing). */
export const autosize = (el: any) => {
  if (!el) return;
  const fit = () => { if (!el.offsetWidth) return; el.style.height = 'auto'; el.style.height = el.scrollHeight + 2 + 'px'; };
  // Se vuelve a medir cuando aparece (la pestaña Detalles estaba oculta) o cambia de ancho.
  if (!el._fit) { let w = 0; el._fit = new ResizeObserver(() => { if (el.offsetWidth !== w) { w = el.offsetWidth; fit(); } }); el._fit.observe(el); }
  fit();
};
export const debounce = (fn: (...a: any[]) => any, ms: number) => { let t: any; return (...a: any[]) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// iOS, app instalada con la barra de estado translúcida: el viewport mide lo que mide la pantalla menos
// la barra de estado, así que todo lo fijado abajo quedaba flotando con una franja vacía debajo. Se mide
// esa diferencia (--gap) y la app se estira hasta el borde real.
export function fitScreen() {
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const full = innerWidth > innerHeight ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
  const gap = standalone && /iP(hone|ad|od)/.test(navigator.userAgent) ? full - innerHeight : 0;
  document.documentElement.style.setProperty('--gap', `${gap > 0 && gap < 100 ? gap : 0}px`);
}
fitScreen(); addEventListener('resize', fitScreen); addEventListener('orientationchange', () => setTimeout(fitScreen, 300));

export const pad2 = (n) => String(n).padStart(2, '0');
export const localStamp = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
export const fmtWhen = (at: string) => new Date(at.replace(' ', 'T')).toLocaleString(LOCALE, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
