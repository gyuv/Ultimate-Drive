// One file interface for every front end. The files screen only talks to `window.udfs`:
//  - in a browser served by Ultimate Drive (desktop remote access, server, Docker) it is this HTTP
//    client for the gateway's /fs/* API;
//  - in the stand-alone web app (GitHub Pages, Android/iOS packages) mobile/standalone/bridge.js
//    sets its own `window.udfs` first, which talks to Telegram from the device itself.
(() => {
  if (window.udfs) return;
  const enc = (p) => p.split('/').map(encodeURIComponent).join('/');

  async function req(url, opts = {}) {
    let r;
    try { r = await fetch(url, { credentials: 'same-origin', ...opts }); }
    catch { throw new Error('No connection to the Ultimate Drive server.'); }
    if (r.status === 401) { location.href = '/login'; throw new Error('Sign in again.'); }
    const ct = r.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || 'Failed');
      return j.data;
    }
    if (!r.ok) throw new Error(r.status === 404 ? 'Not found' : r.status === 412 ? 'Something with that name already exists' : `Server answered ${r.status}`);
    return true;
  }
  const post = (op, body) => req('/fs/' + op, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  window.udfs = {
    local: false,
    list: (p) => req('/fs/list?path=' + encodeURIComponent(p || '/')),
    recent: () => req('/fs/recent'),
    search: (q) => req('/fs/search?q=' + encodeURIComponent(q)),
    mkdir: (p) => post('mkdir', { path: p }),
    move: (from, to) => post('move', { from, to }),
    copy: (from, to) => post('copy', { from, to }),
    remove: (p) => req('/fs/raw' + enc(p), { method: 'DELETE' }),
    url: async (p, { download } = {}) => '/fs/raw' + enc(p) + (download ? '?dl=1' : ''),
    // XHR (not fetch) because only XHR reports upload progress in every browser, Safari included.
    upload(file, p, { onProgress, signal } = {}) {
      return new Promise((resolve, reject) => {
        const x = new XMLHttpRequest();
        x.open('PUT', '/fs/raw' + enc(p));
        x.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
        x.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded, e.total); };
        x.onload = () => {
          if (x.status === 401) { location.href = '/login'; return reject(new Error('Sign in again.')); }
          if (x.status >= 200 && x.status < 300) return resolve(true);
          let m = x.responseText && x.responseText.length < 300 ? x.responseText : '';
          try { m = JSON.parse(m).error || m; } catch {}
          reject(new Error(m || `Upload failed (server answered ${x.status})`));
        };
        x.onerror = () => reject(new Error('Connection lost during upload. Keep the screen on and try again.'));
        x.onabort = () => reject(new Error('Upload cancelled'));
        if (signal) signal.addEventListener('abort', () => x.abort());
        x.send(file);
      });
    },
  };
})();
