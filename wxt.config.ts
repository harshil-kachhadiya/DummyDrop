import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

// DD_E2E=1 builds a test-only variant with broad host access so automated tests can
// drive the popup without a real toolbar click (never shipped).
const e2e = process.env.DD_E2E === '1';

// Single build targets Chrome, Edge and Brave (all Chromium, Manifest V3).
export default defineConfig({
  srcDir: 'src',
  outDir: e2e ? '.output-e2e' : '.output',
  modules: ['@wxt-dev/module-react'],
  vite: () => ({ plugins: [tailwindcss()] }),
  manifest: {
    name: 'DummyDrop',
    description:
      'Scan a page for form fields and fill only the ones you pick with realistic, validation-safe dummy data. 100% offline.',
    version: '1.0.0',
    // Minimal permissions. See README for the justification of each.
    // sidePanel: lets the user keep DummyDrop open beside the page (no site access, no install warning).
    permissions: ['activeTab', 'storage', 'scripting', 'sidePanel'],
    // Asked only when the user clicks "Allow access" for an iframe from another site.
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    ...(e2e ? { host_permissions: ['<all_urls>'] } : {}),
    commands: {
      _execute_action: {
        suggested_key: { default: 'Alt+Shift+F' },
        description: 'Open DummyDrop',
      },
      'fill-all-active-profile': {
        suggested_key: { default: 'Alt+Shift+G' },
        description: 'Fill all fields with the active profile',
      },
    },
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self'",
    },
  },
});
