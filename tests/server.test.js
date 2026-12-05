import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvePath, createServer } from '../server.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('"/" resolves to index.html', () => {
  assert.equal(resolvePath(ROOT, '/'), path.join(ROOT, 'index.html'));
});

test('normal paths resolve inside root, query string ignored', () => {
  assert.equal(resolvePath(ROOT, '/src/main.js?v=2'), path.join(ROOT, 'src', 'main.js'));
});

test('path traversal is rejected', () => {
  assert.equal(resolvePath(ROOT, '/../secret.txt'), null);
  assert.equal(resolvePath(ROOT, '/%2e%2e/secret.txt'), null);
});

test('dot-paths (.git, .superpowers) are rejected', () => {
  assert.equal(resolvePath(ROOT, '/.git/config'), null);
  assert.equal(resolvePath(ROOT, '/.superpowers/x.html'), null);
  assert.equal(resolvePath(ROOT, '/tests%5C..%5C.git%5Cconfig'), null);
  assert.equal(resolvePath(ROOT, '/src%5C.hidden'), null);
});

test('unsafe and non-allowlisted paths are rejected', () => {
  for (const p of ['/%00', '/a%00b', '/GIT~1/config', '/GITIGN~1', '/index.html::$DATA',
    '/C:index.html', '/server.js', '/server.log', '/docs/superpowers/specs/x.md',
    '/tests/server.test.js', '/package.json', '/src/a%20b.js', '/src/trailing.', '/SRC/main.js']) {
    assert.equal(resolvePath(ROOT, p), null, p);
  }
  assert.equal(resolvePath(ROOT, '/style.css'), path.join(ROOT, 'style.css'));
});

test('malformed encoding is rejected', () => {
  assert.equal(resolvePath(ROOT, '/%E0%A4%A'), null);
});

test('server serves index.html and 404s missing files', async () => {
  const server = createServer(ROOT);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    const ok = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get('content-type'), /text\/html/);
    assert.match(await ok.text(), /教室長/);

    const missing = await fetch(`http://127.0.0.1:${port}/src/nope.js`);
    assert.equal(missing.status, 404);

    const nul = await fetch(`http://127.0.0.1:${port}/%00`);
    assert.equal(nul.status, 403);
    const again = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(again.status, 200);

    const post = await fetch(`http://127.0.0.1:${port}/`, { method: 'POST' });
    assert.equal(post.status, 405);

    const short = await fetch(`http://127.0.0.1:${port}/GIT~1/config`);
    assert.equal(short.status, 403);

    const hidden = await fetch(`http://127.0.0.1:${port}/.git/config`);
    assert.equal(hidden.status, 403);
  } finally {
    await new Promise(r => server.close(r));
  }
});
