# Chrome Web Store listing: FillWink

Copy these into the Developer Dashboard. Character limits are noted where the store enforces them. The name and the
summary below are also the extension's `name` and `description` in the manifest, which is what the store reads.

## Name (manifest `name`, max 75 characters)

FillWink: Form Filler & Test Data Generator

_(44 characters)_

## Summary (manifest `description`, max 132 characters)

Auto-fill forms with realistic test data. Pick which fields to fill, undo anytime. For QA and developers. Offline, no tracking.

_(127 characters)_

## Category

Developer Tools

## Language

English

## Detailed description

**A free form filler and test data generator that fills only the fields you choose.**

Testing a sign-up, checkout or onboarding form means typing the same fake names, emails and phone numbers again and again. FillWink scans the page you are on, lists every form field it finds, and fills **only the fields you tick** with realistic dummy data that passes validation. It is built for developers, QA engineers, designers and anyone who signs up for things a lot.

**How it works**

1. Click the FillWink icon (or press Alt+Shift+F).
2. See every field with its detected type and a confidence indicator. Hover a row to outline the field on the page; hover a field on the page to find its row.
3. Tick what you want and press **Fill selected**, or use **Fill all**. **Undo last fill** restores the exact previous values.

**Fills like a real person**
FillWink sets values the way a browser does and fires the focus, input, change and blur events, so forms built with React or Vue register what was filled. It never submits a form.

**Valid test data for every field**
Names, usernames, emails, phone numbers, postal codes, addresses, passwords, dates and times, company names, job titles, websites, long text and more. One consistent identity per fill, so name, username, email and phone belong together, and city, state and pincode agree. It respects maxlength, minlength, pattern, min, max, step and required, and when no valid value can fit a field it **skips it and tells you why** instead of filling junk.

**Dates and times in the right format**
Date of birth, current date, current time and random time. A date you save as 21/07/1994 is written as DD/MM/YYYY, MM/DD/YYYY, YYYY-MM-DD or a date-picker value, whichever each field expects.

**100 kinds of test data with real formats**
Indian IDs and finance: Aadhaar-style numbers (Verhoeff checksum), PAN-style numbers, GSTIN with a valid checksum, driving licence, voter ID, passport, TAN, CIN, Udyam, UPI ID, vehicle number, UAN, IFSC, MICR, landline with STD code, 10-digit mobile numbers and 6-digit pincodes. Also person details, contact handles, address parts, work and study details, IBAN and SWIFT, referral codes, future and past dates, UUID, IP, MAC and IMEI. Every value is made up, has the right shape and a correct check digit where the format has one, and is not taken from any real person. US, UK, Canada and Australia are built in too.

**QA tools: test the failures too**
Fill invalid values, maximum-length and one-over-the-limit values, special characters, and emoji or Hindi text. Tick only the required fields, then clear the ticked fields to run the next test without reloading the page. Nothing is ever submitted.

**Test credit card numbers, safely**
Card fields get well-known payment-processor test numbers only, with a one-time warning first. Current-password and banking-login fields are never touched unless you tick them yourself.

**Works where forms really are**
Iframes, open shadow DOM, and forms that appear after the page loads. Dropdowns, radio groups, checkboxes, dates, times and rich-text editors are all supported. For iframes served by other sites (such as payment widgets), FillWink asks for access to just those sites when you click **Allow access**.

**Yours to control**

