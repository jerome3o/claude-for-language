/**
 * 🌍 Name It — the public page's entry (name-it.html, served at /name-it and /name-it/<id>; docs/NAME_IT.md).
 * Deliberately NOT the app: no sign-in, no sync, no analytics, no service worker — just the game.
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import { NameItApp } from './NameItApp';
import './name-it.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <NameItApp />
  </React.StrictMode>,
);
