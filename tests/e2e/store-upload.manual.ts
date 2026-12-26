import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, row, test } from './fixtures';

/**
 * Generates everything the Chrome Web Store form asks for, from the real extension, into store/chrome-upload:
 * five 1280x800 screenshots, the 440x280 small tile and the 1400x560 marquee. Run: npm run store:upload
 * (it captures the product at 2x, so text stays sharp).
 */
const OUT = path.resolve('store/chrome-upload');
const URL_SHOWN = 'https://app.northwind.example/signup';
const HOST_SHOWN = 'app.northwind.example';
const data = (b: Buffer | string, type = 'image/png'): string =>
  `data:${type};base64,${Buffer.from(b).toString('base64')}`;
const LOGO = data(fs.readFileSync('store/icon.svg'), 'image/svg+xml');

const CSS = `
  * { box-sizing: border-box; margin: 0; }
  body { overflow: hidden; position: relative; font-family: 'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif; color: #fff;
    background: radial-gradient(900px 620px at 88% 8%, #3f57f2 0%, transparent 62%), radial-gradient(760px 560px at 4% 104%, #0f9f8c 0%, transparent 58%), #14184a; }
  body.light { color: #14173a; background: radial-gradient(900px 600px at 92% 0%, #d9defF 0%, transparent 62%), radial-gradient(760px 560px at 0% 104%, #cdf5ec 0%, transparent 58%), #f6f7ff; }
  .abs { position: absolute; }
  h1 { font-weight: 700; letter-spacing: -0.03em; line-height: 1.06; font-size: 58px; }
  p { font-size: 22px; line-height: 1.42; opacity: 0.86; }
  .brand { display: flex; align-items: center; gap: 12px; font-size: 24px; font-weight: 700; letter-spacing: -0.02em; }
  .brand span { width: 42px; height: 42px; border-radius: 12px; background: #fff; display: grid; place-items: center; box-shadow: 0 6px 18px rgba(10, 12, 60, 0.22); }
  .brand img { width: 30px; height: 30px; }
  .win { border-radius: 14px; overflow: hidden; background: #fff; box-shadow: 0 40px 90px rgba(6, 8, 50, 0.45), 0 4px 14px rgba(6, 8, 50, 0.25); }
  .light .win { box-shadow: 0 36px 80px rgba(40, 48, 130, 0.26), 0 3px 10px rgba(40, 48, 130, 0.14); }
  .bar { height: 38px; background: #eceef6; display: flex; align-items: center; gap: 7px; padding: 0 14px; }
  .bar i { width: 11px; height: 11px; border-radius: 50%; background: #c6cbdc; }
  .bar b { margin-left: 12px; flex: 1; height: 24px; border-radius: 12px; background: #fff; color: #5b6284; font-size: 13px; font-weight: 500; line-height: 24px; padding: 0 14px; }
  .win img { display: block; width: 100%; }
  .pop { border-radius: 16px; overflow: hidden; box-shadow: 0 40px 90px rgba(6, 8, 50, 0.55), 0 4px 14px rgba(6, 8, 50, 0.3); }
  .light .pop { box-shadow: 0 36px 80px rgba(40, 48, 130, 0.34), 0 3px 10px rgba(40, 48, 130, 0.18); }
  .pop img { display: block; width: 100%; }
  .key { display: inline-grid; place-items: center; min-width: 78px; height: 78px; padding: 0 20px; border-radius: 16px; background: #fff; color: #14173a; font-size: 32px; font-weight: 700; box-shadow: 0 7px 0 #b9c1ee, 0 18px 34px rgba(6, 8, 50, 0.35); }
  .plus { font-size: 30px; opacity: 0.7; margin: 0 12px; }
`;
const brand = `<div class="brand"><span><img src="${LOGO}"></span>FillWink</div>`;
const win = (img: Buffer, style: string, h: number): string =>
  `<div class="abs win" style="${style}"><div class="bar"><i></i><i></i><i></i><b>${HOST_SHOWN}/signup</b></div><div style="height:${h}px;overflow:hidden"><img src="${data(img)}"></div></div>`;
const pop = (img: Buffer, style: string): string =>
  `<div class="abs pop" style="${style}"><img src="${data(img)}"></div>`;

async function render(shell: Page, file: string, w: number, h: number, body: string, cls = ''): Promise<void> {
  await shell.setViewportSize({ width: w, height: h });
  await shell.setContent(
    `<!doctype html><meta charset="utf-8"><style>${CSS} body{width:${w}px;height:${h}px}</style><body class="${cls}">${body}</body>`,
  );
  await shell.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  // CSS scale: exactly w x h pixels, whatever DD_DSF is.
  await shell.screenshot({ path: path.join(OUT, file), scale: 'css' });
}

const calm = (page: Page) => page.addStyleTag({ content: 'html{scrollbar-width:none}' });

