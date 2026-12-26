import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * Generates the Chrome Web Store screenshots (1280x800) and the small promo tile (440x280)
 * from the real extension. Run: npm run store:assets
 */
const OUT = path.resolve('store/screenshots');
const dataUrl = (buf: Buffer): string => `data:image/png;base64,${buf.toString('base64')}`;

interface Frame {
  file: string;
  headline: string;
  sub: string;
  dark?: boolean;
  /** Screenshot of the web page shown on the left. */
  page: Buffer;
  /** Screenshot of the popup shown on the right. */
  popup: Buffer;
}

async function compose(shell: Page, f: Frame): Promise<void> {
  const bg = f.dark ? 'linear-gradient(135deg,#14151a,#262846)' : 'linear-gradient(135deg,#eef0ff,#f9faff)';
  const ink = f.dark ? '#eceef4' : '#15161a';
  const muted = f.dark ? '#a3a8b8' : '#5b6070';
  await shell.setViewportSize({ width: 1280, height: 800 });
  await shell.setContent(`<!doctype html><body style="margin:0;width:1280px;height:800px;overflow:hidden;background:${bg};font-family:system-ui,'Segoe UI',sans-serif;color:${ink}">
    <div style="position:absolute;left:64px;top:52px;width:1152px">
      <div style="font-size:40px;font-weight:700;letter-spacing:-0.02em">${f.headline}</div>
      <div style="font-size:20px;margin-top:8px;color:${muted}">${f.sub}</div>
    </div>
    <div style="position:absolute;left:64px;top:170px;width:700px;height:570px;border-radius:14px;overflow:hidden;background:#fff;box-shadow:0 24px 60px rgba(20,22,50,.28),0 2px 6px rgba(20,22,50,.15)">
      <div style="height:34px;background:#e8eaf2;display:flex;align-items:center;gap:7px;padding-left:14px"><i style="width:11px;height:11px;border-radius:50%;background:#ff5f57"></i><i style="width:11px;height:11px;border-radius:50%;background:#febc2e"></i><i style="width:11px;height:11px;border-radius:50%;background:#28c840"></i></div>
      <img src="${dataUrl(f.page)}" style="display:block;width:700px;height:536px;object-fit:cover;object-position:top" />
    </div>
    <img src="${dataUrl(f.popup)}" style="position:absolute;left:790px;top:150px;width:400px;height:560px;border-radius:14px;box-shadow:0 24px 60px rgba(20,22,50,.35),0 2px 8px rgba(20,22,50,.2)" />
  </body>`);
  await shell.screenshot({ path: path.join(OUT, f.file) });
}

