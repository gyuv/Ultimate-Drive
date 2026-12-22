// Files screen: a complete file manager for the drive — grid, list and gallery views, sorting,
// type filters, recent files, search, multi-select, drag & drop (upload and move), context menu,
// keyboard shortcuts, a resumable upload queue and a full-screen viewer.
// Everything goes through window.udfs (renderer/fs-client.js or the stand-alone bridge).
import { fmt, quando, icone, el, toast, perguntar, confirmar, escolherPasta } from './ui.js';

const $ = (id) => document.getElementById(id);
const fs = window.udfs;
const LS = (k, d) => { try { return JSON.parse(localStorage.getItem('ud_' + k)) ?? d; } catch { return d; } };
const salvarLS = (k, v) => { try { localStorage.setItem('ud_' + k, JSON.stringify(v)); } catch {} };
const toque = matchMedia('(hover: none)').matches;

// ---------------------------------------------------------------- state
let pasta = '/';
let modo = 'pasta';                      // pasta | busca | recentes
let itens = [];                          // what the server returned
let exibidos = [];                       // after filter + sort (what is on screen, in order)
let vista = LS('vista', 'grade');
let ordem = LS('ordem', { campo: 'nome', dir: 1, pastasPrimeiro: true });
let filtro = '';
let sel = new Set();
let ancora = -1;
let foco = -1;
let selecionando = false;
let pedido = 0;                          // ignores answers to older list requests
let buscaT = null;

// ---------------------------------------------------------------- file kinds
const EXT = {
  img: /^(jpe?g|png|gif|webp|bmp|svg|avif|heic|heif|tiff?|ico)$/,
  vid: /^(mp4|webm|mkv|mov|m4v|avi|wmv|flv|3gp|mpe?g|ts)$/,
  aud: /^(mp3|m4a|ogg|oga|opus|wav|flac|aac|wma|aiff?)$/,
  pdf: /^pdf$/,
  zip: /^(zip|rar|7z|tar|gz|tgz|xz|bz2|zst|iso)$/,
  app: /^(exe|msi|apk|aab|dmg|pkg|deb|rpm|appimage|ipa|bat|sh)$/,
  code: /^(js|mjs|ts|tsx|jsx|json|py|rb|go|rs|java|kt|c|h|cpp|cs|php|html?|css|scss|xml|ya?ml|toml|ini|sql|swift|lua|r)$/,
};
const extDe = (nome) => { const i = nome.lastIndexOf('.'); return i > 0 ? nome.slice(i + 1).toLowerCase() : ''; };
const tipo = (n) => {
  if (n.type === 'dir') return 'dir';
  const e = extDe(n.name);
  for (const [k, re] of Object.entries(EXT)) if (re.test(e)) return k;
  return 'doc';
};
const ICONE = { dir: 'folder', img: 'img', vid: 'vid', aud: 'aud', pdf: 'pdf', zip: 'zip', app: 'app', code: 'code', doc: 'doc' };
const NOME_TIPO = { dir: 'Folder', img: 'Image', vid: 'Video', aud: 'Audio', pdf: 'PDF document', zip: 'Archive', app: 'App / installer', code: 'Code', doc: 'Document' };
const TEXTO = /^(txt|md|markdown|log|csv|tsv|srt|vtt|nfo|ini|cfg|conf|env)$/;
const previsivel = (n) => { const t = tipo(n); return ['img', 'vid', 'aud', 'pdf', 'code'].includes(t) || TEXTO.test(extDe(n.name)); };
const filtroBate = (n) => !filtro || filtro === 'recentes' || (filtro === 'doc' ? ['doc', 'pdf', 'code'].includes(tipo(n)) : tipo(n) === filtro);
const juntar = (dir, nome) => (dir === '/' ? '' : dir) + '/' + nome;
const paiDe = (p) => p.slice(0, p.lastIndexOf('/')) || '/';
const nomeValido = (n) => n && !/[/\\]/.test(n) && n !== '.' && n !== '..';

// ---------------------------------------------------------------- loading
function esqueleto() {
  const l = $('listaArq'); l.textContent = '';
  for (let i = 0; i < (vista === 'lista' ? 8 : 10); i++) l.appendChild(el('div', 'esqueleto'));
}

async function abrir(p, { historico = true, manterSel = false } = {}) {
  const mudou = p !== pasta || modo !== 'pasta';
  pasta = p || '/';
  modo = filtro === 'recentes' ? 'recentes' : 'pasta';
  if ($('busca').value && !manterSel) $('busca').value = '';
  if (!manterSel) limparSel();
  if (historico && mudou) history.pushState({ udPasta: pasta }, '', '#f=' + encodeURIComponent(pasta));
  trilha();
  const meu = ++pedido;
  if (!itens.length || mudou) esqueleto();
  try {
    const r = modo === 'recentes' ? await recentes() : await fs.list(pasta);
    if (meu !== pedido) return;
    itens = r.items;
    desenhar();
  } catch (e) {
    if (meu !== pedido) return;
    if (/not found/i.test(e.message) && pasta !== '/') { toast('That folder no longer exists.', true); return abrir(paiDe(pasta), { historico: false }); }
    erroLista(e);
  }
}
const recarregar = () => (modo === 'busca' ? buscar($('busca').value.trim()) : abrir(pasta, { historico: false, manterSel: true }));

async function recentes() {
  if (fs.recent) return fs.recent();
  if (fs.all) return { items: fs.all().filter((x) => x.type === 'file').sort((a, b) => b.mtime - a.mtime).slice(0, 200) };
  return { items: [] };
}

function erroLista(e) {
  const l = $('listaArq'); l.textContent = '';
  const box = el('div', 'erro-arq');
  const msg = window.api && window.api.web ? e.message
    : 'The file browser needs Remote access (Options) in the desktop app — or open the mounted drive in your file manager.';
  box.append(el('b', '', 'Could not open this folder'), el('span', '', msg));
  const bt = el('button', 'sec', 'Try again'); bt.onclick = () => abrir(pasta, { historico: false });
  box.appendChild(bt);
  l.appendChild(box);
  $('resumoArq').textContent = '';
}

async function buscar(q) {
  if (q.length < 2) { if (modo === 'busca') abrir(pasta, { historico: false }); return; }
  modo = 'busca';
  limparSel();
  trilha();
  const meu = ++pedido;
  try {
    const r = await fs.search(q);
    if (meu !== pedido) return;
    itens = r.items;
    desenhar();
  } catch (e) { if (meu === pedido) erroLista(e); }
}

