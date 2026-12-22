'use strict';
const { app, BrowserWindow, ipcMain, Tray, Menu, shell, safeStorage, nativeImage, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { Engine } = require('./src/engine');
const os = require('os');
const { spawn } = require('child_process');
const { winfspInstalled, IS_WIN } = require('./src/mount');
const { createConfigStore } = require('./src/config-store');
const { criarApi, traduz } = require('./src/api');
const { criarUpdater } = require('./src/auto-update');
const { WebGateway } = require('./src/web-gateway');
const { findRclone } = require('./src/platform');

// The public build ships without an app key, so it keeps its own data folder: it can sit next
// to the personal build without sharing settings, login or index. This must run BEFORE the
// single-instance lock, because that lock is keyed on the userData path.
const VARIANTE = require('./package.json').variant || 'public';

app.disableHardwareAcceleration();

// A stray error from the Telegram library (common when the network drops) must never take the
// whole app down or leave Electron's "JavaScript error in the main process" box on screen.
const ERROS_DE_REDE = /TIMEOUT|Not connected|ECONNRESET|ETIMEDOUT|EPIPE|ENETUNREACH|socket hang up|Connection closed|disconnected/i;
process.on('uncaughtException', (e) => { try { console.error('[uncaught]', e && e.stack || e); if (engine && !ERROS_DE_REDE.test(String(e && e.message))) engine.log('Unexpected error (recovered):', e && e.message); } catch {} });
process.on('unhandledRejection', (e) => { try { console.error('[unhandled]', e && e.stack || e); if (engine && !ERROS_DE_REDE.test(String(e && e.message))) engine.log('Unexpected error (recovered):', e && e.message); } catch {} });

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

// Versão portátil: guarda tudo ao lado do .exe
const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
const dataDir = portableDir ? path.join(portableDir, 'UltimateDrive-data') : path.join(app.getPath('userData'), 'dados');
fs.mkdirSync(dataDir, { recursive: true });
const configFile = path.join(dataDir, 'config.json');
const rclonePath = findRclone(app.isPackaged ? [path.join(process.resourcesPath, 'vendor')] : [path.join(__dirname, 'vendor')]);
const iconPath = path.join(__dirname, 'assets', IS_WIN ? 'icon.ico' : 'icon.png');
const winfspMsi = app.isPackaged ? path.join(process.resourcesPath, 'vendor', 'winfsp.msi') : path.join(__dirname, 'vendor', 'winfsp.msi');

// ---------- Config with encrypted secrets (Electron safeStorage: DPAPI / Keychain / libsecret) ----------
const arqRegistro = path.join(dataDir, 'registro.log');
function registrar(line) {
  try {
    const st = fs.statSync(arqRegistro);
    if (st.size > 1024 * 1024) fs.renameSync(arqRegistro, arqRegistro + '.1');
  } catch {}
  try { fs.appendFileSync(arqRegistro, line + os.EOL); } catch {}
}
let store = null;
const loadConfig = () => { registrar(`--- Starting v${app.getVersion()} (${app.isPackaged ? 'installed' : 'dev'}) on ${process.platform}`); return store.load(); };
const saveConfig = (c) => store.save(c);

let win = null;
let tray = null;
let engine = null;
let quitting = false;
let updater = null;
let config = {};

function send(ch, data) { if (win && !win.isDestroyed() && (ch !== 'estado' || win.isVisible())) win.webContents.send(ch, data); }

function createWindow() {
  win = new BrowserWindow({
    width: 1040, height: 700, minWidth: 760, minHeight: 540,
    backgroundColor: '#070b12',
    title: 'Ultimate Drive',
    icon: iconPath,
    autoHideMenuBar: true,
    show: !process.argv.includes('--oculto'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  if (process.env.TELEDISCO_SHOT && !app.isPackaged) { // dev only: save a screenshot and exit
    win.webContents.on('did-finish-load', () => setTimeout(async () => {
      if (process.env.TELEDISCO_SHOT_TAB) {
        await win.webContents.executeJavaScript(
          `(() => { const b = document.querySelector('.nav[data-tela="${process.env.TELEDISCO_SHOT_TAB}"]'); if (b) b.click(); })()`
        ).catch(() => {});
        await new Promise((r) => setTimeout(r, 700));
      }
      fs.writeFileSync(process.env.TELEDISCO_SHOT, (await win.webContents.capturePage()).toPNG());
      quitting = true; app.exit(0);
    }, 2500));
  }
  win.on('show', () => { if (engine) send('estado', engine.state()); });
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!config.trayHintShown && tray) {
      tray.displayBalloon({ title: 'Ultimate Drive', content: 'Still running here in the tray. The drive stays mounted.', iconType: 'info' });
      config.trayHintShown = true; saveConfig(config);
    }
  });
}

let lastTrayKey = null;
function updateTray(state) {
  if (!tray) return;
  const m = state && state.mounted;
  const key = `${state && state.status || ''}|${m ? m.target : ''}`;
  if (key === lastTrayKey) return;
  lastTrayKey = key;
  tray.setToolTip(m ? `Ultimate Drive — mounted at ${m.target}` : 'Ultimate Drive');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Ultimate Drive', click: () => { win.show(); win.focus(); } },
    m ? { label: `Open ${m.target}`, click: () => shell.openPath(m.target) } : { label: 'Mount drive', enabled: state && state.status === 'conectado', click: () => doMount() },
    m ? { label: 'Unmount', click: () => engine.unmount() } : { type: 'separator' },
    { type: 'separator' },
    { label: 'Quit', click: () => quitApp() },
  ]));
}

