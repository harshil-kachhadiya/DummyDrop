/**
 * Builds the FillWink website (site-src/ -> site/): plain HTML and CSS, no JavaScript, no third-party requests.
 *
 *   node scripts/build-site.mjs           write site/
 *   node scripts/build-site.mjs --check   exit 1 if site/ is out of date
 *
 * Facts about the product (version, permissions, shortcuts, data types, locales, defaults) are read from the
 * extension's own source here, so the website cannot drift from what the extension does. Anything that cannot be
 * found makes the build fail rather than print something wrong.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  absoluteUrl,
  breadcrumbHtml,
  breadcrumbTrail,
  buildGraph,
  jsonLdScript,
  robotsTxt,
  sitemapXml,
  vercelConfig,
} from './site-seo.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => {
  const text = fs.readFileSync(path.join(root, ...p), 'utf8');
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
};

/** Pages in navigation order. `file` is the fragment in site-src/pages. */
export const NAV = [
  { slug: 'index', label: 'Home' },
  { slug: 'how-it-works', label: 'How it works' },
  { slug: 'getting-started', label: 'Get started' },
  { slug: 'guides', label: 'Guides' },
  { slug: 'permissions', label: 'Permissions' },
  { slug: 'privacy', label: 'Privacy' },
  { slug: 'terms', label: 'Terms' },
  { slug: 'support', label: 'Support' },
];

/** Guides reached from the Guides page (not in the main navigation). */
export const EXTRA = [
  { slug: 'form-filler-for-testing', label: 'Form filler for testing' },
  { slug: 'test-data-india', label: 'Indian test data' },
  { slug: 'test-card-numbers', label: 'Test card numbers' },
  { slug: 'whats-new', label: "What's new" },
  { slug: 'practice', label: 'Practice form' },
];

/** Every indexable page, then the 404 page. */
export const PAGES = [...NAV.map((n) => n.slug), ...EXTRA.map((e) => e.slug)];

const BRANDS = { visa: 'Visa', mastercard: 'Mastercard', discover: 'Discover' };
const groupCard = (n) => n.replace(/(\d{4})(?=\d)/g, '$1 ');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function must(match, what) {
  if (!match) throw new Error(`build-site: could not read ${what} from the extension source`);
  return match;
}

