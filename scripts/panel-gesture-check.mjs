/**
 * Manual verification of the side panel with the production build and the real keyboard shortcut
 * (Windows only; keys are sent only while the Chrome window is in the foreground):
 *   npm run build && node scripts/panel-gesture-check.mjs
 */
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const log = (s) => process.stdout.write(`${s}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const form = (title, label) =>
  `<html><head><title>${title}</title></head><body><label for=x>${label}</label><input id=x name=email type=email><br><a id=go href="/b">next page</a></body></html>`;
const server = http
  .createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(
      req.url?.startsWith('/b')
        ? form('DD-PAGE-B', 'Second page email')
        : req.url?.startsWith('/c')
          ? form('DD-PAGE-C', 'Third page email')
          : form('DD-PAGE-A', 'First page email'),
    );
  })
  .listen(4180);

const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-prod-'));
fs.cpSync(path.join(root, process.env.DD_BUILD ?? '.output/chrome-mv3'), ext, { recursive: true });
const context = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'dd-profile-')), {
  channel: process.env.DD_BROWSER ?? 'chrome',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  args: ['--enable-unsafe-extension-debugging', '--remote-debugging-port=9333'],
  viewport: null,
});

/** Send a key combination only if the window titled `marker` is in the foreground. */
function pressShortcut(marker, keys = '%+f') {
  const script = `
    Add-Type @"
    using System; using System.Runtime.InteropServices; using System.Text;
    public class Fg { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
      [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n); }
"@
    Add-Type -AssemblyName System.Windows.Forms
    $ws = New-Object -ComObject wscript.shell
    [void]$ws.AppActivate('${marker}')
    Start-Sleep -Milliseconds 700
    $sb = New-Object System.Text.StringBuilder 256
    [void][Fg]::GetWindowText([Fg]::GetForegroundWindow(), $sb, 256)
    if ($sb.ToString() -notlike '*${marker}*') { 'ABORT foreground="' + $sb.ToString() + '"'; exit 3 }
    [System.Windows.Forms.SendKeys]::SendWait('${keys}')
    'sent'`;
  try {
    return execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim();
  } catch (e) {
    return `${(e.stdout ?? '').toString().trim()} (no key sent)`;
  }
}

const targets = async () =>
  (await (await fetch('http://127.0.0.1:9333/json/list')).json()).filter(
    (t) => t.url.includes('sidepanel.html') || t.url.includes('popup.html'),
  );
async function cdpText(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  const id = 1;
  const res = await new Promise((resolve) => {
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id === id) resolve(d);
    };
    ws.send(
      JSON.stringify({
        id,
        method: 'Runtime.evaluate',
        params: { expression: 'document.body.innerText', returnByValue: true },
      }),
    );
  });
  ws.close();
  return String(res.result?.result?.value ?? '')
    .replace(/\s+/g, ' ')
    .slice(0, 220);
}
/** Minimal CDP client for a popup/panel target. */
async function cdpClient(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    pending.get(d.id)?.(d);
  };
  const send = (method, params) =>
    new Promise((r) => {
      const i = ++n;
      pending.set(i, r);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  return {
    eval: async (expression, userGesture = false) =>
      (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture })).result
        ?.result?.value,
    screenshot: async (file) => {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'));
    },
    close: () => ws.close(),
  };
}
const clickButton = (page, label) =>
  page.eval(
    `(() => { const b=[...document.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.textContent).trim().startsWith(${JSON.stringify(label)})); if(!b) return 'no button'; b.click(); return 'clicked'; })()`,
    true,
  );

const describe = async (label) => {
  const t = await targets();
  log(`${label}: ${t.length ? t.map((x) => x.url.split('/').pop()).join(', ') : 'no popup/panel open'}`);
  for (const x of t) log(`   text: ${await cdpText(x)}`);
};

/** Retry until Chrome really is the foreground window, then send the shortcut once. */
async function press(marker, keys = '%+f') {
  for (let i = 0; i < 8; i++) {
    const out = pressShortcut(marker, keys);
    if (out === 'sent') return 'sent';
    await sleep(1200);
  }
  return 'NOT SENT (Chrome never became the foreground window)';
}

/** Can the extension see the tab's URL and run a script in it (i.e. was activeTab granted)? */
const probe = (worker, titleMarker) =>
  worker.evaluate(async (marker) => {
    const tabs = await chrome.tabs.query({});
    const tab =
      tabs.find((t) => (t.title ?? '').includes(marker)) ??
      (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
    if (!tab) return 'tab not found';
    let inject = 'ok';
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => 1 });
    } catch (e) {
      inject = 'ERR ' + e.message.slice(0, 60);
    }
    return `tab ${tab.id} url=${tab.url ?? '(hidden)'} inject=${inject}`;
  }, titleMarker);

try {
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: ext.split(path.sep).join('/') });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await worker.evaluate(() => chrome.storage.local.set({ 'dd:settings': { onboarded: true, keepOpen: true } }));
  // Newly loaded extensions need a moment before the browser routes their shortcuts.
  await sleep(Number(process.env.DD_SETTLE ?? 1200));
  log(`extension ${id}; popup url while keepOpen: "${await worker.evaluate(() => chrome.action.getPopup({}))}"`);

  const cold = process.argv.includes('--cold');
  // A worker cannot message itself, so ask from an extension page (test build only), then return to the page.
  const goCold = async (page) => {
    const helper = await context.newPage();
    await helper.goto(`chrome-extension://${id}/options.html`);
    log(`cache cleared: ${await helper.evaluate(() => chrome.runtime.sendMessage({ dd: 'test-cold-cache' }))}`);
    await helper.close();
    await page.bringToFront();
    await sleep(600);
  };

  if (cold && !process.argv.includes('--floating')) {
    // The service worker has no cached open style (as after waking from sleep): it must read storage
    // before opening the panel. Needs the test build: DD_BUILD=.output-e2e/chrome-mv3
    await worker.evaluate(() =>
      chrome.storage.local.set({ 'dd:settings': { onboarded: true, keepOpen: true, openStyle: 'panel' } }),
    );
    await sleep(1500);
    const a = await context.newPage();
    await a.goto('http://localhost:4180/a');
    await a.bringToFront();
    await sleep(600);
    if (!process.env.DD_WARM) await goCold(a);
    log(`1) shortcut with a cold cache (panel style): ${await press('DD-PAGE-A')}`);
    await sleep(3000);
    await describe('   panel');
    await context.close();
    server.close();
    process.exit(0);
  }

  if (process.argv.includes('--floating')) {
    // Floating style with the real shortcut and the production permissions (activeTab only).
    await worker.evaluate(() =>
      chrome.storage.local.set({ 'dd:settings': { onboarded: true, keepOpen: true, openStyle: 'floating' } }),
    );
    await sleep(1500);
    log(`popup url while kept open: "${await worker.evaluate(() => chrome.action.getPopup({}))}"`);
    const a = await context.newPage();
    await a.goto('http://localhost:4180/a');
    await a.bringToFront();
    await sleep(600);
    if (cold) await goCold(a);
    log(`1) shortcut${cold ? ' (cold cache)' : ''}: ${await press('DD-PAGE-A')}`);
    await sleep(3500);
    await describe('   docked panel (should stay closed)');
    log(`   floating host on the page: ${await a.locator('dummydrop-floating').count()}`);
    const frame = a.frames().find((f) => f.url().includes('floating.html'));
    log(`   embedded UI frame: ${frame ? 'yes' : 'NO'}`);
    if (frame) log(`   UI text: ${(await frame.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 170)}`);
    log(`2) shortcut again (toggle): ${await press('DD-PAGE-A')}`);
    await sleep(1500);
    const box = await a
      .locator('dummydrop-floating')
      .boundingBox()
      .catch(() => null);
    log(`   page still has the host: ${await a.locator('dummydrop-floating').count()}`);
    await a.screenshot({ path: path.join(process.env.DD_SHOTS ?? os.tmpdir(), 'floating.png') });
    void box;
    await context.close();
    server.close();
    process.exit(0);
  }

  if (process.argv.includes('--site')) {
    // "Keep active on this site": grant one host, then move around without clicking the icon.
    await worker.evaluate(() => chrome.storage.local.set({ 'dd:settings': { onboarded: true, keepOpen: true } }));
    await sleep(1200);
    const a = await context.newPage();
    await a.goto('http://localhost:4180/a');
    await a.bringToFront();
    await sleep(600);
    log(`1) icon/shortcut on localhost: ${await press('DD-PAGE-A')}`);
    await sleep(2500);
    await describe('   panel');
    const panelTarget = (await targets()).find((x) => x.url.includes('sidepanel.html'));
    const panel = await cdpClient(panelTarget);
    log(`2) shield button: ${await clickButton(panel, 'Keep DummyDrop active on')}`);
    await sleep(2500);
    log(`   granted? ${await worker.evaluate(() => chrome.permissions.contains({ origins: ['*://localhost/*'] }))}`);
    log(`   panel: ${(await panel.eval('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 170)}`);

    const b = await context.newPage();
    await b.goto('http://localhost:4180/b');
    await b.bringToFront();
    await sleep(3000);
    log(`3) NEW tab on the same site, no click -> ${await probe(worker, 'DD-PAGE-B')}`);
    log(`   panel: ${(await panel.eval('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 170)}`);

    await b.goto('http://127.0.0.1:4180/c');
    await sleep(3500);
    log(`4) cross-site hop to a host that was NOT granted (127.0.0.1) -> ${await probe(worker, 'DD-PAGE-C')}`);
    log(`   panel: ${(await panel.eval('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 170)}`);

    await b.goto('http://localhost:4180/b');
    await sleep(3500);
    log(`5) hop back to the granted site, no click -> ${await probe(worker, 'DD-PAGE-B')}`);
    log(`   panel: ${(await panel.eval('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 170)}`);

    log(`6) switch the shield off: ${await clickButton(panel, 'Stop keeping DummyDrop active on')}`);
    await sleep(2000);
    log(`   granted? ${await worker.evaluate(() => chrome.permissions.contains({ origins: ['*://localhost/*'] }))}`);
    panel.close();
    await context.close();
    server.close();
    process.exit(0);
  }

  if (process.argv.includes('--pin')) {
    // Pin / unpin flow, starting from the normal popup.
    await worker.evaluate(() => chrome.storage.local.set({ 'dd:settings': { onboarded: true, keepOpen: false } }));
    await sleep(1200);
    log(`popup url while NOT pinned: "${await worker.evaluate(() => chrome.action.getPopup({}))}"`);
    const a = await context.newPage();
    await a.goto('http://localhost:4180/a');
    await a.bringToFront();
    await sleep(600);
    log(`1) shortcut opens the popup: ${await press('DD-PAGE-A')}`);
    await sleep(2500);
    await describe('   targets');
    const popupTarget = (await targets()).find((x) => x.url.includes('popup.html'));
    const popup = await cdpClient(popupTarget);
    log(`2) click the pin button in the popup: ${await clickButton(popup, 'Keep open in side panel')}`);
    await sleep(2500);
    popup.close();
    await describe('   after pinning');
    const stored = await worker.evaluate(
      async () => (await chrome.storage.local.get('dd:settings'))['dd:settings'].keepOpen,
    );
    log(`   keepOpen stored: ${stored}; popup url now: "${await worker.evaluate(() => chrome.action.getPopup({}))}"`);
    const panelTarget = (await targets()).find((x) => x.url.includes('sidepanel.html'));
    if (panelTarget) {
      const panel = await cdpClient(panelTarget);
      await panel.screenshot(path.join(process.env.DD_SHOTS ?? os.tmpdir(), 'panel.png'));
      log(`3) unpin from the panel: ${await clickButton(panel, 'Unpin from side panel')}`);
      await sleep(2000);
      log(
        `   keepOpen stored: ${await worker.evaluate(async () => (await chrome.storage.local.get('dd:settings'))['dd:settings'].keepOpen)}; popup url now: "${await worker.evaluate(() => chrome.action.getPopup({}))}"`,
      );
      log(`   panel text: ${(await panel.eval('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 200)}`);
      panel.close();
    }
    await context.close();
    server.close();
    process.exit(0);
  }

  const a = await context.newPage();
  await a.goto('http://localhost:4180/a');
  await a.bringToFront();
  await sleep(600);
  log(`before any click -> ${await probe(worker, 'DD-PAGE-A')}`);

  log(`1) icon/shortcut on page A: ${await press('DD-PAGE-A')}`);
  await sleep(2500);
  log(`   access -> ${await probe(worker, 'DD-PAGE-A')}`);
  await describe('   panel');

  if (process.env.DD_REPEAT) {
    // Diagnostic: how many presses until the panel opens?
    for (let n = 2; n <= 5 && !(await targets()).length; n++) {
      log(`   no panel yet; press #${n}: ${await press('DD-PAGE-A')}`);
      await sleep(2500);
    }
    await describe('   final');
    log(`   access -> ${await probe(worker, 'DD-PAGE-A')}`);
  }
  if (process.env.DD_ONLY_FIRST) {
    await context.close();
    server.close();
    process.exit(0);
  }

  log(`2) press again on page A (must NOT close the panel): ${await press('DD-PAGE-A')}`);
  await sleep(2000);
  await describe('   panel');

  const b = await context.newPage();
  await b.goto('http://localhost:4180/b');
  await b.bringToFront();
  await sleep(2500);
  log(`3) switched to a new tab B (no click) -> ${await probe(worker, 'DD-PAGE-B')}`);
  await describe('   panel');
  log(`   press on tab B: ${await press('DD-PAGE-B')}`);
  await sleep(2500);
  await describe('   panel after the click on B');

  await b.goto('http://localhost:4180/c');
  await sleep(3000);
  log(`4) tab B navigated to a new page (no click) -> ${await probe(worker, 'DD-PAGE-C')}`);
  await describe('   panel');
  log(`   press on the new page: ${await press('DD-PAGE-C')}`);
  await sleep(2500);
  await describe('   panel after re-granting');

  await a.bringToFront();
  await sleep(2500);
  await describe('5) back on tab A (granted earlier, no navigation since)');
} catch (e) {
  log(`ERROR: ${e.message}`);
} finally {
  await context.close();
  server.close();
}