// ---------- WinFsp (vem junto no app): sem ele a unidade fica limitada a arquivos de 50 MB ----------
let instalandoWinfsp = null;
function instalarWinfsp() {
  if (winfspInstalled()) return Promise.resolve(true);
  if (!fs.existsSync(winfspMsi)) return Promise.resolve(false);
  if (instalandoWinfsp) return instalandoWinfsp;
  engine.log('Installing WinFsp (drive component). Confirm the Windows prompt...');
  instalandoWinfsp = new Promise((resolve) => {
    const p = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'msiexec.exe'), ['/i', winfspMsi, '/passive', '/norestart'], { windowsHide: false });
    p.on('error', () => resolve(-1));
    p.on('exit', (code) => resolve(code));
  }).then((code) => {
    const ok = winfspInstalled();
    engine.log(ok ? 'WinFsp installed: the drive has no size limit.' : `WinFsp was not installed (code ${code}). The drive will run in limited mode.`);
    instalandoWinfsp = null;
    engine._emit();
    return ok;
  });
  return instalandoWinfsp;
}

async function doMount(letter) {
  if (engine.mounter.letter) return engine.state();
  // primeira montagem sem WinFsp: instala sozinho (uma vez; depois só pelo botão)
  if (IS_WIN && !winfspInstalled() && !config.winfspPerguntado) {
    config.winfspPerguntado = true; saveConfig(config);
    await instalarWinfsp();
  }
  try { return await engine.mount(letter); }
  catch (e) { engine.log('Error mounting:', e.message); throw e; }
}

async function quitApp() {
  const busy = engine && engine.server && [...engine.server.active.values()].some((a) => a.type === 'enviando' || a.type === 'recebendo');
  if (busy) {
    const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Wait', 'Quit anyway'], defaultId: 0, cancelId: 0, title: 'Upload in progress', message: 'Files are being sent to Telegram right now. If you quit, those copies are interrupted and Windows will warn that they did not finish: just copy them again later.' });
    if (r.response === 0) return;
  }
  quitting = true;
  try { if (gateway) await gateway.stop(); } catch {}
  try { await engine.shutdown(); } catch {}
  // an update that finished downloading is installed on the way out (and the app comes back)
  try { if (updater && updater.pronto()) updater.aplicar(); } catch {}
  app.quit();
}