// ---------------------------------------------------------------- header
function trilha() {
  const t = $('trilha'); t.textContent = '';
  const add = (nome, p, ic) => {
    const b = el('button'); if (ic) b.appendChild(icone(ic)); b.appendChild(el('span', '', nome));
    b.onclick = () => { if (filtro === 'recentes') definirFiltro(''); abrir(p); };
    b.dataset.drop = p;
    t.appendChild(b);
  };
  add('Drive', '/', 'home');
  let acc = '';
  const partes = pasta.split('/').filter(Boolean);
  for (const x of partes.slice(0, -1)) { acc += '/' + x; t.appendChild(icone('chev', 'sep')); add(x, acc); }
  const titulo = modo === 'busca' ? `Results for “${$('busca').value.trim()}”` : modo === 'recentes' ? 'Recent files' : (partes.length ? partes[partes.length - 1] : 'Drive');
  $('tituloPasta').textContent = titulo;
  $('btSubir').classList.toggle('oculto', modo === 'pasta' && pasta === '/');
  if (!partes.length) t.lastChild.querySelector('span').textContent = 'Home';
}

// ---------------------------------------------------------------- sorting & drawing
function ordenar(lista) {
  const { campo, dir, pastasPrimeiro } = ordem;
  const cmpNome = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  const f = {
    nome: cmpNome,
    data: (a, b) => (a.mtime - b.mtime) || cmpNome(a, b),
    tamanho: (a, b) => (a.size - b.size) || cmpNome(a, b),
    tipo: (a, b) => tipo(a).localeCompare(tipo(b)) || extDe(a.name).localeCompare(extDe(b.name)) || cmpNome(a, b),
  }[campo] || cmpNome;
  return lista.slice().sort((a, b) => {
    if (pastasPrimeiro && a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return f(a, b) * dir;
  });
}

function desenhar() {
  const l = $('listaArq');
  exibidos = modo === 'recentes' ? itens.slice() : ordenar(itens.filter(filtroBate));
  if (modo === 'recentes' && ordem.campo !== 'data') exibidos = ordenar(exibidos);
  l.className = `lista-arq vista-${vista}${selecionando ? ' selecionando' : ''}`;
  l.textContent = '';
  if (!exibidos.length) { vazio(l); $('resumoArq').textContent = ''; return; }
  if (vista === 'lista') l.appendChild(cabecalhoLista());
  const frag = document.createDocumentFragment();
  exibidos.forEach((n, i) => frag.appendChild(item(n, i)));
  l.appendChild(frag);
  observarCapas();
  const nd = exibidos.filter((x) => x.type === 'dir').length;
  const nf = exibidos.length - nd;
  const tam = exibidos.reduce((a, x) => a + (x.type === 'file' ? x.size : 0), 0);
  $('resumoArq').textContent = [nd && `${nd} folder${nd > 1 ? 's' : ''}`, nf && `${nf} file${nf > 1 ? 's' : ''}`, nf && fmt(tam)].filter(Boolean).join(' · ');
  if (foco >= exibidos.length) foco = exibidos.length - 1;
  marcarSel();
}

function vazio(l) {
  const box = el('div', 'vazio-arq');
  const arte = el('div', 'arte'); arte.append(el('span'), el('span'), el('span'));
  arte.lastChild.appendChild(icone(modo === 'busca' ? 'search' : filtro ? ICONE[filtro] || 'clock' : 'upload'));
  box.appendChild(arte);
  if (modo === 'busca') box.append(el('b', '', 'Nothing matches'), el('span', '', 'Try another word — search looks at every folder in the drive.'));
  else if (modo === 'recentes') box.append(el('b', '', 'No files yet'), el('span', '', 'Files you upload show up here, newest first.'));
  else if (filtro && itens.length) {
    box.append(el('b', '', 'Nothing of this kind here'), el('span', '', `This folder has ${itens.length} item${itens.length > 1 ? 's' : ''} of other kinds.`));
    const a = el('div', 'acoes'); const b = el('button', 'sec', 'Show everything'); b.onclick = () => definirFiltro(''); a.appendChild(b); box.appendChild(a);
  } else {
    box.append(el('b', '', 'This folder is empty'), el('span', '', toque ? 'Tap Upload to add photos, videos or any file.' : 'Drop files anywhere on this page, or use Upload.'));
    const a = el('div', 'acoes');
    const b1 = el('button', 'prim'); b1.append(icone('upload'), el('span', '', 'Upload files')); b1.onclick = () => $('inputArquivos').click();
    const b2 = el('button', 'sec'); b2.append(icone('newfolder'), el('span', '', 'New folder')); b2.onclick = novaPasta;
    a.append(b1, b2); box.appendChild(a);
  }
  l.appendChild(box);
}

function cabecalhoLista() {
  const c = el('div', 'lista-cab');
  c.appendChild(el('span'));
  const col = (txt, campo, cls) => {
    const b = el('button', cls || '', txt);
    if (ordem.campo === campo) { b.classList.add('ativo'); if (ordem.dir < 0) b.classList.add('desc'); }
    b.onclick = () => { ordem = { ...ordem, campo, dir: ordem.campo === campo ? -ordem.dir : 1 }; salvarLS('ordem', ordem); atualizarMenuOrdem(); desenhar(); };
    c.appendChild(b);
  };
  col('Name', 'nome'); col('Kind', 'tipo', 'tipo-col'); col('Size', 'tamanho', 'dir'); col('Modified', 'data');
  c.appendChild(el('span'));
  return c;
}

function item(n, i) {
  const t = tipo(n);
  const d = el('div', 'arq');
  d.dataset.i = i;
  d.dataset.t = t;
  d.draggable = !toque;
  d.setAttribute('role', 'button');
  const ms = el('span', 'marca-sel'); ms.appendChild(icone('check')); ms.dataset.acao = 'sel';
  const capa = el('div', 'capa');
  capa.appendChild(icone(ICONE[t], 'ic'));
  const ext = extDe(n.name);
  if (t !== 'dir' && ext && ext.length <= 5) capa.appendChild(el('span', 'tipo-ext', ext));
  if (t === 'img' && !fs.local && n.size && n.size < 12 * 1048576) capa.dataset.capa = n.path;
  const nomeCol = el('div', 'nome-col');
  nomeCol.appendChild(icone(ICONE[t], 'ic'));
  const nm = el('div');
  nm.appendChild(el('span', 'nome', n.name)).title = n.path;
  if (modo !== 'pasta') nm.appendChild(el('span', 'caminho-busca', paiDe(n.path) === '/' ? 'Drive' : paiDe(n.path).slice(1).replace(/\//g, ' › ')));
  nomeCol.appendChild(nm);
  const meta = el('span', 'meta', n.type === 'dir' ? 'Folder' : `${fmt(n.size)} · ${quando(n.mtime)}`);
  const mais = el('button', 'icone mais'); mais.appendChild(icone('more')); mais.title = 'More actions'; mais.dataset.acao = 'menu';
  d.append(ms, capa, nomeCol, el('span', 'tipo-col', ext && t !== 'dir' ? `${NOME_TIPO[t]} · ${ext.toUpperCase()}` : NOME_TIPO[t]),
    el('span', 'tam-col', n.type === 'dir' ? '—' : fmt(n.size)), el('span', 'data-col', quando(n.mtime)), meta, mais);
  return d;
}

// lazy thumbnails for photos (only via the gateway: the stand-alone app would download every photo)
let obs = null;
let carregando = 0;
const filaCapas = [];
function observarCapas() {
  if (obs) obs.disconnect();
  filaCapas.length = 0;
  if (fs.local || !('IntersectionObserver' in window)) return;
  obs = new IntersectionObserver((ents) => {
    for (const e of ents) if (e.isIntersecting) { obs.unobserve(e.target); filaCapas.push(e.target); }
    puxarCapas();
  }, { rootMargin: '300px' });
  document.querySelectorAll('#listaArq [data-capa]').forEach((c) => obs.observe(c));
}
function puxarCapas() {
  while (carregando < 4 && filaCapas.length) {
    const c = filaCapas.shift();
    if (!c.isConnected) continue;
    carregando++;
    const img = new Image();
    img.decoding = 'async';
    img.alt = '';
    const fim = () => { carregando--; puxarCapas(); };
    img.onload = () => { img.classList.add('ok'); fim(); };
    img.onerror = () => { img.remove(); fim(); };
    fs.url(c.dataset.capa).then((u) => { img.src = u; c.appendChild(img); }).catch(fim);
  }
}

// ---------------------------------------------------------------- selection
function marcarSel() {
  document.querySelectorAll('#listaArq .arq').forEach((d) => {
    const i = +d.dataset.i;
    d.classList.toggle('sel', sel.has(exibidos[i] && exibidos[i].path));
    d.classList.toggle('foco', i === foco);
  });
  const n = sel.size;
  $('barraSelecao').classList.toggle('oculto', !n && !selecionando);
  $('txtSelecao').textContent = n ? `${n} selected` : 'Tap items to select';
  ['btSelBaixar', 'btSelMover', 'btSelCopiar', 'btSelApagar'].forEach((id) => { $(id).disabled = !n; });
  $('btSelBaixar').disabled = !n || [...sel].some((p) => (achar(p) || {}).type === 'dir');
  $('btSelecionar').classList.toggle('ativo', selecionando);
}
function limparSel() { sel.clear(); ancora = -1; selecionando = false; $('listaArq').classList.remove('selecionando'); marcarSel(); }
const achar = (p) => exibidos.find((x) => x.path === p) || itens.find((x) => x.path === p);
const selecionados = () => [...sel].map(achar).filter(Boolean);
function alternar(i, { faixa = false, unico = false } = {}) {
  const n = exibidos[i]; if (!n) return;
  if (faixa && ancora >= 0) {
    const [a, b] = [Math.min(ancora, i), Math.max(ancora, i)];
    for (let k = a; k <= b; k++) sel.add(exibidos[k].path);
  } else if (unico) { sel.clear(); sel.add(n.path); ancora = i; }
  else { sel.has(n.path) ? sel.delete(n.path) : sel.add(n.path); ancora = i; }
  foco = i;
  marcarSel();
}

// ---------------------------------------------------------------- opening & viewer
function abrirItem(n) {
  if (n.type === 'dir') { if (filtro === 'recentes') definirFiltro(''); return abrir(n.path); }
  if (modo !== 'pasta' && !exibidos.includes(n)) return;
  previa(n);
}

let atualPrevia = null;
let previaPedido = 0;
async function previa(n) {
  atualPrevia = n;
  const meu = ++previaPedido;
  const corpo = $('previaCorpo'); corpo.textContent = '';
  $('previaNome').textContent = n.name;
  $('previaMeta').textContent = `${fmt(n.size)} · ${quando(n.mtime)}`;
  $('previa').classList.remove('oculto');
  const arquivos = exibidos.filter((x) => x.type === 'file');
  const pos = arquivos.indexOf(n);
  $('btPreviaAnt').classList.toggle('oculto', pos <= 0);
  $('btPreviaProx').classList.toggle('oculto', pos < 0 || pos >= arquivos.length - 1);
  if (!previsivel(n)) return semPrevia(n);
  let barra = null;
  if (fs.local) {
    const c = el('div', 'previa-carregando'); c.append(el('span', '', 'Fetching from Telegram…'));
    barra = el('div', 'barra'); barra.appendChild(el('i')); c.appendChild(barra); corpo.appendChild(c);
  }
  let url;
  try { url = await fs.url(n.path, { onProgress: (d, t) => { if (barra && t) barra.firstChild.style.width = (100 * d / t).toFixed(1) + '%'; } }); }
  catch (e) { if (meu === previaPedido) { corpo.textContent = ''; semPrevia(n, e.message); } return; }
  if (meu !== previaPedido) return;
  corpo.textContent = '';
  const t = tipo(n);
  let m;
  if (t === 'img') { m = new Image(); m.alt = n.name; m.src = url; m.onerror = () => { corpo.textContent = ''; semPrevia(n, 'This browser cannot show this image format.'); }; }
  else if (t === 'vid') { m = document.createElement('video'); m.src = url; m.controls = true; m.playsInline = true; m.autoplay = true; m.onerror = () => { corpo.textContent = ''; semPrevia(n, 'This browser cannot play this video format.'); }; }
  else if (t === 'aud') { m = document.createElement('audio'); m.src = url; m.controls = true; m.autoplay = true; }
  else if (t === 'pdf') { m = document.createElement('iframe'); m.src = url; m.title = n.name; }
  else {
    if (n.size > 2 * 1048576) return semPrevia(n, 'Too large to preview as text.');
    m = el('pre', '', 'Loading…');
    fetch(url, { credentials: 'same-origin' }).then((r) => r.text()).then((x) => { if (meu === previaPedido) m.textContent = x; }).catch(() => { m.textContent = 'Could not load the text.'; });
  }
  corpo.appendChild(m);
}
function semPrevia(n, motivo) {
  const box = el('div', 'previa-sem');
  box.appendChild(icone(ICONE[tipo(n)]));
  box.appendChild(el('b', '', n.name));
  box.appendChild(el('span', '', motivo || 'No preview for this kind of file.'));
  const b = el('button', 'prim'); b.append(icone('download'), el('span', '', `Download · ${fmt(n.size)}`)); b.onclick = () => baixar([n]);
  box.appendChild(b);
  $('previaCorpo').appendChild(box);
}
function fecharPrevia() {
  previaPedido++;
  $('previa').classList.add('oculto');
  $('previaCorpo').querySelectorAll('video,audio').forEach((m) => { m.pause(); m.removeAttribute('src'); m.load(); });
  $('previaCorpo').textContent = '';
  atualPrevia = null;
}
function passoPrevia(d) {
  if (!atualPrevia) return;
  const arquivos = exibidos.filter((x) => x.type === 'file');
  const i = arquivos.indexOf(atualPrevia) + d;
  if (i >= 0 && i < arquivos.length) previa(arquivos[i]);
}
$('btFecharPrevia').onclick = fecharPrevia;
$('btPreviaAnt').onclick = () => passoPrevia(-1);
$('btPreviaProx').onclick = () => passoPrevia(1);
$('btPreviaBaixar').onclick = () => atualPrevia && baixar([atualPrevia]);
{ // swipe between files on touch screens
  let x0 = null, y0 = 0;
  $('previaCorpo').addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') { x0 = e.clientX; y0 = e.clientY; } });
  $('previaCorpo').addEventListener('pointerup', (e) => {
    if (x0 === null) return;
    const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) passoPrevia(dx < 0 ? 1 : -1);
    else if (dy > 110 && Math.abs(dy) > Math.abs(dx) * 1.5) fecharPrevia();
  });
}

// ---------------------------------------------------------------- actions
async function baixar(lista) {
  const arquivos = lista.filter((n) => n.type === 'file');
  for (const n of arquivos) {
    try {
      let url;
      if (fs.local) {
        const t = novaTransf({ nome: n.name, total: n.size, tipo: 'down' });
        try { url = await fs.url(n.path, { onProgress: (d) => { t.loaded = d; desenharBandeja(); } }); t.status = 'feito'; }
        catch (e) { t.status = 'falhou'; t.erro = e.message; throw e; } finally { desenharBandeja(); }
      } else url = await fs.url(n.path, { download: true });
      const a = el('a'); a.href = url; a.download = n.name; a.rel = 'noopener';
      document.body.appendChild(a); a.click(); a.remove();
      if (arquivos.length > 1) await new Promise((r) => setTimeout(r, 600));
    } catch (e) { toast(`${n.name}: ${e.message}`, true); }
  }
}

async function renomear(n) {
  const novo = await perguntar(n.type === 'dir' ? 'Rename folder' : 'Rename file', n.name, { okTxt: 'Rename' });
  if (!novo || novo === n.name) return;
  if (!nomeValido(novo)) return toast('Names cannot contain / or \\.', true);
  try { await fs.move(n.path, juntar(paiDe(n.path), novo)); toast('Renamed.'); recarregar(); }
  catch (e) { toast(e.message, true); }
}

async function apagar(lista) {
  if (!lista.length) return;
  const um = lista.length === 1 ? lista[0] : null;
  const temPasta = lista.some((n) => n.type === 'dir');
  const ok = await confirmar(
    um ? `Delete “${um.name}”?` : `Delete ${lista.length} items?`,
    `${temPasta ? 'Folders are deleted with everything inside. ' : ''}Files are also deleted from Telegram. This cannot be undone.`,
  );
  if (!ok) return;
  let falhas = 0;
  for (const n of lista) { try { await fs.remove(n.path); } catch (e) { falhas++; toast(`${n.name}: ${e.message}`, true); } }
  limparSel();
  if (lista.length - falhas) toast(um && !falhas ? 'Deleted.' : `${lista.length - falhas} deleted.`);
  recarregar();
}

async function moverOuCopiar(lista, copiar) {
  if (!lista.length) return;
  const destino = await escolherPasta(copiar ? `Copy ${lista.length > 1 ? lista.length + ' items' : '“' + lista[0].name + '”'} to…` : `Move ${lista.length > 1 ? lista.length + ' items' : '“' + lista[0].name + '”'} to…`, {
    listar: fs.list, inicio: modo === 'pasta' ? pasta : '/', okTxt: copiar ? 'Copy here' : 'Move here',
    bloqueadas: lista.filter((n) => n.type === 'dir').map((n) => n.path),
  });
  if (!destino) return;
  await transferirPara(lista, destino, copiar);
}

async function transferirPara(lista, destino, copiar) {
  let ok = 0;
  for (const n of lista) {
    if (!copiar && paiDe(n.path) === destino) continue;
    if (n.type === 'dir' && (destino === n.path || destino.startsWith(n.path + '/'))) { toast(`Cannot put “${n.name}” inside itself.`, true); continue; }
    try { await (copiar ? fs.copy : fs.move)(n.path, juntar(destino, n.name)); ok++; }
    catch (e) { toast(`${n.name}: ${/exists|412/i.test(e.message) ? 'something with that name is already there' : e.message}`, true); }
  }
  if (ok) toast(`${ok} item${ok > 1 ? 's' : ''} ${copiar ? 'copied' : 'moved'}.`);
  limparSel();
  recarregar();
}

async function novaPasta() {
  if (modo !== 'pasta') { definirFiltro(''); await abrir(pasta); }
  const nome = await perguntar('New folder', 'Untitled folder', { okTxt: 'Create', texto: 'Every folder you create also becomes a private Telegram channel.' });
  if (!nome) return;
  if (!nomeValido(nome)) return toast('Names cannot contain / or \\.', true);
  try { await fs.mkdir(juntar(pasta, nome)); await abrir(pasta, { historico: false }); }
  catch (e) { toast(/405|exists/i.test(e.message) ? 'A folder with that name already exists.' : e.message, true); }
}

// ---------------------------------------------------------------- context menu
function menuPara(lista, x, y) {
  const m = $('menuCtx'); m.textContent = '';
  const um = lista.length === 1 ? lista[0] : null;
  const add = (ic, txt, fn, perigo) => {
    const b = el('button', perigo ? 'perigo-txt' : ''); b.append(icone(ic), el('span', '', txt));
    b.onclick = () => { fecharMenus(); fn(); }; m.appendChild(b);
  };
  m.appendChild(el('div', 'ctx-titulo', um ? um.name : `${lista.length} items`));
  if (um) add(um.type === 'dir' ? 'folder' : previsivel(um) ? 'play' : 'file', um.type === 'dir' ? 'Open' : previsivel(um) ? 'Open' : 'Details', () => abrirItem(um));
  if (lista.every((n) => n.type === 'file')) add('download', 'Download', () => baixar(lista));
  if (um && modo !== 'pasta') add('folder', 'Show in folder', () => { definirFiltro(''); abrir(paiDe(um.path)).then(() => { const i = exibidos.findIndex((n) => n.path === um.path); if (i >= 0) { alternar(i, { unico: true }); rolarAte(i); } }); });
  m.appendChild(el('hr'));
  if (um) add('rename', 'Rename', () => renomear(um));
  add('move', 'Move to…', () => moverOuCopiar(lista, false));
  add('copy', 'Copy to…', () => moverOuCopiar(lista, true));
  m.appendChild(el('hr'));
  add('trash', 'Delete', () => apagar(lista), true);
  m.classList.remove('oculto');
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
  const primeiro = m.querySelector('button'); if (primeiro) primeiro.focus({ preventScroll: true });
}
function fecharMenus() { $('menuCtx').classList.add('oculto'); $('menuOrdem').classList.add('oculto'); }
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.menu-pop, #btOrdenar')) fecharMenus(); });
addEventListener('blur', fecharMenus);
addEventListener('resize', fecharMenus);

// ---------------------------------------------------------------- list interactions
const lista = $('listaArq');
const idxDe = (e) => { const d = e.target.closest('.arq'); return d ? +d.dataset.i : -1; };
let pressao = null;

lista.addEventListener('click', (e) => {
  if (pressao && pressao.usado) { pressao = null; return; }
  const i = idxDe(e); if (i < 0) return;
  const n = exibidos[i];
  const acao = e.target.closest('[data-acao]')?.dataset.acao;
  if (acao === 'menu') {
    e.stopPropagation();
    if (!sel.has(n.path)) { sel.clear(); sel.add(n.path); marcarSel(); }
    const r = e.target.closest('button').getBoundingClientRect();
    return menuPara(selecionados(), r.left, r.bottom + 4);
  }
  if (acao === 'sel' || selecionando || e.metaKey || e.ctrlKey) return alternar(i);
  if (e.shiftKey) return alternar(i, { faixa: true });
  foco = i;
  abrirItem(n);
});
lista.addEventListener('contextmenu', (e) => {
  const i = idxDe(e); if (i < 0) return;
  e.preventDefault();
  if (!sel.has(exibidos[i].path)) alternar(i, { unico: true });
  menuPara(selecionados(), e.clientX, e.clientY);
});
// long-press on touch screens starts selection
lista.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  const i = idxDe(e); if (i < 0 || e.target.closest('[data-acao]')) return;
  const x = e.clientX, y = e.clientY;
  pressao = { x, y, t: setTimeout(() => {
    pressao.usado = true;
    selecionando = true;
    if (!sel.has(exibidos[i].path)) alternar(i); else marcarSel();
    $('listaArq').classList.add('selecionando');
    if (navigator.vibrate) navigator.vibrate(12);
  }, 480) };
});
const cancelarPressao = (e) => { if (pressao && !pressao.usado && (!e || e.type !== 'pointermove' || Math.hypot(e.clientX - pressao.x, e.clientY - pressao.y) > 10)) { clearTimeout(pressao.t); pressao = null; } };
lista.addEventListener('pointermove', cancelarPressao);
lista.addEventListener('pointerup', () => { if (pressao && !pressao.usado) { clearTimeout(pressao.t); pressao = null; } });
lista.addEventListener('pointercancel', cancelarPressao);

// drag items onto folders (or the path bar) to move them; drop files from the computer to upload
let arrastandoInterno = null;
lista.addEventListener('dragstart', (e) => {
  const i = idxDe(e); if (i < 0) return;
  if (!sel.has(exibidos[i].path)) alternar(i, { unico: true });
  arrastandoInterno = selecionados();
  e.dataTransfer.effectAllowed = 'copyMove';
  e.dataTransfer.setData('text/plain', arrastandoInterno.map((n) => n.name).join('\n'));
});
lista.addEventListener('dragend', () => { arrastandoInterno = null; document.querySelectorAll('.alvo-drop').forEach((x) => x.classList.remove('alvo-drop')); });
const alvoDe = (e) => {
  const d = e.target.closest('.arq[data-t="dir"], .trilha button');
  if (!d) return null;
  const p = d.dataset.drop || exibidos[+d.dataset.i]?.path;
  if (!p || (arrastandoInterno && arrastandoInterno.some((n) => n.path === p))) return null;
  return { d, p };
};
for (const zona of [lista, $('trilha')]) {
  zona.addEventListener('dragover', (e) => {
    const a = alvoDe(e);
    document.querySelectorAll('.alvo-drop').forEach((x) => { if (!a || x !== a.d) x.classList.remove('alvo-drop'); });
    if (a) { e.preventDefault(); e.stopPropagation(); a.d.classList.add('alvo-drop'); e.dataTransfer.dropEffect = arrastandoInterno ? (e.altKey ? 'copy' : 'move') : 'copy'; }
  });
  zona.addEventListener('drop', (e) => {
    const a = alvoDe(e); if (!a) return;
    e.preventDefault(); e.stopPropagation();
    a.d.classList.remove('alvo-drop');
    soltarFim();
    if (arrastandoInterno) transferirPara(arrastandoInterno, a.p, e.altKey);
    else if (e.dataTransfer.files.length) enviar([...e.dataTransfer.files], a.p);
  });
}
// whole-window drop overlay for files from the computer
let contDrag = 0;
const telaArqVisivel = () => !$('telaArquivos').classList.contains('oculto');
const temArquivos = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
function soltarFim() { contDrag = 0; $('soltar').classList.add('oculto'); }
addEventListener('dragenter', (e) => { if (!temArquivos(e) || arrastandoInterno || !telaArqVisivel()) return; contDrag++; $('soltarDestino').textContent = 'into ' + (pasta === '/' ? 'Drive' : pasta.split('/').pop()); $('soltar').classList.remove('oculto'); });
addEventListener('dragleave', (e) => { if (!temArquivos(e)) return; if (--contDrag <= 0) soltarFim(); });
addEventListener('dragover', (e) => { if (temArquivos(e) && telaArqVisivel()) e.preventDefault(); });
addEventListener('drop', (e) => {
  if (!temArquivos(e)) return;
  e.preventDefault(); soltarFim();
  if (telaArqVisivel() && e.dataTransfer.files.length) enviar([...e.dataTransfer.files], modo === 'pasta' ? pasta : '/');
});

// ---------------------------------------------------------------- uploads
// One at a time (Telegram does not like floods), with progress, speed, ETA, cancel and retry.
// Names never collide: iPhones call every camera shot "image.jpg", so a second one becomes
// "image (2).jpg" instead of silently replacing the first.
const transf = [];
let rodando = false;
let wake = null;

function novaTransf(x) {
  const t = { id: Math.random().toString(36).slice(2), status: x.tipo === 'down' ? 'enviando' : 'espera', loaded: 0, inicio: Date.now(), vel: 0, tentativas: 0, ...x };
  transf.push(t);
  $('bandeja').classList.remove('oculto', 'min');
  desenharBandeja();
  return t;
}

async function nomeLivre(destino, nome, reservados) {
  let existentes;
  try { existentes = new Set((destino === pasta && modo === 'pasta' ? itens : (await fs.list(destino)).items).map((x) => x.name.toLowerCase())); }
  catch { existentes = new Set(); }
  for (const r of reservados) existentes.add(r.toLowerCase());
  if (!existentes.has(nome.toLowerCase())) return nome;
  const p = nome.lastIndexOf('.');
  const base = p > 0 ? nome.slice(0, p) : nome, ext = p > 0 ? nome.slice(p) : '';
  for (let k = 2; k < 10000; k++) { const c = `${base} (${k})${ext}`; if (!existentes.has(c.toLowerCase())) return c; }
  return `${base} ${Date.now()}${ext}`;
}

function enviar(files, destino = modo === 'pasta' ? pasta : '/') {
  if (!files.length) return;
  for (const f of files) novaTransf({ arquivo: f, nome: f.name || 'file', destino, total: f.size });
  if (!rodando) proximo();
}

async function proximo() {
  const t = transf.find((x) => x.status === 'espera');
  if (!t) {
    rodando = false;
    if (wake) { wake.release().catch(() => {}); wake = null; }
    desenharBandeja();
    // a clean batch tidies itself away; failures stay on screen until dismissed
    clearTimeout(proximo.t);
    proximo.t = setTimeout(() => {
      if (transf.some((x) => x.status !== 'feito')) return;
      transf.length = 0; $('bandeja').classList.add('oculto');
    }, 5000);
    return;
  }
  rodando = true;
  if (!wake && navigator.wakeLock) navigator.wakeLock.request('screen').then((w) => { wake = w; }).catch(() => {});
  t.status = 'enviando'; t.loaded = 0; t.inicio = Date.now(); t.erro = '';
  if (!t.nomeFinal) {
    const reservados = transf.filter((x) => x !== t && x.destino === t.destino && x.nomeFinal && x.status !== 'falhou' && x.status !== 'cancelado').map((x) => x.nomeFinal);
    t.nomeFinal = await nomeLivre(t.destino, t.nome, reservados);
  }
  t.ctrl = new AbortController();
  desenharBandeja();
  let ultimo = { t: Date.now(), b: 0 };
  try {
    await fs.upload(t.arquivo, juntar(t.destino, t.nomeFinal), {
      signal: t.ctrl.signal,
      onProgress: (d) => {
        t.loaded = d;
        const agora = Date.now();
        if (agora - ultimo.t > 700) { const v = (d - ultimo.b) / ((agora - ultimo.t) / 1000); t.vel = t.vel ? t.vel * 0.6 + v * 0.4 : v; ultimo = { t: agora, b: d }; }
        desenharBandeja();
      },
    });
    t.status = 'feito'; t.loaded = t.total; t.arquivo = null;
    if (t.destino === pasta && modo === 'pasta') recarregarSuave();
  } catch (e) {
    if (t.status === 'cancelado') { /* user cancelled */ }
    else if (/cancel/i.test(e.message)) t.status = 'cancelado';
    else if (++t.tentativas <= 2 && !/name|exists|405|409/i.test(e.message)) {
      // network blips (phone screen locked, Wi-Fi switch) are common: retry on our own, with a pause
      t.status = 'espera'; t.erro = `Retrying… (${e.message})`;
      desenharBandeja();
      await new Promise((r) => setTimeout(r, 2500 * t.tentativas));
    } else { t.status = 'falhou'; t.erro = e.message; toast(`${t.nome}: ${e.message}`, true); }
  }
  desenharBandeja();
  proximo();
}
let recT = null;
function recarregarSuave() { clearTimeout(recT); recT = setTimeout(() => { if (modo === 'pasta') abrir(pasta, { historico: false, manterSel: true }); }, 400); }

function desenharBandeja() {
  cancelAnimationFrame(desenharBandeja.raf);
  desenharBandeja.raf = requestAnimationFrame(() => {
    const box = $('bandejaLista');
    const ativos = transf.filter((x) => x.status === 'enviando' || x.status === 'espera');
    const feitos = transf.filter((x) => x.status === 'feito').length;
    const falhas = transf.filter((x) => x.status === 'falhou').length;
    $('bandejaTitulo').textContent = ativos.length ? `Uploading ${ativos.length} item${ativos.length > 1 ? 's' : ''}…`
      : falhas ? `${falhas} failed · ${feitos} done` : `${feitos} upload${feitos === 1 ? '' : 's'} complete`;
    box.textContent = '';
    for (const t of transf.slice().reverse()) {
      const d = el('div', 'envio ' + t.status);
      const ic = el('span', 'ic-env'); ic.appendChild(icone(t.status === 'feito' ? 'check' : t.status === 'falhou' ? 'close' : t.tipo === 'down' ? 'download' : 'upload'));
      const pct = t.total ? Math.min(100, (100 * t.loaded) / t.total) : 0;
      let s;
      if (t.status === 'enviando') {
        const resta = t.vel > 0 ? (t.total - t.loaded) / t.vel : 0;
        s = `${fmt(t.loaded)} of ${fmt(t.total)}${t.vel ? ` · ${fmt(t.vel)}/s` : ''}${resta > 1 ? ` · ${resta > 90 ? Math.round(resta / 60) + ' min' : Math.round(resta) + ' s'} left` : ''}`;
      } else if (t.status === 'espera') s = t.erro || `Waiting · ${fmt(t.total)}`;
      else if (t.status === 'feito') s = `${fmt(t.total)} · ${t.tipo === 'down' ? 'downloaded' : 'in ' + (t.destino === '/' ? 'Drive' : t.destino.split('/').pop())}`;
      else if (t.status === 'cancelado') s = 'Cancelled';
      else s = t.erro || 'Failed';
      const a = el('div', 'acoes-env');
      if (t.tipo !== 'down' && (t.status === 'enviando' || t.status === 'espera')) {
        const b = el('button', 'icone'); b.title = 'Cancel'; b.appendChild(icone('close'));
        b.onclick = () => { t.status = 'cancelado'; if (t.ctrl) t.ctrl.abort(); desenharBandeja(); };
        a.appendChild(b);
      } else if (t.tipo !== 'down' && (t.status === 'falhou' || t.status === 'cancelado') && t.arquivo) {
        const b = el('button', 'icone'); b.title = 'Try again'; b.appendChild(icone('retry'));
        b.onclick = () => { t.status = 'espera'; t.tentativas = 0; t.erro = ''; if (!rodando) proximo(); desenharBandeja(); };
        a.appendChild(b);
      }
      const barra = el('div', 'barra'); const i = el('i'); i.style.width = pct.toFixed(1) + '%'; barra.appendChild(i);
      d.append(ic, el('span', 'n', t.nomeFinal || t.nome), a, el('span', 's', s), barra);
      box.appendChild(d);
    }
  });
}
$('btBandejaMin').onclick = () => $('bandeja').classList.toggle('min');
$('btBandejaFechar').onclick = async () => {
  const ativos = transf.filter((x) => x.status === 'enviando' || x.status === 'espera');
  if (ativos.length && !(await confirmar('Cancel uploads?', `${ativos.length} upload${ativos.length > 1 ? 's are' : ' is'} still running.`, { okTxt: 'Cancel uploads' }))) return;
  for (const t of ativos) { t.status = 'cancelado'; if (t.ctrl) t.ctrl.abort(); }
  transf.length = 0;
  $('bandeja').classList.add('oculto');
};
addEventListener('beforeunload', (e) => { if (transf.some((x) => x.status === 'enviando' || x.status === 'espera')) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------- toolbar
function definirVista(v) {
  vista = v; salvarLS('vista', v);
  document.querySelectorAll('#vistas button').forEach((b) => b.classList.toggle('ativo', b.dataset.vista === v));
  if (iniciado) desenhar(); else $('listaArq').className = `lista-arq vista-${v}`;
}
function definirFiltro(f) {
  const eraRecentes = filtro === 'recentes';
  filtro = f;
  document.querySelectorAll('#filtros .filtro').forEach((b) => b.classList.toggle('ativo', b.dataset.filtro === f));
  if (f === 'recentes' || eraRecentes) { $('busca').value = ''; abrir(pasta, { historico: false }); }
  else if (modo === 'busca' || modo === 'pasta') { desenhar(); }
}
function atualizarMenuOrdem() {
  const nomes = { nome: 'Name', data: 'Date', tamanho: 'Size', tipo: 'Kind' };
  $('txtOrdem').textContent = nomes[ordem.campo];
  document.querySelectorAll('#menuOrdem [data-ordem]').forEach((b) => b.classList.toggle('marcado', b.dataset.ordem === ordem.campo));
  document.querySelectorAll('#menuOrdem [data-dir]').forEach((b) => b.classList.toggle('marcado', +b.dataset.dir === ordem.dir));
  $('optPastasPrimeiro').checked = ordem.pastasPrimeiro;
}
document.querySelectorAll('#vistas button').forEach((b) => { b.onclick = () => definirVista(b.dataset.vista); });
document.querySelectorAll('#filtros .filtro').forEach((b) => { b.onclick = () => definirFiltro(filtro === b.dataset.filtro && b.dataset.filtro ? '' : b.dataset.filtro); });
$('btOrdenar').onclick = () => $('menuOrdem').classList.toggle('oculto');
document.querySelectorAll('#menuOrdem [data-ordem]').forEach((b) => { b.onclick = () => { ordem = { ...ordem, campo: b.dataset.ordem, dir: b.dataset.ordem === 'data' || b.dataset.ordem === 'tamanho' ? -1 : 1 }; salvarLS('ordem', ordem); atualizarMenuOrdem(); desenhar(); }; });
document.querySelectorAll('#menuOrdem [data-dir]').forEach((b) => { b.onclick = () => { ordem = { ...ordem, dir: +b.dataset.dir }; salvarLS('ordem', ordem); atualizarMenuOrdem(); desenhar(); }; });
$('optPastasPrimeiro').onchange = (e) => { ordem = { ...ordem, pastasPrimeiro: e.target.checked }; salvarLS('ordem', ordem); desenhar(); };
$('btSelecionar').onclick = () => { if (selecionando || sel.size) limparSel(); else { selecionando = true; $('listaArq').classList.add('selecionando'); marcarSel(); } };
$('btLimparSel').onclick = limparSel;
$('btSelTudo').onclick = () => { exibidos.forEach((n) => sel.add(n.path)); marcarSel(); };
$('btSelBaixar').onclick = () => baixar(selecionados());
$('btSelMover').onclick = () => moverOuCopiar(selecionados(), false);
$('btSelCopiar').onclick = () => moverOuCopiar(selecionados(), true);
$('btSelApagar').onclick = () => apagar(selecionados());
$('btAtualizarArq').onclick = () => recarregar();
$('btNovaPasta').onclick = novaPasta;
$('btSubir').onclick = subir;
$('btEnviar').onclick = () => $('inputArquivos').click();
$('btFab').onclick = () => $('inputArquivos').click();
$('inputArquivos').onchange = (e) => { enviar([...e.target.files]); e.target.value = ''; };
$('busca').addEventListener('input', () => {
  clearTimeout(buscaT);
  const q = $('busca').value.trim();
  buscaT = setTimeout(() => buscar(q), q.length < 2 ? 50 : 250);
});
$('busca').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { $('busca').value = ''; buscar(''); $('busca').blur(); }
  if (e.key === 'ArrowDown' && exibidos.length) { e.preventDefault(); foco = 0; marcarSel(); lista.focus(); }
});
function subir() {
  if (modo === 'busca') { $('busca').value = ''; return buscar(''); }
  if (modo === 'recentes') return definirFiltro('');
  if (pasta !== '/') abrir(paiDe(pasta));
}
function rolarAte(i) { const d = lista.querySelector(`.arq[data-i="${i}"]`); if (d) d.scrollIntoView({ block: 'nearest' }); }

// ---------------------------------------------------------------- keyboard
const colunas = () => {
  if (vista === 'lista') return 1;
  const a = lista.querySelectorAll('.arq');
  if (a.length < 2) return 1;
  const top = a[0].offsetTop; let c = 0;
  for (const x of a) { if (x.offsetTop !== top) break; c++; }
  return Math.max(1, c);
};
document.addEventListener('keydown', (e) => {
  if (!$('dialogo').classList.contains('oculto')) return;
  if (!$('previa').classList.contains('oculto')) {
    if (e.key === 'Escape') fecharPrevia();
    else if (e.key === 'ArrowLeft') passoPrevia(-1);
    else if (e.key === 'ArrowRight') passoPrevia(1);
    return;
  }
  if (!telaArqVisivel()) return;
  if (!$('menuCtx').classList.contains('oculto') && e.key === 'Escape') return fecharMenus();
  const emCampo = e.target.matches('input, textarea, select');
  const mod = e.metaKey || e.ctrlKey;
  if ((e.key === '/' && !emCampo) || (mod && e.key.toLowerCase() === 'k')) { e.preventDefault(); $('busca').focus(); $('busca').select(); return; }
  if (emCampo) return;
  const n = exibidos[foco];
  const k = e.key;
  if (mod && k.toLowerCase() === 'a') { e.preventDefault(); exibidos.forEach((x) => sel.add(x.path)); marcarSel(); return; }
  if (k === 'Escape') { if (sel.size || selecionando) limparSel(); else if (modo !== 'pasta') subir(); return; }
  if (k === 'Backspace' || (e.altKey && k === 'ArrowUp')) { e.preventDefault(); subir(); return; }
  if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(k) && exibidos.length) {
    e.preventDefault();
    const c = colunas();
    const d = { ArrowDown: c, ArrowUp: -c, ArrowLeft: vista === 'lista' ? 0 : -1, ArrowRight: vista === 'lista' ? 0 : 1, Home: -1e9, End: 1e9 }[k];
    const novo = Math.max(0, Math.min(exibidos.length - 1, (foco < 0 ? 0 : foco + d)));
    if (e.shiftKey) { if (ancora < 0) ancora = Math.max(foco, 0); foco = novo; sel.clear(); const [a, b] = [Math.min(ancora, novo), Math.max(ancora, novo)]; for (let i = a; i <= b; i++) sel.add(exibidos[i].path); }
    else foco = novo;
    marcarSel(); rolarAte(foco); return;
  }
  if (k === 'Enter' && n) { e.preventDefault(); abrirItem(n); return; }
  if (k === ' ' && n) { e.preventDefault(); alternar(foco); return; }
  const alvo = sel.size ? selecionados() : n ? [n] : [];
  if ((k === 'Delete' || (e.metaKey && k === 'Backspace')) && alvo.length) { e.preventDefault(); apagar(alvo); return; }
  if (k === 'F2' && alvo.length === 1) { e.preventDefault(); renomear(alvo[0]); return; }
  if (mod || e.altKey) return;
  const atalho = { g: () => definirVista('grade'), l: () => definirVista('lista'), m: () => definirVista('galeria'), r: recarregar, n: novaPasta, u: () => $('inputArquivos').click() }[k.toLowerCase()];
  if (atalho) { e.preventDefault(); atalho(); }
});

