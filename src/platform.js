'use strict';
// Small per-OS helpers shared by the desktop app and the headless server.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const EXE = process.platform === 'win32' ? '.exe' : '';

/** rclone: $RCLONE_PATH, then the bundled vendor copy, then whatever is on PATH. */
function findRclone(vendorDirs) {
  if (process.env.RCLONE_PATH && fs.existsSync(process.env.RCLONE_PATH)) return process.env.RCLONE_PATH;
  for (const d of vendorDirs) { const p = path.join(d, 'rclone' + EXE); if (fs.existsSync(p)) return p; }
  for (const d of String(process.env.PATH || '').split(path.delimiter)) {
    if (!d) continue;
    const p = path.join(d, 'rclone' + EXE);
    try { if (fs.statSync(p).isFile()) return p; } catch {}
  }
  for (const p of ['/usr/local/bin/rclone', '/opt/homebrew/bin/rclone', '/usr/bin/rclone']) if (fs.existsSync(p)) return p;
  return path.join(vendorDirs[0] || '.', 'rclone' + EXE); // not found: reported later by the mounter
}

/** Default data folder for the headless server. */
function defaultDataDir() {
  if (process.env.ULTIMATE_DRIVE_DATA) return process.env.ULTIMATE_DRIVE_DATA;
  if (process.platform === 'win32') return path.join(process.env.APPDATA || os.homedir(), 'UltimateDrive', 'server');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'UltimateDrive', 'server');
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'ultimate-drive');
}

/** Open a folder in the OS file manager (headless server only; Electron uses shell.openPath). */
function openFolder(p) {
  const cmd = process.platform === 'win32' ? 'explorer' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  return new Promise((r) => execFile(cmd, [p], () => r()));
}

module.exports = { findRclone, defaultDataDir, openFolder, EXE };
