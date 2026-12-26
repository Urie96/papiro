import { html } from 'htm/preact';
import { useState } from 'preact/hooks';
import { t } from './i18n';
import { api, store, start, CONSENT, S } from './core';

export function Auth({ setup }) {
  const [u, setU] = useState(''), [p, setP] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const oidc = S().oidc;
  const go = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { const user = await api(setup ? '/auth/setup' : '/auth/login', { json: { username: u, password: p }, quiet: true }); store.set({ user, setup: false }); CONSENT || start(); }
    catch (x) { setErr(x.message); } setBusy(false);
  };
  return html`<div class="auth"><form onSubmit=${go}>
    <div class="brand"><img class="logo" src="/assets/icon.svg" alt="" />Papiro</div>
    <h1>${setup ? t('Create your admin account') : t('Sign in')}</h1>
    ${setup && html`<div class="muted">${t('This is the first time this installation has been opened. This account will have full control.')}</div>`}
    <label class="field">${t('Username')}<input class="input" value=${u} onInput=${(e) => setU(e.target.value)} autocomplete="username" autofocus required /></label>
    <label class="field">${t('Password')}<input class="input" type="password" value=${p} onInput=${(e) => setP(e.target.value)} autocomplete=${setup ? 'new-password' : 'current-password'} minlength=${setup ? 8 : 1} required /></label>
    ${err && html`<div class="err">${err}</div>`}
    <button class="btn primary big" disabled=${busy}>${setup ? t('Create account') : t('Log in')}</button>
    ${!setup && oidc && html`<a class="btn big" href=${oidc.login_url}>${t('Sign in with {provider}', { provider: oidc.name })}</a>`}
  </form></div>`;
}


