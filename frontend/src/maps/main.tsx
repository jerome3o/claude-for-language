/**
 * 🌍 Map quiz — the public page's entry (maps.html, served at /maps and /maps/<country>; docs/MAP_QUIZ.md).
 * Deliberately NOT the app: no sign-in, no sync, no API, no analytics, no service worker of its own — just the game.
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import { MapQuizApp } from './MapQuizApp';
import './maps.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MapQuizApp />
  </React.StrictMode>,
);
