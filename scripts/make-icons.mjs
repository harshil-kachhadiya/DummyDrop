/**
 * Renders the store/extension icons from the SVG sources with the locally installed Chrome.
 *   node scripts/make-icons.mjs
 * Output: public/icon/{16,32,48,128}.png and store/icon-128.png
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const full = fs.readFileSync(path.join(root, 'store/icon.svg'), 'utf8');
const small = fs.readFileSync(path.join(root, 'store/icon-small.svg'), 'utf8');

const SIZES = [
  { size: 16, svg: small },
  { size: 32, svg: small },
  { size: 48, svg: full },
  { size: 128, svg: full },
];

const browser = await chromium.launch({ channel: process.env.DD_BROWSER ?? 'chrome' });
const page = await browser.newPage({ deviceScaleFactor: 1 });
fs.mkdirSync(path.join(root, 'public/icon'), { recursive: true });
for (const { size, svg } of SIZES) {
  await page.setViewportSize({ width: size, height: size });
  const body = svg.replace(/width="128" height="128"/, `width="${size}" height="${size}"`);
  await page.setContent(`<body style="margin:0;background:transparent">${body}</body>`);
  const out = path.join(root, 'public/icon', `${size}.png`);
  await page.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  if (size === 128) fs.copyFileSync(out, path.join(root, 'store/icon-128.png'));
}
await browser.close();
process.stdout.write('icons written to public/icon and store/icon-128.png\n');
