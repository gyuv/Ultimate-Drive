'use strict';
// Monta o servidor WebDAV local como letra de unidade.
// Modo principal: rclone + WinFsp (rápido, com cache, sem limite de tamanho).
// Modo reserva: cliente WebDAV nativo do Windows (net use) — limite de 50 MB por arquivo.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';

/** Default mount point on macOS / Linux (Windows uses a drive letter instead). */
function defaultMountPoint() { return path.join(os.homedir(), 'UltimateDrive'); }

/** Is FUSE usable on this Linux/macOS machine? (macOS can also use rclone nfsmount without FUSE.) */
function fuseAvailable() {
  if (IS_WIN) return winfspInstalled();
  if (IS_MAC) return fs.existsSync('/Library/Filesystems/macfuse.fs') || fs.existsSync('/usr/local/lib/libfuse-t.dylib') || fs.existsSync('/opt/homebrew/lib/libfuse-t.dylib');
  return fs.existsSync('/dev/fuse') && ['/bin/fusermount3', '/usr/bin/fusermount3', '/bin/fusermount', '/usr/bin/fusermount'].some((p) => fs.existsSync(p));
}

/** A directory is a mount point when its device differs from its parent's. Async: never block (see below). */
function isMountPoint(dir) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
    const t = setTimeout(() => finish(true), 3000);
    Promise.all([fs.promises.stat(dir), fs.promises.stat(path.dirname(dir))])
      .then(([a, b]) => finish(a.dev !== b.dev), () => finish(false));
  });
}

function winfspInstalled() {
  if (!IS_WIN) return false;
  const candidates = [
    'C:\\Program Files (x86)\\WinFsp\\bin\\winfsp-x64.dll',
    'C:\\Program Files\\WinFsp\\bin\\winfsp-x64.dll',
  ];
  return candidates.some((p) => fs.existsSync(p));
}

// IMPORTANTE: nunca usar fs.*Sync em letras de unidade — este mesmo processo serve
// os arquivos da unidade montada e uma chamada síncrona trava tudo (deadlock).
const driveExists = (L) => new Promise((resolve) => {
  let done = false;
  const finish = (v) => { if (!done) { done = true; clearTimeout(t); resolve(v); } };
  const t = setTimeout(() => finish(true), 3000); // sem resposta = considera ocupada
  fs.promises.access(`${L}:\\`).then(() => finish(true), (e) => finish(e.code !== 'ENOENT'));
});

