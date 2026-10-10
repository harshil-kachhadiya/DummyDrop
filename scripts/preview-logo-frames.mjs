/**
 * Renders frames of an animated SVG at fixed times (animations are paused and seeked), then
 * stitches them into one contact sheet: node scripts/preview-logo-frames.mjs <svg> <out.png>
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [svgPath = 'store/logo-animated.svg', out = 'logo-frames.png'] = process.argv.slice(2);
const TIMES = (process.env.DD_TIMES ?? '0,0.25,0.55,0.75,0.85,0.95,1.2,2.2,3.7,4.0,4.3').split(',').map(Number);
const browser = await chromium.launch({ channel: process.env.DD_BROWSER ?? 'chrome' });
const page = await browser.newPage({ viewport: { width: 720, height: 220 } });
await page.goto(pathToFileURL(path.resolve(svgPath)).href);
const frames = [];
for (const t of TIMES) {
  await page.evaluate((ms) => {
    for (const a of document.getAnimations()) {
      a.pause();
      a.currentTime = ms;
    }
  }, t * 1000);
  const box = await page.locator('svg').boundingBox();
  frames.push((await page.screenshot({ clip: box })).toString('base64'));
}
const cell = Number(process.env.DD_CELL ?? 200);
const sheet = await browser.newPage({ viewport: { width: cell * Number(process.env.DD_COLS ?? 6), height: 400 } });
await sheet.setContent(
  `<body style="margin:0;background:#fff;font:12px sans-serif;display:grid;grid-template-columns:repeat(${process.env.DD_COLS ?? 6},${cell}px)">${frames
    .map(
      (f, i) =>
        `<div style="text-align:center;padding-bottom:4px"><img width="${cell}" style="object-fit:contain" src="data:image/png;base64,${f}"/><br/>${TIMES[i]}s</div>`,
    )
    .join('')}</body>`,
);
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
await sheet.screenshot({ path: out, fullPage: true });
await browser.close();
process.stdout.write(`wrote ${out}\n`);
