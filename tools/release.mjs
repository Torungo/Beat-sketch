// Stamps sw.js with the file list and a version made from the contents of every file.
// Run `node tools/release.mjs` before committing. `--check` only reports whether sw.js is current.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const root = new URL('../', import.meta.url);
const list = d => readdirSync(new URL(d, root)).filter(f => !f.startsWith('.')).sort().map(f => d + f);
const files = ['index.html', 'style.css', 'manifest.webmanifest', ...list('js/'), ...list('icons/'), ...list('skins/'), ...['acoustic', 'latin'].flatMap(k => list(`sounds/${k}/`)).filter(f => f.endsWith('.wav'))];
const sw = readFileSync(new URL('sw.js', root), 'utf8');
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(readFileSync(new URL(f, root)));
hash.update(sw.split('\n').filter(l => !/^const (VERSION|FILES) =/.test(l)).join('\n'));
const next = sw
  .replace(/^const VERSION = .*$/m, `const VERSION = '${hash.digest('hex').slice(0, 10)}';`)
  .replace(/^const FILES = .*$/m, `const FILES = ${JSON.stringify(['./', ...files.slice(1)])};`);
if (process.argv.includes('--check')) { if (next !== sw) { console.error('sw.js is out of date: run node tools/release.mjs'); process.exit(1); } console.log('sw.js is current'); }
else { writeFileSync(new URL('sw.js', root), next); console.log(next.match(/VERSION = '(.*)'/)[1], files.length + 1, 'files'); }
