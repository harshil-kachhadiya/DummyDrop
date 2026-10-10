# DummyDrop

Chrome/Edge/Brave extension (MV3) that scans a page for form fields and fills only the ones you tick with realistic, validation-safe dummy data. Fully offline.

## Setup
```
npm install
npm run dev       # dev build with reload
npm run build     # production build -> .output/chrome-mv3
npm run check     # typecheck + lint + unit tests + build
```
Load unpacked: `chrome://extensions` -> Developer mode -> Load unpacked -> `.output/chrome-mv3`.

## Architecture
- `src/core/generators` - seeded, validity-guaranteed data generators
- `src/core/detection` - field type scoring + confidence
- `src/core/fill` - native-setter fill engine and undo
- `src/core/storage` - chrome.storage.local settings/profiles
- `src/entrypoints/scanner.ts` - unlisted script injected on demand into all frames (no manifest host access)
- `src/entrypoints/popup`, `options` - React UI

## Permissions
- `activeTab` - grants temporary access to the current tab only when the user opens the popup/uses the shortcut.
- `scripting` - injects the scanner/filler into that tab and its frames.
- `storage` - saves settings, profiles and remembered field types locally.
No host permissions, no network access.