async function freeLetters(skip) {
  if (!IS_WIN) return [];
  const letters = [];
  for (let c = 68; c <= 90; c++) letters.push(String.fromCharCode(c));
  const used = await Promise.all(letters.map((L) => (L === skip ? true : driveExists(L))));
  return letters.filter((L, i) => !used[i]);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * O rclone cria uma pasta de cache por montagem (o endereço muda a cada vez), e as antigas nunca eram
 * reaproveitadas: em versões anteriores isso enchia o disco C:. Apaga as pastas antigas que não têm
 * nenhum envio pendente ("Dirty"). Devolve {apagados, bytes, mantidas}.
 */
async function limparCacheAntigo(cacheDir, manter) {
  const fsp = fs.promises;
  const r = { apagados: 0, bytes: 0, mantidas: 0 };
  const meta = path.join(cacheDir, 'vfsMeta'), dados = path.join(cacheDir, 'vfs');
  let pastas = [];
  try { pastas = await fsp.readdir(dados); } catch { return r; }
  const tamanho = async (d) => { let t = 0; try { for (const e of await fsp.readdir(d, { withFileTypes: true, recursive: true })) if (e.isFile()) { try { t += (await fsp.stat(path.join(e.parentPath || e.path, e.name))).size; } catch {} } } catch {} return t; };
  const temPendente = async (d) => {
    try {
      for (const e of await fsp.readdir(d, { withFileTypes: true, recursive: true })) {
        if (!e.isFile()) continue;
        const txt = await fsp.readFile(path.join(e.parentPath || e.path, e.name), 'utf8').catch(() => '');
        if (/"Dirty":\s*true/.test(txt)) return true;
      }
    } catch {}
    return false;
  };
  for (const p of pastas) {
    if (manter && p === manter) continue;
    if (await temPendente(path.join(meta, p))) { r.mantidas++; continue; }
    r.bytes += await tamanho(path.join(dados, p));
    await fsp.rm(path.join(dados, p), { recursive: true, force: true }).catch(() => {});
    await fsp.rm(path.join(meta, p), { recursive: true, force: true }).catch(() => {});
    r.apagados++;
  }
  return r;
}

class Mounter {
  constructor({ rclonePath, cacheDir, log }) {
    this.rclonePath = rclonePath;
    this.cacheDir = cacheDir;
    this.log = log || (() => {});
    this.proc = null;
    this.mode = null;
    this.letter = null;
  }

  _emptyConf() { const p = path.join(this.cacheDir, 'rclone-vazio.conf'); if (!fs.existsSync(p)) fs.writeFileSync(p, ''); return p; }

  hasRclone() { return fs.existsSync(this.rclonePath); }

  /** Where the drive is visible: "T:\\" on Windows, the mount folder elsewhere. */
  target() { return !this.letter ? null : IS_WIN ? `${this.letter}:\\` : this.letter; }

  async mount({ letter, mountPoint, port, token, label, cacheSizeGB, comCache }) {
    if (!IS_WIN) return this._mountUnix({ mountPoint: mountPoint || defaultMountPoint(), port, token, label, cacheSizeGB, comCache });
    letter = String(letter || 'T').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 1) || 'T';
    if (await driveExists(letter)) throw new Error(`Drive ${letter}: is already in use. Pick another one.`);
    if (this.hasRclone() && winfspInstalled()) return this._mountRclone({ letter, port, token, label, cacheSizeGB, comCache });
    if (!winfspInstalled()) this.log('WinFsp not found — using the native Windows mode (50 MB limit per file).');
    return this._mountNetUse({ letter, port });
  }

  async _mountRclone({ letter, port, token, label, cacheSizeGB, comCache }) {
    fs.mkdirSync(this.cacheDir, { recursive: true });
    // rclone buffers uploads in a temp folder. Without --temp-dir it uses the Windows temp
    // folder on C:, which can hold gigabytes during large copies. Keep it next to the cache.
    const tmpRclone = path.join(this.cacheDir, 'tmp');
    fs.mkdirSync(tmpRclone, { recursive: true });
    const args = [
      'mount', ':webdav:', `${letter}:`,
      `--webdav-url=http://127.0.0.1:${port}/`,
      `--webdav-bearer-token=${token}`,
      '--webdav-vendor=other',
      `--temp-dir=${tmpRclone}`,
      // Padrão: envio direto (cache desligado). A cópia do Windows vai direto para o Telegram, sem gravar
      // nada no disco local. "Com cache" (opção) guarda cópias no disco e permite editar arquivos na unidade.
      ...(comCache ? ['--vfs-cache-mode=full', `--vfs-cache-max-size=${cacheSizeGB || 10}G`, '--vfs-cache-max-age=168h', '--vfs-write-back=3s'] : ['--vfs-cache-mode=off']),
      '--vfs-read-chunk-size=16M',
      '--vfs-read-chunk-size-limit=256M',
      '--buffer-size=1M', // ícones/miniaturas leem pouco: não puxar 16 MB adiantados de cada arquivo
      '--dir-cache-time=10s',
      '--poll-interval=0',
      '--timeout=2h',
      '--contimeout=30s',
      '--low-level-retries=20',
      '--transfers=2',
      `--cache-dir=${this.cacheDir}`,
      `--volname=${label || 'Ultimate Drive'}`,
      '-o', 'FileSystemName=UltimateDrive',
      '--log-level=NOTICE',
      '--no-checksum',
      `--config=${this._emptyConf()}`,
    ];
    this.log('Mounting with rclone at', `${letter}:`, comCache ? '(with disk cache)' : '(direct upload, no disk cache)');
    const proc = spawn(this.rclonePath, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      // Belt and braces: some rclone code paths use os.TempDir() instead of --temp-dir.
      env: { ...process.env, TMPDIR: tmpRclone, TEMP: tmpRclone, TMP: tmpRclone },
    });
    this.proc = proc;
    let lastErr = '';
    // avisos normais do modo direto (o Windows tenta reservar o tamanho do arquivo antes de copiar)
    const RUIDO = /can't change size without --vfs-cache-mode|is recommended for this remote|symlinks not supported|have no hashes in common/i;
    const onData = (d) => { for (const s of d.toString().split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) { if (RUIDO.test(s)) continue; lastErr = s; this.log('[rclone]', s); } };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    let exited = false;
    proc.on('exit', (code) => { exited = true; this.log('rclone exited with code', code); if (this.proc === proc) { this.proc = null; this.mode = null; this.letter = null; if (this.onUnexpectedExit) this.onUnexpectedExit(code); } });
    for (let i = 0; i < 60; i++) {
      if (exited) throw new Error('rclone could not mount: ' + lastErr);
      if (await driveExists(letter)) { this.mode = 'rclone'; this.letter = letter; return { mode: 'rclone', letter }; }
      await sleep(500);
    }
    this.unmount();
    throw new Error('Timed out waiting for the drive to appear. ' + lastErr);
  }

  _rcloneArgs({ port, token, cacheSizeGB, comCache, label }) {
    const tmpRclone = path.join(this.cacheDir, 'tmp');
    fs.mkdirSync(tmpRclone, { recursive: true });
    return { tmpRclone, args: [
      `--webdav-url=http://127.0.0.1:${port}/`,
      `--webdav-bearer-token=${token}`,
      '--webdav-vendor=other',
      `--temp-dir=${tmpRclone}`,
      ...(comCache ? ['--vfs-cache-mode=full', `--vfs-cache-max-size=${cacheSizeGB || 10}G`, '--vfs-cache-max-age=168h', '--vfs-write-back=3s'] : ['--vfs-cache-mode=off']),
      `--vfs-read-chunk-size=${IS_MAC ? '4M' : '16M'}`,
      `--vfs-read-chunk-size-limit=${IS_MAC ? '64M' : '256M'}`,
      `--buffer-size=${IS_MAC ? '512K' : '1M'}`,
      `--dir-cache-time=${IS_MAC ? '60s' : '10s'}`,
      '--poll-interval=0', '--timeout=2h', '--contimeout=30s',
      '--low-level-retries=20', `--transfers=${IS_MAC ? '1' : '2'}`, `--cache-dir=${this.cacheDir}`,
      `--volname=${label || 'Ultimate Drive'}`, '--log-level=NOTICE', '--no-checksum',
      `--config=${this._emptyConf()}`,
    ] };
  }

  /** macOS / Linux: rclone mount (FUSE) or, on macOS without FUSE, native mount_webdav (lightweight, no kernel NFS hang). */
  async _mountUnix({ mountPoint, port, token, label, cacheSizeGB, comCache }) {
    fs.mkdirSync(this.cacheDir, { recursive: true });
    fs.mkdirSync(mountPoint, { recursive: true });
    if (await isMountPoint(mountPoint)) throw new Error(`${mountPoint} is already a mount point. Unmount it first or pick another folder.`);
    if (IS_MAC && !fuseAvailable()) {
      throw new Error('macFUSE or FUSE-T is required to mount a folder in Finder safely on macOS. Use the Files tab in Ultimate Drive, or install FUSE-T / macFUSE.');
    }
    if (!this.hasRclone()) throw new Error(`rclone was not found (looked for ${this.rclonePath}). Install it from https://rclone.org/downloads/ or put it on your PATH. Meanwhile, use the WebDAV address shown in Options → Remote access.`);
    const useNfs = false;
    if (!IS_MAC && !fuseAvailable()) throw new Error('FUSE is not available. Install it first: sudo apt install fuse3   (Fedora: sudo dnf install fuse3, Arch: sudo pacman -S fuse3).');
    const { tmpRclone, args } = this._rcloneArgs({ port, token, cacheSizeGB, comCache, label });
    const macFlags = IS_MAC ? [
      '--noappledouble', '--noapplexattr',
      ...(useNfs ? ['--daemon-timeout=15s', '--attr-timeout=5s', '--nfs-cache-type=memory', '--nfs-cache-handle-limit=10000'] : []),
    ] : [];
    const all = [useNfs ? 'nfsmount' : 'mount', ':webdav:', mountPoint, ...args, ...macFlags];
    this.log('Mounting with rclone', useNfs ? '(NFS, no macFUSE needed)' : '(FUSE)', 'at', mountPoint);
    const proc = spawn(this.rclonePath, all, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, TMPDIR: tmpRclone } });
    this.proc = proc;
    let lastErr = '';
    const RUIDO = /is recommended for this remote|symlinks not supported|have no hashes in common/i;
    const onData = (d) => { for (const s of d.toString().split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) { if (RUIDO.test(s)) continue; lastErr = s; this.log('[rclone]', s); } };
    proc.stdout.on('data', onData); proc.stderr.on('data', onData);
    let exited = false;
    proc.on('exit', (code) => { exited = true; this.log('rclone exited with code', code); if (this.proc === proc) { this.proc = null; this.mode = null; this.letter = null; if (this.onUnexpectedExit) this.onUnexpectedExit(code); } });
    for (let i = 0; i < 60; i++) {
      if (exited) throw new Error('rclone could not mount: ' + lastErr);
      if (await isMountPoint(mountPoint)) { this.mode = 'rclone'; this.letter = mountPoint; return { mode: 'rclone', letter: mountPoint }; }
      await sleep(500);
    }
    await this.unmount();
    throw new Error('Timed out waiting for the drive to appear. ' + lastErr);
  }

  async _mountWebdavMac({ mountPoint, port, token, label }) {
    this.log('Mounting with native macOS WebDAV at', mountPoint);
    const url = `http://127.0.0.1:${port}/`;
    const r = await this._run('/sbin/mount_webdav', ['-S', '-v', label || 'Ultimate Drive', url, mountPoint]);
    if (!r.ok) throw new Error('Could not mount WebDAV drive: ' + r.out.trim());
    this.mode = 'webdav';
    this.letter = mountPoint;
    return { mode: 'webdav', letter: mountPoint };
  }

  _run(cmd, args) {
    return new Promise((resolve) => execFile(cmd, args, { windowsHide: true }, (err, stdout, stderr) => resolve({ ok: !err, out: String(stdout) + String(stderr) })));
  }

  async _mountNetUse({ letter, port }) {
    await this._run('sc', ['start', 'WebClient']);
    const r = await this._run('net', ['use', `${letter}:`, `http://127.0.0.1:${port}/`, '/persistent:no']);
    if (!r.ok) throw new Error('Native mode failed (net use): ' + r.out.trim() + '\nInstall WinFsp (winfsp.dev) for full mode.');
    this.mode = 'netuse'; this.letter = letter;
    return { mode: 'netuse', letter };
  }

  async unmount() {
    const letter = this.letter;
    if (!IS_WIN) {
      const p = this.proc; this.proc = null; this.mode = null; this.letter = null;
      if (letter) {
        if (IS_MAC) {
          let r = await this._run('umount', [letter]);
          if (!r.ok) r = await this._run('diskutil', ['unmount', 'force', letter]);
          if (!r.ok) await this._run('umount', ['-f', letter]);
        } else { const r = await this._run('fusermount3', ['-uz', letter]); if (!r.ok) await this._run('fusermount', ['-uz', letter]); }
      }
      if (p) {
        try { p.kill('SIGTERM'); } catch {}
        await sleep(300);
        try { if (p.exitCode === null) p.kill('SIGKILL'); } catch {}
      }
      return;
    }
    if (this.mode === 'netuse' && letter) await this._run('net', ['use', `${letter}:`, '/delete', '/y']);
    if (this.proc) {
      const p = this.proc;
      this.proc = null;
      try { p.kill(); } catch {}
      // garante que o processo saiu (o WinFsp desmonta junto)
      await this._run('taskkill', ['/PID', String(p.pid), '/T', '/F']);
    }
    this.mode = null; this.letter = null;
  }
}

module.exports = { Mounter, winfspInstalled, fuseAvailable, defaultMountPoint, isMountPoint, IS_WIN, IS_MAC, freeLetters, driveExists, limparCacheAntigo };
