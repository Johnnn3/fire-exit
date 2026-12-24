// After `vite build`: writes the HTML of "/" and "/proof" into dist/index.html and dist/proof/index.html, so the
// hosted copy shows its content before any JavaScript runs (faster first paint, and readable without JavaScript).
// Every word and number comes from the same components and data files as the live page; nothing is typed here.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const { render } = await import('./dist-ssr/entry-server.js');
const template = await readFile(here('./dist/index.html'), 'utf8');
const EMPTY_ROOT = '<div id="root"></div>';
if (!template.includes(EMPTY_ROOT)) throw new Error('prerender: dist/index.html has no empty #root');

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const pages = [
  { path: '/', file: './dist/index.html' },
  { path: '/proof', file: './dist/proof/index.html' },
];
for (const p of pages) {
  const { html, title } = render(p.path);
  const out = template
    .replace(/<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`)
    .replace(EMPTY_ROOT, `<div id="root" data-path="${p.path}">${html}</div>`);
  if (p.file.includes('/proof/')) await mkdir(here('./dist/proof'), { recursive: true });
  await writeFile(here(p.file), out);
  console.log(`prerendered ${p.path} -> ${p.file.replace('./', 'apps/web/')} (${Math.round(out.length / 1024)} kB)`);
}
await rm(here('./dist-ssr'), { recursive: true, force: true });
