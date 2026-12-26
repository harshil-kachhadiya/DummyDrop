// Lists the English strings FillWink's screens show, so each can be given a translation.
//   node scripts/i18n-keys.mjs          -> keys that have no Hindi entry yet
//   node scripts/i18n-keys.mjs --all    -> every key
import fs from 'node:fs';
import path from 'node:path';

const SRC = ['src/popup', 'src/options', 'src/ui', 'src/floating', 'src/entrypoints'];
const CORE = [
  'src/core/messaging/url.ts',
  'src/core/app/otp.ts',
  'src/core/app/siteAccess.ts',
  'src/core/app/orchestrate.ts',
  'src/core/fill/choices.ts',
  'src/core/fill/plan.ts',
  'src/core/fill/engine.ts',
  'src/core/generators/qa.ts',
  'src/core/generators/produce.ts',
  'src/core/generators/customValues.ts',
  'src/core/messaging/tab.ts',
  'src/core/fieldTypes.ts',
  'src/core/generators/locales.ts',
  'src/popup/useTabSession.ts',
];
const BS = String.fromCharCode(92);
const keys = new Map();
const add = (k, f) => {
  const text = k
    .split(BS + "'")
    .join("'")
    .split(BS + '"')
    .join('"')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length > 1) keys.set(text, f);
};
const STR = String.raw`(['"` + '`' + String.raw`])((?:\\.|(?!\1)[^\\])*)\1`;
function scan(file, deep) {
  const t = fs.readFileSync(file, 'utf8');
  for (const m of t.matchAll(new RegExp(String.raw`\b(?:t|tr)\(\s*` + STR, 'gs'))) add(m[2], file);
  if (deep) {
    for (const m of t.matchAll(new RegExp(String.raw`\b(?:title|description|label|hint)=\{?` + STR, 'gs')))
      add(m[2], file);
    // Reasons a field was skipped: fail('...'), skip(id, '...').
    for (const m of t.matchAll(new RegExp(String.raw`\b(?:fail|skip)\((?:[\w.]+,\s*)?` + STR, 'g')))
      if (!m[2].includes('${')) add(m[2], file);
    for (const m of t.matchAll(new RegExp(String.raw`label:\s*` + STR, 'g'))) add(m[2], file);
    for (const m of t.matchAll(new RegExp(String.raw`(?:return|setError\(|setClassError\(|\?|:|=)\s*` + STR, 'g'))) {
      if (/^[A-Z][^'"]{12,}$/.test(m[2]) && !/[{}<>]/.test(m[2]) && !m[2].includes('${')) add(m[2], file);
    }
  }
}
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.tsx?$/.test(e.name)) scan(p, true);
  }
}
for (const d of SRC) walk(d);
for (const f of CORE) if (fs.existsSync(f)) scan(f, true);

export const collectKeys = () => keys;

if (process.argv[1] && process.argv[1].endsWith('i18n-keys.mjs')) {
  const hiSrc = fs.readFileSync('src/i18n/hi.ts', 'utf8');
  const all = process.argv.includes('--all');
  for (const [k, f] of [...keys].sort()) {
    const has =
      hiSrc.includes(JSON.stringify(k)) ||
      hiSrc.includes("'" + k + "'") ||
      hiSrc.includes(`\n  ${k}: `) ||
      hiSrc.includes(`\r\n  ${k}: `);
    if (all || !has) console.log(f.split(BS).join('/') + '	' + k);
  }
}
