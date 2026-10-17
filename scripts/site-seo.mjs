/**
 * Search-engine and social metadata for the website: structured data (JSON-LD), breadcrumbs, robots.txt and the
 * sitemap. Everything here is derived from the pages and the extension source, and never states anything the
 * site itself does not show (no ratings, no reviews, no prices other than "free").
 */

export const absoluteUrl = (siteUrl, slug) => `${siteUrl}${slug === 'index' ? '' : `${slug}.html`}`;

/** Visible text of an HTML fragment (for FAQ answers in structured data). */
export function htmlToText(html) {
  return html
    .replace(/<span class="anchor"[^>]*><\/span>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The question/answer pairs of a page's FAQ, read from the very markup visitors see. */
export function faqFrom(body) {
  const re = /<details>\s*<summary>([\s\S]*?)<\/summary>\s*<div class="answer">([\s\S]*?)<\/div>\s*<\/details>/g;
  return [...body.matchAll(re)].map((m) => ({ question: htmlToText(m[1]), answer: htmlToText(m[2]) }));
}

/** Home > (parent) > page. */
export function breadcrumbTrail(slug, meta, labels) {
  if (slug === 'index' || slug === '404') return [];
  const trail = [['Home', 'index']];
  if (meta.parent) trail.push([labels[meta.parent] ?? meta.parent, meta.parent]);
  trail.push([meta.crumb ?? labels[slug] ?? meta.title, slug]);
  return trail;
}

export function breadcrumbHtml(trail) {
  if (trail.length === 0) return '';
  const items = trail
    .map(([label, slug], i) =>
      i === trail.length - 1
        ? `<li aria-current="page">${label}</li>`
        : `<li><a href="${slug === 'index' ? 'index.html' : `${slug}.html`}">${label}</a></li>`,
    )
    .join('');
  return `<nav class="crumbs wrap" aria-label="Breadcrumb"><ol>${items}</ol></nav>`;
}

/** A <script type="application/ld+json"> block. "<" is escaped so the data can never close the tag. */
export function jsonLdScript(graph) {
  const json = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2).replace(/</g, '\\u003c');
  return `<script type="application/ld+json">\n${json}\n</script>`;
}

const FEATURES = [
  'Scans a page, including iframes, open shadow DOM and late-loading forms',
  'Fills only the fields you tick; never submits a form',
  'Detects field types from labels, names, placeholders and nearby text, in English and common Hinglish',
  'Generates realistic data that respects maxlength, minlength, pattern, min, max, step and required',
  'Undo restores the exact previous values',
  'Your own saved values, named profiles and field types of your own',
  'Current date, current time, random time and dates written in each field’s own format',
  'Test card numbers only, with a one-time warning; sign-in and banking fields are not filled unless ticked',
  'Works offline: no account, no analytics, no network calls',
];

/** The structured data for one page. */
export function buildGraph({ slug, meta, config, facts, body, trail, title, description, imageUrl }) {
  const site = config.siteUrl;
  const url = absoluteUrl(site, slug);
  const publisherId = `${site}#publisher`;
  const websiteId = `${site}#website`;
  const graph = [
    { '@type': 'Person', '@id': publisherId, name: config.publisher, url: site },
    {
      '@type': 'WebSite',
      '@id': websiteId,
      url: site,
      name: config.name,
      description: 'Free browser extension that fills only the form fields you choose with realistic dummy data.',
      inLanguage: 'en',
      publisher: { '@id': publisherId },
    },
  ];

  if (slug === 'index') {
    graph.push({
      '@type': 'SoftwareApplication',
      '@id': `${site}#app`,
      name: config.name,
      url: site,
      description,
      applicationCategory: 'DeveloperApplication',
      applicationSubCategory: 'Browser extension',
      operatingSystem: 'Windows, macOS, Linux, ChromeOS',
      browserRequirements:
        'Requires a Chromium-based browser with Manifest V3 extension support: Chrome, Edge or Brave',
      softwareVersion: facts.version,
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD', availability: 'https://schema.org/InStock' },
      featureList: FEATURES,
      screenshot: [
        `${site}assets/screenshots/01-choose-fields.png`,
        `${site}assets/screenshots/02-filled.png`,
        `${site}assets/screenshots/06-floating-window.png`,
      ],
      image: imageUrl,
      author: { '@id': publisherId },
      publisher: { '@id': publisherId },
      ...(config.storeUrl ? { downloadUrl: config.storeUrl, installUrl: config.storeUrl } : {}),
    });
    graph.push({
      '@type': 'WebPage',
      '@id': `${url}#webpage`,
      url,
      name: title,
      description,
      isPartOf: { '@id': websiteId },
      about: { '@id': `${site}#app` },
      inLanguage: 'en',
      dateModified: config.updated,
    });
    return graph;
  }

  const base = {
    '@id': `${url}#webpage`,
    url,
    name: title,
    description,
    isPartOf: { '@id': websiteId },
    inLanguage: 'en',
    dateModified: config.updated,
  };
  if (meta.type === 'article') {
    graph.push({
      '@type': 'Article',
      ...base,
      headline: meta.headline ?? title,
      image: [imageUrl],
      datePublished: config.published ?? config.updated,
      author: { '@id': publisherId },
      publisher: { '@id': publisherId },
      mainEntityOfPage: url,
      about: { '@id': `${site}#app` },
    });
  } else if (meta.type === 'faq') {
    graph.push({ '@type': 'WebPage', ...base });
    const faq = faqFrom(body);
    if (faq.length > 0) {
      graph.push({
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        url,
        mainEntity: faq.map((f) => ({
          '@type': 'Question',
          name: f.question,
          acceptedAnswer: { '@type': 'Answer', text: f.answer },
        })),
      });
    }
  } else {
    graph.push({ '@type': 'WebPage', ...base });
  }
  if (trail.length > 0) {
    graph.push({
      '@type': 'BreadcrumbList',
      '@id': `${url}#breadcrumb`,
      itemListElement: trail.map(([label, s], i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: label,
        item: absoluteUrl(site, s),
      })),
    });
  }
  return graph;
}

export const robotsTxt = (siteUrl) => `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}sitemap.xml\n`;

export function sitemapXml(entries) {
  const urls = entries
    .map(
      (e) =>
        `  <url>\n    <loc>${e.loc}</loc>\n    <lastmod>${e.lastmod}</lastmod>\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** Hosting hints for Vercel: safe defaults and long caching for files that never change under the same name. */
export const vercelConfig = () =>
  JSON.stringify(
    {
      headers: [
        {
          source: '/(.*)',
          headers: [
            { key: 'X-Content-Type-Options', value: 'nosniff' },
            { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
            { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
            { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()' },
          ],
        },
        {
          source: '/assets/(.*)',
          headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' }],
        },
      ],
    },
    null,
    2,
  ) + '\n';
