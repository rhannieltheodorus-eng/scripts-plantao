// ==UserScript==
// @name         Ponte Monitores Plantão
// @namespace    plantao-ponte
// @version      1.7.0
// @updateURL    https://raw.githubusercontent.com/rhannieltheodorus-eng/scripts-plantao/main/ponte-monitores-plantao.user.js
// @downloadURL  https://raw.githubusercontent.com/rhannieltheodorus-eng/scripts-plantao/main/ponte-monitores-plantao.user.js
// @description  Junta os resumos do Monitor TeleECG e do Monitor Neomed numa só janela flutuante, manda os avisos para o celular pelo app ntfy e alimenta o widget do iPhone (só contagens e números de exame, nunca dados de paciente).
// @match        https://telessaude.hc.ufmg.br/teleecg/*
// @match        https://app.neomed.tech/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addValueChangeListener
// @grant        GM_xmlhttpRequest
// @connect      ntfy.sh
// @run-at       document-start
// @noframes
// ==/UserScript==
(function () {
  'use strict';
  const SITE = location.hostname.includes('neomed') ? 'neomed' : 'teleecg';
  const OUTRO = SITE === 'neomed' ? 'teleecg' : 'neomed';
  const NTFY = 'https://ntfy.sh';
  const PAINEL = { neomed: 'https://app.neomed.tech/physician/exams/panel', teleecg: 'https://telessaude.hc.ufmg.br/teleecg/teleDiagnostico/GestaoEspecialista.xhtml' };
  const enviar = e => { if (e) window.postMessage({ __plantao: 'outro', site: OUTRO, estado: e }, location.origin); };
  const aleatorio = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => b.toString(16).padStart(2, '0')).join('');

  // Tópico secreto do ntfy (criado uma vez, guardado no Tampermonkey deste perfil do Chrome).
  let conf = GM_getValue('ntfy', null);
  if (!conf || !conf.topico) { conf = { topico: 'plantao-' + aleatorio(10), segredo: aleatorio(8) }; GM_setValue('ntfy', conf); }
  if (!conf.estado) { conf.estado = 'plantao-' + aleatorio(12); GM_setValue('ntfy', conf); }   // tópico só de leitura, para o widget
  const CMD = conf.topico + '-cmd';
  let ntfyOk = null, ultimaConsulta = 0, consultando = false, ultimoAvisoTopico = 0;

  // ---------- Cota do ntfy.sh grátis: 250 mensagens em 24 h móveis, contadas por rede (endereço de internet) ----------
  // A cada envio o ntfy responde quantas mensagens ainda restam (cabeçalho RateLimit); a Ponte usa esse número,
  // que inclui o que outros aparelhos da mesma internet gastaram. O widget tem prioridade; avisos comuns só com folga.
  const COTA = 250, RESERVA_IMPORTANTES = 15, DIA = 86400000;
  function cota() {
    const c = GM_getValue('ntfy.cota2', null) || {}, t = Date.now();
    c.log = (c.log || []).filter(x => t - x < DIA); c.wlog = (c.wlog || []).filter(x => t - x < DIA);
    return c;
  }
  function resta(c) {   // melhor estimativa de quantas mensagens ainda cabem agora
    const t = Date.now();
    if (c.srv && t - c.srv.em < 3 * 3600000) return Math.max(0, c.srv.r - c.log.filter(x => x > c.srv.em).length);
    return Math.max(0, COTA - c.log.length);
  }
  function lerCabecalhos(c, r) {
    const h = String(r.responseHeaders || ''), m = h.match(/"messages";\s*r=(\d+);\s*t=(\d+)/i), t = Date.now();
    if (m) c.srv = { r: +m[1], em: t, zera: t + m[2] * 1000 };
    if (r.status === 429) {
      const ra = +((h.match(/retry-after:\s*(\d+)/i) || [])[1] || 0);
      c.bloqAte = t + Math.min(6 * 3600, Math.max(60, ra || 1800)) * 1000;   // não insiste até o ntfy liberar
    }
  }
  function registrar(r, widget) {
    const c = cota(); lerCabecalhos(c, r);
    if (r.status < 300) { c.log.push(Date.now()); if (widget) c.wlog.push(Date.now()); c.bloqAte = 0; }
    GM_setValue('ntfy.cota2', c);
    return r.status < 300;
  }
  const bloqueado = () => (cota().bloqAte || 0) > Date.now();
  function pushNtfy(d) {
    const pr = Math.min(5, Math.max(1, +d.prioridade || 3)), sobra = resta(cota());
    if (bloqueado() || sobra <= 0 || (pr <= 3 && sobra <= 60)) return;   // avisos comuns só com folga: o widget vem antes
    const acoes = (Array.isArray(d.acoes) ? d.acoes : []).slice(0, 3).map(a => {
      const m = String(a.comando || '').match(/^reservar ([\d,]{1,200})$/);
      return m && { action: 'http', label: String(a.label).slice(0, 30), url: NTFY + '/' + CMD, method: 'POST', body: 'reservar ' + m[1] + ' ' + conf.segredo, clear: true };
    }).filter(Boolean);
    const corpo = { topic: conf.topico, title: String(d.titulo || '').slice(0, 100), message: String(d.texto || '').slice(0, 300), priority: pr, tags: (d.tags || []).map(String).slice(0, 3), click: PAINEL[SITE] };
    if (acoes.length) corpo.actions = acoes;
    GM_xmlhttpRequest({ method: 'POST', url: NTFY, headers: { 'Content-Type': 'application/json' }, data: JSON.stringify(corpo), timeout: 15000,
      onload: r => { ntfyOk = registrar(r, false); }, onerror: () => { ntfyOk = false; }, ontimeout: () => { ntfyOk = false; } });
  }

  // Comandos do celular (botão "Reservar" da notificação): consulta a cada 10 s, só na aba que é o monitor.
  function consultarComandos() {
    if (consultando || Date.now() - ultimaConsulta < 10000) return;
    consultando = true; ultimaConsulta = Date.now();
    const desde = GM_getValue('ntfy.desde', Math.floor(Date.now() / 1000));
    GM_xmlhttpRequest({ method: 'GET', url: NTFY + '/' + CMD + '/json?poll=1&since=' + desde, timeout: 15000,
      onload: r => {
        consultando = false; ntfyOk = r.status < 300; if (!ntfyOk) return;
        let maior = desde;
        for (const linha of String(r.responseText || '').split('\n')) {
          let ev; try { ev = JSON.parse(linha); } catch { continue; }
          if (ev.event !== 'message') continue;
          maior = Math.max(maior, (+ev.time || 0) + 1);
          if (Date.now() / 1000 - ev.time > 180) continue;           // comando velho: ignora
          const m = String(ev.message || '').trim().match(/^reservar ([\d,]{1,200}) ([0-9a-f]+)$/);
          if (!m || m[2] !== conf.segredo) continue;                  // sem o segredo: ignora
          window.postMessage({ __plantao: 'cmd', site: SITE, acao: 'reservar', ids: m[1].split(',').filter(Boolean).map(Number).slice(0, 10) }, location.origin);
        }
        GM_setValue('ntfy.desde', maior);
      },
      onerror: () => { consultando = false; ntfyOk = false; }, ontimeout: () => { consultando = false; ntfyOk = false; } });
  }

  // ---------- Widget do iPhone: resumo publicado num tópico próprio ----------
  // Publica quando algo muda, no ritmo que a cota do dia permite (ver "cota" acima), e um sinal de vida pelo menos a cada 15-30 min.
  let widgetEnviando = 0;
  function estadoWidget() {
    const agoraMs = Date.now(), t = GM_getValue('estado.teleecg', null), n = GM_getValue('estado.neomed', null), st = { v: 1 };
    const vivo = e => agoraMs - e.ts < 60000, recente = e => e && agoraMs - e.ts < 6 * 3600000;
    const val = (e, r) => { const x = (e.nums || []).find(k => k.r === r); return x && isFinite(x.v) ? x.v : null; };
    const base = e => ({ ok: vivo(e) ? 1 : 0, f: e.tipo === 'falha' ? 1 : 0, a: e.tipo === 'fila' ? 1 : 0, l: typeof e.laudados === 'number' ? e.laudados : null });
    if (recente(t)) st.t = Object.assign(base(t), { u: val(t, 'Urgentes'), p: val(t, 'Pref.'), e: val(t, 'Eletivos') });
    if (recente(n)) {
      const esp = val(n, 'Espera'), res = val(n, 'Reserva'), resMin = val(n, 'Reserva+');
      st.n = Object.assign(base(n), { q: val(n, 'Aguardando'), li: val(n, 'Sua lista'),
        w: esp !== null ? n.ts - esp * 1000 : null, r: res !== null ? n.ts - res * 1000 : resMin !== null ? n.ts - resMin * 1000 : null, rx: res !== null ? 1 : 0 });
    }
    return st;
  }
  function widgetTalvez(forcar) {
    if (!GM_getValue('widget.ativo', false) || (widgetEnviando && Date.now() - widgetEnviando < 60000)) return;
    const st = estadoWidget(); if (!st.t && !st.n) return;
    const r2 = x => x === null ? null : Math.round(x / 120000);
    const sig = JSON.stringify([st.t, st.n && Object.assign({}, st.n, { w: r2(st.n.w), r: r2(st.n.r) })]);
    const ult = GM_getValue('widget.ult', { t: 0, sig: '' }), agoraMs = Date.now();
    if (bloqueado()) return;
    // Espalha o que sobra (menos uma pequena reserva para avisos importantes) pelas próximas 24 h: no mínimo 1 a cada 3 min.
    const sobra = resta(cota()) - RESERVA_IMPORTANTES;
    if (sobra <= 0) return;
    const passo = Math.max(3 * 60000, DIA / sobra), desde = agoraMs - ult.t;
    if (!(forcar || (sig !== ult.sig && desde >= passo) || desde >= Math.min(35 * 60000, Math.max(15 * 60000, 2 * passo)))) return;
    widgetEnviando = agoraMs;
    GM_setValue('widget.ult', { t: agoraMs, sig });            // marca já, para a aba do outro site não enviar junto
    const falhou = () => { widgetEnviando = 0; GM_setValue('widget.ult', { t: agoraMs - 4 * 60000, sig: '' }); };  // tenta de novo em ~1 min
    GM_xmlhttpRequest({ method: 'POST', url: NTFY, headers: { 'Content-Type': 'application/json' }, timeout: 15000,
      data: JSON.stringify({ topic: conf.estado, message: JSON.stringify(st), priority: 1 }),
      onload: r => { if (!registrar(r, true)) return falhou(); widgetEnviando = 0; },
      onerror: falhou, ontimeout: falhou, onabort: falhou });
  }

  window.addEventListener('message', ev => {
    const d = ev.data;
    if (ev.origin !== location.origin || !d || d.site !== SITE) return;
    if (d.__plantao === 'estado' && d.estado) {
      GM_setValue('estado.' + SITE, { nome: String(d.estado.nome), resumo: String(d.estado.resumo), nums: (Array.isArray(d.estado.nums) ? d.estado.nums : []).slice(0, 4).map(n => ({ r: String(n.r).slice(0, 30), v: Number(n.v), cor: /^#[0-9a-f]{3,6}$/i.test(n.cor) ? n.cor : null })), laudados: typeof d.estado.laudados === 'number' ? d.estado.laudados : null, tipo: d.estado.tipo || null, msg: String(d.estado.msg || ''), ts: +d.estado.ts });
      widgetTalvez(false);
    }
    if (d.__plantao === 'widget') { GM_setValue('widget.ativo', !!d.ativo); if (d.ativo) widgetTalvez(true); }
    if (d.__plantao === 'push') pushNtfy(d);
    if (d.__plantao === 'tick') {
      consultarComandos();
      if (Date.now() - ultimoAvisoTopico > 5000) { ultimoAvisoTopico = Date.now(); window.postMessage({ __plantao: 'ntfy', site: SITE, topico: conf.topico, ok: ntfyOk, estado: conf.estado, widget: { ativo: !!GM_getValue('widget.ativo', false), ult: GM_getValue('widget.ult', { t: 0 }).t, hoje: cota().wlog.length }, cota: (c => ({ n: c.log.length, max: COTA, resta: resta(c), bloq: (c.bloqAte || 0) > Date.now() ? 1 : 0, zera: (c.bloqAte || 0) > Date.now() ? c.bloqAte : c.srv && c.srv.zera > Date.now() ? c.srv.zera : 0 }))(cota()) }, location.origin); }
    }
  });
  // ---------- TeleECG: aba de laudo avisa a aba do monitor ----------
  // Na página LaudarEcg: diz que há um exame aberto (para o botão "Abrir próximo exame" não atropelar)
  // e quando a plataforma mostra "Não existem mais exames na fila" (para o monitor pausar o alarme).
  if (SITE === 'teleecg' && /LaudarEcg\.xhtml/i.test(location.pathname)) {
    let ultSem = 0;
    setInterval(() => {
      if (!document.body) return;
      const r = document.evaluate("//text()[contains(., 'existem mais exames')]", document.body, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      let visivel = false;
      for (let i = 0; i < r.snapshotLength && !visivel; i++) { const el = r.snapshotItem(i).parentElement; visivel = !!(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'); }
      if (visivel) { if (Date.now() - ultSem > 15000) { ultSem = Date.now(); GM_setValue('teleecg.semExame', ultSem); } }
      else GM_setValue('teleecg.laudo', Date.now());   // exame aberto nesta aba
    }, 3000);
    addEventListener('pagehide', () => GM_setValue('teleecg.laudo', 0));
  }
  if (SITE === 'teleecg' && /GestaoEspecialista\.xhtml/i.test(location.pathname)) {
    const repassar = () => window.postMessage({ __plantao: 'laudo', site: 'teleecg', ativo: +GM_getValue('teleecg.laudo', 0) || 0, sem: +GM_getValue('teleecg.semExame', 0) || 0 }, location.origin);
    GM_addValueChangeListener('teleecg.laudo', repassar); GM_addValueChangeListener('teleecg.semExame', repassar);
    setInterval(repassar, 5000);
  }
  GM_addValueChangeListener('estado.' + OUTRO, (_k, _old, novo) => enviar(novo));
  addEventListener('load', () => enviar(GM_getValue('estado.' + OUTRO, null)));
})();
