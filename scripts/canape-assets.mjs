// Erzeugt die Vorschaubilder und grossen Texturen des Canapé-Simulators als Dateien,
// damit die Seite sie beim Start nur laden statt berechnen muss.
//
//   node scripts/canape-assets.mjs
//
// Danach nach jeder neuen Zutat, Unterlage, Platte oder jedem neuen Getränk erneut ausführen.
// Passen die Bilder nicht zur Zutatenliste, rendert die Seite sie wieder selbst (langsamer Start).
// Braucht Internet für three.js und cannon-es vom CDN. Ohne Internet: CANAPE_DEPS=<Pfad zu node_modules mit three und cannon-es>.
import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve('public');
const target = join(root, 'canapesimulator');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (path.endsWith('/')) path += 'index.html';
  let body;
  try { body = await readFile(join(root, path)); } catch { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream' });
  res.end(body);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const port = server.address().port;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 400, height: 800 } });
page.on('pageerror', (e) => console.error('Seitenfehler:', e.message));
if (process.env.CANAPE_DEPS) {
  await page.route('https://cdn.jsdelivr.net/npm/**', (route) => {
    const file = new URL(route.request().url()).pathname.replace('/npm/', '').replace(/@[\d.]+/, '');
    route.fulfill({ path: join(process.env.CANAPE_DEPS, file), contentType: 'text/javascript' });
  });
  await page.route('https://fonts.**', (route) => route.abort());
}
await page.goto(`http://127.0.0.1:${port}/canapesimulator/?thumbs=render`);
await page.waitForFunction(() => window.__canape, null, { timeout: 600000 });

const out = await page.evaluate(async () => {
  const c = window.__canape;
  const toWebp = (src) => new Promise((ok) => {
    const img = new Image();
    img.onload = () => { const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height; cv.getContext('2d').drawImage(img, 0, 0); ok(cv.toDataURL('image/webp', 0.86)); };
    img.src = src;
  });
  const files = {}, data = {};
  for (const [kind, map] of Object.entries(c.thumbs)) {
    if (typeof map === 'string') { files[kind] = `${kind}.webp`; data[`${kind}.webp`] = await toWebp(map); continue; }
    for (const [k, src] of Object.entries(map)) { const name = `${kind}-${k}.webp`; files[`${kind}:${k}`] = name; data[name] = await toWebp(src); }
  }
  const room = await import('/canapesimulator/js/room.js');
  const tex = {};
  for (const [name, make] of Object.entries(room.TEX_FILES)) tex[name] = make().toDataURL('image/jpeg', 0.9);
  return { files, data, tex, sig: c.thumbSignature() };
});

const write = (file, dataUrl) => writeFile(file, Buffer.from(dataUrl.split(',')[1], 'base64'));
await rm(join(target, 'thumbs'), { recursive: true, force: true });
await mkdir(join(target, 'thumbs'), { recursive: true });
await mkdir(join(target, 'tex'), { recursive: true });
for (const [name, url] of Object.entries(out.data)) await write(join(target, 'thumbs', name), url);
for (const [name, url] of Object.entries(out.tex)) await write(join(target, 'tex', name), url);
await writeFile(join(target, 'thumbs', 'index.json'), JSON.stringify({ v: 1, sig: out.sig, files: out.files }, null, 1) + '\n');
console.log(`${Object.keys(out.data).length} Vorschaubilder und ${Object.keys(out.tex).length} Texturen geschrieben.`);
await browser.close();
server.close();
