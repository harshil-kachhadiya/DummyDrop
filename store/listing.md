# Chrome Web Store listing: DummyDrop

Copy these into the Developer Dashboard. Character limits are noted where the store enforces them.

## Name

DummyDrop

## Short description (max 132 characters)

Fill only the form fields you choose with realistic, validation-safe dummy data. Works offline. No account, no tracking.

_(117 characters)_

## Category

Developer Tools

## Language

English

## Detailed description

**Test any form in seconds, without typing fake data by hand.**

DummyDrop scans the page you are on, lists every form field it finds, and fills **only the fields you tick** with realistic dummy data that passes validation. It is built for developers, QA engineers and anyone who signs up for things a lot.

**How it works**

1. Click the DummyDrop icon (or press Alt+Shift+F).
2. See every field with its detected type and a confidence indicator. Hover a row to outline the field on the page; hover a field on the page to find its row.
3. Tick what you want and press **Fill selected**, or use **Fill all**. Undo restores the exact previous values.

**Fills like a real person**
DummyDrop sets values the way a browser does and fires the focus, input, change and blur events, so forms built with React or Vue register what was filled. It never submits a form.

**Valid data, every time**
Names, usernames, emails, phone numbers, pincodes, addresses, dates, passwords, card test numbers (Luhn-valid), Aadhaar-style numbers (Verhoeff checksum), PAN-style numbers, GSTIN, IFSC, bank accounts, long text and more. One consistent identity per fill, so name, username, email and phone belong together, and city, state and pincode agree. It respects maxlength, minlength, pattern, min, max, step and required, and when no valid value can fit a field it **skips it and tells you why** instead of filling junk.

**Works where forms really are**
Iframes, open shadow DOM, and forms that appear after the page loads. Dropdowns, radio groups, checkboxes, dates, times and rich-text editors are all supported. For iframes served by other sites (such as payment widgets), DummyDrop asks for access to just those sites when you click **Allow access**.

**Yours to control**

- Choose per field type: generated dummy data, your own saved values, or a random pick from them
- Your own field types (for example Employee ID) with keywords that identify them and your own values
- Named profiles ("Test User 1", "Client Demo") that fill a whole identity in one click, plus a fill-all shortcut (Alt+Shift+G)
- India by default, with US, UK, Canada and Australia locales
- Safe email domains by default (example.com, example.org, test.com)
- Site block/allow lists, light/dark themes, import and export as JSON
- Optional "always-on" sites you choose, so you don't have to click the icon again on sites you use a lot
- Optional side panel: keep DummyDrop open beside the page while you click around
- Optional floating window: a draggable icon opens a movable window that fades while you point at a field, so the field behind it stays visible

**Safe by design**

- Card fields use well-known test numbers only, with a one-time warning
- Sign-in and banking-login fields are never touched unless you tick them yourself
- Everything runs on your device. No account, no analytics, no network calls, no remote code

Free to use. Works on Chrome, Edge and Brave.

## Single purpose (for the review form)

Fill the web-form fields that the user selects with realistic, validation-safe dummy data, for testing and sign-ups.

## Permission justifications (for the review form)

| Permission                                                 | Justification                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activeTab`                                                | Grants temporary access to the current tab only when the user clicks the toolbar icon or uses the shortcut, so the extension can read the form fields on that page and fill the ones the user selected. No other pages are accessed.                                                                                                                                                                                                        |
| `scripting`                                                | Injects the field scanner and filler into the active tab and its frames at that moment. The extension declares no always-on content scripts.                                                                                                                                                                                                                                                                                                |
| `storage`                                                  | Saves the user's settings, saved values, profiles and remembered field types locally (`chrome.storage.local`).                                                                                                                                                                                                                                                                                                                              |
| `sidePanel`                                                | Optional setting that lets the user keep the extension open in Chrome's docked side panel instead of the popup, so it stays visible while they work on the page. It grants no access to any website.                                                                                                                                                                                                                                        |
| `web_accessible_resources` (`floating.html`)               | Not a permission. The optional floating window shows the extension's own page in a frame on the page the user opened it on. It is limited to web pages, uses a dynamic URL so sites cannot probe for the extension, and exposes no user data.                                                                                                                                                                                               |
| Optional host permissions (`*://*/*`, http and https only) | Not requested at install. Requested per site and only when the user clicks for it: either **Keep active on this site** (so the extension works on sites the user uses often without clicking its icon each time) or **Allow access** for a specific iframe origin (for example an embedded payment form), because `activeTab` cannot reach cross-origin frames. Each grant is user-approved and can be removed in the extension's settings. |

## Data usage disclosures (Privacy practices tab)

- Does the extension collect user data? **No.** Settings and generated values stay on the device in `chrome.storage.local`.
- Personally identifiable information, health, financial, authentication, location, web history, user activity, website content: **none collected or transmitted**.
- Certifications: the data is not sold or transferred to third parties, not used for purposes unrelated to the single purpose, and not used for creditworthiness or lending.
- Remote code: **none**.

## Privacy policy URL

Use the website's policy page: https://harshil-kachhadiya.github.io/dummydrop-site/privacy.html (publish the `site/` folder first; see README).

## Assets

| Asset                    | File                                                              |
| ------------------------ | ----------------------------------------------------------------- |
| Store icon 128x128       | `store/icon-128.png`                                              |
| Small promo tile 440x280 | `store/promo-tile-440x280.png`                                    |
| Screenshots 1280x800     | `store/screenshots/01-…06-*.png` (upload five; see the checklist) |
