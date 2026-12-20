// Files tab: a full file browser for the drive. Talks to /fs/* on the web gateway, so it works in
// the web app (phones, tablets, any browser). In the desktop app the gateway is reached on
// localhost only when remote access is on; otherwise the tab points to the mounted drive.
const $ = (id) => document.getElementById(id);
const api = window.api;
let pasta = '/';
let buscaT = null;

const fmt = (b) => { if (!b) return '0 B'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; const i = Math.min(Math.floor(Math.log(b) / Math.log(1024)), 4); return (b / 1024 ** i).toFixed(i ? 1 : 0) + ' ' + u[i]; };
const data = (t) => (t ? new Date(t).toLocaleString() : '');
const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
const ICONES = { dir: '📁', img: '🖼️', vid: '🎬', aud: '🎵', pdf: '📕', zip: '🗜️', doc: '📄', app: '⚙️' };
const tipo = (n) => {
  if (n.type === 'dir') return 'dir';
  const e = (n.name.split('.').pop() || '').toLowerCase();
  if (/^(jpe?g|png|gif|webp|bmp|svg|avif|heic)$/.test(e)) return 'img';
  if (/^(mp4|webm|mkv|mov|m4v|avi)$/.test(e)) return 'vid';
  if (/^(mp3|m4a|ogg|opus|wav|flac|aac)$/.test(e)) return 'aud';
  if (e === 'pdf') return 'pdf';
  if (/^(zip|rar|7z|tar|gz|xz|bz2)$/.test(e)) return 'zip';
  if (/^(exe|msi|apk|dmg|pkg|deb|rpm|appimage)$/.test(e)) return 'app';
  return 'doc';
};

function toast(msg, erro) {
  const t = $('toast'); t.textContent = msg; t.className = 'toast' + (erro ? ' erro' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('oculto'), erro ? 7000 : 3500);
}

