// Joins src/ into one self-contained index.html: the same file runs online and offline.
// Usage: node scripts/build.mjs          write index.html
//        node scripts/build.mjs --check  fail if index.html is out of date
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const target = new URL('../index.html', import.meta.url);

export function styles() {
  const font = readFileSync(new URL('../src/font/archivo.woff2', import.meta.url)).toString('base64');
  return `@font-face{font-family:Archivo;font-weight:100 900;font-display:swap;src:url(data:font/woff2;base64,${font}) format("woff2")}\n${src('style.css')}`;
}
function script() {
  const out = ['const M={};'];
  for (const name of ['parse', 'importers', 'engine', 'report', 'diagnostics', 'sample', 'app']) {
    const names = [];
    const body = src(`${name}.js`)
      .replace(/^import \{([^}]+)\} from '\.\/(\w+)\.js';$/gm, (_, list, from) => `const {${list}}=M.${from};`)
      .replace(/^export (async )?(function|const) (\w+)/gm, (_, a = '', kind, id) => { names.push(id); return `${a || ''}${kind} ${id}`; });
    if (/^(import|export) /m.test(body)) throw new Error(`${name}.js uses an import or export form the build does not handle`);
    out.push(`M.${name}=(()=>{\n${body}\nreturn {${names.join(',')}};})();`);
  }
  return out.join('\n').replace(/<\/script/gi, '<\\/script');
}
export function build() {
  const js = script(), hash = `sha256-${createHash('sha256').update(js).digest('base64')}`;
  return src('page.html').replace('__SCRIPT_HASH__', () => hash).replace('__STYLE__', () => styles()).replace('__SCRIPT__', () => js);
}
if (process.argv[1]?.endsWith('build.mjs')) {
  const page = build();
  if (process.argv.includes('--check')) {
    if (readFileSync(target, 'utf8').replace(/\r\n/g, '\n') !== page) { console.error('index.html is out of date. Run: node scripts/build.mjs'); process.exit(1); }
    console.log('index.html is up to date');
  } else { writeFileSync(target, page); console.log(`index.html written, ${Math.round(page.length / 1024)} KB`); }
}
