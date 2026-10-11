<p align="center">
  <img src="store/banner-animated.svg" alt="DummyDrop: fill only the fields you choose with realistic, valid dummy data" width="720" />
</p>

# DummyDrop

Scan any web page for form fields, tick the ones you want, and fill **only those** with realistic, validation-safe dummy data. Works on Chrome, Edge and Brave (one Manifest V3 build). Everything runs locally: no backend, no account, no analytics, no network calls.

- Detects fields in iframes, open shadow DOM and forms that appear after load
- Fills like a real user (native setter + `focus`/`input`/`change`/`blur`), so React, Vue and Angular forms register the values
- Generators are seeded and always valid for their type (Luhn card test numbers, Verhoeff Aadhaar-style, GSTIN checksum, phone/pincode formats per country…)
- Respects `maxlength`, `minlength`, `pattern`, `min`, `max`, `step` and `required`; when no valid value exists it **skips the field and says why**
- Undo restores the exact previous values; a fill never submits a form
- **Always-on sites** (optional): grant access per site so the panel keeps working across tabs and links without clicking the icon each time
- Optional **side panel**: pin DummyDrop open beside the page so it stays put while you click around (and never covers the field you are looking at)
- Optional **floating window**: a small icon you can drag anywhere on the page that opens DummyDrop as a movable window, which fades while you point at a field so the field behind it stays visible
- Your own values, named profiles, per-site rules, import/export, light/dark themes

## Setup

Requires Node 20+.

```bash
npm install
npm run dev        # development build with reload (WXT)
npm run build      # production build -> .output/chrome-mv3
npm run zip        # store-ready zip
```

### Load the unpacked extension

1. `npm run build`
2. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`), turn on **Developer mode**.
3. **Load unpacked** and choose `.output/chrome-mv3`.
4. Pin the extension and click its icon, or press **Alt+Shift+F**. **Alt+Shift+G** fills every detected field using the active profile without opening the popup. Both shortcuts can be changed at `chrome://extensions/shortcuts`.

## Scripts

| Script                               | What it does                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------------- |
| `npm run check`                      | type-check, lint (zero warnings), unit tests, production build                              |
| `npm run typecheck` / `npm run lint` | `tsc --noEmit` / ESLint with `--max-warnings 0`                                             |
| `npm test`                           | Vitest unit and component tests (jsdom)                                                     |
| `npm run test:e2e`                   | builds the test variant, then runs Playwright against real Chrome with the extension loaded |
| `npm run test:real`                  | network-dependent run against real public signup/checkout forms (never submits)             |
| `npm run harness`                    | visual-QA page: the real popup/options UI against a demo form, with a mocked browser API    |
| `npm run icons`                      | regenerate the 16/32/48/128 icons from `store/icon.svg` and `store/icon-small.svg`          |
| `npm run site` / `site:check`        | build / verify the website in `site/` (published from a separate public repo)               |
| `npm run store:assets`               | regenerate the store screenshots and promo tile from the real extension                     |
| `npm run format`                     | Prettier                                                                                    |

## Architecture

```
src/
  core/                    pure TypeScript, no browser APIs except where noted
    generators/            seeded RNG, checksums, locales, identity, constraint fitting, validation
    detection/             field type scoring (type, name, id, label, placeholder, autocomplete, nearby text)
    scanner/               DOM scanner (shadow DOM, MutationObserver), highlight overlay, per-frame session
    fill/                  native-setter writers, undo snapshots, option/checkbox choices, planner, summaries
    messaging/             popup <-> frame port protocol, tab session (multi-frame), URL classification
    storage/               settings/profile schema, serialised store, import/export, chrome.storage adapter
    app/                   orchestration shared by the popup and the keyboard-shortcut fill
  popup/                   popup UI (React)
  options/                 options page (React)
  ui/                      shared design tokens, primitives, icons
  entrypoints/             WXT entry points: popup, options, background, unlisted scanner script
tests/
  unit/                    Vitest: generators (10,000 runs each), 235-sample detection fixtures, scanner, fill, popup, options
  e2e/                     Playwright against real Chrome (`*.e2e.ts`) and real sites (`*.manual.ts`)
  harness/                 visual-QA harness
test-page/                 local pages: every field type, iframes (same/cross-origin/nested), shadow DOM, delayed forms, React, Vue, rich text
scripts/                   manual tooling (real keyboard-shortcut check)
```

How a fill works: the popup injects `scanner.js` into every frame of the active tab (`chrome.scripting`, allowed by `activeTab`), opens one message port per frame, and aggregates their fields. One identity is generated per fill and sent to all frames, so name, username, email and phone agree across iframes. Each frame writes its own fields and reports `filled`/`skipped (reason)` per field. Closing the popup closes the ports, which also clears the page highlight.

