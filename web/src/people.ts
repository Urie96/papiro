import { html } from 'htm/preact';
import { cls } from './utils';
import { Icon } from './icons';
import { S, useStore, nav } from './core';

const persons = () => S().labels.tag.filter((l) => l.is_person);
/** Inicial (o el emoji con que empieza el nombre) en un círculo de su color. */
export function Avatar({ l, size = 22 }) {
  const first = [...(l.name.trim() || '?')][0];
  return html`<span class="avatar-dot" style=${`--c:${l.color};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.5)}px`} title=${l.name}>${/\p{Extended_Pictographic}/u.test(first) ? first : first.toUpperCase()}</span>`;
}
/** Filtro de un toque: tocar a alguien muestra solo lo suyo; tocarlo otra vez, todo. */
export function PeopleChips() {
  const s = useStore(), r = s.route, ps = persons();
  if (!ps.length) return null;
  const pick = (id) => { const others = r.tags.filter((x) => !ps.some((p) => p.id === x)); nav({ tags: r.tags.includes(id) ? others : [...others, id] }); };
  return ps.map((p) => html`<button class=${cls('chip person', r.tags.includes(p.id) && 'on')} key=${p.id} onClick=${() => pick(p.id)}><${Avatar} l=${p} size=${20} /><span>${p.name}</span></button>`);
}

