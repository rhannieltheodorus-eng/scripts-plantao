// ==UserScript==
// @name         Amostras TeleECG (passar sozinho)
// @namespace    teleecg-amostras
// @version      1.47.0
// @updateURL    https://raw.githubusercontent.com/rhannieltheodorus-eng/scripts-plantao/main/amostras-teleecg.user.js
// @downloadURL  https://raw.githubusercontent.com/rhannieltheodorus-eng/scripts-plantao/main/amostras-teleecg.user.js
// @description  Na página de laudo, mostra cada amostra (1, 2, 3, X...) por alguns segundos, uma após a outra, para você olhar todas sem clicar. Setas ← → (ou [ ]) trocam na hora. Não mexe no laudo.
// @match        https://telessaude.hc.ufmg.br/teleecg/teleDiagnostico/LaudarEcg.xhtml*
// @match        https://telessaude.hc.ufmg.br/teleecg/teleDiagnostico/GestaoEspecialista.xhtml*
// @match        https://telessaude.hc.ufmg.br/teleecg/login.xhtml*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==
(function () {
  // ---------- Modo escuro: inverte a página e desinverte o ECG (traçado, imagens, canvas, PDF) ----------
  function escuro() {
    let st = document.getElementById('tm-escuro-tele');
    if (localStorage.getItem('teleecgAmostras.escuro') === '0') { if (st) st.remove(); return; }
    if (st) return;
    st = document.createElement('style'); st.id = 'tm-escuro-tele';
    st.textContent = 'html{filter:invert(1) hue-rotate(180deg)!important;background:#fff!important}'
      + '.painel-tracado,img,video,canvas,iframe,embed,object,[id^="tm-"]{filter:invert(1) hue-rotate(180deg)!important}'
      + '.painel-tracado img,.painel-tracado canvas,.painel-tracado iframe,.painel-tracado embed,.painel-tracado object,[id^="tm-"] img,[id^="tm-"] canvas,[id^="tm-"] [id^="tm-"]{filter:none!important}';
    (document.head || document.documentElement).append(st);
  }
  escuro(); setInterval(escuro, 2000);
  'use strict';
  const K_ENTER = 'teleecgAmostras.enterEm';
  { const mm = location.hash.match(/tmfila=([\w-]{6,64})/); if (mm) { localStorage.setItem('teleecgAmostras.topicoFila', mm[1]); history.replaceState(null, '', location.pathname + location.search); } }
  const K_RELOGIN = 'teleecgAmostras.relogin';           // hora em que o script pediu "Sair → entrar de novo"
  const reloginRecente = () => Date.now() - (+localStorage.getItem(K_RELOGIN) || 0) < 180000;
  // avisa o Monitor TeleECG (outra aba), que toca o alarme e mostra a notificação
  // e manda push para o celular pela Ponte (ntfy): falha = prioridade alta; aviso de "saindo e entrando" = normal
  const alarme = msg => {
    localStorage.setItem('teleecgAmostras.alarme', JSON.stringify({ t: Date.now(), msg }));
    const falha = /confira|entre de novo|n[aã]o achei|3x/i.test(msg);
    try { window.postMessage({ __plantao: 'push', site: 'teleecg', titulo: falha ? '⚠️ TeleECG precisa de você' : 'TeleECG: recuperando sozinho', texto: msg, prioridade: falha ? 5 : 3, tags: [falha ? 'rotating_light' : 'arrows_counterclockwise'] }, location.origin); } catch { }
  };
  let pausaAte = 0;
  const emPausa = () => Date.now() < pausaAte;
  document.addEventListener('mousedown', e => {
    if (!e.isTrusted || !e.target.closest) return;
    if (e.target.closest('#tm-amostras, #tm-botoes-grandes')) return;
    const btn = e.target.closest('button,a,input,[onclick],.btn');
    if (btn && /^(Finalizar|Salvar\s*\/\s*Pr[oó]ximo|NORMAL|Pr[oó]ximo exame)$/i.test((btn.value || btn.textContent || '').trim())) { pausaAte = 0; return; }
    if (btn) for (let g = btn.parentElement, k = 0; g && k < 6; g = g.parentElement, k++) {   // botão rápido (grade do NORMAL)
      const bs = g.querySelectorAll('button,a,input,[onclick],.btn'); if (bs.length > 60) break;
      if ([...bs].some(x => /^NORMAL$/i.test((x.value || x.textContent || '').trim()))) { pausaAte = 0; return; }
    }
    // quadro Diagnóstico / árvore de diagnósticos (menus que abrem por cima): 20 s sem cliques do script
    const quadro = e.target.closest('.ui-menu, .ui-tieredmenu, .ui-menu-list, [class*=menu], [class*=arvore], [class*=tree], ul, li') ||
      [...document.querySelectorAll('*')].find(x => x.children.length < 40 && /^\s*Diagn[oó]stico\s*$/.test(x.firstChild && x.firstChild.nodeValue || '') && x.parentElement && x.parentElement.parentElement && x.parentElement.parentElement.contains(e.target));
    if (quadro) pausaAte = Date.now() + 10000;
  }, true);
  document.addEventListener('keydown', e => { if (e.isTrusted && !digitandoCampo(e)) pausaAte = 0; }, true);
  const digitandoCampo = e => /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '') || (e.target && e.target.isContentEditable);
  const clicarEl = el => { if (emPausa()) return; const bt = el.closest('a,button,input,[onclick],.btn,[role=button]') || el; const r = bt.getBoundingClientRect(), o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 }; const alvo = document.elementFromPoint(o.clientX, o.clientY) || bt; for (const t of ['mouseover', 'mousedown', 'mouseup', 'click']) alvo.dispatchEvent(new MouseEvent(t, o)); if (alvo !== bt && !bt.contains(alvo)) bt.click(); };
  const acharTexto = re => [...document.querySelectorAll('a,button,input,div,span,label,p')].find(x => re.test(String(x.value || x.textContent || '').trim()) && x.getClientRects().length && !x.closest('#tm-amostras'));
  // Página de erro "ViewExpiredException" (XML cru, sessão da tela expirou): volta para a Gestão, que abre de novo
  // (com a janela "Carregar chave" → Não → Iniciar laudo). No máximo 3 vezes em 10 min.
  if (!document.body || /xml/i.test(document.contentType || '')) {
    if (!document.querySelector('partial-response, error-name') && !/ViewExpired/.test(document.documentElement.textContent || '')) return;
    const K_H = 'teleecgAmostras.expiradaHist', hist = JSON.parse(localStorage.getItem(K_H) || '[]').filter(t => Date.now() - t < 600000);
    if (hist.length >= 3) { alarme('TeleECG: tela expirada 3x em 10 min, confira a aba'); return; }
    hist.push(Date.now()); localStorage.setItem(K_H, JSON.stringify(hist));
    localStorage.setItem(K_RELOGIN, String(Date.now()));
    alarme('TeleECG: tela expirou, abrindo a Gestão de novo');
    setTimeout(() => { location.href = location.origin + '/teleecg/teleDiagnostico/GestaoEspecialista.xhtml'; }, 800);
    return;
  }
  // Tela de login: só depois que o script pediu para sair. Aperta "Acesso MG" quando o Chrome já preencheu usuário e senha.
  if (/\/login\.xhtml/.test(location.pathname)) {
    const doScript = reloginRecente();
    let digitouEm = 0; document.addEventListener('keydown', () => { digitouEm = Date.now(); }, true);
    (async () => {
      for (const ini = Date.now(); Date.now() - ini < (doScript ? 20000 : 600000); ) {
        await new Promise(r => setTimeout(r, 500));
        const campos = [...document.querySelectorAll('input')].filter(i => /text|email|password/i.test(i.type) && i.getClientRects().length);
        const senha = campos.find(i => i.type === 'password'), user = campos.find(i => i.type !== 'password');
        let preenchido = senha && user && senha.value && user.value;
        try { preenchido = preenchido || (senha && senha.matches(':-webkit-autofill') && user.matches(':-webkit-autofill')); } catch { }
        const bt = acharTexto(/^Acesso MG$/i);
        if (preenchido && bt && Date.now() - digitouEm > 1500) {   // senha preenchida (Chrome/Safari) e você parou de digitar
          localStorage.setItem(K_RELOGIN, String(Date.now()));       // na Gestão: fecha a "Carregar chave" e inicia o laudo
          clicarEl(bt); return;
        }
      }
      if (!doScript) return;
      localStorage.removeItem(K_RELOGIN);
      alarme('TeleECG deslogou e o Chrome não preencheu a senha: entre de novo');
    })();
    return;
  }
  const digitando = e => { const t = e.target; if (t.isContentEditable || /TEXTAREA|SELECT/.test(t.tagName)) return true; return t.tagName === 'INPUT' && !/^(button|submit|reset|image|checkbox|radio)$/i.test(t.type); };
  // Gestão especialista: Enter = "Iniciar laudo" (e, na página seguinte, "Próximo exame" sozinho)
  if (/GestaoEspecialista/.test(location.pathname)) {
    document.addEventListener('keyup', e => { if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey && !digitando(e)) { e.preventDefault(); e.stopPropagation(); } }, true);
  document.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || digitando(e)) return;
      if (document.querySelector('.modal.in, .ui-dialog[aria-hidden="false"]')) return;   // há uma janela aberta: deixa o Enter dela
      const el = [...document.querySelectorAll('a,button,div,span,label,p')].find(x => /^\s*Iniciar laudo\s*$/i.test(x.textContent || '') && x.getClientRects().length);
      if (!el) return;
      e.preventDefault(); e.stopPropagation();
      sessionStorage.setItem(K_ENTER, String(Date.now()));
      const bt = el.closest('a,button,[onclick],.btn,[role=button]') || el.parentElement || el;
      const r = bt.getBoundingClientRect(), o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
      const alvo = document.elementFromPoint(o.clientX, o.clientY) || bt;
      for (const t of ['mouseover', 'mousedown', 'mouseup', 'click']) alvo.dispatchEvent(new MouseEvent(t, o));
    }, true);
    // clique do mouse em "Iniciar laudo": na página seguinte o "Próximo exame" vai sozinho, como no Enter
    document.addEventListener('click', e => {
      if (!e.isTrusted) return;
      for (let el = e.target, i = 0; el && el !== document.body && i < 6; el = el.parentElement, i++)
        if (/^\s*Iniciar laudo\s*$/i.test(el.textContent || '')) { sessionStorage.setItem(K_ENTER, String(Date.now())); return; }
    }, true);
    // depois de entrar de novo: janela "Carregar chave" → "Não" (como você faz), e segue para Iniciar laudo
    // também quando você acabou de entrar (veio do login) ou clicou em "Iniciar plantão" com o mouse
    let fluxoRodando = false;
    document.addEventListener('click', e => {
      if (!e.isTrusted || fluxoRodando) return;
      for (let el = e.target, i = 0; el && el !== document.body && i < 6; el = el.parentElement, i++)
        if (/^\s*Iniciar plant[aã]o\s*$/i.test(el.textContent || '')) { localStorage.setItem(K_RELOGIN, String(Date.now())); fluxoRelogin(true); return; }
    }, true);
    if (reloginRecente() || /login\.xhtml/i.test(document.referrer)) { fluxoRelogin(false); return; }
    function fluxoRelogin(jaCliquei) {
      if (fluxoRodando) return; fluxoRodando = true;
      (async () => {
        let cliqueiPlantao = jaCliquei;
        for (const ini = Date.now(); Date.now() - ini < 20000; ) {
          await new Promise(r => setTimeout(r, 300));
          if (acharTexto(/^Carregar chave/i)) {
            const nao = acharTexto(/^N[aã]o(\s+\S+){0,2}$/i); if (nao) { clicarEl(nao); await new Promise(r => setTimeout(r, 800)); break; }
            continue;
          }
          // plantão não iniciado ("Inicie novo plantão"): clica em "Iniciar plantão" (você só fecha o aviso OK)
          const ip = !cliqueiPlantao && [...document.querySelectorAll('a,button,div,span,label,p')].find(x => /^\s*Iniciar plant[aã]o\s*$/i.test(x.textContent || '') && x.getClientRects().length);
          if (ip) { cliqueiPlantao = true; clicarEl(ip.closest('a,button,[onclick]') || ip); continue; }
          if (Date.now() - ini > 6000 && !acharTexto(/^Iniciar plant[aã]o$/i)) break;   // sem chave e plantão já iniciado
        }
        if (window.name === 'teleecg-monitor-v3') return;   // aba do Monitor: só fecha a chave, não inicia laudo aqui
        localStorage.removeItem(K_RELOGIN);
        sessionStorage.setItem('teleecgAmostras.relancar', String(Date.now()));
        location.href = location.origin + '/teleecg/teleDiagnostico/GestaoEspecialista.xhtml';
      })();
    }
    // voltou por causa de "Plantão inválido": inicia o laudo de novo sozinho
    const rel = +sessionStorage.getItem('teleecgAmostras.relancar') || 0;
    if (Date.now() - rel < 20000) {
      sessionStorage.removeItem('teleecgAmostras.relancar');
      (async () => {
        for (const ini = Date.now(); Date.now() - ini < 10000; ) {
          await new Promise(r => setTimeout(r, 300));
          const el = [...document.querySelectorAll('a,button,div,span,label,p')].find(x => /^\s*Iniciar laudo\s*$/i.test(x.textContent || '') && x.getClientRects().length);
          if (!el) continue;
          sessionStorage.setItem(K_ENTER, String(Date.now()));
          const bt = el.closest('a,button,[onclick],.btn,[role=button]') || el.parentElement || el;
          const r = bt.getBoundingClientRect(), o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
          const alvo = document.elementFromPoint(o.clientX, o.clientY) || bt;
          for (const t of ['mouseover', 'mousedown', 'mouseup', 'click']) alvo.dispatchEvent(new MouseEvent(t, o));
          return;
        }
      })();
    }
    return;
  }
  setInterval(() => {
    if (!/Erro interno no servidor|input_cod_exame|Falha ao carregar/i.test(document.body.textContent || '')) return;
    if (window.__tmErroInt) return; window.__tmErroInt = 1;
    const K_H = 'teleecgAmostras.erroIntHist', hist = JSON.parse(localStorage.getItem(K_H) || '[]').filter(t => Date.now() - t < 600000);
    if (hist.length >= 3) { alarme('TeleECG: erro ao carregar o exame 3x em 10 min, confira'); return; }
    hist.push(Date.now()); localStorage.setItem(K_H, JSON.stringify(hist));
    sessionStorage.setItem('teleecgAmostras.relancar', String(Date.now()));
    setTimeout(() => { location.href = location.origin + '/teleecg/teleDiagnostico/GestaoEspecialista.xhtml'; }, 600);
  }, 700);
  const K = 'teleecgAmostras.seg';
  let seg = 0.15;   // fixo, o mais rápido (o controle − / + saiu do painel)   // padrão: o mais rápido que ainda desenha cada traçado            // segundos em cada amostra
  let lista = [], atual = -1, timer = null, vistos = new Set(), exameVisto = '';

  // As amostras são os botões da coluna à esquerda do traçado com "1", "2", "3"... ou "X".
  // Documentos onde procurar: a página e os quadros internos (iframes) do mesmo site.
  function docs() {
    const out = [document];
    for (const f of document.querySelectorAll('iframe,frame')) { try { if (f.contentDocument && f.contentDocument.body) out.push(f.contentDocument); } catch { } }
    return out;
  }
  function acharAmostras() {
    // Jeito exato do TeleECG (visto no diagnóstico): <input id="id-amostra1" class="btn-amostra" onclick=...>
    const exatas = [...document.querySelectorAll('input.btn-amostra, [id^="id-amostra"]')].filter(el => el.getClientRects().length && !el.disabled);
    if (exatas.length) return exatas.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    for (const d of docs()) {
      const W = d.defaultView || window;
      const ok = el => { const r = el.getBoundingClientRect(); return r.width > 8 && r.width < 100 && r.height > 25 && r.left < 260 && !el.closest('#tm-amostras'); };
      // 1) pelo rótulo "1", "2", "3", "4", "X" (texto, value ou title), inclusive desenhos SVG
      let cand = [...d.querySelectorAll('body *')].filter(el => /^([1-9]|X)$/i.test(String(el.value || el.textContent || el.getAttribute('title') || '').trim()));
      cand = cand.map(el => { let e = el; for (let k = 0; k < 4 && e && !ok(e); k++) e = e.parentElement; return e && ok(e) ? e : null; }).filter(Boolean);
      cand = [...new Set(cand)];
      cand = cand.filter(el => !cand.some(o => o !== el && o.contains(el)));
      // 2) se não achou, varre a faixa da borda esquerda procurando blocos estreitos e altos empilhados
      if (cand.length < 2) {
        const vistos = new Set(); cand = [];
        for (const x of [6, 14, 22, 30]) for (let y = 60; y < W.innerHeight; y += 12) {
          let el = d.elementFromPoint(x, y);
          while (el && el !== d.body && !ok(el)) el = el.parentElement;
          if (el && el !== d.body && !vistos.has(el)) { vistos.add(el); cand.push(el); }
        }
        cand = cand.filter(el => !cand.some(o => o !== el && o.contains(el)));
      }
      if (cand.length >= 2) return cand.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    }
    return [];
  }
  // Diagnóstico (sem dados de paciente): o que existe na borda esquerda da tela. Clique no texto do painel para copiar.
  function diagnostico() {
    const linhas = ['Amostras TeleECG ' + (typeof GM_info !== 'undefined' ? '' : '') + 'diag', 'iframes: ' + document.querySelectorAll('iframe,frame').length + ' (acessíveis: ' + (docs().length - 1) + ')'];
    const desc = el => { const r = el.getBoundingClientRect(), t = (el.textContent || '').trim(); return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '') + ' ' + Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + (t.length <= 3 ? ' "' + t + '"' : '') + (el.onclick || el.getAttribute('onclick') ? ' [onclick]' : ''); };
    for (let y = 150; y < innerHeight; y += 60) linhas.push('y' + y + ': ' + document.elementsFromPoint(15, y).slice(0, 4).map(desc).join(' < '));
    const bt = typeof botaoProximo === 'function' ? botaoProximo() : null;
    for (const el of [...document.querySelectorAll('a,button,input,div,span,label')].filter(el => /Pr[oó]ximo exame/i.test(String(el.value || el.textContent || '')) && String(el.textContent).length < 60).slice(0, 8))
      linhas.push('prox: ' + desc(el) + (el.getAttribute('href') ? ' href=' + el.getAttribute('href').slice(0, 40) : '') + (el === bt ? ' <== escolhido' : '') + ' pai: ' + (el.parentElement ? desc(el.parentElement) : ''));
    // botão NORMAL: como é feito (só estrutura do botão, sem dados do paciente)
    const esc = typeof acharBotao === 'function' ? acharBotao(/^NORMAL$/) : null;
    for (const el of [...document.querySelectorAll('*')].filter(el => /^\s*NORMAL\s*$/.test(String(el.value || el.textContent || '')) && !el.closest('#tm-amostras')).slice(0, 6)) {
      const at = [...el.attributes].filter(x => x.name !== 'style').map(x => x.name + '=' + String(x.value).slice(0, 160)).join(' | ');
      linhas.push('normal: <' + el.tagName.toLowerCase() + '> ' + at + (el === esc ? ' <== escolhido' : '') + (el.disabled ? ' DISABLED' : '') + ' vis=' + el.getClientRects().length);
      if (el.parentElement) linhas.push('   pai: <' + el.parentElement.tagName.toLowerCase() + '> ' + [...el.parentElement.attributes].filter(x => x.name !== 'style').map(x => x.name + '=' + String(x.value).slice(0, 120)).join(' | '));
    }
    linhas.push('jQuery: ' + (typeof window.jQuery) + ' PrimeFaces: ' + (typeof window.PrimeFaces) + ' passos N: ' + (window.__tmPassosN || []).join(' > '));
    return linhas.join('\n');
  }
  function mostrar(i) {
    if (!lista.length || emPausa()) return;
    atual = (i + lista.length) % lista.length;
    // Clica como um mouse de verdade, no ponto central do botão (alguns botões só reagem a mousedown/mouseup).
    const el0 = lista[atual], r = el0.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const alvo = document.elementFromPoint(x, y) || el0, o = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0 };
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) alvo.dispatchEvent(t.startsWith('pointer') ? new PointerEvent(t, o) : new MouseEvent(t, o));
    if (alvo !== el0 && !el0.contains(alvo)) el0.click();        // algo por cima do botão (dica, régua): clica no próprio botão
    vistos.add(atual);
    painel();
  }
  function rodar() {
    clearTimeout(timer);
    if (vistos.size >= lista.length) { mostrar(0); return; }   // viu todas: volta para a 1 e para
    timer = setTimeout(() => { mostrar(atual + 1); rodar(); }, seg * 1000);
  }
  function iniciar() {
    lista = acharAmostras();
    if (lista.length < 2) { painel(); return; }
    vistos = new Set(); mostrar(0); rodar();
  }

  // Painelzinho no canto: mostra o andamento e deixa ajustar o tempo.
  const box = document.createElement('div'); box.id = 'tm-amostras';
  box.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:6px;z-index:2147483646;background:#202124;color:#fff;font:12px -apple-system,Arial;padding:6px 8px;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,.3);display:flex;gap:6px;align-items:center';
  document.body.appendChild(box);
  function painel() {
    box.textContent = '';
    const tx = document.createElement('span'); tx.style.cursor = 'pointer'; tx.title = 'Clique para copiar um diagnóstico (sem dados de paciente)';
    tx.onclick = () => { navigator.clipboard.writeText(diagnostico()).then(() => { tx.textContent = 'Diagnóstico copiado: cole no chat do Claude'; }).catch(() => { }); };
    tx.textContent = lista.length < 2 ? 'Amostras: não encontrei (' + lista.length + ')' : 'Amostra ' + (atual + 1) + '/' + lista.length + (vistos.size >= lista.length ? ' · todas vistas ✓' : ' · próxima em ' + seg + ' s');
    const b = (r, f, t) => { const x = document.createElement('button'); x.textContent = r; x.title = t; x.style.cssText = 'cursor:pointer;border:0;border-radius:4px;padding:2px 7px;margin-left:4px;background:#f2f2f2 !important;color:#111 !important;font:bold 12px/1.3 system-ui,sans-serif !important;text-shadow:none !important;min-width:20px'; x.onclick = f; return x; };
    box.append(tx,
      b('↻', iniciar, 'Passar todas de novo'),
      b('🔍 diag', abrirBusca, 'Buscar diagnóstico (tecla /) — para quando o menu + fecha sozinho'),
      b('🌙', () => { localStorage.setItem('teleecgAmostras.escuro', localStorage.getItem('teleecgAmostras.escuro') === '0' ? '1' : '0'); escuro(); }, 'Modo escuro: liga/desliga (o ECG não muda)'));
    if (estadoEsp) {
      const e = b('🔁 ' + (esperarLigado ? 'Próximo exame: ' + estadoEsp : 'Apertar "Próximo exame" sozinho: desligado'), () => { esperarLigado = !esperarLigado; localStorage.setItem(K_ESP, esperarLigado ? '1' : '0'); ultimaAtividade = Date.now(); estadoEsp = esperarLigado ? 'tentando a cada ' + intEsp + ' s (0x)' : 'desligado'; painel(); }, 'Clique para ligar/desligar');
      if (esperarLigado) box.append(
        b('−', () => { intEsp = Math.max(2, intEsp - 1); localStorage.setItem('teleecgAmostras.intEsp', intEsp); estadoEsp = 'tentando a cada ' + intEsp + ' s (' + tentativas + 'x)'; painel(); }, 'Clicar mais rápido (mínimo 2 s)'),
        b('+', () => { intEsp = Math.min(30, intEsp + 1); localStorage.setItem('teleecgAmostras.intEsp', intEsp); estadoEsp = 'tentando a cada ' + intEsp + ' s (' + tentativas + 'x)'; painel(); }, 'Clicar mais devagar'));
      e.style.marginLeft = '6px'; e.style.background = esperarLigado ? '#1f7a3f' : '#555'; e.style.color = '#fff'; box.append(e);
    }
  }

  // Teclado: → ou ] próxima, ← ou [ anterior (fora de campos de texto).
  document.addEventListener('keydown', e => {
    if (digitando(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight' || e.key === ']') { e.preventDefault(); mostrar(atual + 1); rodar(); }
    if (e.key === 'ArrowLeft' || e.key === '[') { e.preventDefault(); mostrar(atual - 1); rodar(); }
  }, true);

  // ---------- Busca de diagnóstico: o menu "+" do TeleECG às vezes fecha sozinho. Aqui você digita parte do nome
  // ou o código (ex.: "QT", "4.3.1", "ramo esq") e o script clica no item do próprio menu por você. ----------
  const itensDiag = () => {
    const vistos = new Map();
    for (const el of document.querySelectorAll('li, a, span, div, td')) {
      if (el.closest('#tm-amostras, #tm-busca-diag, #tm-botoes-grandes')) continue;
      const t = rotulo(el);
      if (!/^\d\.\d+(\.\d+)*\s*-\s*\S/.test(t) || t.length > 120) continue;
      if ([...el.children].some(c => rotulo(c) === t)) continue;        // fica com o elemento mais de dentro
      if (!vistos.has(t)) vistos.set(t, el);
    }
    return [...vistos.entries()];
  };
  const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // conta o diagnóstico só no laudo: ignora o menu escondido do TeleECG e os avisos do próprio script
  function conta(texto) {
    let n = 0; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t; (t = w.nextNode()); ) {
      const p = t.parentElement; if (!p || p.closest('[id^="tm-"], .dropdown-menu, script, style')) continue;
      n += t.nodeValue.split(texto).length - 1;
    }
    return n;
  }
  async function escolherDiag(texto, el) {
    const antes = conta(texto);
    const alvo = el.closest('a, li, [onclick]') || el;
    const clicarTudo = x => { for (const t of ['mouseover', 'mousedown', 'mouseup', 'click']) x.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })); };
    const entrou = async ms => { for (const ini = Date.now(); Date.now() - ini < ms; ) { await new Promise(r => setTimeout(r, 200)); if (conta(texto) > antes) return true; } return false; };
    // TeleECG: <li class="frase-ecg-menu-item" data-frase-cod=…><a class="frase_item_link">, dentro de dropdowns do Bootstrap
    // (escondidos). O clique é tratado pelo jQuery da página: tenta, um de cada vez, até o diagnóstico entrar.
    const li = el.closest('li.frase-ecg-menu-item') || el.closest('li');
    const a = (li && li.querySelector('a.frase_item_link')) || el.closest('a') || alvo;
    const $ = window.jQuery || window.$;
    const tentativas = [
      () => { a.click(); },
      () => { if ($) $(a).trigger('click'); },
      () => { if ($ && li) $(li).trigger('click'); },
      () => { if (li) { for (let p = li.parentElement; p && p !== document.body; p = p.parentElement) if (p.matches('li.dropdown, li.dropdown-submenu, .dropdown, .btn-group')) p.classList.add('open'); } clicarTudo(a); },
    ];
    for (const t of tentativas) {
      if (conta(texto) > antes) return true;
      try { t(); } catch { }
      if (await entrou(4000)) return true;     // espera o TeleECG (lento) antes de tentar o próximo jeito
    }
    return false;
  }
  function abrirBusca() {
    const velho = document.getElementById('tm-busca-diag'); if (velho) { velho.remove(); return; }
    const w = document.createElement('div'); w.id = 'tm-busca-diag';
    w.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:48px;z-index:2147483647;width:min(460px,94vw);background:#202124;color:#fff;font:13px -apple-system,Arial;padding:8px;border-radius:10px;box-shadow:0 4px 16px rgba(0,0,0,.4)';
    const inp = document.createElement('input'); inp.placeholder = 'Diagnóstico: digite parte do nome ou o código (Esc fecha)';
    inp.style.cssText = 'width:100%;box-sizing:border-box;padding:8px;border-radius:6px;border:0;font-size:14px;color:#111;background:#fff';
    const res = document.createElement('div'); res.style.cssText = 'max-height:50vh;overflow:auto;margin-top:6px';
    w.append(inp, res); document.body.append(w); inp.focus();
    let todos = itensDiag(), sel = 0, achados = [];
    const desenhar = () => {
      const q = norm(inp.value.trim()).split(/\s+/).filter(Boolean);
      achados = todos.filter(([t]) => q.every(p => norm(t).includes(p))).slice(0, 12); sel = Math.min(sel, Math.max(0, achados.length - 1));
      res.textContent = '';
      if (!todos.length) { res.textContent = 'Não achei a lista de diagnósticos nesta página.'; return; }
      achados.forEach(([t, el], i) => {
        const d = document.createElement('div'); d.textContent = t;
        d.style.cssText = 'padding:6px 8px;border-radius:6px;cursor:pointer;' + (i === sel ? 'background:#1f7a3f' : '');
        d.onmousedown = ev => { ev.preventDefault(); escolher(i); };
        res.append(d);
      });
    };
    const escolher = async i => {
      const a = achados[i]; if (!a) return;
      w.remove(); faixa('adicionando: ' + a[0].slice(0, 40) + '… (aguarde)', '#1565c0');
      const ok = await escolherDiag(a[0], a[1]);
      if (ok) { faixa('✓ ' + a[0].slice(0, 40), '#1f7a3f'); return; }
      // não entrou: copia como o item é feito na página (só o menu, sem dados do paciente) para eu ajustar
      const desc = [];
      for (let e = a[1], k = 0; e && e !== document.body && k < 8; e = e.parentElement, k++) {
        const at = [...e.attributes].map(x => x.name + '="' + String(x.value).slice(0, 160) + '"').join(' ');
        desc.push('<' + e.tagName.toLowerCase() + ' ' + at + '> vis=' + (e.getClientRects().length > 0) + ' filhos=' + e.children.length);
      }
      const txtDiag = 'Amostras diag busca\nitem: ' + a[0] + '\n' + desc.join('\n');
      navigator.clipboard.writeText(txtDiag).then(() => faixa('não entrou · diagnóstico copiado: cole no chat do Claude', '#a33'), () => faixa('não consegui adicionar, use o menu +', '#a33'));
    };
    inp.addEventListener('input', () => { sel = 0; desenhar(); });
    inp.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') w.remove();
      else if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, achados.length - 1); desenhar(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); desenhar(); e.preventDefault(); }
      else if (e.key === 'Enter') { e.preventDefault(); escolher(sel); }
    });
    desenhar();
  }
  document.addEventListener('keydown', e => {
    if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !digitando(e) && /LaudarEcg/.test(location.pathname)) { e.preventDefault(); abrirBusca(); }
  }, true);

  // Começa quando um exame novo aparece (inclusive depois de "Próximo exame", que troca o exame sem recarregar).
  setInterval(() => {
    const m = (document.body.textContent.match(/Exame:\s*(\d{5,})/) || [])[1] || '';
    const chave = m || (acharAmostras().length + ':' + location.href);
    if (chave !== exameVisto) { exameVisto = chave; setTimeout(iniciar, 500); }
  }, 1000);
  // ---------- Esperando exame: aperta "Próximo exame" por você enquanto você está na frente da tela ----------
  // Só na tela "Não existem mais exames na fila", a cada 3 s (ajustável, mínimo 2 s), e para sozinho se ninguém
  // mexer no mouse/teclado desta página por 3 min (para nunca pegar exame com você longe).
  const K_ESP = 'teleecgAmostras.esperar';
  let intEsp = Math.max(2, +localStorage.getItem('teleecgAmostras.intEsp') || 3);   // segundos entre cliques (mínimo 2 s)
  let esperarLigado = localStorage.getItem(K_ESP) !== '0', ultimaAtividade = Date.now(), ultimaTentativa = 0, tentativas = 0, estadoEsp = '';
  for (const ev of ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart']) addEventListener(ev, () => { ultimaAtividade = Date.now(); }, { passive: true, capture: true });
  function semExameVisivel() {
    const r = document.evaluate("//text()[contains(., 'existem mais exames')]", document.body, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < r.snapshotLength; i++) { const el = r.snapshotItem(i).parentElement; if (el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden') return true; }
    return false;
  }
  // O botão verde inteiro (não o balãozinho de dica que aparece ao passar o mouse).
  function botaoProximo() {
    const txt = [...document.querySelectorAll('a,button,input,div,span,label')].filter(el => /^\s*Pr[oó]ximo exame\s*$/i.test(String(el.value || el.textContent || '')) && el.getClientRects().length && !el.closest('#tm-amostras') && !/tooltip/i.test(el.className + ' ' + (el.parentElement && el.parentElement.className)));
    for (const el of txt) {
      const bt = el.closest('a,button,input,[onclick],.btn,[role=button]') || el.parentElement;
      const r = bt.getBoundingClientRect();
      if (r.width > 60 && r.height > 25) return bt;
    }
    return null;
  }
  // Clica como mouse de verdade no ponto que fica no meio do botão (o mesmo elemento que o seu clique acertaria).
  function clicarComoMouse(bt) {
    if (emPausa()) return;
    const r = bt.getBoundingClientRect(), x = r.left + r.width * 0.75, y = r.top + r.height / 2;
    const alvo = document.elementFromPoint(x, y) || bt, o = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0, buttons: 1 };
    for (const t of ['mouseover', 'mousedown', 'mouseup', 'click'])
      alvo.dispatchEvent(t.startsWith('pointer') ? new PointerEvent(t, o) : new MouseEvent(t, o));
    if (alvo !== bt && !bt.contains(alvo) && !alvo.contains(bt)) bt.click();
  }
  setInterval(() => {
    const antes = estadoEsp;
    if (!semExameVisivel()) { estadoEsp = ''; tentativas = 0; }
    else if (!esperarLigado) estadoEsp = 'desligado';
    else if (Date.now() - ultimaAtividade > 180000) estadoEsp = 'pausado: mexa o mouse aqui para continuar';
    else {
      const falta = intEsp * 1000 - (Date.now() - ultimaTentativa);
      if (falta <= 0) {
        const bt = botaoProximo();
        // depois de 5 tentativas sem exame: volta à Gestão e inicia o laudo de novo (às vezes o exame só aparece assim)
        const gest = tentativas >= 5 && localStorage.getItem('teleecgAmostras.reiniciar5') !== '0' && [...document.querySelectorAll('a,button,div,span')].find(x => /^\s*Gest[aã]o especialista\s*$/i.test(x.textContent || '') && x.getClientRects().length && !x.closest('#tm-amostras'));
        if (gest) {
          // o ciclo "5 tentativas → Gestão → Iniciar" já rodou 2x em 10 min sem abrir exame: sai e entra de novo
          const K_C = 'teleecgAmostras.cicloHist', hc = JSON.parse(localStorage.getItem(K_C) || '[]').filter(t => Date.now() - t < 600000);
          if (hc.length >= 2) { localStorage.setItem(K_C, '[]'); tentativas = 0; ultimaTentativa = Date.now(); sairEEntrar('fila não abre exame'); return; }
          hc.push(Date.now()); localStorage.setItem(K_C, JSON.stringify(hc));
        }
        if (gest) { ultimaTentativa = Date.now(); tentativas = 0; sessionStorage.setItem('teleecgAmostras.relancar', String(Date.now())); estadoEsp = '5 tentativas: voltando à Gestão e iniciando de novo'; painel(); clicarComoMouse(gest.closest('a,button,[onclick],.btn,[role=button]') || gest); return; }
        if (bt) { ultimaTentativa = Date.now(); tentativas++; clicarComoMouse(bt); }
      }
      estadoEsp = 'tentando a cada ' + intEsp + ' s (' + tentativas + 'x)';
    }
    if (estadoEsp !== antes || estadoEsp.startsWith('tentando')) painel();
  }, 1000);
  // ---------- Tecla N = laudo Normal em cascata ----------
  // N (fora de campos de texto): espera as amostras terem passado, aperta NORMAL, depois "Finalizar"
  // e, na janela "Laudo final", "Salvar / Próximo". Esc cancela enquanto estiver no meio.
  let cascata = null;
  const rotulo = el => String(el.value || el.textContent || '').replace(/\s+/g, ' ').trim();
  const visivelT = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  function acharBotao(re) {
    const c = [...document.querySelectorAll('button, input[type=button], input[type=submit], a, span, div, td')].filter(el => !el.closest('#tm-amostras') && re.test(rotulo(el)) && rotulo(el).length < 40 && visivelT(el));
    return c.filter(el => !c.some(o => o !== el && el.contains(o)))[0] || null;
  }
  setInterval(() => {
    let f = null; try { f = JSON.parse(localStorage.getItem('teleecgMon.fila') || 'null'); } catch { }
    let el = document.getElementById('tm-fila-local');
    if (!f || Date.now() - f.ts > 180000 || !box) { if (el) el.remove(); return; }
    if (!el || !box.contains(el)) { el = document.createElement('span'); el.id = 'tm-fila-local'; el.style.cssText = 'margin-left:8px;padding:1px 7px;border-radius:4px;background:#333;font-weight:700'; box.prepend(el); }
    const v = r => { const x = (f.nums || []).find(n => n.r === r); return x ? x.v : '?'; };
    el.textContent = '📥 U ' + v('Urgentes') + ' · P ' + v('Pref.') + ' · E ' + v('Eletivos');
  }, 2000);
  function faixa(txt, cor) { (window.__tmPassosN = window.__tmPassosN || []).push(txt); if (window.__tmPassosN.length > 12) window.__tmPassosN.shift(); box.querySelectorAll('.tm-faixa').forEach(x => x.remove()); const t = document.createElement('span'); t.className = 'tm-faixa'; t.textContent = ' · ' + txt; t.style.cssText = 'margin-left:6px;padding:1px 6px;border-radius:4px;background:' + cor; box.append(t); }
  function esperar(cond, ms) { return new Promise(res => { const ini = Date.now(), t = setInterval(() => { const v = cond(); if (v || Date.now() - ini > ms || !cascata) { clearInterval(t); res(cascata ? v : null); } }, 80); }); }
  const txt = () => document.body.textContent;
  const semDiag = () => visTexto(/Nenhum registro adicionado/i);
  // só o que está VISÍVEL no quadro Diagnóstico: a árvore de diagnósticos (botão +) também contém "3.0.1", escondida
  const visTexto = re => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (re.test(n.nodeValue) && n.parentElement && !n.parentElement.closest('#tm-amostras') && n.parentElement.getClientRects().length && getComputedStyle(n.parentElement).visibility !== 'hidden') return true; } return false; };
  const temNormal = () => visTexto(/(?:^|[^\d.])3\.0\.1(?![\d.])/);
  // Finalizar → (espera) → Salvar / Próximo; tolera o sistema lento e o aviso "Selecione pelo menos um diagnóstico"
  function sairEEntrar(motivo) {
    const K_H = 'teleecgAmostras.reloginHist', hist = JSON.parse(localStorage.getItem(K_H) || '[]').filter(t => Date.now() - t < 1800000);
    if (hist.length >= 2) { faixa(motivo + ': já tentei sair e entrar 2x em 30 min, confira', '#a33'); alarme('TeleECG travado (' + motivo + '): confira a aba do laudo'); return; }
    const sair = acharTexto(/^Sair$/i);
    if (!sair) { alarme('TeleECG travado (' + motivo + '): não achei "Sair"'); return; }
    hist.push(Date.now()); localStorage.setItem(K_H, JSON.stringify(hist));
    localStorage.setItem(K_RELOGIN, String(Date.now()));
    alarme('TeleECG travado (' + motivo + '): saindo e entrando de novo');
    faixa(motivo + ': saindo e entrando de novo…', '#b26a00');
    setTimeout(() => clicarEl(sair), 600);
  }
  const numExame = () => (document.body.textContent.match(/Exame:\s*(\d{5,})/) || [])[1] || '';
  const salvou = () => visTexto(/registro foi salvo/i);
  async function finalizarESalvar(rotuloFaixa) {
    const exame = numExame();
    const mesmo = () => numExame() === exame && !salvou();          // exame trocou ou já salvou: nunca clicar de novo
    for (let tent = 0; tent < 4 && cascata; tent++) {
      if (!mesmo()) { cascata = null; painel(); faixa('✓ ' + rotuloFaixa + ' enviado', '#1f7a3f'); return; }
      if (semDiag()) { if (!(await esperar(() => !semDiag() || !mesmo(), 8000))) throw new Error('nenhum diagnóstico no laudo'); }
      if (!cascata || !mesmo()) { cascata = null; painel(); return; }
      await new Promise(r => setTimeout(r, 500));            // deixa o servidor registrar o diagnóstico
      if (!mesmo() || semDiag()) continue;
      const fin = await esperar(() => acharBotao(/^Finalizar$/i), 4000); if (!fin) throw new Error('não achei "Finalizar"');
      if (!mesmo()) continue;
      clicarComoMouse(fin);
      // espera a janela "Laudo final" (sistema lento: até 15 s); se ela abriu, nunca clica Finalizar de novo
      const r = await esperar(() => acharBotao(/^Salvar\s*\/\s*Pr[oó]ximo$/i) || (/Selecione (pelo|ao) menos um diagn/i.test(txt()) && 'erro') || (!mesmo() && 'trocou'), 15000);
      if (!cascata) return;
      if (r === 'trocou') { cascata = null; painel(); faixa('✓ ' + rotuloFaixa + ' enviado', '#1f7a3f'); return; }
      if (r && r !== 'erro') { clicarComoMouse(r); cascata = null; painel(); faixa('✓ ' + rotuloFaixa + ' enviado', '#1f7a3f'); return; }
      faixa(rotuloFaixa + ': sistema lento, tentando de novo…', '#b26a00');
      await new Promise(r2 => setTimeout(r2, 1500));
    }
    throw new Error('"Salvar / Próximo" não apareceu');
  }
  async function amostrasVistas() {
    if (lista.length < 2) await esperar(() => lista.length >= 2, 2000);
    if (lista.length >= 2 && !(await esperar(() => vistos.size >= lista.length, 8000))) throw new Error('as amostras ainda não passaram todas');
  }
  async function laudoNormal() {
    if (cascata) return;
    cascata = {};
    try {
      painel(); faixa('N: Normal…', '#1f7a3f');
      faixa('N: esperando amostras', '#1f7a3f');
      await amostrasVistas(); if (!cascata) return;
      if (!semDiag() && !temNormal()) throw new Error('já há outro diagnóstico no laudo; confira e use ⌘+Enter');
      if (!temNormal()) {                                     // a IA deles às vezes já põe o normal: aí não clica de novo
        const nl = acharBotao(/^NORMAL$/); if (!nl) throw new Error('não achei o botão NORMAL');
        const bt = nl.closest('button,a,input,[onclick],.btn,[role=button]') || nl;
        faixa('N: clicando NORMAL', '#1f7a3f');
        bt.click();                                             // clique nativo no botão (o jeito que o JSF/PrimeFaces sempre aceita)
        if (!(await esperar(() => temNormal() || !semDiag(), 2500))) {
          if (!cascata) return;
          faixa('N: NORMAL de novo (mouse)', '#b26a00');
          clicarComoMouse(bt);
        }
        if (!(await esperar(() => temNormal() && !semDiag(), 10000))) throw new Error('o diagnóstico normal não entrou');
      }
      await finalizarESalvar('Normal');
    } catch (e) { cascata = null; painel(); faixa('N parou: ' + e.message, '#a33'); if (/normal não entrou/.test(e.message) && Date.now() - ultimaAtividade < 180000) sairEEntrar('NORMAL não respondeu'); }
  }
  // clique SEU (mouse) no botão NORMAL: depois que o diagnóstico entra, segue sozinho Finalizar → Salvar / Próximo
  document.addEventListener('click', ev => {
    if (!ev.isTrusted || cascata || localStorage.getItem('teleecgAmostras.normalMouse') === '0') return;
    const el = ev.target.closest && ev.target.closest('button,a,input,[onclick],.btn,[role=button]');
    if (!el || el.closest('#tm-amostras, #tm-botoes-grandes')) return;
    const rot = rotulo(el);
    // NORMAL ou qualquer botão rápido do mesmo grupo (AIRV, SAE, BRE, APRV…)
    // sobe até 6 níveis procurando o bloco que também tem o botão NORMAL (a grade dos botões rápidos)
    let rapido = /^NORMAL$/i.test(rot);
    if (!rapido && rot.length <= 16) for (let g = el.parentElement, k = 0; g && k < 6 && !rapido; g = g.parentElement, k++) {
      const bs = [...g.querySelectorAll('button,a,input[type=button],input[type=submit],[onclick],.btn')];
      if (bs.length > 60) break;
      rapido = bs.some(x => x !== el && /^NORMAL$/i.test(rotulo(x)));
    }
    if (!rapido) return;
    const eNormal = /^NORMAL$/i.test(rot);
    if (!semDiag()) return;                       // já havia outro diagnóstico: você finaliza (F)
    cascata = {};
    (async () => {
      try {
        painel(); faixa(rot + ' (mouse): esperando entrar…', '#1f7a3f');
        if (!(await esperar(() => !semDiag() && (!eNormal || temNormal()), 10000))) throw new Error('o diagnóstico não entrou');
        await new Promise(r => setTimeout(r, 400));
        await amostrasVistas(); if (!cascata) return;
        await finalizarESalvar(rot);
      } catch (e) { cascata = null; painel(); faixa(rot + ' parou: ' + e.message, '#a33'); }
    })();
  }, true);
  async function finalizarAtalho() {
    if (cascata) return;
    cascata = {};
    try { painel(); faixa('⌘+Enter: finalizando…', '#1f7a3f'); await amostrasVistas(); if (cascata) await finalizarESalvar('Laudo'); }
    catch (e) { cascata = null; painel(); faixa('⌘+Enter parou: ' + e.message, '#a33'); }
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && cascata) { cascata = null; painel(); faixa('cancelado', '#555'); return; }
    // ⌘+Enter, ⌥+Espaço ou Ctrl+Espaço (⌘+Espaço o Mac reserva para o Spotlight e não chega ao navegador)
    // F sozinho (mão esquerda, indicador) também finaliza; não vale enquanto você digita
    const teclaF = e.code === 'KeyF' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && !digitando(e);
    if ((teclaF || (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) || (e.code === 'Space' && (e.altKey || e.ctrlKey) && !e.metaKey)) && !e.repeat) {
      if (semExameVisivel()) return;
      // na janela "Laudo final" já aberta: só Salvar / Próximo
      const sp = acharBotao(/^Salvar\s*\/\s*Pr[oó]ximo$/i);
      e.preventDefault(); e.stopPropagation();
      if (sp && !cascata) { clicarComoMouse(sp); faixa('✓ Salvar / Próximo', '#1f7a3f'); return; }
      finalizarAtalho(); return;
    }
    if ((e.key !== 'n' && e.key !== 'N' && e.code !== 'Space') || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if (digitando(e)) return;
    if (localStorage.getItem('teleecgAmostras.teclaN') === '0') { faixa('N desligado', '#555'); return; }
    if (semExameVisivel()) { faixa('N: sem exame aberto', '#555'); return; }
    if (cascata) { faixa('N: já em andamento (Esc cancela)', '#555'); return; }
    e.preventDefault(); e.stopPropagation(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); laudoNormal();
  }, true);
  (async () => {
    const t0 = +sessionStorage.getItem(K_ENTER) || 0;
    if (Date.now() - t0 > 20000) return;
    sessionStorage.removeItem(K_ENTER);
    let bt = null;
    for (const ini = Date.now(); Date.now() - ini < 12000 && !bt; ) { await new Promise(r => setTimeout(r, 100)); bt = acharAmostras().length ? 'exame' : botaoProximo(); }
    if (bt && bt !== 'exame') { clicarComoMouse(bt); faixa('Enter: Próximo exame', '#1f7a3f'); }
  })();
  setInterval(() => {
    if (numExame()) localStorage.removeItem('teleecgAmostras.cicloHist');   // abriu exame: zera o contador de ciclos
    if (!visTexto(/Plant[aã]o inv[aá]lido/i)) return;
    if (Date.now() - ultimaAtividade > 180000) return;
    const K_REL = 'teleecgAmostras.relancarHist', hist = JSON.parse(localStorage.getItem(K_REL) || '[]').filter(t => Date.now() - t < 600000);
    if (hist.length >= 3) { if (!window.__tmRelAvisado) { window.__tmRelAvisado = 1; localStorage.setItem(K_REL, '[]'); sairEEntrar('Plantão inválido'); } return; }
    const g = [...document.querySelectorAll('a,button,div,span')].find(x => /^\s*Gest[aã]o especialista\s*$/i.test(x.textContent || '') && x.getClientRects().length && !x.closest('#tm-amostras'));
    if (!g) return;
    hist.push(Date.now()); localStorage.setItem(K_REL, JSON.stringify(hist));
    sessionStorage.setItem('teleecgAmostras.relancar', String(Date.now()));
    faixa('Plantão inválido: voltando e iniciando de novo', '#b26a00');
    clicarComoMouse(g.closest('a,button,[onclick],.btn,[role=button]') || g);
  }, 1000);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || digitando(e) || cascata) return;
    const bt = botaoProximo(); if (!bt) return;
    e.preventDefault(); e.stopPropagation(); clicarComoMouse(bt); faixa('Enter: Próximo exame', '#1f7a3f');
  }, true);
  // Clique SEU em "Finalizar" → aperta "Salvar / Próximo" sozinho quando a janela "Laudo final" abrir.
  // Não aperta se a janela tiver um alerta (Urgente/Conteúdo do alerta) aberto: aí é você quem confere e salva.
  let autoSalvar = null;
  document.addEventListener('click', e => {
    if (!e.isTrusted || cascata || localStorage.getItem('teleecgAmostras.autoSalvar') === '0') return;
    const fin = acharBotao(/^Finalizar$/i);
    if (!fin || !(fin === e.target || fin.contains(e.target) || e.target.contains(fin))) return;
    const id = autoSalvar = {};
    (async () => {
      faixa('Finalizar: Salvar / Próximo em seguida (Esc cancela)', '#1f7a3f');
      for (const ini = Date.now(); Date.now() - ini < 10000; ) {
        await new Promise(r => setTimeout(r, 100));
        if (autoSalvar !== id) return;
        if (/Selecione (pelo|ao) menos um diagn/i.test(document.body.textContent)) { autoSalvar = null; faixa('sem diagnóstico: não salvei', '#a33'); return; }
        const sp = acharBotao(/^Salvar\s*\/\s*Pr[oó]ximo$/i);
        if (!sp) continue;
        const dlg = sp.closest('.modal, .ui-dialog, [role=dialog]') || document.body;
        if (/Urgente\s*:|Conte[uú]do do alerta/i.test(dlg.textContent) && [...dlg.querySelectorAll('textarea,select')].some(x => x.getClientRects().length > 0 && /alerta|urgente/i.test((x.closest('div,td,tr') || x).textContent))) { autoSalvar = null; faixa('há alerta no laudo final: confira e salve você', '#b26a00'); return; }
        await new Promise(r => setTimeout(r, 250));
        if (autoSalvar !== id) return;
        clicarComoMouse(sp); autoSalvar = null; faixa('✓ Salvar / Próximo', '#1f7a3f'); return;
      }
      if (autoSalvar === id) autoSalvar = null;
    })();
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && autoSalvar) { autoSalvar = null; faixa('cancelado', '#555'); } }, true);
  // Se a plataforma reclamar "É necessário visualizar todas as amostras": em vez do aviso, repassa as amostras
  // mais devagar (0,7 s cada) e aperta Finalizar de novo. No máximo 2 vezes por exame.
  let repasses = {}, origAlert = window.alert;
  window.alert = function (msg) {
    if (/visualizar todas as amostras/i.test(String(msg)) && lista.length && (repasses[numExame()] || 0) < 2) {
      repasses[numExame()] = (repasses[numExame()] || 0) + 1;
      cascata = null; autoSalvar = null;
      (async () => {
        faixa('repassando amostras devagar…', '#b26a00');
        clearTimeout(timer);
        for (let i = 0; i < lista.length; i++) { mostrar(i); await new Promise(r => setTimeout(r, 700)); }
        mostrar(0); await new Promise(r => setTimeout(r, 400));
        finalizarAtalho();
      })();
      return;
    }
    return origAlert.apply(this, arguments);
  };
  painel();
  // ---------- Botões grandes para o dedo (celular/tablet): NORMAL e FINALIZAR, a mesma cascata das teclas ----------
  (() => {
    const pref = localStorage.getItem('teleecgAmostras.botoesGrandes');   // '1' sempre · '0' nunca · vazio = só em tela de toque
    if (pref === '0' || (pref !== '1' && !matchMedia('(pointer: coarse)').matches)) return;
    const bar = document.createElement('div');
    bar.id = 'tm-botoes-grandes';
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483646;display:flex;gap:10px;padding:10px;padding-bottom:max(10px,env(safe-area-inset-bottom));background:rgba(20,20,20,.85)';
    const mk = (txt, cor, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.style.cssText = 'flex:1;min-height:64px;font:700 22px system-ui;color:#fff !important;background:' + cor + ' !important;border:0;border-radius:12px;touch-action:manipulation'; b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fn(); }); bar.append(b); };
    mk('NORMAL', '#1f7a3f', () => { if (semExameVisivel()) return faixa('sem exame aberto', '#555'); laudoNormal(); });
    mk('FINALIZAR', '#1565c0', () => { if (semExameVisivel()) return faixa('sem exame aberto', '#555'); const sp = acharBotao(/^Salvar\s*\/\s*Pr[oó]ximo$/i); if (sp && !cascata) { clicarComoMouse(sp); return; } finalizarAtalho(); });
    const detalhes = () => [...document.querySelectorAll('a,button,span,div,i')].filter(e => /^(Exibir|Ocultar) detalhes do exame$/i.test((e.textContent || '').trim()) && !e.closest('#tm-botoes-grandes'))[0];
    // ECG inteiro na tela: copia o traçado (imagem, canvas ou SVG) para uma camada que cabe na tela; toque gira, ✕ fecha
    const alternarEcg = () => {
      const velho = document.getElementById('tm-ecg-inteiro'); if (velho) { velho.remove(); return; }
      const cands = [...document.querySelectorAll('img, canvas, svg')].filter(e => !e.closest('#tm-amostras, #tm-botoes-grandes')).map(e => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width > 120 && r.height > 80);
      if (!cands.length) return faixa('não achei o traçado', '#555');
      // o traçado do exame costuma ser várias figuras (uma por derivação) ou uma só grande: junta as do mesmo painel
      cands.sort((x, y) => y[1].width * y[1].height - x[1].width * x[1].height);
      const painelT = cands[0][0].closest('.painel-tracado, [class*=tracado], [id*=tracado]') || cands[0][0].parentElement;
      const figs = cands.filter(([e]) => painelT.contains(e));
      const ov = document.createElement('div'); ov.id = 'tm-ecg-inteiro';
      ov.style.cssText = 'position:fixed;left:0;right:0;top:0;bottom:' + (bar.getBoundingClientRect().height + 36) + 'px;z-index:2147483645;background:#fff;overflow:auto;-webkit-overflow-scrolling:touch';
      const caixa = document.createElement('div'); caixa.style.cssText = 'position:relative;transform-origin:0 0';
      const base = painelT.getBoundingClientRect();
      let W = 0, H = 0;
      for (const [e, r] of figs) {
        let src = '';
        try { src = e.tagName === 'IMG' ? e.currentSrc || e.src : e.tagName === 'CANVAS' ? e.toDataURL() : 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(e)); } catch { continue; }
        const im = new Image(); im.src = src;
        const x = r.left - base.left + painelT.scrollLeft, y = r.top - base.top + painelT.scrollTop;
        im.style.cssText = 'position:absolute;left:' + x + 'px;top:' + y + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
        caixa.append(im); W = Math.max(W, x + r.width); H = Math.max(H, y + r.height);
      }
      caixa.style.width = W + 'px'; caixa.style.height = H + 'px';
      let deitado = W > H && innerHeight > innerWidth;   // ECG largo no celular em pé: deita para ocupar a tela toda
      const ajustar = () => {
        const vw = innerWidth, vh = ov.clientHeight || (innerHeight - 120);
        if (deitado) { const k = Math.min(vh / W, vw / H); caixa.style.transform = 'translate(' + (H * k) + 'px,0) rotate(90deg) scale(' + k + ')'; }
        else { const k = Math.min(vw / W, vh / H); caixa.style.transform = 'scale(' + k + ')'; }
      };
      ajustar();
      const fechar = document.createElement('button'); fechar.textContent = '✕ fechar';
      fechar.style.cssText = 'position:fixed;right:10px;top:10px;opacity:.85;z-index:2147483647;padding:12px 18px;border:0;border-radius:10px;background:#333;color:#fff;font:700 16px system-ui';
      fechar.onclick = ev => { ev.stopPropagation(); ov.remove(); };
      const girar = document.createElement('button'); girar.textContent = '⟳ girar';
      girar.style.cssText = 'position:fixed;left:10px;top:10px;opacity:.85;z-index:2147483647;padding:12px 18px;border:0;border-radius:10px;background:#6a4a9c;color:#fff;font:700 16px system-ui';
      girar.onclick = ev => { ev.stopPropagation(); deitado = !deitado; ajustar(); };
      ov.dataset.ex = numExame(); ov.append(caixa, girar, fechar); document.body.append(ov);
    };
    mk('ECG ⛶', '#6a4a9c', alternarEcg);
    mk('✕', '#555', () => { if (cascata) { cascata = null; faixa('cancelado', '#555'); } });
    bar.lastChild.style.flex = '0 0 64px';
    bar.children[2].style.flex = '0 0 88px';
    // ao abrir cada exame no celular: esconde os detalhes para o ECG aparecer inteiro (o botão ECG ⇄ mostra de novo)
    let exameOcultado = '', exameEcg = '';
    setInterval(() => {
      const ex = numExame(), ov = document.getElementById('tm-ecg-inteiro');
      if (ov && ov.dataset.ex !== ex) ov.remove();
      if (!ex || ex === exameEcg || localStorage.getItem('teleecgAmostras.ecgAuto') === '0') return;
      if (!/todas vistas|n[aã]o encontrei/.test(box.textContent || '')) return;      // espera as amostras passarem
      exameEcg = ex; if (!document.getElementById('tm-ecg-inteiro')) alternarEcg();
    }, 400);
    setInterval(() => {
      if (localStorage.getItem('teleecgAmostras.ecgPrimeiro') === '0') return;
      const ex = numExame(); if (!ex || ex === exameOcultado) return;
      const d = detalhes(); if (!d) return;
      exameOcultado = ex;
      if (/^Ocultar/i.test((d.textContent || '').trim())) clicarComoMouse(d.closest('a,button,[onclick],.btn,[role=button]') || d);
    }, 500);
    // Fila vinda do Mac (o mesmo resumo do widget, pelo ntfy): aparece acima dos botões
    const fila = document.createElement('div');
    fila.style.cssText = 'position:absolute;left:10px;right:10px;top:-30px;height:26px;border-radius:8px;background:rgba(20,20,20,.85);color:#fff;font:600 14px system-ui;display:flex;align-items:center;justify-content:center';
    bar.style.position = 'fixed'; bar.append(fila);
    const K_T = 'teleecgAmostras.topicoFila';
    const mostrarFila = txt => { fila.textContent = txt; fila.style.pointerEvents = /^[\w-]{6,64}$/.test(localStorage.getItem(K_T) || '') ? 'none' : 'auto'; };
    fila.addEventListener('click', () => {
      if (/^[\w-]{6,64}$/.test(localStorage.getItem(K_T) || '')) return;   // já ligada: esbarrar não abre nada (troca só por QR)
      const v = prompt('Cole o código da fila (no Mac: painel do Monitor Neomed › Configurações › "Copiar código da fila p/ o celular"):', localStorage.getItem(K_T) || '');
      if (v !== null) { localStorage.setItem(K_T, v.trim()); lerFila(); }
    });
    async function lerFila() {
      const t = localStorage.getItem(K_T) || '';
      if (!/^[\w-]{6,64}$/.test(t)) return mostrarFila('📡 Fila: toque aqui para ligar');
      try {
        const r = await fetch('https://ntfy.sh/' + t + '/json?poll=1&since=45m', { cache: 'no-store' });
        const linhas = (await r.text()).trim().split('\n').filter(Boolean);
        let st = null, ts = 0;
        for (const l of linhas) { try { const ev = JSON.parse(l); if (ev.event === 'message') { st = JSON.parse(ev.message); ts = ev.time * 1000; } } catch { } }
        if (!st) return mostrarFila('📡 Fila: sem dados do Mac nos últimos 45 min');
        const min = Math.round((Date.now() - ts) / 60000), p = [];
        if (st.t) p.push('TeleECG U ' + (st.t.u ?? '?') + ' · P ' + (st.t.p ?? '?') + ' · E ' + (st.t.e ?? '?'));
        if (st.n) p.push('Neomed ' + (st.n.q ?? '?'));
        mostrarFila('📡 ' + (p.join('  |  ') || 'sem números') + ' · há ' + min + ' min');
      } catch { mostrarFila('📡 Fila: não consegui ler agora'); }
    }
    lerFila(); setInterval(lerFila, 60000);
    document.body.append(bar);
    document.body.style.paddingBottom = '96px';
  })();
  console.log('[Amostras TeleECG] ativo; amostras achadas:', acharAmostras().length);
})();
