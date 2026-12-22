'use strict';
// Self-updater for the desktop app: downloads the newest GitHub release for this platform,
// checks it against the release's SHA256SUMS.txt, puts it in place and restarts.
// No code signing is needed:
//  - Windows (installer): runs the new NSIS setup silently (/S), which replaces the app and starts it.
//  - Windows (portable):  swaps the .exe after the app exits and starts the new one.
//  - macOS:               swaps the .app bundle after exit. Files fetched by Node carry no
//                         quarantine flag, so Gatekeeper does not ask again.
//  - Linux AppImage:      replaces the AppImage file in place and starts it.
//  - Linux .deb:          installs with pkexec dpkg -i (asks for the password once).
// Anything else (tar.gz, running from source) falls back to opening the release page.

const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const HOSTS_OK = /^(github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com|github-releases\.githubusercontent\.com)$/;

// How this copy was installed (decides which asset to fetch and how to swap it in).
function modoInstalacao({ platform = process.platform, env = process.env, execPath = process.execPath, packaged = true } = {}) {
  if (!packaged) return null;
  if (platform === 'win32') return env.PORTABLE_EXECUTABLE_FILE ? 'portable' : 'nsis';
  if (platform === 'darwin') return /\.app\/Contents\/MacOS\//.test(execPath) && !execPath.startsWith('/Volumes/') ? 'mac' : null;
  if (platform === 'linux') {
    if (env.APPIMAGE) return 'appimage';
    if (execPath.startsWith('/opt/')) return 'deb';
  }
  return null;
}

// Pure: which release asset fits this install.
function escolherAsset(assets, modo, arch = process.arch) {
  const re = {
    nsis: /-windows-x64-setup\.exe$/i,
    portable: /-windows-x64-portable\.exe$/i,
    mac: new RegExp(`-macos-${arch === 'arm64' ? 'arm64' : 'x64'}\\.zip$`, 'i'),
    appimage: /-linux-x86_64\.AppImage$/i,
    deb: /-linux-amd64\.deb$/i,
  }[modo];
  if (!re) return null;
  return (assets || []).find((a) => re.test(a.name)) || null;
}

// "abc123  file.exe" lines -> { 'file.exe': 'abc123' }
function lerSomas(txt) {
  const out = {};
  for (const l of String(txt || '').split(/\r?\n/)) {
    const m = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(l.trim());
    if (m) out[m[2].trim()] = m[1].toLowerCase();
  }
  return out;
}

function get(url, { saltos = 5, timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch { return reject(new Error('Bad download URL')); }
    if (u.protocol !== 'https:' || !HOSTS_OK.test(u.hostname)) return reject(new Error(`Refusing to download from ${u.hostname}`));
    const req = https.get(u, { headers: { 'User-Agent': 'UltimateDrive-updater', Accept: 'application/octet-stream' }, timeout }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && saltos > 0) {
        res.resume();
        return resolve(get(new URL(res.headers.location, u).toString(), { saltos: saltos - 1, timeout }));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`Download failed (HTTP ${res.statusCode})`)); }
      resolve(res);
    });
    req.on('timeout', () => req.destroy(new Error('Download timed out')));
    req.on('error', reject);
  });
}

async function baixarTexto(url) {
  const res = await get(url);
  let s = '';
  res.setEncoding('utf8');
  for await (const c of res) { s += c; if (s.length > 1e6) throw new Error('Checksum file too large'); }
  return s;
}

