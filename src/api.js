'use strict';
// One table of actions used by BOTH front ends:
//  - the desktop app (Electron IPC, see main.js)
//  - the web app / PWA for phones and browsers (HTTP, see src/web-gateway.js)
// `host` supplies what differs between them (opening folders, autostart, WinFsp, dialogs...).
const atualizacao = require('./atualizacao');
const { validarChave } = require('./telegram');

function traduz(e) {
  const m = e.errorMessage || e.message || String(e);
  const map = {
    PHONE_NUMBER_INVALID: 'Invalid phone number. Include the country code, e.g. +1 555 000 0000',
    PHONE_CODE_INVALID: 'Wrong code.',
    PHONE_CODE_EXPIRED: 'The code expired. Request another one.',
    PASSWORD_HASH_INVALID: 'Wrong two-step verification password.',
    API_ID_INVALID: 'This Telegram app key is not valid. Check the api_id and api_hash in Options.',
    FLOOD_WAIT: 'Too many attempts. Wait a few minutes.',
    PHONE_NUMBER_BANNED: 'This number is banned by Telegram.',
  };
  for (const k of Object.keys(map)) if (m.includes(k)) return map[k];
  return m;
}

const naoSuportado = (o) => () => { throw new Error(`Not available in ${o}.`); };

/**
 * @param {object} o
 * @param {import('./engine').Engine} o.engine
 * @param {() => object} o.config
 * @param {(c:object)=>void} o.saveConfig
 * @param {object} o.host  { name, version, variant, mount(letter), openDrive(), openData(), autoStart:{get,set}|null,
 *                           chooseCacheFolder()|null, installWinfsp()|null, openExternal(url), onError(msg), portable }
 */
