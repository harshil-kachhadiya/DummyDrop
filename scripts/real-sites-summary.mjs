/**
 * Reads test-results/real-sites-report.json (from tests/e2e/real-sites.manual.ts) and prints what needs a look:
 * sites that could not be scanned, fields DummyDrop could not place, fields whose wording says one thing and whose
 * detected type says another, values the browser rejected, and skipped fields.
 *
 *   node scripts/real-sites-summary.mjs [path-to-report.json]
 */
import fs from 'node:fs';

const file = process.argv[2] ?? 'test-results/real-sites-report.json';
const report = JSON.parse(fs.readFileSync(file, 'utf8'));

/** wording -> the type name DummyDrop shows for it */
const EXPECT = [
  [/\be-?mail\b/i, 'Email'],
  [/\b(first|given|fore)\s*name\b|\bfname\b/i, 'First name'],
  [/\b(last|sur|family)\s*name\b|\blname\b/i, 'Last name'],
  [/\b(phone|mobile|cell|telephone|contact number)\b/i, 'Phone'],
  [/\b(zip|postal|post\s*code|pincode|pin code)\b/i, 'Pincode / ZIP'],
  [/\bcity\b|\btown\b/i, 'City'],
  [/\bstate\b|\bprovince\b/i, 'State'],
  [/\bcountry\b/i, 'Country'],
  [/\bcompany\b|\borgani[sz]ation\b/i, 'Company'],
  [/\bpassword\b/i, 'Password'],
  [/\buser\s*name\b/i, 'Username'],
  [/\bdate of birth\b|\bdob\b|\bbirth\s*date\b/i, 'Date of birth'],
  [/\bwebsite\b|\burl\b/i, 'Website URL'],
  [/\bcard number\b|\bcredit card\b/i, 'Card number'],
  [/\bcvv\b|\bcvc\b|security code/i, 'CVV'],
];

const sites = { ok: [], blocked: [], 'no-fields': [], error: [] };
for (const s of report) sites[s.status].push(s);

const flags = { miss: [], mismatch: [], invalid: [], skipped: [], badShape: [] };
for (const s of sites.ok) {
  for (const r of s.rows) {
    const words = r.label;
    if (r.type === '(unsure)' && !/^(unlabeled|text input|textarea)/i.test(words)) {
      flags.miss.push(`${s.name}: "${words}" (${r.confidence.replace('Detection: ', '')})`);
    }
    for (const [re, want] of EXPECT) {
      if (re.test(words) && r.type !== '(unsure)' && r.type !== want && r.type !== 'auto') {
        flags.mismatch.push(`${s.name}: "${words}" detected as ${r.type}, wording suggests ${want}`);
        break;
      }
    }
    if (/^Skipped/i.test(r.outcome)) flags.skipped.push(`${s.name}: "${words}" ${r.outcome}`);
  }
  for (const f of s.fields) {
    if (!f.valid) flags.invalid.push(`${s.name}: "${f.label || f.name || f.id}" (${f.inputType}) = "${f.value}"`);
    const w = `${f.label} ${f.name} ${f.id}`;
    if (/e-?mail/i.test(w) && f.inputType !== 'checkbox' && f.value && !f.value.includes('@')) {
      flags.badShape.push(`${s.name}: email-like field "${f.label || f.name}" holds "${f.value}"`);
    }
    if (
      /phone|mobile/i.test(w) &&
      f.inputType !== 'checkbox' &&
      f.value &&
      !/\d{6,}/.test(f.value.replace(/\D/g, '') + '000000')
    ) {
      flags.badShape.push(`${s.name}: phone-like field "${f.label || f.name}" holds "${f.value}"`);
    }
  }
}

const out = (title, list) => {
  console.log(`\n== ${title} (${list.length})`);
  for (const l of list) console.log('  ' + l);
};
console.log(
  `Sites: ${report.length} | ok ${sites.ok.length} | blocked ${sites.blocked.length} | no fields ${sites['no-fields'].length} | error ${sites.error.length}`,
);
const rows = sites.ok.reduce((n, s) => n + s.rows.length, 0);
const known = sites.ok.reduce((n, s) => n + s.rows.filter((r) => r.type !== '(unsure)').length, 0);
console.log(`Fields scanned: ${rows} | recognised: ${known} | unsure: ${rows - known}`);
console.log(`Form POSTs blocked: ${report.reduce((n, s) => n + s.postsBlocked, 0)}`);
out(
  'Not scanned (blocked)',
  sites.blocked.map((s) => `${s.name}: ${s.note}`),
);
out(
  'No fields found',
  sites['no-fields'].map((s) => `${s.name}: ${s.note}`),
);
out(
  'Errors',
  sites.error.map((s) => `${s.name}: ${s.note}`),
);
out('Could not place (check the label)', flags.miss);
out('Wording and detected type disagree', flags.mismatch);
out('Browser rejected the filled value', flags.invalid);
out('Value looks wrong for its field', flags.badShape);
out('Skipped', flags.skipped);
