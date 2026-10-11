# Screenshot checklist

The store accepts up to five screenshots (1280x800 or 640x400, PNG or JPEG, no alpha). The six below are
generated from the real extension by `npm run store:assets` (requires Chrome installed), so they always match the product.
Upload the five that tell the story best: #6 shows the optional floating window, so swap it in for whichever of the others you like least (for example #3).

| #   | File                           | What it shows                                                                                                         | Caption                            |
| --- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| 1   | `01-choose-fields.png`         | Scan result on a realistic signup page: labels, detected types, confidence bars, ticked fields, a row hover           | Pick exactly which fields to fill  |
| 2   | `02-filled.png`                | The same page after **Fill selected**: consistent identity in the form, result toast with Undo, "Filled" on every row | Realistic, valid data in one click |
| 3   | `03-dark-theme.png`            | Dark theme popup and the "Restored" toast after Undo                                                                  | Light and dark, built for focus    |
| 4   | `04-safe-by-design.png`        | The one-time test-card warning dialog over a checkout form                                                            | Safe by design                     |
| 5   | `05-profiles-and-settings.png` | Options page: profiles, active profile, saved values                                                                  | Profiles and your own values       |
| 6   | `06-floating-window.png`       | The floating window over a signup form, faded while a field row is pointed at, so the highlighted field shows through | Keep it open. Move it anywhere.    |

## Before you submit

- [ ] Re-run `npm run store:assets` after any UI change and review each image at full size
- [ ] No real personal data, real emails or real card numbers appear in any image (all values are generated)
- [ ] Images are exactly 1280x800 (promo tile 440x280)
- [ ] The popup host chip reads "localhost" in the screenshots; if you prefer a neutral look, serve `test-page/demo-signup.html` from a plain hostname such as `app.example.test` first
- [ ] Optional extras for the dashboard: marquee promo tile (1400x560) and a short screen recording of steps 1-3
- [ ] Icon renders crisply at 16, 32, 48 and 128 px (`npm run icons` regenerates them from `store/icon.svg` and `store/icon-small.svg`)
