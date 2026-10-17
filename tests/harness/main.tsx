import React from 'react';
import ReactDOM from 'react-dom/client';
import { PORT_NAME, type FromFrame, type ToFrame } from '../../src/core/messaging/protocol';
import type { FramePort } from '../../src/core/messaging/tab';
import { FrameSession, type PortLike } from '../../src/core/scanner';
import { memoryKV, SettingsStore, LearnedStore, SitesStore } from '../../src/core/storage';
import { PopupApp } from '../../src/popup/App';
import type { PopupEnv } from '../../src/popup/env';
import '../../src/styles/app.css';

const q = new URLSearchParams(location.search);
const state = q.get('state') ?? 'fields';

const DEMO = `<body style="font:14px system-ui;padding:24px;max-width:420px">
<h2>Create your account</h2>
<form>
<p><label for="fn">First name</label><br><input id="fn" name="first_name"></p>
<p><label for="ln">Last name</label><br><input id="ln" name="last_name"></p>
<p><label for="em">Email address</label><br><input id="em" type="email" name="email"></p>
<p><label for="ph">Mobile number</label><br><input id="ph" type="tel" name="mobile" maxlength="10"></p>
<p><label for="pw">Password</label><br><input id="pw" type="password" name="password" autocomplete="new-password"></p>
<p><label for="dob">Date of birth</label><br><input id="dob" type="date" name="dob"></p>
<p><label for="co">Company</label><br><input id="co" name="company"></p>
<p><input name="fld_77" aria-label="Referral note"></p>
<p><label for="c">Country</label><br><select id="c" name="country"><option value="">Select country</option><option>United States</option><option>India</option></select></p>
<p><fieldset><legend>Contact by</legend><label><input type="radio" name="cb"> Email</label> <label><input type="radio" name="cb"> Phone</label></fieldset></p>
<p><label><input type="checkbox" name="t"> I accept the terms</label></p>
<p><label for="cc">Card number</label><br><input id="cc" name="cardnumber" autocomplete="cc-number"></p>
<p><label for="msg">Message</label><br><textarea id="msg" name="message"></textarea></p>
</form></body>`;

function linked() {
  const toFrame: ((m: ToFrame) => void)[] = [];
  const toPopup: ((m: FromFrame) => void)[] = [];
  const frameDisc: (() => void)[] = [];
  const copy = <T,>(m: T): T => JSON.parse(JSON.stringify(m)) as T;
  const popup: FramePort = {
    postMessage: (m) => queueMicrotask(() => toFrame.forEach((cb) => cb(copy(m)))),
    disconnect: () => frameDisc.forEach((cb) => cb()),
    onMessage: { addListener: (cb) => void toPopup.push(cb) },
    onDisconnect: { addListener: () => undefined },
  };
  const frame: PortLike = {
    name: PORT_NAME,
    postMessage: (m) => queueMicrotask(() => toPopup.forEach((cb) => cb(copy(m)))),
    onMessage: { addListener: (cb) => void toFrame.push(cb) },
    onDisconnect: { addListener: (cb) => void frameDisc.push(cb) },
  };
  return { popup, frame };
}

const iframe = document.getElementById('page') as HTMLIFrameElement;
iframe.srcdoc = state === 'empty' ? '<body><p>No forms here.</p></body>' : DEMO;
iframe.addEventListener('load', () => {
  const doc = iframe.contentDocument as Document;
  let onConnect: ((p: PortLike) => void) | null = null;
  new FrameSession(
    doc,
    { onConnect: { addListener: (cb) => void (onConnect = cb), removeListener: () => undefined } },
    { checkLayout: true, debounceMs: 100 },
  );

  const settingsInit: Record<string, unknown> = {
    onboarded: state !== 'onboarding',
    theme: q.get('theme') ?? 'system',
    profiles: [{ id: 'p1', name: 'Test User 1', values: {} }],
    activeProfileId: 'p1',
    siteRules: { mode: 'blocklist', blocklist: state === 'blocked' ? ['example.com'] : [], allowlist: [] },
  };
  const kv = memoryKV({ 'dd:settings': { lastSeenVersion: '1.0.0', ...settingsInit } });
  const url =
    state === 'restricted'
      ? 'chrome://extensions'
      : state === 'pdf'
        ? 'https://example.com/a.pdf'
        : 'https://shop.example.com/signup';
  const env: PopupEnv = {
    getActiveTab: () => Promise.resolve({ id: 1, url }),
    tabApi: {
      inject: () => (state === 'scanning' ? new Promise<number[]>(() => undefined) : Promise.resolve([0])),
      connect: () => {
        const { popup, frame } = linked();
        onConnect?.(frame);
        return popup;
      },
    },
    settings: new SettingsStore(kv),
    sites: new SitesStore(kv),
    learned: new LearnedStore(kv),
    version: '1.0.0',
    reviewUrl: '',
    openUrl: () => undefined,
    openOptions: () => undefined,
    panel: { supported: true, open: () => Promise.resolve(), close: () => Promise.resolve(false) },
    closeSelf: () => undefined,
    floating: { supported: true, open: () => Promise.resolve(), command: () => undefined },
    siteAccess: {
      has: () => Promise.resolve(false),
      request: () => Promise.resolve(true),
      remove: () => Promise.resolve(true),
    },
    frameAccess: { has: () => Promise.resolve(false), request: () => Promise.resolve(true) },
  };
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <PopupApp env={env} />
    </React.StrictMode>,
  );
});
