'use strict';
const { TelegramClient, Api } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { CustomFile } = require('telegram/client/uploads');
const { computeCheck } = require('telegram/Password');
const QRCode = require('qrcode');
const bigInt = require('big-integer');
const { IndexStore, norm, parentOf, baseOf } = require('../../src/index-store');

const CHANNEL_TITLE = 'Ultimate Drive';
const CHANNEL_MARK = '#teledisco-v1';
const INDEX_FILE_NAME = 'teledisco-indice.json';
const PART_SIZE = 1900 * 1024 * 1024;
const VERSION = require('../../package.json').version;

const MIME = {
  '.txt': 'text/plain', '.html': 'text/html', '.json': 'application/json',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.gif': 'image/gif', '.webp': 'image/webp', '.mp4': 'video/mp4',
  '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.pdf': 'application/pdf',
  '.zip': 'application/zip',
};

class LocalIndexStore extends IndexStore {
  constructor() { super('ud_index'); }
  load() {
    try {
      const raw = localStorage.getItem('ud_index');
      if (!raw) return false;
      this.fromJSON(JSON.parse(raw));
      return true;
    } catch { return false; }
  }
  saveNow() {
    clearTimeout(this._saveT);
    try { localStorage.setItem('ud_index', JSON.stringify(this.toJSON())); } catch {}
  }
  changed() {
    this.rev++;
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => this.saveNow(), 500);
    if (this.onChange) this.onChange();
  }
}

function loadCfg() {
  try { return JSON.parse(localStorage.getItem('ud_config') || '{}'); } catch { return {}; }
}
function saveCfg(c) {
  try { localStorage.setItem('ud_config', JSON.stringify(c)); } catch {}
}

class StandaloneApp {
  constructor() {
    this.cfg = loadCfg();
    this.index = new LocalIndexStore();
    this.index.load();
    this.client = null;
    this.peer = null;
    this.user = null;
    this.qr = null;
    this._qrCancel = null;
    this._login = null;
    this.status = this.cfg.session && this._api() ? 'reconectando' : 'desconectado';
    this.logs = [];
    this.active = new Map();
    this.listeners = { estado: [], erro: [] };
    this._backupT = null;
    this.index.onChange = () => { this._scheduleBackup(); this._emit(); };
  }

  log(...a) {
    const line = `[${new Date().toLocaleTimeString('en-US')}] ` + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
    this.logs.push(line);
    if (this.logs.length > 100) this.logs.shift();
    this._emit();
  }

  _api() {
    if (this.cfg.apiId && this.cfg.apiHash) return { apiId: Number(this.cfg.apiId), apiHash: String(this.cfg.apiHash) };
    return null;
  }

  _emit() {
    clearTimeout(this._emitT);
    this._emitT = setTimeout(() => {
      const s = this.state();
      for (const fn of this.listeners.estado) try { fn(s); } catch {}
    }, 100);
  }

  state() {
    const k = this._api();
    return {
      status: this.status,
      semRede: false,
      user: this.user,
      hasApi: !!k,
      apiKey: k ? { source: 'user', apiId: String(k.apiId) } : { source: 'none', apiId: null },
      variante: 'public',
      versao: VERSION,
      host: 'mobile',
      phone: '',
      qr: this.qr,
      channel: this.cfg.channel ? { title: this.cfg.channel.title } : null,
      mounted: null,
      platform: 'mobile',
      mountPoint: '',
      fuse: true,
      remote: null,
      letter: '',
      cacheSizeGB: 1,
      modoEnvio: 'direto',
      pastaCache: '',
      cachePreviasMB: 0,
      cifra: { ligado: false, existe: false, desbloqueada: false, precisaSenha: false },
      freeLetters: [],
      winfsp: true,
      rclone: true,
      stats: this.index.stats(),
      activity: [...this.active.values()],
      log: this.logs.slice(-80),
      dataDir: '',
      sync: { rodando: false, progresso: null, ultimo: null, marcadas: 0, auto: false, ultimaBusca: null, modo: 'intervalo', intervaloMin: 15, horario: '03:00', proxima: null, pastas: [] },
      previas: null,
      miniaturas: { ligado: false, ativo: false, feitos: 0, total: 0, rodando: false },
    };
  }

