import { render } from 'preact';
import { html } from 'htm/preact';
import './styles/app.css';
import { App } from './app';

render(html`<${App} />`, document.getElementById('app')!);
