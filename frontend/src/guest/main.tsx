/**
 * 🔗 A video-call guest's page (g.html, served at /g; docs/VIDEO_CALLS.md "Guest links").
 *
 * Someone with no account opens the host's link (`/g#<token>`). This entry is deliberately NOT the app: no
 * sign-in, no sync, no offline stores, no service worker, no analytics — only the call. The token is read from
 * the fragment (never sent to a server by the browser), kept in this tab's sessionStorage and wiped from the
 * address bar.
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import { disableAnalyticsForPage } from '../services/analytics';
import { GuestCallApp } from './GuestCallApp';
import '../index.css';

disableAnalyticsForPage();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <GuestCallApp />
  </React.StrictMode>,
);