app.whenReady().then(async () => {
  app.setAppUserModelId('io.github.gyuv.ultimatedrive');
  store = createConfigStore({ dataDir, safe: safeStorage, log: registrar });
  config = loadConfig();
  engine = new Engine({
    dataDir, rclonePath, config,
    saveConfig: (c) => { config = c; saveConfig(c); },
    log: (line) => { console.log(line); registrar(line); },
    onState: (s) => { send('estado', s); updateTray(s); if (gateway) gateway.broadcast('estado', { ...s, versao: app.getVersion(), host: 'desktop' }); },
  });
  registrarIpc();
  // depois de qualquer login (QR, telefone ou reconexão) monta a unidade sozinho
  // On macOS without macFUSE/FUSE-T, skip OS-level mounting (both nfsmount and mount_webdav hang Finder on macOS 15).
  engine.onLoggedIn = () => {
    if (config.autoMount !== false && !(process.platform === 'darwin' && !engine.state().fuse)) {
      doMount().then(() => engine.refreshLetters()).catch(() => {});
    }
  };
  createWindow();
  let trayImg = nativeImage.createFromPath(iconPath);
  if (!IS_WIN) trayImg = trayImg.resize({ width: process.platform === 'darwin' ? 18 : 22 });
  tray = new Tray(trayImg);
  tray.on('click', () => { win.show(); win.focus(); });
  updateTray(engine.state());
  engine.refreshLetters();

  // reconecta sozinho e monta se estava configurado
  try {
    await engine.resume();
  } catch (e) { engine.log('Did not reconnect:', e.message); }
  engine.refreshLetters();
});

app.on('window-all-closed', (e) => e.preventDefault()); // keep running in the tray / menu bar
app.on('activate', () => { if (win) { win.show(); win.focus(); } }); // macOS dock click
app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });
app.on('before-quit', (e) => { if (!quitting) { e.preventDefault(); quitApp(); } });

// ---------- IPC (invoke only; the renderer has no Node). Actions live in src/api.js ----------
let api = null;
let gateway = null;
const LOGIN_ITEM = { path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: ['--oculto'] };
function registrarIpc() {
  updater = criarUpdater({ versao: app.getVersion(), packaged: app.isPackaged });
  api = criarApi({
    engine, config: () => config, saveConfig: (c) => { config = c; saveConfig(c); },
    host: {
      name: 'desktop', version: app.getVersion(), variant: VARIANTE, portable: !!portableDir,
      updater,
      applyUpdate: async () => {
        if (!updater.pronto()) throw new Error('The update is not ready yet.');
        await quitApp();          // unmounts, stops uploads cleanly; installs the update on the way out
        return true;
      },
      mount: (l) => doMount(l),
      openDrive: () => {
        const t = engine.mounter.target();
        if (!t) return;
        if (process.platform === 'darwin') {
          spawn('open', [t], { detached: true, stdio: 'ignore' }).unref();
        } else {
          shell.openPath(t);
        }
      },
      openData: () => shell.openPath(dataDir),
      autoStart: process.platform === 'linux' ? null : {
        get: () => app.getLoginItemSettings(LOGIN_ITEM).openAtLogin,
        set: (v) => app.setLoginItemSettings({ openAtLogin: v, ...LOGIN_ITEM }),
      },
      installWinfsp: IS_WIN ? async () => {
        const ok = await instalarWinfsp();
        if (!ok) throw new Error('WinFsp was not installed. Try again and click "Yes" when Windows asks for permission.');
        if (engine.mounter.letter && engine.mounter.mode !== 'rclone') { const L = engine.mounter.letter; await engine.unmount(); await doMount(L); }
        return true;
      } : null,
      chooseCacheFolder: async () => {
        const r = await dialog.showOpenDialog(win, { title: 'Ultimate Drive cache folder', properties: ['openDirectory', 'createDirectory'], defaultPath: engine._pastaCache() });
        if (r.canceled || !r.filePaths[0]) return null;
        const p = r.filePaths[0];
        const t = engine.mounter.target();
        if (t && p.toUpperCase().startsWith(t.toUpperCase())) throw new Error('The cache cannot live inside the drive itself.');
        return path.join(p, 'UltimateDrive-cache');
      },
      openExternal: (url) => shell.openExternal(url).then(() => true),
      onError: (m) => { send('erro', m); if (gateway) gateway.broadcast('erro', m); },
    },
  });
  for (const [nome, fn] of Object.entries(api)) {
    ipcMain.handle(nome, async (_e, ...args) => {
      try { return { ok: true, data: await fn(...args) }; }
      catch (e) { const m = traduz(e); if (engine) engine.log('Error:', m); return { ok: false, error: m }; }
    });
  }
  // Remote access (web app for phones + LAN WebDAV): off until turned on in Options.
  gateway = new WebGateway({ engine, api, config: () => config, saveConfig: (c) => { config = c; saveConfig(c); }, rendererDir: path.join(__dirname, 'renderer'), assetsDir: path.join(__dirname, 'assets'), log: engine.log });
  gateway.start().catch((e) => engine.log('Remote access did not start:', e.message));
}
