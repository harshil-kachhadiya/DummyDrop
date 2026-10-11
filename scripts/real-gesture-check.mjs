/**
 * Manual verification of the *production* build (activeTab only, no host access) on a real page,
 * using the real keyboard shortcut so the browser grants activeTab exactly as it does for users.
 *
 *   npm run build && node scripts/real-gesture-check.mjs https://getbootstrap.com/docs/5.3/examples/checkout/
 *
 * Windows only (uses SendKeys). Before sending any key it confirms the Chrome window is in the
 * foreground and aborts otherwise, so keystrokes can never land in another application.
 */
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const url = process.argv[2] ?? 'https://getbootstrap.com/docs/5.3/examples/checkout/';
const MARKER = 'DD-REAL-GESTURE';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (process.platform !== 'win32') {
  process.stdout.write('This check drives the real shortcut with SendKeys and only runs on Windows.\n');
  process.exit(2);
}

const ext = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-prod-'));
fs.cpSync(path.join(root, '.output/chrome-mv3'), ext, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-profile-'));
const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.DD_BROWSER ?? 'chrome',
  headless: false,
  ignoreDefaultArgs: ['--disable-extensions'],
  args: ['--enable-unsafe-extension-debugging', '--remote-debugging-port=9333'],
  viewport: null,
});

const log = (s) => process.stdout.write(`${s}\n`);
try {
  const cdp = await context.browser().newBrowserCDPSession();
  const { id } = await cdp.send('Extensions.loadUnpacked', { path: ext.replace(/\\/g, '/') });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await worker.evaluate(() => chrome.storage.local.set({ 'dd:settings': { onboarded: true } }));
  const manifest = JSON.parse(fs.readFileSync(path.join(ext, 'manifest.json'), 'utf8'));
  log(
    `extension ${id}; host_permissions: ${JSON.stringify(manifest.host_permissions ?? 'none')}; permissions: ${manifest.permissions}`,
  );

  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await page.waitForTimeout(2000);
  await page.evaluate((m) => (document.title = m), MARKER);
  await page.bringToFront();

  const script = `
    Add-Type @"
    using System; using System.Runtime.InteropServices; using System.Text;
    public class Fg { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
      [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n); }
"@
    Add-Type -AssemblyName System.Windows.Forms
    $ws = New-Object -ComObject wscript.shell
    [void]$ws.AppActivate('${MARKER}')
    Start-Sleep -Milliseconds 700
    $sb = New-Object System.Text.StringBuilder 256
    [void][Fg]::GetWindowText([Fg]::GetForegroundWindow(), $sb, 256)
    if ($sb.ToString() -notlike '*${MARKER}*') { 'ABORT: foreground window is "' + $sb.ToString() + '"'; exit 3 }
    [System.Windows.Forms.SendKeys]::SendWait('%+f')
    'sent Alt+Shift+F to ' + $sb.ToString()`;
  try {
    log(execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim());
  } catch (e) {
    log(`${(e.stdout ?? '').toString().trim() || 'Could not focus the Chrome window'}. No key was sent.`);
    process.exitCode = 3;
    throw new Error('abort');
  }

  await new Promise((r) => setTimeout(r, 3000));
  const list = await (await fetch('http://127.0.0.1:9333/json/list')).json();
  const popupTarget = list.find((t) => t.url.endsWith('/popup.html'));
  if (!popupTarget) throw new Error('The popup did not open (shortcut not delivered?)');
  const ws = new WebSocket(popupTarget.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    pending.get(d.id)?.(d);
  };
  const call = (method, params) =>
    new Promise((r) => {
      const i = ++n;
      pending.set(i, r);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  const run = async (expression, userGesture = false) =>
    (await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture })).result
      ?.result?.value;
  const text = async () => String(await run('document.body.innerText')).replace(/\s+/g, ' ');

  log(`popup after shortcut: ${(await text()).slice(0, 260)}`);
  const click = (label) =>
    run(
      `(() => { const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith(${JSON.stringify(label)})); if(!b||b.disabled) return false; b.click(); return true; })()`,
      true,
    );
  log(`click "Fill all": ${await click('Fill all')}`);
  await new Promise((r) => setTimeout(r, 800));
  if (await click('Fill anyway')) log('confirmed the test-card warning');
  await new Promise((r) => setTimeout(r, 2500));
  log(`popup after fill: ${(await text()).slice(0, 200)}`);

  const values = await page.evaluate(() =>
    [...document.querySelectorAll('input, select, textarea')]
      .filter((e) => (e.offsetWidth || e.offsetHeight) && !['hidden', 'submit', 'button'].includes(e.type))
      .map(
        (e) =>
          `${e.id || e.name || e.type}=${e.type === 'password' ? '(hidden)' : e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.value}`,
      ),
  );
  log(`page values: ${values.join(' | ')}`);
  ws.close();
} catch (e) {
  if (e.message !== 'abort') log(`ERROR: ${e.message}`);
} finally {
  await context.close();
}
