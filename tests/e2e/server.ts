import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const PAGES = path.join(ROOT, 'test-page');

const VENDOR: Record<string, string> = {
  '/vendor/react.js': 'node_modules/react/umd/react.development.js',
  '/vendor/react-dom.js': 'node_modules/react-dom/umd/react-dom.development.js',
  '/vendor/vue.js': 'node_modules/vue/dist/vue.global.js',
};

/** Pages served with their own security headers (to prove the floating window works under them). */
const HEADERS: Record<string, Record<string, string>> = {
  '/strict-csp.html': {
    'content-security-policy':
      "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; frame-src 'none'; child-src 'none'",
    'x-frame-options': 'DENY',
  },
};

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

function handler(req: http.IncomingMessage, res: http.ServerResponse): void {
  const url = new URL(req.url ?? '/', 'http://x');
  const vendor = VENDOR[url.pathname];
  const file = vendor
    ? path.join(ROOT, vendor)
    : path.join(PAGES, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!vendor && !file.startsWith(PAGES)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
      ...(HEADERS[url.pathname] ?? {}),
    });
    res.end(data);
  });
}

export interface TestServers {
  /** Main origin (http://localhost:4100). */
  origin: string;
  /** A different origin (http://127.0.0.1:4101) for cross-origin iframe tests. */
  crossOrigin: string;
  close(): Promise<void>;
}

export async function startServers(): Promise<TestServers> {
  const main = http.createServer(handler);
  const cross = http.createServer(handler);
  await Promise.all([
    new Promise<void>((r) => main.listen(4100, 'localhost', r)),
    new Promise<void>((r) => cross.listen(4101, '127.0.0.1', r)),
  ]);
  const closeOne = (s: http.Server): Promise<void> => new Promise((r) => s.close(() => r()));
  return {
    origin: 'http://localhost:4100',
    crossOrigin: 'http://127.0.0.1:4101',
    close: async () => {
      main.closeAllConnections();
      cross.closeAllConnections();
      await Promise.all([closeOne(main), closeOne(cross)]);
    },
  };
}