  _newClient(session) {
    if (this.client) { try { this.client.disconnect(); } catch {} }
    const k = this._api();
    if (!k) throw new Error('App key not configured.');
    this.client = new TelegramClient(new StringSession(session === undefined ? (this.cfg.session || '') : session), k.apiId, k.apiHash, {
      connectionRetries: 8,
      autoReconnect: true,
      deviceModel: 'Ultimate Drive Mobile',
      appVersion: VERSION,
    });
    this.client.setLogLevel('error');
  }

  async resume() {
    if (!this._api() || !this.cfg.session) { this.status = 'desconectado'; this._emit(); return; }
    this.status = 'reconectando';
    this._emit();
    try {
      this._newClient();
      await this.client.connect();
      await this.client.invoke(new Api.updates.GetState());
      await this._afterLogin();
    } catch (e) {
      this.log('Reconnect failed:', e.message || e);
      this.status = 'desconectado';
      this._emit();
    }
  }

  async _afterLogin() {
    this.qr = null;
    this.cfg.session = this.client.session.save();
    const u = await this.client.getMe();
    this.user = { id: String(u.id), name: [u.firstName, u.lastName].filter(Boolean).join(' '), username: u.username || '', phone: u.phone || '' };
    this.log('Signed in as', this.user.name || this.user.phone);
    await this._ensureChannel();
    saveCfg(this.cfg);
    await this._loadRemoteIndex();
    this.status = 'conectado';
    this._emit();
  }

  async _ensureChannel() {
    if (this.cfg.channel && this.cfg.channel.id && this.cfg.channel.hash) {
      try {
        this.peer = new Api.InputPeerChannel({ channelId: bigInt(this.cfg.channel.id), accessHash: bigInt(this.cfg.channel.hash) });
        await this.client.invoke(new Api.channels.GetChannels({ id: [this.peer] }));
        return;
      } catch {}
    }
    const dialogs = await this.client.getDialogs({ limit: 100 });
    for (const d of dialogs) {
      const e = d.entity;
      if (e && e.className === 'Channel' && e.creator && e.title === CHANNEL_TITLE) {
        const full = await this.client.invoke(new Api.channels.GetFullChannel({ channel: e }));
        if (String(full.fullChat.about || '').includes(CHANNEL_MARK)) {
          this.peer = new Api.InputPeerChannel({ channelId: e.id, accessHash: e.accessHash });
          this.cfg.channel = { id: String(e.id), hash: String(e.accessHash), title: e.title };
          return;
        }
      }
    }
    const r = await this.client.invoke(new Api.channels.CreateChannel({ title: CHANNEL_TITLE, about: `Ultimate Drive storage ${CHANNEL_MARK}`, megagroup: false, broadcast: true }));
    const ch = r.chats[0];
    this.peer = new Api.InputPeerChannel({ channelId: ch.id, accessHash: ch.accessHash });
    this.cfg.channel = { id: String(ch.id), hash: String(ch.accessHash), title: ch.title };
    this.log('Private channel created:', ch.title);
  }

  async _loadRemoteIndex() {
    try {
      const msgs = await this.client.getMessages(this.peer, { limit: 30, search: INDEX_FILE_NAME });
      let best = null;
      for (const m of msgs) {
        const name = m.media && m.media.document && m.media.document.attributes && m.media.document.attributes.find((a) => a.fileName)?.fileName;
        if (name === INDEX_FILE_NAME && (!best || m.id > best.id)) best = m;
      }
      if (best && (!this.cfg.lastBackupMsgId || best.id > this.cfg.lastBackupMsgId)) {
        const buf = await this.client.downloadMedia(best, {});
        const data = JSON.parse(Buffer.from(buf).toString('utf8'));
        this.index.fromJSON(data);
        this.index.saveNow();
        this.cfg.lastBackupMsgId = best.id;
        saveCfg(this.cfg);
        this.log(`Index loaded (${this.index.stats().files} files).`);
      }
    } catch (e) { this.log('Index load:', e.message || e); }
  }

  _scheduleBackup() {
    clearTimeout(this._backupT);
    this._backupT = setTimeout(() => this.backupNow().catch(() => {}), 8000);
  }

