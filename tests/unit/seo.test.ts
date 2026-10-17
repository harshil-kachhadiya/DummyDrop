import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { buildSite, NAV, PAGES, readFacts } from '../../scripts/build-site.mjs';

/**
 * Search-engine hygiene for the website. Structured data must describe only what the page visibly says, so these
 * tests compare the two directly.
 */
const site = buildSite();
const facts = readFacts();
const config = JSON.parse(fs.readFileSync('site-src/config.json', 'utf8')) as Record<string, string> & {
  siteUrl: string;
  publisher: string;
  updated: string;
};
const all = [...PAGES, '404'];

const html = (slug: string): string => String(site.get(`${slug}.html`));
const doc = (slug: string): Document => new DOMParser().parseFromString(html(slug), 'text/html');
const url = (slug: string): string => `${config.siteUrl}${slug === 'index' ? '' : `${slug}.html`}`;
const meta = (d: Document, sel: string): string => d.querySelector(sel)?.getAttribute('content') ?? '';
const words = (slug: string): number =>
  (doc(slug).querySelector('main')?.textContent ?? '').split(/\s+/).filter(Boolean).length;

interface Node {
  '@type': string;
  [k: string]: unknown;
}
function graph(slug: string): Node[] {
  const scripts = doc(slug).querySelectorAll('script[type="application/ld+json"]');
  expect(scripts, slug).toHaveLength(1);
  const data = JSON.parse(scripts[0]?.textContent ?? '') as { '@context': string; '@graph': Node[] };
  expect(data['@context']).toBe('https://schema.org');
  return data['@graph'];
}
const ofType = (nodes: Node[], type: string): Node[] => nodes.filter((n) => n['@type'] === type);

describe('titles, descriptions and canonical addresses', () => {
  it('gives each page a distinct, sensibly sized title and description', () => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    for (const slug of all) {
      const d = doc(slug);
      const title = d.title;
      expect(title.length, `${slug}: ${title}`).toBeGreaterThanOrEqual(20);
      expect(title.length, `${slug}: ${title}`).toBeLessThanOrEqual(65);
      expect(title, slug).toContain('DummyDrop');
      const desc = meta(d, 'meta[name=description]');
      expect(desc.length, `${slug} description`).toBeGreaterThanOrEqual(70);
      expect(desc.length, `${slug} description`).toBeLessThanOrEqual(160);
      expect(titles.has(title), `duplicate title: ${title}`).toBe(false);
      expect(descriptions.has(desc), `duplicate description: ${desc}`).toBe(false);
      titles.add(title);
      descriptions.add(desc);
    }
  });

  it('puts the main topic in the home page title and h1', () => {
    expect(doc('index').title).toMatch(/Form Filler/i);
    expect(doc('index').title).toMatch(/Test Data/i);
    expect(doc('index').querySelector('h1')?.textContent).toMatch(/form fields/i);
  });

  it('declares one canonical address per page, on the configured domain, and never indexes the 404 page', () => {
    for (const slug of PAGES) {
      const d = doc(slug);
      expect(d.querySelector('link[rel=canonical]')?.getAttribute('href'), slug).toBe(url(slug));
      expect(meta(d, 'meta[name=robots]'), slug).toMatch(/^index, follow/);
    }
    expect(meta(doc('404'), 'meta[name=robots]')).toBe('noindex, follow');
  });

  it('has complete Open Graph and Twitter tags with a real 1200x630 image', () => {
    for (const slug of all) {
      const d = doc(slug);
      for (const p of ['og:title', 'og:description', 'og:url', 'og:image', 'og:image:alt', 'og:site_name']) {
        expect(meta(d, `meta[property="${p}"]`).length, `${slug} ${p}`).toBeGreaterThan(5);
      }
      expect(meta(d, 'meta[property="og:image"]'), slug).toBe(`${config.siteUrl}assets/og-image.png`);
      expect(meta(d, 'meta[property="og:image:width"]')).toBe('1200');
      expect(meta(d, 'meta[property="og:image:height"]')).toBe('630');
      expect(meta(d, 'meta[name="twitter:card"]')).toBe('summary_large_image');
      for (const n of ['twitter:title', 'twitter:description', 'twitter:image']) {
        expect(meta(d, `meta[name="${n}"]`).length, `${slug} ${n}`).toBeGreaterThan(5);
      }
    }
    const png = site.get('assets/og-image.png') as Buffer;
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
    expect(png.length).toBeLessThan(600_000);
  });
});