test('store upload images', async ({ ext, open, popupFor }) => {
  test.setTimeout(170_000);
  fs.mkdirSync(OUT, { recursive: true });
  fs.copyFileSync('store/icon-128.png', path.join(OUT, 'store-icon-128x128.png'));
  const version = await ext.worker.evaluate(() => chrome.runtime.getManifest().version);
  const settings = { onboarded: true, lastSeenVersion: version, cardWarningAck: false };
  await ext.worker.evaluate((s) => chrome.storage.local.set({ 'dd:settings': s }), settings);
  const shell = await ext.context.newPage();

  const demo = await open('/demo-signup.html');
  await demo.setViewportSize({ width: 660, height: 760 });
  await calm(demo);
  const popup = await popupFor(demo, { url: URL_SHOWN });
  await expect(popup.getByTestId('field-row').first()).toBeVisible();
  await popup.waitForTimeout(1500);
  await row(popup, 'Work email').hover();
  await popup.waitForTimeout(400);
  const choosePage = await demo.screenshot();
  const choosePop = await popup.screenshot();

  await popup.getByRole('button', { name: /Fill selected/ }).click();
  await expect(popup.getByTestId('toast')).toBeVisible();
  await popup.mouse.move(1, 1);
  await popup.waitForTimeout(700);
  const filledPage = await demo.screenshot();
  const filledPop = await popup.screenshot();

  await render(
    shell,
    'screenshot-1-fill-any-form.png',
    1280,
    800,
    `<div class="abs" style="left:64px;top:56px">${brand}</div>
     <h1 class="abs" style="left:64px;top:232px;width:440px;font-size:66px">Fill any form in one click</h1>
     <p class="abs" style="left:64px;top:396px;width:430px">Realistic, valid test data for sign-ups, checkouts and every form you build or test.</p>
     ${win(filledPage, 'left:530px;top:64px;width:600px', 634)}
     ${pop(filledPop, 'left:884px;top:196px;width:350px')}`,
  );
  await render(
    shell,
    'screenshot-2-choose-fields.png',
    1280,
    800,
    `<h1 class="abs" style="left:64px;top:56px;width:900px">You choose what gets filled</h1>
     <p class="abs" style="left:64px;top:132px;width:900px">See every field and its type. Tick the ones you want. Undo at any time.</p>
     ${win(choosePage, 'left:64px;top:206px;width:660px', 600)}
     ${pop(choosePop, 'left:816px;top:206px;width:400px')}`,
    'light',
  );

  // 3. Real values, made by the extension on a page that asks for them.
  const KINDS: [string, string, string][] = [
    ['Full name', 'full_name', ''],
    ['Email', 'email', ''],
    ['Mobile number', 'mobile', ''],
    ['Date of birth', 'dob', 'DD/MM/YYYY'],
    ['Company', 'company', ''],
    ['City', 'city', ''],
    ['PAN number', 'pan', ''],
    ['GSTIN', 'gstin', ''],
    ['IFSC code', 'ifsc', ''],
    ['UPI ID', 'upi_id', ''],
    ['Vehicle registration number', 'vehicle_number', ''],
    ['IBAN', 'iban', ''],
  ];
  await ext.context.route('**/kinds.html', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset=utf-8>${KINDS.map(([l, n, p]) => `<p><label>${l} <input name="${n}" placeholder="${p}"></label></p>`).join('')}`,
    }),
  );
  const kinds = await open('/kinds.html');
  const kp = await popupFor(kinds);
  await expect(kp.getByTestId('field-row')).toHaveCount(KINDS.length);
  await kp.getByRole('button', { name: 'Fill all' }).click();
  await expect(kinds.locator('[name=iban]')).not.toHaveValue('');
  const values = await kinds.locator('input').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
  expect(values.every((v) => v !== '')).toBe(true);
  const tick = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#12a88f" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 13 4.5 4.5L19 7"/></svg>`;
  await render(
    shell,
    'screenshot-3-valid-data.png',
    1280,
    800,
    `<h1 class="abs" style="left:64px;top:60px;width:1100px">100 kinds of data, in the right format</h1>
     <p class="abs" style="left:64px;top:138px;width:1080px">Values that pass validation, with correct check digits where the format has them. All made up.</p>
     <div class="abs" style="left:64px;top:228px;width:1152px;display:grid;grid-template-columns:repeat(3,1fr);gap:20px">
     ${KINDS.map(([l], i) => `<div style="background:#fff;color:#14173a;border-radius:16px;height:112px;padding:20px 22px;box-shadow:0 14px 34px rgba(6,8,50,.28)"><div style="display:flex;justify-content:space-between;align-items:center;font-size:16px;color:#5b6284;font-weight:600">${l.replace(' registration', '')}${tick}</div><div style="font-size:${(values[i] as string).length > 25 ? 19 : 23}px;font-weight:650;margin-top:9px;white-space:nowrap;letter-spacing:-.01em">${values[i]}</div></div>`).join('')}
     </div>`,
  );

  // 4. Keyboard shortcuts: one field, then all of them.
  const press = (command: string) =>
    ext.worker.evaluate(async (name) => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      (chrome.commands.onCommand as unknown as { dispatch(c: string, t: unknown): void }).dispatch(name, tab);
    }, command);
  const keys = await open('/demo-signup.html');
  await keys.setViewportSize({ width: 540, height: 470 });
  await calm(keys);
  await keys.bringToFront();
  const email = keys.locator('input[type=email]').first();
  await email.focus();
  await press('fill-focused-field');
  await expect(email).not.toHaveValue('');
  await keys.waitForTimeout(300);
  const one = await keys.screenshot();
  await press('fill-all-active-profile');
  await expect(keys.locator('input[type=password]').first()).not.toHaveValue('');
  await keys.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await keys.waitForTimeout(300);
  const all = await keys.screenshot();
  await render(
    shell,
    'screenshot-4-shortcuts.png',
    1280,
    800,
    `<h1 class="abs" style="left:64px;top:56px;width:1100px">Or never leave the keyboard</h1>
     <div class="abs" style="left:64px;top:168px"><span class="key">Alt</span><span class="plus">+</span><span class="key">Z</span></div>
     <p class="abs" style="left:322px;top:190px;width:300px;font-weight:600;opacity:1">Fill the field you are in</p>
     <div class="abs" style="left:660px;top:168px"><span class="key">Alt</span><span class="plus">+</span><span class="key">A</span></div>
     <p class="abs" style="left:918px;top:190px;width:300px;font-weight:600;opacity:1">Fill the whole form</p>
     ${win(one, 'left:64px;top:292px;width:556px', 484)}
     ${win(all, 'left:660px;top:292px;width:556px', 484)}`,
    'light',
  );

  // 5. Safety and privacy, with the real card warning.
  const checkout = await open('/index.html#payment');
  await checkout.setViewportSize({ width: 660, height: 760 });
  await calm(checkout);
  const cp = await popupFor(checkout, { url: 'https://app.northwind.example/checkout' });
  await expect(cp.getByTestId('field-row').first()).toBeVisible();
  await cp.getByRole('button', { name: 'Fill all' }).click();
  await expect(cp.getByRole('dialog')).toBeVisible();
  await cp.waitForTimeout(1500);
  const warn = await cp.screenshot();
  const point = (t: string, d: string): string =>
    `<div style="display:flex;gap:18px;margin-bottom:26px"><div style="flex:none;width:44px;height:44px;border-radius:13px;background:#fff;display:grid;place-items:center">${tick}</div><div><div style="font-size:24px;font-weight:700;letter-spacing:-.01em">${t}</div><div style="font-size:18px;opacity:.82;margin-top:3px;line-height:1.4">${d}</div></div></div>`;
  await render(
    shell,
    'screenshot-5-private-and-safe.png',
    1280,
    800,
    `<h1 class="abs" style="left:64px;top:112px;width:470px">Private and safe by design</h1>
     <div class="abs" style="left:64px;top:290px;width:600px">
       ${point('Everything stays on your device', 'No account, no tracking, no servers.')}
       ${point('Test card numbers only', 'With a warning before card fields are filled.')}
       ${point('Banking logins are left alone', 'Unless you choose them yourself.')}
       ${point('It never submits a form', 'And undo brings back what was there.')}
     </div>
     ${pop(warn, 'left:742px;top:54px;width:474px')}`,
  );

  await render(
    shell,
    'small-promo-tile-440x280.png',
    440,
    280,
    `<div class="abs" style="left:0;right:0;top:46px;display:grid;justify-items:center;text-align:center">
       <div style="width:92px;height:92px;border-radius:24px;background:#fff;display:grid;place-items:center;box-shadow:0 14px 34px rgba(6,8,50,.4)"><img src="${LOGO}" width="68" height="68"></div>
       <div style="font-size:42px;font-weight:700;letter-spacing:-.03em;margin-top:14px;line-height:1.1">FillWink</div>
       <div style="font-size:18px;font-weight:600;margin-top:5px;opacity:.92">Fill any form in one click</div></div>`,
  );
  await render(
    shell,
    'marquee-promo-tile-1400x560.png',
    1400,
    560,
    `<div class="abs" style="left:80px;top:70px;transform:scale(1.25);transform-origin:0 0">${brand}</div>
     <h1 class="abs" style="left:80px;top:182px;width:560px;font-size:68px">Fill any form in one click</h1>
     <p class="abs" style="left:80px;top:358px;width:420px;font-size:25px">Realistic, valid test data. Only in the fields you choose.</p>
     ${win(filledPage, 'left:700px;top:56px;width:480px', 560)}
     ${pop(filledPop, 'left:980px;top:112px;width:340px')}`,
  );
});