- Interface in English or Hindi (हिन्दी), set automatically from your browser or chosen in Settings; the page you are filling is never translated
- Choose per field type: generated dummy data, your own saved values, or a random pick from them
- 100 kinds of data with real formats: Indian IDs (driving licence, voter ID, passport, PAN, Aadhaar, GSTIN, UPI ID, vehicle number...), person details, contact handles, address parts, work and study details, IBAN and SWIFT, referral codes, relative dates, UUID, IP and more
- QA tools: fill invalid values, maximum-length and one-over-the-limit values, special characters and emoji; tick only the required fields; clear the ticked fields to run a test again
- Fill only the field you are in (Alt+Z) or the next empty one (Alt+N), or fill again with a new identity in one click
- Add field types of your own (for example Employee ID) with keywords that identify them and your own values
- Use your own inbox: generated emails can be you+name123@gmail.com, so you can finish sign-ups that send a verification link or code
- Verification code helper: paste the code once and it fills one field or a row of single-digit boxes
- Record mode: fill a page in once yourself and save the ordinary fields to a profile, including its own First name, Email and Phone boxes (never passwords, cards or one-time codes), so it can fill them back exactly
- Named profiles ("Test User 1", "Client Demo") that fill a whole identity in one click, plus a fill-all shortcut (Alt+A)
- Safe email domains by default (example.com, example.org, test.com)
- Site block/allow lists, light/dark themes, import and export as JSON
- Optional "always-on" sites you choose, so you don't have to click the icon again on sites you use a lot
- Optional side panel: keep FillWink open beside the page while you click around
- Optional floating window: a draggable icon opens a movable window that fades while you point at a field, so the field behind it stays visible

**Private and offline**

- Everything runs on your device. No account, no analytics, no network calls, no remote code
- It reads a page only after you click the icon or use the shortcut

Free to use. Works on Chrome, Edge and Brave.

## Single purpose (for the review form)

Fill the web-form fields that the user selects with realistic, validation-safe dummy data, for testing and sign-ups.

## Permission justifications (for the review form)

| Permission                                        | Justification                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activeTab`                                       | Grants temporary access to the current tab only when the user clicks the toolbar icon or uses the shortcut, so the extension can read the form fields on that page and fill the ones the user selected. No other pages are accessed, except on sites the user has approved (see optional host permissions).                                                                                                                                 |
| `scripting`                                       | Injects the field scanner and filler into the active tab and its frames at that moment. The extension declares no always-on content scripts.                                                                                                                                                                                                                                                                                                |
| `storage`                                         | Saves the user's settings, saved values, profiles, own field types, remembered field types and window position locally (`chrome.storage.local`).                                                                                                                                                                                                                                                                                            |
| `sidePanel`                                       | Optional setting that lets the user keep the extension open in Chrome's docked side panel instead of the popup, so it stays visible while they work on the page. It grants no access to any website.                                                                                                                                                                                                                                        |
| `web_accessible_resources` (`floating.html`)      | Not a permission. The optional floating window shows the extension's own page in a frame on the page the user opened it on. It is limited to web pages, uses a dynamic URL so sites cannot probe for the extension, and exposes no user data.                                                                                                                                                                                               |
| Optional host permissions (`*://*/*`, http/https) | Not requested at install. Requested per site and only when the user clicks for it: either **Keep active on this site** (so the extension works on sites the user uses often without clicking its icon each time) or **Allow access** for a specific iframe origin (for example an embedded payment form), because `activeTab` cannot reach cross-origin frames. Each grant is user-approved and can be removed in the extension's settings. |

## Data usage disclosures (Privacy practices tab)

- Does the extension collect user data? **No.** Settings and generated values stay on the device in `chrome.storage.local`.
- Personally identifiable information, health, financial, authentication, location, web history, user activity, website content: **none collected or transmitted**.
- Certifications: the data is not sold or transferred to third parties, not used for purposes unrelated to the single purpose, and not used for creditworthiness or lending.
- Remote code: **none**.

## URLs

| Field                   | Value                                       |
| ----------------------- | ------------------------------------------- |
| Official URL / Homepage | https://dummydrop.extention.in/             |
| Support URL             | https://dummydrop.extention.in/support.html |
| Privacy policy URL      | https://dummydrop.extention.in/privacy.html |

## Assets

| Asset                    | File                                                              |
| ------------------------ | ----------------------------------------------------------------- |
| Store icon 128x128       | `store/icon-128.png`                                              |
| Small promo tile 440x280 | `store/promo-tile-440x280.png`                                    |
| Screenshots 1280x800     | `store/screenshots/01-…06-*.png` (upload five; see the checklist) |
