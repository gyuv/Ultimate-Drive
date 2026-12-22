'use strict';
// Failure handling: a Telegram read that breaks half-way must reach the client as a cut
// connection (so it retries or reports it), never as a "complete" file with an error spliced in —
// both straight from the drive server and through the web gateway.
const assert = require('assert');
const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');
const { IndexStore } = require('../src/index-store');
const { DriveServer } = require('../src/webdav');
const { WebGateway } = require('../src/web-gateway');

class BreakingStorage {
  async *readRange() { yield Buffer.alloc(64 * 1024, 7); await new Promise((r) => setTimeout(r, 30)); throw new Error('Telegram went away'); }
  novoEnvio() { throw new Error('not used'); }
  async deleteMessages() {}
}

const baixar = (url, headers = {}) => new Promise((resolve) => {
  const req = http.get(url, { headers }, (res) => {
    let n = 0;
    res.on('data', (c) => { n += c.length; });
    res.on('end', () => resolve({ status: res.statusCode, n, completo: res.complete }));
    res.on('error', () => resolve({ status: res.statusCode, n, completo: false }));
    res.on('aborted', () => resolve({ status: res.statusCode, n, completo: false }));
  });
  req.on('error', () => resolve({ status: 0, n: 0, completo: false }));
});

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ud-falha-'));
  const index = new IndexStore(path.join(base, 'i.json'));
  index.putFile('/big.bin', { size: 5 * 1024 * 1024, parts: [{ msgId: 1, size: 5 * 1024 * 1024 }] });
  const server = new DriveServer({ index, storage: new BreakingStorage(), token: 't', log: () => {} });
  await server.listen(0);

  const r1 = await baixar(`http://127.0.0.1:${server.port}/big.bin`, { authorization: 'Bearer t' });
  assert.strictEqual(r1.completo, false, 'a broken read must not look like a finished download');
  assert.ok(r1.n < 5 * 1024 * 1024);
  console.log('OK: drive server cuts the connection when Telegram fails mid-file');

  let config = { remote: { enabled: true, host: '127.0.0.1', port: 0, davPort: 0, user: 'u' }, remotePassword: 'pw-pw-pw' };
  const engine = { index, server, token: 't', _emit() {} };
  const gw = new WebGateway({ engine, api: {}, config: () => config, saveConfig: (c) => { config = c; }, rendererDir: path.join(__dirname, '..', 'renderer'), assetsDir: path.join(__dirname, '..', 'assets'), log: () => {} });
  await gw.start();
  const auth = await fetch(`http://127.0.0.1:${gw.webPort}/auth`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'u', password: 'pw-pw-pw' }) });
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const r2 = await Promise.race([baixar(`http://127.0.0.1:${gw.webPort}/fs/raw/big.bin`, { cookie }), new Promise((r) => setTimeout(() => r('HUNG'), 5000))]);
  assert.notStrictEqual(r2, 'HUNG', 'the gateway must not leave the browser waiting forever');
  assert.strictEqual(r2.completo, false);
  console.log('OK: web gateway passes the failure on instead of hanging');

  const r3 = await fetch(`http://127.0.0.1:${gw.webPort}/fs/recent`, { headers: { cookie } }).then((r) => r.json());
  assert.deepStrictEqual(r3.data.items.map((x) => x.path), ['/big.bin']);
  console.log('OK: recent files list');

  await gw.stop(); server.server.close();
  fs.rmSync(base, { recursive: true, force: true });
  console.log('ALL OK');
  process.exit(0);
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
