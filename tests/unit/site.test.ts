import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSite, NAV, PAGES, readFacts, staleFiles } from '../../scripts/build-site.mjs';
import { FIELD_LABELS } from '../../src/core/fieldTypes';
import { FIELD_TYPES } from '../../src/core/types';

/**
 * The website makes claims about the extension (permissions, storage, network use, data types, shortcuts). These tests
 * tie each claim to the source, so a change to the product that makes the site wrong fails here.
 */
const site = buildSite();
const facts = readFacts();
const config = JSON.parse(fs.readFileSync('site-src/config.json', 'utf8')) as Record<string, string>;
const pageSlugs = [...PAGES, '404'];

const html = (slug: string): string => String(site.get(`${slug}.html`));
const doc = (slug: string): Document => new DOMParser().parseFromString(html(slug), 'text/html');
const text = (slug: string): string => (doc(slug).body.textContent ?? '').replace(/\s+/g, ' ');

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? sourceFiles(p) : /\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });

describe('site build', () => {
  it('site/ is up to date with site-src/ (run `npm run site`)', () => {
    expect(staleFiles()).toEqual([]);
  });

  it('has every page and leaves no unresolved token or placeholder text', () => {
    for (const slug of pageSlugs) {
      expect(site.has(`${slug}.html`), slug).toBe(true);
      const h = html(slug);
      expect(h, slug).not.toMatch(/\{\{|\}\}/);
      expect(text(slug), slug).not.toMatch(/\b(TODO|TBD|lorem ipsum|undefined|NaN|\[object)\b/i);
    }
  });
});

describe('page structure and accessibility basics', () => {
  it('each page has a language, a unique title, a description, one h1, landmarks and a working skip link', () => {
    const titles = new Set<string>();
    for (const slug of pageSlugs) {
      const d = doc(slug);
      expect(d.documentElement.getAttribute('lang'), slug).toBe('en');
      const title = d.title.trim();
      expect(title.length, slug).toBeGreaterThan(5);
      expect(titles.has(title), `${slug} duplicates a title`).toBe(false);
      titles.add(title);
      const desc = d.querySelector('meta[name=description]')?.getAttribute('content') ?? '';
      expect(desc.length, slug).toBeGreaterThan(50);
      expect(desc.length, slug).toBeLessThanOrEqual(320);
      expect(d.querySelectorAll('h1'), slug).toHaveLength(1);
      expect(d.querySelectorAll('main'), slug).toHaveLength(1);
      expect(d.querySelectorAll('header.site-header'), slug).toHaveLength(1);
      expect(d.querySelectorAll('footer'), slug).toHaveLength(1);
      expect(d.querySelector('a.skip')?.getAttribute('href'), slug).toBe('#main');
      expect(d.getElementById('main'), slug).not.toBeNull();
      expect(d.querySelector('meta[name=viewport]'), slug).not.toBeNull();
    }
  });

  it('marks the current page in the navigation, once', () => {
    for (const { slug } of NAV) {
      const current = doc(slug).querySelectorAll('nav[aria-label=Main] [aria-current=page]');
      expect(current, slug).toHaveLength(1);
      expect(current[0]?.getAttribute('href')).toBe(slug === 'index' ? 'index.html' : `${slug}.html`);
    }
  });

  it('gives every image alt text and dimensions, and orders headings without gaps', () => {
    for (const slug of pageSlugs) {
      const d = doc(slug);
      for (const img of d.querySelectorAll('img')) {
        expect(img.hasAttribute('alt'), `${slug}: ${img.getAttribute('src')}`).toBe(true);
        expect(img.getAttribute('width'), `${slug}: ${img.getAttribute('src')}`).toBeTruthy();
        expect(img.getAttribute('height'), `${slug}: ${img.getAttribute('src')}`).toBeTruthy();
        if (img.closest('figure')) expect((img.getAttribute('alt') ?? '').length).toBeGreaterThan(20);
      }
      let last = 1;
      for (const h of d.querySelectorAll('h1,h2,h3,h4')) {
        const level = Number(h.tagName[1]);
        expect(level - last, `${slug}: heading "${h.textContent?.trim()}"`).toBeLessThanOrEqual(1);
        last = level;
      }
    }
  });

  it('has unique ids, and table headers with scope', () => {
    for (const slug of pageSlugs) {
      const d = doc(slug);
      const ids = [...d.querySelectorAll('[id]')].map((e) => e.id);
      expect(new Set(ids).size, `${slug}: duplicate ids`).toBe(ids.length);
      for (const th of d.querySelectorAll('th')) expect(th.getAttribute('scope'), slug).toBe('col');
      for (const wrap of d.querySelectorAll('.table-wrap')) {
        expect(wrap.getAttribute('tabindex'), `${slug}: scrollable table must be focusable`).toBe('0');
        expect(wrap.getAttribute('aria-label'), slug).toBeTruthy();
      }
    }
  });
});

describe('links', () => {
  const ALLOWED_EXTERNAL = new Set([
    'github.com',
    'docs.github.com',
    'developer.chrome.com',
    'www.rfc-editor.org',
    'chromewebstore.google.com',
    'vercel.com',
  ]);

  it('every internal link and anchor resolves', () => {
    for (const slug of pageSlugs) {
      for (const a of doc(slug).querySelectorAll('a[href]')) {
        const href = a.getAttribute('href') ?? '';
        if (/^https?:/.test(href)) continue;
        expect(href, `${slug}: ${a.textContent}`).not.toMatch(/^(mailto:|javascript:|\/)/);
        const [file, hash] = href.split('#') as [string, string | undefined];
        if (site.has(file)) continue; // a built file, such as the demo video
        const target = file === '' ? slug : file.replace(/\.html$/, '');
        expect(site.has(`${target}.html`), `${slug} -> ${href}`).toBe(true);
        if (hash) expect(doc(target).getElementById(hash), `${slug} -> ${href}`).not.toBeNull();
      }
    }
  });

  it('every table-of-contents entry points at a heading', () => {
    for (const slug of pageSlugs) {
      for (const a of doc(slug).querySelectorAll('.toc a')) {
        const id = (a.getAttribute('href') ?? '').slice(1);
        expect(doc(slug).getElementById(id), `${slug}: #${id}`).not.toBeNull();
      }
    }
  });

  it('external links go only to the expected hosts and open safely', () => {
    for (const slug of pageSlugs) {
      for (const a of doc(slug).querySelectorAll('a[href^="http"]')) {
        const url = new URL(a.getAttribute('href') ?? '');
        expect(url.protocol, slug).toBe('https:');
        expect(ALLOWED_EXTERNAL.has(url.hostname), `${slug}: ${url.hostname}`).toBe(true);
        expect(a.getAttribute('rel'), `${slug}: ${url.href}`).toContain('noopener');
      }
    }
  });

  it('loads nothing from other origins and runs no scripts', () => {
    for (const slug of pageSlugs) {
      const d = doc(slug);
      expect(
        d.querySelectorAll('script:not([type="application/ld+json"]), iframe, object, embed, audio'),
        slug,
      ).toHaveLength(0);
      for (const el of d.querySelectorAll('[src], link[href]')) {
        const ref = el.getAttribute('src') ?? el.getAttribute('href') ?? '';
        if (el.tagName === 'LINK' && el.getAttribute('rel') === 'canonical') continue;
        expect(ref, `${slug}: <${el.tagName.toLowerCase()}>`).not.toMatch(/^(https?:)?\/\//);
      }
      // The one demo video is hosted here, never autoplays, and carries captions.
      for (const v of d.querySelectorAll('video')) {
        expect(slug).toBe('index');
        expect(v.hasAttribute('autoplay'), 'no autoplay').toBe(false);
        expect(v.hasAttribute('controls'), 'has controls').toBe(true);
        expect(v.querySelector('track[kind="captions"]'), 'has captions').not.toBeNull();
        expect(v.getAttribute('poster'), 'has a poster').toBeTruthy();
      }
      expect(d.querySelectorAll('[style]'), `${slug}: use classes, not inline styles`).toHaveLength(0);
      expect(html(slug), slug).not.toMatch(/\son[a-z]+\s*=/i);
    }
    const css = String(site.get('assets/styles.css'));
    expect(css).not.toMatch(/@import|url\(\s*['"]?(https?:)?\/\//i);
  });

  it('has no forms except the practice form, which sends nothing', () => {
    for (const slug of pageSlugs) {
      const forms = doc(slug).querySelectorAll('form');
      if (slug !== 'practice') {
        expect(forms, slug).toHaveLength(0);
        continue;
      }
      expect(forms).toHaveLength(1);
      const form = forms[0] as HTMLFormElement;
      expect(form.getAttribute('action')).toBe('#');
      expect(form.hasAttribute('method')).toBe(false);
      expect(form.querySelectorAll('[type=submit], button:not([type=button]), input[type=image]')).toHaveLength(0);
      expect(form.querySelectorAll('input[type=hidden], input[type=file]')).toHaveLength(0);
      for (const c of form.querySelectorAll('input, select, textarea')) {
        const el = c as HTMLInputElement;
        const labelled =
          el.getAttribute('aria-label') ||
          (el.id && doc(slug).querySelector(`label[for="${el.id}"]`)) ||
          el.closest('label');
        expect(labelled, el.outerHTML).toBeTruthy();
      }
    }
  });

  it('uses the configured support and site addresses', () => {
    expect(config.issuesUrl).toMatch(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues$/);
    expect(config.newIssueUrl).toBe(`${config.issuesUrl}/new`);
    expect(config.siteUrl).toMatch(/^https:\/\/[\w.-]+\/[\w.-]*\/?$/);
    for (const slug of ['privacy', 'terms', 'support']) expect(html(slug), slug).toContain(config.newIssueUrl);
    expect(String(site.get('sitemap.xml'))).toContain(`<loc>${config.siteUrl}privacy.html</loc>`);
    expect(html('404')).toContain(`<base href="${config.siteUrl}" />`);
  });
});

describe('claims match the extension', () => {
  it('documents exactly the permissions the manifest requests', () => {
    const d = doc('permissions');
    const documented = [...d.querySelectorAll('h2#requested ~ .table-wrap tbody tr td:first-child code')]
      .map((c) => c.textContent ?? '')
      .filter((c) => /^[a-zA-Z]+$/.test(c))
      .sort();
    expect(documented).toEqual([...facts.permissions].sort());
    // The optional site access row
    expect(facts.optionalHosts).toEqual(['*://*/*']);
    expect(text('permissions')).toContain('*://*/*');
    expect(text('permissions')).toContain('floating.html');
  });

  it('never lists a permission as "not requested" while the manifest requests it', () => {
    const notAsked = [...doc('permissions').querySelectorAll('#not-asked ~ ul:first-of-type code')].map(
      (c) => c.textContent ?? '',
    );
    expect(notAsked.length).toBeGreaterThan(5);
    for (const p of notAsked) expect(facts.permissions, p).not.toContain(p);
  });

  it('documents exactly the storage keys the extension writes', () => {
    const keys = new Set<string>();
    for (const file of sourceFiles('src')) {
      for (const m of fs.readFileSync(file, 'utf8').matchAll(/'(dd:[a-z]+)'/g)) keys.add(m[1] as string);
    }
    expect([...keys].sort()).toEqual(['dd:floating', 'dd:learned', 'dd:settings', 'dd:sites']);
    // settings, saved values/profiles, remembered types, window position (+ always-on sites kept by the browser)
    const table = text('privacy');
    for (const phrase of [
      'Your settings',
      'Saved values, profiles and your own fields',
      'Remembered field types',
      'Learned field wording',
      'Recorded values',
      'Floating window position',
    ]) {
      expect(table, phrase).toContain(phrase);
    }
  });

  it('really makes no network requests and uses no storage other than chrome.storage.local', () => {
    const banned =
      /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB)\b|document\.cookie|navigator\.geolocation|importScripts|chrome\.storage\.(sync|session)/;
    for (const file of sourceFiles('src')) {
      const src = fs
        .readFileSync(file, 'utf8')
        // comments may mention these words
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1');
      expect(src, file).not.toMatch(banned);
    }
  });

  it('claims the data types, shortcuts and defaults that the source defines', () => {
    expect(facts.types).toHaveLength(FIELD_TYPES.length - 1);
    expect(facts.types.map((t) => t.key)).toEqual(FIELD_TYPES.filter((t) => t !== 'unknown'));
    expect(text('index')).toContain(`${facts.types.length} kinds of data`);
    expect(text('how-it-works')).toContain(`fill ${facts.types.length} kinds of data`);
    const types = text('how-it-works');
    for (const { label } of facts.types) expect(types, label).toContain(label);
    expect(FIELD_LABELS.unknown).toBe('Unknown');

    expect(facts.shortcutOpen).toBe('Alt+Shift+F');
    expect(facts.shortcutFill).toBe('Alt+A');
    expect(facts.shortcutField).toBe('Alt+Z');
    expect(text('how-it-works')).toContain('Alt+Z');
    for (const slug of ['how-it-works', 'getting-started', 'permissions', 'support']) {
      expect(text(slug), slug).toContain('Alt+Shift+F');
    }
    expect(text('how-it-works')).toContain(`${facts.passwordLength} characters`);
    expect(text('how-it-works')).toContain('example.com');
    expect(facts.safeDomains).toContain('test.com'); // the Terms warn about this specific default
    expect(text('terms')).toContain('test.com');
    expect(facts.locales).toEqual(['India', 'United States', 'United Kingdom', 'Canada', 'Australia']);
    expect(text('index')).toContain('India, United States, United Kingdom, Canada and Australia');
    expect(facts.cards.map((c) => c.brand).sort()).toEqual(['discover', 'mastercard', 'mastercard', 'visa', 'visa']);
    expect(text('terms')).toMatch(/Visa, Mastercard, Discover/);
  });

  it('states the current version everywhere it is shown', () => {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { version: string };
    expect(facts.version).toBe(pkg.version);
    for (const slug of pageSlugs) expect(text(slug), slug).toContain(`version ${pkg.version}`);
  });

  it('keeps the legal pages consistent with the decisions made for them', () => {
    expect(text('terms')).toContain('governed by the laws of India');
    expect(text('terms')).toContain('not open-source software');
    expect(text('terms')).not.toMatch(/\b(court|jurisdiction|arbitrat)/i);
    for (const slug of ['privacy', 'terms']) {
      expect(text(slug), slug).toContain(config.publisher as string);
      expect(text(slug), slug).toContain(`Last updated: ${longDate(config.updated as string)}`);
    }
    expect(text('privacy')).toContain('does not collect, transmit or sell any data');
    expect(text('privacy')).toContain('hosted on Vercel');
    for (const slug of pageSlugs) {
      // The documented +alias example (you+name@gmail.com) is a placeholder, not a published address.
      const withoutExamples = html(slug).replace(/\byou(\+[a-z0-9]+)?@gmail\.com\b/g, '');
      expect(withoutExamples, slug).not.toMatch(/@[a-z0-9-]+\.[a-z]{2,}|mailto:/i);
      expect(html(slug), slug).not.toMatch(/silvertouch/i);
    }
    expect(text('index')).not.toMatch(/open[- ]source/i);
  });
});

/** The shown revision date is the configured one, written out. */
function longDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

describe('styles', () => {
  const css = String(site.get('assets/styles.css'));
  const block = (re: RegExp): Record<string, string> => {
    const m = css.match(re);
    if (!m) throw new Error(`style block not found: ${re}`);
    return Object.fromEntries(
      [...(m[1] as string).matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((v) => [v[1], v[2]]),
    );
  };
  const light = block(/:root \{([\s\S]*?)\n\}/);
  const dark = { ...light, ...block(/prefers-color-scheme: dark\) \{\s*:root \{([\s\S]*?)\n {2}\}/) };

  const lum = (hex: string): number => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [
      number,
      number,
      number,
    ];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string): number => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
  };

  const PAIRS: [string, string][] = [
    ['text', 'bg'],
    ['text', 'surface'],
    ['muted', 'bg'],
    ['muted', 'surface'],
    ['muted', 'surface-2'],
    ['accent-text', 'bg'],
    ['accent-text', 'surface'],
    ['accent-text', 'accent-soft'],
    ['accent-fg', 'accent'],
    ['accent-fg', 'accent-hover'],
    ['success', 'bg'],
    ['warn', 'warn-soft'],
  ];

  it.each([
    ['light', light],
    ['dark', dark],
  ] as const)('meets WCAG AA text contrast in the %s theme', (_name, theme) => {
    for (const [fg, bg] of PAIRS) {
      expect(theme[fg], `${fg} defined`).toBeDefined();
      expect(theme[bg], `${bg} defined`).toBeDefined();
      expect(ratio(theme[fg] as string, theme[bg] as string), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('respects reduced motion and has visible focus', () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce/);
    expect(css).toMatch(/:focus-visible/);
  });
});
