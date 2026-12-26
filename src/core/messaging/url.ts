export type PageStatus =
  { ok: true } | { ok: false; kind: 'restricted' | 'pdf' | 'file' | 'none'; title: string; message: string };

const RESTRICTED_SCHEMES = new Set([
  'chrome:',
  'chrome-extension:',
  'chrome-search:',
  'chrome-untrusted:',
  'edge:',
  'brave:',
  'about:',
  'devtools:',
  'view-source:',
  'data:',
  'blob:',
  'chrome-error:',
]);

const STORE_HOSTS = [
  /^chromewebstore\.google\.com$/,
  /^chrome\.google\.com$/, // only /webstore, checked below
  /^microsoftedge\.microsoft\.com$/,
];

/**
 * Decide whether the extension can run on a tab's URL, with a friendly explanation if not. `fileAccess`: the user
 * turned on "Allow access to file URLs" for the extension.
 */
export function classifyUrl(url: string | undefined, fileAccess = false): PageStatus {
  if (!url) {
    return {
      ok: false,
      kind: 'none',
      title: 'No page to scan',
      message: 'Open a web page in this tab, then try again.',
    };
  }
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return {
      ok: false,
      kind: 'restricted',
      title: "Can't scan this page",
      message: 'This address is not a regular web page.',
    };
  }
  if (u.protocol === 'file:' && !fileAccess) {
    return {
      ok: false,
      kind: 'file',
      title: 'Local files need extra access',
      message: 'To use FillWink on a local file, turn on "Allow access to file URLs" in the extension\'s details page.',
    };
  }
  const isStore =
    STORE_HOSTS.some((re) => re.test(u.hostname)) &&
    (u.hostname !== 'chrome.google.com' || u.pathname.startsWith('/webstore')) &&
    (u.hostname !== 'microsoftedge.microsoft.com' || u.pathname.startsWith('/addons'));
  if (RESTRICTED_SCHEMES.has(u.protocol) || isStore) {
    return {
      ok: false,
      kind: 'restricted',
      title: "Browsers don't allow extensions here",
      message: 'Chrome blocks extensions on its own pages and the web store. Open a normal website to use FillWink.',
    };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:' && u.protocol !== 'file:') {
    return {
      ok: false,
      kind: 'restricted',
      title: "Can't scan this page",
      message: 'FillWink works on http and https pages.',
    };
  }
  if (u.pathname.toLowerCase().endsWith('.pdf')) {
    return {
      ok: false,
      kind: 'pdf',
      title: "PDFs can't be filled",
      message:
        "The browser's PDF viewer doesn't let extensions interact with its form fields. Open a web form instead.",
    };
  }
  return { ok: true };
}
