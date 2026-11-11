// Renders video/index.html frame by frame and encodes it with the ffmpeg that ships with Playwright.
//   node video/render.mjs            -> video/out/dummydrop-demo.mp4 (30 s, 1920x1080, 30 fps) + poster + captions
//   node video/render.mjs --still 12 -> video/out/still-12.png (a single frame, for checking the look)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve('video');
const out = path.join(root, 'out');
fs.mkdirSync(out, { recursive: true });
const FPS = 30;
const TOTAL = 30;

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'assets/manifest.json'), 'utf8'));
const cues = JSON.parse(fs.readFileSync(path.join(root, 'cues.json'), 'utf8'));

const LOGO = `<svg viewBox="0 0 128 128" xmlns="http://www.w3.org/2000/svg"><defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7676EB"/><stop offset="1" stop-color="#4A4AC4"/></linearGradient>
<linearGradient id="drop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#E4E4FF"/></linearGradient>
<clipPath id="clip"><rect width="128" height="128" rx="28"/></clipPath></defs>
<g clip-path="url(#clip)"><rect width="128" height="128" fill="url(#bg)"/>
<rect x="26" y="88" width="76" height="14" rx="7" fill="#FFFFFF" fill-opacity="0.28"/>
<rect x="32" y="92.5" width="48" height="5" rx="2.5" fill="#FFFFFF" fill-opacity="0.9"/>
<path d="M64 20c15.5 18 26 31 26 45a26 26 0 0 1-52 0c0-14 10.500-27 26-45Z" fill="url(#drop)"/>
<path d="M52 66a12 12 0 0 0 8 11.500" fill="none" stroke="#6C6CE0" stroke-width="4" stroke-linecap="round" stroke-opacity="0.55"/></g></svg>`;

const args = process.argv.slice(2);
const stillAt = args.includes('--still') ? Number(args[args.indexOf('--still') + 1]) : null;

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
await page.addInitScript(
  ([m, c, l]) => {
    window.MANIFEST = m;
    window.CUES = c;
    window.LOGO_SVG = l;
  },
  [manifest, cues, LOGO],
);
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
await page.waitForFunction(() => window.READY === true);
await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => undefined))));

if (stillAt !== null) {
  await page.evaluate((t) => window.seek(t), stillAt);
  await page.screenshot({ path: path.join(out, `still-${stillAt}.png`) });
  await browser.close();
  console.log('wrote still', stillAt);
  process.exit(0);
}

// MP4 (H.264) needs a full ffmpeg build: set FFMPEG to its path (e.g. the ffmpeg-static package).
const ffmpeg = process.env.FFMPEG;
if (!ffmpeg) throw new Error('Set FFMPEG to the path of an ffmpeg executable with libx264.');
const file = path.join(out, 'dummydrop-demo.mp4');
const enc = spawn(
  ffmpeg,
  [
    '-y',
    '-f',
    'image2pipe',
    '-framerate',
    String(FPS),
    '-c:v',
    'mjpeg',
    '-i',
    '-',
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-crf',
    '17',
    '-pix_fmt',
    'yuv420p',
    '-profile:v',
    'high',
    '-movflags',
    '+faststart',
    '-r',
    String(FPS),
    file,
  ],
  { stdio: ['pipe', 'ignore', 'inherit'] },
);
const done = new Promise((res) => enc.on('close', res));
const frames = TOTAL * FPS;
for (let i = 0; i < frames; i++) {
  await page.evaluate((t) => window.seek(t), i / FPS);
  const buf = await page.screenshot({ type: 'jpeg', quality: 96 });
  if (!enc.stdin.write(buf)) await new Promise((r) => enc.stdin.once('drain', r));
  if (i % 90 === 0) console.log(`frame ${i}/${frames}`);
}
enc.stdin.end();
await done;

await page.evaluate((t) => window.seek(t), 28.6);
await page.screenshot({ path: path.join(out, 'poster.png') });
await browser.close();

const ts = (s) => {
  const ms = Math.round(s * 1000);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}.${p(ms % 1000, 3)}`;
};
fs.writeFileSync(
  path.join(out, 'dummydrop-demo.vtt'),
  'WEBVTT\n\n' + cues.map((c) => `${ts(c.t0)} --> ${ts(c.t1)}\n${c.text}\n`).join('\n'),
);
console.log('done', file, (fs.statSync(file).size / 1e6).toFixed(1) + ' MB');