test('generate store screenshots', async ({ ext, open, popupFor, optionsPage }) => {
  test.setTimeout(180_000);
  fs.mkdirSync(OUT, { recursive: true });
  const shell = await ext.context.newPage();

  // 1. Scan result: choose what to fill
  const demo = await open('/demo-signup.html');
  await demo.setViewportSize({ width: 700, height: 536 });
  const popup = await popupFor(demo);
  await expect(popup.getByTestId('field-row').first()).toBeVisible();
  await popup.waitForTimeout(2200); // let the logo's one-time animation come to rest
  await popup.getByTestId('field-row').nth(2).hover();
  await popup.waitForTimeout(400);
  await compose(shell, {
    file: '01-choose-fields.png',
    headline: 'Pick exactly which fields to fill',
    sub: 'FillWink scans the page, shows what each field is, and only touches what you tick.',
    page: await demo.screenshot(),
    popup: await popup.screenshot(),
  });

  // 2. Filled: realistic, valid data in one click
  await popup.getByRole('button', { name: 'Fill selected' }).click();
  await expect(popup.getByTestId('toast')).toBeVisible();
  await popup.waitForTimeout(600);
  await demo.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await compose(shell, {
    file: '02-filled.png',
    headline: 'Realistic, valid data in one click',
    sub: 'One consistent identity: name, email, phone and address agree. Undo restores everything.',
    page: await demo.screenshot(),
    popup: await popup.screenshot(),
  });

  // 3. Dark theme
  await popup.getByRole('button', { name: 'Undo last fill' }).click();
  await popup.emulateMedia({ colorScheme: 'dark' });
  await popup.waitForTimeout(500);
  await compose(shell, {
    file: '03-dark-theme.png',
    headline: 'Light and dark, built for focus',
    sub: 'Follows your system theme, with keyboard shortcuts and full screen-reader support.',
    dark: true,
    page: await demo.screenshot(),
    popup: await popup.screenshot(),
  });
  await popup.emulateMedia({ colorScheme: 'light' });

  // 4. Safety: card warning on a checkout
  const checkout = await open('/index.html#payment');
  await checkout.setViewportSize({ width: 700, height: 536 });
  await checkout.evaluate(() => document.getElementById('cardnumber')?.scrollIntoView({ block: 'center' }));
  const p2 = await popupFor(checkout);
  await expect(p2.getByTestId('field-row').first()).toBeVisible();
  await p2.getByRole('button', { name: 'Fill all' }).click();
  await expect(p2.getByRole('dialog')).toBeVisible();
  await p2.waitForTimeout(2200);
  // The image is about this warning, so never capture it without the dialog on screen.
  await expect(p2.getByRole('dialog')).toBeVisible();
  await compose(shell, {
    file: '04-safe-by-design.png',
    headline: 'Safe by design',
    sub: 'Test card numbers only, a warning before card fields, and sign-in fields are never touched unless you tick them.',
    page: await checkout.screenshot(),
    popup: await p2.screenshot(),
  });

  // 5. Options: profiles and your own values (a real full-size window)
  await ext.worker.evaluate(() =>
    chrome.storage.local.set({
      'dd:settings': {
        onboarded: true,
        modes: { phone: 'mine' },
        values: { phone: ['9876543210', '9123456780'] },
        profiles: [
          {
            id: 'p1',
            name: 'Test User 1',
            values: {
              firstName: 'Aarav',
              lastName: 'Sharma',
              email: 'aarav.sharma@example.com',
              phone: '9876543210',
              city: 'Pune',
              state: 'Maharashtra',
              pincode: '411001',
            },
          },
          { id: 'p2', name: 'Client Demo', values: {} },
        ],
        activeProfileId: 'p1',
      },
    }),
  );
  const opts = await optionsPage();
  await opts.setViewportSize({ width: 1280, height: 800 });
  await opts.goto(opts.url().split('#')[0] + '#profiles');
  await opts.waitForTimeout(700);
  await opts.screenshot({ path: path.join(OUT, '05-profiles-and-settings.png') });

  // Small promo tile (440x280)
  await shell.setViewportSize({ width: 440, height: 280 });
  const icon = fs.readFileSync(path.resolve('store/icon-128.png')).toString('base64');
  await shell.setContent(`<body style="margin:0;width:440px;height:280px;overflow:hidden;background:linear-gradient(135deg,#5b5bd6,#3d3da8);color:#fff;font-family:system-ui,'Segoe UI',sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center">
    <img src="data:image/png;base64,${icon}" width="52" height="52" style="background:#fff;padding:10px;border-radius:17px" />
    <div style="font-size:38px;font-weight:700;margin-top:14px;letter-spacing:-0.02em">FillWink</div>
    <div style="font-size:16px;margin-top:6px;opacity:.9">Fill only the fields you choose<br/>with realistic, valid dummy data</div>
  </body>`);
  await shell.screenshot({ path: path.resolve('store/promo-tile-440x280.png') });
});

