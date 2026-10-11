import React from 'react';
import ReactDOM from 'react-dom/client';
import { memoryKV, SettingsStore, SitesStore } from '../../src/core/storage';
import type { OptionsEnv } from '../../src/options/env';
import { OptionsApp } from '../../src/options/OptionsApp';
import '../../src/styles/app.css';

const q = new URLSearchParams(location.search);
const kv = memoryKV({
  'dd:settings': {
    onboarded: true,
    theme: q.get('theme') ?? 'system',
    modes: { phone: 'mine', email: 'randomMine' },
    values: { phone: ['9876543210', '9123456780'], email: ['hello@example.com'] },
    profiles: [
      {
        id: 'p1',
        name: 'Test User 1',
        values: { firstName: 'Aarav', lastName: 'Sharma', email: 'aarav@example.com', phone: '9876543210' },
      },
      { id: 'p2', name: 'Client Demo', values: {} },
    ],
    activeProfileId: 'p1',
    siteRules: { mode: 'blocklist', blocklist: ['bank.example.com'], allowlist: [] },
  },
});
const env: OptionsEnv = {
  settings: new SettingsStore(kv),
  sites: new SitesStore(kv),
  getShortcuts: () =>
    Promise.resolve([
      { name: '_execute_action', description: 'Open DummyDrop', shortcut: 'Alt+Shift+F' },
      { name: 'fill-all-active-profile', description: 'Fill', shortcut: '' },
    ]),
  openShortcutsPage: () => undefined,
  siteAccess: {
    list: () => Promise.resolve(['*://example.com/*', '*://shop.example.org/*', 'https://pay.example.net/*']),
    request: () => Promise.resolve(true),
    remove: () => Promise.resolve(true),
  },
  download: () => undefined,
  now: () => Date.now(),
};
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <OptionsApp env={env} />
  </React.StrictMode>,
);
