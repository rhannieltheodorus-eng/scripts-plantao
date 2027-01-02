// ==UserScript==
// @name         Monitor Fila TeleECG 3.0
// @namespace    teleecg-monitor
// @version      3.13.0
// @updateURL    https://raw.githubusercontent.com/rhannieltheodorus-eng/scripts-plantao/main/monitor-teleecg-v3.user.js
// @downloadURL  https://raw.githubusercontent.com/rhannieltheodorus-eng/scripts-plantao/main/monitor-teleecg-v3.user.js
// @description  Monitora a "Fila de exames" (U/P/E) da Gestão Especialista, com alarme, notificações e janela flutuante permanente.
// @match        https://telessaude.hc.ufmg.br/teleecg/teleDiagnostico/GestaoEspecialista.xhtml*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==
(function () {
  'use strict';
  if (window.__teleecgMonitor3) return;
  window.__teleecgMonitor3 = true;

  // ---------- Configuração persistente ----------
  const NOME_ABA = 'teleecg-monitor-v3';
  const K_CFG = 'teleecgMon3.cfg', K_DONO = 'teleecgMon3.dono', K_PIP = 'teleecgMon3.pip',
        K_CLIQUE = 'teleecgMon3.clique', K_RECARREGA = 'teleecgMon3.recarrega', K_PAUSA = 'teleecgMon3.pausaAte';
  const PADRAO = { vibrar: 10, outroModo: 1, limU: 5, limP: 0, limE: 0, limT: 15, atualizar: 60, repetir: 15, silencio: 15, volume: 0.7, alarme: true, min: false, compacto: true, som: 0, escuro: false, rapido: 20, soUrg: 0 };
  const lerJSON = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const cfg = Object.assign({}, PADRAO, lerJSON(K_CFG) || {});
  const salvarCfg = () => localStorage.setItem(K_CFG, JSON.stringify(cfg));

  const agora = () => Date.now();
  const hora = t => new Date(t).toLocaleTimeString('pt-BR');
  const dur = ms => { const s = Math.round(ms / 1000); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60) + ' s'; };
  const textoProprio = el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();

  const S = {
    u: null, p: null, e: null, lu: null, lp: null, le: null,
    atualizadoEm: agora(),      // a página acabou de vir do servidor
    ultimoClique: agora(), aguardando: 0, falhas: 0, erro: null, sessao: null,
    respostaSemPainel: false, semBotao: false,
    autoClique: true, pausaAte: 0,
    silencioAte: 0, ultimoSom: 0, chaveAlerta: null, tipo: null, msg: '',
    laudoTs: 0, semVisto: 0, indisp: null, aviso: '', avisoAte: 0, bloqueioLaudo: 0,
  };
  const URL_LAUDAR = location.origin + '/teleecg/teleDiagnostico/GestaoEspecialista.xhtml#abrir-laudo', ALVO_LAUDO = 'teleecg-laudo';
  // Fila com exames que a plataforma diz não ter para você ("Não existem mais exames na fila" na aba de laudo):
  // vale enquanto as contagens não subirem e por no máximo 10 min.
  function indisponivel() {
    const x = S.indisp;
    if (!x || S.u === null) return false;
    if (agora() - x.em > 600000 || S.u + S.p + S.e === 0 || S.u > x.u || S.p > x.p || S.e > x.e) { S.indisp = null; return false; }
    return true;
  }
  // Com urgente ou preferencial esperando (e disponível), confere mais depressa; senão, no ritmo normal.
  function intervalo() {
    const r = +cfg.rapido > 0 ? Math.max(10, +cfg.rapido) : 0;
    return (r && S.u !== null && (S.u > 0 || S.p > 0) && !indisponivel() ? Math.min(cfg.atualizar, r) : cfg.atualizar) * 1000;
  }
  const laudoAberto = () => agora() - S.laudoTs < 12000;   // a aba de laudo (com a Ponte) avisa a cada poucos segundos

  // Se o clique automático fez a página recarregar (em vez de atualizar por AJAX), anota.
  // Uma recarga isolada (ex.: você apertou F5) não pausa nada. Só se repetir 3 vezes em 10 min
  // o clique automático pausa por 10 min, para não ficar recarregando a página em ciclo, e depois volta sozinho.
  const ultimoCliqueSalvo = +localStorage.getItem(K_CLIQUE) || 0;
  if (ultimoCliqueSalvo && agora() - ultimoCliqueSalvo < 15000) {
    let hist = []; try { hist = JSON.parse(localStorage.getItem(K_RECARREGA) || '[]'); } catch { }
    hist = (Array.isArray(hist) ? hist : []).filter(x => typeof x === 'number' && agora() - x < 600000); hist.push(agora());
    localStorage.setItem(K_RECARREGA, JSON.stringify(hist));
    if (hist.length >= 3) { localStorage.setItem(K_PAUSA, String(agora() + 600000)); localStorage.setItem(K_RECARREGA, '[]'); }
  } else if (localStorage.getItem(K_RECARREGA) === '1') localStorage.removeItem(K_RECARREGA);   // marca antiga (versões anteriores)
  localStorage.removeItem(K_CLIQUE);
  S.pausaAte = +localStorage.getItem(K_PAUSA) || 0;
  S.autoClique = !(S.pausaAte > agora());
  function retomar() { S.autoClique = true; S.pausaAte = 0; localStorage.removeItem(K_PAUSA); localStorage.removeItem(K_RECARREGA); }

  // ---------- Leitura da fila (somente painel direito) ----------
  function acharPainel() {
    const rotulos = [...document.querySelectorAll('body *')].filter(el => !el.closest('#tm-teleecg-host') && /^Fila de exames$/i.test(textoProprio(el)));
    for (const rot of rotulos) {
      let a = rot;
      while (a.parentElement && a.parentElement !== document.body) {
        const tx = a.parentElement.textContent || '';
        if (/Exames laudados|Menu especialista|Atualizar dados/i.test(tx)) break;
        a = a.parentElement;
      }
      if (/Eletiv/i.test(a.textContent)) return a;
    }
    return null;
  }
  function acharPainelLaudados() {
    const rot = [...document.querySelectorAll('body *')].find(el => !el.closest('#tm-teleecg-host') && /^Exames laudados no dia$/i.test(textoProprio(el)));
    if (!rot) return null;
    let a = rot;
    while (a.parentElement && a.parentElement !== document.body) {
      if (/Fila de exames|Menu especialista|Atualizar dados/i.test(a.parentElement.textContent || '')) break;
      a = a.parentElement;
    }
    return /Eletiv/i.test(a.textContent) ? a : null;
  }
  function lerLaudados() {
    const p = acharPainelLaudados();
    const u = p && numeroDoBloco(p, /^Urgentes?$/i), pr = p && numeroDoBloco(p, /^Preferencia(l|is)$/i), e = p && numeroDoBloco(p, /^Eletivos?$/i);
    if (p && u !== null && pr !== null && e !== null) { S.lu = u; S.lp = pr; S.le = e; } else { S.lu = S.lp = S.le = null; }
  }
  function numeroDoBloco(painel, reRotulo) {
    const rot = [...painel.querySelectorAll('*')].find(el => reRotulo.test(textoProprio(el)));
    if (!rot) return null;
    for (let a = rot, i = 0; a && i < 6; a = a.parentElement, i++) {
      const nums = (a.textContent || '').match(/\d+/g);
      if (nums && nums.length === 1) return parseInt(nums[0], 10);
      if (nums && nums.length > 1) return null; // ambíguo: não arrisca
      if (a === painel) break;
    }
    return null;
  }
  function lerFila(painel = acharPainel()) {
    lerLaudados();
    if (!painel) { S.u = S.p = S.e = null; return false; }
    const u = numeroDoBloco(painel, /^Urgentes?$/i), p = numeroDoBloco(painel, /^Preferencia(l|is)$/i), e = numeroDoBloco(painel, /^Eletivos?$/i);
    if (u === null || p === null || e === null) { S.u = S.p = S.e = null; return false; }
    S.u = u; S.p = p; S.e = e; return true;
  }

  // ---------- Atualização pelo próprio botão "Atualizar dados" (AJAX) ----------
  function botaoAtualizar() {
    const el = [...document.querySelectorAll('button, a, input[type=button], input[type=submit], span, div')]
      .find(x => !x.closest('#tm-teleecg-host') && /^Atualizar dados$/i.test(((x.value || textoProprio(x)) || '').trim()));
    return el ? (el.closest('button, a, input') || el) : null;
  }
  function clicarAtualizar() {
    S.ultimoClique = agora();
    const b = botaoAtualizar();
    if (!b) { S.semBotao = true; S.falhas++; return; }
    S.semBotao = false; S.aguardando = agora();
    localStorage.setItem(K_CLIQUE, String(agora()));
    b.click();
  }

  let ajaxEmCurso = 0;
  const xOpen = XMLHttpRequest.prototype.open, xSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u) { this.__tmUrl = String(u); return xOpen.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    ajaxEmCurso++;
    this.addEventListener('loadend', () => { ajaxEmCurso = Math.max(0, ajaxEmCurso - 1); try { avaliarResposta(this); } catch (e) { console.warn('[Monitor TeleECG]', e); } });
    return xSend.apply(this, arguments);
  };
  function avaliarResposta(x) {
    const nossa = S.aguardando > 0;
    let t = '';
    try { if (x.responseType === '' || x.responseType === 'text') t = x.responseText || ''; } catch { }
    const parcial = t.includes('<partial-response');
    if (!parcial && !/\.xhtml/i.test(x.__tmUrl || '')) return;
    if (x.status === 0 || x.status >= 400) { if (nossa) { S.aguardando = 0; S.falhas++; S.erro = 'Falha de conexão (' + (x.status || 'sem resposta') + ')'; } return; }
    if (!parcial) { if (nossa && /<html/i.test(t)) { S.aguardando = 0; marcarSessao('Resposta inesperada do servidor (sessão expirada?)'); } return; }
    if (/<redirect\s+url=/i.test(t)) { marcarSessao('Sessão expirada ou redirecionamento para o login'); return; }
    if (/<error>|ViewExpired/i.test(t)) { marcarSessao('Erro do servidor ou página expirada'); return; }
    const ids = [...t.matchAll(/<update\s+id="([^"]+)"/g)].map(m => m[1]);
    S.aguardando = 0; localStorage.removeItem(K_CLIQUE);
    setTimeout(() => {
      const painel = acharPainel();
      if (!painel) return;
      const cobre = ids.some(id => { if (/ViewRoot/.test(id)) return true; const el = document.getElementById(id); return el && (el.contains(painel) || painel.contains(el)); });
      if (cobre && lerFila(painel)) { S.atualizadoEm = agora(); S.falhas = 0; S.erro = null; S.respostaSemPainel = false; }
      else if (nossa) S.respostaSemPainel = true;
      ciclo();
    }, 300);
  }
  function marcarSessao(msg) {
    S.sessao = msg; S.aguardando = 0; avaliar();
    // página do Monitor expirou ou caiu no login: recarrega sozinha (o Amostras TeleECG entra de novo e fecha a "Carregar chave")
    if (!souMonitor || window.__tmRecarregando) return;
    const K_H = 'teleecgMon.recargaHist', hist = JSON.parse(localStorage.getItem(K_H) || '[]').filter(t => Date.now() - t < 1800000);
    if (hist.length >= 3) {                           // 3 vezes em 30 min: fica no alarme para você conferir
      if (!window.__tmAvisouCel) { window.__tmAvisouCel = 1; window.postMessage({ __plantao: 'push', site: 'teleecg', titulo: '⚠️ Monitor TeleECG parado', texto: msg + ' (recarreguei 3x em 30 min). Entre de novo no Mac ou use o celular.', prioridade: 5, tags: ['rotating_light'] }, location.origin); }
      return;
    }
    window.__tmRecarregando = 1; hist.push(Date.now()); localStorage.setItem(K_H, JSON.stringify(hist));
    localStorage.setItem('teleecgAmostras.relogin', String(Date.now()));
    setTimeout(() => { window.name = NOME_ABA; location.href = location.origin + '/teleecg/teleDiagnostico/GestaoEspecialista.xhtml'; }, 4000);
  }

  // ---------- Som ----------
  let ctx = null;
  function audio() {
    if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
    if (ctx.state === 'suspended') ctx.resume().catch(() => { });
    return ctx;
  }
  function bip(f, ini, d, v, tipo = 'sine') {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = tipo; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, ini);
    g.gain.exponentialRampToValueAtTime(v, ini + 0.02);
    g.gain.setValueAtTime(v, ini + d - 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, ini + d);
    o.connect(g).connect(ctx.destination); o.start(ini); o.stop(ini + d + 0.02);
  }
  function tocar(tipo) {
    if (!audio()) return;
    const t = ctx.currentTime + 0.05, v = Math.max(0.0002, +cfg.volume);
    if (+cfg.som === 2) { // tema aventura (arpejos originais, timbre suave de harpa)
      const q = Math.max(0.0002, v * 0.8), n = (f, i, d) => bip(f, t + i, d, q, 'triangle');
      if (tipo === 'falha') { [740, 622, 523, 440, 370].forEach((f, i) => n(f, i * 0.13, 0.2)); n(294, 0.7, 0.6); }
      else if (tipo === 'novo') { [587, 740, 880, 1175, 1480].forEach((f, i) => n(f, i * 0.08, 0.3)); n(1760, 0.45, 0.55); }
      else for (let k = 0; k < 2; k++) [988, 1245, 1480].forEach((f, i) => n(f, k * 0.5 + i * 0.1, 0.22));
      return;
    }
    if (+cfg.som === 1) { // tema 8-bit (sons originais em onda quadrada, estilo videogame antigo)
      const q = Math.max(0.0002, v * 0.35), n = (f, i, d) => bip(f, t + i, d, q, 'square');
      if (tipo === 'falha') { n(784, 0, 0.12); n(659, 0.14, 0.12); n(523, 0.28, 0.12); n(392, 0.42, 0.4); }
      else if (tipo === 'novo') { [1047, 1319, 1568, 2093].forEach((f, i) => n(f, i * 0.07, 0.07)); n(2093, 0.3, 0.25); }
      else [[659, 988], [659, 988], [659, 988]].forEach(([a, b], i) => { n(a, i * 0.32, 0.07); n(b, i * 0.32 + 0.08, 0.14); });
      return;
    }
    if (tipo === 'falha') { bip(523, t, 0.35, v, 'triangle'); bip(392, t + 0.45, 0.35, v, 'triangle'); bip(262, t + 0.9, 0.6, v, 'triangle'); }
    else for (let i = 0; i < 3; i++) bip(950, t + i * 0.3, 0.18, v);
  }

  // ---------- Notificação do macOS ----------
  function notificar(tipo, msg) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      const n = new Notification(tipo === 'falha' ? 'Monitor TeleECG: sem dados confiáveis' : 'Fila TeleECG acima do limite',
        { body: msg, tag: 'teleecg-monitor', renotify: true, requireInteraction: tipo === 'falha' });
      n.onclick = () => { window.focus(); n.close(); };
    } catch { }
  }

  // ---------- Avaliação de limites e dados desatualizados ----------
  function avaliar() {
    const t = agora(), idade = t - S.atualizadoEm, maxIdade = Math.max(150, cfg.atualizar * 2.5) * 1000;
    let tipo = null, msg = '', chave = null;
    if (S.sessao) { tipo = 'falha'; msg = S.sessao; chave = 'sessao'; }
    else if (S.u === null) { tipo = 'falha'; msg = 'Não consegui ler a "Fila de exames" nesta página'; chave = 'leitura'; }
    else if (idade > maxIdade) {
      tipo = 'falha'; chave = 'velho';
      msg = 'Sem atualização do servidor há ' + dur(idade) + (S.erro ? ' · ' + S.erro : '') +
        (!S.autoClique ? ' · o botão "Atualizar dados" recarregou a página várias vezes; atualização automática pausada até ' + hora(S.pausaAte).slice(0, 5) : '') +
        (S.semBotao ? ' · botão "Atualizar dados" não encontrado' : '') +
        (S.respostaSemPainel ? ' · o servidor respondeu mas não atualizou o painel da fila' : '');
    } else {
      const r = [], total = S.u + S.p + S.e, so = !!+cfg.soUrg;
      if (cfg.limU > 0 && S.u >= cfg.limU) r.push('Urgentes ' + S.u + ' (limite ' + cfg.limU + ')');
      if (so) { /* alarme só para urgentes */ }
      else if (cfg.limP > 0 && S.p >= cfg.limP) r.push('Preferenciais ' + S.p + ' (limite ' + cfg.limP + ')');
      if (cfg.limE > 0 && S.e >= cfg.limE) r.push('Eletivos ' + S.e + ' (limite ' + cfg.limE + ')');
      if (cfg.limT > 0 && total >= cfg.limT) r.push('Total ' + total + ' (limite ' + cfg.limT + ')');
      if (so) r.splice(1);
      if (r.length && indisponivel()) { msg = '⏸ ' + total + ' na fila, mas nenhum disponível para você (visto às ' + hora(S.indisp.em).slice(0, 5) + '). Alarme pausado até a fila mudar.'; }
      else if (r.length) { tipo = 'fila'; msg = r.join(' · '); chave = 'fila:' + r.map(x => x.split(' ')[0]).join(','); }
    }
    S.tipo = tipo; S.msg = msg;
    if (chave && chave !== S.chaveAlerta) notificar(tipo, msg);
    S.chaveAlerta = chave;
    if (!tipo) { S.ultimoSom = 0; return; }
    if (cfg.alarme && t >= S.silencioAte && t - S.ultimoSom >= cfg.repetir * 1000) { S.ultimoSom = t; tocar(tipo); }
    // fila acumulando: push no celular (ntfy, prioridade alta = vibra), no máx. 1 a cada cfg.vibrar min, respeitando o "Silenciar"
    if (tipo === 'fila' && +cfg.vibrar > 0 && (() => { try { return souMonitor; } catch { return false; } })() && t >= S.silencioAte && t - (S.ultimoVibrar || 0) >= cfg.vibrar * 60000) {
      S.ultimoVibrar = t;
      window.postMessage({ __plantao: 'push', site: 'teleecg', titulo: '🔔 TeleECG: fila acumulando', texto: msg, prioridade: 4, tags: ['bell'] }, location.origin);
    }
  }


  // ---------- Painel combinado (dados da outra plataforma chegam pelo script "Ponte Monitores Plantão") ----------
  const SITE = 'teleecg', NOME_SITE = 'TeleECG';
  let outro = null, ultimaPub = 0, ultimaChavePub = '';
  // Mostrar o outro plantão: 1 = só quando está em uso (sumiu há mais de 2 h, esconde), 2 = sempre, 0 = nunca.
  const outroVisivel = () => !!outro && cfg.outroModo !== 0 && (cfg.outroModo === 2 || agora() - outro.ts < 2 * 3600000);
  function publicar() {
    const resumo = S.u === null ? 'sem leitura' : 'U ' + S.u + ' · P ' + S.p + ' · E ' + S.e + ' (total ' + (S.u + S.p + S.e) + ')';
    const nums = S.u === null ? [] : [{ r: 'Urgentes', v: S.u, cor: '#d93a2b' }, { r: 'Pref.', v: S.p, cor: '#e08a00' }, { r: 'Eletivos', v: S.e, cor: '#11914a' }];
    const chavePub = JSON.stringify(nums) + S.lu + S.lp + S.le + resumo + '|' + S.tipo + '|' + String(S.msg).replace(/\d+/g, '');
    if (chavePub === ultimaChavePub && agora() - ultimaPub < 10000) return;
    ultimaChavePub = chavePub; ultimaPub = agora();
    try { localStorage.setItem('teleecgMon.fila', JSON.stringify({ nums, ts: Date.now() })); } catch { }
    window.postMessage({ __plantao: 'estado', site: SITE, estado: { nome: NOME_SITE, resumo, nums, laudados: S.lu === null ? null : S.lu + S.lp + S.le, tipo: S.tipo, msg: S.msg, ts: agora() } }, location.origin);
  }
  addEventListener('message', ev => {
    const d = ev.data;
    if (ev.source !== window || !d || d.__plantao !== 'laudo' || d.site !== SITE) return;
    S.laudoTs = Math.max(S.laudoTs, +d.ativo || 0);
    const sem = +d.sem || 0;
    if (sem > S.semVisto && agora() - sem < 120000) { S.semVisto = sem; if (S.u !== null && S.u + S.p + S.e > 0) S.indisp = { u: S.u, p: S.p, e: S.e, em: sem }; ciclo(); }
  });
  addEventListener('message', ev => { const d = ev.data; if (ev.source === window && d && d.__plantao === 'outro' && d.site !== SITE && d.estado) { outro = d.estado; atualizarTela(); } });
  function telaOutro() {
    const ou = $('[data-v=outro]');
    if (!outroVisivel()) { ou.hidden = true; return; }
    const parado = agora() - outro.ts > 45000;
    ou.hidden = false;
    ou.className = 'outro ' + (parado ? 'falha' : (outro.tipo || ''));
    ou.textContent = '';
    const tit = document.createElement('div'); tit.className = 'otit';
    tit.textContent = (outro.tipo === 'fila' && !parado ? '🔔 ' : outro.tipo === 'falha' || parado ? '⚠️ ' : '') + outro.nome;
    ou.append(tit);
    const todos = Array.isArray(outro.nums) ? outro.nums : [], esp = todos.find(n => n.r === 'Espera'), res = todos.find(n => /^Reserva/.test(n.r)), nums = todos.filter(n => n.r !== 'Espera' && !/^Reserva/.test(n.r));
    if (nums.length && !parado) {
      const g = document.createElement('div'); g.className = 'onums'; g.style.gridTemplateColumns = 'repeat(' + nums.length + ',1fr)';
      for (const n of nums) {
        const c = document.createElement('div'), r = document.createElement('span'), v = document.createElement('b');
        r.textContent = n.r; v.textContent = n.v; if (n.cor) { r.style.color = n.cor; v.style.color = n.cor; }
        c.append(r, v); g.append(c);
      }
      if (outro.tipo === 'falha') g.classList.add('velho');
      ou.append(g);
    }
    const info = parado ? 'monitor parado (aba fechada, deslogada ou congelada)' : (outro.tipo === 'falha' ? outro.msg : (nums.length > 1 ? outro.resumo.replace(/^.*\(/, '(') : ''));
    if (info) { const l = document.createElement('div'); l.className = 'oinfo'; l.textContent = info; ou.append(l); }
    if (res && !parado) { const l = document.createElement('div'); l.className = 'oinfo'; l.textContent = '📋 Sua lista: mais antiga há ' + (res.r === 'Reserva+' ? '≥' : '') + fmtEspera(res.v * 1000 + (agora() - outro.ts)); ou.append(l); }
    if (esp && !parado) { const l = document.createElement('div'); l.className = 'oinfo'; l.textContent = '⏱ Mais antigo esperando há ' + fmtEspera(esp.v * 1000 + (agora() - outro.ts)); ou.append(l); }
    if (typeof outro.laudados === 'number' && !parado) { const l = document.createElement('div'); l.className = 'olaud'; l.append('✅ Laudados hoje: '); const b = document.createElement('b'); b.textContent = outro.laudados; l.append(b); ou.append(l); }
  }


  // ---------- Uma única aba é o monitor ----------
  const meuId = Math.random().toString(36).slice(2);
  let souMonitor = false, meuClaim = 0, ultimoBat = 0;
  const dono = () => lerJSON(K_DONO);
  function gravarDono(ts) { localStorage.setItem(K_DONO, JSON.stringify({ id: meuId, claim: meuClaim, ts })); }
  function assumir() {
    souMonitor = true; meuClaim = agora(); window.name = NOME_ABA; gravarDono(agora()); ultimoBat = agora();
    host.setAttribute('modo', 'monitor'); lerFila(); ciclo();
  }
  function rebaixar() {
    souMonitor = false; if (window.name === NOME_ABA) window.name = '';
    if (pipWin) pipWin.close();
    host.setAttribute('modo', 'outra');
  }
  function verificarDono() { const d = dono(); if (d && d.id !== meuId && d.claim > meuClaim) rebaixar(); }

  // ---------- Interface (Shadow DOM: não mexe no CSS da página) ----------
  const host = document.createElement('div');
  host.id = 'tm-teleecg-host';
  const raiz = host.attachShadow({ mode: 'open' });
  raiz.innerHTML = `
<style>
:host{all:initial;position:fixed;right:12px;bottom:12px;z-index:2147483000;font:13px -apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif;color:#222}
:host([data-pip]){position:static;display:block}
:host([modo=monitor]) .badge, :host([modo=outra]) .box{display:none}
.box{width:280px;background:#fff;border:1px solid #bbb;border-radius:10px;box-shadow:0 4px 18px rgba(0,0,0,.25);overflow:hidden}
:host([data-pip]) .box{width:auto;border:0;border-radius:0;box-shadow:none}
.topo{display:flex;align-items:center;justify-content:space-between;padding:6px 10px;background:#f2f2f2;border-bottom:1px solid #ddd}
.topo b{font-size:13px}.topo button{border:0;background:none;font-size:15px;cursor:pointer;padding:0 4px}
.corpo{padding:8px 10px}
.alerta{padding:6px 8px;border-radius:6px;margin-bottom:6px;font-weight:600;font-size:12px}
.alerta.fila{background:#fde2e1;color:#b3261e}.alerta.info{background:#e8eef7;color:#2a4a7a}
a.laudar{display:block;text-align:center;margin:0 0 6px;padding:9px 6px;border-radius:7px;background:#1f7a3f;color:#fff!important;font-weight:700;font-size:14px;text-decoration:none}
.aviso{font-size:11px;text-align:center;margin:-2px 0 6px;color:#7a5300}
.mini a.ml{color:#1f7a3f;font-weight:700;text-decoration:underline}:host([tema=escuro]) .mini a.ml{color:#3ddc84}
.mini .ind{opacity:.4}
:host([tema=escuro]) .alerta.info{background:#1f2a3a;color:#a8c4ee}.alerta.falha{background:#fff3cd;color:#7a5300;border:1px solid #e0b100}
.nums{display:grid;grid-template-columns:repeat(3,1fr);text-align:center}
.nums span{display:block;font-size:12px}.nums b{display:block;font-size:34px;line-height:1.1}
.u{color:#d93a2b}.p{color:#e08a00}.e{color:#11914a}
.velho .nums b,.velho .total b{color:#999;text-decoration:line-through}
.total{text-align:center;font-size:17px;margin:2px 0 4px}
.status{font-size:11px;color:#555;text-align:center;margin-bottom:6px}
.botoes{display:grid;grid-template-columns:1fr 1fr;gap:5px}
@media (pointer: coarse){:host(:not([data-pip])) .box{width:200px;zoom:.85}:host(:not([data-pip])) .botoes,:host(:not([data-pip])) .status,:host(:not([data-pip])) .laud{display:none!important}}
.botoes button{padding:6px 4px;border:1px solid #bbb;border-radius:6px;background:#eee;cursor:pointer;font-size:12px;font-weight:600}
button.ligado{background:#1f7a3f;color:#fff;border-color:#1f7a3f}button.desligado{background:#b3261e;color:#fff;border-color:#b3261e}
details{margin-top:6px;font-size:12px}summary{cursor:pointer;color:#444}
.grade{display:grid;grid-template-columns:1fr 70px;gap:4px 6px;margin-top:6px;align-items:center}
.grade input[type=number]{width:62px}.dica{font-size:11px;color:#666;margin-top:4px}
.badge{background:#fff;border:1px solid #bbb;border-radius:8px;padding:6px 8px;box-shadow:0 2px 8px rgba(0,0,0,.2);font-size:12px}
.badge button{margin-left:6px;font-size:11px;cursor:pointer}
.outro{font-size:12px;padding:6px 7px;border-radius:8px;background:#f6f7f8;border:1px solid #e3e5e8;margin-bottom:8px;text-align:center}
.otit{font-weight:700;font-size:13px;margin-bottom:2px}.onums{display:grid;text-align:center}.onums span{display:block;font-size:12px}.onums b{display:block;font-size:34px;line-height:1.1}
.onums.velho b{color:#999!important;text-decoration:line-through}.oinfo{font-size:11px;margin-top:2px}
.outro.fila{background:#fde2e1;border-color:#f3b0ab}.outro.fila .otit{color:#b3261e}.outro.falha{background:#fff3cd;color:#7a5300}
:host([tema=escuro]){color:#e8eaed}
:host([tema=escuro]) .box,:host([tema=escuro]) .badge{background:#202124;border-color:#3c4043;color:#e8eaed}
:host([tema=escuro]) .topo{background:#2b2c2f;border-color:#3c4043}
:host([tema=escuro]) .topo b{color:#e8eaed}
:host([tema=escuro]) button{color:#e8eaed}
:host([tema=escuro]) .status,:host([tema=escuro]) .dica,:host([tema=escuro]) .num span{color:#9aa0a6}
:host([tema=escuro]) summary{color:#bdc1c6}
:host([tema=escuro]) .botoes button,:host([tema=escuro]) .badge button{background:#303134;border-color:#5f6368;color:#e8eaed}
:host([tema=escuro]) .botoes button.ligado{background:#1f7a3f;border-color:#1f7a3f;color:#fff}
:host([tema=escuro]) .botoes button.desligado{background:#b3261e;border-color:#b3261e;color:#fff}
:host([tema=escuro]) input[type=number]{background:#303134;color:#e8eaed;border:1px solid #5f6368}
:host([tema=escuro]) .alerta.fila{background:#5c1d1a;color:#ffb4ab}
:host([tema=escuro]) .alerta.falha{background:#4a3b00;color:#ffe08a;border-color:#7a6200}
:host([tema=escuro]) .u{color:#ff6b5e}:host([tema=escuro]) .p{color:#ffb02e}:host([tema=escuro]) .e{color:#3ddc84}
:host([tema=escuro]) .num b{color:#ff5c93}
:host([tema=escuro]) .velho .nums b,:host([tema=escuro]) .velho .total b,:host([tema=escuro]) .velho .num b{color:#777}
:host([tema=escuro]) .outro{background:#2b2c2f;border-color:#3c4043}
:host([tema=escuro]) .outro.fila{background:#4a1c1a;border-color:#8c2f2a}:host([tema=escuro]) .outro.fila .otit{color:#ffb4ab}
:host([tema=escuro]) .outro.falha{background:#4a3b00;border-color:#7a6200;color:#ffe08a}
:host([tema=escuro]) .onums span,:host([tema=escuro]) .onums b{filter:brightness(1.45)}
.laud{text-align:center;font-size:13px;margin:0 0 4px;padding:3px 6px;border-radius:6px;background:#e8f5ec;color:#145c2e}.laud b{font-size:16px}
:host([tema=escuro]) .laud{background:#1d3a28;color:#a8e6bd}
.olaud{font-size:12px;margin-top:3px;color:#145c2e}.olaud b{font-size:15px}:host([tema=escuro]) .olaud{color:#a8e6bd}
:host([data-pip][compacto]) .topo,:host([data-pip][compacto]) .corpo{display:none!important}
.mini{display:none;padding:4px 6px;cursor:pointer;user-select:none;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif}
:host([data-pip][compacto]) .mini{display:block;box-sizing:border-box}
.mini .l{display:flex;align-items:center;justify-content:center;gap:7px;padding:1px 0}
.mini .g{font-size:28px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums}
.mini .sm{display:flex;flex-direction:column;font-size:11px;line-height:1.2;white-space:nowrap}
.mini .sm b{font-size:13px}.mini .x{font-size:9px;color:#888}
.mini .s{height:1px;background:#ccc;margin:3px 6px}
.mini .velho{color:#999!important;text-decoration:line-through}
.mini.fila{background:#fde2e1}.mini.falha{background:#fff3cd}
.mini .n{color:#c2185b}.mini .li{color:#3949ab}
:host([tema=escuro]) .mini .s{background:#3c4043}
:host([tema=escuro]) .mini.fila{background:#4a1c1a}:host([tema=escuro]) .mini.falha{background:#4a3b00}
:host([tema=escuro]) .mini .n{color:#ff5c93}:host([tema=escuro]) .mini .li{color:#9fa8ff}:host([tema=escuro]) .mini .o{filter:brightness(1.45)}
[hidden]{display:none!important}
</style>
<div class="box">
  <div class="mini" data-v="mini" data-a="expandir"></div>
  <div class="topo"><b>Monitor TeleECG ${(typeof GM_info !== 'undefined' && GM_info.script && GM_info.script.version) || '3.12'}</b><span><button data-a="tema" title="Modo noturno">🌙</button><button data-a="pip" title="Janela flutuante">⧉</button><button data-a="min" title="Recolher">▾</button></span></div>
  <div class="corpo">
    <div class="alerta" hidden></div>
    <div class="nums">
      <div class="u"><span>Urgentes</span><b data-v="u">–</b></div>
      <div class="p"><span>Pref.</span><b data-v="p">–</b></div>
      <div class="e"><span>Eletivos</span><b data-v="e">–</b></div>
    </div>
    <div class="total">Total: <b data-v="t">–</b></div>
    <div class="laud" data-v="laud" hidden></div>
    <div class="status" data-v="status"></div>
    <div class="outro" data-v="outro" hidden></div>
    <div class="botoes">
      <button data-a="alarme"></button>
      <button data-a="silenciar"></button>
      <button data-a="testar">Testar som</button>
      <button data-a="agora">Atualizar agora</button>
      <button data-a="pip2">Janela flutuante</button>
      <button data-a="notif">Ativar notificações</button>
    </div>
    <details><summary>Configurações</summary>
      <div class="grade">
        <label>Limite urgentes</label><input type="number" min="0" data-c="limU">
        <label>Limite preferenciais</label><input type="number" min="0" data-c="limP">
        <label>Limite eletivos</label><input type="number" min="0" data-c="limE">
        <label>Limite total</label><input type="number" min="0" data-c="limT">
        <label>Atualizar a cada (s)</label><input type="number" min="10" max="600" data-c="atualizar">
        <label>Com urgente/pref. na fila, a cada (s, 0=não)</label><input type="number" min="0" max="120" data-c="rapido">
        <label>Mostrar Neomed</label><select data-c="outroModo"><option value="1">Só quando estiver aberto (some 2 h depois de fechar)</option><option value="2">Sempre</option><option value="0">Nunca</option></select>
        <label>Alarme da fila</label><select data-c="soUrg"><option value="0">Todos os limites</option><option value="1">Só urgentes</option></select>
        <label>Repetir alarme a cada (s)</label><input type="number" min="5" max="600" data-c="repetir">
        <label>Silenciar por (min)</label><input type="number" min="1" max="240" data-c="silencio">
        <label>Vibrar no celular se acumular</label><select data-c="vibrar"><option value="10">Sim, a cada 10 min</option><option value="5">Sim, a cada 5 min</option><option value="20">Sim, a cada 20 min</option><option value="0">Não</option></select>
        <label>Tipo de som</label><select data-c="som"><option value="0">Clássico</option><option value="1">8-bit (videogame)</option><option value="2">Aventura (harpa)</option></select>
        <label>Volume</label><input type="range" min="0" max="1" step="0.05" data-c="volume">
      </div>
      <div class="dica">Limite 0 = não usar. O alarme toca quando a contagem for igual ou maior que o limite.</div>
    </details>
  </div>
</div>
<div class="badge"><span data-v="badge">Monitor TeleECG ativo em outra aba.</span><button data-a="assumir">Usar esta aba</button></div>`;
  const $ = s => raiz.querySelector(s);
  document.body.appendChild(host);
  // ---------- Arrastar o monitor pela barra do título (duplo clique na barra = volta ao canto) ----------
  (function arrastar() {
    const K = 'teleecgMon3.pos', st = document.createElement('style');
    (document.head || document.documentElement).appendChild(st);
    const ler = () => { try { return JSON.parse(localStorage.getItem(K)); } catch { return null; } };
    const aplicar = p => {
      if (!p) { st.textContent = ''; return; }
      const x = Math.round(Math.min(Math.max(0, p.x), innerWidth - 80)), y = Math.round(Math.min(Math.max(0, p.y), innerHeight - 34));
      st.textContent = '#tm-teleecg-host{left:' + x + 'px!important;top:' + y + 'px!important;right:auto!important;bottom:auto!important}';
    };
    aplicar(ler());
    addEventListener('resize', () => aplicar(ler()));
    const topo = raiz.querySelector('.topo');
    topo.style.cursor = 'move'; topo.style.userSelect = 'none'; topo.title = 'Arraste para mover · duplo clique volta ao canto';
    topo.addEventListener('pointerdown', ev => {
      if (ev.button !== 0 || ev.target.closest('button') || host.ownerDocument !== document) return;
      const r = host.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
      let p = null;
      topo.setPointerCapture(ev.pointerId); ev.preventDefault();
      const mover = e => { p = { x: e.clientX - dx, y: e.clientY - dy }; aplicar(p); };
      const soltar = () => { topo.removeEventListener('pointermove', mover); topo.removeEventListener('pointerup', soltar); topo.removeEventListener('pointercancel', soltar); if (p) localStorage.setItem(K, JSON.stringify(p)); };
      topo.addEventListener('pointermove', mover); topo.addEventListener('pointerup', soltar); topo.addEventListener('pointercancel', soltar);
    });
    topo.addEventListener('dblclick', ev => { if (ev.target.closest('button')) return; localStorage.removeItem(K); aplicar(null); });
  })();

  raiz.querySelectorAll('[data-c]').forEach(inp => {
    inp.value = cfg[inp.dataset.c];
    inp.addEventListener('change', () => {
      let v = +inp.value; const mn = +inp.min || 0, mx = inp.max ? +inp.max : Infinity;
      if (!isFinite(v)) v = PADRAO[inp.dataset.c]; v = Math.min(mx, Math.max(mn, v));
      cfg[inp.dataset.c] = v; inp.value = v; salvarCfg(); S.ultimoSom = 0; ciclo();
    });
  });
  raiz.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    audio(); // o clique libera o áudio
    if (a === 'alarme') { cfg.alarme = !cfg.alarme; salvarCfg(); S.ultimoSom = 0; }
    if (a === 'silenciar') S.silencioAte = S.silencioAte > agora() ? 0 : agora() + cfg.silencio * 60000;
    if (a === 'testar') { tocar('fila'); setTimeout(() => tocar('falha'), 1400); }
    if (a === 'agora' || a === 'retomar') { S.sessao = null; retomar(); clicarAtualizar(); }
    if (a === 'pip' || a === 'pip2') pipWin ? pipWin.close() : abrirPip();
    if (a === 'notif' && 'Notification' in window) Notification.requestPermission().then(() => atualizarTela());
    if (a === 'min') { if (pipWin) { cfg.compacto = true; salvarCfg(); atualizarTela(); ajustarPip(); } else { cfg.min = !cfg.min; salvarCfg(); } }
    if (a === 'expandir') { cfg.compacto = false; salvarCfg(); atualizarTela(); ajustarPip(); }
    if (a === 'tema') { cfg.escuro = !cfg.escuro; salvarCfg(); aplicarTema(); }
    if (a === 'assumir') assumir();
    ciclo();
  });

  function aplicarTema() {
    host.setAttribute('tema', cfg.escuro ? 'escuro' : 'claro');
    const bt = raiz.querySelector('[data-a=tema]'); if (bt) { bt.textContent = cfg.escuro ? '☀️' : '🌙'; bt.title = cfg.escuro ? 'Modo claro' : 'Modo noturno'; }
    if (pipWin) pipWin.document.body.style.background = cfg.escuro ? '#202124' : '#fff';
  }

  function atualizarTela() {
    if (!souMonitor) {
      const d = dono();
      $('[data-v=badge]').textContent = d && agora() - d.ts < 180000 ? 'Monitor TeleECG ativo em outra aba.' : 'Nenhuma aba está monitorando a fila.';
      return;
    }
    const t = agora(), velho = S.tipo === 'falha';
    $('.box').classList.toggle('velho', velho);
    $('.corpo').hidden = !!cfg.min && !pipWin;
    $('[data-v=u]').textContent = S.u ?? '–'; $('[data-v=p]').textContent = S.p ?? '–'; $('[data-v=e]').textContent = S.e ?? '–';
    $('[data-v=t]').textContent = S.u === null ? '–' : S.u + S.p + S.e;
    const lv = $('[data-v=laud]');
    lv.hidden = S.lu === null;
    if (S.lu !== null) { lv.textContent = ''; const b = document.createElement('b'); b.textContent = S.lu + S.lp + S.le; lv.append('✅ Laudados hoje: ', b, '  (U ' + S.lu + ' · P ' + S.lp + ' · E ' + S.le + ')'); }
    const al = $('.alerta'); al.hidden = !S.tipo && !S.msg; al.className = 'alerta ' + (S.tipo || 'info'); al.textContent = (S.tipo === 'fila' ? '🔔 ' : S.tipo ? '⚠️ ' : '') + S.msg;

    const prox = Math.max(0, intervalo() - (t - S.ultimoClique));
    let st = 'Servidor: ' + hora(S.atualizadoEm) + ' (há ' + dur(t - S.atualizadoEm) + ')';
    st += S.aguardando ? ' · atualizando…' : (S.autoClique && !S.sessao ? ' · próxima em ' + dur(prox) : ' · atualização automática pausada até ' + hora(S.pausaAte).slice(0, 5) + ' (clique em Atualizar agora para voltar já)');
    if (intervalo() < cfg.atualizar * 1000) st += ' (rápido: há urgente/pref.)';
    if (S.silencioAte > t) st += ' · silenciado até ' + hora(S.silencioAte).slice(0, 5);
    if (ctx && ctx.state !== 'running') st += ' · som bloqueado: clique no painel';
    if (!ctx) st += ' · clique no painel para liberar o som';
    $('[data-v=status]').textContent = st;
    const ba = $('[data-a=alarme]'); ba.textContent = cfg.alarme ? 'Alarme LIGADO' : 'Alarme DESLIGADO'; ba.className = cfg.alarme ? 'ligado' : 'desligado';
    $('[data-a=silenciar]').textContent = S.silencioAte > t ? 'Reativar som' : 'Silenciar ' + cfg.silencio + ' min';
    $('[data-a=notif]').hidden = !('Notification' in window) || Notification.permission === 'granted';
    $('[data-a=pip2]').textContent = pipWin ? 'Voltar para a página' : 'Janela flutuante';
    telaOutro();
    telaMini();
    encaixarMini();
  }


  // ---------- Modo compacto da janela flutuante: só números e cores (clique para ver tudo) ----------
  function telaMini() {
    const m = $('[data-v=mini]');
    host.toggleAttribute('compacto', !!cfg.compacto);
    if (!pipWin || !cfg.compacto) return;
    const t = agora();
    m.textContent = ''; m.className = 'mini ' + (S.tipo || '');
    m.title = 'Clique para ver o monitor completo';
    // Uma linha por plantão: números grandes à esquerda, detalhes pequenos à direita.
    const linha = (grandes, pequenos) => {
      const l = document.createElement('div'); l.className = 'l';
      for (const [v, cls, cor, vel] of grandes) { const b = document.createElement('b'); b.className = 'g ' + (cls || '') + (vel ? ' velho' : ''); b.textContent = v ?? '–'; if (cor) b.style.color = cor; l.append(b); }
      const sm = document.createElement('div'); sm.className = 'sm';
      for (const [txt, v, cls] of pequenos) { if (txt === null) continue; const d = document.createElement('div'); d.className = cls || ''; if (v !== undefined) { const b = document.createElement('b'); b.textContent = v; d.append(txt, b); } else d.textContent = txt; if (/\bretomar\b/.test(cls || '')) { d.dataset.a = 'retomar'; d.title = 'Voltar a atualizar sozinho'; d.style.cursor = 'pointer'; d.style.textDecoration = 'underline'; } sm.append(d); }
      if (sm.childNodes.length) l.append(sm);
      m.append(l);
    };
    const vel = S.tipo === 'falha', ind = indisponivel();
    linha([[S.u, 'u' + (ind ? ' ind' : ''), null, vel], [S.p, 'p' + (ind ? ' ind' : ''), null, vel], [S.e, 'e' + (ind ? ' ind' : ''), null, vel]], [
      [S.lu !== null ? '✅ ' : null, S.lu + S.lp + S.le],
      [S.sessao ? '⚠️ sessão' : !S.autoClique ? '▶️ pausado · tocar' : S.atualizadoEm ? 'há ' + dur(t - S.atualizadoEm) : '', undefined, !S.autoClique ? 'x retomar' : 'x'],
      [ind ? '⏸ nenhum p/ você' : null, undefined, 'x']]);
    if (outroVisivel()) {
      const s = document.createElement('div'); s.className = 's'; m.append(s);
      if (t - outro.ts > 45000) linha([], [['⚠️ ' + outro.nome + ' parado', undefined, 'x']]);
      else {
        const ns = Array.isArray(outro.nums) ? outro.nums : [], lista = ns.find(n => n.r === 'Sua lista'), esp = ns.find(n => n.r === 'Espera'), res = ns.find(n => /^Reserva/.test(n.r));
        linha(ns.filter(n => n.r !== 'Sua lista' && n.r !== 'Espera' && !/^Reserva/.test(n.r)).map(n => [n.v, 'o', n.cor, outro.tipo === 'falha']), [
          [lista ? '📋 ' : null, lista && lista.v + (res ? ' · ' + (res.r === 'Reserva+' ? '≥' : '') + fmtEspera(res.v * 1000 + (t - outro.ts)) : ''), 'li'],
          [typeof outro.laudados === 'number' ? '✅ ' : null, outro.laudados],
          [esp ? '⏱ ' : null, esp && fmtEspera(esp.v * 1000 + (t - outro.ts))],
          [outro.tipo === 'falha' ? '⚠️ falha' : null, undefined, 'x']]);
      }
    }
  }
  let altMini = 0;
  function encaixarMini() {   // a janela flutuante acompanha a altura do conteúdo compacto
    if (!pipWin || !cfg.compacto) { altMini = 0; return; }
    const h = Math.ceil($('[data-v=mini]').getBoundingClientRect().height);
    if (h && Math.abs(h - altMini) > 2) { altMini = h; ajustarPip(); }
  }
  function fmtEspera(ms) {
    const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), mi = Math.floor(s % 3600 / 60), se = s % 60;
    return h ? h + 'h' + String(mi).padStart(2, '0') : mi + ':' + String(se).padStart(2, '0');
  }
  function ajustarPip() {
    if (!pipWin) return;
    try {
      const alvo = cfg.compacto ? $('[data-v=mini]') : $('.box');
      const borda = Math.max(0, pipWin.outerHeight - pipWin.innerHeight);
      pipWin.resizeTo(cfg.compacto ? 240 : 300, Math.ceil(alvo.getBoundingClientRect().height) + borda + (cfg.compacto ? 2 : 6));
    } catch { }
  }
  // ---------- Janela flutuante (Document Picture-in-Picture) ----------
  let pipWin = null, saindo = false;
  async function abrirPip() {
    if (!('documentPictureInPicture' in window)) { alert('Este Chrome não oferece a janela flutuante (Document Picture-in-Picture). Atualize o Chrome.'); return; }
    if (pipWin) return;
    try { pipWin = await window.documentPictureInPicture.requestWindow(cfg.compacto ? { width: 240, height: 150 } : { width: 300, height: 630 }); }
    catch (e) { console.warn('[Monitor TeleECG] PiP:', e); return; }
    pipWin.document.title = 'Fila TeleECG';
    pipWin.document.body.style.margin = '0';
    pipWin.document.body.style.background = cfg.escuro ? '#202124' : '#fff';
    host.setAttribute('data-pip', '');
    pipWin.document.body.append(host);
    pipWin.document.addEventListener('pointerdown', () => audio(), true);
    localStorage.setItem(K_PIP, '1');
    pipWin.addEventListener('pagehide', () => {
      pipWin = null; host.removeAttribute('data-pip'); document.body.appendChild(host);
      if (!saindo) localStorage.setItem(K_PIP, '0');
      atualizarTela();
    });
    atualizarTela();
  }
  addEventListener('pagehide', () => { saindo = true; if (souMonitor) { const d = dono(); if (d && d.id === meuId) gravarDono(0); } });

  // Na aba do monitor: primeiro clique libera o som e reabre a janela flutuante se ela estava aberta.
  document.addEventListener('pointerdown', () => {
    audio();
    if (souMonitor && !pipWin && localStorage.getItem(K_PIP) === '1') abrirPip();
  }, true);
  document.addEventListener('keydown', e => { if (e.isTrusted && souMonitor && !pipWin && localStorage.getItem(K_PIP) === '1') abrirPip(); }, true);

  // Na aba do monitor: "Iniciar laudo" aqui fecharia a janela flutuante. Oferece abrir outra aba.
  document.addEventListener('click', e => {
    if (!souMonitor || e.target.closest?.('#tm-teleecg-host')) return;
    for (let el = e.target, i = 0; el && el !== document.body && i < 6; el = el.parentElement, i++) {
      if (/^Iniciar laudo$/i.test((el.textContent || '').trim())) {
        if (confirm('Esta é a aba do MONITOR.\n\nSe você iniciar o laudo aqui, a janela flutuante fecha e o monitor para.\n\nOK = abrir uma nova aba para laudar (recomendado)\nCancelar = laudar nesta aba mesmo')) {
          e.preventDefault(); e.stopImmediatePropagation();
          window.open(location.href.split('#')[0], '_blank');
        }
        return;
      }
    }
  }, true);

  // ---------- Relógio: Worker não sofre o atraso de abas em segundo plano ----------
  function ciclo() {
    if (souMonitor) {
      verificarDono();
      if (!souMonitor) { atualizarTela(); return; }
      const t = agora();
      if (t - ultimoBat > 5000) { gravarDono(t); ultimoBat = t; }
      if (S.aguardando && t - S.aguardando > 20000) { S.aguardando = 0; S.falhas++; S.erro = 'O servidor não respondeu'; }
      if (!S.autoClique && S.pausaAte && t >= S.pausaAte) retomar();
      if (S.autoClique && !S.sessao && !S.aguardando && ajaxEmCurso === 0 && t - S.ultimoClique >= intervalo()) clicarAtualizar();
      if (!S.aguardando) lerFila();
      avaliar();
      publicar();
    }
    atualizarTela();
  }
  (function relogio() {
    let ok = false;
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(function(){postMessage(0)},1000)'], { type: 'text/javascript' }));
      const w = new Worker(url);
      w.onmessage = ciclo; w.onerror = () => { if (!ok) { ok = true; setInterval(ciclo, 1000); } };
      setTimeout(() => { if (!ok) ok = true; }, 3000);
      return;
    } catch { }
    setInterval(ciclo, 1000);
  })();
  addEventListener('storage', ev => {
    if (ev.key !== 'teleecgAmostras.alarme' || !souMonitor || !ev.newValue) return;
    try { const d = JSON.parse(ev.newValue); if (Date.now() - d.t > 60000) return; tocar('falha'); notificar('falha', d.msg); } catch { }
  });
  addEventListener('storage', ev => { if (ev.key === K_DONO) ciclo(); if (ev.key === K_CFG) { Object.assign(cfg, lerJSON(K_CFG) || {}); raiz.querySelectorAll('[data-c]').forEach(i => i.value = cfg[i.dataset.c]); aplicarTema(); } });

  aplicarTema();
  // ---------- Início ----------
  const d0 = dono();
  if (window.name === NOME_ABA || !d0 || agora() - d0.ts > 180000) assumir();
  else { host.setAttribute('modo', 'outra'); atualizarTela(); }
})();
