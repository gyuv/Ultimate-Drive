// Web / PWA bridge. In the desktop app `window.api` comes from preload.js (Electron IPC) and this
// file does nothing. In a browser it provides the same `window.api` over HTTP + Server-Sent Events.
(() => {
  if (window.api) return;
  const ACOES = ['estado', 'enviarCodigo', 'entrar', 'senha', 'qrIniciar', 'qrCancelar', 'pararReconexao', 'limparPrevias',
    'montar', 'desmontar', 'instalarWinfsp', 'abrirUnidade', 'letras', 'backup', 'conversas', 'salvarSync', 'sincronizar',
    'buscarMudancas', 'reativarPasta', 'esquecerPasta', 'sair', 'abrirDados', 'opcoes', 'salvarOpcoes', 'escolherPastaCache',
    'validarChaveApi', 'salvarChaveApi', 'limparChaveApi', 'cifraLigar', 'cifraDesligar', 'cifraDesbloquear', 'cifraTrocar',
    'verificarAtualizacao', 'ignorarAtualizacao', 'abrirAtualizacao', 'instalarAtualizacao', 'progressoAtualizacao', 'reiniciarAtualizacao'];
  const ouvintes = { estado: [], erro: [] };
  const api = { web: true };
  for (const nome of ACOES) {
    api[nome] = async (...args) => {
      try {
        const r = await fetch('/api/' + nome, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(args) });
        if (r.status === 401) { location.href = '/login'; return { ok: false, error: 'Sign in again.' }; }
        const j = await r.json();
        if (nome === 'abrirAtualizacao' && j.ok && typeof j.data === 'string') window.open(j.data, '_blank', 'noopener');
        return j;
      } catch (e) { return { ok: false, error: 'No connection to the Ultimate Drive server.' }; }
    };
  }
  api.aoMudarEstado = (fn) => ouvintes.estado.push(fn);
  api.aoErro = (fn) => ouvintes.erro.push(fn);
  api.sairWeb = () => fetch('/logout', { method: 'POST', credentials: 'same-origin' }).then(() => { location.href = '/login'; });
  let es = null, espera = 1000;
  const conectar = () => {
    es = new EventSource('/events', { withCredentials: true });
    es.addEventListener('estado', (e) => { espera = 1000; const s = JSON.parse(e.data); ouvintes.estado.forEach((f) => f(s)); });
    es.addEventListener('erro', (e) => { const m = JSON.parse(e.data); ouvintes.erro.forEach((f) => f(m)); });
    es.onerror = () => {
      es.close();
      fetch('/api/estado', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '[]' }).then((r) => { if (r.status === 401) location.href = '/login'; }).catch(() => {});
      setTimeout(conectar, espera); espera = Math.min(espera * 2, 15000);
    };
  };
  window.api = api;
  addEventListener('DOMContentLoaded', conectar);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
