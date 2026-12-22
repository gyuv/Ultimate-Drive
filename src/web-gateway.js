'use strict';
// Remote access for every device that cannot run the desktop app (Android, iOS, ChromeOS,
// another PC, a NAS...):
//   1. Web app (PWA): the same UI as the desktop app plus a file browser, served over HTTP(S).
//      Installable from the browser ("Add to Home Screen").
//   2. WebDAV endpoint: map the drive natively from other machines/apps
//      (Windows "Map network drive", macOS Finder "Connect to Server", Linux GNOME Files/davfs2,
//      Android: Solid Explorer / CX File Explorer / Material Files, iOS: Documents by Readdle,
//      FE File Explorer, Owlfiles...).
// Both are protected: the web app by a password + session cookie, WebDAV by HTTP Basic auth.
// Neither ever listens on a non-loopback address without a password.
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { norm } = require('./index-store');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
const SESSION_TTL = 30 * 24 * 3600 * 1000;

const igual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}

class WebGateway {
  /**
   * @param {object} o
   * @param {import('./engine').Engine} o.engine
   * @param {object} o.api           action table from src/api.js
   * @param {() => object} o.config
   * @param {(c:object)=>void} o.saveConfig
   * @param {string} o.rendererDir
   * @param {string} o.assetsDir
   */
  constructor({ engine, api, config, saveConfig, rendererDir, assetsDir, log }) {
    this.engine = engine; this.api = api; this.config = config; this.saveConfig = saveConfig;
    this.rendererDir = rendererDir; this.assetsDir = assetsDir;
    this.log = log || (() => {});
    this.web = null; this.dav = null;
    this.sessions = new Map(); // token -> expires
    this.clients = new Set();  // SSE responses
    this.falhas = new Map();   // ip -> {n, until}: slows down password guessing
    engine.remoteInfo = () => this.info();
    engine.setRemote = (o) => this.configure(o);
  }

  settings() {
    const c = this.config();
    const r = c.remote || {};
    return {
      enabled: !!r.enabled,
      host: r.host || '0.0.0.0',
      port: r.port != null ? Number(r.port) : 8090,
      davPort: r.davPort != null ? Number(r.davPort) : 8091,
      davEnabled: r.davEnabled !== false,
      user: r.user || 'admin',
      tlsCert: r.tlsCert || '', tlsKey: r.tlsKey || '',
      hasPassword: !!c.remotePassword,
    };
  }

  info() {
    const s = this.settings();
    const proto = s.tlsCert ? 'https' : 'http';
    const hosts = s.host === '0.0.0.0' || s.host === '::' ? ['localhost', ...lanAddresses()] : [s.host];
    return {
      ...s,
      running: !!this.web,
      davRunning: !!this.dav,
      webUrls: this.web ? hosts.map((h) => `${proto}://${h}:${this.webPort}/`) : [],
      davUrls: this.dav ? hosts.map((h) => `${proto}://${h}:${this.davPort}/`) : [],
    };
  }

  /** Called from Options → Remote access. */
  async configure(o) {
    const c = this.config();
    c.remote = { ...(c.remote || {}) };
    for (const k of ['enabled', 'davEnabled']) if (k in o) c.remote[k] = !!o[k];
    for (const k of ['host', 'user', 'tlsCert', 'tlsKey']) if (k in o && o[k] !== undefined) c.remote[k] = String(o[k]).trim();
    for (const k of ['port', 'davPort']) if (k in o && o[k]) { const n = Number(o[k]); if (!(n > 0 && n < 65536)) throw new Error('Invalid port.'); c.remote[k] = n; }
    if (o.password) { if (String(o.password).length < 8) throw new Error('Use a password with at least 8 characters.'); c.remotePassword = String(o.password); this.sessions.clear(); }
    if (c.remote.enabled && !c.remotePassword) throw new Error('Set a password before turning remote access on.');
    this.saveConfig(c);
    await this.stop();
    if (c.remote.enabled) await this.start();
    this.engine._emit();
    return this.info();
  }

