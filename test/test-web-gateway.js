'use strict';
// Web app + LAN WebDAV gateway: auth, API bridge, file browser API, WebDAV proxy, brute-force guard.
const assert = require('assert');
const os = require('os');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { IndexStore } = require('../src/index-store');
const { DriveServer } = require('../src/webdav');
const { WebGateway } = require('../src/web-gateway');

class FakeStorage {
  constructor(dir) { this.dir = dir; this.n = 1; fs.mkdirSync(dir, { recursive: true }); }
  novoEnvio() { const ch = []; return { escrever: async (b) => { ch.push(Buffer.from(b)); }, concluir: async () => { const id = this.n++; const d = Buffer.concat(ch); fs.writeFileSync(path.join(this.dir, String(id)), d); return { msgId: id, size: d.length }; }, cancelar() {} }; }
  async uploadFile(local) { const id = this.n++; fs.copyFileSync(local, path.join(this.dir, String(id))); return { msgId: id, size: fs.statSync(local).size }; }
  async deleteMessages(ids) { for (const id of ids) fs.rmSync(path.join(this.dir, String(id)), { force: true }); }
  async *readRange(pt, s, e) { const id = typeof pt === 'object' ? pt.msgId : pt; const b = fs.readFileSync(path.join(this.dir, String(id))); yield b.subarray(s, e + 1); }
}

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ud-gw-'));
  const index = new IndexStore(path.join(base, 'indice.json'));
  const token = crypto.randomBytes(8).toString('hex');
  const server = new DriveServer({ index, storage: new FakeStorage(path.join(base, 'tg')), token, log: () => {} });
  await server.listen(0);
  let config = { remote: { enabled: true, host: '127.0.0.1', port: 0, davPort: 0, user: 'me' }, remotePassword: 'correct horse' };
  const engine = { index, server, token, _emit() {} };
  const api = { estado: async () => ({ status: 'conectado' }), soma: async (a, b) => a + b };
  const gw = new WebGateway({ engine, api, config: () => config, saveConfig: (c) => { config = c; }, rendererDir: path.join(__dirname, '..', 'renderer'), assetsDir: path.join(__dirname, '..', 'assets'), log: () => {} });
  await gw.start();
  const W = `http://127.0.0.1:${gw.webPort}`, D = `http://127.0.0.1:${gw.davPort}`;

  // --- web app auth
  let r = await fetch(W + '/', { redirect: 'manual' });
  assert.strictEqual(r.status, 302, 'unauthenticated page redirects to /login');
  r = await fetch(W + '/login'); assert.strictEqual(r.status, 200);
  r = await fetch(W + '/manifest.webmanifest'); assert.strictEqual(r.status, 200, 'manifest is public (PWA install)');
  r = await fetch(W + '/api/soma', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '[1,2]' });
  assert.strictEqual(r.status, 401);
  r = await fetch(W + '/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'me', password: 'nope' }) });
  assert.strictEqual(r.status, 401);
  r = await fetch(W + '/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'me', password: 'correct horse' }) });
  assert.strictEqual(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  assert.match(cookie, /^ud_session=[a-f0-9]{64}$/);
  const C = { cookie, 'Content-Type': 'application/json' };
  r = await fetch(W + '/api/soma', { method: 'POST', headers: C, body: '[2,3]' });
  assert.deepStrictEqual(await r.json(), { ok: true, data: 5 });
  r = await fetch(W + '/api/soma', { method: 'POST', headers: { cookie }, body: '[2,3]' });
  assert.strictEqual(r.status, 415, 'non-JSON (form/CSRF) requests are refused');
  r = await fetch(W + '/api/constructor', { method: 'POST', headers: C, body: '[]' });
  assert.strictEqual(r.status, 404, 'prototype keys are not actions');
  r = await fetch(W + '/../../etc/passwd', { headers: { cookie } });
  assert.notStrictEqual(r.status, 200, 'no path traversal');
  console.log('OK: web app login, session cookie, API bridge, CSRF and traversal guards');

  // --- file browser API (goes through the real local WebDAV server)
  r = await fetch(W + '/fs/mkdir', { method: 'POST', headers: C, body: JSON.stringify({ path: '/Fotos' }) });
  assert.strictEqual(r.status, 201);
  const data = crypto.randomBytes(200000);
  r = await fetch(W + '/fs/raw/Fotos/a%20b.jpg', { method: 'PUT', headers: { cookie }, body: data });
  assert.ok(r.status === 201 || r.status === 204, 'upload ' + r.status);
  r = await fetch(W + '/fs/list?path=/Fotos', { headers: { cookie } });
  let j = await r.json();
  assert.deepStrictEqual(j.data.items.map((x) => [x.name, x.size]), [['a b.jpg', data.length]]);
  r = await fetch(W + '/fs/raw/Fotos/a%20b.jpg', { headers: { cookie, Range: 'bytes=10-19' } });
  assert.strictEqual(r.status, 206);
  assert.ok(Buffer.from(await r.arrayBuffer()).equals(data.subarray(10, 20)));
  r = await fetch(W + '/fs/move', { method: 'POST', headers: C, body: JSON.stringify({ from: '/Fotos/a b.jpg', to: '/Fotos/c.jpg' }) });
  assert.strictEqual(r.status, 201);
  r = await fetch(W + '/fs/search?q=c.jp', { headers: { cookie } });
  j = await r.json(); assert.deepStrictEqual(j.data.items.map((x) => x.path), ['/Fotos/c.jpg']);
  r = await fetch(W + '/fs/raw/Fotos/c.jpg', { method: 'DELETE', headers: { cookie } });
  assert.ok(r.status < 300);
  assert.ok(!index.get('/Fotos/c.jpg'));
  console.log('OK: file browser API (list, upload, range download, rename, search, delete)');

  // --- LAN WebDAV with Basic auth
  r = await fetch(D + '/', { method: 'PROPFIND', headers: { Depth: '1' } });
  assert.strictEqual(r.status, 401);
  assert.match(r.headers.get('www-authenticate'), /Basic/);
  const B = { Authorization: 'Basic ' + Buffer.from('me:correct horse').toString('base64') };
  r = await fetch(D + '/', { method: 'PROPFIND', headers: { ...B, Depth: '1' } });
  assert.strictEqual(r.status, 207);
  assert.match(await r.text(), /Fotos/);
  r = await fetch(D + '/Fotos/x.txt', { method: 'PUT', headers: B, body: 'hello' });
  assert.ok(r.status < 300);
  r = await fetch(D + '/Fotos/x.txt', { headers: B });
  assert.strictEqual(await r.text(), 'hello');
  console.log('OK: WebDAV over the LAN with Basic auth');

  // --- brute force: 5 wrong passwords lock the address out
  const ruim = { Authorization: 'Basic ' + Buffer.from('me:wrong').toString('base64') };
  for (let i = 0; i < 5; i++) await fetch(D + '/', { method: 'PROPFIND', headers: ruim });
  r = await fetch(D + '/', { method: 'PROPFIND', headers: B });
  assert.strictEqual(r.status, 429, 'locked out after repeated failures');
  console.log('OK: brute-force lockout');

  // --- refuses to listen on the network without a password
  await gw.stop();
  config = { remote: { enabled: true, host: '0.0.0.0', port: 0, davPort: 0 } };
  await assert.rejects(() => gw.start(), /password/);
  await assert.rejects(() => gw.configure({ enabled: true }), /password/);
  console.log('OK: never listens on the network without a password');

  await server.close();
  fs.rmSync(base, { recursive: true, force: true });
  console.log('ALL OK');
  process.exit(0);
})().catch((e) => { console.error('FAILED:', e); process.exit(1); });
