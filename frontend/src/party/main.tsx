/**
 * 🎉 Party games — the FAMILY's page (party.html, served at /party; docs/PARTY_GAMES.md). Like the in-person guest page
 * (src/play/main.tsx) this entry is NOT the app: no sign-in, no sync, no offline stores, no service worker, no analytics.
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import { disableAnalyticsForPage } from '../services/analytics';
import { GuestParty } from './GuestParty';
import '../index.css';

disableAnalyticsForPage();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <GuestParty />
  </React.StrictMode>,
);