test('generate floating window screenshot', async ({ ext, open }) => {
  test.setTimeout(120_000);
  fs.mkdirSync(OUT, { recursive: true });
  const shell = await ext.context.newPage();

  // The window sits over the right-hand column of the form, so the faded window shows the field behind it.
  await ext.worker.evaluate(() =>
    chrome.storage.local.set({
      'dd:settings': { onboarded: true, keepOpen: true, openStyle: 'floating', floatingFade: true },
      'dd:floating': { x: 500, y: 14 },
    }),
  );
  const demo = await open('/demo-signup.html');
  await demo.setViewportSize({ width: 1152, height: 576 });
  await demo.addStyleTag({ content: 'html { scrollbar-width: none; }' }); // no scrollbar in the image
  await demo.bringToFront();
  await ext.worker.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    await chrome.scripting.executeScript({ target: { tabId: t!.id as number }, files: ['/floating-shell.js'] });
  });
  await expect.poll(() => demo.frames().some((f) => f.url().includes('floating.html')), { timeout: 8000 }).toBe(true);
  const ui = demo.frames().find((f) => f.url().includes('floating.html'))!;
  await expect(ui.getByTestId('field-row').first()).toBeVisible({ timeout: 8000 });
  await ui.waitForTimeout(2200); // let the logo's one-time animation come to rest
  await ui.getByTestId('field-row').filter({ hasText: 'Mobile number' }).hover();
  await expect
    .poll(() => demo.locator('dummydrop-floating .panel').evaluate((el) => getComputedStyle(el).opacity))
    .toBe('0.3');
  await demo.waitForTimeout(500);
  const pageShot = await demo.screenshot();

  await shell.setViewportSize({ width: 1280, height: 800 });
  await shell.setContent(`<!doctype html><body style="margin:0;width:1280px;height:800px;overflow:hidden;background:linear-gradient(135deg,#eef0ff,#f9faff);font-family:system-ui,'Segoe UI',sans-serif;color:#15161a">
    <div style="position:absolute;left:64px;top:44px;width:1152px">
      <div style="font-size:40px;font-weight:700;letter-spacing:-0.02em">Keep it open. Move it anywhere.</div>
      <div style="font-size:20px;margin-top:8px;color:#5b6070">A draggable window that fades while you point at a field, so you can always see the field behind it.</div>
    </div>
    <div style="position:absolute;left:64px;top:160px;width:1152px;height:610px;border-radius:14px;overflow:hidden;background:#fff;box-shadow:0 24px 60px rgba(20,22,50,.28),0 2px 6px rgba(20,22,50,.15)">
      <div style="height:34px;background:#e8eaf2;display:flex;align-items:center;gap:7px;padding-left:14px"><i style="width:11px;height:11px;border-radius:50%;background:#ff5f57"></i><i style="width:11px;height:11px;border-radius:50%;background:#febc2e"></i><i style="width:11px;height:11px;border-radius:50%;background:#28c840"></i></div>
      <img src="${dataUrl(pageShot)}" style="display:block;width:1152px;height:576px" />
    </div>
  </body>`);
  await shell.screenshot({ path: path.join(OUT, '06-floating-window.png') });
});

test('generate social sharing image', async ({ ext }) => {
  const shell = await ext.context.newPage();
  const icon = fs.readFileSync(path.resolve('store/icon-128.png')).toString('base64');
  const shot = fs.readFileSync(path.resolve('store/screenshots/01-choose-fields.png')).toString('base64');
  await shell.setViewportSize({ width: 1200, height: 630 });
  await shell.setContent(`<!doctype html><body style="margin:0;width:1200px;height:630px;overflow:hidden;background:linear-gradient(135deg,#5b5bd6,#3a3aa6);color:#fff;font-family:system-ui,'Segoe UI',sans-serif;position:relative">
    <div style="position:absolute;left:64px;top:92px;width:440px">
      <div style="display:flex;align-items:center;gap:20px"><img src="data:image/png;base64,${icon}" width="52" height="52" style="background:#fff;padding:10px;border-radius:17px" /><div style="font-size:50px;font-weight:750;letter-spacing:-0.02em">FillWink</div></div>
      <div style="font-size:38px;font-weight:700;line-height:1.18;margin-top:34px;letter-spacing:-0.02em">Free form filler &amp; test data generator</div>
      <div style="font-size:23px;line-height:1.4;margin-top:20px;opacity:.92">Fill only the fields you choose, with realistic, valid data.</div>
      <div style="font-size:19px;margin-top:26px;opacity:.85">Chrome &middot; Edge &middot; Brave &middot; Offline &middot; No tracking</div>
    </div>
    <img src="data:image/png;base64,${shot}" style="position:absolute;left:520px;top:118px;width:640px;height:400px;border-radius:18px;box-shadow:0 30px 70px rgba(10,10,50,.45)" />
  </body>`);
  fs.mkdirSync('site-src/assets', { recursive: true });
  await shell.screenshot({ path: path.resolve('site-src/assets/og-image.png') });
});