  async backupNow() {
    if (!this.client || !this.peer) return;
    const old = this.cfg.lastBackupMsgId;
    const buf = Buffer.from(JSON.stringify(this.index.toJSON()), 'utf8');
    const file = new CustomFile(INDEX_FILE_NAME, buf.length, '', buf);
    const msg = await this.client.sendFile(this.peer, { file, forceDocument: true, caption: `Ultimate Drive index rev ${this.index.rev}` });
    this.cfg.lastBackupMsgId = msg.id;
    saveCfg(this.cfg);
    if (old && old !== msg.id) await this.client.deleteMessages(this.peer, [old], { revoke: true }).catch(() => {});
    this.log('Index saved to Telegram (rev', this.index.rev + ').');
  }

  async startQr() {
    if (this._qrCancel) return;
    const cancel = { cancelled: false };
    this._qrCancel = cancel;
    try {
      this._newClient('');
      await this.client.connect();
      this.status = 'aguardando-qr';
      this._emit();
      let scanned = false;
      const handler = (u) => { if (u instanceof Api.UpdateLoginToken) scanned = true; };
      this.client.addEventHandler(handler);
      try {
        while (!cancel.cancelled) {
          const r = await this.client.invoke(new Api.auth.ExportLoginToken({ apiId: this._api().apiId, apiHash: this._api().apiHash, exceptIds: [] }));
          if (r instanceof Api.auth.LoginTokenSuccess) { await this._afterLogin(); return { needPassword: false }; }
          if (r instanceof Api.auth.LoginTokenMigrateTo) {
            await this.client._switchDC(r.dcId);
            const r2 = await this.client.invoke(new Api.auth.ImportLoginToken({ token: r.token }));
            if (r2 instanceof Api.auth.LoginTokenSuccess) { await this._afterLogin(); return { needPassword: false }; }
          }
          if (r instanceof Api.auth.LoginToken) {
            const url = 'tg://login?token=' + Buffer.from(r.token).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
            this.qr = { dataUrl: await QRCode.toDataURL(url, { margin: 1, width: 320 }), expires: r.expires };
            this._emit();
            const waitMs = Math.max(1000, Math.min(20000, r.expires * 1000 - Date.now()));
            for (let t = 0; t < waitMs && !cancel.cancelled && !scanned; t += 400) await new Promise((res) => setTimeout(res, 400));
            scanned = false;
          }
        }
      } catch (e) {
        if (e.errorMessage === 'SESSION_PASSWORD_NEEDED') { this.status = 'aguardando-senha'; this._emit(); return { needPassword: true }; }
        throw e;
      } finally { this.client.removeEventHandler(handler); }
    } finally {
      this.qr = null;
      if (this._qrCancel === cancel) this._qrCancel = null;
    }
  }

  cancelQr() {
    if (this._qrCancel) this._qrCancel.cancelled = true;
    this.qr = null;
    if (this.status === 'aguardando-qr') this.status = 'desconectado';
    this._emit();
  }

  async sendCode(phone) {
    this.cancelQr();
    this._newClient('');
    await this.client.connect();
    const r = await this.client.sendCode(this._api(), String(phone).trim());
    this._login = { phone: String(phone).trim(), hash: r.phoneCodeHash };
    this.status = 'aguardando-codigo';
    this._emit();
    return { viaApp: r.isCodeViaApp };
  }

  async signIn(code) {
    try {
      await this.client.invoke(new Api.auth.SignIn({ phoneNumber: this._login.phone, phoneCodeHash: this._login.hash, phoneCode: String(code).trim() }));
      await this._afterLogin();
      return { needPassword: false };
    } catch (e) {
      if (e.errorMessage === 'SESSION_PASSWORD_NEEDED') { this.status = 'aguardando-senha'; this._emit(); return { needPassword: true }; }
      throw e;
    }
  }

  async checkPassword(pw) {
    const info = await this.client.invoke(new Api.account.GetPassword());
    const srp = await computeCheck(info, String(pw));
    await this.client.invoke(new Api.auth.CheckPassword({ password: srp }));
    await this._afterLogin();
    return { ok: true };
  }

