#!/usr/bin/env node
'use strict';
// Packs the headless server (web app + WebDAV for phones/tablets/NAS) into release/:
//   UltimateDrive-server-<version>.tar.gz and .zip — needs Node.js 20+ on the target machine.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const pkg = require('../package.json');
const nome = `UltimateDrive-server-${pkg.version}`;
const out = path.join(root, 'release');
const stage = path.join(out, nome);
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
for (const f of ['server.js', 'src', 'renderer', 'assets', 'deploy', 'README.md', 'LICENSE', 'LICENCA.txt', 'Dockerfile', 'docker-compose.yml', 'package-lock.json']) {
  const s = path.join(root, f);
  if (fs.existsSync(s)) fs.cpSync(s, path.join(stage, f), { recursive: true, filter: (x) => !/chave-api\.dat$/.test(x) });
}
const p = { ...pkg };
delete p.build; delete p.devDependencies; p.main = 'server.js';
p.scripts = { start: 'node server.js' };
fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify(p, null, 2));
execFileSync('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--ignore-scripts'], { cwd: stage, stdio: 'inherit', shell: process.platform === 'win32' });
fs.writeFileSync(path.join(stage, 'start.sh'), '#!/bin/sh\ncd "$(dirname "$0")" && exec node server.js "$@"\n', { mode: 0o755 });
fs.writeFileSync(path.join(stage, 'start.cmd'), '@echo off\r\ncd /d "%~dp0"\r\nnode server.js %*\r\n');
execFileSync('tar', ['-czf', `${nome}.tar.gz`, nome], { cwd: out });
try { execFileSync('zip', ['-qr', `${nome}.zip`, nome], { cwd: out }); } catch { console.warn('zip not available: only the .tar.gz was made'); }
fs.rmSync(stage, { recursive: true, force: true });
console.log('Server packages in', out);
