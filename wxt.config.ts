import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

// Single build targets Chrome, Edge and Brave (all Chromium, Manifest V3).
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  vite: () => ({ plugins: [tailwindcss()] }),
  manifest: {
    name: 'DummyDrop',
    description:
      'Scan a page for form fields and fill only the ones you pick with realistic, validation-safe dummy data. 100% offline.',
    version: '1.0.0',
    // Minimal permissions. See README for the justification of each.
    permissions: ['activeTab', 'storage', 'scripting'],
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