// sticky header gets a hairline once the list scrolls under it
document.querySelector('.palco').addEventListener('scroll', (e) => {
  document.querySelector('.arq-cabeca').classList.toggle('rolado', e.target.scrollTop > 8);
}, { passive: true });

// back / forward buttons (and the iPhone edge swipe) walk through folders
addEventListener('popstate', (e) => {
  const p = e.state && e.state.udPasta;
  if (!$('previa').classList.contains('oculto')) { fecharPrevia(); return; }
  if (p != null && telaArqVisivel()) abrir(p, { historico: false });
});

// ---------------------------------------------------------------- entry points
let iniciado = false;
function entrar(opcoes = {}) {
  if (opcoes.filtro !== undefined) { filtro = opcoes.filtro; document.querySelectorAll('#filtros .filtro').forEach((b) => b.classList.toggle('ativo', b.dataset.filtro === filtro)); }
  if (!iniciado) {
    iniciado = true;
    const m = /#f=([^&]+)/.exec(location.hash);
    const inicial = m ? decodeURIComponent(m[1]) : '/';
    history.replaceState({ udPasta: inicial }, '', location.hash || '#f=' + encodeURIComponent(inicial));
    abrir(inicial, { historico: false });
  } else if (opcoes.filtro !== undefined) abrir(pasta, { historico: false });
  else recarregar();
  if (opcoes.enviar) setTimeout(() => $('inputArquivos').click(), 50);
}
document.querySelector('.nav[data-tela="arquivos"]').addEventListener('click', () => entrar());
addEventListener('ud:arquivos', (e) => entrar(e.detail || {}));
// keep the open folder fresh when another device (or the drive) changes things
let revAnterior = null;
addEventListener('ud:estado', (e) => {
  const s = e.detail;
  const rev = s && s.stats ? `${s.stats.files}/${s.stats.dirs}/${s.stats.bytes}` : null;
  if (revAnterior !== null && rev !== revAnterior && telaArqVisivel() && !rodando && modo === 'pasta') recarregarSuave();
  revAnterior = rev;
});

definirVista(vista);
atualizarMenuOrdem();
