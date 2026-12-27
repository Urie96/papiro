import { render } from 'preact';
import { html } from 'htm/preact';
import './styles/base.css';
import './styles/layout.css';
import './styles/list.css';
import './styles/detail.css';
import './styles/overlays.css';
import './styles/motion.css';
import './styles/features.css';
import './styles/responsive.css';
import './styles/extras.css';
import { App } from './app';

render(html`<${App} />`, document.getElementById('app')!);
