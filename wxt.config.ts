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
  // __DD_E2E__ is true only in the test build, where the floating window's shadow root is left open so tests can look inside.
  vite: () => ({ plugins: [tailwindcss()], define: { __DD_E2E__: JSON.stringify(e2e) } }),
  manifest: {
    // The store reads these two: keep them in step with store/listing.md.
    name: 'FillWink: Form Filler & Test Data Generator',
    description:
      'Auto-fill forms with realistic test data. Pick which fields to fill, undo anytime. For QA and developers. Offline, no tracking.',
    version: '1.8.0',
    // Minimal permissions. See README for the justification of each.
    // sidePanel: lets the user keep FillWink open beside the page (no site access, no install warning).
    action: { default_title: 'FillWink' },
    permissions: ['activeTab', 'storage', 'scripting', 'sidePanel'],
    // Asked only when the user clicks "Allow access" for an iframe from another site.
    // One pattern covering http and https: Chrome only accepts requests (such as `*://host/*`) that sit inside it.
    optional_host_permissions: ['*://*/*'],
    ...(e2e ? { host_permissions: ['<all_urls>'] } : {}),
    // The floating window embeds floating.html in the page being filled. The URL is randomised per
    // session (use_dynamic_url), so sites can't probe for it; only FillWink's own script knows it.
    web_accessible_resources: [
      { resources: ['floating.html'], matches: ['http://*/*', 'https://*/*', 'file:///*'], use_dynamic_url: true },
    ],
    commands: {
      _execute_action: {
        suggested_key: { default: 'Alt+Shift+F' },
        description: 'Open FillWink',
      },
      'fill-all-active-profile': {
        suggested_key: { default: 'Alt+A' },
        description: 'Fill all fields with the active profile',
      },
      'fill-focused-field': {
        suggested_key: { default: 'Alt+Z' },
        description: 'Fill only the field the cursor is in',
      },
      'fill-next-field': {
        suggested_key: { default: 'Alt+N' },
        description: 'Fill the next empty field',
      },
    },
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self'",
    },
  },
});
