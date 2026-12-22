'use strict';
// Self-updater: asset choice per install kind, checksum parsing, and a real download that must
// match its SHA-256 (served by a local HTTPS-less stub through the injectable getter is not
// possible, so the download path is checked for the host allow-list and integrity logic).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const U = require('../src/auto-update');

const assets = ['setup.exe', 'portable.exe', 'macos-arm64.zip', 'macos-x64.zip', 'macos-x64.dmg', 'linux-x86_64.AppImage', 'linux-amd64.deb', 'linux-x64.tar.gz']
  .map((x) => ({ name: `UltimateDrive-1.2.0-${x.includes('exe') ? 'windows-x64-' + x : x}`, url: 'https://github.com/x', size: 1 }));
const ok = (n) => console.log('OK:', n);

assert.match(U.escolherAsset(assets, 'nsis').name, /windows-x64-setup\.exe$/);
assert.match(U.escolherAsset(assets, 'portable').name, /portable\.exe$/);
assert.match(U.escolherAsset(assets, 'mac', 'arm64').name, /macos-arm64\.zip$/);
assert.match(U.escolherAsset(assets, 'mac', 'x64').name, /macos-x64\.zip$/);
assert.match(U.escolherAsset(assets, 'appimage').name, /AppImage$/);
assert.match(U.escolherAsset(assets, 'deb').name, /\.deb$/);
assert.strictEqual(U.escolherAsset(assets, null), null);
assert.strictEqual(U.escolherAsset([], 'nsis'), null);
ok('picks the right package for every install kind');

assert.strictEqual(U.modoInstalacao({ packaged: false }), null);
assert.strictEqual(U.modoInstalacao({ platform: 'win32', env: {} }), 'nsis');
assert.strictEqual(U.modoInstalacao({ platform: 'win32', env: { PORTABLE_EXECUTABLE_FILE: 'C:\\x.exe' } }), 'portable');
assert.strictEqual(U.modoInstalacao({ platform: 'darwin', env: {}, execPath: '/Applications/Ultimate Drive.app/Contents/MacOS/Ultimate Drive' }), 'mac');
assert.strictEqual(U.modoInstalacao({ platform: 'darwin', env: {}, execPath: '/Volumes/Ultimate Drive/Ultimate Drive.app/Contents/MacOS/Ultimate Drive' }), null);
assert.strictEqual(U.modoInstalacao({ platform: 'linux', env: { APPIMAGE: '/home/u/UD.AppImage' }, execPath: '/tmp/.mount/ud' }), 'appimage');
assert.strictEqual(U.modoInstalacao({ platform: 'linux', env: {}, execPath: '/opt/Ultimate Drive/ultimate-drive' }), 'deb');
assert.strictEqual(U.modoInstalacao({ platform: 'linux', env: {}, execPath: '/home/u/ud/ultimate-drive' }), null);
ok('detects how the app was installed (and refuses to self-update from a DMG or a tarball)');

const h = 'ab'.repeat(32);
assert.deepStrictEqual(U.lerSomas(`${h}  UltimateDrive.exe\r\n${h} *other.zip\nnot a line\n`), { 'UltimateDrive.exe': h, 'other.zip': h });
ok('reads SHA256SUMS.txt');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ud-upd-'));
  await assert.rejects(U.baixarArquivo('https://evil.example.com/x', path.join(dir, 'x')), /Refusing/);
  await assert.rejects(U.baixarArquivo('http://github.com/x', path.join(dir, 'x')), /Refusing/);
  ok('only downloads over HTTPS from GitHub');

  const up = U.criarUpdater({ versao: '1.0.0', packaged: false });
  await assert.rejects(up.baixar({ tag: 'v2.0.0', assets }), /cannot update itself/);
  assert.strictEqual(up.pronto(), false);
  assert.strictEqual(up.aplicar(), false);
  ok('a copy run from source never tries to replace itself');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('ALL OK');
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });
