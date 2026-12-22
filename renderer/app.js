// Ultimate Drive interface (no Node: only window.api — preload.js on desktop, web-api.js in browsers)
import { toast as toastUi } from './ui.js';
const $ = (id) => document.getElementById(id);
const api = window.api;
let estado = null;
// phones and browsers land on the files; the desktop app on the drive panel
let telaAtual = api.web ? 'arquivos' : 'unidade';
let telaPadrao = telaAtual;
let aba = 'qr';
let qrPedido = false;
let editandoChave = false;   // public build: user asked to change the key from the login screen

const fmt = (b) => {
  if (!b) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(Math.floor(Math.log(b) / Math.log(1024)), u.length - 1);
  return (b / 1024 ** i).toFixed(i ? 1 : 0) + ' ' + u[i];
};

const toast = (msg, erro) => toastUi(msg, erro);

async function chamar(botao, fn, ...args) {
  if (botao) botao.disabled = true;
  const erroEl = botao && botao.closest('.cartao') ? botao.closest('.cartao').querySelector('.erro-inline') : null;
  if (erroEl) erroEl.classList.add('oculto');
  try {
    const r = await api[fn](...args);
    if (!r.ok) { toast(r.error, true); if (erroEl) { erroEl.textContent = r.error; erroEl.classList.remove('oculto'); } return null; }
    return r.data === undefined ? true : r.data;
  } finally { if (botao) botao.disabled = false; }
}

function mostrar(id) {
  for (const s of document.querySelectorAll('.tela')) s.classList.toggle('oculto', s.id !== id);
}

function render(s) {
  estado = s;
  const logado = s.status === 'conectado' || s.status === 'montado';
  if (s.versao) $('versaoApp').textContent = 'v' + s.versao;
  // The header carries navigation only after sign-in. Before that the window has a single job —
  // take the app key (public build) or show the QR code — so Options and Log stay out of the way.
  document.body.classList.toggle('deslogado', !logado);
  document.body.classList.toggle('web', !!api.web);
  const u = $('usuario');
  const nomeU = s.user ? (s.user.name || s.user.phone || '') : '';
  if (u.dataset.n !== nomeU) {
    u.dataset.n = nomeU; u.textContent = '';
    if (s.user) {
      const av = document.createElement('span'); av.className = 'avatar';
      av.textContent = nomeU.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || '?';
      const t = document.createElement('div'); t.append('Signed in as'); const b = document.createElement('b'); b.textContent = nomeU; t.appendChild(b);
      u.append(av, t);
    }
  }
  $('medidorUso').textContent = fmt(s.stats.bytes);
  $('medidorArq').textContent = s.stats.files.toLocaleString();
  dispatchEvent(new CustomEvent('ud:estado', { detail: s }));

  const semChave = !s.hasApi;
  const publico = s.variante === 'public';
  // The key form owns the screen when there is no key yet (first run of the public build) or when
  // the user asked to change it from the login screen.
  const formChave = semChave || editandoChave;
  $('semChave').classList.toggle('oculto', !semChave);
  $('telaLogin').classList.toggle('modo-chave', semChave);
  if (!logado) {
    telaAtual = telaPadrao;   // nav is hidden while signed out: never leave a dead screen open
    primeiraTela = true;
    mostrar('telaLogin');
    $('passoChave').classList.toggle('oculto', !formChave);
    $('btCancelarChave').classList.toggle('oculto', !editandoChave);
    $('linhaTrocarChave').classList.toggle('oculto', !(publico && !formChave));
    const reconectando = s.status === 'reconectando';
    $('passoReconectando').classList.toggle('oculto', !reconectando);
    $('dicaReconectando').textContent = s.semRede ? 'No internet, or Telegram did not answer. Retrying on its own... (your login is still saved)' : 'Using your saved login. No need to scan again.';
    const inicio = s.status === 'desconectado' || s.status === 'aguardando-qr';
    $('abas').classList.toggle('oculto', !inicio || formChave);
    $('passoQr').classList.toggle('oculto', formChave || !(inicio && aba === 'qr'));
    $('passoTel').classList.toggle('oculto', formChave || !(inicio && aba === 'tel'));
    $('passoCod').classList.toggle('oculto', s.status !== 'aguardando-codigo');
    $('passoSenha').classList.toggle('oculto', s.status !== 'aguardando-senha');
    document.querySelectorAll('.aba').forEach((x) => x.classList.toggle('ativo', x.dataset.aba === aba));
    if (s.qr) { $('qrImg').src = s.qr.dataUrl; $('qrCarregando').classList.add('oculto'); }
    else { $('qrImg').removeAttribute('src'); $('qrCarregando').classList.remove('oculto'); }
    // QR Code starts by itself, no clicking needed
    if (s.hasApi && !formChave && aba === 'qr' && s.status === 'desconectado' && !qrPedido) { qrPedido = true; api.qrIniciar(); }
    if (s.status === 'aguardando-qr') qrPedido = true;
  } else {
    qrPedido = false;
    if (primeiraTela) {
      primeiraTela = false;
      if (telaAtual === 'arquivos') { marcarNav(); dispatchEvent(new CustomEvent('ud:arquivos')); }
      else marcarNav();
    }
    document.body.className = document.body.className.replace(/\btela-\S+/g, '').trim() + ' tela-' + telaAtual;
    mostrar({ unidade: 'telaUnidade', arquivos: 'telaArquivos', sync: 'telaSync', opcoes: 'telaOpcoes', registro: 'telaRegistro' }[telaAtual]);
    renderSync(s.sync);
  }

  // drive panel
  const m = s.mounted;
  $('disco').classList.toggle('montado', !!m);
  const win = s.platform === 'win32';
  const web = !!api.web;
  document.body.classList.toggle('nao-win', !win);
  document.body.classList.toggle('web', web);
  $('discoTitulo').textContent = m ? `Ultimate Drive (${win ? m.letter + ':' : m.target})` : 'Ultimate Drive';
  $('discoSub').textContent = m ? (web ? `Mounted on the ${s.host === 'server' ? 'server' : 'computer'} at ${m.target}. Use the Files tab here.` : `Mounted — open it in your file manager like a normal drive (${m.target})`)
    : (logado ? (web ? 'Ready. Use the Files tab, or mount it on the host machine.' : 'Ready to mount') : 'Disconnected');
  $('lblLetra').classList.toggle('oculto', !win);
  $('lblPonto').classList.toggle('oculto', win);
  if (!win && document.activeElement !== $('pontoMontagem')) $('pontoMontagem').value = m ? m.target : s.mountPoint || '';
  $('pontoMontagem').disabled = !!m;
  $('discoUso').textContent = `${fmt(s.stats.bytes)} used · unlimited space`;
  $('btMontar').classList.toggle('oculto', !!m);
  $('btAbrir').classList.toggle('oculto', !m || web);
  $('btDesmontar').classList.toggle('oculto', !m);
  $('letra').disabled = !!m;
  const sel = $('letra');
  const letras = [...new Set([...(m ? [m.letter] : []), ...s.freeLetters])].sort();
  const atual = m ? m.letter : (sel.value || s.letter);
  if (sel.dataset.l !== letras.join()) {
    sel.innerHTML = letras.map((L) => `<option value="${L}">${L}:</option>`).join('');
    sel.dataset.l = letras.join();
  }
  sel.value = letras.includes(atual) ? atual : (letras.includes(s.letter) ? s.letter : letras[letras.length - 1] || '');
  $('nArq').textContent = s.stats.files.toLocaleString('en-US');
  $('nPastas').textContent = s.stats.dirs.toLocaleString('en-US');
  $('nUso').textContent = fmt(s.stats.bytes);
  $('nModo').textContent = m ? (m.mode === 'rclone' ? 'Full' : 'Native') : '—';
  $('avisoWinfsp').classList.toggle('oculto', s.winfsp || !win || web);
  $('avisoFuse').classList.toggle('oculto', win || web || s.fuse || s.platform === 'darwin' || !logado);
  $('avisoRclone').classList.toggle('oculto', web || s.rclone || !logado);
  if (s.channel) $('nomeCanal').textContent = s.channel.title;
  const mi = s.miniaturas;
  $('infoMiniaturas').textContent = !mi || !mi.ligado ? 'Off.' : !s.mounted ? 'Starts when the drive is mounted.'
    : mi.total ? `${mi.feitos.toLocaleString('en-US')} of ${mi.total.toLocaleString('en-US')} ready${mi.rodando ? ' — preparing...' : mi.feitos >= mi.total ? ' ✓' : ''}` : (mi.ativo ? 'Starting...' : '');
  $('infoPrevias').textContent = s.previas ? `In use: ${fmt(s.previas.bytes)} of ${fmt(s.previas.limite)} (${s.previas.arquivos.toLocaleString('en-US')} previews)` : (s.cachePreviasMB === 0 ? 'Off: nothing is stored on disk.' : '');
  $('infoPastaCache').textContent = s.pastaCache || '';
  renderCifra(s.cifra);
  renderChave(s.apiKey);

  const at = $('atividade');
  if (!s.activity.length) at.innerHTML = '<p class="vazio">No transfers right now.</p>';
  else {
    at.innerHTML = '';
    for (const a of s.activity) {
      const pct = a.total ? Math.min(100, (a.done / a.total) * 100) : 0;
      const el = document.createElement('div');
      el.className = 'item';
      // width set through the CSSOM: an inline style="" attribute is blocked by the page's CSP
      el.innerHTML = '<span class="tipo"></span><span class="nome"></span><span></span><div class="barra"><i></i></div>';
      el.querySelector('.barra i').style.width = pct.toFixed(1) + '%';
      el.children[0].textContent = { enviando: 'upload', baixando: 'download', lendo: 'read' }[a.type] || a.type;
      el.children[1].textContent = a.name;
      el.children[2].textContent = a.total ? `${fmt(a.done)} / ${fmt(a.total)}` : fmt(a.done);
      at.appendChild(el);
    }
  }
  const log = $('log');
  const fim = log.scrollTop + log.clientHeight >= log.scrollHeight - 10;
  log.textContent = s.log.join('\n');
  if (fim) log.scrollTop = log.scrollHeight;
}

// ---------- events ----------
let primeiraTela = true;
function marcarNav() { document.querySelectorAll('.nav').forEach((x) => x.classList.toggle('ativo', x.dataset.tela === telaAtual)); }
function irPara(tela) { const b = document.querySelector(`.nav[data-tela="${tela}"]`); if (b) b.click(); }
document.querySelectorAll('.nav').forEach((b) => b.addEventListener('click', async () => {
  telaAtual = b.dataset.tela;
  primeiraTela = false;
  marcarNav();
  document.querySelector('.palco').scrollTop = 0;
  if (telaAtual === 'opcoes') carregarOpcoes();
  if (telaAtual === 'sync' && !conversas) carregarConversas();
  if (estado) render(estado);
}));

function normalizaTelefone(p) {
  let s = String(p || '').trim();
  let d = s.replace(/[^0-9]/g, '');
  if (s.startsWith('00')) d = d.slice(2); // 00xx -> +xx
  if (d.length < 8) return null;
  return '+' + d;
}

const previa = () => { const v = $('tel').value.trim(); const n = normalizaTelefone(v); $('telPrevia').textContent = v ? (n ? 'The code will be sent to: ' + n : 'Incomplete number: include the country code, e.g. +1 555 000 0000.') : ''; };
$('tel').addEventListener('input', previa);
document.querySelectorAll('.aba').forEach((b) => b.addEventListener('click', () => {
  aba = b.dataset.aba;
  document.querySelectorAll('.aba').forEach((x) => x.classList.toggle('ativo', x === b));
  if (aba === 'tel') { api.qrCancelar(); setTimeout(() => $('tel').focus(), 50); }
  else qrPedido = false; // generates the QR again
  if (estado) render(estado);
}));
api.aoErro((m) => { toast(m, true); qrPedido = aba === 'qr'; setTimeout(() => { qrPedido = false; if (estado) render(estado); }, 5000); });
$('btCodigo').onclick = async () => {
  const r = await chamar($('btCodigo'), 'enviarCodigo', $('tel').value);
  if (r) { $('dicaCod').textContent = r.viaApp ? 'The code arrived in the Telegram app (chat "Telegram").' : 'The code was sent by SMS.'; setTimeout(() => $('cod').focus(), 50); }
};
$('btVoltarTel').onclick = () => { aba = 'tel'; render({ ...estado, status: 'desconectado' }); };
$('btEntrar').onclick = async () => {
  const r = await chamar($('btEntrar'), 'entrar', $('cod').value);
  if (r && !r.needPassword) toast('Signed in! Mounting the drive...');
  if (r && r.needPassword) setTimeout(() => $('senha').focus(), 50);
};
$('btSenha').onclick = async () => {
  const r = await chamar($('btSenha'), 'senha', $('senha').value);
  $('senha').value = '';
  if (r) toast('Signed in! Mounting the drive...');
};
for (const [inp, bt] of [['tel', 'btCodigo'], ['cod', 'btEntrar'], ['senha', 'btSenha']]) {
  $(inp).addEventListener('keydown', (e) => { if (e.key === 'Enter') $(bt).click(); });
}

$('btMontar').onclick = async () => {
  toast('Mounting the drive...');
  const alvo = estado && estado.platform !== 'win32' ? $('pontoMontagem').value.trim() : $('letra').value;
  if (await chamar($('btMontar'), 'montar', alvo)) toast('Drive mounted! Open it in your file manager.');
};
$('btAbrir').onclick = () => api.abrirUnidade();
$('btOutraConta').onclick = () => { qrPedido = false; api.pararReconexao(); };
$('btWinfsp').onclick = async () => { toast('Installing WinFsp... confirm the Windows prompt.'); if (await chamar($('btWinfsp'), 'instalarWinfsp')) toast('WinFsp installed! The drive now accepts files of any size.'); };
$('btDesmontar').onclick = () => chamar($('btDesmontar'), 'desmontar');
$('letra').addEventListener('focus', () => api.letras());

let pastaCacheEscolhida; // undefined = unchanged; '' = default
const modoEscolhido = () => (document.querySelector('input[name=modoEnvio]:checked') || {}).value || 'direto';
const atualizaModo = () => $('lblCache').classList.toggle('oculto', modoEscolhido() !== 'cache');
document.querySelectorAll('input[name=modoEnvio]').forEach((r) => r.addEventListener('change', atualizaModo));
async function carregarOpcoes() {
  const o = await chamar(null, 'opcoes');
  if (!o) return;
  $('optAutoMount').checked = o.autoMount;
  $('optAutoStart').checked = o.autoStart;
  $('optCache').value = o.cacheSizeGB;
  $('optMiniaturas').checked = o.miniaturas;
  document.querySelectorAll('input[name=modoEnvio]').forEach((r) => { r.checked = r.value === o.modoEnvio; });
  const sel = $('optPrevias');
  if (![...sel.options].some((x) => Number(x.value) === o.cachePreviasMB)) sel.add(new Option(`${o.cachePreviasMB} MB`, String(o.cachePreviasMB)));
  sel.value = String(o.cachePreviasMB);
  pastaCacheEscolhida = undefined;
  $('infoPastaCache').textContent = o.pastaCache;
  $('optAutoStart').closest('label').classList.toggle('oculto', !o.autoStartSupported);
  renderRemoto(o.remote);
  atualizaModo();
}
function renderRemoto(r) {
  if (!r) { $('cartaoRemoto').classList.add('oculto'); return; }
  $('optRemoto').checked = r.enabled;
  $('optDav').checked = r.davEnabled;
  $('optHost').value = ['0.0.0.0', '127.0.0.1'].includes(r.host) ? r.host : '0.0.0.0';
  $('optPorta').value = r.port; $('optPortaDav').value = r.davPort;
  $('optUsuario').value = r.user;
  $('optSenhaRemota').placeholder = r.hasPassword ? 'unchanged' : 'required (min. 8 characters)';
  $('optCert').value = r.tlsCert || ''; $('optKey').value = r.tlsKey || '';
  const el = $('enderecosRemoto');
  el.textContent = '';
  if (!r.running) { el.innerHTML = '<p class="dica">Remote access is off.</p>'; return; }
  const bloco = (titulo, urls, dica) => {
    const d = document.createElement('div'); d.className = 'endereco';
    const h = document.createElement('b'); h.textContent = titulo; d.appendChild(h);
    for (const u of urls) { const c = document.createElement('code'); c.textContent = u; d.appendChild(c); }
    const p = document.createElement('p'); p.className = 'dica'; p.textContent = dica; d.appendChild(p);
    el.appendChild(d);
  };
  bloco('Web app (open on your phone, then “Add to Home Screen”)', r.webUrls, 'Sign in with the user and password above.');
  if (r.davRunning) bloco('WebDAV (map as a network drive)', r.davUrls, 'Windows: Map network drive · macOS: Finder → Go → Connect to Server · Linux: Files → Other Locations (dav://) · Android/iOS: any WebDAV file manager.');
}
$('btSalvarRemoto').onclick = async () => {
  const remote = { enabled: $('optRemoto').checked, davEnabled: $('optDav').checked, host: $('optHost').value, port: Number($('optPorta').value), davPort: Number($('optPortaDav').value), user: $('optUsuario').value.trim() || 'admin', tlsCert: $('optCert').value.trim(), tlsKey: $('optKey').value.trim() };
  if ($('optSenhaRemota').value) remote.password = $('optSenhaRemota').value;
  if (!(await chamar($('btSalvarRemoto'), 'salvarOpcoes', { remote }))) return;
  $('optSenhaRemota').value = '';
  toast(remote.enabled ? 'Remote access is on.' : 'Remote access is off.');
  carregarOpcoes();
};
$('btPastaCache').onclick = async () => {
  const p = await chamar($('btPastaCache'), 'escolherPastaCache');
  if (p) { pastaCacheEscolhida = p; $('infoPastaCache').textContent = p + '  (click Save)'; }
};
$('btPastaPadrao').onclick = () => { pastaCacheEscolhida = ''; $('infoPastaCache').textContent = 'Default folder (click Save)'; };
$('btSalvarOpc').onclick = async () => {
  const o = { mountPoint: $('pontoMontagem').value.trim() || undefined, autoMount: $('optAutoMount').checked, autoStart: $('optAutoStart').checked, cacheSizeGB: Number($('optCache').value), miniaturas: $('optMiniaturas').checked, modoEnvio: modoEscolhido(), cachePreviasMB: Number($('optPrevias').value) };
  if (pastaCacheEscolhida !== undefined) o.pastaCache = pastaCacheEscolhida;
  const r = await chamar($('btSalvarOpc'), 'salvarOpcoes', o);
  if (!r) return;
  pastaCacheEscolhida = undefined;
  toast(r.remontar === 'feito' ? 'Options saved. The drive was remounted with the new mode.' : r.remontar === 'depois' ? 'Options saved. The new mode applies when the uploads finish and the drive is mounted again.' : 'Options saved.');
  carregarOpcoes();
};

// ---------- Telegram app key (api_id / api_hash) ----------
function renderChave(k) {
  if (!k) return;
  $('chaveStatus').textContent = k.source === 'user' ? `Using your own key (api_id ${k.apiId}).`
    : k.source === 'builtin' ? `Using the key built into this copy (api_id ${k.apiId}).`
    : 'No app key yet: enter your own below to be able to sign in.';
  $('chaveIntro').textContent = k.source === 'none'
    ? 'This build does not include an app key. Register your own at my.telegram.org (API development tools) and paste api_id and api_hash below.'
    : 'Ultimate Drive talks to Telegram with an app key (api_id and api_hash) registered at my.telegram.org. This build ships with one; you can use your own instead.';
  $('chaveDetalhes').open = k.source !== 'builtin';
  $('btLimparChave').disabled = k.source !== 'user';
}
const recarregarEstado = () => chamar(null, 'estado').then((x) => x && render(x));
async function salvarChave(idEl, hashEl, botao, primeiraVez) {
  const id = $(idEl).value.trim();
  const hash = $(hashEl).value.trim();
  if (!id || !hash) return toast('Fill in both api_id and api_hash.', true);
  if (!primeiraVez && !confirm('Save this app key? If you are signed in, you will be signed out and will have to scan the QR code again.')) return;
  const cartao = $(idEl).closest('.cartao');
  const erroEl = cartao && cartao.querySelector('.erro-inline');
  if (erroEl) erroEl.classList.add('oculto');
  const rotulo = botao && botao.textContent;
  if (primeiraVez && botao) { botao.disabled = true; botao.textContent = 'Checking with Telegram...'; }
  try {
    if (primeiraVez) {
      // Ask Telegram first: a wrong key would otherwise leave the user staring at a QR code
      // that never loads, with no hint about what is wrong.
      const r = await api.validarChaveApi(id, hash);
      if (!r.ok) {
        if (erroEl) { erroEl.textContent = r.error; erroEl.classList.remove('oculto'); }
        toast(r.error, true);
        return;
      }
    }
    if (await chamar(botao, 'salvarChaveApi', id, hash)) {
      $(idEl).value = ''; $(hashEl).value = '';
      toast('App key accepted. Scan the QR code to sign in.');
      editandoChave = false;
      telaAtual = 'unidade';       // the drive screen now shows the QR code
      qrPedido = false;            // let the QR code start on the next update
      carregarOpcoes(); recarregarEstado();
    }
  } finally {
    if (primeiraVez && botao) { botao.disabled = false; if (rotulo) botao.textContent = rotulo; }
  }
}
$('btSalvarChave').onclick = () => salvarChave('apiId', 'apiHash', $('btSalvarChave'), false);
$('btSalvarChaveLogin').onclick = () => salvarChave('apiIdLogin', 'apiHashLogin', $('btSalvarChaveLogin'), !(estado && estado.hasApi));
$('btTrocarChave').onclick = () => { editandoChave = true; recarregarEstado(); };
$('btCancelarChave').onclick = () => { editandoChave = false; qrPedido = false; recarregarEstado(); };
$('btLimparChave').onclick = async () => {
  if (!confirm('Go back to the key built into this copy? You will be signed out if you are logged in.')) return;
  if (await chamar($('btLimparChave'), 'limparChaveApi')) {
    toast('Back to the built-in key.');
    carregarOpcoes(); recarregarEstado();
  }
};

// ---------- optional encryption ----------
function renderCifra(c) {
  if (!c) return;
  $('cifraNova').classList.toggle('oculto', c.existe);
  $('cifraDesbloq').classList.toggle('oculto', !c.precisaSenha);
  $('cifraAtiva').classList.toggle('oculto', !(c.existe && c.desbloqueada));
  if (document.activeElement !== $('optCifrar')) $('optCifrar').checked = c.ligado;
  $('cifraStatus').textContent = !c.existe ? 'Off.'
    : c.precisaSenha ? 'This account has encrypted files. Enter the password to open them on this computer.'
    : c.ligado ? '🔒 On: the next uploaded files are encrypted.' : 'Off for the next uploads (files already encrypted still open).';
}
const limpaSenhas = () => ['cifraSenha1', 'cifraSenha2', 'cifraSenhaDesbloq', 'cifraAtual', 'cifraNova1', 'cifraNova2'].forEach((id) => { $(id).value = ''; });
$('btCifraLigar').onclick = async () => {
  if ($('cifraSenha1').value.length < 6) return toast('The password must be at least 6 characters.', true);
  if ($('cifraSenha1').value !== $('cifraSenha2').value) return toast('The two passwords are not the same.', true);
  if (!confirm('Write this password down somewhere safe. If you forget it, nobody can open the encrypted files. Turn on encryption?')) return;
  if (await chamar($('btCifraLigar'), 'cifraLigar', $('cifraSenha1').value)) { limpaSenhas(); toast('Encryption on.'); }
};
$('btCifraDesbloq').onclick = async () => {
  if (await chamar($('btCifraDesbloq'), 'cifraDesbloquear', $('cifraSenhaDesbloq').value)) { limpaSenhas(); toast('Password accepted: the encrypted files open here now.'); }
};
$('optCifrar').onchange = async () => {
  const r = await chamar(null, $('optCifrar').checked ? 'cifraLigar' : 'cifraDesligar', '');
  if (r) toast($('optCifrar').checked ? 'The next files will be encrypted.' : 'Encryption off for the next uploads.');
};
$('btCifraTrocar').onclick = async () => {
  if ($('cifraNova1').value !== $('cifraNova2').value) return toast('The two new passwords are not the same.', true);
  if (await chamar($('btCifraTrocar'), 'cifraTrocar', $('cifraAtual').value, $('cifraNova1').value)) { limpaSenhas(); toast('Password changed.'); }
};
$('btBackup').onclick = async () => { if (await chamar($('btBackup'), 'backup')) toast('Index saved to the channel.'); };
$('btDados').onclick = () => api.abrirDados();
$('btLimparPrevias').onclick = async () => { if (await chamar($('btLimparPrevias'), 'limparPrevias')) toast('Read cache cleared.'); };
$('btSair').onclick = async () => {
  if (!confirm('Sign out? The drive will be unmounted. The files stay in the Telegram channel.')) return;
  await chamar($('btSair'), 'sair');
};

