// 靜態檔案伺服器：只用 Node 內建模組。
// 用法：node server.js   （環境變數 PORT 預設 8766，HOST 預設 0.0.0.0）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
};

// 只提供遊戲需要的檔案：根目錄的 index.html、style.css、PWA 的 manifest 和 service worker，以及 src/、assets/、icons/ 底下的檔案
const ALLOWED_FILES = new Set(['index.html', 'style.css', 'manifest.webmanifest', 'sw.js']);
const ALLOWED_DIRS = new Set(['src', 'assets', 'icons']);
// 每一段路徑只能是英數、底線、連字號、點，且不能以點開頭或結尾（擋掉 .git、..、~、:、\、空白、NUL）
const SAFE_SEGMENT = /^[A-Za-z0-9_-]([A-Za-z0-9_.-]*[A-Za-z0-9_-])?$/;

export function resolvePath(root, urlPath) {
  let clean;
  try {
    clean = decodeURIComponent(new URL(urlPath, 'http://localhost').pathname);
  } catch {
    return null;
  }
  const rel = clean === '/' ? 'index.html' : clean.replace(/^\/+/, '');
  const segs = rel.split('/');
  if (!segs.every(s => SAFE_SEGMENT.test(s))) return null;
  const allowed = segs.length === 1 ? ALLOWED_FILES.has(segs[0]) : ALLOWED_DIRS.has(segs[0]);
  if (!allowed) return null;
  const full = path.resolve(root, ...segs);
  if (!full.startsWith(root + path.sep)) return null;
  return full;
}

export function createServer(root = ROOT) {
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }
    const full = resolvePath(root, req.url);
    if (!full) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    fs.promises.readFile(full).then(
      data => {
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(full).toLowerCase()] ?? 'application/octet-stream',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(req.method === 'HEAD' ? undefined : data);
      },
      () => {
        res.writeHead(404);
        res.end('Not found');
      },
    );
  });
  server.on('error', err => {
    console.error(`server error: ${err.message}`);
    process.exitCode = 1;
  });
  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT ?? 8766);
  const host = process.env.HOST ?? '0.0.0.0';
  createServer().listen(port, host, () => {
    console.log(`serving ${ROOT} on http://${host}:${port}`);
  });
}