async function baixarArquivo(url, destino, { esperado, tamanho, onProgress, sinal } = {}) {
  const res = await get(url, { timeout: 60000 });
  const total = Number(res.headers['content-length']) || tamanho || 0;
  const hash = crypto.createHash('sha256');
  const tmp = destino + '.part';
  const out = fs.createWriteStream(tmp, { mode: 0o755 });
  let recebido = 0;
  try {
    for await (const c of res) {
      if (sinal && sinal.cancelado) throw new Error('Update cancelled');
      hash.update(c);
      recebido += c.length;
      if (!out.write(c)) await new Promise((r) => out.once('drain', r));
      if (onProgress) onProgress(recebido, total);
    }
    await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
  } catch (e) {
    out.destroy();
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  if (total && recebido !== total) { fs.rmSync(tmp, { force: true }); throw new Error('Download was incomplete'); }
  const soma = hash.digest('hex');
  if (esperado && soma !== esperado) { fs.rmSync(tmp, { force: true }); throw new Error('Downloaded file failed the integrity check'); }
  fs.renameSync(tmp, destino);
  return { soma, recebido };
}

const aspas = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const execP = (cmd, args) => new Promise((r, j) => execFile(cmd, args, { timeout: 10 * 60000 }, (e, so, se) => (e ? j(new Error(se || e.message)) : r(so))));

// Starts the app again once this process has exited (the single-instance lock would otherwise
// make the new copy quit at once).
function relancar(alvo, pid) {
  spawn('/bin/sh', ['-c', `while kill -0 ${pid} 2>/dev/null; do sleep 0.5; done; exec ${aspas(alvo)}`], { detached: true, stdio: 'ignore' }).unref();
}

// Prepares what can be done while the app still runs; returns a function that finishes the
// install once called (it starts a detached helper; the caller must then quit the app).
async function preparar(modo, arquivo, { execPath = process.execPath, env = process.env, pid = process.pid, dir }) {
  if (modo === 'nsis') {
    return () => spawn(arquivo, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }
  if (modo === 'portable') {
    const atual = env.PORTABLE_EXECUTABLE_FILE;
    const script = path.join(dir, 'aplicar.cmd');
    fs.writeFileSync(script, [
      '@echo off',
      ':espera',
      `tasklist /FI "PID eq ${pid}" 2>nul | find "${pid}" >nul && (timeout /t 1 /nobreak >nul & goto espera)`,
      `move /Y "${arquivo}" "${atual}" >nul`,
      `start "" "${atual}"`,
      '(goto) 2>nul & del "%~f0"',
    ].join('\r\n'));
    return () => spawn('cmd.exe', ['/d', '/c', script], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }
  if (modo === 'mac') {
    const app = execPath.slice(0, execPath.indexOf('.app/') + 4);
    fs.accessSync(path.dirname(app), fs.constants.W_OK);
    const pasta = path.join(dir, 'novo');
    fs.rmSync(pasta, { recursive: true, force: true });
    fs.mkdirSync(pasta, { recursive: true });
    await execP('/usr/bin/ditto', ['-x', '-k', arquivo, pasta]);
    const nova = fs.readdirSync(pasta).find((x) => x.endsWith('.app'));
    if (!nova) throw new Error('The update package has no app inside');
    const script = path.join(dir, 'aplicar.sh');
    fs.writeFileSync(script, [
      '#!/bin/sh',
      `while kill -0 ${pid} 2>/dev/null; do sleep 0.5; done`,
      `APP=${aspas(app)}; NOVA=${aspas(path.join(pasta, nova))}`,
      'rm -rf "$APP.old"',
      'if mv "$APP" "$APP.old" && /usr/bin/ditto "$NOVA" "$APP"; then rm -rf "$APP.old"; else rm -rf "$APP"; mv "$APP.old" "$APP"; fi',
      '/usr/bin/xattr -dr com.apple.quarantine "$APP" 2>/dev/null',
      '/usr/bin/open "$APP"',
      `rm -rf ${aspas(dir)}`,
    ].join('\n'), { mode: 0o755 });
    return () => spawn('/bin/sh', [script], { detached: true, stdio: 'ignore' }).unref();
  }
  if (modo === 'appimage') {
    const atual = env.APPIMAGE;
    fs.accessSync(path.dirname(atual), fs.constants.W_OK);
    const novo = atual + '.update';
    fs.copyFileSync(arquivo, novo);
    fs.chmodSync(novo, 0o755);
    fs.renameSync(novo, atual);           // safe on Linux: the running copy keeps its inode
    return () => relancar(atual, pid);
  }
  if (modo === 'deb') {
    await execP('pkexec', ['dpkg', '-i', arquivo]);
    return () => relancar(execPath, pid);
  }
  throw new Error('This install cannot update itself');
}

// The updater object used by the main process.
function criarUpdater({ versao, packaged, onChange = () => {} }) {
  const modo = modoInstalacao({ packaged });
  const estado = { modo, fase: 'parado', versao: null, recebido: 0, total: 0, erro: null };
  let finalizar = null;
  let sinal = null;
  const mudar = (x) => { Object.assign(estado, x); onChange({ ...estado }); };

  async function baixar(release) {
    if (!modo) throw new Error('This copy cannot update itself — download the new version from the release page.');
    if (estado.fase === 'baixando' || estado.fase === 'pronto') return { ...estado };
    const asset = escolherAsset(release.assets, modo);
    if (!asset) throw new Error('The new release has no package for this system yet.');
    const somas = release.assets.find((a) => /^SHA256SUMS(\.txt)?$/i.test(a.name));
    sinal = { cancelado: false };
    mudar({ fase: 'baixando', versao: release.tag.replace(/^v/i, ''), recebido: 0, total: asset.size || 0, erro: null });
    (async () => {
      try {
        const esperado = somas ? lerSomas(await baixarTexto(somas.url))[asset.name] : null;
        if (somas && !esperado) throw new Error('The release checksum list does not include this package');
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ultimate-drive-update-'));
        const destino = path.join(dir, asset.name);
        let aviso = 0;
        await baixarArquivo(asset.url, destino, {
          esperado, tamanho: asset.size, sinal,
          onProgress: (r, t) => { estado.recebido = r; estado.total = t; if (Date.now() - aviso > 300) { aviso = Date.now(); onChange({ ...estado }); } },
        });
        finalizar = await preparar(modo, destino, { dir });
        mudar({ fase: 'pronto', recebido: estado.total });
      } catch (e) {
        finalizar = null;
        mudar({ fase: e.message === 'Update cancelled' ? 'parado' : 'erro', erro: e.message });
      }
    })();
    return { ...estado };
  }

  // Starts the helper. The caller quits the app right after.
  function aplicar() {
    if (!finalizar) return false;
    const f = finalizar; finalizar = null;
    f();
    mudar({ fase: 'aplicando' });
    return true;
  }

  return {
    modo,
    estado: () => ({ ...estado, atual: versao }),
    baixar,
    aplicar,
    pronto: () => !!finalizar,
    cancelar: () => { if (sinal) sinal.cancelado = true; },
  };
}

module.exports = { modoInstalacao, escolherAsset, lerSomas, baixarArquivo, criarUpdater };
