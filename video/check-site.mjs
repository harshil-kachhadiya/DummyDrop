// Opens the built home page in Chrome, plays the demo video and reports what it sees.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('site');
const types = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.vtt': 'text/vtt',
  '.svg': 'image/svg+xml',
};
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const file = path.join(root, rel);
  if (!file.startsWith(root) || !fs.existsSync(file)) return void res.writeHead(404).end();
  const buf = fs.readFileSync(file);
  const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
  const type = types[path.extname(file)] ?? 'application/octet-stream';
  if (range) {
    const start = Number(range[1]);
    const end = range[2] ? Number(range[2]) : buf.length - 1;
    res.writeHead(206, {
      'Content-Type': type,
      'Content-Range': `bytes ${start}-${end}/${buf.length}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
    });
    return void res.end(buf.subarray(start, end + 1));
  }
  res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': buf.length });
  res.end(buf);
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto(base);
const v = page.locator('#demo video');
await v.scrollIntoViewIfNeeded();
const info = await v.evaluate(async (el) => {
  el.muted = true;
  await el.play();
  await new Promise((r) => setTimeout(r, 2500));
  return {
    duration: el.duration,
    time: el.currentTime,
    ready: el.readyState,
    tracks: el.textTracks.length,
    error: el.error?.code ?? null,
  };
});
console.log(JSON.stringify(info));
await page.locator('#demo').screenshot({ path: 'video/out/site-demo.png' });
await browser.close();
server.close();
