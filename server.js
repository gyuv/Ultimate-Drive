#!/usr/bin/env node
'use strict';
// Ultimate Drive — headless server.
// Runs the whole engine without a desktop: on a home server, NAS, Raspberry Pi, VPS or in Docker.
// Phones and tablets use it through the web app (PWA) and/or the WebDAV endpoint.
//
//   node server.js [--data DIR] [--host 0.0.0.0] [--port 8090] [--dav-port 8091]
//                  [--user admin] [--password SECRET] [--mount [/path]] [--no-dav]
//                  [--tls-cert cert.pem --tls-key key.pem]
// Every option also has an environment variable: UD_DATA, UD_HOST, UD_PORT, UD_DAV_PORT,
// UD_USER, UD_PASSWORD, UD_MOUNT, UD_NO_DAV, UD_TLS_CERT, UD_TLS_KEY, TELEDISCO_API_ID/TELEDISCO_API_HASH.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { Engine } = require('./src/engine');
const { createConfigStore } = require('./src/config-store');
const { criarApi } = require('./src/api');
const { WebGateway } = require('./src/web-gateway');
const { findRclone, defaultDataDir, openFolder } = require('./src/platform');
const pkg = require('./package.json');

// keep serving when the Telegram library throws from a background timer (network drops)
process.on('uncaughtException', (e) => console.error('[uncaught]', (e && e.stack) || e));
process.on('unhandledRejection', (e) => console.error('[unhandled]', (e && e.stack) || e));

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    o[k] = v;
  }
  return o;
}
const A = args(process.argv.slice(2));
if (A.help || A.h) {
  console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 14).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(0);
}
if (A.version) { console.log(pkg.version); process.exit(0); }
const E = process.env;
const opt = (k, env, def) => (A[k] !== undefined ? A[k] : E[env] !== undefined ? E[env] : def);

const dataDir = path.resolve(String(opt('data', 'UD_DATA', defaultDataDir())));
fs.mkdirSync(dataDir, { recursive: true });
const arqLog = path.join(dataDir, 'server.log');
const registrar = (line) => { try { fs.appendFileSync(arqLog, line + '\n'); } catch {} };
const store = createConfigStore({ dataDir, safe: null, log: registrar });
let config = store.load();
const saveConfig = (c) => { config = c; store.save(c); };

// command-line / env settings win over the saved ones
config.remote = { ...(config.remote || {}), enabled: true };
for (const [k, env, key] of [['host', 'UD_HOST', 'host'], ['port', 'UD_PORT', 'port'], ['dav-port', 'UD_DAV_PORT', 'davPort'], ['user', 'UD_USER', 'user'], ['tls-cert', 'UD_TLS_CERT', 'tlsCert'], ['tls-key', 'UD_TLS_KEY', 'tlsKey']]) {
  const v = opt(k, env); if (v !== undefined && v !== true) config.remote[key] = ['port', 'davPort'].includes(key) ? Number(v) : String(v);
}
if (opt('no-dav', 'UD_NO_DAV')) config.remote.davEnabled = false;
let senhaGerada = null;
const senha = opt('password', 'UD_PASSWORD');
if (senha && senha !== true) config.remotePassword = String(senha);
if (!config.remotePassword) { senhaGerada = crypto.randomBytes(9).toString('base64url'); config.remotePassword = senhaGerada; }
const montar = opt('mount', 'UD_MOUNT');
if (montar && montar !== true && montar !== '1') config.mountPoint = path.resolve(String(montar));
config.autoMount = !!montar;
saveConfig(config);

const rclonePath = findRclone([path.join(__dirname, 'vendor')]);
let gateway = null;
const engine = new Engine({
  dataDir, rclonePath, config,
  saveConfig,
  log: (line) => { console.log(line); registrar(line); },
  onState: (s) => { if (gateway) gateway.broadcast('estado', { ...s, versao: pkg.version, host: 'server' }); },
});
engine.onLoggedIn = () => { if (config.autoMount) engine.mount().catch((e) => engine.log('Mount failed:', e.message)); };

const api = criarApi({
  engine, config: () => config, saveConfig: (c) => saveConfig(c),
  host: {
    name: 'server', version: pkg.version, variant: 'public',
    mount: (l) => engine.mount(l),
    openDrive: () => { if (engine.mounter.letter) return openFolder(engine.mounter.letter); throw new Error('The drive is not mounted on the server.'); },
    openData: () => { throw new Error(`The data folder is on the server: ${dataDir}`); },
    autoStart: null, chooseCacheFolder: null, installWinfsp: null,
    openExternal: async (url) => url,
    onError: (m) => gateway && gateway.broadcast('erro', m),
  },
});
gateway = new WebGateway({ engine, api, config: () => config, saveConfig, rendererDir: path.join(__dirname, 'renderer'), assetsDir: path.join(__dirname, 'assets'), log: engine.log });

(async () => {
  await gateway.start();
  const i = gateway.info();
  console.log('\n  Ultimate Drive server v' + pkg.version);
  console.log('  Data folder : ' + dataDir);
  console.log('  Web app     : ' + i.webUrls.join('  '));
  if (i.davRunning) console.log('  WebDAV      : ' + i.davUrls.join('  '));
  console.log('  User        : ' + i.user);
  if (senhaGerada) console.log('  Password    : ' + senhaGerada + '   (generated — set your own with --password or UD_PASSWORD)');
  console.log('');
  try { await engine.resume(); } catch (e) { engine.log('Did not reconnect:', e.message); }
})().catch((e) => { console.error('Failed to start:', e.message); process.exit(1); });

let saindo = false;
const sair = async () => {
  if (saindo) return; saindo = true;
  console.log('Shutting down...');
  try { await gateway.stop(); } catch {}
  try { await engine.shutdown(); } catch {}
  process.exit(0);
};
process.on('SIGINT', sair);
process.on('SIGTERM', sair);
