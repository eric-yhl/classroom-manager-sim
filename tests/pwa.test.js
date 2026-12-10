// PWA：manifest、圖示、service worker、index.html 的連結都用相對路徑（GitHub Pages 子路徑），檔案都在，伺服器也提供得到
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, resolvePath } from '../server.js';
import { encodePng } from '../tools/make-icons.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const manifest = JSON.parse(read('manifest.webmanifest'));
const relative = u => typeof u === 'string' && !u.startsWith('/') && !/^[a-z]+:/i.test(u);

// PNG 的寬高（IHDR）
function pngSize(file) {
  const b = fs.readFileSync(path.join(ROOT, file));
  assert.deepEqual([...b.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${file} is a PNG`);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

test('manifest: names, display, colors, relative start_url/scope', () => {
  assert.equal(manifest.name, '教室長生存模擬器');
  assert.equal(manifest.short_name, '教室長');
  assert.ok(['fullscreen', 'standalone'].includes(manifest.display));
  assert.equal(manifest.orientation, 'any');
  assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
  assert.match(read('index.html'), new RegExp(`<meta name="theme-color" content="${manifest.theme_color}">`), 'theme color matches the page');
  for (const k of ['start_url', 'scope', 'id']) assert.ok(relative(manifest[k]), `${k} must be relative for the /classroom-manager-sim/ subpath`);
});

test('manifest icons: 192 and 512 PNGs (plus maskable) exist with the declared sizes', () => {
  const sizes = new Set();
  for (const icon of manifest.icons) {
    assert.ok(relative(icon.src), icon.src);
    const [w, h] = pngSize(icon.src);
    assert.equal(`${w}x${h}`, icon.sizes, icon.src);
    sizes.add(icon.sizes);
  }
  assert.ok(sizes.has('192x192') && sizes.has('512x512'));
  assert.ok(manifest.icons.some(i => i.purpose === 'maskable'));
  assert.deepEqual(pngSize('icons/apple-touch-icon.png'), [180, 180]);
});

test('index.html links the manifest, icons and iOS meta tags with relative paths', () => {
  const html = read('index.html');
  for (const [rel, href] of [['manifest', 'manifest.webmanifest'], ['apple-touch-icon', 'icons/apple-touch-icon.png']]) {
    assert.ok(html.includes(`rel="${rel}"`) && html.includes(`href="${href}"`), rel);
    assert.ok(fs.existsSync(path.join(ROOT, href)), href);
  }
  assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/);
  assert.ok(!/(href|src)="\//.test(html), 'no absolute paths in index.html');
});

test('service worker: versioned cache, relative precache list, network-first', () => {
  const sw = read('sw.js');
  assert.match(sw, /const VERSION = '[^']+';/);
  const core = /const CORE = \[([^\]]*)\]/.exec(sw)[1].match(/'([^']*)'/g).map(s => s.slice(1, -1));
  assert.ok(core.length >= 3);
  for (const f of core) {
    assert.ok(relative(f), f);
    if (f !== './') assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  }
  assert.match(sw, /skipWaiting\(\)/);
  assert.match(sw, /clients\.claim\(\)/);
  assert.match(sw, /cache: 'no-cache'/, 'asks the server for fresh files first');
  // main.js 只在 https（不是本機）或 ?sw 時註冊，路徑是相對的
  const main = read('src/main.js');
  assert.match(main, /serviceWorker\.register\('sw\.js'\)/);
  assert.match(main, /location\.protocol === 'https:' && !local/);
});

test('dev server serves the PWA files with the right types', async () => {
  for (const f of ['manifest.webmanifest', 'sw.js', 'icons/icon-192.png']) assert.ok(resolvePath(ROOT, `/${f}`), f);
  assert.equal(resolvePath(ROOT, '/tools/make-icons.mjs'), null);
  const server = createServer(ROOT);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    const m = await fetch(`http://127.0.0.1:${port}/manifest.webmanifest`);
    assert.equal(m.status, 200);
    assert.match(m.headers.get('content-type'), /application\/manifest\+json/);
    const sw = await fetch(`http://127.0.0.1:${port}/sw.js`);
    assert.match(sw.headers.get('content-type'), /text\/javascript/);
    const png = await fetch(`http://127.0.0.1:${port}/icons/icon-512.png`);
    assert.equal(png.headers.get('content-type'), 'image/png');
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('icon tool: encodePng writes a valid PNG header', () => {
  const b = encodePng(Buffer.alloc(2 * 3 * 4, 255), 2, 3);
  assert.equal(b.toString('latin1', 1, 4), 'PNG');
  assert.equal(b.readUInt32BE(16), 2);
  assert.equal(b.readUInt32BE(20), 3);
});
