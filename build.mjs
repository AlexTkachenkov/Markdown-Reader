// Writes markdown-reader.html: the whole reader in one file, for people who would rather keep their own copy.
//   node build.mjs           after every change to index.html, style.css, app.js or vendor/
//   node build.mjs --check   says whether the file is up to date
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const at = (path) => new URL(path, import.meta.url);
const read = (path) => readFileSync(at(path), 'utf8').replaceAll('\r\n', '\n');
const hash = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
function swap(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`index.html changed, cannot find: ${from}`);
  return text.replace(from, () => to);
}

const names = ['vendor/marked.umd.js', 'vendor/purify.min.js', 'vendor/fonts.js', 'pdf.js', 'app.js'];
// A script inside a page ends at the first closing tag, also one inside a text, and "<!--" can hide that tag.
const scripts = names.map((name) => `\n${read(name).trim().replace(/<\/(script)/gi, '<\\/$1').replaceAll('<!--', '<\\!--')}\n`);
const style = `\n${read('style.css').trim()}\n`;
const licenses = ['marked', 'dompurify', 'noto'].map((name) => `${name}\n\n${read(`vendor/${name}.LICENSE.txt`).trim()}`).join('\n\n\n').replaceAll('-->', '-- >');

let page = read('index.html');
// Only the code that is in the file may run, and nothing may be loaded from or sent to anywhere.
page = page.replace(/(http-equiv="Content-Security-Policy" content=")[^"]*/, (_, start) =>
  `${start}default-src 'none'; script-src ${scripts.map(hash).join(' ')}; style-src ${hash(style)}; img-src data:; base-uri 'none'; form-action 'none'`);
page = swap(page, '<link rel="stylesheet" href="style.css">\n', `<style>${style}</style>\n`);
page = swap(page, '<link rel="apple-touch-icon" href="apple-touch-icon.png">\n', '');
for (const name of names) page = swap(page, `<script src="${name}" defer></script>\n`, '');
page = page.replace(/ *<!--site-->[\s\S]*?<!--\/site-->\n/, () => '  <p>This is the standalone version. It never uses the network.</p>\n');
page = swap(page, '</body>', `${scripts.map((text) => `<script>${text}</script>`).join('\n')}\n</body>`);
page = `${page.trimEnd()}\n<!--\nMarkdown Reader: https://github.com/AlexTkachenkov/Markdown-Reader\n\n${read('LICENSE').trim()}\n\n\nIncludes two libraries and the Noto fonts under these licenses:\n\n${licenses}\n-->\n`;

const out = at('markdown-reader.html');
if (process.argv.includes('--check')) {
  let now = '';
  try { now = readFileSync(out, 'utf8'); } catch { /* not made yet */ }
  if (now !== page) { console.error('markdown-reader.html is out of date: run node build.mjs'); process.exit(1); }
  console.log('markdown-reader.html is up to date');
} else {
  writeFileSync(out, page);
  console.log(`markdown-reader.html ${(page.length / 1024).toFixed(0)} KB`);
}