## Permissions (and why)

| Permission                                    | Why it is needed                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activeTab`                                   | Temporary access to the current tab only after you click the icon or use the shortcut. This is what lets the scanner run on the page and its same-origin frames, with no always-on access to any site.                                                                                                                                                                                                                                        |
| `scripting`                                   | Injects the scanner/filler into that tab's frames.                                                                                                                                                                                                                                                                                                                                                                                            |
| `storage`                                     | Saves settings, profiles and remembered field types in `chrome.storage.local`.                                                                                                                                                                                                                                                                                                                                                                |
| `sidePanel`                                   | Lets you keep DummyDrop open in the browser's docked side panel (an opt-in setting). It gives no access to any site and shows no install warning.                                                                                                                                                                                                                                                                                             |
| `optional_host_permissions` (`http(s)://*/*`) | **Not granted at install.** Asked per site, only when you click for it: **Keep active on this site** (the shield button, or _Always-on sites_ in settings) so you don't need to click the icon on sites you use a lot, and **Allow access** for iframes served by other sites (payment widgets, embedded forms), which `activeTab` cannot reach. Declining only leaves those pages or frames unscanned. You can remove any grant in settings. |

The floating window is the extension's own page (`floating.html`) shown in a frame on the page you opened it on. It is declared in `web_accessible_resources` with a per-session dynamic URL, so sites cannot detect the extension by probing for it, and it adds no permission and no install warning. There are no host permissions, no `tabs`, no `webNavigation`, no network access and no remote code. A Content-Security-Policy of `script-src 'self'` applies to extension pages. See [PRIVACY.md](PRIVACY.md). The store listing text, permission justifications and screenshot checklist are in [`store/`](store/); the final report is [REPORT.md](REPORT.md).

## Testing

- **Unit (`npm test`)**: every generator runs 10,000 times and asserts validity (phone length, pincode, Luhn, Verhoeff, GSTIN, email, username rules, maxlength/pattern). Detection runs against 235 real-world-style field samples including must-stay-unknown negatives. The fill engine is tested against real React 18 controlled components, including undo.
- **End to end (`npm run test:e2e`)**: real Chrome with the unpacked extension against the local test pages: all field types, same-origin/cross-origin/nested iframes, nested shadow DOM, delayed forms, React and Vue forms, rich-text editors, constraint skipping, risky-field protection, the card warning, themes, reduced motion, and WCAG AA checks (axe-core) in light and dark. The extension is loaded over the DevTools protocol; the test variant (`DD_E2E=1`) adds broad host access so the popup can run as a normal tab. It is never shipped.
- **Real forms (`npm run test:real`)** and **`node scripts/real-gesture-check.mjs <url>`** (Windows): the second runs the _production_ build with the real keyboard shortcut, so the browser grants `activeTab` exactly as it does for users.

## Known limitations

- **Always-on sites:** the permission prompt is Chrome's own and can't be answered by automation, so granting, then using a site without clicking the icon, is covered by unit tests but not by an automated real-browser run. Check it by hand: turn on the shield on a site, open another tab on that site, and the panel should scan it with no click.
- **Floating window:** it is an element added to the page, so it sits above the page's own content but not above browser UI, full-screen video or browser-blocked pages (`chrome://`, the web store, PDFs). It was verified in Chrome with the real shortcut and `activeTab` only, and on pages with a strict Content-Security-Policy (`frame-src 'none'`) and `X-Frame-Options: DENY`. Clicking the toolbar icon (rather than the shortcut) takes the same code path but was not separately automated; Edge and Brave were not run for it.
- **Side panel and access:** the browser grants DummyDrop a page only when you click its icon (or press Alt+Shift+F) on that page. That access follows same-site navigation and is dropped when the tab moves to a different site, or when you switch to another tab you haven't clicked on; the panel then says "Click the DummyDrop icon on this page". It is verified in Chrome with a real shortcut; on Edge the API is present and the panel UI is tested, but opening it with the real shortcut was not reliably confirmed in automation, so please check it by hand.
- Cross-origin iframes need the per-site **Allow access** step (see Permissions).
- A page that submits a form from a `change` handler via `form.submit()` can't be stopped by an extension; `submit` events are blocked during a fill.
- Closed shadow roots can't be read by any extension.
- Fields rendered on a `<canvas>`, custom non-form widgets without a real input, and PDF forms are out of reach.
- Passwords saved in "my values" or profiles are stored unencrypted in `chrome.storage.local`, like all settings.
- Some sites block automated browsers (e.g. Cloudflare challenges), which only affects automated tests, not normal use.