describe('structured data (JSON-LD)', () => {
  it('describes the site and its publisher on every indexable page, and nothing on the 404 page', () => {
    for (const slug of PAGES) {
      const g = graph(slug);
      expect(ofType(g, 'WebSite'), slug).toHaveLength(1);
      expect(ofType(g, 'Person')[0]?.name, slug).toBe(config.publisher);
    }
    expect(doc('404').querySelectorAll('script')).toHaveLength(0);
  });

  it('describes the app on the home page, as free software, with no invented ratings or reviews', () => {
    const app = ofType(graph('index'), 'SoftwareApplication')[0]!;
    expect(app).toMatchObject({
      name: 'DummyDrop',
      applicationCategory: 'DeveloperApplication',
      softwareVersion: facts.version,
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0' },
    });
    expect((app.featureList as string[]).length).toBeGreaterThan(5);
    for (const shot of app.screenshot as string[]) {
      expect(site.has(shot.replace(config.siteUrl, '')), shot).toBe(true);
    }
    for (const slug of PAGES)
      expect(JSON.stringify(graph(slug)), slug).not.toMatch(/aggregateRating|ratingValue|"review"/);
  });

  it('only links to a download page once the store listing exists', () => {
    const app = ofType(graph('index'), 'SoftwareApplication')[0]!;
    expect('downloadUrl' in app).toBe(Boolean(config.storeUrl));
  });

  it('marks up the FAQ with exactly the questions and answers shown on the page', () => {
    const faq = ofType(graph('support'), 'FAQPage')[0]!;
    const items = faq.mainEntity as { name: string; acceptedAnswer: { text: string } }[];
    const visible = [...doc('support').querySelectorAll('.faq details')];
    expect(items).toHaveLength(visible.length);
    expect(items.length).toBeGreaterThanOrEqual(10);
    visible.forEach((d, i) => {
      const q = d.querySelector('summary')?.textContent?.replace(/\s+/g, ' ').trim();
      expect(items[i]?.name).toBe(q);
      const a = (d.querySelector('.answer')?.textContent ?? '').replace(/\s+/g, ' ').trim();
      expect(a.length).toBeGreaterThan(20);
      // every word of the marked-up answer appears in the visible one (entities and spacing aside)
      const squash = (s: string): string => s.replace(/[^a-z0-9]/gi, '').toLowerCase();
      expect(squash(items[i]?.acceptedAnswer.text ?? '')).toBe(squash(a));
    });
  });

  it('adds breadcrumbs that match the visible trail', () => {
    for (const slug of PAGES.filter((s) => s !== 'index')) {
      const crumbs = ofType(graph(slug), 'BreadcrumbList')[0]!;
      const items = crumbs.itemListElement as { position: number; name: string; item: string }[];
      const visible = [...doc(slug).querySelectorAll('nav[aria-label=Breadcrumb] li')];
      expect(
        items.map((i) => i.name),
        slug,
      ).toEqual(visible.map((l) => l.textContent));
      expect(items.map((i) => i.position)).toEqual(items.map((_, i) => i + 1));
      expect(items[0]?.item).toBe(config.siteUrl);
      expect(items[items.length - 1]?.item).toBe(url(slug));
    }
    expect(doc('index').querySelector('nav[aria-label=Breadcrumb]')).toBeNull();
  });

  it('marks guides as articles with a headline, dates and the same publisher', () => {
    for (const slug of ['form-filler-for-testing', 'test-data-india', 'test-card-numbers', 'how-it-works']) {
      const a = ofType(graph(slug), 'Article')[0]!;
      expect(String(a.headline).length, slug).toBeGreaterThan(15);
      expect(a.datePublished).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(a.dateModified).toBe(config.updated);
      expect(a.author).toEqual({ '@id': `${config.siteUrl}#publisher` });
    }
  });
});

describe('sitemap, robots and hosting files', () => {
  it('lists every indexable page, once, and not the 404 page', () => {
    const xml = String(site.get('sitemap.xml'));
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual(PAGES.map(url));
    expect(xml).not.toContain('404');
    expect(xml).toContain(`<lastmod>${config.updated}</lastmod>`);
  });

  it('allows crawling and points at the sitemap', () => {
    expect(String(site.get('robots.txt'))).toBe(`User-agent: *\nAllow: /\n\nSitemap: ${config.siteUrl}sitemap.xml\n`);
  });

  it('ships valid hosting headers that cache assets and add basic protections', () => {
    const v = JSON.parse(String(site.get('vercel.json'))) as {
      headers: { source: string; headers: { key: string }[] }[];
    };
    const keys = v.headers.flatMap((h) => h.headers.map((x) => x.key));
    for (const k of ['X-Content-Type-Options', 'Referrer-Policy', 'Cache-Control']) expect(keys).toContain(k);
  });
});

