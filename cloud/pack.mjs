// Packs the built API and web app into cloud/out: orbit-api.js, orbit-web.js and orbit-assets.json.
// Build first: `wrangler deploy --dry-run --outdir dist --minify` in cloud/api and apps/web (after `opennextjs-cloudflare build`).
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const here = import.meta.dirname, out = join(here, 'out'), assets = join(here, '../apps/web/.open-next/assets');
const types = { js: 'application/javascript', mjs: 'application/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', ico: 'image/x-icon', woff2: 'font/woff2', webmanifest: 'application/manifest+json', json: 'application/json', mp4: 'video/mp4', txt: 'text/plain' };
mkdirSync(out, { recursive: true });
cpSync(join(here, 'api/dist/worker.js'), join(out, 'orbit-api.js'));
cpSync(join(here, '../apps/web/dist/cloudflare.js'), join(out, 'orbit-web.js'));
const files = readdirSync(assets, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => {
  const full = join(f.parentPath, f.name), data = readFileSync(full);
  return { path: '/' + relative(assets, full), hash: createHash('sha256').update(full.split('.').pop()).update(data).digest('hex').slice(0, 32), size: data.length, type: types[f.name.split('.').pop()] ?? 'application/octet-stream', data: data.toString('base64') };
});
writeFileSync(join(out, 'orbit-assets.json'), JSON.stringify(files));
console.log(files.length, 'files');
