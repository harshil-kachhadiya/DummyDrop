/**
 * Builds store/chrome-upload/UPLOAD.html: one self-contained page with every text and image the Chrome Web Store
 * form asks for, in the form's own order. Run: node scripts/build-upload-page.mjs (after `npm run build`, `npm run zip`
 * and `npm run store:upload`). It stops if a text is over the store's limit or an image has the wrong size.
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'store/chrome-upload';
const manifest = JSON.parse(fs.readFileSync('.output/chrome-mv3/manifest.json', 'utf8'));
const site = JSON.parse(fs.readFileSync('site-src/config.json', 'utf8')).siteUrl.replace(/\/?$/, '/');
const zip = `fillwink-${manifest.version}-chrome.zip`;
if (!fs.existsSync(path.join(OUT, zip))) throw new Error(`Missing ${OUT}/${zip}`);

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
let n = 0;
const text = (label, value, max, note = '') => {
  if (max && value.length > max) throw new Error(`${label} is ${value.length} characters; the limit is ${max}`);
  const id = `t${++n}`;
  return `<div class="item"><div class="head"><h3>${esc(label)}</h3>${max ? `<small>${value.length} of ${max} characters</small>` : ''}<button data-copy="${id}">Copy</button></div>${note ? `<p class="note">${note}</p>` : ''}<pre id="${id}">${esc(value)}</pre></div>`;
};
const pick = (label, value, note = '') =>
  `<div class="item row"><h3>${esc(label)}</h3><p><strong>${esc(value)}</strong>${note ? `<br>${note}` : ''}</p></div>`;
const image = (label, file, w, h) => {
  const buf = fs.readFileSync(path.join(OUT, file));
  const size = [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (size[0] !== w || size[1] !== h) throw new Error(`${file} is ${size.join('x')}, expected ${w}x${h}`);
  const src = `data:image/png;base64,${buf.toString('base64')}`;
  return `<figure><img src="${src}" width="${w}" height="${h}" alt="${esc(label)}"><figcaption><span><strong>${esc(label)}</strong><br>${file}<br>${w} x ${h}</span><a class="btn" download="${file}" href="${src}">Download</a></figcaption></figure>`;
};

const PERMISSIONS = {
  activeTab:
    'Gives temporary access to the current tab, only when the user clicks the toolbar icon or presses a FillWink keyboard shortcut there. It lets the extension read the form fields on that page and fill the ones the user chose. Other pages are not accessed, unless the user has approved that site.',
  scripting:
    'Runs the field scanner and filler, which are bundled in the extension, in the active tab and its frames when the user opens FillWink or uses a shortcut. The extension declares no content scripts that run on every page.',
  storage:
    "Saves the user's settings, saved values, profiles, own field types, remembered field types and window position on the device with chrome.storage.local. Nothing is sent anywhere.",
  sidePanel:
    'An optional setting keeps FillWink open in the browser side panel instead of the popup, so it stays visible while the user works on the page. It gives no access to any website.',
};
for (const p of manifest.permissions) if (!PERMISSIONS[p]) throw new Error(`No justification written for "${p}"`);

const body = `
<header><h1>FillWink ${manifest.version}: Chrome Web Store upload</h1>
<p>Work from top to bottom. The sections follow the tabs of the <a href="https://chrome.google.com/webstore/devconsole">Developer Dashboard</a>.</p></header>

<section><h2>Before you start</h2><ol class="plain">
<li><strong>Update the website first.</strong> Put the contents of the project's <code>site</code> folder online, so the privacy policy names FillWink when the reviewer opens it.</li>
<li><strong>Update the item you already have.</strong> Open your current listing in the dashboard. Don't create a new item, or your existing users won't get this version.</li>
</ol></section>

<section><h2>1. Package</h2>
<div class="item"><div class="head"><h3>Upload new package</h3><a class="btn" href="${zip}" download>Get the ZIP</a></div>
<p class="note">Choose <code>${zip}</code>, which is in the same folder as this page. Don't unzip it.</p></div>
${text('Name', manifest.name, 75, 'Read from the ZIP. Nothing to paste; check that it matches.')}
${text('Summary', manifest.description, 132, 'Read from the ZIP. Nothing to paste; check that it matches.')}</section>

<section><h2>2. Store listing</h2>
${text('Description', fs.readFileSync('store/upload-text/description.txt', 'utf8').replace(/\r\n/g, '\n').trim(), 16000)}
${pick('Category', 'Developer Tools')}
${pick('Language', 'English')}
<h3 class="group">Store icon</h3><div class="images small">${image('Store icon', 'store-icon-128x128.png', 128, 128)}</div>
<h3 class="group">Screenshots, in this order</h3><div class="images">
${image('1. Fill any form in one click', 'screenshot-1-fill-any-form.png', 1280, 800)}
${image('2. You choose what gets filled', 'screenshot-2-choose-fields.png', 1280, 800)}
${image('3. 100 kinds of data', 'screenshot-3-valid-data.png', 1280, 800)}
${image('4. Keyboard shortcuts', 'screenshot-4-shortcuts.png', 1280, 800)}
${image('5. Private and safe', 'screenshot-5-private-and-safe.png', 1280, 800)}</div>
<h3 class="group">Promo tiles</h3><div class="images">
${image('Small promo tile', 'small-promo-tile-440x280.png', 440, 280)}
${image('Marquee promo tile', 'marquee-promo-tile-1400x560.png', 1400, 560)}</div>
${pick('Promo video', 'Leave empty', 'The old video still shows the previous name and logo.')}
${text('Homepage URL', site)}
${text('Support URL', `${site}support.html`)}
${pick('Mature content', 'No')}</section>

<section><h2>3. Privacy</h2>
${text('Single purpose description', 'FillWink fills the web form fields that the user chooses with realistic, made-up test data or the user’s own saved values, for testing forms and signing up.', 1000)}
${manifest.permissions.map((p) => text(`${p} justification`, PERMISSIONS[p], 1000)).join('\n')}
${text('Host permission justification', 'No website access is requested at install. Access is optional and requested for one website at a time, only when the user clicks for it: "Keep active on this site", so FillWink works there without clicking its icon each time, or "Allow access" for a named frame from another website, such as an embedded payment form, which activeTab cannot reach. The browser asks the user to approve each one, and each can be removed in the settings.', 1000)}
${pick('Are you using remote code?', 'No, I am not using remote code')}
${pick('Data usage: what user data do you collect?', 'Leave every box unticked', 'Settings, profiles and recorded values stay on the user’s device and are never sent anywhere.')}
${pick('Data usage: the three statements', 'Tick all three', 'Data is not sold or shared, not used for anything unrelated, and not used for lending. Tick them only if you agree they are true for you.')}
${text('Privacy policy URL', `${site}privacy.html`)}</section>

<section><h2>4. Distribution</h2>
${pick('Payments', 'Free of charge')}
${pick('Visibility', 'Public')}
${pick('Regions', 'All regions')}</section>

<section><h2>5. Test instructions</h2>
${pick('Username and password', 'Leave empty', 'FillWink has no account.')}
${text('Additional instructions', `No account is needed. Open ${site}practice.html, click the FillWink icon, then press "Fill all". The form is filled with made-up data. "Undo last fill" restores it. Alt+Z fills only the field with the cursor and Alt+A fills the whole form.`, 500)}</section>

<section><h2>6. Submit</h2><p>Press <strong>Save draft</strong>, check the preview, then <strong>Submit for review</strong>.</p></section>`;

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>FillWink: Chrome Web Store upload</title><style>
:root{color-scheme:light dark;--bg:#f6f7fc;--card:#fff;--ink:#171a35;--soft:#5a6080;--line:#dfe3f2;--blue:#3d45e0;--btn:#fff}
@media(prefers-color-scheme:dark){:root{--bg:#12142a;--card:#1b1e3b;--ink:#eceefb;--soft:#a9afcf;--line:#31365f;--blue:#a9b4ff;--btn:#12142a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 'Segoe UI',system-ui,sans-serif}
header,section{max-width:1000px;margin:0 auto;padding:0 24px}header{padding-top:48px}h1{font-size:32px;line-height:1.2;letter-spacing:-.02em;margin:0 0 8px;text-wrap:balance}
section{margin-top:44px}section:last-child{padding-bottom:80px}h2{font-size:23px;letter-spacing:-.01em;margin:0 0 14px}h3{font-size:16px;margin:0}h3.group{margin:28px 0 12px}
a{color:var(--blue)}.item{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 18px;margin-bottom:12px}
.head{display:flex;align-items:center;gap:14px;flex-wrap:wrap}.head small{color:var(--soft)}.head button,.head .btn{margin-left:auto}
.row{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);gap:18px}.row p{margin:0}.note{color:var(--soft);margin:6px 0 0}
pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;margin:12px 0 0;padding-top:12px;border-top:1px solid var(--line);max-height:420px;overflow:auto}
button,.btn{font:600 14px/1 'Segoe UI',system-ui,sans-serif;background:var(--blue);color:var(--btn);border:0;border-radius:8px;padding:10px 14px;min-width:84px;text-align:center;cursor:pointer;text-decoration:none;white-space:nowrap}
button:focus-visible,.btn:focus-visible{outline:3px solid #16bfa3;outline-offset:2px}
.images{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:18px;margin-bottom:12px}.images.small{grid-template-columns:minmax(0,420px)}
figure{margin:0;background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden;display:flex;flex-direction:column}figure img{display:block;max-width:100%;height:auto;margin:auto}.small img{margin:18px}
figcaption{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:12px 16px;border-top:1px solid var(--line);font-size:14px;overflow-wrap:anywhere}
.plain{padding-left:22px;margin:0}.plain li{margin-bottom:8px}
@media(max-width:600px){.row{grid-template-columns:1fr;gap:6px}}
</style></head><body>${body}<script>
document.addEventListener('click',async(e)=>{const b=e.target.closest('[data-copy]');if(!b)return;const el=document.getElementById(b.dataset.copy);
let ok=true;try{await navigator.clipboard.writeText(el.textContent)}catch{const r=document.createRange();r.selectNodeContents(el);const s=getSelection();s.removeAllRanges();s.addRange(r);ok=document.execCommand('copy')}
b.textContent=ok?'Copied':'Press Ctrl+C';setTimeout(()=>b.textContent='Copy',1800)});
</script></body></html>`;
fs.writeFileSync(path.join(OUT, 'UPLOAD.html'), html);
process.stdout.write(`wrote ${OUT}/UPLOAD.html (${Math.round(html.length / 1024)} KB)\n`);
