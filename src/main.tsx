import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './app/App';
import '@fontsource-variable/inter/opsz.css';
import './index.css';

// WebView2 shows its own autofill history popup over text inputs (it overlaps and gets clipped by
// the window edge). Opt every field out unless a component sets `autocomplete` explicitly.
document.addEventListener(
  'focusin',
  (event) => {
    const el = event.target;
    if (
      (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
      !el.hasAttribute('autocomplete')
    ) {
      el.setAttribute('autocomplete', 'off');
    }
  },
  true
);

const profile = import.meta.env.VITE_RUNTIME_PROBE;
if (profile) {
  void import('./repositories/RuntimeProbe').then((m) => m.runProbe(profile));
} else
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