  // ---------------------------------------------------------------- files
  // Streams the file from disk in 512 KB slices straight to Telegram: Safari never holds the whole
  // file in memory (the old code did, which killed uploads of videos on iPhone). Each slice is
  // retried with back-off, FLOOD_WAIT is honoured, and files above 1.9 GB become several messages.
  async _ready() {
    if (!this.client || !this.peer || this.status !== 'conectado') throw new Error('Not connected to Telegram yet. Wait a moment and try again.');
    if (!this.client.connected) { try { await this.client.connect(); } catch {} }
  }

  async _sendSlice(req, signal) {
    for (let tentativa = 0; ; tentativa++) {
      if (signal && signal.aborted) throw new Error('Upload cancelled');
      try {
        let t;
        return await Promise.race([this.client.invoke(req), new Promise((_, rej) => { t = setTimeout(() => rej(new Error('Telegram did not answer in time')), 60000); })]).finally(() => clearTimeout(t));
      }
      catch (e) {
        const espera = e.seconds ? e.seconds * 1000 + 500 : Math.min(30000, 1000 * 2 ** tentativa);
        if (tentativa >= 7) throw e;
        if (!e.seconds && !this.client.connected) { try { await this.client.connect(); } catch {} }
        await new Promise((r) => setTimeout(r, espera));
      }
    }
  }

  async _uploadPart(blob, nome, onBytes, signal) {
    const SLICE = 512 * 1024;
    const total = blob.size;
    const grande = total > 10 * 1024 * 1024;
    const nPartes = Math.max(1, Math.ceil(total / SLICE));
    const id = bigInt.randBetween('-9223372036854775808', '9223372036854775807');
    let proxima = 0;
    const worker = async () => {
      while (proxima < nPartes) {
        const i = proxima++;
        if (signal && signal.aborted) throw new Error('Upload cancelled');
        const bytes = Buffer.from(await blob.slice(i * SLICE, Math.min(total, (i + 1) * SLICE)).arrayBuffer());
        await this._sendSlice(grande
          ? new Api.upload.SaveBigFilePart({ fileId: id, filePart: i, fileTotalParts: nPartes, bytes })
          : new Api.upload.SaveFilePart({ fileId: id, filePart: i, bytes }), signal);
        onBytes(bytes.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(grande ? 4 : 2, nPartes) }, worker));
    return grande ? new Api.InputFileBig({ id, parts: nPartes, name: nome }) : new Api.InputFile({ id, parts: nPartes, name: nome, md5Checksum: '' });
  }

  async uploadFile(filePath, blob, { onProgress, signal } = {}) {
    await this._ready();
    const p = norm(filePath);
    const name = baseOf(p);
    const total = blob.size;
    const id = Math.random().toString(16).slice(2, 10);
    const t = { id, type: 'enviando', name, done: 0, total, started: Date.now() };
    this.active.set(id, t);
    this._emit();
    const parts = [];
    try {
      if (total > 0) {
        const n = Math.ceil(total / PART_SIZE);
        const ext = '.' + (name.split('.').pop() || '').toLowerCase();
        for (let i = 0; i < n; i++) {
          const pedaco = blob.slice(i * PART_SIZE, Math.min(total, (i + 1) * PART_SIZE));
          const nomeTg = n > 1 ? `${name}.parte${String(i + 1).padStart(3, '0')}` : name;
          const arquivo = await this._uploadPart(pedaco, nomeTg, (b) => { t.done += b; if (onProgress) onProgress(t.done, total); this._emit(); }, signal);
          const req = new Api.messages.SendMedia({
            peer: this.peer,
            media: new Api.InputMediaUploadedDocument({ file: arquivo, mimeType: (n === 1 && MIME[ext]) || blob.type || 'application/octet-stream', attributes: [new Api.DocumentAttributeFilename({ fileName: nomeTg })], forceFile: true }),
            message: `📁 ${p}${n > 1 ? ` (part ${i + 1}/${n})` : ''}`,
            randomId: bigInt.randBetween('-9223372036854775808', '9223372036854775807'),
          });
          const r = await this._sendSlice(req, signal);
          const msg = this.client._getResponseMessage(req, r, this.peer);
          if (!msg || !msg.id) throw new Error('Telegram did not confirm the upload');
          parts.push({ msgId: msg.id, size: pedaco.size });
        }
      }
      const old = this.index.get(p);
      if (!this.index.get(parentOf(p))) this.index.mkdirp(parentOf(p));
      this.index.putFile(p, { size: total, parts });
      if (old && old.type === 'file' && old.parts && old.parts.length) this._deleteMsgs(old.parts);
      this.log(`Sent to Telegram: ${p}`);
    } catch (e) {
      if (parts.length) this._deleteMsgs(parts);
      throw e;
    } finally {
      this.active.delete(id);
      this._emit();
    }
  }