// ---------- sync ----------
let conversas = null;
const quando = (t) => (t ? new Date(t).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' }) : '');
function renderSync(sy) {
  if (!sy) return;
  const st = $('syncStatus');
  if (sy.rodando) {
    const p = sy.progresso;
    st.textContent = p ? `Syncing "${p.conversa}"... ${p.vistos} checked, ${p.novos} new` : 'Syncing...';
  } else if (sy.ultimo) st.textContent = `Last sync: ${quando(sy.ultimo)} · ${sy.marcadas} chat(s) selected`;
  else st.textContent = sy.marcadas ? `${sy.marcadas} chat(s) selected. Click Sync now.` : 'Not synced yet. Select the chats below and click Sync now.';
  $('syncBarra').classList.toggle('oculto', !sy.rodando);
  $('btSincronizar').disabled = !!sy.rodando;
  if (document.activeElement !== $('optSyncAuto')) $('optSyncAuto').checked = sy.auto;
  if (!agendaMexida) {
    $('syncModo').value = sy.modo;
    const si = $('syncIntervalo');
    if (![...si.options].some((x) => Number(x.value) === sy.intervaloMin)) si.add(new Option(`${sy.intervaloMin} minutes`, String(sy.intervaloMin)));
    si.value = String(sy.intervaloMin);
    $('syncHorario').value = sy.horario;
    atualizaAgenda();
  }
  $('syncProxima').textContent = !sy.auto ? 'Automatic sync is off.' : !sy.marcadas ? 'Select at least one chat for automatic sync to work.' : sy.proxima ? `Next sync: ${quando(Math.max(sy.proxima, Date.now()))}` : '';
  desenharPastas(sy.pastas || []);
}
let pastasAssin = '';
function desenharPastas(lista) {
  const assin = JSON.stringify(lista);
  if (assin === pastasAssin) return;
  pastasAssin = assin;
  const el = $('listaPastas');
  if (!lista.length) { el.innerHTML = '<p class="vazio">No folders yet. Create a folder in the drive or a private channel on Telegram.</p>'; return; }
  el.innerHTML = '';
  for (const p of lista) {
    const row = document.createElement('div');
    row.className = 'conv';
    row.innerHTML = '<span class="t"></span><span class="tag"></span>';
    row.querySelector('.t').textContent = p.path.slice(1) + (p.title && p.title !== p.path.slice(1) ? `  (channel "${p.title}")` : '');
    row.querySelector('.tag').textContent = p.apagado ? 'channel deleted on Telegram' : p.off ? 'out of the drive' : `${p.arquivos} file(s) · synced`;
    if (p.off && !p.apagado) {
      const b = document.createElement('button');
      b.className = 'sec'; b.textContent = 'Bring back';
      b.onclick = async () => { if (await chamar(b, 'reativarPasta', p.chave)) toast('Folder back in the drive. The files show up as they load.'); };
      row.appendChild(b);
    }
    if (p.off || p.apagado) {
      const f = document.createElement('button');
      f.className = 'sec'; f.textContent = 'Remove from list';
      f.onclick = async () => {
        if (!confirm(`Remove "${p.path.slice(1)}" from this list? The Telegram channel is not touched: if it still exists with files, they stay there.`)) return;
        if (await chamar(f, 'esquecerPasta', p.chave)) toast('Removed from the list.');
      };
      row.appendChild(f);
    }
    el.appendChild(row);
  }
}
const rotulo = { salvas: 'Saved Messages', canal: 'Channel', grupo: 'Group' };
function desenharConversas() {
  const lista = $('listaConv');
  const f = $('filtroConv').value.trim().toLowerCase();
  lista.innerHTML = '';
  const mostrar = conversas.filter((c) => !f || c.title.toLowerCase().includes(f));
  if (!mostrar.length) { lista.innerHTML = '<p class="vazio">No chats found.</p>'; return; }
  for (const c of mostrar) {
    const el = document.createElement('label');
    el.className = 'conv';
    el.innerHTML = '<input type="checkbox"><span class="t"></span><span class="tag"></span>';
    el.querySelector('input').checked = c.on;
    el.querySelector('input').onchange = (e) => { c.on = e.target.checked; };
    el.querySelector('.t').textContent = c.title;
    el.querySelector('.tag').textContent = [rotulo[c.kind], c.kind !== 'salvas' && c.criador ? 'yours' : '', c.jaSincronizada ? 'synced' : ''].filter(Boolean).join(' · ');
    lista.appendChild(el);
  }
}
async function carregarConversas() {
  $('listaConv').innerHTML = '<p class="vazio">Loading your chats...</p>';
  const r = await chamar(null, 'conversas');
  if (!r) { $('listaConv').innerHTML = '<p class="vazio">Could not load the chats.</p>'; return; }
  conversas = r;
  desenharConversas();
}
const escolha = () => (conversas || []).map(({ key, title, kind, ref, on }) => ({ key, title, kind, ref, on }));
$('filtroConv').addEventListener('input', () => conversas && desenharConversas());
$('btMarcarMeus').onclick = () => { if (!conversas) return; conversas.forEach((c) => { c.on = c.kind === 'salvas' || c.criador; }); desenharConversas(); };
$('btDesmarcar').onclick = () => { if (!conversas) return; conversas.forEach((c) => { c.on = false; }); desenharConversas(); };
$('btSalvarConv').onclick = async () => { if (conversas && await chamar($('btSalvarConv'), 'salvarSync', { conversas: escolha() })) toast('Selection saved.'); };
$('optSyncAuto').onchange = () => chamar(null, 'salvarSync', { conversas: [], auto: $('optSyncAuto').checked });
let agendaMexida = false;
function atualizaAgenda() {
  $('lblIntervalo').classList.toggle('oculto', $('syncModo').value !== 'intervalo');
  $('lblHorario').classList.toggle('oculto', $('syncModo').value !== 'horario');
}
for (const id of ['syncModo', 'syncIntervalo', 'syncHorario']) $(id).addEventListener('input', () => { agendaMexida = true; atualizaAgenda(); });
$('btSalvarAgenda').onclick = async () => {
  const r = await chamar($('btSalvarAgenda'), 'salvarSync', { conversas: [], auto: $('optSyncAuto').checked, modo: $('syncModo').value, intervaloMin: Number($('syncIntervalo').value), horario: $('syncHorario').value });
  if (r) { agendaMexida = false; toast($('syncModo').value === 'horario' ? `Schedule saved: every day at ${$('syncHorario').value}.` : 'Schedule saved.'); }
};
$('btSincronizar').onclick = async () => {
  if (conversas && !(await chamar($('btSincronizar'), 'salvarSync', { conversas: escolha() }))) return;
  if (conversas && !conversas.some((c) => c.on)) return toast('Select at least one chat.', true);
  if (await chamar($('btSincronizar'), 'sincronizar')) toast('Syncing... the files show up in the Telegram folder of the drive.');
};
$('btBuscar').onclick = async () => {
  const r = await chamar($('btBuscar'), 'buscarMudancas');
  if (r !== null) toast(r === true ? 'Changes from the other computer applied.' : 'Everything is already the same.');
};

// dashboard shortcuts
document.querySelectorAll('.atalho[data-ir]').forEach((b) => { b.onclick = () => {
  const ir = b.dataset.ir;
  if (ir === 'sync') return irPara('sync');
  irPara('arquivos');
  if (ir === 'enviar') dispatchEvent(new CustomEvent('ud:arquivos', { detail: { enviar: true } }));
  if (ir === 'recentes') dispatchEvent(new CustomEvent('ud:arquivos', { detail: { filtro: 'recentes' } }));
}; });

// theme: system / dark / light, remembered per device
const aplicarTema = () => {
  let t = 'auto'; try { t = localStorage.getItem('ud_tema') || 'auto'; } catch {}
  const escuro = t === 'escuro' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.tema = escuro ? 'escuro' : 'claro';
  const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.content = escuro ? '#0c0d0f' : '#f4f2ec';
  $('optTema').value = t;
};
$('optTema').onchange = () => { try { localStorage.setItem('ud_tema', $('optTema').value); } catch {} aplicarTema(); };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', aplicarTema);
aplicarTema();

$('btCopiarLog').onclick = async () => {
  try { await navigator.clipboard.writeText($('log').textContent); toast('Log copied.'); }
  catch { const r = document.createRange(); r.selectNodeContents($('log')); getSelection().removeAllRanges(); getSelection().addRange(r); toast('Log selected — copy it with Ctrl/Cmd+C.'); }
};

api.aoMudarEstado(render);
chamar(null, 'estado').then((s) => s && render(s));

// --- updates --------------------------------------------------------------------------------
// Desktop: a newer release is downloaded in the background, checked against its SHA-256 and
// installed with one click (or when the app quits). Browsers just get a link.
let infoAtualizacao = null;
let sondaT = null;
function mostrarAtualizacao(r) {
  const caixa = $('avisoAtualizacao');
  if (!caixa || !r || !r.disponivel) return;
  infoAtualizacao = r;
  caixa.dataset.versao = r.versao;
  const p = r.progresso;
  const bt = $('btBaixarAtualizacao');
  const barra = $('barraAtualizacao');
  barra.classList.add('oculto');
  bt.classList.remove('oculto');
  if (r.auto && p && p.fase === 'baixando') {
    const pct = p.total ? Math.floor((100 * p.recebido) / p.total) : 0;
    $('txtAtualizacao').textContent = `Downloading version ${r.versao}… ${pct}%`;
    barra.classList.remove('oculto'); barra.firstElementChild.style.width = pct + '%';
    bt.classList.add('oculto');
    clearTimeout(sondaT);
    sondaT = setTimeout(async () => { const q = await chamar(null, 'progressoAtualizacao'); if (q) mostrarAtualizacao({ ...infoAtualizacao, progresso: q }); }, 700);
  } else if (r.auto && p && (p.fase === 'pronto' || p.fase === 'aplicando')) {
    $('txtAtualizacao').textContent = `Version ${r.versao} is ready. Restart to finish — your drive comes back on its own (it also installs when you quit).`;
    bt.textContent = p.fase === 'aplicando' ? 'Restarting…' : 'Restart now';
    bt.disabled = p.fase === 'aplicando';
  } else if (r.auto && p && p.fase === 'erro') {
    $('txtAtualizacao').textContent = `Version ${r.versao} could not be installed automatically (${p.erro}).`;
    bt.textContent = 'Try again';
  } else if (r.auto) {
    $('txtAtualizacao').textContent = `Version ${r.versao} is available — you have ${r.atual}.`;
    bt.textContent = 'Update now';
  } else {
    $('txtAtualizacao').textContent = `Version ${r.versao} is available — you have ${r.atual}.`;
    bt.textContent = api.web ? 'See what’s new' : 'Download';
  }
  caixa.classList.remove('oculto');
}
async function checarAtualizacao(forcar = false, botao = null) {
  const r = await chamar(botao, 'verificarAtualizacao', forcar);
  if (!r) return;
  mostrarAtualizacao(r);
  if (forcar && !r.disponivel) toast(`You are on the latest version (v${r.atual}).`);
}
$('btChecarAtualizacao').onclick = () => checarAtualizacao(true, $('btChecarAtualizacao'));
$('btBaixarAtualizacao').onclick = async () => {
  const r = infoAtualizacao;
  const fase = r && r.progresso && r.progresso.fase;
  if (r && r.auto && fase === 'pronto') {
    $('btBaixarAtualizacao').disabled = true;
    $('btBaixarAtualizacao').textContent = 'Restarting…';
    if (!(await chamar(null, 'reiniciarAtualizacao'))) { $('btBaixarAtualizacao').disabled = false; mostrarAtualizacao(r); }
  } else if (r && r.auto) {
    const p = await chamar($('btBaixarAtualizacao'), 'instalarAtualizacao');
    if (p) mostrarAtualizacao({ ...r, progresso: p });
  } else chamar($('btBaixarAtualizacao'), 'abrirAtualizacao');
};
$('btIgnorarAtualizacao').onclick = async () => {
  const caixa = $('avisoAtualizacao');
  const versao = caixa.dataset.versao;
  caixa.classList.add('oculto');
  clearTimeout(sondaT);
  if (versao) await chamar(null, 'ignorarAtualizacao', versao);
};
checarAtualizacao();
setInterval(() => checarAtualizacao(), 6 * 60 * 60 * 1000);   // long-running apps still hear about releases

// Used by build/verify-login-flow.js, which loads this page in a hidden window.
export { render, salvarChave, checarAtualizacao };

if ($('btSairWeb')) $('btSairWeb').onclick = () => api.sairWeb && api.sairWeb();