async function req(url, opts) {
  const r = await fetch(url, { credentials: 'same-origin', ...opts });
  if (r.status === 401) { location.href = '/login'; throw new Error('Sign in again.'); }
  const ct = r.headers.get('content-type') || '';
  if (ct.includes('application/json')) { const j = await r.json(); if (!j.ok) throw new Error(j.error || 'Failed'); return j.data; }
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return true;
}
const post = (op, body) => req('/fs/' + op, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function trilha() {
  const el = $('trilha'); el.textContent = '';
  const partes = pasta.split('/').filter(Boolean);
  const add = (nome, p) => { const b = document.createElement('button'); b.textContent = nome; b.onclick = () => abrir(p); el.appendChild(b); };
  add('🏠 Drive', '/');
  let acc = '';
  for (const x of partes) { acc += '/' + x; el.appendChild(document.createTextNode('›')); add(x, acc); }
}

function desenhar(itens, busca) {
  const el = $('listaArq'); el.textContent = '';
  if (!itens.length) { el.innerHTML = `<p class="vazio">${busca ? 'Nothing found.' : 'This folder is empty. Upload files or drop them here.'}</p>`; return; }
  for (const n of itens) {
    const d = document.createElement('div'); d.className = 'item-arq';
    const ic = document.createElement('span'); ic.textContent = ICONES[tipo(n)];
    const nome = document.createElement('span'); nome.className = 'nome'; nome.textContent = busca ? n.path : n.name; nome.title = n.path;
    const meta = document.createElement('span'); meta.className = 'meta'; meta.textContent = n.type === 'dir' ? '' : `${fmt(n.size)} · ${data(n.mtime)}`;
    const menu = document.createElement('span'); menu.className = 'menu';
    const bt = (txt, fn, cls) => { const b = document.createElement('button'); b.className = cls || 'sec'; b.textContent = txt; b.onclick = (e) => { e.stopPropagation(); fn(); }; menu.appendChild(b); };
    if (n.type === 'file') bt('⬇', () => baixar(n));
    bt('✎', () => renomear(n));
    bt('🗑', () => apagar(n), 'perigo');
    d.append(ic, nome, meta, menu);
    d.onclick = () => (n.type === 'dir' ? abrir(n.path) : previa(n));
    el.appendChild(d);
  }
}

async function abrir(p) {
  pasta = p || '/';
  $('busca').value = '';
  trilha();
  try { const r = await req('/fs/list?path=' + encodeURIComponent(pasta)); desenhar(r.items); }
  catch (e) { $('listaArq').innerHTML = ''; const x = document.createElement('p'); x.className = 'vazio'; x.textContent = api.web ? e.message : 'The file browser needs Remote access (Options) in the desktop app — or just open the mounted drive in your file manager.'; $('listaArq').appendChild(x); }
}

async function baixar(n) {
  const url = window.udRawUrl ? await window.udRawUrl(n.path) : '/fs/raw' + enc(n.path) + '?dl=1';
  const a = document.createElement('a'); a.href = url; a.download = n.name; document.body.appendChild(a); a.click(); a.remove();
}

async function previa(n) {
  const t = tipo(n);
  if (!['img', 'vid', 'aud', 'pdf'].includes(t)) { baixar(n); return; }
  const url = window.udRawUrl ? await window.udRawUrl(n.path) : '/fs/raw' + enc(n.path);
  const corpo = $('previaCorpo'); corpo.textContent = '';
  $('previaNome').textContent = n.name;
  let el;
  if (t === 'img') { el = document.createElement('img'); el.src = url; }
  else if (t === 'vid') { el = document.createElement('video'); el.src = url; el.controls = true; el.playsInline = true; el.autoplay = true; }
  else if (t === 'aud') { el = document.createElement('audio'); el.src = url; el.controls = true; el.autoplay = true; }
  else if (t === 'pdf') { el = document.createElement('iframe'); el.src = url; }
  corpo.appendChild(el);
  $('previa').classList.remove('oculto');
}
$('btFecharPrevia').onclick = () => { $('previa').classList.add('oculto'); $('previaCorpo').textContent = ''; };

async function renomear(n) {
  const novo = prompt('New name:', n.name);
  if (!novo || novo === n.name || /[/\\]/.test(novo)) return;
  const destino = n.path.slice(0, n.path.lastIndexOf('/')) + '/' + novo;
  try { await post('move', { from: n.path, to: destino }); toast('Renamed.'); abrir(pasta); } catch (e) { toast(e.message, true); }
}
async function apagar(n) {
  if (!confirm(`Delete "${n.name}"${n.type === 'dir' ? ' and everything inside it' : ''}? It is also deleted from Telegram.`)) return;
  try { await req('/fs/raw' + enc(n.path), { method: 'DELETE' }); toast('Deleted.'); abrir(pasta); } catch (e) { toast(e.message, true); }
}
$('btNovaPasta').onclick = async () => {
  const nome = prompt('Folder name:');
  if (!nome || /[/\\]/.test(nome)) return;
  try { await post('mkdir', { path: (pasta === '/' ? '' : pasta) + '/' + nome }); abrir(pasta); } catch (e) { toast(e.message, true); }
};
$('btAtualizarArq').onclick = () => abrir(pasta);

// ---------- uploads (with progress, sequential so Telegram is not flooded) ----------
const fila = [];
let enviando = false;
function enviar(files) {
  for (const f of files) fila.push({ f, destino: pasta });
  if (!enviando) proximo();
}
function proximo() {
  const box = $('envios');
  const item = fila.shift();
  if (!item) { enviando = false; box.textContent = ''; abrir(pasta); return; }
  enviando = true;
  const linha = document.createElement('div'); linha.className = 'transf';
  linha.innerHTML = '<div class="tnome"></div><div class="barra"><i></i></div>';
  linha.querySelector('.tnome').textContent = `⬆ ${item.f.name} (${fila.length} more in queue)`;
  box.textContent = ''; box.appendChild(linha);
  const x = new XMLHttpRequest();
  x.open('PUT', '/fs/raw' + enc((item.destino === '/' ? '' : item.destino) + '/' + item.f.name));
  x.upload.onprogress = (e) => { if (e.lengthComputable) linha.querySelector('i').style.width = (100 * e.loaded / e.total).toFixed(1) + '%'; };
  x.onload = () => { if (x.status >= 300) toast(`${item.f.name}: upload failed (${x.status})`, true); proximo(); };
  x.onerror = () => { toast(`${item.f.name}: upload failed`, true); proximo(); };
  x.send(item.f);
}
$('btEnviar').onclick = () => $('inputArquivos').click();
$('inputArquivos').onchange = (e) => { enviar([...e.target.files]); e.target.value = ''; };
const lista = $('listaArq');
lista.addEventListener('dragover', (e) => { e.preventDefault(); lista.classList.add('arrastando'); });
lista.addEventListener('dragleave', () => lista.classList.remove('arrastando'));
lista.addEventListener('drop', (e) => { e.preventDefault(); lista.classList.remove('arrastando'); enviar([...e.dataTransfer.files]); });

$('busca').addEventListener('input', () => {
  clearTimeout(buscaT);
  const q = $('busca').value.trim();
  if (q.length < 2) { buscaT = setTimeout(() => abrir(pasta), 200); return; }
  buscaT = setTimeout(async () => { try { desenhar((await req('/fs/search?q=' + encodeURIComponent(q))).items, true); } catch (e) { toast(e.message, true); } }, 250);
});

document.querySelector('.nav[data-tela="arquivos"]').addEventListener('click', () => abrir(pasta));
