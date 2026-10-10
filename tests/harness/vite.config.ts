import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Visual-QA harness: runs the real popup UI against a demo page with a mocked browser API.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [tailwindcss()],
  resolve: { alias: { 'wxt/browser': fileURLToPath(new URL('./mockBrowser.ts', import.meta.url)) } },
  server: { port: 5199, strictPort: true },
});
