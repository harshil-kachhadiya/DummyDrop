# FillWink privacy policy

_Last updated: 2026-12-26_

**FillWink does not collect, transmit or sell any data.** It has no server, no account, no analytics and no network access of its own.

## What the extension does with data

- **Page content.** When you open FillWink on a page, it reads the form fields of that page (labels, names, types and limits) on your device to decide what each field is. What you have typed in a field is read in two cases only. When a field is filled, its previous value is kept in the page's memory, so Undo can put it back. When you press **Record**, the ordinary values on that page are saved in your active profile when you stop, and are filled back only on the same site. Passwords, PINs, card details, one-time codes and banking sign-in fields are never recorded.
- **Generated data.** Dummy values are created locally from lists bundled inside the extension. They are written into the fields you tick, and nothing else.
- **Settings.** Your choices (country, email domains, password rules, saved values, profiles, site rules, remembered field types per site) are kept in `chrome.storage.local` on your device. Backups you export are files you choose to save; they never leave your device unless you move them.
- **Passwords you save.** If you save a password in "my values" or a profile, it is stored unencrypted in the browser's local extension storage, like every other setting.

## What it never does

- Send page content, settings or usage information anywhere.
- Load or run remote code, or contact any server.
- Read the pages you visit in the background: access to a page is granted by the browser only when you click the toolbar icon or use the keyboard shortcut (`activeTab`), or on sites you have approved yourself.
- Request access to any site unless you click for it: **Keep active on this site** for the site you are on, **Allow access** for a site named in the popup, or add a site yourself in settings. You can remove each one at any time.

## Permissions

`activeTab`, `scripting`, `storage` and `sidePanel` (an opt-in docked view that grants no site access), plus an _optional_ per-site host permission that you grant explicitly (see the README for the reason for each).

The optional floating window shows the extension's own page in a frame on the page you chose. It uses no extra permission and sends nothing anywhere; the only thing it stores is where you last left it, on your device.

## Contact

The full, current policy (the one to link from the store) is on the website: https://dummydrop.extention.in/privacy.html. Questions: open an issue at https://github.com/harshil-kachhadiya/dummydrop-site/issues.
