# FillWink: final report

Version 1.0.0 · Manifest V3 · Chrome, Edge (verified) and Brave (same Chromium build, not run here)

## What was built

**Extension**

- **Scanner**: finds text-like inputs, textareas, selects, radio groups, checkboxes and contenteditable regions in the page, same-origin / nested / cross-origin iframes, open (nested) shadow DOM, and forms that appear later (MutationObserver, debounced). Hidden, disabled, read-only, off-screen and honeypot controls are skipped.
- **Detection**: scores `type`, `name`, `id`, `placeholder`, `aria-label`, `<label>`, `autocomplete`, nearby text, `pattern` shape and select options into a type plus a confidence. English, Hinglish (`naam`, `pata`, `shehar`, `umar`…) and abbreviations (`mob`, `ph`, `pin`, `dob`, `fname`, `lname`, `uname`…). Unsure fields show a type dropdown; the choice is remembered per site and field.
- **Generators** (28 types): India by default plus US, UK, Canada and Australia; seeded RNG; one identity per fill; Luhn test cards, Verhoeff Aadhaar-style, PAN structure, GSTIN checksum, IFSC; passwords with configurable rules.
- **Constraint fitting**: maxlength, minlength, pattern (with a regex-based synthesizer), min, max, step, required. No valid value → the field is skipped with a reason shown in the UI.
- **Fill engine**: native setters and `focus`/`input`/`change`/`blur`, click-based checkboxes and radios, `beforeinput` for rich-text editors, browser-validity check with rollback, submit guard, exact undo for every control kind, one value per fill across all frames (confirm-password matches).
- **Popup**: 3-step onboarding, scanning/empty/restricted/blocked/error states, field list with hover-highlight both ways, Fill selected / Fill all / Fill profile / Undo, result toast with Undo, one-time test-card warning, per-fill data-source override, live sync with settings.
- **Options page**: country, theme, email domains, password rules, per-type data source with validated "my values", profiles (create, duplicate, rename, delete, activate, sample identity), site block/allow rules, shortcuts, strict import/export with confirmation (merge or replace), reset with confirmation.
- **Shortcuts**: Alt+Shift+F opens the popup; Alt+A fills everything with the active profile, Alt+Z fills the field the cursor is in and Alt+N the next empty one; the count shows on the icon badge.
- **Animated logo**: a form field is drawn, then ticked. It loops on the welcome screen, plays once in the popup and settings headers (and replays on hover in settings), and rests as the finished static logo under `prefers-reduced-motion`. Self-contained animated SVGs for the README and store are in `store/`. Toolbar icons stay static PNGs, as Chrome requires.
- **Always-on sites (optional)**: a shield button (popup and panel) and an _Always-on sites_ list in settings grant optional access per host, so the panel scans new tabs and cross-site links without another icon click. Nothing is granted at install.
- **Your own fields, dates and Current date**: add field types of your own (name, keywords, values), matched by keyword or picked from a row's type menu, included in import and export. A saved date such as 21/07/1994 is rewritten to each field's own format (DD/MM/YYYY, MM/DD/YYYY, YYYY-MM-DD or a date picker). A new Current date type fills today's date or time.
- **Side panel (opt-in)**: a pin button in the popup header and a checkbox in settings switch the toolbar icon and Alt+Shift+F from the popup to a docked panel that stays open, never covers the form, follows the active tab and re-scans after navigation. The icon click (not the browser's built-in panel setting) is used so `activeTab` is granted. Adds only the `sidePanel` permission (no site access).
- **Floating window (opt-in)**: the same pin offers _Floating window_ as the place it stays open. A small draggable icon (moved with the mouse or the arrow keys, position remembered, always kept on screen) opens a movable window with the full UI. While you point at a field row the window fades to 30% so the field behind it is visible (a setting, on by default). The shell lives in a closed shadow root in the top layer with hardened styles; the UI is the extension's own page in a frame (`web_accessible_resources`, dynamic URL), so page CSS and scripts cannot reach it, and it keeps working on pages that forbid framing. No new permission.
- **Safety**: sign-in and banking-login fields are never filled unless ticked; card fields use test numbers only with a warning; highlights live in a closed Shadow DOM; no `alert`/`confirm`; no console logging by FillWink code.
- **Permissions**: `activeTab`, `storage`, `scripting`; optional per-site host access, requested only on click, for cross-origin iframes.

**Deliverables**: source with the structure in the README, README (setup, scripts, architecture, permissions, tests, limitations), local test pages (`test-page/`), icons 16/32/48/128, store listing and permission justifications (`store/listing.md`), privacy policy (`PRIVACY.md`), screenshot checklist and five generated 1280×800 screenshots plus a 440×280 promo tile.

## What was tested

| Layer                                                              | Result                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Type-check (strict), ESLint (`--max-warnings 0`), production build | clean, zero warnings                                                                                                                                                                                                                                                                                                                                                                              |
| Unit and component tests (Vitest)                                  | 511 passing: every generator run 10,000 times; 235+ detection fixtures (100% type accuracy, no review flag on clear fields); scanner; fill engine against real React 18 controlled components; popup and options flows; strict import validation                                                                                                                                                  |
| End to end (Playwright, real Chrome with the unpacked extension)   | 60 passing in Chrome (the earlier suites also passed on Edge when they were added; the 15 floating-window tests were run on Chrome only): every field type, iframes (same, cross-origin, nested), shadow DOM, delayed forms, React and Vue, rich text, constraints, risky fields, card warning, undo, popup states, themes, reduced motion, options, import/export, axe WCAG AA in light and dark |
| Real forms (not submitted)                                         | 7 public signup/checkout forms (Bootstrap checkout, Selenium, DemoQA, LambdaTest, Guru99, ExpandTesting, WebDriverUniversity): all filled, 0 browser-validity errors                                                                                                                                                                                                                              |
| Production build, real keyboard shortcut                           | filled a real HTTPS checkout with `activeTab` only and no host permissions                                                                                                                                                                                                                                                                                                                        |

Bugs found by real-browser testing and fixed during Phases 5–8: button text contrast (global styles beat Tailwind utilities), "First name" flagged as unsure, "Fill all" skipping checkboxes, rich-text editors not receiving `beforeinput`, a page heading making unrelated fields look like sign-in fields, sample placeholders used as labels, controlled-input values read after an async save (locale/active profile didn't persist), a bare `cid` keyword mistaken for a CVV, and blocked-site rules that didn't cover subdomains. Real-shortcut testing of the floating work also caught that a cold service worker (idle for about 30 seconds) lost the click gesture while reading storage, so `sidePanel.open` was refused; it is now called first and the docked panel is switched off while the floating style is selected.

## Known limitations

- **Always-on sites**: granting uses Chrome's own permission prompt, which automation cannot answer, so the grant-then-scan-without-a-click path is covered by unit tests but not by an automated real-browser run. Please check it by hand. The per-site request itself was reproduced and fixed in real Chrome (the manifest now declares `*://*/*` as optional access), and Chrome's prompt now appears.
- **Side panel**: access follows same-site navigation but is dropped on a cross-site navigation or on a tab you have not clicked; the panel then asks for one click on the icon. Verified end to end in Chrome with the real shortcut. On Edge the API is present and the panel UI passes its tests, but opening the panel with the real shortcut was not reliably confirmed in automation (it opened once in about twelve presses), so check it by hand. Brave was not run.
- **Floating window**: verified in Chrome with the real keyboard shortcut and the production build (`activeTab` only), including a wake-from-sleep service worker. Opening it from the toolbar icon uses the same code but was not separately automated. Edge and Brave were not run for it. It cannot appear on pages the browser blocks extensions from (`chrome://`, the web store, PDFs) and sits below browser UI and full-screen video.
- **Cross-origin iframes** need the per-site **Allow access** step. I confirmed the notice and the permission request in real Chrome, but Chrome's permission prompt needs a human click, so the grant-then-scan step has no automated test.
- **Brave** was not run (not installed here); it shares Chromium and the same manifest. Chrome and Edge were tested.
- **Four popular sites** (Magento demo, nopCommerce demo, OpenCart demo, GitHub signup) served bot challenges to the automated browser, so they were replaced by other real forms. They are untested.
- **Cross-field consistency** is best effort: when a dropdown can't take the identity's country or state (for example a country list with only "United States"), a random option is chosen and a pincode in the old format may remain.
- **Form submission** is blocked via `submit` events; a page calling `form.submit()` from a change handler can't be stopped by any extension. Closed shadow roots, canvas widgets and PDF forms are out of reach.
- **Passwords saved** in "my values" or profiles are stored unencrypted in local extension storage (documented in the UI and the privacy policy).
- **Angular** isn't included as its own fixture; it relies on `input`/`change`/`blur` events like the React and Vue forms that were tested.
- **Library internals** (React's error reporting, WXT's background guard) contain `console` references in the bundle; FillWink's own code has none (lint-enforced).
- The automated tests drive the popup as a normal tab with a test-only build that has broad host access; the true toolbar click is covered by the manual `scripts/real-gesture-check.mjs` (Windows).

## Commands

```bash
npm run check          # type-check + lint + unit tests + build
npm run test:e2e       # real Chrome (DD_BROWSER=msedge for Edge)
npm run test:real      # real public forms (network)
npm run icons          # regenerate icons from store/*.svg
npm run store:assets   # regenerate screenshots and promo tile
npm run zip            # .output/dummydrop-1.0.0-chrome.zip (132 KB)
```