  _peerOf(part) {
    if (!part.chat) return this.peer;
    if (part.chat.hash) return new Api.InputPeerChannel({ channelId: bigInt(part.chat.id), accessHash: bigInt(part.chat.hash) });
    return part.chat.id;
  }

  _deleteMsgs(parts) {
    // a copy shares the same Telegram messages: only delete what no file uses any more
    const emUso = new Set();
    for (const n of this.index.nodes.values()) if (n.type === 'file') for (const x of n.parts || []) if (!x.chat) emUso.add(x.msgId);
    const ids = parts.filter((x) => !x.chat && !emUso.has(x.msgId)).map((x) => x.msgId);
    if (ids.length && this.client && this.peer) this.client.deleteMessages(this.peer, ids, { revoke: true }).catch(() => {});
  }

  // Downloads into a Blob (with progress) and keeps the last few as object URLs, so opening the
  // same photo twice does not download it twice.
  async downloadUrl(filePath, { onProgress } = {}) {
    await this._ready();
    const node = this.index.get(norm(filePath));
    if (!node || node.type !== 'file') throw new Error('File not found');
    if ((node.parts || []).some((x) => x.cx)) throw new Error('This file is encrypted: open it in the desktop app.');
    this._urls = this._urls || new Map();
    const chave = node.path + '|' + node.mtime + '|' + node.size;
    if (this._urls.has(chave)) return this._urls.get(chave);
    const id = Math.random().toString(16).slice(2, 10);
    const t = { id, type: 'baixando', name: baseOf(node.path), done: 0, total: node.size || 0 };
    this.active.set(id, t); this._emit();
    try {
      const chunks = [];
      for (const part of node.parts || []) {
        const msgs = await this.client.getMessages(this._peerOf(part), { ids: [part.msgId] });
        if (!msgs || !msgs[0] || !msgs[0].media) throw new Error('This file is no longer on Telegram.');
        for await (const c of this.client.iterDownload({ file: msgs[0].media, requestSize: 512 * 1024 })) {
          chunks.push(c); t.done += c.length;
          if (onProgress) onProgress(t.done, t.total);
          this._emit();
        }
      }
      const ext = '.' + (baseOf(node.path).split('.').pop() || '').toLowerCase();
      const url = URL.createObjectURL(new Blob(chunks, { type: MIME[ext] || 'application/octet-stream' }));
      this._urls.set(chave, url);
      while (this._urls.size > 4) { const [k, v] = this._urls.entries().next().value; URL.revokeObjectURL(v); this._urls.delete(k); }
      return url;
    } finally { this.active.delete(id); this._emit(); }
  }

  fsItem(x) { return { name: baseOf(x.path), path: x.path, type: x.type, size: x.size || 0, mtime: x.mtime || 0 }; }

}