describe('internal linking and content depth', () => {
  it('links to every page from the navigation, the footer or another page, so none is an orphan', () => {
    const inbound = new Map<string, number>(PAGES.map((p) => [p, 0]));
    for (const from of PAGES) {
      for (const a of doc(from).querySelectorAll('main a[href]')) {
        const target = (a.getAttribute('href') ?? '').split('#')[0]!.replace(/\.html$/, '');
        if (target && target !== from && inbound.has(target)) inbound.set(target, (inbound.get(target) ?? 0) + 1);
      }
    }
    for (const [page, n] of inbound) {
      if (page === 'index') continue;
      expect(n, `${page} should be linked from the body of at least one other page`).toBeGreaterThan(0);
    }
    for (const { slug } of NAV) {
      expect(
        doc('index').querySelector(
          `nav[aria-label=Main] a[href="${slug === 'index' ? 'index.html' : `${slug}.html`}"]`,
        ),
      ).not.toBeNull();
    }
  });

  it('lists every guide on the Guides page', () => {
    const hrefs = [...doc('guides').querySelectorAll('main a')].map((a) => a.getAttribute('href'));
    for (const g of ['form-filler-for-testing', 'test-data-india', 'test-card-numbers'])
      expect(hrefs).toContain(`${g}.html`);
  });

  it('keeps content pages substantial (no thin pages)', () => {
    for (const slug of ['form-filler-for-testing', 'test-data-india', 'test-card-numbers']) {
      expect(words(slug), slug).toBeGreaterThanOrEqual(450);
    }
    expect(words('index')).toBeGreaterThanOrEqual(450);
    expect(words('how-it-works')).toBeGreaterThanOrEqual(1500);
    for (const slug of PAGES)
      expect(doc(slug).querySelector('h1')?.textContent?.length ?? 0, slug).toBeLessThanOrEqual(100);
  });

  it('lists the test cards the extension really uses', () => {
    const text = (doc('test-card-numbers').body.textContent ?? '').replace(/\s+/g, ' ');
    for (const c of facts.cards) expect(text).toContain(c.number.replace(/(\d{4})(?=\d)/g, '$1 '));
    expect(text).toContain(`these ${facts.cards.length} well-known numbers`);
  });
});

describe('store listing and manifest', () => {
  const wxt = fs.readFileSync('wxt.config.ts', 'utf8');
  const listing = fs.readFileSync('store/listing.md', 'utf8');
  const name = /name: '([^']+)'/.exec(wxt)?.[1] ?? '';
  const description = /description:\s*'([^']+)'/.exec(wxt)?.[1] ?? '';

  it('keeps the manifest name and description inside the store limits', () => {
    expect(name.length).toBeGreaterThan(10);
    expect(name.length).toBeLessThanOrEqual(75);
    expect(description.length).toBeLessThanOrEqual(132);
    expect(name).toMatch(/Form Filler/);
    expect(name).toMatch(/Test Data/);
  });

  it('says the same thing in the listing as in the manifest, and uses the live site addresses', () => {
    expect(listing).toContain(name);
    expect(listing).toContain(description);
    for (const p of ['', 'support.html', 'privacy.html'])
      expect(listing).toContain(`https://dummydrop.extention.in/${p}`);
    expect(listing).not.toMatch(/github\.io|Open source/);
  });

  it('describes only features the extension has', () => {
    for (const phrase of ['Verhoeff', 'one-time warning', 'floating window', 'Employee ID'])
      expect(listing).toContain(phrase);
    expect(listing).not.toMatch(/Angular|AI-powered|#1|best/i);
  });
});

describe('release notes', () => {
  const log = JSON.parse(fs.readFileSync('site-src/changelog.json', 'utf8')) as {
    version: string;
    date: string;
    summary: string;
    items: string[];
  }[];

  it('starts with the version the extension has now, newest first, each with a date and entries', () => {
    expect(log[0]?.version).toBe(facts.version);
    const key = (v: string): number => v.split('.').reduce((n, p) => n * 1000 + Number(p), 0);
    expect(log.map((e) => key(e.version))).toEqual([...log.map((e) => key(e.version))].sort((a, b) => b - a));
    for (const e of log) {
      expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(e.summary.length).toBeGreaterThan(10);
      expect(e.items.length).toBeGreaterThan(0);
    }
  });

  it('shows every version on the page, newest first', () => {
    const headings = [...doc('whats-new').querySelectorAll('main h2')].map((h) => h.textContent ?? '');
    expect(headings).toHaveLength(log.length);
    log.forEach((e, i) => expect(headings[i]).toContain(`Version ${e.version}`));
    expect(site.has('whats-new.html')).toBe(true);
    expect(String(site.get('sitemap.xml'))).toContain('whats-new.html');
  });
});