function criarApi({ engine, config, saveConfig, host }) {
  const cfg = () => config();
  const salvar = () => saveConfig(cfg());
  const ocupado = (tipos) => engine.server && [...engine.server.active.values()].some((a) => tipos.includes(a.type));

  return {
    estado: async () => ({ ...(await engine.state()), variante: host.variant || 'public', versao: host.version, host: host.name }),
    enviarCodigo: (phone) => engine.sendCode(phone),
    entrar: (code) => engine.signIn(code),
    senha: (pw) => engine.checkPassword(pw),
    qrIniciar: () => { engine.startQr().catch((e) => host.onError(traduz(e))); return true; },
    qrCancelar: () => engine.cancelQr(),
    pararReconexao: () => engine.pararReconexao(),
    limparPrevias: () => engine.limparPrevias(),
    montar: (letter) => host.mount(letter),
    desmontar: () => engine.unmount(),
    instalarWinfsp: host.installWinfsp || naoSuportado('this mode'),
    abrirUnidade: () => host.openDrive(),
    letras: () => engine.refreshLetters(),
    backup: () => engine.backupNow(),
    conversas: () => engine.listarConversas(),
    salvarSync: (o) => engine.salvarSync(o),
    sincronizar: () => { engine.sincronizar().catch((e) => host.onError(traduz(e))); return true; },
    buscarMudancas: () => engine.buscarMudancas(),
    reativarPasta: (k) => engine.reativarPasta(k),
    esquecerPasta: (k) => engine.esquecerPasta(k),
    sair: async () => { await engine.logout(); },
    abrirDados: () => host.openData(),
    validarChaveApi: (id, hash) => validarChave(id, hash),
    salvarChaveApi: (id, hash) => engine.setApiKey(id, hash),
    limparChaveApi: () => engine.clearApiKey(),
    opcoes: async () => ({
      autoMount: cfg().autoMount !== false,
      autoStart: host.autoStart ? await host.autoStart.get() : false,
      autoStartSupported: !!host.autoStart,
      cacheSizeGB: cfg().cacheSizeGB || 10,
      miniaturas: cfg().miniaturas !== false,
      modoEnvio: cfg().modoEnvio === 'cache' ? 'cache' : 'direto',
      cachePreviasMB: engine._limitePrevias(),
      pastaCache: engine._pastaCache(),
      pastaCachePadrao: !cfg().pastaCache,
      portable: !!host.portable,
      mountPoint: engine.state().mountPoint,
      remote: engine.remoteInfo ? engine.remoteInfo() : null,
    }),
    salvarOpcoes: async (o) => {
      const c = cfg();
      if ('autoMount' in o) c.autoMount = !!o.autoMount;
      if ('cacheSizeGB' in o) engine.setCacheSize(o.cacheSizeGB);
      if ('miniaturas' in o) engine.setMiniaturas(o.miniaturas);
      if ('autoStart' in o && host.autoStart) await host.autoStart.set(!!o.autoStart);
      if ('mountPoint' in o && o.mountPoint && process.platform !== 'win32') c.mountPoint = String(o.mountPoint);
      salvar();
      if (o.remote && engine.setRemote) await engine.setRemote(o.remote);
      const remontar = engine.setOpcoesCache({ modoEnvio: o.modoEnvio, cachePreviasMB: o.cachePreviasMB, pastaCache: o.pastaCache });
      if (remontar) {
        if (ocupado(['enviando'])) return { remontar: 'depois' };
        const L = engine.mounter.letter;
        await engine.unmount();
        await host.mount(L);
        return { remontar: 'feito' };
      }
      return true;
    },
    escolherPastaCache: host.chooseCacheFolder || naoSuportado('the web app: type the folder path instead'),
    cifraLigar: (s) => engine.ligarCifra(s),
    cifraDesligar: () => engine.desligarCifra(),
    cifraDesbloquear: (s) => engine.desbloquearCifra(s),
    cifraTrocar: (a, n) => engine.trocarSenhaCifra(a, n),
    verificarAtualizacao: async (forcar) => {
      const c = cfg();
      const atual = host.version;
      if (forcar || atualizacao.precisaChecar(c.atualizacao)) {
        try {
          const r = await atualizacao.buscarRelease();
          c.atualizacao = { checadoEm: Date.now(), tag: r.tag, url: r.url, assets: r.assets };
        } catch (e) {
          c.atualizacao = { ...(c.atualizacao || {}), checadoEm: Date.now() };
          salvar();
          if (forcar) throw e;
        }
        salvar();
      }
      const nova = atualizacao.avaliar({ atual, cache: c.atualizacao, ignorada: forcar ? null : c.atualizacaoIgnorada });
      const auto = !!(host.updater && host.updater.modo);
      const progresso = host.updater ? host.updater.estado() : null;
      // desktop: start downloading right away, so the update is ready without any clicking
      if (nova && auto && progresso.fase === 'parado' && c.atualizacao.assets) {
        try { await host.updater.baixar(c.atualizacao); } catch {}
      }
      return nova ? { disponivel: true, atual, auto, ...nova, progresso: host.updater ? host.updater.estado() : null } : { disponivel: false, atual, auto };
    },
    ignorarAtualizacao: async (versao) => {
      if (!atualizacao.parseVersao(versao)) throw new Error('Unknown version.');
      cfg().atualizacaoIgnorada = String(versao); salvar(); return true;
    },
    instalarAtualizacao: async () => {
      if (!host.updater || !host.updater.modo) throw new Error('This copy cannot update itself — use the release page.');
      const c = cfg();
      if (!c.atualizacao || !c.atualizacao.assets || atualizacao.comparar(c.atualizacao.tag, host.version) <= 0) {
        const r = await atualizacao.buscarRelease();
        c.atualizacao = { checadoEm: Date.now(), tag: r.tag, url: r.url, assets: r.assets }; salvar();
      }
      if (atualizacao.comparar(c.atualizacao.tag, host.version) <= 0) throw new Error('You already have the latest version.');
      return host.updater.baixar(c.atualizacao);
    },
    progressoAtualizacao: async () => (host.updater ? host.updater.estado() : null),
    reiniciarAtualizacao: async () => {
      if (!host.applyUpdate) throw new Error('Not available in this mode.');
      return host.applyUpdate();
    },
    abrirAtualizacao: async () => {
      const url = (cfg().atualizacao && cfg().atualizacao.url) || '';
      if (!url.startsWith(`https://github.com/${atualizacao.REPO}/releases/`)) throw new Error('No release page to open yet.');
      return host.openExternal(url);
    },
  };
}

module.exports = { criarApi, traduz };