(() => {
  const app = new StandaloneApp();
  const ok = (data) => ({ ok: true, data });
  const wrap = (fn) => async (...a) => {
    try { return ok(await fn(...a)); }
    catch (e) { return { ok: false, error: e.errorMessage || e.message || String(e) }; }
  };

  window.api = {
    web: true,
    estado: wrap(() => app.state()),
    aoMudarEstado: (fn) => app.listeners.estado.push(fn),
    aoErro: (fn) => app.listeners.erro.push(fn),
    salvarChaveApi: wrap((id, hash) => {
      app.cfg.apiId = String(id).trim();
      app.cfg.apiHash = String(hash).trim().toLowerCase();
      saveCfg(app.cfg);
      app._emit();
      return { apiId: app.cfg.apiId };
    }),
    limparChaveApi: wrap(() => { delete app.cfg.apiId; delete app.cfg.apiHash; saveCfg(app.cfg); app._emit(); return true; }),
    validarChaveApi: wrap(() => true),
    qrIniciar: wrap(() => app.startQr()),
    qrCancelar: wrap(() => app.cancelQr()),
    enviarCodigo: wrap((p) => app.sendCode(p)),
    entrar: wrap((c) => app.signIn(c)),
    senha: wrap((p) => app.checkPassword(p)),
    pararReconexao: wrap(() => { app.status = 'desconectado'; app._emit(); }),
    backup: wrap(() => app.backupNow()),
    buscarMudancas: wrap(() => app._loadRemoteIndex()),
    sair: wrap(async () => {
      localStorage.removeItem('ud_config');
      localStorage.removeItem('ud_index');
      app.cfg = {}; app.user = null; app.status = 'desconectado'; app.index._reset(); app._emit();
    }),
    montar: wrap(() => app.state()),
    desmontar: wrap(() => app.state()),
    letras: wrap(() => []),
    opcoes: wrap(() => ({})),
    salvarOpcoes: wrap(() => true),
    conversas: wrap(() => []),
    salvarSync: wrap(() => app.state().sync),
    sincronizar: wrap(() => app._loadRemoteIndex()),
    cifraLigar: wrap(() => app.state().cifra),
    cifraDesligar: wrap(() => app.state().cifra),
    cifraDesbloquear: wrap(() => app.state().cifra),
    cifraTrocar: wrap(() => app.state().cifra),
    verificarAtualizacao: wrap(() => null),
    ignorarAtualizacao: wrap(() => true),
    abrirAtualizacao: wrap(() => false),
    instalarAtualizacao: wrap(() => { location.reload(); return null; }),
    progressoAtualizacao: wrap(() => null),
    reiniciarAtualizacao: wrap(() => { location.reload(); return true; }),
    limparPrevias: wrap(() => true),
    abrirUnidade: wrap(() => false),
    abrirDados: wrap(() => false),
    escolherPastaCache: wrap(() => null),
    instalarWinfsp: wrap(() => false),
    reativarPasta: wrap(() => app.state().sync),
    esquecerPasta: wrap(() => app.state().sync),
  };

  // Same file interface the web gateway offers (renderer/fs-client.js), served on-device.
  window.udfs = {
    local: true,
    async list(dir) {
      dir = norm(dir || '/');
      const n = app.index.get(dir);
      if (!n || n.type !== 'dir') throw new Error('Folder not found');
      return { path: dir, items: app.index.list(dir).map((x) => app.fsItem(x)) };
    },
    async search(q) {
      q = String(q || '').toLowerCase().trim();
      const items = [];
      if (q.length >= 2) for (const n of app.index.nodes.values()) { if (n.path !== '/' && baseOf(n.path).toLowerCase().includes(q)) { items.push(app.fsItem(n)); if (items.length >= 300) break; } }
      return { items };
    },
    async mkdir(p) { app.index.mkdir(norm(p)); return true; },
    async move(from, to) { app.index.move(norm(from), norm(to), false); return true; },
    async copy(from, to) { app.index.copy(norm(from), norm(to), false); return true; },
    async remove(p) { const removed = app.index.remove(norm(p)) || []; app._deleteMsgs(removed); return true; },
    upload(file, p, opts) { return app.uploadFile(p, file, opts); },
    url(p, opts) { return app.downloadUrl(p, opts); },
    all() { return [...app.index.nodes.values()].filter((n) => n.path !== '/').map((x) => app.fsItem(x)); },
  };

  // GramJS rejects stray promises when the phone drops the connection: log, never break the page
  addEventListener('unhandledrejection', (e) => { e.preventDefault(); app.log('Recovered from:', (e.reason && e.reason.message) || String(e.reason)); });
  // iOS freezes background tabs: reconnect as soon as the app is back on screen
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && app.client && app.status === 'conectado' && !app.client.connected) app.client.connect().catch(() => {});
  });
  addEventListener('DOMContentLoaded', () => app.resume());
})();
