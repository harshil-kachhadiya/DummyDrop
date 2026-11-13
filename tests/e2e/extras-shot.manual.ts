import path from 'node:path';
import { expect, test } from './fixtures';

/** Looks at the extra field types in a real browser: npx playwright test -c playwright.manual.config.ts extras-shot */
const FORM = `<!doctype html><meta charset=utf-8><title>KYC</title><body style="font:15px system-ui;max-width:520px;margin:20px">
<form><h2>KYC form</h2>
<label>Driving Licence No.<br><input name=dl></label><br>
<label>Voter ID<br><input name=vid></label><br>
<label>Vehicle Registration Number<br><input name=veh></label><br>
<label>UPI ID<br><input name=upi></label><br>
<label>Father's Name<br><input name=fn></label><br>
<label>Blood Group<br><select name=bg><option value="">Select</option><option>A+</option><option>B+</option><option>O+</option></select></label><br>
<label>Date of Joining<br><input name=doj type=date></label><br>
<label>Landmark<br><input name=lm></label><br>
<label>IBAN<br><input name=iban></label><br>
<label>Department<br><input name=dep></label><br>
<label>Latitude<br><input name=lat></label><br>
<label>Referral Code<br><input name=ref></label><br>
</form></body>`;

test('extra types in the real popup', async ({ ext, open, popupFor }) => {
  await ext.context.route('**/extras.html', (r) => r.fulfill({ contentType: 'text/html', body: FORM }));
  await ext.worker.evaluate(() => chrome.storage.local.set({ 'dd:settings': { onboarded: true, lastSeenVersion: '1.7.0' } }));
  const page = await open('/extras.html');
  const popup = await popupFor(page);
  await expect(popup.getByTestId('field-row').first()).toBeVisible();
  await popup.getByRole('button', { name: 'Fill all' }).click();
  await expect(popup.getByTestId('toast')).toBeVisible();
  await popup.waitForTimeout(500);
  await popup.screenshot({ path: path.resolve('video/out/extras-popup.png') });
  await page.screenshot({ path: path.resolve('video/out/extras-page.png') });
  const opts = await ext.context.newPage();
  await opts.setViewportSize({ width: 1100, height: 900 });
  await opts.goto(`chrome-extension://${ext.id}/options.html#data`);
  await opts.waitForTimeout(800);
  await opts.screenshot({ path: path.resolve('video/out/extras-options.png') });
});
