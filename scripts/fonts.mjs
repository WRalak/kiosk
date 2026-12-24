/**
 * Puts the Satoshi font where the apps and the console need it. Runs after "npm install"; again with "npm run fonts".
 *
 * Satoshi is free to use in apps and websites, but its licence (ITF Free Font License) forbids sharing the files
 * through a repository. So Git ignores them, and each computer gets them from Fontshare itself.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';

const SOURCE = 'https://api.fontshare.com/v2/fonts/download/satoshi';
const root = join(import.meta.dirname, '..');
const FILES = {
  ...Object.fromEntries(
    ['Regular', 'Medium', 'Bold', 'Black'].map((w) => [
      `Fonts/OTF/Satoshi-${w}.otf`,
      `packages/design-tokens/fonts/Satoshi-${w}.otf`,
    ]),
  ),
  'Fonts/WEB/fonts/Satoshi-Variable.woff2': 'apps/admin/src/fonts/Satoshi-Variable.woff2',
};

/** One file out of a zip, found through the list at the zip's end. */
function unzip(zip, ending) {
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (end < 0) throw new Error('Fontshare didn’t send a zip file');
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    const [method, size] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 20)];
    const [name, extra, note] = [28, 30, 32].map((o) => zip.readUInt16LE(at + o));
    if (zip.toString('utf8', at + 46, at + 46 + name).endsWith(ending)) {
      const local = zip.readUInt32LE(at + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + size);
      return method === 0 ? data : inflateRawSync(data);
    }
    at += 46 + name + extra + note;
  }
  throw new Error(`${ending} isn’t in Fontshare’s download`);
}

const missing = Object.entries(FILES).filter(([, to]) => !existsSync(join(root, to)));
if (missing.length)
  try {
    const res = await fetch(SOURCE, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`Fontshare answered ${res.status}`);
    const zip = Buffer.from(await res.arrayBuffer());
    const fonts = missing.map(([from, to]) => [to, unzip(zip, from)]);
    for (const [to, data] of fonts) {
      if (!['OTTO', 'wOF2'].includes(data.toString('latin1', 0, 4))) throw new Error(`${to} isn’t a font`);
      mkdirSync(dirname(join(root, to)), { recursive: true });
      writeFileSync(join(root, to), data);
    }
    console.log('Satoshi downloaded from Fontshare.');
  } catch (err) {
    // The backend works without it, so an install isn't stopped. The apps and console can't be built, and say so.
    console.error(`\nThe Satoshi font couldn't be downloaded: ${err.message}`);
    console.error('Check your internet connection, then run: npm run fonts\n');
    if (!process.argv.includes('--install')) process.exitCode = 1;
  }
else if (!process.argv.includes('--install')) console.log('Satoshi is already here.');
