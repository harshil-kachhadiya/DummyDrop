<p align="center">
  <img src="store/banner-animated.svg" alt="FillWink: fill only the fields you choose with realistic, valid dummy data" width="720" />
</p>

# FillWink setup guide

A step-by-step guide to getting FillWink running, using it, developing on it and publishing it.

## 1. Prerequisites

| Need                       | Version                       | Check           |
| -------------------------- | ----------------------------- | --------------- |
| Node.js                    | 20 or newer (developed on 24) | `node -v`       |
| npm                        | 10 or newer                   | `npm -v`        |
| Chrome, Edge or Brave      | current stable                | n/a             |
| Git (only to clone/update) | any                           | `git --version` |

Windows, macOS and Linux all work for building and using the extension. The end-to-end tests need a real, installed browser window (see [section 6](#6-run-the-tests)).

## 2. Install and build

```bash
git clone https://github.com/harshil-kachhadiya/DummyDrop.git
cd FillWink
npm install
npm run build
```

The built extension is in `.output/chrome-mv3`.

## 3. Load it into your browser

1. Open the extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `.output/chrome-mv3` folder.
4. Click the puzzle-piece icon in the toolbar and **pin** FillWink.

After changing the code, run `npm run build` again and press the reload icon on the extension's card.

## 4. Use it

1. Open any web page with a form.
2. Click the FillWink icon, or press **Alt+Shift+F**.
3. You'll see every detected field with its type and a confidence indicator.
   - Hover a row to outline the field on the page; hover a field on the page to highlight its row.
   - Confident fields are ticked for you. Fields it couldn't identify show a type dropdown; your choice is remembered for that site.
4. Press **Fill selected**, or **Fill all**. A toast shows what was filled and what was skipped (with the reason), and has an **Undo** button.
5. **Undo last fill** restores the exact previous values.

Good to know:

- Only ticked fields are ever touched, and a fill never submits the form.
- Card fields get a one-time warning and use test card numbers only (for example 4111 1111 1111 1111).
- Sign-in and banking-login fields are never filled unless you tick them yourself.
- Pages the browser blocks (`chrome://`, the web store, PDFs) show a friendly explanation instead of fields.
- For iframes served by other sites (such as embedded payment forms), the popup shows an **Allow access** button for just those sites.

### Keep it open in a side panel

By default FillWink opens as a popup, which closes as soon as you click anywhere else. If you want it to stay open:

1. Click the **pin** button at the top of the popup (or tick **Keep FillWink open** in the settings and leave **Where it opens** on _Side panel_).
2. From then on the toolbar icon and **Alt+Shift+F** open a panel docked beside the page. It stays open while you click, scroll and switch tabs, and it never covers the form.
3. The panel follows the tab you are on. On a tab you haven't clicked it asks you to click the FillWink icon once, because the browser only gives the extension access to a page after you click it (access carries over when you navigate within the same site).
4. For sites you use often, turn on the shield (see _Always-on sites_ below) so you don't need to click the icon again.
5. To go back to the popup, press the pin again (or untick the setting) and close the panel with the ✕ at its top.

### Floating window (optional, movable)

If you would rather have FillWink float over the page, so you can move it out of the way:

1. Open the settings, tick **Keep FillWink open**, and under **Where it opens** choose **Floating window**. (Or press the pin in the popup, which uses your last choice.)
2. Click the toolbar icon or press **Alt+Shift+F**. A small FillWink icon appears on the page. Click it to open the window, and click again (or the minus button) to fold it back into the icon.
3. **Drag** the icon or the window's top bar anywhere you like. With the bar focused, the arrow keys move it (Shift for bigger steps). It always stays on screen, remembers where you left it, and shrinks on small windows.
4. Tick **Fade the window while I point at a field** and the window turns see-through while your mouse is over a field row, so you can see the real field behind it.
5. Press Alt+Shift+F again to hide it. The pin inside the window (or the settings) switches back to the popup or the side panel.

It can't appear on pages the browser keeps extensions out of (`chrome://`, the web store, PDFs).

### Always-on sites (optional)

Normally the browser gives FillWink access to a page only after you click its icon. For sites you use a lot you can skip that click:

1. On the site, click the **shield** button at the top of the popup or panel. The browser asks you once to allow FillWink on that site.
2. From then on, FillWink scans any tab on that site as soon as you open it, including links and redirects that bring you back to it. Other sites still need the icon click.
3. Manage the list in settings under **Always-on sites**: add a site by typing it, or remove one with its ✕.

### Keyboard shortcuts

| Shortcut    | Action                                                                             |
| ----------- | ---------------------------------------------------------------------------------- |
| Alt+Shift+F | Open FillWink                                                                      |
| Alt+A       | Fill every detected field with the active profile (result shows on the icon badge) |
| Alt+Z       | Fill only the field the cursor is in                                               |
| Alt+N       | Fill the next empty field                                                          |

Change them at `chrome://extensions/shortcuts` (or the `edge://` / `brave://` equivalent), or from the **Shortcuts** section of the settings page.

### Settings

Open the settings page with the gear icon in the popup (or from the extension's details page). You can set:

- **Country / locale**: India (default), US, UK, Canada, Australia
- **Email domains**: safe test domains by default (example.com, example.org, test.com)
- **Password rules**: length and character types
- **Data sources**: per field type, choose dummy data, your own saved values, or a random pick from them
- **Profiles**: named identities (for example "Test User 1") that fill a whole form in one click
- **Site rules**: block list or allow list of sites
- **Import / export**: back up or move everything as a JSON file; imports are validated and ask before changing anything
- **Reset**: restore the defaults (with confirmation)

Everything is stored locally in your browser. Nothing is sent anywhere.

## 5. Develop

```bash
npm run dev          # development build with automatic reload
npm run harness      # visual-QA page: the real popup/options UI against a demo form (http://localhost:5199)
npm run typecheck    # strict TypeScript
npm run lint         # ESLint, zero warnings allowed
npm run format       # Prettier
```

Project layout (details in [README.md](README.md)):

```
src/core        generators, detection, scanner, fill engine, messaging, storage
src/popup       popup UI          src/options   settings page
src/entrypoints WXT entry points  test-page     local pages used by the tests
tests/unit      Vitest            tests/e2e     Playwright
```

## 6. Run the tests

```bash
npm test             # unit and component tests (Vitest, no browser needed)
npm run check        # type-check + lint + unit tests + production build
npm run test:e2e     # builds the test variant, then runs Playwright against real Chrome
```

Notes for the end-to-end tests:

- They open real browser windows, so don't use the keyboard or mouse in them while they run.
- Default browser is installed Chrome. Use Edge with `DD_BROWSER=msedge npm run test:e2e` (PowerShell: `$env:DD_BROWSER='msedge'; npm run test:e2e`).
- The tests load the extension from a temporary copy over the DevTools protocol, because current Chrome ignores `--load-extension` and a folder path containing spaces can't be loaded directly.
- `npm run test:real` runs against real public signup/checkout forms (needs internet; never submits anything). Some sites block automated browsers.
- `node scripts/real-gesture-check.mjs <url>` (Windows) tests the production build with the real keyboard shortcut. It only sends keys if the Chrome window is in the foreground.

## 7. Build the store package

```bash
npm run icons          # regenerate the 16/32/48/128 icons (optional)
npm run store:assets   # regenerate the screenshots and promo tile (optional)
npm run zip            # creates .output/dummydrop-1.0.0-chrome.zip
```

Then, in the Chrome Web Store Developer Dashboard:

1. Upload the zip.
2. Copy the listing text, permission justifications and data disclosures from [store/listing.md](store/listing.md).
3. Upload `store/icon-128.png`, the screenshots in `store/screenshots/` and `store/promo-tile-440x280.png`.
4. Host [PRIVACY.md](PRIVACY.md) at a public URL (for example the repository's GitHub page) and paste it as the privacy policy link.

## 8. Troubleshooting

| Problem                                                        | Fix                                                                                                           |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| "Manifest file is missing or unreadable" when loading unpacked | Select `.output/chrome-mv3` (the folder that contains `manifest.json`), not the project root.                 |
| The popup says "Browsers don't allow extensions here"          | Expected on `chrome://` pages, the web store and PDFs. Open a normal website.                                 |
| "Couldn't scan this page"                                      | Reload the page and try again. The extension is only allowed in a tab after you click it or use the shortcut. |
| Fields inside an iframe are missing                            | The iframe is from another site. Click **Allow access** in the popup for that site.                           |
| A field was skipped                                            | Read the reason under the row (for example the field's maxlength is too short for a valid value).             |
| `npm run test:e2e` says "Test build missing"                   | Run `npm run build:e2e` (the `test:e2e` script does this for you).                                            |
| E2E fails to start the browser on Windows                      | Install Chrome or Edge. Playwright's bundled Chromium may not start on very new Windows builds.               |
| `npm install` fails on an old Node version                     | Upgrade to Node 20 or newer.                                                                                  |
| Shortcut does nothing                                          | Another extension may own it. Check `chrome://extensions/shortcuts` and assign a free combination.            |

## 9. Privacy and permissions in one paragraph

FillWink asks for only `activeTab`, `scripting`, `storage` and `sidePanel`. It reads a page only after you click the icon or use a shortcut, or on sites you approved, keeps all data on your device, makes no network calls and loads no remote code. Access to iframes from other sites is optional, per site, and only requested when you click **Allow access**. Full details: [PRIVACY.md](PRIVACY.md).
