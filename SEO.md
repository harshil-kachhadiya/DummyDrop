# SEO checklist: DummyDrop

What is already built in, and what only the owner of the accounts can do.

## Built in (website)

- One canonical address per page, a page-specific title (under 65 characters) and description (70 to 160 characters)
- `robots.txt`, `sitemap.xml` with last-modified dates, and `noindex` on the 404 page
- Open Graph and Twitter cards with a real 1200x630 image (`site-src/assets/og-image.png`)
- Structured data (JSON-LD): WebSite, Person, SoftwareApplication (free, no ratings), FAQPage that matches the visible
  FAQ word for word, BreadcrumbList on every inner page, Article on the guides
- Visible breadcrumbs, a Guides hub and cross-links so no page is an orphan
- Search-intent guides: form filler for QA testing, Indian test data, test card numbers
- Static HTML, no JavaScript, system fonts, sized images: fast by default; WCAG AA checked
- Cache and security headers for Vercel (`vercel.json`)
- Tests (`tests/unit/seo.test.ts`) fail if any of this regresses

## Built in (extension and store listing)

- Manifest `name` and `description` carry the main search terms and stay inside the store limits
- `store/listing.md`: a keyword-natural description that only claims what the extension does

## Do these once the site and the listing are live

1. **Google Search Console**: add the property `https://dummydrop.extention.in/` (DNS TXT record at GoDaddy is the
   easiest), submit `https://dummydrop.extention.in/sitemap.xml`, then request indexing for the home page and guides.
2. **Bing Webmaster Tools**: import the property from Search Console, or add it and submit the same sitemap.
3. **Chrome Web Store**: once approved, set `storeUrl` in `site-src/config.json`, run `npm run site`, and redeploy. The
   site then links to the store and adds the download link to its structured data.
4. **Link the two**: the store listing's Homepage and Support URLs already point at the site; keep the site's store
   button pointing back.
5. **Reviews help the store ranking**: ask satisfied users for an honest review. Never offer incentives and never
   post fake reviews; both break store policy.
6. **Share the guides** where testers look for them (developer communities, QA forums, your own profiles), with a
   link to a relevant guide rather than the home page.
7. After a few weeks, check Search Console's Performance report for the queries that bring visitors and improve those
   pages.

## Rules to keep

- Never add ratings, review counts or claims the product does not meet to structured data or the listing.
- Do not stuff keywords. Titles and descriptions should read naturally.
- Change `updated` in `site-src/config.json` when you change a page's content, then rebuild.
