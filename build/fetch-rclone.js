#!/usr/bin/env node
'use strict';
// Downloads the helper binaries the desktop build bundles into vendor/:
//   rclone (all OSes) and, on Windows, the WinFsp installer.
// Usage: node build/fetch-rclone.js [--platform win32|darwin|linux] [--arch x64|arm64]
const fs = require('fs');
const path = require('path');
const https = require('https');
const { execFileSync } = require('child_process');

const RCLONE_VERSION = process.env.RCLONE_VERSION || 'v1.69.1';
const WINFSP_URL = 'https://github.com/winfsp/winfsp/releases/download/v2.0/winfsp-2.0.23075.msi';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const platform = arg('platform', process.platform);
const arch = arg('arch', process.arch);
const osName = { win32: 'windows', darwin: 'osx', linux: 'linux' }[platform];
const archName = { x64: 'amd64', arm64: 'arm64', arm: 'arm-v7', ia32: '386' }[arch];
if (!osName || !archName) { console.error(`Unsupported ${platform}/${arch}`); process.exit(1); }

const vendor = path.join(__dirname, '..', 'vendor');
fs.mkdirSync(vendor, { recursive: true });

function baixar(url, destino, redirs = 0) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'ultimate-drive-build' } }, (r) => {
      if ([301, 302, 303, 307, 308].includes(r.statusCode) && redirs < 8) { r.resume(); return resolve(baixar(new URL(r.headers.location, url).toString(), destino, redirs + 1)); }
      if (r.statusCode !== 200) { r.resume(); return reject(new Error(`${url}: HTTP ${r.statusCode}`)); }
      const f = fs.createWriteStream(destino); r.pipe(f); f.on('finish', () => f.close(resolve)); f.on('error', reject);
    }).on('error', reject);
  });
}

(async () => {
  const nome = `rclone-${RCLONE_VERSION}-${osName}-${archName}`;
  const exe = platform === 'win32' ? 'rclone.exe' : 'rclone';
  const zip = path.join(vendor, nome + '.zip');
  console.log('Downloading', nome);
  await baixar(`https://github.com/rclone/rclone/releases/download/${RCLONE_VERSION}/${nome}.zip`, zip);
  const tmp = path.join(vendor, 'tmp-rclone');
  fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp);
  if (process.platform === 'linux') execFileSync('unzip', ['-q', '-o', zip, '-d', tmp]);
  else execFileSync('tar', ['-xf', zip, '-C', tmp]); // bsdtar on Windows 10+ and macOS reads zip
  fs.copyFileSync(path.join(tmp, nome, exe), path.join(vendor, exe));
  try { fs.copyFileSync(path.join(tmp, nome, 'README.txt'), path.join(vendor, 'README-rclone.txt')); } catch {}
  if (platform !== 'win32') fs.chmodSync(path.join(vendor, exe), 0o755);
  fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(zip, { force: true });
  // only keep the binary for the target platform
  for (const other of ['rclone', 'rclone.exe']) if (other !== exe) fs.rmSync(path.join(vendor, other), { force: true });
  console.log('rclone ->', path.join(vendor, exe));
  if (platform === 'win32') {
    if (!fs.existsSync(path.join(vendor, 'winfsp.msi'))) { console.log('Downloading WinFsp'); await baixar(WINFSP_URL, path.join(vendor, 'winfsp.msi')); }
  } else fs.rmSync(path.join(vendor, 'winfsp.msi'), { force: true });
})().catch((e) => { console.error(e.message); process.exit(1); });
