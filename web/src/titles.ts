import { html } from 'htm/preact';
import { useState, useEffect, useMemo, useRef } from 'preact/hooks';
import { t, tn, LANG } from './i18n';
import { cls, debounce } from './utils';
import { Icon } from './icons';
import { api, attempt, store, bulk, restoreField } from './core';

const TOKENS = [['correspondent', 'Correspondent'], ['type', 'Type'], ['person', 'Person'], ['folder', 'Folder'], ['monthname', 'Month'], ['year', 'Year'], ['date', 'Date'], ['amount', 'Amount'], ['title', 'Current title'], ['file', 'File name']];
export function Titles() {
  const [cfg, setCfg] = useState(null), [prev, setPrev] = useState([]), input = useRef<any>();
  useEffect(() => { api('/settings/titles').then((c) => setCfg({ ...c, lang: c.lang || LANG })); }, []);
  const preview = useMemo(() => debounce((tpl) => tpl.trim() ? api(`/settings/titles/preview?template=${encodeURIComponent(tpl)}&lang=${LANG}`).then(setPrev).catch(() => {}) : setPrev([]), 250), []);
  useEffect(() => { cfg && preview(cfg.template); }, [cfg?.template]);
  if (!cfg) return html`<span class="spinner" />`;
  const insert = (tok) => { const el = input.current, at = el.selectionStart ?? cfg.template.length, sep = cfg.template && !/[\s·\-–]$/.test(cfg.template.slice(0, at)) ? ' · ' : ''; const v = cfg.template.slice(0, at) + sep + `{${tok}}` + cfg.template.slice(at); setCfg({ ...cfg, template: v }); setTimeout(() => el.focus()); };
  const save = () => attempt(api('/settings/titles', { method: 'PUT', json: { ...cfg, lang: LANG } }), t('Title template saved'));
  return html`<h2>${t('Automatic titles')}</h2><p>${t('Give documents consistent names, like “CFE · Bill · Nov 2026”, instead of “IMG_4821”. A part with no data is left out together with its separator.')}</p>
    <label class="field">${t('Template')}<input class="input" ref=${input} placeholder=${t('e.g. {correspondent} · {type} · {monthname} {year}')} value=${cfg.template} onInput=${(e) => setCfg({ ...cfg, template: e.target.value })} /></label>
    <div class="tokens">${TOKENS.map(([k, l]) => html`<button class="chip" onClick=${() => insert(k)}><${Icon} n="plus" />${t(l)}</button>`)}</div>
    ${prev.length > 0 && html`<h5 class="sub-h">${t('Preview with your latest documents')}</h5><div class="preview">${prev.map((p) => html`<div key=${p.id}><span class="faint">${p.before}</span><${Icon} n="chev" /><b>${p.after || t('(unchanged)')}</b></div>`)}</div>`}
    <label class=${cls('choice', cfg.auto && 'on')} style="margin-top:14px"><input type="checkbox" checked=${cfg.auto} onChange=${(e) => setCfg({ ...cfg, auto: e.target.checked })} />
      <span><b>${t('Apply it when filing')}</b><small>${t('When a document leaves the inbox (marked as reviewed or filed from Review) it takes this title by itself.')}</small></span></label>
    <div class="row wrap" style="margin-top:14px"><button class="btn primary" onClick=${save}>${t('Save')}</button>
      <span class="faint">${t('To apply it to documents you already have, select them and tap “Auto title”.')}</span></div>`;
}
export async function retitle(ids) {
  const undo = restoreField([...ids], 'title');
  const ok = await bulk(ids, { action: 'retitle' }, tn(ids.size ?? ids.length, '{n} document renamed', '{n} documents renamed'), () => undo());
  return ok;
}

