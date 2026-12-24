// Every link, route, script, test and source file the documents name must exist: npm run docs:check
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const root = join(import.meta.dirname, '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
const docs = [
  'README.md',
  ...readdirSync(join(root, 'documentation'), { recursive: true, encoding: 'utf8' }).map(
    (f) => `documentation/${f.replaceAll('\\', '/')}`,
  ),
].filter((f) => f.endsWith('.md'));
const shape = (path) => path.replace(/\{[^}]+\}|:\w+/g, '{}');
const routes = Object.keys(JSON.parse(read('apps/backend/openapi.json')).paths).map(shape);
const scripts = JSON.parse(read('package.json')).scripts;
const tests = new Set(
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.test.ts') && !f.includes('node_modules'))
    .map((f) => f.split(/[\\/]/).pop()),
);
const slug = (h) =>
  h
    .toLowerCase()
    .replace(/[`*]/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replaceAll(' ', '-');
const anchors = (f) => new Set([...read(f).matchAll(/^#+ (.+)$/gm)].map((m) => slug(m[1])));

const wrong = [];
for (const doc of docs) {
  const text = read(doc);
  const bad = (what) => wrong.push(`${doc}: ${what}`);
  for (const [, link] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?|mailto):/.test(link)) continue;
    const [path, anchor] = link.split('#');
    const file = path ? join(dirname(doc), decodeURI(path)) : doc;
    if (!existsSync(join(root, file))) bad(`no file ${link}`);
    else if (anchor && file.endsWith('.md') && !anchors(file).has(anchor)) bad(`no heading ${link}`);
  }
  for (const [, code] of text.matchAll(/`([^`\n]+)`/g)) {
    const route = code.match(/^(?:(?:GET|POST|PUT|PATCH|DELETE) )?(\/v1\/[\w/{}:-]+)(?:\?\S*)?$/)?.[1];
    if (
      route &&
      !route.startsWith('/v1/photos') &&
      !routes.some((r) => r === shape(route) || r.startsWith(`${shape(route)}/`))
    )
      bad(`no route ${code}`);
    const script = code.match(/^npm run ([\w:-]+)$/)?.[1];
    if (script && !scripts[script]) bad(`no script ${code}`);
    if (/^[\w-]+\.test\.ts$/.test(code) && !tests.has(code)) bad(`no test ${code}`);
    const file = code.match(
      /^((?:apps|packages|scripts|infrastructure)\/[\w./()[\]-]+\.\w+|(?:services|modules|models|middleware)\/[\w-]+\.ts)$/,
    )?.[1];
    if (
      file &&
      // Made on each computer, never in Git.
      !/\.(env|postgres)$/.test(file) &&
      !/\.env\./.test(file) &&
      !existsSync(join(root, file)) &&
      !existsSync(join(root, 'apps/backend/src', file))
    )
      bad(`no file ${code}`);
  }
}
if (wrong.length) {
  console.error(wrong.join('\n'));
  process.exit(1);
}
console.log(`${docs.length} documents: every link, route, script and file they name exists.`);
