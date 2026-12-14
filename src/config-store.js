'use strict';
// Persistent config with encrypted secrets. Shared by the desktop app (Electron safeStorage:
// DPAPI on Windows, Keychain on macOS, libsecret/kwallet on Linux) and the headless server
// (AES-256-GCM with a key file kept next to the data, mode 0600).
//  - if decrypting a secret fails once, the original value is kept in the file (the login is not lost);
//  - a backup copy (config.json.bak) is used if config.json gets corrupted (e.g. power loss).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SECRET_KEYS = ['apiHash', 'session', 'chaveCifra', 'remotePassword'];

function createConfigStore({ dataDir, safe, log }) {
  const configFile = path.join(dataDir, 'config.json');
  const registrar = log || (() => {});
  const naoLidos = {};

  function chaveLocal() {
    const p = path.join(dataDir, 'chave-local.bin');
    try { const k = fs.readFileSync(p); if (k.length === 32) return k; } catch {}
    const k = crypto.randomBytes(32);
    fs.writeFileSync(p, k, { mode: 0o600 });
    return k;
  }
  const safeOk = () => { try { return !!(safe && safe.isEncryptionAvailable()); } catch { return false; } };
  function cifrar(v) {
    if (safeOk()) return safe.encryptString(v).toString('base64');
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', chaveLocal(), iv);
    const d = Buffer.concat([c.update(v, 'utf8'), c.final()]);
    return 'l1:' + Buffer.concat([iv, c.getAuthTag(), d]).toString('base64');
  }
  function decifrar(enc) {
    if (enc.startsWith('l1:')) {
      const b = Buffer.from(enc.slice(3), 'base64');
      const d = crypto.createDecipheriv('aes-256-gcm', chaveLocal(), b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    }
    if (!safe) throw new Error('this secret was encrypted by the desktop app keychain');
    return safe.decryptString(Buffer.from(enc, 'base64'));
  }
  function lerArquivo() {
    for (const f of [configFile, configFile + '.bak']) {
      try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (f !== configFile) registrar('config.json unreadable: using the backup copy'); return j; }
      catch (e) { if (e.code !== 'ENOENT') registrar(`${path.basename(f)} unreadable: ${e.message}`); }
    }
    return {};
  }
  function load() {
    const raw = lerArquivo();
    const cfg = { ...raw };
    registrar(`config: data=${dataDir} keychain=${safeOk()}`);
    for (const k of SECRET_KEYS) {
      if (raw[k + 'Enc']) {
        try { cfg[k] = decifrar(raw[k + 'Enc']); }
        catch (e) { cfg[k] = ''; naoLidos[k] = raw[k + 'Enc']; registrar(`${k}: could NOT decrypt (kept in the file): ${e.message}`); }
        delete cfg[k + 'Enc'];
      }
    }
    return cfg;
  }
  function save(cfg) {
    const out = { ...cfg };
    for (const k of SECRET_KEYS) {
      if (out[k]) { out[k + 'Enc'] = cifrar(out[k]); delete naoLidos[k]; }
      else if (naoLidos[k]) out[k + 'Enc'] = naoLidos[k];
      delete out[k];
    }
    const txt = JSON.stringify(out, null, 2);
    const tmp = configFile + '.tmp';
    fs.writeFileSync(tmp, txt, { mode: 0o600 });
    fs.renameSync(tmp, configFile);
    try { fs.writeFileSync(configFile + '.bak', txt, { mode: 0o600 }); } catch {}
  }
  return { load, save, configFile };
}

module.exports = { createConfigStore, SECRET_KEYS };