  async start({ force } = {}) {
    const s = this.settings();
    if (!s.enabled && !force) return;
    const loopback = ['127.0.0.1', 'localhost', '::1'].includes(s.host);
    if (!s.hasPassword && !loopback) throw new Error('Remote access needs a password (Options → Remote access).');
    const tls = s.tlsCert && s.tlsKey ? { cert: fs.readFileSync(s.tlsCert), key: fs.readFileSync(s.tlsKey) } : null;
    const mk = (fn) => (tls ? https.createServer(tls, fn) : http.createServer(fn));
    const listen = (srv, port) => new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(port, s.host, () => resolve(srv.address().port)); });
    this.web = mk((req, res) => this._web(req, res).catch((e) => this._erro(res, e)));
    this.web.requestTimeout = 0;
    this.webPort = await listen(this.web, s.port);
    this.log(`Web app listening on ${tls ? 'https' : 'http'}://${s.host}:${this.webPort}/`);
    if (s.davEnabled) {
      this.dav = mk((req, res) => this._dav(req, res));
      this.dav.requestTimeout = 0;
      this.davPort = await listen(this.dav, s.davPort);
      this.log(`WebDAV listening on ${tls ? 'https' : 'http'}://${s.host}:${this.davPort}/ (user: ${s.user})`);
    }
    this._ping = setInterval(() => { for (const r of this.clients) r.write(': ping\n\n'); }, 25000);
  }

  async stop() {
    clearInterval(this._ping);
    for (const r of this.clients) { try { r.end(); } catch {} }
    this.clients.clear();
    const fechar = (srv) => new Promise((r) => { if (!srv) return r(); srv.close(() => r()); if (srv.closeAllConnections) srv.closeAllConnections(); });
    await fechar(this.web); await fechar(this.dav);
    this.web = null; this.dav = null;
  }

  /** Push engine state / errors to every connected browser. */
  broadcast(evento, dados) {
    const msg = `event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`;
    for (const r of this.clients) r.write(msg);
  }

  // ---------------------------------------------------------------- auth
  _ip(req) { return req.socket.remoteAddress || ''; }
  _bloqueado(req) { const f = this.falhas.get(this._ip(req)); return f && f.until > Date.now(); }
  _falhou(req) {
    const ip = this._ip(req); const f = this.falhas.get(ip) || { n: 0, until: 0 };
    f.n++; if (f.n >= 5) { f.until = Date.now() + Math.min(15 * 60e3, 2 ** (f.n - 5) * 30e3); }
    this.falhas.set(ip, f);
  }
  _senhaOk(user, pass) {
    const s = this.settings(); const c = this.config();
    if (!s.hasPassword) return false;
    return igual(user, s.user) && igual(pass, c.remotePassword);
  }
  _cookie(req) {
    const m = /(?:^|;\s*)ud_session=([a-f0-9]{64})/.exec(req.headers.cookie || '');
    if (!m) return false;
    const exp = this.sessions.get(m[1]);
    return !!exp && exp > Date.now();
  }
  _semSenhaLocal(req) {
    // loopback-only install with no password (desktop "open in browser"): allowed from this machine only
    const ip = this._ip(req);
    return !this.settings().hasPassword && (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1');
  }
  _basic(req) {
    const m = /^Basic (.+)$/.exec(req.headers.authorization || '');
    if (!m) return null;
    const t = Buffer.from(m[1], 'base64').toString('utf8'); const i = t.indexOf(':');
    return i < 0 ? null : { user: t.slice(0, i), pass: t.slice(i + 1) };
  }

  // ---------------------------------------------------------------- web app
  _erro(res, e) {
    if (res.headersSent) { res.destroy(); return; }   // never let a cut transfer look complete
    const code = e.status || 500;
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: e.message }));
  }

  _json(res, code, obj, extra) { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(extra || {}) }); res.end(JSON.stringify(obj)); }

  _corpo(req, limite = 1024 * 1024) {
    return new Promise((resolve, reject) => {
      const parts = []; let n = 0;
      req.on('data', (d) => { n += d.length; if (n > limite) { reject(Object.assign(new Error('Request too large'), { status: 413 })); req.destroy(); } else parts.push(d); });
      req.on('end', () => { try { resolve(parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : null); } catch (e) { reject(Object.assign(e, { status: 400 })); } });
      req.on('error', reject);
    });
  }

  _estatico(res, dir, rel) {
    const f = path.join(dir, path.normalize('/' + rel).replace(/^([/\\])+/, ''));
    if (!f.startsWith(dir)) { res.writeHead(403); return res.end(); }
    fs.readFile(f, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      });
      res.end(buf);
    });
  }

  async _web(req, res) {
    const u = new URL(req.url, 'http://x');
    const p = u.pathname;
    res.setHeader('X-Frame-Options', 'DENY');

    // public: login page assets, manifest, icons, service worker
    if (p === '/login' || p === '/login.html') return this._estatico(res, this.rendererDir, 'login.html');
    if (['/manifest.webmanifest', '/sw.js', '/style.css', '/login.js', '/theme.js'].includes(p)) return this._estatico(res, this.rendererDir, p.slice(1));
    if (p.startsWith('/assets/')) return this._estatico(res, this.assetsDir, p.slice(8));
    if (p === '/auth' && req.method === 'POST') {
      if (this._bloqueado(req)) return this._json(res, 429, { ok: false, error: 'Too many attempts. Wait a few minutes.' });
      const b = (await this._corpo(req)) || {};
      if (!this._senhaOk(b.user || this.settings().user, b.password || '')) { this._falhou(req); return this._json(res, 401, { ok: false, error: 'Wrong user or password.' }); }
      this.falhas.delete(this._ip(req));
      const t = crypto.randomBytes(32).toString('hex');
      this.sessions.set(t, Date.now() + SESSION_TTL);
      const secure = this.settings().tlsCert ? '; Secure' : '';
      return this._json(res, 200, { ok: true }, { 'Set-Cookie': `ud_session=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL / 1000}${secure}` });
    }

    const autorizado = this._cookie(req) || this._semSenhaLocal(req);
    if (!autorizado) {
      if (p === '/' || p.endsWith('.html')) { res.writeHead(302, { Location: '/login' }); return res.end(); }
      return this._json(res, 401, { ok: false, error: 'Sign in again.' });
    }
    if (p === '/logout' && req.method === 'POST') {
      const m = /ud_session=([a-f0-9]{64})/.exec(req.headers.cookie || ''); if (m) this.sessions.delete(m[1]);
      return this._json(res, 200, { ok: true }, { 'Set-Cookie': 'ud_session=; Path=/; Max-Age=0' });
    }
    if (p === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(`event: estado\ndata: ${JSON.stringify(await this.api.estado())}\n\n`);
      this.clients.add(res);
      req.on('close', () => this.clients.delete(res));
      return;
    }
    if (p.startsWith('/api/') && req.method === 'POST') {
      // CSRF: cookies are SameSite=Strict and we also require a same-origin JSON request
      if (!/application\/json/.test(req.headers['content-type'] || '')) return this._json(res, 415, { ok: false, error: 'JSON only' });
      const nome = p.slice(5);
      const fn = Object.prototype.hasOwnProperty.call(this.api, nome) ? this.api[nome] : null;
      if (!fn) return this._json(res, 404, { ok: false, error: 'Unknown action' });
      const args = (await this._corpo(req)) || [];
      try { return this._json(res, 200, { ok: true, data: await fn(...(Array.isArray(args) ? args : [args])) }); }
      catch (e) { const { traduz } = require('./api'); return this._json(res, 200, { ok: false, error: traduz(e) }); }
    }
    if (p.startsWith('/fs/')) return this._arquivos(req, res, u);
    if (p === '/' || p === '/index.html') return this._estatico(res, this.rendererDir, 'index.html');
    return this._estatico(res, this.rendererDir, p.slice(1));
  }

  // ---------------------------------------------------------------- file browser API
  async _arquivos(req, res, u) {
    const eng = this.engine;
    if (!eng.server) return this._json(res, 409, { ok: false, error: 'Not signed in to Telegram yet.' });
    const op = u.pathname.slice(4);
    if (op === 'list' && req.method === 'GET') {
      const dir = norm(u.searchParams.get('path') || '/');
      const n = eng.index.get(dir);
      if (!n || n.type !== 'dir') return this._json(res, 404, { ok: false, error: 'Folder not found' });
      const itens = eng.index.list(dir).map((x) => ({ name: x.path.split('/').pop(), path: x.path, type: x.type, size: x.size || 0, mtime: x.mtime || 0 }));
      itens.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.type === 'dir' ? -1 : 1));
      return this._json(res, 200, { ok: true, data: { path: dir, items: itens } });
    }
    if (op === 'search' && req.method === 'GET') {
      const q = String(u.searchParams.get('q') || '').toLowerCase().trim();
      if (q.length < 2) return this._json(res, 200, { ok: true, data: { items: [] } });
      const out = [];
      for (const x of eng.index.nodes.values()) { if (x.path !== '/' && x.path.split('/').pop().toLowerCase().includes(q)) { out.push({ name: x.path.split('/').pop(), path: x.path, type: x.type, size: x.size || 0, mtime: x.mtime || 0 }); if (out.length >= 300) break; } }
      return this._json(res, 200, { ok: true, data: { items: out } });
    }
    if (op === 'recent' && req.method === 'GET') {
      const out = [];
      for (const x of eng.index.nodes.values()) if (x.type === 'file') out.push({ name: x.path.split('/').pop(), path: x.path, type: x.type, size: x.size || 0, mtime: x.mtime || 0 });
      out.sort((a, b) => b.mtime - a.mtime);
      return this._json(res, 200, { ok: true, data: { items: out.slice(0, 200) } });
    }
    // everything else goes to the local WebDAV server, which does the real Telegram work
    const metodo = { raw: req.method, mkdir: 'MKCOL', move: 'MOVE', copy: 'COPY' }[op.split('/')[0]];
    if (!metodo) return this._json(res, 404, { ok: false, error: 'Unknown file operation' });
    let alvo, headers = {};
    if (op.startsWith('raw/')) {
      if (!['GET', 'HEAD', 'PUT', 'DELETE'].includes(req.method)) return this._json(res, 405, { ok: false, error: 'Method not allowed' });
      alvo = '/' + op.slice(4);
      for (const h of ['range', 'content-length', 'content-type', 'if-none-match']) if (req.headers[h]) headers[h] = req.headers[h];
    } else {
      if (req.method !== 'POST') return this._json(res, 405, { ok: false, error: 'Use POST' });
      const b = (await this._corpo(req)) || {};
      const enc = (x) => norm(x).split('/').map(encodeURIComponent).join('/');
      alvo = enc(b.path || b.from || '/');
      if (b.to) { headers.destination = enc(b.to); headers.overwrite = b.overwrite ? 'T' : 'F'; }
    }
    const fwd = http.request({ host: '127.0.0.1', port: eng.server.port, method: metodo, path: alvo, headers: { ...headers, authorization: `Bearer ${eng.token}` } }, (r) => {
      const h = { ...r.headers };
      if (metodo === 'GET' && u.searchParams.get('dl') === '1') h['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(decodeURIComponent(alvo.split('/').pop()))}`;
      res.writeHead(r.statusCode, h); r.pipe(res);
      r.on('aborted', () => res.destroy());
      r.on('error', () => res.destroy());
    });
    fwd.on('error', (e) => this._erro(res, e));
    if (metodo === 'PUT') req.pipe(fwd); else { if (op.startsWith('raw/')) req.resume(); fwd.end(); }
    res.on('close', () => { if (!res.writableFinished) fwd.destroy(); });
  }

  // ---------------------------------------------------------------- WebDAV (LAN)
  _dav(req, res) {
    const eng = this.engine;
    const b = this._basic(req);
    if (this._bloqueado(req)) { res.writeHead(429); return res.end(); }
    if (!b || !this._senhaOk(b.user, b.pass)) {
      if (b) this._falhou(req);
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Ultimate Drive", charset="UTF-8"' });
      return res.end();
    }
    if (!eng.server) { res.writeHead(503, { 'Retry-After': '10' }); return res.end('Not signed in to Telegram yet.'); }
    const headers = { ...req.headers, authorization: `Bearer ${eng.token}` };
    delete headers.host;
    const fwd = http.request({ host: '127.0.0.1', port: eng.server.port, method: req.method, path: req.url, headers }, (r) => {
      res.writeHead(r.statusCode, r.headers); r.pipe(res);
      r.on('aborted', () => res.destroy());
      r.on('error', () => res.destroy());
    });
    fwd.on('error', () => { if (res.headersSent) return res.destroy(); res.writeHead(502); res.end(); });
    req.pipe(fwd);
    res.on('close', () => { if (!res.writableFinished) fwd.destroy(); });
  }
}

module.exports = { WebGateway, lanAddresses };