/** Facts read from the extension source. */
export function readFacts() {
  const wxt = read('wxt.config.ts');
  const pkg = JSON.parse(read('package.json'));
  const version = must(wxt.match(/^\s*version: '(\d+\.\d+\.\d+)'/m), 'version')[1];
  if (pkg.version !== version)
    throw new Error(`build-site: package.json (${pkg.version}) and wxt.config.ts (${version}) disagree`);

  const list = (re, what) =>
    must(wxt.match(re), what)[1]
      .split(',')
      .map((s) => s.trim().replace(/^'|'$/g, ''))
      .filter(Boolean);
  const permissions = list(/^\s*permissions: \[([^\]]*)\]/m, 'permissions');
  const optionalHosts = list(/optional_host_permissions: \[([^\]]*)\]/, 'optional host permissions');
  const shortcutOpen = must(
    wxt.match(/_execute_action: \{\s*suggested_key: \{ default: '([^']+)'/),
    'open shortcut',
  )[1];
  const shortcutFill = must(
    wxt.match(/'fill-all-active-profile': \{\s*suggested_key: \{ default: '([^']+)'/),
    'fill-all shortcut',
  )[1];
  const shortcutField = must(
    wxt.match(/'fill-focused-field': \{\s*suggested_key: \{ default: '([^']+)'/),
    'fill-one-field shortcut',
  )[1];

  const shortcutNext = must(
    wxt.match(/'fill-next-field': \{\s*suggested_key: \{ default: '([^']+)'/),
    'fill-next shortcut',
  )[1];

  const labelsBlock = must(
    read('src', 'core', 'fieldTypes.ts').match(/CORE_LABELS[^{]*\{([\s\S]*?)\n\};/),
    'field labels',
  )[1];
  const coreLabels = [...labelsBlock.matchAll(/^\s*(\w+): '([^']+)',?$/gm)].map((m) => ({ key: m[1], label: m[2] }));
  // The extra field types keep their name and group next to how they are recognised (extraFields.ts).
  const extraLabels = [
    ...read('src', 'core', 'extraFields.ts').matchAll(
      /^ {2}(\w+): \{\s*\n\s*label: (['"])(.*?)\2,\s*\n\s*group: '(\w+)'/gm,
    ),
  ].map((m) => ({ key: m[1], label: m[3], group: m[4] }));
  const types = [...coreLabels, ...extraLabels].filter((l) => l.key !== 'unknown');

  const locales = [...read('src', 'core', 'generators', 'locales.ts').matchAll(/^\s{4}label: '([^']+)',$/gm)].map(
    (m) => m[1],
  );
  const identity = read('src', 'core', 'generators', 'identity.ts');
  const domains = (name) =>
    must(identity.match(new RegExp(`${name} = \\[([^\\]]*)\\]`)), name)[1]
      .split(',')
      .map((s) => s.trim().replace(/^'|'$/g, ''))
      .filter(Boolean);
  const passwordLength = must(
    identity.match(/DEFAULT_PASSWORD_RULES[^{]*\{\s*length: (\d+)/),
    'default password length',
  )[1];
  const cards = [...identity.matchAll(/brand: '(\w+)', number: '(\d+)'/g)].map((m) => ({ brand: m[1], number: m[2] }));

  if (types.length < 20 || locales.length < 2 || permissions.length === 0 || cards.length === 0) {
    throw new Error('build-site: facts look wrong (too few types, locales, permissions or test cards)');
  }
  return {
    version,
    permissions,
    optionalHosts,
    shortcutOpen,
    shortcutFill,
    shortcutField,
    shortcutNext,
    types,
    locales,
    safeDomains: domains('SAFE_EMAIL_DOMAINS'),
    commonDomains: domains('COMMON_EMAIL_DOMAINS'),
    passwordLength,
    cards,
  };
}

const joinWords = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/** Release notes (site-src/changelog.json), newest first, as HTML. */
function releaseNotesHtml() {
  const entries = JSON.parse(read('site-src', 'changelog.json'));
  return entries
    .map((e) => {
      const date = new Date(`${e.date}T00:00:00Z`).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
      const items = e.items.map((i) => `<li>${esc(i)}</li>`).join('\n        ');
      return `<section class="release" id="v${e.version.replace(/\./g, '-')}">
      <h2>Version ${e.version} <span class="muted small">${date}</span></h2>
      <p>${esc(e.summary)}</p>
      <ul>
        ${items}
      </ul>
    </section>`;
    })
    .join('\n    ');
}

function variables(config, facts) {
  const { storeUrl } = config;
  if (storeUrl && !/^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)\//.test(storeUrl)) {
    throw new Error('build-site: storeUrl must be a Chrome Web Store URL (or empty until the listing is live)');
  }
  if (!config.siteUrl.endsWith('/') || !/^https:\/\//.test(config.siteUrl)) {
    throw new Error('build-site: siteUrl must be an https URL ending in "/"');
  }
  const date = new Date(`${config.updated}T00:00:00Z`);
  const updatedLong = date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const installAction = storeUrl
    ? `<a class="btn" href="${storeUrl}" rel="noopener">Add to Chrome</a>`
    : `<a class="btn" href="getting-started.html">Get started</a>`;
  const installNote = storeUrl
    ? `<p class="muted small">Free. Works in Chrome, Edge and Brave.</p>`
    : `<p class="muted small">The Chrome Web Store listing is coming soon. This page will link to it as soon as it is live.</p>`;
  return {
    name: config.name,
    publisher: config.publisher,
    siteUrl: config.siteUrl,
    issuesUrl: config.issuesUrl,
    newIssueUrl: config.newIssueUrl,
    updated: config.updated,
    updatedLong,
    year: String(date.getUTCFullYear()),
    version: facts.version,
    typeCount: String(facts.types.length),
    localeCount: String(facts.locales.length),
    localeList: joinWords(facts.locales),
    safeDomains: joinWords(facts.safeDomains.map((d) => `<code>${d}</code>`)),
    commonDomains: joinWords(facts.commonDomains.map((d) => `<code>${d}</code>`)),
    passwordLength: facts.passwordLength,
    shortcutOpen: `<kbd>${facts.shortcutOpen}</kbd>`,
    shortcutFill: `<kbd>${facts.shortcutFill}</kbd>`,
    shortcutField: `<kbd>${facts.shortcutField}</kbd>`,
    shortcutNext: `<kbd>${facts.shortcutNext}</kbd>`,
    installAction,
    installNote,
    cardRows: facts.cards
      .map((c) => `<tr><td>${BRANDS[c.brand] ?? c.brand}</td><td><code>${groupCard(c.number)}</code></td></tr>`)
      .join('\n'),
    cardCount: String(facts.cards.length),
    releaseNotes: releaseNotesHtml(),
  };
}

function fill(template, vars, where) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in vars)) throw new Error(`build-site: unknown token {{${key}}} in ${where}`);
    return vars[key];
  });
}

function parsePage(slug) {
  const raw = read('site-src', 'pages', `${slug}.html`);
  const m = raw.match(/^<!--meta (\{[\s\S]*?\}) -->\r?\n/);
  if (!m) throw new Error(`build-site: ${slug}.html needs a leading <!--meta {...} --> comment`);
  const meta = JSON.parse(m[1]);
  for (const k of ['title', 'description'])
    if (!meta[k]) throw new Error(`build-site: ${slug}.html meta is missing "${k}"`);
  return { meta, body: raw.slice(m[0].length).trim() };
}

/** Returns Map<relative path, Buffer|string> of every file in the built site. */
export function buildSite() {
  const config = JSON.parse(read('site-src', 'config.json'));
  const facts = readFacts();
  const vars = variables(config, facts);
  const layout = read('site-src', 'layout.html');
  const out = new Map();

  const labels = Object.fromEntries([...NAV, ...EXTRA].map((n) => [n.slug, n.label]));
  const imageUrl = `${vars.siteUrl}assets/og-image.png`;
  const pages = [...PAGES, '404'];
  for (const slug of pages) {
    const { meta, body } = parsePage(slug);
    const file = `${slug}.html`;
    const nav = NAV.map(
      (n) =>
        `<li><a href="${n.slug === 'index' ? 'index.html' : `${n.slug}.html`}"${n.slug === slug || (meta.parent && n.slug === meta.parent) ? ' aria-current="page"' : ''}>${n.label}</a></li>`,
    ).join('\n            ');
    const title = fill(meta.title, vars, `${file} title`);
    const description = fill(meta.description, vars, `${file} description`);
    const pageTitle = title.includes(config.name) ? title : `${title} | ${config.name}`;
    const filled = fill(body, vars, file);
    const trail = breadcrumbTrail(slug, meta, labels);
    const graph =
      slug === '404'
        ? null
        : buildGraph({ slug, meta, config, facts, body: filled, trail, title: pageTitle, description, imageUrl });
    const html = fill(
      layout,
      {
        ...vars,
        pageTitle: esc(pageTitle),
        pageDescription: esc(description),
        canonical: slug === '404' ? vars.siteUrl : absoluteUrl(vars.siteUrl, slug),
        robots: slug === '404' ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1',
        ogType: meta.type === 'article' ? 'article' : 'website',
        ogImage: imageUrl,
        jsonld: graph ? jsonLdScript(graph) : '',
        breadcrumbs: breadcrumbHtml(trail),
        // A 404 page is served from whatever path was requested, so its relative links need a base.
        base: slug === '404' ? `<base href="${vars.siteUrl}" />\n    ` : '',
        nav,
        content: filled,
      },
      'layout',
    );
    out.set(file, html.replace(/\n{3,}/g, '\n\n'));
  }

  const assets = path.join(root, 'site-src', 'assets');
  for (const f of fs.readdirSync(assets)) out.set(`assets/${f}`, fs.readFileSync(path.join(assets, f)));
  for (const f of ['icon.svg', 'logo-animated.svg'])
    out.set(`assets/${f}`, fs.readFileSync(path.join(root, 'store', f)));
  const shots = path.join(root, 'store', 'screenshots');
  for (const f of fs.readdirSync(shots)) out.set(`assets/screenshots/${f}`, fs.readFileSync(path.join(shots, f)));

  out.set(
    'sitemap.xml',
    sitemapXml(
      PAGES.map((slug) => ({
        loc: absoluteUrl(vars.siteUrl, slug),
        lastmod: config.updated,
        changefreq: slug === 'index' ? 'weekly' : 'monthly',
        priority: slug === 'index' ? '1.0' : slug === 'privacy' || slug === 'terms' ? '0.3' : '0.8',
      })),
    ),
  );
  out.set('robots.txt', robotsTxt(vars.siteUrl));
  out.set('vercel.json', vercelConfig());
  // Tells GitHub Pages not to run the files through Jekyll (nothing here needs it).
  out.set('.nojekyll', '');
  return out;
}

function listFiles(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

/** Differences between the build and what is on disk: [] when site/ is up to date. */
export function staleFiles(outDir = path.join(root, 'site')) {
  const built = buildSite();
  const problems = [];
  for (const [rel, content] of built) {
    const target = path.join(outDir, rel);
    if (!fs.existsSync(target)) problems.push(`missing: ${rel}`);
    else if (!fs.readFileSync(target).equals(Buffer.from(content))) problems.push(`changed: ${rel}`);
  }
  for (const rel of listFiles(outDir)) if (!built.has(rel)) problems.push(`extra: ${rel}`);
  return problems;
}

function main() {
  const outDir = path.join(root, 'site');
  if (process.argv.includes('--check')) {
    const problems = staleFiles(outDir);
    if (problems.length > 0) {
      process.stderr.write(`site/ is out of date (run: npm run site):\n  ${problems.join('\n  ')}\n`);
      process.exit(1);
    }
    process.stdout.write('site/ is up to date\n');
    return;
  }
  const built = buildSite();
  fs.rmSync(outDir, { recursive: true, force: true });
  for (const [rel, content] of built) {
    const target = path.join(outDir, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  process.stdout.write(`Built ${built.size} files into site/\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
