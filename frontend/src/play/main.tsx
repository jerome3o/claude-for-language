/**
 * 🤝 In-person games — the GUEST's page (play.html, served at /play; docs/IN_PERSON_GAMES.md).
 *
 * Someone with no account and no app opens the host's link (`/play#<token>`) on their phone. This entry is
 * deliberately NOT the app: no sign-in, no sync, no offline stores, no service worker, no analytics — just the
 * game. The token is read from the fragment (never sent to a server by the browser), moved into this tab's
 * sessionStorage and wiped from the address bar.
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import { disableAnalyticsForPage } from '../services/analytics';
import { GuestApp } from './GuestApp';
import '../index.css';

disableAnalyticsForPage();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <GuestApp />
  </React.StrictMode>,
);
