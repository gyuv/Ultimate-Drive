// Small UI kit shared by app.js and files.js: toasts, dialogs and formatting helpers.
const $ = (id) => document.getElementById(id);

export const fmt = (b) => {
  if (!b) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(Math.floor(Math.log(b) / Math.log(1024)), u.length - 1);
  return (b / 1024 ** i).toFixed(i ? (b / 1024 ** i >= 100 ? 0 : 1) : 0) + ' ' + u[i];
};

export function quando(t) {
  if (!t) return '';
  const d = new Date(t);
  const agora = Date.now();
  const s = (agora - t) / 1000;
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  if (t >= hoje.getTime()) return 'Today, ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (t >= hoje.getTime() - 86400000) return 'Yesterday, ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const mesmoAno = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(mesmoAno ? {} : { year: 'numeric' }) });
}

export function icone(nome, cls = '') {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'i ' + cls);
  const use = document.createElementNS(NS, 'use');
  use.setAttribute('href', '#i-' + nome);
  svg.appendChild(use);
  return svg;
}

export function el(tag, cls, txt) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
}

// ---------- toasts (stacked, auto-dismiss) ----------
export function toast(msg, erro) {
  const box = $('toasts');
  if (!box) return;
  const t = el('div', 'toast' + (erro ? ' erro' : ''), msg);
  t.setAttribute('role', erro ? 'alert' : 'status');
  box.appendChild(t);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => { t.classList.add('sai'); setTimeout(() => t.remove(), 260); }, erro ? 7000 : 3200);
}

// ---------- dialogs ----------
let fechar = null;
function abrirDialogo({ titulo, texto = '', campo = null, okTxt = 'OK', perigo = false, arvore = false }) {
  if (fechar) fechar(null);
  const fundo = $('dialogo');
  $('dialogoTitulo').textContent = titulo;
  $('dialogoTexto').textContent = texto;
  const c = $('dialogoCampo');
  c.classList.toggle('oculto', campo === null);
  c.value = campo ?? '';
  $('dialogoArvore').classList.toggle('oculto', !arvore);
  const ok = $('dialogoOk');
  ok.textContent = okTxt;
  ok.className = perigo ? 'perigo' : 'prim';
  fundo.classList.remove('oculto');
  return new Promise((resolve) => {
    const voltar = document.activeElement;
    fechar = (v) => {
      fechar = null;
      fundo.classList.add('oculto');
      $('dialogoForm').onsubmit = null; $('dialogoCancelar').onclick = null; fundo.onmousedown = null; document.removeEventListener('keydown', esc, true);
      if (voltar && voltar.focus) voltar.focus({ preventScroll: true });
      resolve(v);
    };
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(null); } };
    document.addEventListener('keydown', esc, true);
    $('dialogoForm').onsubmit = (e) => { e.preventDefault(); if (!ok.disabled) fechar(campo === null ? true : c.value.trim()); };
    $('dialogoCancelar').onclick = () => fechar(null);
    fundo.onmousedown = (e) => { if (e.target === fundo) fechar(null); };
    setTimeout(() => {
      if (campo !== null) {
        c.focus();
        // select the name without its extension, like Finder and Explorer
        const ponto = c.value.lastIndexOf('.');
        c.setSelectionRange(0, ponto > 0 ? ponto : c.value.length);
      } else ok.focus();
    }, 30);
  });
}

export async function perguntar(titulo, valor = '', { texto, okTxt = 'Save' } = {}) {
  const v = await abrirDialogo({ titulo, texto, campo: valor, okTxt });
  return v ? v : null;
}

export async function confirmar(titulo, texto, { okTxt = 'Delete', perigo = true } = {}) {
  return !!(await abrirDialogo({ titulo, texto, okTxt, perigo }));
}

// Folder picker: a navigable list of folders (lazy, one level at a time).
export async function escolherPasta(titulo, { listar, inicio = '/', bloqueadas = [], okTxt = 'Move here' }) {
  const arv = $('dialogoArvore');
  let atual = inicio;
  const ok = $('dialogoOk');
  const proibida = (p) => bloqueadas.some((b) => p === b || p.startsWith(b === '/' ? '/' : b + '/'));
  const desenhar = async () => {
    arv.textContent = '';
    $('dialogoTexto').textContent = atual === '/' ? 'Drive' : 'Drive' + atual.split('/').join(' › ');
    ok.disabled = proibida(atual);
    if (atual !== '/') {
      const b = el('button'); b.type = 'button'; b.append(icone('back'), el('span', '', 'Up one level'));
      b.onclick = () => { atual = atual.slice(0, atual.lastIndexOf('/')) || '/'; desenhar(); };
      arv.appendChild(b);
    }
    let itens = [];
    try { itens = (await listar(atual)).items.filter((x) => x.type === 'dir'); } catch (e) { arv.appendChild(el('p', 'vazio', e.message)); return; }
    itens.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    if (!itens.length) arv.appendChild(el('p', 'vazio', 'No folders here.'));
    for (const x of itens) {
      const b = el('button'); b.type = 'button'; b.append(icone('folder'), el('span', '', x.name));
      b.disabled = proibida(x.path);
      b.onclick = () => { atual = x.path; desenhar(); };
      arv.appendChild(b);
    }
  };
  const p = abrirDialogo({ titulo, texto: '', okTxt, arvore: true });
  await desenhar();
  return (await p) ? atual : null;
}
