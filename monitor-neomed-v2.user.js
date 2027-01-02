// ==UserScript==
// @name         Monitor Neomed
// @namespace    neomed-monitor
// @version      2.37.0
// @updateURL    https://raw.githubusercontent.com/rhannieltheodorus-eng/scripts-plantao/main/monitor-neomed-v2.user.js
// @downloadURL  https://raw.githubusercontent.com/rhannieltheodorus-eng/scripts-plantao/main/monitor-neomed-v2.user.js
// @description  Avisa cada ECG novo na Neomed (inclusive no celular), reserva com um toque ou sozinho no modo Disponível, acompanha suas reservas e os laudados do dia.
// @match        https://app.neomed.tech/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==
(function () {
  'use strict';
  // ---------- Laudo: atalho ⌘+Enter e confirmação rápida ----------
  // ⌘+Enter, ⌥+Espaço ou Ctrl+Espaço aperta "Enviar laudo"; na janela de confirmação, aperta "Confirmar envio".
  // Confirmação rápida (Configurações): depois que VOCÊ aperta "Enviar laudo", a janela "Confirmação do laudo"
  // é confirmada sozinha em 0,4 s (Esc cancela), MENOS quando o laudo parece crítico:
  // termo crítico no título/texto (IAM, supra ST, BAVT, TV, FV, assistolia...) ou "Exame crítico? Sim" marcado.
  // Nesses casos a janela fica aberta para você conferir e confirmar.
  (function laudoRapido() {
    const CRITICOS = [
      'IAM', 'infarto', 'supra', 'SUPRA ST', 'corrente de les', 'isquemia', 'sem SST alto risco', 'alto risco',
      'BAVT', 'BAV total', 'BAV de alto grau', 'BAV 2', 'BAV de 2', 'BAV de segundo', 'Mobitz', 'bloqueio atrioventricular total',
      'taquicardia ventricular', 'TV', 'TVNS', 'fibrila[cç][aã]o ventricular', 'FV', 'flutter ventricular', 'torsade',
      'assistolia', 'parada', 'pausa', 'bradicardia extrema',
      'Brugada', 'QT longo', 'QT prolongado', 'hipercalemia', 'hiperpotassemia', 'Wellens', 'de Winter',
      'pr[eé]-excita', 'WPW', 'Wolff', 'alta resposta', 'taquicardia supraventricular', 'TSV',
      'marcapasso com falha', 'falha de comando', 'falha de sensibilidade', 'disfun[cç][aã]o de marcapasso', 'cr[ií]tico'
    ];
    const tira = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const RE = new RegExp('(^|[^A-Za-z0-9])(' + CRITICOS.map(tira).join('|') + ')(?![A-Za-z0-9])', 'i');
    const cfgL = () => { try { return JSON.parse(localStorage.getItem('neomedMon1.cfg') || '{}'); } catch { return {}; } };
    const ligado = () => { try { return (JSON.parse(localStorage.getItem('neomedMon1.cfg') || '{}').autoConfirmar ?? 1) !== 0; } catch { return true; } };
    const visivel = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    const botao = re => [...document.querySelectorAll('button, [role=button], a')].find(b => re.test((b.textContent || '').trim()) && visivel(b) && !b.disabled);
    const noLaudo = () => /\/physician\/exams\/(?!panel)/.test(location.pathname);
    let enviouEm = 0, timer = 0, aviso = null, ultimoEnvio = 0;
    // registra todo clique em "Enviar laudo" (seu, do atalho ou do modelo): a janela de confirmação depois disso é do exame atual
    document.addEventListener('click', ev => { const b = ev.target.closest && ev.target.closest('button, [role=button], a'); if (b && /^Enviar laudo$/i.test((b.textContent || '').trim())) ultimoEnvio = Date.now(); }, true);
    function mostrar(txt, cor) {
      if (!aviso) { aviso = document.createElement('div'); aviso.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:8px 14px;border-radius:8px;font:600 14px system-ui;color:#fff;box-shadow:0 4px 16px #0005;pointer-events:none'; }
      aviso.textContent = txt; aviso.style.background = cor; (document.body || document.documentElement).appendChild(aviso);
      clearTimeout(aviso._t); aviso._t = setTimeout(() => aviso.remove(), 4000);
    }
    function janelaDe(btn) { let el = btn; for (let k = 0; k < 12 && el; k++) { if (/Confirma[cç][aã]o do laudo/i.test(el.textContent || '')) return el; el = el.parentElement; } return null; }
    function checar() {
      if (!enviouEm || Date.now() - enviouEm > 6000 || timer) return;
      const conf = botao(/^Confirmar envio$/i); if (!conf) return;
      const jan = janelaDe(conf); if (!jan) return;
      enviouEm = 0;
      const textos = [jan.innerText || jan.textContent || '', ...[...jan.querySelectorAll('textarea, input[type=text]')].map(x => x.value)].join('\n');
      const semPergunta = tira(textos).replace(/Exame cr[ií]tico\??/gi, ' ').replace(/Tem certeza[^\n]*/gi, ' ');
      const radioSim = [...jan.querySelectorAll('input[type=radio]')].find(r => r.checked && /^\s*Sim\s*$/i.test((r.closest('label') || r.parentElement || {}).textContent || ''));
      const m = semPergunta.match(RE);
      if (/\bX{2,3}\b/i.test(textos)) { mostrar('⚠️ O laudo ainda tem "XX": complete antes de confirmar', '#c62828'); return; }
      if (m || radioSim) { mostrar('⚠️ Possível crítico (' + (m ? m[2] : 'marcado Sim') + '): confira e confirme você', '#c62828'); return; }
      mostrar('✓ Confirmando envio… (Esc cancela)', '#2e7d32');
      timer = setTimeout(() => { timer = 0; const c = botao(/^Confirmar envio$/i); if (c && janelaDe(c)) c.click(); }, 400);
    }
    // Botão/modelo "Normal" (ex.: "A - Normal", "E - Normal para a Idade"): quando VOCÊ clica nele,
    // espera o texto do laudo ser preenchido e aperta "Enviar laudo" (a confirmação segue a regra acima). Esc cancela.
    let normalTimer = 0, viaTeclaN = false;
    // Lacuna do modelo ("XX", "xx bpm"...): preenche com a FC se ela aparecer escrita na página; senão seleciona o XX.
    // Em qualquer caso NÃO envia: você confere/digita e manda com ⌘+Enter (a confirmação segue a regra de críticos).
    const RE_LACUNA = /\bX{2,3}\b/i;
    function fcNaPagina() {
      // junta todos os textos da página (fora do laudo e do monitor), mesmo quando o número está num elemento separado
      const partes = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) { const pe = n.parentElement; if (pe && !pe.closest('textarea, [contenteditable], #tm-neomed-host, script, style') && n.nodeValue.trim()) partes.push(n.nodeValue.trim()); }
      const fora = partes.join(' ');
      const m = fora.match(/\b(?:Frequ[eê]ncia\s+card[ií]aca(?:\s+m[eé]dia)?|Freq\.?\s*card\.?|FC|F\.C\.|Heart\s+rate|HR|Vent(?:ricular)?\.?\s*rate)\s*[:=]?\s*(\d{2,3})\s*(?:bpm)?/i);
      const v = m ? +m[1] : 0;
      return v >= 20 && v <= 250 ? v : 0;
    }
    function marcarLacuna() {
      const ta = [...document.querySelectorAll('textarea')].filter(visivel).find(t => RE_LACUNA.test(t.value));
      if (!ta) return false;
      const fc = fcNaPagina();
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      let m = ta.value.match(RE_LACUNA), i = m.index, len = m[0].length;
      if (fc) {
        set.call(ta, ta.value.slice(0, i) + fc + ta.value.slice(i + len)); ta.dispatchEvent(new Event('input', { bubbles: true }));
        len = String(fc).length;
        mostrar('FC ' + fc + ' bpm (lida da página): confira e mande com ⌘+Enter', '#1565c0');
      } else mostrar('Digite a frequência (XX selecionado) e mande com ⌘+Enter', '#1565c0');
      ta.focus(); ta.setSelectionRange(i, i + len);
      const linha = ta.value.slice(0, i).split('\n').length; ta.scrollTop = Math.max(0, (linha - 3) * 18);
      ta.scrollIntoView({ block: 'center' });
      return true;
    }
    const K_NORMAL = 'neomedMon2.ultimoNormal';
    const textoLaudo = () => [...document.querySelectorAll('textarea, [contenteditable="true"], [contenteditable=""]')].filter(visivel).map(t => t.value ?? t.innerText).join('\n');
    document.addEventListener('click', ev => {
      if (!(ev.isTrusted || viaTeclaN) || !noLaudo() || !ligado() || (cfgL().autoNormal ?? 1) === 0) return;
      const peloAtalho = viaTeclaN; viaTeclaN = false;
      let el = ev.target, alvo = peloAtalho ? (el.textContent || '').trim().slice(0, 60) || 'modelo' : null;
      for (let k = 0; !alvo && k < 4 && el && el !== document.body; k++, el = el.parentElement) {
        const t = (el.textContent || '').trim();
        if (t.length > 80) break;
        // só o próprio item clicado (ou um invólucro com exatamente o mesmo texto), nunca a lista inteira
        if ((t.match(/(^|[^A-Za-z])[A-Z]\s*-\s+\S/g) || []).length > 1 || el.querySelectorAll('li, button, [role=button], [role=treeitem], [role=option]').length > 1) break;
        if ((/\bnormal\b/i.test(t) && !/anormal|normalidade/i.test(t)) || /^Laudar como ADRV$/i.test(t)) { alvo = t; break; }
      }
      // Qualquer outro modelo da lista "Template de laudos" (ex.: F - DAC › A - Área Inativa Inferior):
      // envia só depois que o texto do laudo mudar (clicar num grupo só abre/fecha e não muda o texto).
      let exigeTexto = false;
      if (!alvo && (cfgL().autoModelo ?? 1) !== 0) {
        const t0 = (ev.target.textContent || '').trim();
        let painel = ev.target;
        for (let k = 0; k < 12 && painel && !/A - ECG Normal/.test(painel.textContent || ''); k++) painel = painel.parentElement;
        if (painel && t0 && t0.length <= 80 && !/^(Enviar laudo|Declarar pend|Laudar como)/i.test(t0) && !ev.target.closest('input, textarea, #tm-neomed-host')) { alvo = t0; exigeTexto = true; }
      }
      if (!alvo) return;
      if (ev.isTrusted && /\bnormal\b/i.test(alvo)) localStorage.setItem(K_NORMAL, alvo);   // a tecla N usa o mesmo item que você costuma clicar
      const antes = textoLaudo(), ini = Date.now();
      clearInterval(normalTimer);
      const avisoTexto = () => { if (aviso) aviso.remove(); };
      mostrar('✓ ' + alvo + ': enviando… (Esc cancela)', '#2e7d32');
      normalTimer = setInterval(() => {
        const agoraTxt = textoLaudo();
        const dt = Date.now() - ini, encheu = agoraTxt.trim() && agoraTxt !== antes;
        if (dt > 4000) { clearInterval(normalTimer); normalTimer = 0; mostrar('Não achei o botão Enviar laudo: envie você', '#555'); return; }
        // envia quando o texto mudou; se a Neomed usar um editor que o script não enxerga, envia mesmo assim após 1,2 s
        if (exigeTexto && !encheu) { if (dt > 1500) { clearInterval(normalTimer); normalTimer = 0; avisoTexto(); } return; }
        if (dt < 400 || (!encheu && dt < 1200)) return;
        clearInterval(normalTimer); normalTimer = 0;
        if (marcarLacuna()) return;   // modelo com "XX" (ex.: FA): não envia, deixa a frequência para você
        const env = botao(/^Enviar laudo$/i); if (!env) return;
        env._viaAtalho = true; env.click();
      }, 100);
    }, true);
    // ---------- Exame novo: rola até o traçado; tecla N = Normal; outras letras abrem o grupo de modelos ----------
    let exameChave = '', exameEm = 0;
    const txt = el => (el.textContent || '').trim();
    function maiorTracado() {
      let melhor = null, area = 0;
      for (const el of document.querySelectorAll('img, canvas, svg, object, embed, iframe')) {
        if (el.closest('#tm-neomed-host')) continue;
        const r = el.getBoundingClientRect(), a = r.width * r.height;
        if (r.width >= 300 && r.height >= 150 && a > area && visivel(el)) { melhor = el; area = a; }
      }
      return melhor;
    }
    setInterval(() => {
      if (!noLaudo()) return;
      const chave = location.pathname + location.search;
      if (chave === exameChave) return;
      const eraOutro = !!exameChave;
      if (giroEl) { giroEl.style.transform = ''; giroEl = null; giro = 0; }
      exameChave = chave; exameEm = Date.now();
      // A janela "Confirmação do laudo" do exame anterior às vezes fica aberta sobre o exame novo
      // (acontece depois de marcar crítico). Fecha com "Retornar para o exame" — nunca confirma.
      const iniJ = Date.now(), tj = setInterval(() => {
        if (!eraOutro || Date.now() - iniJ > 2500 || exameChave !== chave) return clearInterval(tj);
        if (ultimoEnvio >= iniJ || viaTeclaN || normalTimer) return clearInterval(tj);   // você já está laudando este exame: não mexe
        const conf = botao(/^Confirmar envio$/i), volta = botao(/^Retornar para o exame$/i);
        if (conf && volta && janelaDe(conf)) { clearInterval(tj); volta.click(); }
      }, 40);
      if ((cfgL().rolarEcg ?? 1) === 0) return;
      const ini = Date.now(), t = setInterval(() => {
        if (exameChave !== chave || Date.now() - ini > 8000) return clearInterval(t);
        const el = maiorTracado(); if (!el) return;
        clearInterval(t);
        const y = el.getBoundingClientRect().top + window.scrollY - 90;   // desconta o cabeçalho fixo da Neomed
        window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
        if (el.getBoundingClientRect().top > 200) el.scrollIntoView({ block: 'start' });   // página que rola por dentro de um painel
      }, 200);
    }, 300);
    // itens curtos e "mais internos" (sem um filho com o mesmo texto)
    function itens(filtro) {
      const c = [...document.body.querySelectorAll('*')].filter(el => {
        if (/^(SCRIPT|STYLE|SVG|PATH|UL|OL|TABLE|TBODY)$/i.test(el.tagName) || el.closest('#tm-neomed-host') || el.children.length > 4) return false;
        const t = txt(el); return t.length > 0 && t.length <= 60 && filtro(t) && visivel(el);
      });
      return c.filter(el => !c.some(o => o !== el && el.contains(o) && txt(o) === txt(el)));
    }
    // Tecla R: gira o traçado 90° (cada toque gira mais 90°). Gira a "moldura" do visualizador de PDF/imagem,
    // por isso funciona no Chrome e no Firefox sem mexer no exame. Volta ao normal ao abrir o próximo exame.
    let giro = 0, giroEl = null;
    function girarTracado() {
      const el = maiorTracado(); if (!el) return avisoCinza('Não achei o traçado para girar');
      if (el !== giroEl) { if (giroEl) giroEl.style.transform = ''; giroEl = el; giro = 0; }
      giro = (giro + 90) % 360;
      const r = el.getBoundingClientRect(), k = giro % 180 ? Math.min(r.width / r.height, r.height / r.width) : 1;
      el.style.transformOrigin = 'center center'; el.style.transition = 'transform .15s';
      el.style.transform = giro ? 'rotate(' + giro + 'deg) scale(' + k.toFixed(3) + ')' : '';
      mostrar('⟳ ' + giro + '° (R gira de novo)', '#1565c0');
    }
    // PDF do exame sempre "Ajustar à janela": acrescenta #zoom=page-fit (Firefox) e #view=Fit (Chrome) ao endereço do PDF.
    setInterval(() => {
      if (!noLaudo() || (cfgL().ajustarPdf ?? 1) === 0) return;
      // todos os PDFs visíveis (exames com vários registros: "Registro 1", "Registro 2"…), não só o maior
      for (const el of document.querySelectorAll('iframe, embed, object')) {
        if (el.dataset.tmImg || el.getBoundingClientRect().width < 150) continue;
        const attr = el.tagName === 'OBJECT' ? 'data' : 'src', url = el.getAttribute(attr) || '';
        if (!url || /^about:|^javascript:/i.test(url) || /[#&](zoom|view)=/i.test(url)) continue;
        if (!/^blob:|\.pdf|pdf|storage|amazonaws|exam|file|download/i.test(url)) continue;
        const novo = url + (url.includes('#') ? '&' : '#') + 'zoom=page-fit&view=Fit';
        // recria o elemento: só trocar o "#" não recarrega o visor e o zoom ficava em 90%
        const c = el.cloneNode(true); c.setAttribute(attr, novo); el.replaceWith(c);
      }
    }, 400);
    // Celular/tablet: o Safari do iPhone mostra o PDF dentro da página sem ajustar. Troca por uma imagem do PDF
    // ajustada à largura (o Safari desenha PDF em <img>); tocar abre o PDF inteiro. Se não der, volta ao normal.
    if (matchMedia('(pointer: coarse)').matches) setInterval(() => {
      if (!noLaudo() || (cfgL().ajustarPdf ?? 1) === 0) return;
      const fr = [...document.querySelectorAll('iframe, embed, object')].filter(e => !e.dataset.tmImg && e.getBoundingClientRect().width > 150)
        .sort((a, b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height - a.getBoundingClientRect().width * a.getBoundingClientRect().height)[0];
      if (!fr) return;
      const url = (fr.getAttribute(fr.tagName === 'OBJECT' ? 'data' : 'src') || '').split('#')[0];
      if (!url || /^about:|^javascript:/i.test(url)) return;
      fr.dataset.tmImg = '1';
      const img = new Image();
      img.alt = 'ECG'; img.title = 'Toque para abrir o PDF inteiro';
      img.style.cssText = 'display:block;width:100%;height:auto;max-height:80vh;object-fit:contain;background:#fff';
      img.onload = () => { fr.style.display = 'none'; fr.after(img); };
      img.onerror = () => { };   // Safari não desenhou: fica o PDF como estava
      img.addEventListener('click', () => window.open(url, '_blank'));
      img.src = url;
    }, 700);
    function itemNormal() {
      const lembrado = localStorage.getItem(K_NORMAL);
      const c = itens(t => /\bnormal\b/i.test(t) && !/anormal|normalidade/i.test(t));
      return c.find(el => /^Laudar como Normal$/i.test(txt(el))) || c.find(el => lembrado && txt(el) === lembrado) || c.find(el => /^([A-Z]\s*-\s*)?Normal$/i.test(txt(el))) || c.find(el => !/ECG\s+Normal/i.test(txt(el))) || c[0] || null;
    }
    function avisoCinza(m) { mostrar(m, '#555'); }
    document.addEventListener('keydown', ev => {
      // cfg.teclaN: 2 = qualquer tecla é Normal (padrão) · 1 = só N (letras abrem grupos) · 0 = desligado
      const modo = Math.min(1, cfgL().teclaN ?? 1);   // 1 = N Normal, D ADRV, outras letras abrem grupos · 0 = desligado
      if (ev.metaKey || ev.ctrlKey || ev.altKey || ev.repeat || !noLaudo() || modo === 0) return;
      const espaco = ev.code === 'Space' && !ev.shiftKey;   // Espaço = Normal (igual N)
      const especial = /^(Escape|Tab|Shift|CapsLock|Meta|Control|Alt|Fn|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|PageUp|PageDown|Home|End|F\d+|Dead|Unidentified)$/.test(ev.key);
      if (especial) return;
      if (modo === 1 && !espaco && !/^[a-zA-Z]$/.test(ev.key)) return;
      const a = document.activeElement;
      if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return;   // digitando: a letra é só a letra
      if (!ligado()) return;
      const L = espaco ? 'N' : ev.key.toUpperCase();
      ev.preventDefault(); ev.stopPropagation();
      if (L === 'F' && !ev.shiftKey) {   // F = Enviar laudo / Confirmar envio (mesmo que ⌘+Enter)
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', metaKey: true, bubbles: true, cancelable: true })); return;
      }
      // Mapa de teclas → modelo de laudo (aperta o modelo, envia e confirma; crítico continua esperando você).
      const MAPA = {
        N: null,   // Normal: tratado abaixo
        D: { nome: 'ADRV', re: /^Laudar como ADRV$/i, busca: ['ADRV'] },
        A: { nome: 'EEAA (ectopia supraventricular)', re: /^([A-Z]\s*-\s*)?EEAA$/i, busca: ['EEAA'] },
        V: { nome: 'EEVV (ectopia ventricular)', re: /^([A-Z]\s*-\s*)?EEVV$/i, busca: ['EEVV'] },
        S: { nome: 'SVE > Romhilt-Estes', re: /Romhilt/i, busca: ['Romhilt'] },
        B: { nome: 'Bloqueio de ramo direito', re: /ramo direito|\bBRD\b/i, busca: ['BRD', 'ramo direito'] },
        E: { nome: 'Bloqueio de ramo esquerdo', re: /ramo esquerdo|\bBRE\b/i, busca: ['BRE', 'ramo esquerdo'] }
      };
      if (MAPA[L] && !ev.shiftKey) {
        const m = MAPA[L];
        if (Date.now() - exameEm < 250) return avisoCinza('Exame acabou de abrir: olhe o traçado e aperte ' + L + ' de novo');
        const achar = () => itens(t => m.re.test(t)).sort((x, y) => txt(x).length - txt(y).length)[0];
        const usar = el => { mostrar('⌨️ ' + L + ' = ' + m.nome, '#1565c0'); viaTeclaN = true; el.click(); };
        let it = achar();
        if (it) return usar(it);
        // não está à vista: usa a busca da lista de modelos
        const caixa = [...document.querySelectorAll('input')].filter(i => visivel(i) && /busca/i.test(i.placeholder || '')).sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0];
        if (!caixa) return avisoCinza('Não achei o modelo ' + m.nome);
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        const digitar = v => { set.call(caixa, v); caixa.dispatchEvent(new Event('input', { bubbles: true })); caixa.dispatchEvent(new Event('change', { bubbles: true })); };
        let n = 0;
        const tentar = () => {
          if (n >= m.busca.length) { digitar(''); return avisoCinza('Não achei o modelo ' + m.nome + ' (me mande o nome exato)'); }
          digitar(m.busca[n++]);
          const ini = Date.now(), t = setInterval(() => {
            it = achar();
            if (it) { clearInterval(t); usar(it); setTimeout(() => digitar(''), 1500); }
            else if (Date.now() - ini > 1200) { clearInterval(t); tentar(); }
          }, 150);
        };
        tentar();
        return;
      }
      if (false) {
        if (Date.now() - exameEm < 250) return avisoCinza('Exame acabou de abrir: olhe o traçado e aperte D de novo');
        const ini = Date.now(), t = setInterval(() => {
          const adrv = itens(t => /^Laudar como ADRV$/i.test(t))[0];
          if (adrv) { clearInterval(t); viaTeclaN = true; adrv.click(); }
          else if (Date.now() - ini > 3000) { clearInterval(t); avisoCinza('Não achei o botão "Laudar como ADRV"'); }
        }, 100);
        return;
      }
      if (L === 'R' && !ev.shiftKey) { girarTracado(); return; }
      if (/^[A-Z]$/.test(L) && (L !== 'N' || ev.shiftKey)) {
        // Letra (ou Shift+N): abre o grupo "L - …" da lista de modelos e rola até ele; você escolhe o item.
        const g = itens(t => new RegExp('^' + L + '\\s*-\\s+\\S').test(t)).sort((x, y) => x.getBoundingClientRect().left - y.getBoundingClientRect().left)[0];
        if (!g) return avisoCinza('Não achei o grupo ' + L + ' na lista de modelos');
        g.click(); setTimeout(() => g.scrollIntoView({ block: 'center' }), 150);
        return mostrar('Grupo ' + txt(g) + ': escolha o item', '#1565c0');
      }
      if (Date.now() - exameEm < 250) return avisoCinza('Exame acabou de abrir: olhe o traçado e aperte N de novo');
      let el = itemNormal();
      if (!el) {   // a página ainda está carregando os modelos: tenta por até 3 s
        const ini = Date.now(), t = setInterval(() => {
          const f = itemNormal();
          if (f) { clearInterval(t); viaTeclaN = true; f.click(); }
          else if (Date.now() - ini > 3000) { clearInterval(t); avisoCinza('Não achei o item "Normal": clique nele uma vez com o mouse'); }
        }, 100);
        return;
      }
      if (/ECG\s+Normal/i.test(txt(el))) {   // grupo fechado: abre e procura o item dentro
        el.click();
        return setTimeout(() => { const f = itemNormal(); if (f && f !== el && !/ECG\s+Normal/i.test(txt(f))) { viaTeclaN = true; f.click(); } else avisoCinza('Não achei o item "Normal": clique nele uma vez com o mouse'); }, 400);
      }
      viaTeclaN = true; el.click();
    }, true);
    // Só conta quando você aperta "Enviar laudo" (clique de verdade ou ⌘+Enter).
    document.addEventListener('click', ev => {
      if (!noLaudo() || !ligado()) return;
      const b = ev.target.closest && ev.target.closest('button, [role=button], a');
      if (b && /^Enviar laudo$/i.test((b.textContent || '').trim()) && (ev.isTrusted || b._viaAtalho)) { enviouEm = Date.now(); b._viaAtalho = false; }
    }, true);
    new MutationObserver(() => { if (enviouEm) checar(); }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'open', 'aria-hidden'] });
    setInterval(() => { if (enviouEm) checar(); }, 100);
    document.addEventListener('keydown', ev => {
      if (ev.key === 'Escape' && normalTimer) { clearInterval(normalTimer); normalTimer = 0; mostrar('Envio cancelado', '#555'); return; }
      if (ev.key === 'Escape' && timer) { clearTimeout(timer); timer = 0; mostrar('Confirmação cancelada', '#555'); return; }
      const atalho = (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) || (ev.code === 'Space' && (ev.altKey || ev.ctrlKey) && !ev.metaKey);   // ⌘+Enter, ⌥+Espaço ou Ctrl+Espaço
      if (!atalho || ev.repeat || !noLaudo()) return;
      const conf = botao(/^Confirmar envio$/i), env = botao(/^Enviar laudo$/i), alvo = conf || env;
      if (!alvo) return;
      ev.preventDefault(); ev.stopPropagation();
      if (alvo === env) env._viaAtalho = true;
      alvo.click();
    }, true);
  })();
  // ---------- Próximo exame escolhido por aparelho ----------
  // Depois de "Confirmar envio" o Neomed abre sozinho o 1º da "Sua lista". Com outra posição escolhida
  // (ex.: celular = último), o script abre esse no lugar, para Mac e celular não caírem no mesmo exame.
  (() => {
    const K_ENV = 'neomedMon2.enviadoEm', K_ESC = 'neomedMon2.escolhidoEm';
    const pos = () => { try { return +(JSON.parse(localStorage.getItem('neomedMon1.cfg') || '{}').proximoPos || 1); } catch { return 1; } };
    const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const recente = (k, ms) => Date.now() - (+localStorage.getItem(k) || 0) < ms;
    document.addEventListener('click', ev => {
      const b = ev.target.closest && ev.target.closest('button, [role=button], a');
      if (b && /^Confirmar envio$/i.test((b.textContent || '').trim())) { localStorage.setItem(K_ENV, String(Date.now())); localStorage.setItem('neomedMon2.enviadoUrl', location.href); localStorage.removeItem(K_ESC); }
    }, true);
    const itens = () => {
      const l = [...document.querySelectorAll('body *')].filter(el => el.children.length <= 2 && /^#[A-Z0-9]{5,}\s*\|\s*\S/.test((el.textContent || '').trim()) && (el.textContent || '').trim().length < 120 && vis(el) && !el.closest('#tm-neomed-host'));
      return l.filter(el => !l.some(o => o !== el && el.contains(o))).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    };
    let ocupado = false, ultimaPag = 0;
    setInterval(() => {
      const n = pos(); if (n === 1 || ocupado) return;
      const painel = /\/physician\/exams\/panel/.test(location.pathname);
      if (painel && recente(K_ENV, 20000) && !recente(K_ESC, 20000)) {
        const l = itens(); if (!l.length) return;
        if (n === 999 && Date.now() - ultimaPag > 4000) {   // vai à última página da lista antes
          const pags = [...document.querySelectorAll('button, a, li, span')].filter(e => /^\d{1,3}$/.test((e.textContent || '').trim()) && vis(e) && !e.closest('#tm-neomed-host') && e.children.length === 0);
          const maior = pags.sort((a, b) => +b.textContent - +a.textContent)[0];
          if (maior && +maior.textContent > 1 && !/active|selected|current/i.test((maior.className || '') + (maior.parentElement && maior.parentElement.className || '')) && maior.getAttribute('aria-current') !== 'page') { ultimaPag = Date.now(); maior.click(); return; }
        }
        const alvo = n >= 99 ? l[l.length - 1] : l[Math.min(n, l.length) - 1];
        localStorage.setItem(K_ESC, String(Date.now())); ocupado = true;
        alvo.click(); setTimeout(() => { ocupado = false; }, 3000);
        return;
      }
      // o Neomed foi mais rápido e já abriu o 1º: volta ao painel para abrir o escolhido
      if (!painel && /\/physician\/exams\//.test(location.pathname) && location.href !== localStorage.getItem('neomedMon2.enviadoUrl') && recente(K_ENV, 20000) && !recente(K_ESC, 20000)) {
        ocupado = true; location.href = 'https://app.neomed.tech/physician/exams/panel';
      }
    }, 150);
  })();
  // ---------- Painel: Enter = "Começar a laudar" (e confirma a janela "Tipos de exame") ----------
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Enter' || ev.metaKey || ev.ctrlKey || ev.altKey || ev.repeat) return;
    if (!/\/physician\/exams\/panel/.test(location.pathname)) return;
    const a = document.activeElement;
    if (a && (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(a.tagName) || a.isContentEditable)) return;
    try { if ((JSON.parse(localStorage.getItem('neomedMon1.cfg') || '{}').enterComecar ?? 1) === 0) return; } catch { }
    const vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const bts = () => [...document.querySelectorAll('button, [role=button], a')].filter(b => !b.closest('[id^="tm-"]') && /^Começar a laudar$/i.test((b.textContent || '').trim()) && vis(b) && !b.disabled);
    // "Sua lista" com exames (laudos eletivos, ex.: ECG 24 Horas): abre o primeiro da lista.
    const itensLista = [...document.querySelectorAll('body *')].filter(el => el.children.length <= 2 && /^#[A-Z0-9]{5,}\s*\|\s*\S/.test((el.textContent || '').trim()) && (el.textContent || '').trim().length < 120 && vis(el) && !el.closest('#tm-neomed-host'));
    // só os da coluna "Sua lista" (à esquerda): os cards de "Exames aguardando laudo" (fila geral) não contam,
    // clicar neles só marca a caixinha — aí o certo é "Começar a laudar"
    const fila = [...document.querySelectorAll('body *')].find(el => el.children.length <= 3 && /^Exames aguardando laudo/i.test((el.textContent || '').trim()) && vis(el));
    const limiteX = fila ? fila.getBoundingClientRect().left - 5 : Infinity;
    const item = itensLista.filter(el => !itensLista.some(o => o !== el && el.contains(o)) && el.getBoundingClientRect().right <= limiteX).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
    if (item) { ev.preventDefault(); ev.stopPropagation(); item.click(); return; }
    ev.preventDefault(); ev.stopPropagation();
    (async () => {
      let primeiro = bts()[0], abriuMenu = false;
      const acharMenu = () => [...document.querySelectorAll('button, [role=button], a, div, span')].find(x => {
          const r = x.getBoundingClientRect();
          return r.width >= 16 && r.width <= 64 && r.height >= 16 && r.height <= 64 && r.top < 110 && r.left > innerWidth * 0.7 && x.querySelector('svg, i, span, div') && !(x.textContent || '').trim() && !x.closest('[id^="tm-"]');
        });
      if (!primeiro) {   // celular: o "Começar a laudar" fica dentro do menu ☰ do topo: abre o menu primeiro
        const menu = acharMenu();
        if (menu) { menu.click(); abriuMenu = true; localStorage.setItem('neomedMon2.fecharMenu', String(Date.now())); }
        for (let i = 0; i < 15 && !(primeiro = bts()[0]); i++) await new Promise(r => setTimeout(r, 150));
      }
      if (!primeiro) return;
      primeiro.click();
    // a janela "Tipos de exame" tem o seu próprio "Começar a laudar": aperta esse também
    const ini = Date.now(), t = setInterval(() => {
      const outro = bts().find(b => b !== primeiro);
      if (outro) {
        clearInterval(t); outro.click();
        // celular: o menu ☰ continua aberto por cima do exame ("Parar de laudar", "Sair"…): fecha no ✕ do topo
        if (abriuMenu) { const i2 = Date.now(), t2 = setInterval(() => {
          const parar = [...document.querySelectorAll('button, [role=button], a')].find(x => /^Parar de laudar/i.test((x.textContent || '').trim()) && vis(x) && !x.closest('[id^="tm-"]'));
          if (parar && /\/physician\/exams\/(?!panel)/.test(location.pathname)) { const x = acharMenu(); if (x) x.click(); clearInterval(t2); }
          else if (Date.now() - i2 > 10000) clearInterval(t2);
        }, 250); }
      }
      else if (Date.now() - ini > 3000) clearInterval(t);
    }, 120);
    })();
  }, true);
  // ---------- Modo escuro: inverte as cores da página, mas desinverte o ECG (PDF, imagens, canvas, vídeo) ----------
  // O ECG fica com as cores originais: fundo claro e traçado escuro, sem mudar contraste. Liga/desliga em "Mais".
  (() => {
    const aplicar = () => {
      let st = document.getElementById('tm-escuro');
      const on = localStorage.getItem('neomedMon2.escuro') !== '0';
      if (!on) { if (st) st.remove(); return; }
      if (st) return;
      st = document.createElement('style'); st.id = 'tm-escuro';
      st.textContent = 'html{filter:invert(1) hue-rotate(180deg)!important;background:#fff!important}'
        + 'img,video,canvas,iframe,embed,object,picture,[style*="background-image"],[id^="tm-"]{filter:invert(1) hue-rotate(180deg)!important}'
        + '[id^="tm-"] img,[id^="tm-"] canvas,[id^="tm-"] video{filter:none!important}';
      (document.head || document.documentElement).append(st);
    };
    window.__tmEscuro = aplicar;
    aplicar(); setInterval(aplicar, 2000);
  })();
  // ---------- Celular: fecha o menu ☰ que fica aberto por cima do exame depois do "Começar a laudar" ----------
  setInterval(() => {
    const t = +localStorage.getItem('neomedMon2.fecharMenu') || 0;
    if (!t || Date.now() - t > 20000 || !/\/physician\/exams\/(?!panel)/.test(location.pathname)) return;
    const vis = x => { const r = x.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const parar = [...document.querySelectorAll('button, [role=button], a')].find(x => /^Parar de laudar/i.test((x.textContent || '').trim()) && vis(x) && !x.closest('[id^="tm-"]'));
    if (!parar) return;
    // o ✕ do topo: o elemento clicável mais à direita na faixa de cima, sem texto
    const cands = [...document.querySelectorAll('button, [role=button], a, svg, div, span, i')].filter(x => {
      const r = x.getBoundingClientRect();
      return r.width >= 10 && r.width <= 70 && r.height >= 10 && r.height <= 70 && r.top < 120 && r.left > innerWidth * 0.65 && !(x.textContent || '').trim() && !x.closest('[id^="tm-"]');
    }).sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
    const x = cands.find(c => c.closest('button, [role=button], a')) || cands[0];
    if (!x) return;
    const alvo = x.closest('button, [role=button], a') || x;
    for (const ev of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) alvo.dispatchEvent(new (ev.startsWith('pointer') ? PointerEvent : MouseEvent)(ev, { bubbles: true, cancelable: true, view: window }));
    localStorage.setItem('neomedMon2.fecharMenu', String(Date.now() - 17000));   // mais uma chance em 3 s, se não fechou
  }, 400);
  // ---------- Aviso da IA ao abrir o exame ("Atenção · Nossa IA identificou que este exame possui X% …"): aperta Ok ----------
  setInterval(() => {
    if (!/\/physician\/exams\/ecg/.test(location.pathname)) return;
    try { if ((JSON.parse(localStorage.getItem('neomedMon1.cfg') || '{}').okIA ?? 1) === 0) return; } catch { }
    const ok = [...document.querySelectorAll('button')].find(b => /^ok$/i.test((b.textContent || '').trim()) && b.getBoundingClientRect().width > 0);
    if (!ok) return;
    let box = ok; for (let i = 0; i < 6 && box.parentElement; i++) { box = box.parentElement; if (/Nossa IA identificou/i.test(box.textContent || '')) break; }
    if (!/Nossa IA identificou/i.test(box.textContent || '') || (box.textContent || '').length > 600) return;
    ok.click();
  }, 250);
  // ---------- Sessão caiu: volta a entrar sozinho com o login que o Chrome já preenche ----------
  // O script não guarda usuário nem senha: só aperta "Entrar" se o Chrome já tiver preenchido os campos,
  // no máximo 3 vezes a cada 30 min, e depois volta para o painel de exames.
  (function relogar() {
    const K_TENT = 'neomedMon2.relogin', K_VOLTA = 'neomedMon2.voltarPainel', PAINEL = 'https://app.neomed.tech/physician/exams/panel';
    const ler = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
    function quandoPronto(f) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', f); else f(); }
    quandoPronto(() => {
      const volta = +localStorage.getItem(K_VOLTA) || 0;
      if (volta && Date.now() - volta < 180000 && !document.querySelector('input[type=password]') && !/\/physician\/exams\/panel/.test(location.pathname)) {
        localStorage.removeItem(K_VOLTA); setTimeout(() => { if (!document.querySelector('input[type=password]')) location.href = PAINEL; }, 2500); return;
      }
      let feito = false;
      const tentar = () => {
        const senha = document.querySelector('input[type=password]');
        if (!senha || feito) return;
        const cfgL = ler('neomedMon1.cfg') || {};
        let tent = (ler(K_TENT) || []).filter(x => Date.now() - x < 1800000);
        const avisoEm = +localStorage.getItem('neomedMon2.avisoLogin') || 0;
        if (Date.now() - avisoEm > 600000) {   // avisa no celular (no máx. 1 vez a cada 10 min)
          localStorage.setItem('neomedMon2.avisoLogin', String(Date.now()));
          window.postMessage({ __plantao: 'push', site: 'neomed', titulo: '⚠️ Neomed deslogou', texto: cfgL.relogar === 0 ? 'Entre de novo para continuar reservando.' : 'Tentando entrar de novo sozinho. Se não der, entre manualmente.', prioridade: 5, acoes: [], tags: ['warning'] }, location.origin);
        }
        if (cfgL.relogar === 0 || tent.length >= 3) return;
        const usuario = [...document.querySelectorAll('input')].find(i => i !== senha && /text|email/.test(i.type) && i.offsetParent);
        if (!senha.value || (usuario && !usuario.value)) return;   // o Chrome ainda não preencheu: espera
        const bt = [...document.querySelectorAll('button,input[type=submit]')].find(b => b.offsetParent && /entrar|acessar|login|sign in/i.test(b.textContent || b.value || '')) || document.querySelector('button[type=submit]');
        if (!bt) return;
        feito = true; tent.push(Date.now()); localStorage.setItem(K_TENT, JSON.stringify(tent)); localStorage.setItem(K_VOLTA, String(Date.now()));
        bt.click();
        setTimeout(() => { feito = false; }, 20000);
      };
      setInterval(tentar, 2000);
    });
  })();
  // ---------- Botões grandes para o dedo (celular/tablet): NORMAL e ENVIAR, os mesmos atalhos N e ⌘+Enter ----------
  (() => {
    if (window.__tmBotoesNeo) return; window.__tmBotoesNeo = 1;
    const pref = localStorage.getItem('neomedMon2.botoesGrandes');   // '1' sempre · '0' nunca · vazio = só em tela de toque
    if (pref === '0' || (pref !== '1' && !matchMedia('(pointer: coarse)').matches)) return;
    const tecla = o => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, o))); };
    const montar = () => {
      if (!document.body) return setTimeout(montar, 300);
      const bar = document.createElement('div');
      bar.id = 'tm-botoes-grandes-neo';
      bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483646;display:none;gap:10px;padding:10px;padding-bottom:max(10px,env(safe-area-inset-bottom));background:rgba(20,20,20,.85)';
      const mk = (txt, cor, fn, fixo) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.style.cssText = 'flex:' + (fixo ? '0 0 64px' : '1') + ';min-height:64px;font:700 22px system-ui;color:#fff;background:' + cor + ';border:0;border-radius:12px;touch-action:manipulation'; b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fn(); }); bar.append(b); };
      mk('NORMAL', '#1f7a3f', () => tecla({ key: 'n', code: 'KeyN' }));
      mk('ENVIAR', '#1565c0', () => tecla({ key: 'Enter', code: 'Enter', metaKey: true }));
      mk('✕', '#555', () => tecla({ key: 'Escape', code: 'Escape' }), true);
      document.body.append(bar);
      // no painel: um botão só, que faz ☰ → Começar a laudar → Começar a laudar (o mesmo que o Enter no Mac)
      const barP = document.createElement('div'); barP.id = 'tm-botao-comecar-neo'; barP.style.cssText = bar.style.cssText;
      const bc = document.createElement('button'); bc.type = 'button'; bc.textContent = 'COMEÇAR A LAUDAR';
      bc.style.cssText = 'flex:1;min-height:64px;font:700 20px system-ui,-apple-system,sans-serif;color:#fff;background:#c2185b;border:0;border-radius:14px';
      bc.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); tecla({ key: 'Enter', code: 'Enter' }); });
      barP.append(bc); document.body.append(barP);
      setInterval(() => {
        const on = /\/physician\/exams\/(?!panel)/.test(location.pathname), painel = /\/physician\/exams\/panel/.test(location.pathname);
        bar.style.display = on ? 'flex' : 'none'; barP.style.display = painel ? 'flex' : 'none';
        document.body.style.paddingBottom = (on || painel) ? '96px' : '';
      }, 500);
    };
    montar();
  })();
  if (window.__neomedMonitor1) return;
  window.__neomedMonitor1 = true;

  // ---------- Captura (antes da página carregar): como a própria Neomed fala com o servidor ----------
  // Guarda só o filtro das listas (tipo de exame, estado, id do médico) e, em memória, o login da sessão.
  const K_VARS_PAINEL = 'neomedMon2.varsPainel', K_VARS_LISTA = 'neomedMon2.varsLista', K_RESERVAS = 'neomedMon2.reservas', K_MEDICOES = 'neomedMon2.medicoes';
  const ORIG_FETCH = window.fetch.bind(window);
  const API = { auth: null, url: null, extra: {} };
  function capturar(url, headers, corpo) {
    url = String(url || '');
    if (!/\/graphql/i.test(url)) return;
    API.url = url.split('?')[0];
    for (const [k, v] of Object.entries(headers || {})) {
      const kl = k.toLowerCase();
      if (kl === 'authorization' && /^Bearer\s+\S+/.test(v)) API.auth = v;
      if (kl === 'origin-app-name' || kl === 'origin-app-version') API.extra[kl] = v;
    }
    let ops = []; try { const j = JSON.parse(corpo); ops = Array.isArray(j) ? j : [j]; } catch { }
    for (const op of ops) {
      const f = op?.variables?.filter;
      if (op?.operationName !== 'examGetList' || !f) continue;
      const v = JSON.stringify({ filter: f, sort: op.variables.sort || null });
      if (f.outsourcedAt && !f.reporterId) localStorage.setItem(K_VARS_PAINEL, v);
      else if (f.reporterId && f.state) localStorage.setItem(K_VARS_LISTA, v);
    }
  }
  try {
    const xo = XMLHttpRequest.prototype.open, xh = XMLHttpRequest.prototype.setRequestHeader, xs = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (m, u) { this.__nmU = u; this.__nmH = {}; return xo.apply(this, arguments); };
    XMLHttpRequest.prototype.setRequestHeader = function (k, v) { if (this.__nmH) this.__nmH[k] = v; return xh.apply(this, arguments); };
    XMLHttpRequest.prototype.send = function (b) { try { capturar(this.__nmU, this.__nmH, b); } catch { } return xs.apply(this, arguments); };
    window.fetch = function (input, init) {
      try { const h = {}; new Headers(init?.headers || input?.headers || {}).forEach((v, k) => h[k] = v); capturar(input?.url || input, h, init?.body); } catch { }
      return ORIG_FETCH.apply(this, arguments);
    };
  } catch { }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', principal); else principal();
  function principal() {
  // ---- Biblioteca de QR code (qrcode-generator 1.4.4, Kazuhiko Arase, licença MIT), embutida: roda só no seu computador ----
//---------------------------------------------------------------------
//
// QR Code Generator for JavaScript
//
// Copyright (c) 2009 Kazuhiko Arase
//
// URL: http://www.d-project.com/
//
// Licensed under the MIT license:
//  http://www.opensource.org/licenses/mit-license.php
//
// The word 'QR Code' is registered trademark of
// DENSO WAVE INCORPORATED
//  http://www.denso-wave.com/qrcode/faqpatent-e.html
//
//---------------------------------------------------------------------

var qrcode = function() {

  //---------------------------------------------------------------------
  // qrcode
  //---------------------------------------------------------------------

  /**
   * qrcode
   * @param typeNumber 1 to 40
   * @param errorCorrectionLevel 'L','M','Q','H'
   */
  var qrcode = function(typeNumber, errorCorrectionLevel) {

    var PAD0 = 0xEC;
    var PAD1 = 0x11;

    var _typeNumber = typeNumber;
    var _errorCorrectionLevel = QRErrorCorrectionLevel[errorCorrectionLevel];
    var _modules = null;
    var _moduleCount = 0;
    var _dataCache = null;
    var _dataList = [];

    var _this = {};

    var makeImpl = function(test, maskPattern) {

      _moduleCount = _typeNumber * 4 + 17;
      _modules = function(moduleCount) {
        var modules = new Array(moduleCount);
        for (var row = 0; row < moduleCount; row += 1) {
          modules[row] = new Array(moduleCount);
          for (var col = 0; col < moduleCount; col += 1) {
            modules[row][col] = null;
          }
        }
        return modules;
      }(_moduleCount);

      setupPositionProbePattern(0, 0);
      setupPositionProbePattern(_moduleCount - 7, 0);
      setupPositionProbePattern(0, _moduleCount - 7);
      setupPositionAdjustPattern();
      setupTimingPattern();
      setupTypeInfo(test, maskPattern);

      if (_typeNumber >= 7) {
        setupTypeNumber(test);
      }

      if (_dataCache == null) {
        _dataCache = createData(_typeNumber, _errorCorrectionLevel, _dataList);
      }

      mapData(_dataCache, maskPattern);
    };

    var setupPositionProbePattern = function(row, col) {

      for (var r = -1; r <= 7; r += 1) {

        if (row + r <= -1 || _moduleCount <= row + r) continue;

        for (var c = -1; c <= 7; c += 1) {

          if (col + c <= -1 || _moduleCount <= col + c) continue;

          if ( (0 <= r && r <= 6 && (c == 0 || c == 6) )
              || (0 <= c && c <= 6 && (r == 0 || r == 6) )
              || (2 <= r && r <= 4 && 2 <= c && c <= 4) ) {
            _modules[row + r][col + c] = true;
          } else {
            _modules[row + r][col + c] = false;
          }
        }
      }
    };

    var getBestMaskPattern = function() {

      var minLostPoint = 0;
      var pattern = 0;

      for (var i = 0; i < 8; i += 1) {

        makeImpl(true, i);

        var lostPoint = QRUtil.getLostPoint(_this);

        if (i == 0 || minLostPoint > lostPoint) {
          minLostPoint = lostPoint;
          pattern = i;
        }
      }

      return pattern;
    };

    var setupTimingPattern = function() {

      for (var r = 8; r < _moduleCount - 8; r += 1) {
        if (_modules[r][6] != null) {
          continue;
        }
        _modules[r][6] = (r % 2 == 0);
      }

      for (var c = 8; c < _moduleCount - 8; c += 1) {
        if (_modules[6][c] != null) {
          continue;
        }
        _modules[6][c] = (c % 2 == 0);
      }
    };

    var setupPositionAdjustPattern = function() {

      var pos = QRUtil.getPatternPosition(_typeNumber);

      for (var i = 0; i < pos.length; i += 1) {

        for (var j = 0; j < pos.length; j += 1) {

          var row = pos[i];
          var col = pos[j];

          if (_modules[row][col] != null) {
            continue;
          }

          for (var r = -2; r <= 2; r += 1) {

            for (var c = -2; c <= 2; c += 1) {

              if (r == -2 || r == 2 || c == -2 || c == 2
                  || (r == 0 && c == 0) ) {
                _modules[row + r][col + c] = true;
              } else {
                _modules[row + r][col + c] = false;
              }
            }
          }
        }
      }
    };

    var setupTypeNumber = function(test) {

      var bits = QRUtil.getBCHTypeNumber(_typeNumber);

      for (var i = 0; i < 18; i += 1) {
        var mod = (!test && ( (bits >> i) & 1) == 1);
        _modules[Math.floor(i / 3)][i % 3 + _moduleCount - 8 - 3] = mod;
      }

      for (var i = 0; i < 18; i += 1) {
        var mod = (!test && ( (bits >> i) & 1) == 1);
        _modules[i % 3 + _moduleCount - 8 - 3][Math.floor(i / 3)] = mod;
      }
    };

    var setupTypeInfo = function(test, maskPattern) {

      var data = (_errorCorrectionLevel << 3) | maskPattern;
      var bits = QRUtil.getBCHTypeInfo(data);

      // vertical
      for (var i = 0; i < 15; i += 1) {

        var mod = (!test && ( (bits >> i) & 1) == 1);

        if (i < 6) {
          _modules[i][8] = mod;
        } else if (i < 8) {
          _modules[i + 1][8] = mod;
        } else {
          _modules[_moduleCount - 15 + i][8] = mod;
        }
      }

      // horizontal
      for (var i = 0; i < 15; i += 1) {

        var mod = (!test && ( (bits >> i) & 1) == 1);

        if (i < 8) {
          _modules[8][_moduleCount - i - 1] = mod;
        } else if (i < 9) {
          _modules[8][15 - i - 1 + 1] = mod;
        } else {
          _modules[8][15 - i - 1] = mod;
        }
      }

      // fixed module
      _modules[_moduleCount - 8][8] = (!test);
    };

    var mapData = function(data, maskPattern) {

      var inc = -1;
      var row = _moduleCount - 1;
      var bitIndex = 7;
      var byteIndex = 0;
      var maskFunc = QRUtil.getMaskFunction(maskPattern);

      for (var col = _moduleCount - 1; col > 0; col -= 2) {

        if (col == 6) col -= 1;

        while (true) {

          for (var c = 0; c < 2; c += 1) {

            if (_modules[row][col - c] == null) {

              var dark = false;

              if (byteIndex < data.length) {
                dark = ( ( (data[byteIndex] >>> bitIndex) & 1) == 1);
              }

              var mask = maskFunc(row, col - c);

              if (mask) {
                dark = !dark;
              }

              _modules[row][col - c] = dark;
              bitIndex -= 1;

              if (bitIndex == -1) {
                byteIndex += 1;
                bitIndex = 7;
              }
            }
          }

          row += inc;

          if (row < 0 || _moduleCount <= row) {
            row -= inc;
            inc = -inc;
            break;
          }
        }
      }
    };

    var createBytes = function(buffer, rsBlocks) {

      var offset = 0;

      var maxDcCount = 0;
      var maxEcCount = 0;

      var dcdata = new Array(rsBlocks.length);
      var ecdata = new Array(rsBlocks.length);

      for (var r = 0; r < rsBlocks.length; r += 1) {

        var dcCount = rsBlocks[r].dataCount;
        var ecCount = rsBlocks[r].totalCount - dcCount;

        maxDcCount = Math.max(maxDcCount, dcCount);
        maxEcCount = Math.max(maxEcCount, ecCount);

        dcdata[r] = new Array(dcCount);

        for (var i = 0; i < dcdata[r].length; i += 1) {
          dcdata[r][i] = 0xff & buffer.getBuffer()[i + offset];
        }
        offset += dcCount;

        var rsPoly = QRUtil.getErrorCorrectPolynomial(ecCount);
        var rawPoly = qrPolynomial(dcdata[r], rsPoly.getLength() - 1);

        var modPoly = rawPoly.mod(rsPoly);
        ecdata[r] = new Array(rsPoly.getLength() - 1);
        for (var i = 0; i < ecdata[r].length; i += 1) {
          var modIndex = i + modPoly.getLength() - ecdata[r].length;
          ecdata[r][i] = (modIndex >= 0)? modPoly.getAt(modIndex) : 0;
        }
      }

      var totalCodeCount = 0;
      for (var i = 0; i < rsBlocks.length; i += 1) {
        totalCodeCount += rsBlocks[i].totalCount;
      }

      var data = new Array(totalCodeCount);
      var index = 0;

      for (var i = 0; i < maxDcCount; i += 1) {
        for (var r = 0; r < rsBlocks.length; r += 1) {
          if (i < dcdata[r].length) {
            data[index] = dcdata[r][i];
            index += 1;
          }
        }
      }

      for (var i = 0; i < maxEcCount; i += 1) {
        for (var r = 0; r < rsBlocks.length; r += 1) {
          if (i < ecdata[r].length) {
            data[index] = ecdata[r][i];
            index += 1;
          }
        }
      }

      return data;
    };

    var createData = function(typeNumber, errorCorrectionLevel, dataList) {

      var rsBlocks = QRRSBlock.getRSBlocks(typeNumber, errorCorrectionLevel);

      var buffer = qrBitBuffer();

      for (var i = 0; i < dataList.length; i += 1) {
        var data = dataList[i];
        buffer.put(data.getMode(), 4);
        buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber) );
        data.write(buffer);
      }

      // calc num max data.
      var totalDataCount = 0;
      for (var i = 0; i < rsBlocks.length; i += 1) {
        totalDataCount += rsBlocks[i].dataCount;
      }

      if (buffer.getLengthInBits() > totalDataCount * 8) {
        throw 'code length overflow. ('
          + buffer.getLengthInBits()
          + '>'
          + totalDataCount * 8
          + ')';
      }

      // end code
      if (buffer.getLengthInBits() + 4 <= totalDataCount * 8) {
        buffer.put(0, 4);
      }

      // padding
      while (buffer.getLengthInBits() % 8 != 0) {
        buffer.putBit(false);
      }

      // padding
      while (true) {

        if (buffer.getLengthInBits() >= totalDataCount * 8) {
          break;
        }
        buffer.put(PAD0, 8);

        if (buffer.getLengthInBits() >= totalDataCount * 8) {
          break;
        }
        buffer.put(PAD1, 8);
      }

      return createBytes(buffer, rsBlocks);
    };

    _this.addData = function(data, mode) {

      mode = mode || 'Byte';

      var newData = null;

      switch(mode) {
      case 'Numeric' :
        newData = qrNumber(data);
        break;
      case 'Alphanumeric' :
        newData = qrAlphaNum(data);
        break;
      case 'Byte' :
        newData = qr8BitByte(data);
        break;
      case 'Kanji' :
        newData = qrKanji(data);
        break;
      default :
        throw 'mode:' + mode;
      }

      _dataList.push(newData);
      _dataCache = null;
    };

    _this.isDark = function(row, col) {
      if (row < 0 || _moduleCount <= row || col < 0 || _moduleCount <= col) {
        throw row + ',' + col;
      }
      return _modules[row][col];
    };

    _this.getModuleCount = function() {
      return _moduleCount;
    };

    _this.make = function() {
      if (_typeNumber < 1) {
        var typeNumber = 1;

        for (; typeNumber < 40; typeNumber++) {
          var rsBlocks = QRRSBlock.getRSBlocks(typeNumber, _errorCorrectionLevel);
          var buffer = qrBitBuffer();

          for (var i = 0; i < _dataList.length; i++) {
            var data = _dataList[i];
            buffer.put(data.getMode(), 4);
            buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber) );
            data.write(buffer);
          }

          var totalDataCount = 0;
          for (var i = 0; i < rsBlocks.length; i++) {
            totalDataCount += rsBlocks[i].dataCount;
          }

          if (buffer.getLengthInBits() <= totalDataCount * 8) {
            break;
          }
        }

        _typeNumber = typeNumber;
      }

      makeImpl(false, getBestMaskPattern() );
    };

    _this.createTableTag = function(cellSize, margin) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var qrHtml = '';

      qrHtml += '<table style="';
      qrHtml += ' border-width: 0px; border-style: none;';
      qrHtml += ' border-collapse: collapse;';
      qrHtml += ' padding: 0px; margin: ' + margin + 'px;';
      qrHtml += '">';
      qrHtml += '<tbody>';

      for (var r = 0; r < _this.getModuleCount(); r += 1) {

        qrHtml += '<tr>';

        for (var c = 0; c < _this.getModuleCount(); c += 1) {
          qrHtml += '<td style="';
          qrHtml += ' border-width: 0px; border-style: none;';
          qrHtml += ' border-collapse: collapse;';
          qrHtml += ' padding: 0px; margin: 0px;';
          qrHtml += ' width: ' + cellSize + 'px;';
          qrHtml += ' height: ' + cellSize + 'px;';
          qrHtml += ' background-color: ';
          qrHtml += _this.isDark(r, c)? '#000000' : '#ffffff';
          qrHtml += ';';
          qrHtml += '"/>';
        }

        qrHtml += '</tr>';
      }

      qrHtml += '</tbody>';
      qrHtml += '</table>';

      return qrHtml;
    };

    _this.createSvgTag = function(cellSize, margin, alt, title) {

      var opts = {};
      if (typeof arguments[0] == 'object') {
        // Called by options.
        opts = arguments[0];
        // overwrite cellSize and margin.
        cellSize = opts.cellSize;
        margin = opts.margin;
        alt = opts.alt;
        title = opts.title;
      }

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      // Compose alt property surrogate
      alt = (typeof alt === 'string') ? {text: alt} : alt || {};
      alt.text = alt.text || null;
      alt.id = (alt.text) ? alt.id || 'qrcode-description' : null;

      // Compose title property surrogate
      title = (typeof title === 'string') ? {text: title} : title || {};
      title.text = title.text || null;
      title.id = (title.text) ? title.id || 'qrcode-title' : null;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var c, mc, r, mr, qrSvg='', rect;

      rect = 'l' + cellSize + ',0 0,' + cellSize +
        ' -' + cellSize + ',0 0,-' + cellSize + 'z ';

      qrSvg += '<svg version="1.1" xmlns="http://www.w3.org/2000/svg"';
      qrSvg += !opts.scalable ? ' width="' + size + 'px" height="' + size + 'px"' : '';
      qrSvg += ' viewBox="0 0 ' + size + ' ' + size + '" ';
      qrSvg += ' preserveAspectRatio="xMinYMin meet"';
      qrSvg += (title.text || alt.text) ? ' role="img" aria-labelledby="' +
          escapeXml([title.id, alt.id].join(' ').trim() ) + '"' : '';
      qrSvg += '>';
      qrSvg += (title.text) ? '<title id="' + escapeXml(title.id) + '">' +
          escapeXml(title.text) + '</title>' : '';
      qrSvg += (alt.text) ? '<description id="' + escapeXml(alt.id) + '">' +
          escapeXml(alt.text) + '</description>' : '';
      qrSvg += '<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>';
      qrSvg += '<path d="';

      for (r = 0; r < _this.getModuleCount(); r += 1) {
        mr = r * cellSize + margin;
        for (c = 0; c < _this.getModuleCount(); c += 1) {
          if (_this.isDark(r, c) ) {
            mc = c*cellSize+margin;
            qrSvg += 'M' + mc + ',' + mr + rect;
          }
        }
      }

      qrSvg += '" stroke="transparent" fill="black"/>';
      qrSvg += '</svg>';

      return qrSvg;
    };

    _this.createDataURL = function(cellSize, margin) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      return createDataURL(size, size, function(x, y) {
        if (min <= x && x < max && min <= y && y < max) {
          var c = Math.floor( (x - min) / cellSize);
          var r = Math.floor( (y - min) / cellSize);
          return _this.isDark(r, c)? 0 : 1;
        } else {
          return 1;
        }
      } );
    };

    _this.createImgTag = function(cellSize, margin, alt) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;

      var img = '';
      img += '<img';
      img += '\u0020src="';
      img += _this.createDataURL(cellSize, margin);
      img += '"';
      img += '\u0020width="';
      img += size;
      img += '"';
      img += '\u0020height="';
      img += size;
      img += '"';
      if (alt) {
        img += '\u0020alt="';
        img += escapeXml(alt);
        img += '"';
      }
      img += '/>';

      return img;
    };

    var escapeXml = function(s) {
      var escaped = '';
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charAt(i);
        switch(c) {
        case '<': escaped += '&lt;'; break;
        case '>': escaped += '&gt;'; break;
        case '&': escaped += '&amp;'; break;
        case '"': escaped += '&quot;'; break;
        default : escaped += c; break;
        }
      }
      return escaped;
    };

    var _createHalfASCII = function(margin) {
      var cellSize = 1;
      margin = (typeof margin == 'undefined')? cellSize * 2 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      var y, x, r1, r2, p;

      var blocks = {
        '██': '█',
        '█ ': '▀',
        ' █': '▄',
        '  ': ' '
      };

      var blocksLastLineNoMargin = {
        '██': '▀',
        '█ ': '▀',
        ' █': ' ',
        '  ': ' '
      };

      var ascii = '';
      for (y = 0; y < size; y += 2) {
        r1 = Math.floor((y - min) / cellSize);
        r2 = Math.floor((y + 1 - min) / cellSize);
        for (x = 0; x < size; x += 1) {
          p = '█';

          if (min <= x && x < max && min <= y && y < max && _this.isDark(r1, Math.floor((x - min) / cellSize))) {
            p = ' ';
          }

          if (min <= x && x < max && min <= y+1 && y+1 < max && _this.isDark(r2, Math.floor((x - min) / cellSize))) {
            p += ' ';
          }
          else {
            p += '█';
          }

          // Output 2 characters per pixel, to create full square. 1 character per pixels gives only half width of square.
          ascii += (margin < 1 && y+1 >= max) ? blocksLastLineNoMargin[p] : blocks[p];
        }

        ascii += '\n';
      }

      if (size % 2 && margin > 0) {
        return ascii.substring(0, ascii.length - size - 1) + Array(size+1).join('▀');
      }

      return ascii.substring(0, ascii.length-1);
    };

    _this.createASCII = function(cellSize, margin) {
      cellSize = cellSize || 1;

      if (cellSize < 2) {
        return _createHalfASCII(margin);
      }

      cellSize -= 1;
      margin = (typeof margin == 'undefined')? cellSize * 2 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      var y, x, r, p;

      var white = Array(cellSize+1).join('██');
      var black = Array(cellSize+1).join('  ');

      var ascii = '';
      var line = '';
      for (y = 0; y < size; y += 1) {
        r = Math.floor( (y - min) / cellSize);
        line = '';
        for (x = 0; x < size; x += 1) {
          p = 1;

          if (min <= x && x < max && min <= y && y < max && _this.isDark(r, Math.floor((x - min) / cellSize))) {
            p = 0;
          }

          // Output 2 characters per pixel, to create full square. 1 character per pixels gives only half width of square.
          line += p ? white : black;
        }

        for (r = 0; r < cellSize; r += 1) {
          ascii += line + '\n';
        }
      }

      return ascii.substring(0, ascii.length-1);
    };

    _this.renderTo2dContext = function(context, cellSize) {
      cellSize = cellSize || 2;
      var length = _this.getModuleCount();
      for (var row = 0; row < length; row++) {
        for (var col = 0; col < length; col++) {
          context.fillStyle = _this.isDark(row, col) ? 'black' : 'white';
          context.fillRect(row * cellSize, col * cellSize, cellSize, cellSize);
        }
      }
    }

    return _this;
  };

  //---------------------------------------------------------------------
  // qrcode.stringToBytes
  //---------------------------------------------------------------------

  qrcode.stringToBytesFuncs = {
    'default' : function(s) {
      var bytes = [];
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charCodeAt(i);
        bytes.push(c & 0xff);
      }
      return bytes;
    }
  };

  qrcode.stringToBytes = qrcode.stringToBytesFuncs['default'];

  //---------------------------------------------------------------------
  // qrcode.createStringToBytes
  //---------------------------------------------------------------------

  /**
   * @param unicodeData base64 string of byte array.
   * [16bit Unicode],[16bit Bytes], ...
   * @param numChars
   */
  qrcode.createStringToBytes = function(unicodeData, numChars) {

    // create conversion map.

    var unicodeMap = function() {

      var bin = base64DecodeInputStream(unicodeData);
      var read = function() {
        var b = bin.read();
        if (b == -1) throw 'eof';
        return b;
      };

      var count = 0;
      var unicodeMap = {};
      while (true) {
        var b0 = bin.read();
        if (b0 == -1) break;
        var b1 = read();
        var b2 = read();
        var b3 = read();
        var k = String.fromCharCode( (b0 << 8) | b1);
        var v = (b2 << 8) | b3;
        unicodeMap[k] = v;
        count += 1;
      }
      if (count != numChars) {
        throw count + ' != ' + numChars;
      }

      return unicodeMap;
    }();

    var unknownChar = '?'.charCodeAt(0);

    return function(s) {
      var bytes = [];
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charCodeAt(i);
        if (c < 128) {
          bytes.push(c);
        } else {
          var b = unicodeMap[s.charAt(i)];
          if (typeof b == 'number') {
            if ( (b & 0xff) == b) {
              // 1byte
              bytes.push(b);
            } else {
              // 2bytes
              bytes.push(b >>> 8);
              bytes.push(b & 0xff);
            }
          } else {
            bytes.push(unknownChar);
          }
        }
      }
      return bytes;
    };
  };

  //---------------------------------------------------------------------
  // QRMode
  //---------------------------------------------------------------------

  var QRMode = {
    MODE_NUMBER :    1 << 0,
    MODE_ALPHA_NUM : 1 << 1,
    MODE_8BIT_BYTE : 1 << 2,
    MODE_KANJI :     1 << 3
  };

  //---------------------------------------------------------------------
  // QRErrorCorrectionLevel
  //---------------------------------------------------------------------

  var QRErrorCorrectionLevel = {
    L : 1,
    M : 0,
    Q : 3,
    H : 2
  };

  //---------------------------------------------------------------------
  // QRMaskPattern
  //---------------------------------------------------------------------

  var QRMaskPattern = {
    PATTERN000 : 0,
    PATTERN001 : 1,
    PATTERN010 : 2,
    PATTERN011 : 3,
    PATTERN100 : 4,
    PATTERN101 : 5,
    PATTERN110 : 6,
    PATTERN111 : 7
  };

  //---------------------------------------------------------------------
  // QRUtil
  //---------------------------------------------------------------------

  var QRUtil = function() {

    var PATTERN_POSITION_TABLE = [
      [],
      [6, 18],
      [6, 22],
      [6, 26],
      [6, 30],
      [6, 34],
      [6, 22, 38],
      [6, 24, 42],
      [6, 26, 46],
      [6, 28, 50],
      [6, 30, 54],
      [6, 32, 58],
      [6, 34, 62],
      [6, 26, 46, 66],
      [6, 26, 48, 70],
      [6, 26, 50, 74],
      [6, 30, 54, 78],
      [6, 30, 56, 82],
      [6, 30, 58, 86],
      [6, 34, 62, 90],
      [6, 28, 50, 72, 94],
      [6, 26, 50, 74, 98],
      [6, 30, 54, 78, 102],
      [6, 28, 54, 80, 106],
      [6, 32, 58, 84, 110],
      [6, 30, 58, 86, 114],
      [6, 34, 62, 90, 118],
      [6, 26, 50, 74, 98, 122],
      [6, 30, 54, 78, 102, 126],
      [6, 26, 52, 78, 104, 130],
      [6, 30, 56, 82, 108, 134],
      [6, 34, 60, 86, 112, 138],
      [6, 30, 58, 86, 114, 142],
      [6, 34, 62, 90, 118, 146],
      [6, 30, 54, 78, 102, 126, 150],
      [6, 24, 50, 76, 102, 128, 154],
      [6, 28, 54, 80, 106, 132, 158],
      [6, 32, 58, 84, 110, 136, 162],
      [6, 26, 54, 82, 110, 138, 166],
      [6, 30, 58, 86, 114, 142, 170]
    ];
    var G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | (1 << 0);
    var G18 = (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8) | (1 << 5) | (1 << 2) | (1 << 0);
    var G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);

    var _this = {};

    var getBCHDigit = function(data) {
      var digit = 0;
      while (data != 0) {
        digit += 1;
        data >>>= 1;
      }
      return digit;
    };

    _this.getBCHTypeInfo = function(data) {
      var d = data << 10;
      while (getBCHDigit(d) - getBCHDigit(G15) >= 0) {
        d ^= (G15 << (getBCHDigit(d) - getBCHDigit(G15) ) );
      }
      return ( (data << 10) | d) ^ G15_MASK;
    };

    _this.getBCHTypeNumber = function(data) {
      var d = data << 12;
      while (getBCHDigit(d) - getBCHDigit(G18) >= 0) {
        d ^= (G18 << (getBCHDigit(d) - getBCHDigit(G18) ) );
      }
      return (data << 12) | d;
    };

    _this.getPatternPosition = function(typeNumber) {
      return PATTERN_POSITION_TABLE[typeNumber - 1];
    };

    _this.getMaskFunction = function(maskPattern) {

      switch (maskPattern) {

      case QRMaskPattern.PATTERN000 :
        return function(i, j) { return (i + j) % 2 == 0; };
      case QRMaskPattern.PATTERN001 :
        return function(i, j) { return i % 2 == 0; };
      case QRMaskPattern.PATTERN010 :
        return function(i, j) { return j % 3 == 0; };
      case QRMaskPattern.PATTERN011 :
        return function(i, j) { return (i + j) % 3 == 0; };
      case QRMaskPattern.PATTERN100 :
        return function(i, j) { return (Math.floor(i / 2) + Math.floor(j / 3) ) % 2 == 0; };
      case QRMaskPattern.PATTERN101 :
        return function(i, j) { return (i * j) % 2 + (i * j) % 3 == 0; };
      case QRMaskPattern.PATTERN110 :
        return function(i, j) { return ( (i * j) % 2 + (i * j) % 3) % 2 == 0; };
      case QRMaskPattern.PATTERN111 :
        return function(i, j) { return ( (i * j) % 3 + (i + j) % 2) % 2 == 0; };

      default :
        throw 'bad maskPattern:' + maskPattern;
      }
    };

    _this.getErrorCorrectPolynomial = function(errorCorrectLength) {
      var a = qrPolynomial([1], 0);
      for (var i = 0; i < errorCorrectLength; i += 1) {
        a = a.multiply(qrPolynomial([1, QRMath.gexp(i)], 0) );
      }
      return a;
    };

    _this.getLengthInBits = function(mode, type) {

      if (1 <= type && type < 10) {

        // 1 - 9

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 10;
        case QRMode.MODE_ALPHA_NUM : return 9;
        case QRMode.MODE_8BIT_BYTE : return 8;
        case QRMode.MODE_KANJI     : return 8;
        default :
          throw 'mode:' + mode;
        }

      } else if (type < 27) {

        // 10 - 26

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 12;
        case QRMode.MODE_ALPHA_NUM : return 11;
        case QRMode.MODE_8BIT_BYTE : return 16;
        case QRMode.MODE_KANJI     : return 10;
        default :
          throw 'mode:' + mode;
        }

      } else if (type < 41) {

        // 27 - 40

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 14;
        case QRMode.MODE_ALPHA_NUM : return 13;
        case QRMode.MODE_8BIT_BYTE : return 16;
        case QRMode.MODE_KANJI     : return 12;
        default :
          throw 'mode:' + mode;
        }

      } else {
        throw 'type:' + type;
      }
    };

    _this.getLostPoint = function(qrcode) {

      var moduleCount = qrcode.getModuleCount();

      var lostPoint = 0;

      // LEVEL1

      for (var row = 0; row < moduleCount; row += 1) {
        for (var col = 0; col < moduleCount; col += 1) {

          var sameCount = 0;
          var dark = qrcode.isDark(row, col);

          for (var r = -1; r <= 1; r += 1) {

            if (row + r < 0 || moduleCount <= row + r) {
              continue;
            }

            for (var c = -1; c <= 1; c += 1) {

              if (col + c < 0 || moduleCount <= col + c) {
                continue;
              }

              if (r == 0 && c == 0) {
                continue;
              }

              if (dark == qrcode.isDark(row + r, col + c) ) {
                sameCount += 1;
              }
            }
          }

          if (sameCount > 5) {
            lostPoint += (3 + sameCount - 5);
          }
        }
      };

      // LEVEL2

      for (var row = 0; row < moduleCount - 1; row += 1) {
        for (var col = 0; col < moduleCount - 1; col += 1) {
          var count = 0;
          if (qrcode.isDark(row, col) ) count += 1;
          if (qrcode.isDark(row + 1, col) ) count += 1;
          if (qrcode.isDark(row, col + 1) ) count += 1;
          if (qrcode.isDark(row + 1, col + 1) ) count += 1;
          if (count == 0 || count == 4) {
            lostPoint += 3;
          }
        }
      }

      // LEVEL3

      for (var row = 0; row < moduleCount; row += 1) {
        for (var col = 0; col < moduleCount - 6; col += 1) {
          if (qrcode.isDark(row, col)
              && !qrcode.isDark(row, col + 1)
              &&  qrcode.isDark(row, col + 2)
              &&  qrcode.isDark(row, col + 3)
              &&  qrcode.isDark(row, col + 4)
              && !qrcode.isDark(row, col + 5)
              &&  qrcode.isDark(row, col + 6) ) {
            lostPoint += 40;
          }
        }
      }

      for (var col = 0; col < moduleCount; col += 1) {
        for (var row = 0; row < moduleCount - 6; row += 1) {
          if (qrcode.isDark(row, col)
              && !qrcode.isDark(row + 1, col)
              &&  qrcode.isDark(row + 2, col)
              &&  qrcode.isDark(row + 3, col)
              &&  qrcode.isDark(row + 4, col)
              && !qrcode.isDark(row + 5, col)
              &&  qrcode.isDark(row + 6, col) ) {
            lostPoint += 40;
          }
        }
      }

      // LEVEL4

      var darkCount = 0;

      for (var col = 0; col < moduleCount; col += 1) {
        for (var row = 0; row < moduleCount; row += 1) {
          if (qrcode.isDark(row, col) ) {
            darkCount += 1;
          }
        }
      }

      var ratio = Math.abs(100 * darkCount / moduleCount / moduleCount - 50) / 5;
      lostPoint += ratio * 10;

      return lostPoint;
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // QRMath
  //---------------------------------------------------------------------

  var QRMath = function() {

    var EXP_TABLE = new Array(256);
    var LOG_TABLE = new Array(256);

    // initialize tables
    for (var i = 0; i < 8; i += 1) {
      EXP_TABLE[i] = 1 << i;
    }
    for (var i = 8; i < 256; i += 1) {
      EXP_TABLE[i] = EXP_TABLE[i - 4]
        ^ EXP_TABLE[i - 5]
        ^ EXP_TABLE[i - 6]
        ^ EXP_TABLE[i - 8];
    }
    for (var i = 0; i < 255; i += 1) {
      LOG_TABLE[EXP_TABLE[i] ] = i;
    }

    var _this = {};

    _this.glog = function(n) {

      if (n < 1) {
        throw 'glog(' + n + ')';
      }

      return LOG_TABLE[n];
    };

    _this.gexp = function(n) {

      while (n < 0) {
        n += 255;
      }

      while (n >= 256) {
        n -= 255;
      }

      return EXP_TABLE[n];
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // qrPolynomial
  //---------------------------------------------------------------------

  function qrPolynomial(num, shift) {

    if (typeof num.length == 'undefined') {
      throw num.length + '/' + shift;
    }

    var _num = function() {
      var offset = 0;
      while (offset < num.length && num[offset] == 0) {
        offset += 1;
      }
      var _num = new Array(num.length - offset + shift);
      for (var i = 0; i < num.length - offset; i += 1) {
        _num[i] = num[i + offset];
      }
      return _num;
    }();

    var _this = {};

    _this.getAt = function(index) {
      return _num[index];
    };

    _this.getLength = function() {
      return _num.length;
    };

    _this.multiply = function(e) {

      var num = new Array(_this.getLength() + e.getLength() - 1);

      for (var i = 0; i < _this.getLength(); i += 1) {
        for (var j = 0; j < e.getLength(); j += 1) {
          num[i + j] ^= QRMath.gexp(QRMath.glog(_this.getAt(i) ) + QRMath.glog(e.getAt(j) ) );
        }
      }

      return qrPolynomial(num, 0);
    };

    _this.mod = function(e) {

      if (_this.getLength() - e.getLength() < 0) {
        return _this;
      }

      var ratio = QRMath.glog(_this.getAt(0) ) - QRMath.glog(e.getAt(0) );

      var num = new Array(_this.getLength() );
      for (var i = 0; i < _this.getLength(); i += 1) {
        num[i] = _this.getAt(i);
      }

      for (var i = 0; i < e.getLength(); i += 1) {
        num[i] ^= QRMath.gexp(QRMath.glog(e.getAt(i) ) + ratio);
      }

      // recursive call
      return qrPolynomial(num, 0).mod(e);
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // QRRSBlock
  //---------------------------------------------------------------------

  var QRRSBlock = function() {

    var RS_BLOCK_TABLE = [

      // L
      // M
      // Q
      // H

      // 1
      [1, 26, 19],
      [1, 26, 16],
      [1, 26, 13],
      [1, 26, 9],

      // 2
      [1, 44, 34],
      [1, 44, 28],
      [1, 44, 22],
      [1, 44, 16],

      // 3
      [1, 70, 55],
      [1, 70, 44],
      [2, 35, 17],
      [2, 35, 13],

      // 4
      [1, 100, 80],
      [2, 50, 32],
      [2, 50, 24],
      [4, 25, 9],

      // 5
      [1, 134, 108],
      [2, 67, 43],
      [2, 33, 15, 2, 34, 16],
      [2, 33, 11, 2, 34, 12],

      // 6
      [2, 86, 68],
      [4, 43, 27],
      [4, 43, 19],
      [4, 43, 15],

      // 7
      [2, 98, 78],
      [4, 49, 31],
      [2, 32, 14, 4, 33, 15],
      [4, 39, 13, 1, 40, 14],

      // 8
      [2, 121, 97],
      [2, 60, 38, 2, 61, 39],
      [4, 40, 18, 2, 41, 19],
      [4, 40, 14, 2, 41, 15],

      // 9
      [2, 146, 116],
      [3, 58, 36, 2, 59, 37],
      [4, 36, 16, 4, 37, 17],
      [4, 36, 12, 4, 37, 13],

      // 10
      [2, 86, 68, 2, 87, 69],
      [4, 69, 43, 1, 70, 44],
      [6, 43, 19, 2, 44, 20],
      [6, 43, 15, 2, 44, 16],

      // 11
      [4, 101, 81],
      [1, 80, 50, 4, 81, 51],
      [4, 50, 22, 4, 51, 23],
      [3, 36, 12, 8, 37, 13],

      // 12
      [2, 116, 92, 2, 117, 93],
      [6, 58, 36, 2, 59, 37],
      [4, 46, 20, 6, 47, 21],
      [7, 42, 14, 4, 43, 15],

      // 13
      [4, 133, 107],
      [8, 59, 37, 1, 60, 38],
      [8, 44, 20, 4, 45, 21],
      [12, 33, 11, 4, 34, 12],

      // 14
      [3, 145, 115, 1, 146, 116],
      [4, 64, 40, 5, 65, 41],
      [11, 36, 16, 5, 37, 17],
      [11, 36, 12, 5, 37, 13],

      // 15
      [5, 109, 87, 1, 110, 88],
      [5, 65, 41, 5, 66, 42],
      [5, 54, 24, 7, 55, 25],
      [11, 36, 12, 7, 37, 13],

      // 16
      [5, 122, 98, 1, 123, 99],
      [7, 73, 45, 3, 74, 46],
      [15, 43, 19, 2, 44, 20],
      [3, 45, 15, 13, 46, 16],

      // 17
      [1, 135, 107, 5, 136, 108],
      [10, 74, 46, 1, 75, 47],
      [1, 50, 22, 15, 51, 23],
      [2, 42, 14, 17, 43, 15],

      // 18
      [5, 150, 120, 1, 151, 121],
      [9, 69, 43, 4, 70, 44],
      [17, 50, 22, 1, 51, 23],
      [2, 42, 14, 19, 43, 15],

      // 19
      [3, 141, 113, 4, 142, 114],
      [3, 70, 44, 11, 71, 45],
      [17, 47, 21, 4, 48, 22],
      [9, 39, 13, 16, 40, 14],

      // 20
      [3, 135, 107, 5, 136, 108],
      [3, 67, 41, 13, 68, 42],
      [15, 54, 24, 5, 55, 25],
      [15, 43, 15, 10, 44, 16],

      // 21
      [4, 144, 116, 4, 145, 117],
      [17, 68, 42],
      [17, 50, 22, 6, 51, 23],
      [19, 46, 16, 6, 47, 17],

      // 22
      [2, 139, 111, 7, 140, 112],
      [17, 74, 46],
      [7, 54, 24, 16, 55, 25],
      [34, 37, 13],

      // 23
      [4, 151, 121, 5, 152, 122],
      [4, 75, 47, 14, 76, 48],
      [11, 54, 24, 14, 55, 25],
      [16, 45, 15, 14, 46, 16],

      // 24
      [6, 147, 117, 4, 148, 118],
      [6, 73, 45, 14, 74, 46],
      [11, 54, 24, 16, 55, 25],
      [30, 46, 16, 2, 47, 17],

      // 25
      [8, 132, 106, 4, 133, 107],
      [8, 75, 47, 13, 76, 48],
      [7, 54, 24, 22, 55, 25],
      [22, 45, 15, 13, 46, 16],

      // 26
      [10, 142, 114, 2, 143, 115],
      [19, 74, 46, 4, 75, 47],
      [28, 50, 22, 6, 51, 23],
      [33, 46, 16, 4, 47, 17],

      // 27
      [8, 152, 122, 4, 153, 123],
      [22, 73, 45, 3, 74, 46],
      [8, 53, 23, 26, 54, 24],
      [12, 45, 15, 28, 46, 16],

      // 28
      [3, 147, 117, 10, 148, 118],
      [3, 73, 45, 23, 74, 46],
      [4, 54, 24, 31, 55, 25],
      [11, 45, 15, 31, 46, 16],

      // 29
      [7, 146, 116, 7, 147, 117],
      [21, 73, 45, 7, 74, 46],
      [1, 53, 23, 37, 54, 24],
      [19, 45, 15, 26, 46, 16],

      // 30
      [5, 145, 115, 10, 146, 116],
      [19, 75, 47, 10, 76, 48],
      [15, 54, 24, 25, 55, 25],
      [23, 45, 15, 25, 46, 16],

      // 31
      [13, 145, 115, 3, 146, 116],
      [2, 74, 46, 29, 75, 47],
      [42, 54, 24, 1, 55, 25],
      [23, 45, 15, 28, 46, 16],

      // 32
      [17, 145, 115],
      [10, 74, 46, 23, 75, 47],
      [10, 54, 24, 35, 55, 25],
      [19, 45, 15, 35, 46, 16],

      // 33
      [17, 145, 115, 1, 146, 116],
      [14, 74, 46, 21, 75, 47],
      [29, 54, 24, 19, 55, 25],
      [11, 45, 15, 46, 46, 16],

      // 34
      [13, 145, 115, 6, 146, 116],
      [14, 74, 46, 23, 75, 47],
      [44, 54, 24, 7, 55, 25],
      [59, 46, 16, 1, 47, 17],

      // 35
      [12, 151, 121, 7, 152, 122],
      [12, 75, 47, 26, 76, 48],
      [39, 54, 24, 14, 55, 25],
      [22, 45, 15, 41, 46, 16],

      // 36
      [6, 151, 121, 14, 152, 122],
      [6, 75, 47, 34, 76, 48],
      [46, 54, 24, 10, 55, 25],
      [2, 45, 15, 64, 46, 16],

      // 37
      [17, 152, 122, 4, 153, 123],
      [29, 74, 46, 14, 75, 47],
      [49, 54, 24, 10, 55, 25],
      [24, 45, 15, 46, 46, 16],

      // 38
      [4, 152, 122, 18, 153, 123],
      [13, 74, 46, 32, 75, 47],
      [48, 54, 24, 14, 55, 25],
      [42, 45, 15, 32, 46, 16],

      // 39
      [20, 147, 117, 4, 148, 118],
      [40, 75, 47, 7, 76, 48],
      [43, 54, 24, 22, 55, 25],
      [10, 45, 15, 67, 46, 16],

      // 40
      [19, 148, 118, 6, 149, 119],
      [18, 75, 47, 31, 76, 48],
      [34, 54, 24, 34, 55, 25],
      [20, 45, 15, 61, 46, 16]
    ];

    var qrRSBlock = function(totalCount, dataCount) {
      var _this = {};
      _this.totalCount = totalCount;
      _this.dataCount = dataCount;
      return _this;
    };

    var _this = {};

    var getRsBlockTable = function(typeNumber, errorCorrectionLevel) {

      switch(errorCorrectionLevel) {
      case QRErrorCorrectionLevel.L :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 0];
      case QRErrorCorrectionLevel.M :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 1];
      case QRErrorCorrectionLevel.Q :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 2];
      case QRErrorCorrectionLevel.H :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 3];
      default :
        return undefined;
      }
    };

    _this.getRSBlocks = function(typeNumber, errorCorrectionLevel) {

      var rsBlock = getRsBlockTable(typeNumber, errorCorrectionLevel);

      if (typeof rsBlock == 'undefined') {
        throw 'bad rs block @ typeNumber:' + typeNumber +
            '/errorCorrectionLevel:' + errorCorrectionLevel;
      }

      var length = rsBlock.length / 3;

      var list = [];

      for (var i = 0; i < length; i += 1) {

        var count = rsBlock[i * 3 + 0];
        var totalCount = rsBlock[i * 3 + 1];
        var dataCount = rsBlock[i * 3 + 2];

        for (var j = 0; j < count; j += 1) {
          list.push(qrRSBlock(totalCount, dataCount) );
        }
      }

      return list;
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // qrBitBuffer
  //---------------------------------------------------------------------

  var qrBitBuffer = function() {

    var _buffer = [];
    var _length = 0;

    var _this = {};

    _this.getBuffer = function() {
      return _buffer;
    };

    _this.getAt = function(index) {
      var bufIndex = Math.floor(index / 8);
      return ( (_buffer[bufIndex] >>> (7 - index % 8) ) & 1) == 1;
    };

    _this.put = function(num, length) {
      for (var i = 0; i < length; i += 1) {
        _this.putBit( ( (num >>> (length - i - 1) ) & 1) == 1);
      }
    };

    _this.getLengthInBits = function() {
      return _length;
    };

    _this.putBit = function(bit) {

      var bufIndex = Math.floor(_length / 8);
      if (_buffer.length <= bufIndex) {
        _buffer.push(0);
      }

      if (bit) {
        _buffer[bufIndex] |= (0x80 >>> (_length % 8) );
      }

      _length += 1;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrNumber
  //---------------------------------------------------------------------

  var qrNumber = function(data) {

    var _mode = QRMode.MODE_NUMBER;
    var _data = data;

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _data.length;
    };

    _this.write = function(buffer) {

      var data = _data;

      var i = 0;

      while (i + 2 < data.length) {
        buffer.put(strToNum(data.substring(i, i + 3) ), 10);
        i += 3;
      }

      if (i < data.length) {
        if (data.length - i == 1) {
          buffer.put(strToNum(data.substring(i, i + 1) ), 4);
        } else if (data.length - i == 2) {
          buffer.put(strToNum(data.substring(i, i + 2) ), 7);
        }
      }
    };

    var strToNum = function(s) {
      var num = 0;
      for (var i = 0; i < s.length; i += 1) {
        num = num * 10 + chatToNum(s.charAt(i) );
      }
      return num;
    };

    var chatToNum = function(c) {
      if ('0' <= c && c <= '9') {
        return c.charCodeAt(0) - '0'.charCodeAt(0);
      }
      throw 'illegal char :' + c;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrAlphaNum
  //---------------------------------------------------------------------

  var qrAlphaNum = function(data) {

    var _mode = QRMode.MODE_ALPHA_NUM;
    var _data = data;

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _data.length;
    };

    _this.write = function(buffer) {

      var s = _data;

      var i = 0;

      while (i + 1 < s.length) {
        buffer.put(
          getCode(s.charAt(i) ) * 45 +
          getCode(s.charAt(i + 1) ), 11);
        i += 2;
      }

      if (i < s.length) {
        buffer.put(getCode(s.charAt(i) ), 6);
      }
    };

    var getCode = function(c) {

      if ('0' <= c && c <= '9') {
        return c.charCodeAt(0) - '0'.charCodeAt(0);
      } else if ('A' <= c && c <= 'Z') {
        return c.charCodeAt(0) - 'A'.charCodeAt(0) + 10;
      } else {
        switch (c) {
        case ' ' : return 36;
        case '$' : return 37;
        case '%' : return 38;
        case '*' : return 39;
        case '+' : return 40;
        case '-' : return 41;
        case '.' : return 42;
        case '/' : return 43;
        case ':' : return 44;
        default :
          throw 'illegal char :' + c;
        }
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qr8BitByte
  //---------------------------------------------------------------------

  var qr8BitByte = function(data) {

    var _mode = QRMode.MODE_8BIT_BYTE;
    var _data = data;
    var _bytes = qrcode.stringToBytes(data);

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _bytes.length;
    };

    _this.write = function(buffer) {
      for (var i = 0; i < _bytes.length; i += 1) {
        buffer.put(_bytes[i], 8);
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrKanji
  //---------------------------------------------------------------------

  var qrKanji = function(data) {

    var _mode = QRMode.MODE_KANJI;
    var _data = data;

    var stringToBytes = qrcode.stringToBytesFuncs['SJIS'];
    if (!stringToBytes) {
      throw 'sjis not supported.';
    }
    !function(c, code) {
      // self test for sjis support.
      var test = stringToBytes(c);
      if (test.length != 2 || ( (test[0] << 8) | test[1]) != code) {
        throw 'sjis not supported.';
      }
    }('\u53cb', 0x9746);

    var _bytes = stringToBytes(data);

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return ~~(_bytes.length / 2);
    };

    _this.write = function(buffer) {

      var data = _bytes;

      var i = 0;

      while (i + 1 < data.length) {

        var c = ( (0xff & data[i]) << 8) | (0xff & data[i + 1]);

        if (0x8140 <= c && c <= 0x9FFC) {
          c -= 0x8140;
        } else if (0xE040 <= c && c <= 0xEBBF) {
          c -= 0xC140;
        } else {
          throw 'illegal char at ' + (i + 1) + '/' + c;
        }

        c = ( (c >>> 8) & 0xff) * 0xC0 + (c & 0xff);

        buffer.put(c, 13);

        i += 2;
      }

      if (i < data.length) {
        throw 'illegal char at ' + (i + 1);
      }
    };

    return _this;
  };

  //=====================================================================
  // GIF Support etc.
  //

  //---------------------------------------------------------------------
  // byteArrayOutputStream
  //---------------------------------------------------------------------

  var byteArrayOutputStream = function() {

    var _bytes = [];

    var _this = {};

    _this.writeByte = function(b) {
      _bytes.push(b & 0xff);
    };

    _this.writeShort = function(i) {
      _this.writeByte(i);
      _this.writeByte(i >>> 8);
    };

    _this.writeBytes = function(b, off, len) {
      off = off || 0;
      len = len || b.length;
      for (var i = 0; i < len; i += 1) {
        _this.writeByte(b[i + off]);
      }
    };

    _this.writeString = function(s) {
      for (var i = 0; i < s.length; i += 1) {
        _this.writeByte(s.charCodeAt(i) );
      }
    };

    _this.toByteArray = function() {
      return _bytes;
    };

    _this.toString = function() {
      var s = '';
      s += '[';
      for (var i = 0; i < _bytes.length; i += 1) {
        if (i > 0) {
          s += ',';
        }
        s += _bytes[i];
      }
      s += ']';
      return s;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // base64EncodeOutputStream
  //---------------------------------------------------------------------

  var base64EncodeOutputStream = function() {

    var _buffer = 0;
    var _buflen = 0;
    var _length = 0;
    var _base64 = '';

    var _this = {};

    var writeEncoded = function(b) {
      _base64 += String.fromCharCode(encode(b & 0x3f) );
    };

    var encode = function(n) {
      if (n < 0) {
        // error.
      } else if (n < 26) {
        return 0x41 + n;
      } else if (n < 52) {
        return 0x61 + (n - 26);
      } else if (n < 62) {
        return 0x30 + (n - 52);
      } else if (n == 62) {
        return 0x2b;
      } else if (n == 63) {
        return 0x2f;
      }
      throw 'n:' + n;
    };

    _this.writeByte = function(n) {

      _buffer = (_buffer << 8) | (n & 0xff);
      _buflen += 8;
      _length += 1;

      while (_buflen >= 6) {
        writeEncoded(_buffer >>> (_buflen - 6) );
        _buflen -= 6;
      }
    };

    _this.flush = function() {

      if (_buflen > 0) {
        writeEncoded(_buffer << (6 - _buflen) );
        _buffer = 0;
        _buflen = 0;
      }

      if (_length % 3 != 0) {
        // padding
        var padlen = 3 - _length % 3;
        for (var i = 0; i < padlen; i += 1) {
          _base64 += '=';
        }
      }
    };

    _this.toString = function() {
      return _base64;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // base64DecodeInputStream
  //---------------------------------------------------------------------

  var base64DecodeInputStream = function(str) {

    var _str = str;
    var _pos = 0;
    var _buffer = 0;
    var _buflen = 0;

    var _this = {};

    _this.read = function() {

      while (_buflen < 8) {

        if (_pos >= _str.length) {
          if (_buflen == 0) {
            return -1;
          }
          throw 'unexpected end of file./' + _buflen;
        }

        var c = _str.charAt(_pos);
        _pos += 1;

        if (c == '=') {
          _buflen = 0;
          return -1;
        } else if (c.match(/^\s$/) ) {
          // ignore if whitespace.
          continue;
        }

        _buffer = (_buffer << 6) | decode(c.charCodeAt(0) );
        _buflen += 6;
      }

      var n = (_buffer >>> (_buflen - 8) ) & 0xff;
      _buflen -= 8;
      return n;
    };

    var decode = function(c) {
      if (0x41 <= c && c <= 0x5a) {
        return c - 0x41;
      } else if (0x61 <= c && c <= 0x7a) {
        return c - 0x61 + 26;
      } else if (0x30 <= c && c <= 0x39) {
        return c - 0x30 + 52;
      } else if (c == 0x2b) {
        return 62;
      } else if (c == 0x2f) {
        return 63;
      } else {
        throw 'c:' + c;
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // gifImage (B/W)
  //---------------------------------------------------------------------

  var gifImage = function(width, height) {

    var _width = width;
    var _height = height;
    var _data = new Array(width * height);

    var _this = {};

    _this.setPixel = function(x, y, pixel) {
      _data[y * _width + x] = pixel;
    };

    _this.write = function(out) {

      //---------------------------------
      // GIF Signature

      out.writeString('GIF87a');

      //---------------------------------
      // Screen Descriptor

      out.writeShort(_width);
      out.writeShort(_height);

      out.writeByte(0x80); // 2bit
      out.writeByte(0);
      out.writeByte(0);

      //---------------------------------
      // Global Color Map

      // black
      out.writeByte(0x00);
      out.writeByte(0x00);
      out.writeByte(0x00);

      // white
      out.writeByte(0xff);
      out.writeByte(0xff);
      out.writeByte(0xff);

      //---------------------------------
      // Image Descriptor

      out.writeString(',');
      out.writeShort(0);
      out.writeShort(0);
      out.writeShort(_width);
      out.writeShort(_height);
      out.writeByte(0);

      //---------------------------------
      // Local Color Map

      //---------------------------------
      // Raster Data

      var lzwMinCodeSize = 2;
      var raster = getLZWRaster(lzwMinCodeSize);

      out.writeByte(lzwMinCodeSize);

      var offset = 0;

      while (raster.length - offset > 255) {
        out.writeByte(255);
        out.writeBytes(raster, offset, 255);
        offset += 255;
      }

      out.writeByte(raster.length - offset);
      out.writeBytes(raster, offset, raster.length - offset);
      out.writeByte(0x00);

      //---------------------------------
      // GIF Terminator
      out.writeString(';');
    };

    var bitOutputStream = function(out) {

      var _out = out;
      var _bitLength = 0;
      var _bitBuffer = 0;

      var _this = {};

      _this.write = function(data, length) {

        if ( (data >>> length) != 0) {
          throw 'length over';
        }

        while (_bitLength + length >= 8) {
          _out.writeByte(0xff & ( (data << _bitLength) | _bitBuffer) );
          length -= (8 - _bitLength);
          data >>>= (8 - _bitLength);
          _bitBuffer = 0;
          _bitLength = 0;
        }

        _bitBuffer = (data << _bitLength) | _bitBuffer;
        _bitLength = _bitLength + length;
      };

      _this.flush = function() {
        if (_bitLength > 0) {
          _out.writeByte(_bitBuffer);
        }
      };

      return _this;
    };

    var getLZWRaster = function(lzwMinCodeSize) {

      var clearCode = 1 << lzwMinCodeSize;
      var endCode = (1 << lzwMinCodeSize) + 1;
      var bitLength = lzwMinCodeSize + 1;

      // Setup LZWTable
      var table = lzwTable();

      for (var i = 0; i < clearCode; i += 1) {
        table.add(String.fromCharCode(i) );
      }
      table.add(String.fromCharCode(clearCode) );
      table.add(String.fromCharCode(endCode) );

      var byteOut = byteArrayOutputStream();
      var bitOut = bitOutputStream(byteOut);

      // clear code
      bitOut.write(clearCode, bitLength);

      var dataIndex = 0;

      var s = String.fromCharCode(_data[dataIndex]);
      dataIndex += 1;

      while (dataIndex < _data.length) {

        var c = String.fromCharCode(_data[dataIndex]);
        dataIndex += 1;

        if (table.contains(s + c) ) {

          s = s + c;

        } else {

          bitOut.write(table.indexOf(s), bitLength);

          if (table.size() < 0xfff) {

            if (table.size() == (1 << bitLength) ) {
              bitLength += 1;
            }

            table.add(s + c);
          }

          s = c;
        }
      }

      bitOut.write(table.indexOf(s), bitLength);

      // end code
      bitOut.write(endCode, bitLength);

      bitOut.flush();

      return byteOut.toByteArray();
    };

    var lzwTable = function() {

      var _map = {};
      var _size = 0;

      var _this = {};

      _this.add = function(key) {
        if (_this.contains(key) ) {
          throw 'dup key:' + key;
        }
        _map[key] = _size;
        _size += 1;
      };

      _this.size = function() {
        return _size;
      };

      _this.indexOf = function(key) {
        return _map[key];
      };

      _this.contains = function(key) {
        return typeof _map[key] != 'undefined';
      };

      return _this;
    };

    return _this;
  };

  var createDataURL = function(width, height, getPixel) {
    var gif = gifImage(width, height);
    for (var y = 0; y < height; y += 1) {
      for (var x = 0; x < width; x += 1) {
        gif.setPixel(x, y, getPixel(x, y) );
      }
    }

    var b = byteArrayOutputStream();
    gif.write(b);

    var base64 = base64EncodeOutputStream();
    var bytes = b.toByteArray();
    for (var i = 0; i < bytes.length; i += 1) {
      base64.writeByte(bytes[i]);
    }
    base64.flush();

    return 'data:image/gif;base64,' + base64;
  };

  //---------------------------------------------------------------------
  // returns qrcode function.

  return qrcode;
}();

// multibyte support
!function() {

  qrcode.stringToBytesFuncs['UTF-8'] = function(s) {
    // http://stackoverflow.com/questions/18729405/how-to-convert-utf8-string-to-byte-array
    function toUTF8Array(str) {
      var utf8 = [];
      for (var i=0; i < str.length; i++) {
        var charcode = str.charCodeAt(i);
        if (charcode < 0x80) utf8.push(charcode);
        else if (charcode < 0x800) {
          utf8.push(0xc0 | (charcode >> 6),
              0x80 | (charcode & 0x3f));
        }
        else if (charcode < 0xd800 || charcode >= 0xe000) {
          utf8.push(0xe0 | (charcode >> 12),
              0x80 | ((charcode>>6) & 0x3f),
              0x80 | (charcode & 0x3f));
        }
        // surrogate pair
        else {
          i++;
          // UTF-16 encodes 0x10000-0x10FFFF by
          // subtracting 0x10000 and splitting the
          // 20 bits of 0x0-0xFFFFF into two halves
          charcode = 0x10000 + (((charcode & 0x3ff)<<10)
            | (str.charCodeAt(i) & 0x3ff));
          utf8.push(0xf0 | (charcode >>18),
              0x80 | ((charcode>>12) & 0x3f),
              0x80 | ((charcode>>6) & 0x3f),
              0x80 | (charcode & 0x3f));
        }
      }
      return utf8;
    }
    return toUTF8Array(s);
  };

}();
  // ---- fim da biblioteca ----

  const PAINEL_PATH = '/physician/exams/panel';
  const PAINEL_URL = location.origin + PAINEL_PATH;
  const NOME_ABA = 'neomed-monitor-v1';
  const K_CFG = 'neomedMon1.cfg', K_DONO = 'neomedMon1.dono', K_PIP = 'neomedMon1.pip', K_ULT = 'neomedMon1.ultimo';
  const PADRAO = { vibrar: 10, proximoPos: 1, ajustarPdf: 1, autoModelo: 1, enterComecar: 1, outroModo: 1, teclaN: 1, rolarEcg: 1, autoNormal: 1, autoConfirmar: 1, recapturar: 1, lim: 1, atualizar: 30, repetir: 30, silencio: 10, volume: 0.7, alarme: true, novo: 1, min: false, compacto: true, som: 0, escuro: false, laudosMin: 15, maxLista: 3, dispHoras: 2, lembrarMin: 120, celular: 1, prazoMin: 360, avisoAntesMin: 30, relogar: 1 };
  const lerJSON = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const cfg = Object.assign({}, PADRAO, lerJSON(K_CFG) || {});
  const salvarCfg = () => localStorage.setItem(K_CFG, JSON.stringify(cfg));
  const agora = () => Date.now();
  const hora = t => new Date(t).toLocaleTimeString('pt-BR');
  const dur = ms => { const s = Math.round(ms / 1000); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60) + ' s'; };

  const S = { n: null, atualizadoEm: 0, inicio: agora(), carregando: 0, frameCarregouEm: 0, leituras: [], ultimaCarga: 0,
              erro: null, sessao: null, bloqueado: false, laud: null, laudEm: 0, laudErro: null, ultimaLaud: 0, carregandoL: 0, carregouL: 0, leiturasL: [], pag: 100, esperaDesde: null, modoApi: false, apiOcupado: false, apiFalhas: 0, apiFalhouEm: 0, disponiveis: [], vistos: null, tentados: new Set(), lista: null, listaOcupada: false, ultimaLista: 0, reservando: 0, dispAte: +localStorage.getItem('neomedMon2.dispAte') || 0, avisados: new Set(), ntfy: null, resAuto: { n: 0, ult: 0 }, resFalhas: 0, resPausaAte: 0, contando: false, ultimaContagem: 0, ultimaAcao: '', silencioAte: 0, ultimoSom: 0, chave: null, tipo: null, msg: '' };

  // ---------- Leitura do painel (de qualquer documento da Neomed) ----------
  function lerDoc(doc) {
    if (!doc || !doc.body) return { estado: 'carregando' };
    if (doc.querySelector('input[type=password]') || /login|signin|auth/i.test(doc.location.pathname)) return { estado: 'login' };
    const tx = doc.body.textContent.replace(/\s+/g, ' ');
    const m = tx.match(/Exames aguardando laudo\s*(\d+)/i);
    if (!m) return { estado: 'carregando' };
    const n = +m[1];
    if (n === 0 && !/Não há nenhum exame aguardando laudo/i.test(tx)) return { estado: 'carregando' };
    return { estado: 'ok', n };
  }

  // ---------- Recarga em segundo plano (iframe invisível; a aba e a janela flutuante não recarregam) ----------
  let frame = null;
  function recarregar() {
    S.ultimaCarga = S.carregando = agora(); S.leituras = [];
    if (S.bloqueado) { recarregarAba(); return; }
    if (!frame) {
      frame = document.createElement('iframe');
      frame.style.cssText = 'position:fixed;left:-20000px;top:0;width:1280px;height:900px;visibility:hidden;border:0;pointer-events:none';
      frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1;
      frame.addEventListener('load', () => { if (frame.dataset.ativo === '1') S.frameCarregouEm = agora(); });
      document.body.appendChild(frame);
    }
    frame.dataset.ativo = '1';
    frame.src = PAINEL_URL;
  }
  function liberarFrame() { if (frame) { frame.dataset.ativo = '0'; frame.src = 'about:blank'; } }
  function acompanharCarga() {
    const t = agora();
    let doc = null; try { doc = frame && frame.contentDocument; } catch { }
    if (S.frameCarregouEm >= S.carregando && (!doc || doc.location.href === 'about:blank')) {
      // A Neomed não deixou abrir o painel num iframe: passa para o modo "recarregar a aba".
      S.bloqueado = true; S.carregando = 0; liberarFrame(); return;
    }
    if (doc && doc.location.href !== 'about:blank') {
      const r = lerDoc(doc);
      if (r.estado === 'login') { S.carregando = 0; S.sessao = 'Sessão da Neomed expirada: entre novamente'; liberarFrame(); return; }
      if (r.estado === 'ok') {
        S.leituras.push(r.n);
        const l = S.leituras.slice(-3);
        if (l.length === 3 && l.every(x => x === l[0]) && S.frameCarregouEm && t - S.frameCarregouEm >= 2000) { aceitar(r.n); liberarFrame(); return; }
      }
    }
    if (t - S.carregando > 45000) { S.carregando = 0; S.erro = 'O painel da Neomed não carregou em 45 s'; liberarFrame(); }
  }
  function aceitar(n) {
    const ant = S.n;
    S.n = n; S.atualizadoEm = agora(); S.carregando = 0; S.erro = null; S.sessao = null;
    sessionStorage.setItem(K_ULT, String(n));
    if (ant !== null && n > ant) novoExame(n - ant);
  }

  // Modo reserva: só recarrega a aba se ela estiver no painel (nunca durante um laudo).
  function recarregarAba() {
    S.carregando = 0;
    if (location.pathname === PAINEL_PATH && !pipWin) location.reload();
    else S.erro = 'A Neomed não permite recarregar em segundo plano. Deixe esta aba no painel e sem janela flutuante.';
  }

  // ---------- Laudados hoje (Relatório de produção aberto escondido a cada N minutos) ----------
  const RELATORIO_URL = location.origin + '/physician/reports/exams-production';
  let frameL = null;
  const hojeBR = () => new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  function lerRelatorio(doc) {
    if (!doc || !doc.body) return { estado: 'carregando' };
    if (doc.querySelector('input[type=password]') || /login|signin|auth/i.test(doc.location.pathname)) return { estado: 'login' };
    const datas = [...doc.querySelectorAll('input')].map(i => i.value).filter(v => /^\d\d\/\d\d\/\d{4}$/.test(v));
    if (datas.length < 2) return { estado: 'carregando' };
    const hoje = hojeBR();
    const rotStatus = [...doc.querySelectorAll('label, span, p, div')].find(el => [...el.childNodes].some(n => n.nodeType === 3 && /^\s*Status\s*$/.test(n.textContent)));
    const statusOk = rotStatus && /Laudado/.test((rotStatus.parentElement || rotStatus).textContent);
    if (!datas.every(v => v === hoje) || !statusOk) return { estado: 'filtro' };
    const tx = doc.body.textContent.replace(/\s+/g, ' ');
    const m = tx.match(/de\s+(\d+)\s+resultados?/i) || tx.match(/(\d+)\s+resultados?/i);
    if (m) return { estado: 'ok', n: +m[1] };
    if (/nenhum (resultado|registro|exame)|sem resultados/i.test(tx)) return { estado: 'ok', n: 0 };
    return { estado: 'carregando' };
  }
  function carregarLaudos() {
    S.ultimaLaud = S.carregandoL = agora(); S.leiturasL = []; S.carregouL = 0;
    if (!frameL) {
      frameL = document.createElement('iframe');
      frameL.style.cssText = 'position:fixed;left:-20000px;top:0;width:1400px;height:900px;visibility:hidden;border:0;pointer-events:none';
      frameL.setAttribute('aria-hidden', 'true'); frameL.tabIndex = -1;
      frameL.addEventListener('load', () => { if (frameL.dataset.ativo === '1') S.carregouL = agora(); });
      document.body.appendChild(frameL);
    }
    frameL.dataset.ativo = '1'; frameL.src = RELATORIO_URL;
  }
  function liberarFrameL() { if (frameL) { frameL.dataset.ativo = '0'; frameL.src = 'about:blank'; } S.carregandoL = 0; }
  function acompanharLaudos() {
    const t = agora();
    let doc = null; try { doc = frameL && frameL.contentDocument; } catch { }
    if (doc && doc.location.href !== 'about:blank') {
      const r = lerRelatorio(doc);
      if (r.estado === 'login') { liberarFrameL(); return; }
      if (r.estado === 'ok') {
        S.leiturasL.push(r.n);
        const l = S.leiturasL.slice(-3);
        if (l.length === 3 && l.every(x => x === l[0]) && S.carregouL && t - S.carregouL >= 2500) { S.laud = r.n; S.laudEm = t; S.laudErro = null; liberarFrameL(); return; }
      }
      if (r.estado === 'filtro' && S.carregouL && t - S.carregouL > 15000) { S.laudErro = 'filtro'; liberarFrameL(); return; }
    }
    if (t - S.carregandoL > 60000) { S.laudErro = 'tempo'; liberarFrameL(); }
  }

  // ---------- Leitura direta (mesmas consultas que a página usa) ----------
  const Q_LISTA = 'query examGetList($filters: [ExamFilter!], $filter: ExamFilter, $sort: [ExamSort!], $pagination: Pagination) { exams(filters: $filters, filter: $filter, sort: $sort, pagination: $pagination) { totalCount nodes { id code createdAt state } } }';
  const Q_ESTADO = 'query examById($id: PositiveInteger!) { exam(filter: { id: { equal: $id } }) { state } }';
  function token() {
    if (API.auth) return API.auth;
    const c = document.cookie.match(/(?:^|;\s*)token=([^;]+)/);
    return c ? 'Bearer ' + decodeURIComponent(c[1]).replace(/^"|"$/g, '') : null;
  }
  async function gql(query, variables) {
    const tk = token(); if (!tk) throw new Error('sem login capturado (recarregue a página da Neomed)');
    const url = (API.url || 'https://octopus-core-production.neomed.tech/graphql') + '?locale=pt-BR';
    const r = await ORIG_FETCH(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: tk, ...API.extra }, body: JSON.stringify({ query, variables }) });
    if (r.status === 401 || r.status === 403) throw new Error('sessao');
    if (!r.ok) { let m = ''; try { const jj = await r.json(); m = String(jj.errors?.[0]?.message || jj.message || '').slice(0, 90); } catch { } throw new Error('servidor ' + r.status + (m ? ': ' + m : '')); }
    const j = await r.json();
    if (!j.data && j.errors) { const m = String(j.errors[0]?.message || 'erro'); throw new Error(/unauthori|unauthentic|token|expired/i.test(m) ? 'sessao' : m.slice(0, 80)); }
    return j;
  }
  const apiPronta = () => !!localStorage.getItem(K_VARS_PAINEL) && (S.apiFalhas < 3 || agora() - S.apiFalhouEm > 300000);
  async function atualizarApi() {
    S.apiOcupado = true; S.ultimaCarga = agora();
    try {
      const v = lerJSON(K_VARS_PAINEL);
      let j;
      try { j = await gql(Q_LISTA, { filter: v.filter, sort: v.sort, filters: null, pagination: { first: S.pag, offset: 0 } }); }
      catch (e) { if (e.message === 'sessao' || S.pag <= 20) throw e; S.pag = S.pag > 50 ? 50 : 20; j = await gql(Q_LISTA, { filter: v.filter, sort: v.sort, filters: null, pagination: { first: S.pag, offset: 0 } }); }
      S.apiFalhas = 0; S.modoApi = true; liberarFrame();
      aceitarApi(j.data.exams);
      autoReservar();
    } catch (e) {
      if (e.message === 'sessao') S.sessao = 'Sessão da Neomed expirada: entre novamente';
      else { S.apiFalhas++; S.apiFalhouEm = agora(); S.erro = 'Leitura direta falhou: ' + e.message; if (S.apiFalhas >= 3) S.modoApi = false; }
    } finally { S.apiOcupado = false; }
  }
  function aceitarApi(ex) {
    const nodes = (ex && ex.nodes) || [];
    S.disponiveis = nodes.map(x => ({ id: +x.id, code: String(x.code || ''), criado: Date.parse(x.createdAt) || 0 })).filter(e => Number.isInteger(e.id) && e.id > 0);
    const datas = S.disponiveis.map(e => e.criado).filter(v => v > 0 && v <= agora() + 60000);
    S.esperaDesde = datas.length ? Math.min(...datas) : null;
    const novos = S.vistos ? S.disponiveis.filter(e => !S.vistos.has(e.id)) : [];
    if (!S.vistos) S.vistos = new Set();
    S.disponiveis.forEach(e => S.vistos.add(e.id));
    if (S.vistos.size > 2000) S.vistos = new Set(S.disponiveis.map(e => e.id));
    const ant = S.n;
    S.n = typeof ex?.totalCount === 'number' ? ex.totalCount : S.disponiveis.length;
    S.atualizadoEm = agora(); S.erro = null; S.sessao = null;
    sessionStorage.setItem(K_ULT, String(S.n));
    if (novos.length) avisarNovos(novos);
    else if (ant !== null && S.n > ant && !S.disponiveis.length) novoExame(S.n - ant);
  }
  function avisarNovos(novos) {
    novoExame(novos.length);
    const acoes = novos.length === 1 ? [{ label: 'Reservar', comando: 'reservar ' + novos[0].id }]
      : [{ label: 'Reservar 1', comando: 'reservar ' + novos[0].id }, { label: 'Reservar ' + Math.min(novos.length, 10), comando: 'reservar ' + novos.slice(0, 10).map(e => e.id).join(',') }];
    // Com a reserva automática ligada e com vaga na lista, o exame vai ser reservado em segundos:
    // não gasta mensagem do celular com "ECG novo" (o ntfy grátis tem limite diário).
    if (disponivelAtivo() && S.lista !== null && cfg.maxLista - (S.listaTotal ?? S.lista.length) > 0) return;
    push((novos.length === 1 ? '🔔 1 ECG novo' : '🔔 ' + novos.length + ' ECGs novos') + ' na Neomed', S.n + ' aguardando laudo' + (S.lista ? ' · sua lista: ' + (S.listaTotal ?? S.lista.length) : ''), 5, acoes, ['rotating_light']);
  }
  const disponivelAtivo = () => S.dispAte > agora();
  const SEM_FIM = 4102444800000; // "não desligar sozinho"
  function definirDisp(ate) { S.dispAte = ate; if (ate) localStorage.setItem('neomedMon2.dispAte', String(ate)); else localStorage.removeItem('neomedMon2.dispAte'); }
  function autoReservar() {
    if (!disponivelAtivo() || S.lista === null) return;
    if (S.resPausaAte > agora()) return;
    const vagas = cfg.maxLista - (S.listaTotal ?? S.lista.length) - S.reservando;
    if (vagas <= 0) return;
    const alvos = S.disponiveis.filter(e => !S.tentados.has(e.id)).slice(0, vagas);
    if (alvos.length) reservar(alvos, 'automática');
  }
  function resumoReservas(forcar) {
    const r = S.resAuto, t = agora();
    if (!r.n || (!forcar && t - r.ult < 15 * 60000)) return;
    push('✅ ' + r.n + (r.n > 1 ? ' ECGs reservados' : ' ECG reservado') + ' automaticamente', (r.ult ? 'Desde ' + hora(r.ult).slice(0, 5) : 'Agora') + ' · sua lista: ' + (S.listaTotal ?? (S.lista ? S.lista.length : '?')) + '.', 3, [], ['white_check_mark']);
    r.n = 0; r.ult = t;
  }
  async function reservar(alvos, origem) {
    alvos = alvos.filter(e => Number.isInteger(e.id) && e.id > 0 && !S.tentados.has(e.id));
    if (!alvos.length) return 0;
    alvos.forEach(e => S.tentados.add(e.id));
    setTimeout(() => alvos.forEach(e => S.tentados.delete(e.id)), 120000);
    const alias = e => '_' + (/^\w+$/.test(e.code) ? e.code : 'e' + e.id);
    const m = 'mutation examsReserve { ' + alvos.map(e => alias(e) + ':examReserve (id: ' + e.id + ') { exam { id code } fullError { fullMessages fields { messages { code i18n } } } }').join(' ') + ' }';
    S.reservando += alvos.length;
    let ok = [], falha = [];
    try {
      const j = await gql(m, {});
      for (const e of alvos) {
        const r = j.data?.[alias(e)];
        if (r?.exam?.id && !(r.fullError?.fullMessages || []).length) ok.push(e);
        else falha.push({ e, msg: (r?.fullError?.fullMessages || [])[0] || (j.errors?.[0]?.message) || 'não reservado' });
      }
    } catch (err) { falha = alvos.map(e => ({ e, msg: err.message === 'sessao' ? 'sessão expirada' : err.message })); }
    S.reservando = Math.max(0, S.reservando - alvos.length);
    // Se a Neomed recusar tudo duas vezes seguidas (ex.: limite dela atingido), espera 1 min antes de tentar de novo.
    if (ok.length) S.resFalhas = 0; else if (falha.length && ++S.resFalhas >= 2) { S.resPausaAte = agora() + 60000; S.resFalhas = 0; }
    const reg = lerJSON(K_RESERVAS) || {};
    ok.forEach(e => { reg[e.id] = { code: e.code, desde: agora(), exato: true }; if (S.lista && !S.lista.some(x => x.id === e.id)) { S.lista.push({ id: e.id, code: e.code }); if (S.listaTotal != null) S.listaTotal++; } });
    S.disponiveis = S.disponiveis.filter(x => !ok.some(e => e.id === x.id));
    localStorage.setItem(K_RESERVAS, JSON.stringify(reg));
    if (ok.length) {
      S.ultimaAcao = '✅ ' + ok.length + ' reservado(s) (' + origem + ') às ' + hora(agora()).slice(0, 5);
      notificar('Neomed: ' + ok.length + ' exame(s) reservado(s)', 'Reserva ' + origem + '. Já está na sua lista.');
      if (origem === 'automática') { S.resAuto.n += ok.length; resumoReservas(false); }   // celular: no máximo 1 resumo a cada 15 min
      else push('✅ Reservado: ' + ok.length + ' ECG', 'Reserva ' + origem + '. Está na sua lista da Neomed.', 3, [], ['white_check_mark']);
    }
    if (falha.length) {
      S.ultimaAcao = '❌ Não reservou ' + falha.length + ': ' + falha[0].msg;
      if (origem !== 'automática') push('❌ Não consegui reservar ' + falha.length + ' ECG', String(falha[0].msg).slice(0, 120), 3, [], ['x']);
    }
    S.ultimaCarga = 0; S.ultimaLista = 0;
    return ok.length;
  }
  // Contagem rápida da sua lista (só o total, 1 consulta leve a cada 4 s com a reserva automática ligada):
  // quando um laudo sai da lista, abre vaga e o próximo exame é reservado na hora.
  async function contarLista() {
    const v = lerJSON(K_VARS_LISTA); if (!v || S.lista === null) return;
    S.contando = true; S.ultimaContagem = agora();
    try {
      const j = await gql(Q_LISTA, { filter: v.filter, sort: v.sort, filters: null, pagination: { first: 1, offset: 0 } });
      const total = j.data.exams.totalCount, antes = S.listaTotal ?? S.lista.length;
      if (typeof total === 'number') {
        S.listaTotal = total;
        if (total < antes && total < cfg.maxLista) {
          // Primeiro relê a lista inteira: se a queda foi reserva expirando, puxa de volta esses exames.
          if (!S.listaOcupada) await atualizarLista();
          if (!S.apiOcupado) await atualizarApi();            // fila fresquinha
          autoReservar();
        }
      }
    } catch (e) { if (e.message === 'sessao') S.sessao = 'Sessão da Neomed expirada: entre novamente'; }
    finally { S.contando = false; }
  }
  const K_LISTA_LIDA = 'neomedMon2.listaLidaEm';
  async function atualizarLista() {
    const v = lerJSON(K_VARS_LISTA); if (!v) return;
    S.listaOcupada = true; S.ultimaLista = agora();
    try {
      // Lê a lista inteira (a Neomed entrega no máximo 100 por vez; a lista pode ter até 200).
      const vistos = new Map(); let total = 0;
      for (let pg = 0; pg < 4; pg++) {
        const j = await gql(Q_LISTA, { filter: v.filter, sort: v.sort, filters: null, pagination: { first: 100, offset: pg * 100 } });
        const ex = j.data.exams, nodes = ex.nodes || []; total = ex.totalCount ?? nodes.length;
        for (const x of nodes) vistos.set(+x.id, { id: +x.id, code: String(x.code || '') });
        if (nodes.length < 100 || vistos.size >= total) break;
      }
      S.lista = [...vistos.values()]; S.listaTotal = total;
      // Só considera que um exame "saiu" se a leitura veio completa: assim nenhuma reserva perde o horário por engano.
      const completa = vistos.size >= total;
      const reg = lerJSON(K_RESERVAS) || {}, ids = new Set(vistos.keys()), t = agora();
      // Exame que apareceu entre duas leituras completas seguidas (ex.: você reservou pela própria Neomed):
      // foi reservado nesse intervalo, então o horário é conhecido (usa o início do intervalo, o mais cauteloso).
      const ant = lerJSON(K_LISTA_LIDA), recente = ant && Array.isArray(ant.ids) && t - ant.t < 180000, jaTinha = new Set(recente ? ant.ids : []);
      for (const e of S.lista) if (!reg[e.id]) reg[e.id] = recente && !jaTinha.has(e.id) ? { code: e.code, desde: ant.t, exato: true } : { code: e.code, desde: t, exato: false };
      if (completa) localStorage.setItem(K_LISTA_LIDA, JSON.stringify({ t, ids: [...ids] }));
      const saidas = [];
      if (completa) for (const id of Object.keys(reg)) if (!ids.has(+id)) { saidas.push({ id: +id, r: reg[id] }); delete reg[id]; }
      localStorage.setItem(K_RESERVAS, JSON.stringify(reg));
      if (saidas.length) await verificarSaidas(saidas);
      // Lembrete repetido: a cada "lembrarMin" minutos que um exame continua na sua lista (ex.: 2h, 4h, 6h...).
      if (cfg.lembrarMin > 0) {
        const devidos = [];
        for (const e of S.lista) {
          const r = reg[e.id], k = Math.floor((t - r.desde) / 60000 / cfg.lembrarMin);
          if (k >= 1 && k > (r.lembretes || 0)) { r.lembretes = k; devidos.push({ e, r }); }
        }
        if (devidos.length) {
          localStorage.setItem(K_RESERVAS, JSON.stringify(reg));
          const desc = ({ e, r }) => (/^\w+$/.test(e.code) ? '#' + e.code + ' ' : '') + 'há ' + (r.exato ? '' : '≥') + fmtEspera(t - r.desde);
          const tit = devidos.length === 1 ? '⏳ Exame na sua lista há ' + (devidos[0].r.exato ? '' : '≥') + fmtEspera(t - devidos[0].r.desde) : '⏳ ' + devidos.length + ' exames na sua lista há muito tempo';
          const txt = devidos.slice(0, 5).map(desc).join(' · ') + '. Sua lista: ' + (S.listaTotal ?? S.lista.length) + '. A reserva pode expirar.';
          notificar('Neomed: ' + tit.replace('⏳ ', ''), txt, true); push(tit, txt, 4, [], ['hourglass']);
        }
      }
      // Aviso antes de expirar: a reserva cai sozinha depois de "prazoMin" (medido: 360 min = 6 h).
      if (cfg.prazoMin > 0 && cfg.avisoAntesMin > 0) {
        const perto = [];
        for (const e of S.lista) {
          const r = reg[e.id], falta = r.desde + cfg.prazoMin * 60000 - t;
          if (!r.exato) continue;   // sem o horário da reserva não dá para avisar com certeza (ver "horário desconhecido" no monitor)
          if (falta <= cfg.avisoAntesMin * 60000 && falta > -cfg.prazoMin * 60000 && !r.avisoExp) { r.avisoExp = 1; perto.push({ e, r, falta }); }
        }
        if (perto.length) {
          localStorage.setItem(K_RESERVAS, JSON.stringify(reg));
          const quando = ({ falta }) => falta > 0 ? 'expira em ' + fmtFalta(falta) : 'já deveria ter expirado';
          const desc = x => (/^\w+$/.test(x.e.code) ? '#' + x.e.code + ' ' : '') + quando(x);
          const tit = perto.length === 1 ? '⏰ Reserva ' + quando(perto[0]) : '⏰ ' + perto.length + ' reservas perto de expirar';
          const txt = perto.slice(0, 5).map(desc).join(' · ') + '. Laude antes de cair da sua lista (prazo ' + fmtEspera(cfg.prazoMin * 60000) + ').';
          notificar('Neomed: ' + tit.replace('⏰ ', ''), txt, true); push(tit, txt, 5, [], ['alarm_clock']);
        }
      }
      resumoReservas(false);
      autoReservar();
    } catch (e) { if (e.message === 'sessao') S.sessao = 'Sessão da Neomed expirada: entre novamente'; }
    finally { S.listaOcupada = false; }
  }
  // Exames que saíram da sua lista: confere o estado de todos de uma vez (lotes de 50).
  // Os que voltaram para a fila sem laudo (reserva expirou) são reservados de novo na hora,
  // antes de qualquer outro exame da fila, para não irem para outro médico.
  const K_RECAP = 'neomedMon2.recapturados';
  async function verificarSaidas(saidas) {
    const voltaram = [];
    for (let i = 0; i < saidas.length; i += 50) {
      const lote = saidas.slice(i, i + 50);
      try {
        const q = 'query estados { ' + lote.map(x => '_e' + x.id + ': exam(filter: { id: { equal: ' + x.id + ' } }) { id code state }').join(' ') + ' }';
        const j = await gql(q, {});
        for (const x of lote) {
          const ex = j.data?.['_e' + x.id], st = ex?.state;
          if (st === 'pending_report' || st === 'in_report') voltaram.push({ ...x, st, code: String(ex.code || x.r.code || '') });
        }
      } catch { }
    }
    if (!voltaram.length) return;
    const t = agora(), med = lerJSON(K_MEDICOES) || [];
    for (const x of voltaram) med.push({ min: Math.round((t - x.r.desde) / 60000), exato: !!x.r.exato, em: t });
    localStorage.setItem(K_MEDICOES, JSON.stringify(med.slice(-30)));
    // Puxa de volta: só os que estão livres na fila, 1 vez por exame (para não segurar um ECG sem laudo por 12 h ou mais).
    const rc = lerJSON(K_RECAP) || {};
    for (const k of Object.keys(rc)) if (t - rc[k] > 24 * 3600000) delete rc[k];
    let puxar = [], jaPuxados = 0;
    if (cfg.recapturar !== 0) {
      for (const x of voltaram) { if (x.st !== 'pending_report') continue; if (rc[x.id]) { jaPuxados++; continue; } puxar.push({ id: x.id, code: x.code }); }
      const vagas = Math.max(0, cfg.maxLista - (S.listaTotal ?? (S.lista ? S.lista.length : 0)) - S.reservando);
      puxar = puxar.slice(0, vagas);
      puxar.forEach(e => { rc[e.id] = t; S.tentados.delete(e.id); });
      localStorage.setItem(K_RECAP, JSON.stringify(rc));
    }
    let ok = 0;
    for (let i = 0; i < puxar.length; i += 50) ok += await reservar(puxar.slice(i, i + 50), 'de volta (expirou)');
    const n = voltaram.length, um = n === 1 ? voltaram[0] : null;
    const cod = um && /^\w+$/.test(um.code) ? '#' + um.code + ' ' : '';
    let txt = (n === 1 ? cod + 'saiu da sua lista sem laudo depois de ' + (um.r.exato ? '' : 'pelo menos ') + fmtEspera(t - um.r.desde) : n + ' exames saíram da sua lista sem laudo') + ' (reserva expirou).';
    if (puxar.length) txt += ok === puxar.length ? ' ✅ Reservei de volta ' + (ok === 1 && n === 1 ? 'na hora.' : ok + ' na hora.') : ' Tentei reservar de volta ' + puxar.length + ', consegui ' + ok + '.';
    if (jaPuxados) txt += ' ' + jaPuxados + ' já tinham sido puxados de volta uma vez e ficaram na fila.';
    if (n - puxar.length - jaPuxados > 0) txt += ' ' + (n - puxar.length - jaPuxados) + ' não deu para puxar (já com outro médico ou sem vaga).';
    S.ultimaAcao = '⚠️ ' + txt;
    const tit = ok && ok === n ? '♻️ ' + (n === 1 ? 'Reserva expirou e foi refeita' : n + ' reservas expiraram e foram refeitas') : '⚠️ ' + (n === 1 ? 'Reserva perdida' : n + ' reservas perdidas') + ' na Neomed';
    notificar('Neomed: ' + tit.replace(/^\S+ /, ''), txt, true); push(tit, txt, ok === n ? 4 : 5, [], ['warning']);
  }
  function reservaMaisAntiga() {
    if (!S.lista || !S.lista.length) return null;
    const reg = lerJSON(K_RESERVAS) || {}; let velho = null;
    for (const e of S.lista) { const r = reg[e.id]; if (r && (!velho || (r.exato && !velho.exato) || (r.exato === velho.exato && r.desde < velho.desde))) velho = r; }
    return velho;
  }
  function hhmm(ms) { return new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
  function fmtFalta(ms) { const m = Math.max(0, Math.ceil(ms / 60000)); return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0'); }
  function faltaExpirar(r, t) { return cfg.prazoMin > 0 && r ? r.desde + cfg.prazoMin * 60000 - t : null; }
  function resumoMedicoes() {
    const med = (lerJSON(K_MEDICOES) || []).filter(m => m.exato && m.min > 20);
    if (!med.length) return '';
    const mn = Math.min(...med.map(m => m.min));
    return 'Reserva expira após ~' + fmtEspera(mn * 60000) + ' (' + med.length + (med.length > 1 ? ' medições' : ' medição') + ')';
  }

  // ---------- Widget do iPhone (app Scriptable) ----------
  // A função abaixo NÃO roda aqui: é o código do widget, copiado para o iPhone já com o seu tópico de leitura.
  /* eslint-disable */
  async function widgetPlantao(TOPICO) {
    const topico = String(args.widgetParameter || TOPICO || '').trim();
    const valido = /^[\w-]{6,64}$/.test(topico);
    const fam = config.widgetFamily || 'medium';
    const fm = FileManager.local();
    const arq = fm.joinPath(fm.documentsDirectory(), 'plantao-' + topico.replace(/[^\w-]/g, '') + '.json');
    const agora = Date.now();
    const C = (claro, escuro) => Color.dynamic(new Color(claro), new Color(escuro));
    const COR = {
      u: C('#d93a2b', '#ff6b5e'), p: C('#e08a00', '#ffb02e'), e: C('#11914a', '#3ddc84'),
      n: C('#c2185b', '#ff5c93'), li: C('#3949ab', '#9fa8ff'), txt: C('#1c1c1e', '#f2f2f7'), cinza: C('#8e8e93', '#98989d')
    };
    const FUNDO = { normal: C('#ffffff', '#1c1c1e'), fila: C('#fde2e1', '#4a1c1a'), falha: C('#fff3cd', '#4a3b00') };

    // 1) Último resumo publicado pelo Mac (se não houver internet, usa o último guardado, marcado como offline).
    let est = null, online = false;
    if (valido) {
      try {
        const rq = new Request('https://ntfy.sh/' + topico + '/json?poll=1&since=latest');
        rq.timeoutInterval = 12;
        const linhas = (await rq.loadString()).split('\n');
        online = true;
        for (let i = linhas.length - 1; i >= 0 && !est; i--) {
          try {
            const ev = JSON.parse(linhas[i]);
            if (ev.event === 'message') { est = JSON.parse(ev.message); est.pub = ev.time * 1000; }
          } catch (e) { }
        }
        if (est) fm.writeString(arq, JSON.stringify(est));
      } catch (e) { }
      if (!est && !online && fm.fileExists(arq)) { try { est = JSON.parse(fm.readString(arq)); } catch (e) { } }
    }

    const w = new ListWidget();
    w.refreshAfterDate = new Date(agora + 5 * 60000);
    const txt = (pai, s, tam, cor, peso, linhas) => {
      const x = pai.addText(String(s));
      x.font = peso === 'b' ? Font.boldRoundedSystemFont(tam) : peso === 'm' ? Font.mediumSystemFont(tam) : Font.systemFont(tam);
      x.textColor = cor || COR.txt; x.lineLimit = linhas || 1; x.minimumScaleFactor = 0.5;
      return x;
    };
    const cron = (pai, desde, tam, cor, larg) => {   // relógio que corre sozinho no widget, sem precisar atualizar
      const caixa = pai.addStack(); caixa.size = new Size(larg || 52, tam + 4);
      const d = caixa.addDate(new Date(desde)); d.applyTimerStyle();
      d.font = Font.mediumSystemFont(tam); d.textColor = cor || COR.txt; d.lineLimit = 1; d.leftAlignText();
      return d;
    };
    const num = v => (v === null || v === undefined ? '–' : String(v));

    if (!est) {
      txt(w, 'Plantão', 13, COR.cinza, 'm');
      txt(w, !valido ? 'Tópico inválido: copie o widget de novo pelo Monitor Neomed.'
        : online ? 'Sem resumo nas últimas 12 h. Abra os monitores no Mac.' : 'Sem internet no iPhone.', 13, COR.txt, '', 4);
      return finalizar();
    }

    const velho = agora - est.pub > 40 * 60000;           // Mac sem dar notícias: números ficam cinza
    const t = est.t || null, n = est.n || null;
    const ok = s => !!s && !velho && s.ok && !s.f;
    const situacao = s => !s || velho ? '' : !s.ok ? '⚠️ parado' : s.f ? '⚠️ falha' : '';
    const alerta = (ok(t) && t.a) || (ok(n) && n.a) ? 'fila' : ((t && !velho && t.f) || (n && !velho && n.f) ? 'falha' : 'normal');

    function rodape(pai, tam) {
      const l = pai.addStack(); l.centerAlignContent();
      txt(l, velho ? '⚠️ Sem notícias do Mac há ' : (online ? 'Mac há ' : 'offline · Mac há '), tam, velho ? COR.txt : COR.cinza);
      const d = l.addDate(new Date(est.pub)); d.applyRelativeStyle();
      d.font = Font.systemFont(tam); d.textColor = velho ? COR.txt : COR.cinza; d.lineLimit = 1;
    }
    // "curto" = widget pequeno: tudo em menos linhas.
    function blocoTele(pai, tam, curto) {
      const c = pai.addStack(); c.layoutVertically();
      txt(c, 'TeleECG', curto ? 10 : 11, COR.cinza, 'm');
      const ns = c.addStack(); ns.centerAlignContent(); ns.spacing = Math.round(tam * 0.3);
      for (const [v, cor] of [[t.u, COR.u], [t.p, COR.p], [t.e, COR.e]]) txt(ns, num(v), tam, ok(t) ? cor : COR.cinza, 'b');
      const d = curto ? ns : c.addStack(); d.centerAlignContent(); d.spacing = 6;
      if (t.l !== null && t.l !== undefined) txt(d, '✅ ' + t.l, curto ? 11 : 12, COR.txt, 'm');
      if (situacao(t)) txt(curto ? c : d, situacao(t), curto ? 10 : 11, COR.cinza);
    }
    function blocoNeo(pai, tam, curto) {
      const c = pai.addStack(); c.layoutVertically();
      txt(c, 'Neomed', curto ? 10 : 11, COR.cinza, 'm');
      const ns = c.addStack(); ns.centerAlignContent(); ns.spacing = curto ? 6 : 8;
      txt(ns, num(n.q), tam, ok(n) ? COR.n : COR.cinza, 'b');
      if (n.li !== null && n.li !== undefined) txt(ns, '📋 ' + n.li, curto ? 13 : Math.round(tam * 0.45), ok(n) ? COR.li : COR.cinza, 'b');
      const res = ok(n) && n.li > 0 && n.r, esp = ok(n) && n.q > 0 && n.w;
      if (curto) {
        if (n.l !== null && n.l !== undefined) txt(ns, '✅' + n.l, 11, COR.txt, 'm');
        if (res || esp) {
          const l = c.addStack(); l.centerAlignContent();
          if (res) { txt(l, '⏳', 10); cron(l, n.r, 11, null, 44); }
          if (esp) { txt(l, '⏱', 10); cron(l, n.w, 11, null, 44); }
        }
      } else {
        if (res) { const l = c.addStack(); l.centerAlignContent(); txt(l, '⏳ reserva ' + (n.rx ? '' : '≥'), 11); cron(l, n.r, 11); }
        if (esp) { const l = c.addStack(); l.centerAlignContent(); txt(l, '⏱ espera ', 11); cron(l, n.w, 11); }
        const d = c.addStack(); d.centerAlignContent(); d.spacing = 6;
        if (n.l !== null && n.l !== undefined) txt(d, '✅ ' + n.l, 12, COR.txt, 'm');
      }
      if (situacao(n)) txt(c, situacao(n), curto ? 10 : 11, COR.cinza);
    }

    if (fam === 'accessoryInline') {                       // linha acima do relógio na tela bloqueada
      const partes = [];
      if (t) partes.push('T ' + (ok(t) ? t.u + '·' + t.p + '·' + t.e : '⚠️'));
      if (n) partes.push('N ' + (ok(n) ? n.q + (n.li !== null && n.li !== undefined ? ' 📋' + n.li : '') : '⚠️'));
      w.addText((velho ? '⚠️ ' : '') + partes.join('  '));
    } else if (fam === 'accessoryCircular') {
      w.addAccessoryWidgetBackground = true;
      if (t) txt(w, 'T ' + (ok(t) ? (t.u + t.p + t.e) : '⚠️'), 14, null, 'b').centerAlignText();
      if (n) txt(w, 'N ' + (ok(n) ? n.q : '⚠️'), 14, null, 'b').centerAlignText();
    } else if (fam === 'accessoryRectangular') {           // retângulo abaixo do relógio na tela bloqueada
      if (t) {
        const l = w.addStack(); l.centerAlignContent();
        txt(l, 'TeleECG ', 12, null, 'm');
        txt(l, ok(t) ? t.u + ' · ' + t.p + ' · ' + t.e : situacao(t) || '⚠️', 14, null, 'b');
        if (ok(t) && t.l !== null && t.l !== undefined) txt(l, '  ✅' + t.l, 12);
      }
      if (n) {
        const l = w.addStack(); l.centerAlignContent();
        txt(l, 'Neomed ', 12, null, 'm');
        txt(l, ok(n) ? String(n.q) : situacao(n) || '⚠️', 14, null, 'b');
        if (ok(n) && n.li !== null && n.li !== undefined) { txt(l, '  📋' + n.li + ' ', 12); if (n.li > 0 && n.r) cron(l, n.r, 12, null, 48); }
      }
      rodape(w, 11);
    } else if (fam === 'small') {
      w.backgroundColor = FUNDO[alerta]; w.setPadding(10, 12, 8, 10);
      if (t) blocoTele(w, 26, true);
      if (t && n) w.addSpacer(4);
      if (n) blocoNeo(w, 26, true);
      w.addSpacer();
      rodape(w, 10);
    } else {                                               // médio e grande: um plantão em cada coluna
      w.backgroundColor = FUNDO[alerta]; w.setPadding(10, 14, 8, 14);
      const linha = w.addStack(); linha.layoutHorizontally(); linha.topAlignContent();
      if (t) blocoTele(linha, 36);
      if (t && n) linha.addSpacer();
      if (n) blocoNeo(linha, 36);
      w.addSpacer();
      rodape(w, 11);
    }
    return finalizar();

    async function finalizar() {
      if (config.runsInWidget) Script.setWidget(w);
      else await w.presentMedium();                        // ao tocar no widget: abre a prévia com dados novos
    }
  }
  /* eslint-enable */
  function scriptWidget(topico) {
    return '// Widget "Plantão" para o app Scriptable, gerado pelo Monitor Neomed em ' + new Date().toLocaleDateString('pt-BR') + '.\n' +
      '// Mostra só contagens dos seus monitores (nada de paciente). O tópico no fim é secreto: não compartilhe.\n' +
      widgetPlantao.toString().replace(/^  /gm, '') + '\n\nawait widgetPlantao(' + JSON.stringify(topico) + ');\nScript.complete();\n';
  }

  // ---------- Celular (app ntfy, pelo script "Ponte Monitores Plantão") ----------
  function push(titulo, texto, prioridade, acoes, tags) {
    // celular: 0 = nada, 1 = só o importante (reserva expirando ou perdida), 2 = todos os avisos.
    // Cada aviso gasta da mesma cota diária do ntfy que alimenta o widget do iPhone.
    if (!cfg.celular || (cfg.celular < 2 && !/^(⏰|⚠️)/.test(String(titulo)))) return;
    window.postMessage({ __plantao: 'push', site: 'neomed', titulo, texto, prioridade, acoes: acoes || [], tags: tags || [] }, location.origin);
  }
  addEventListener('message', ev => {
    const d = ev.data;
    if (ev.origin !== location.origin || !d) return;
    if (d.__plantao === 'ntfy') S.ntfy = { topico: String(d.topico || ''), ok: d.ok, em: agora(), estado: String(d.estado || ''), widget: d.widget && typeof d.widget === 'object' ? { ativo: !!d.widget.ativo, ult: +d.widget.ult || 0, hoje: +d.widget.hoje || 0 } : null, cota: d.cota && typeof d.cota === 'object' ? { n: +d.cota.n || 0, max: +d.cota.max || 250, resta: d.cota.resta === null || d.cota.resta === undefined ? null : +d.cota.resta, bloq: !!d.cota.bloq, zera: +d.cota.zera || 0 } : null };
    if (d.__plantao === 'cmd' && d.acao === 'reservar' && souMonitor && Array.isArray(d.ids)) {
      const ids = new Set(d.ids.map(Number));
      const alvos = S.disponiveis.filter(e => ids.has(e.id));
      if (alvos.length) reservar(alvos, 'pelo celular');
      else push('❌ Exame não está mais disponível', 'Outra pessoa reservou antes, ou a lista ainda não atualizou.', 3, [], ['x']);
    }
  });

  // ---------- Som e notificações ----------
  let ctx = null;
  function audio() {
    if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
    if (ctx.state === 'suspended') ctx.resume().catch(() => { });
    return ctx;
  }
  function bip(f, ini, d, v, tipo = 'sine') {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = tipo; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, ini); g.gain.exponentialRampToValueAtTime(v, ini + 0.02);
    g.gain.setValueAtTime(v, ini + d - 0.03); g.gain.exponentialRampToValueAtTime(0.0001, ini + d);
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
      else [[880, 1319], [880, 1319], [880, 1319]].forEach(([a, b], i) => { n(a, i * 0.32, 0.07); n(b, i * 0.32 + 0.08, 0.14); });
      return;
    }
    if (tipo === 'falha') { bip(523, t, 0.35, v, 'triangle'); bip(392, t + 0.45, 0.35, v, 'triangle'); bip(262, t + 0.9, 0.6, v, 'triangle'); }
    else if (tipo === 'novo') { bip(660, t, 0.15, v); bip(880, t + 0.18, 0.15, v); bip(1175, t + 0.36, 0.3, v); }
    else for (let i = 0; i < 3; i++) bip(950, t + i * 0.3, 0.18, v);
  }
  function notificar(titulo, corpo, fixa) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try { const n = new Notification(titulo, { body: corpo, tag: 'neomed-monitor', renotify: true, requireInteraction: !!fixa }); n.onclick = () => { window.focus(); n.close(); }; } catch { }
  }
  function novoExame(qtd) {
    if (!cfg.novo) return;
    notificar('Neomed: ' + (qtd === 1 ? 'novo exame' : qtd + ' novos exames'), S.n + ' aguardando laudo');
    if (cfg.alarme && agora() >= S.silencioAte) { tocar('novo'); S.ultimoSom = agora(); }
  }

  function avaliar() {
    const t = agora(), base = S.atualizadoEm || S.inicio, idade = t - base, maxIdade = Math.max(90, cfg.atualizar * 3) * 1000;
    let tipo = null, msg = '', chave = null;
    if (S.sessao) { tipo = 'falha'; msg = S.sessao; chave = 'sessao'; }
    else if (idade > maxIdade) { tipo = 'falha'; chave = 'velho'; msg = (S.atualizadoEm ? 'Sem atualização há ' + dur(idade) : 'Ainda não consegui ler o painel') + (S.erro ? ' · ' + S.erro : ''); }
    else if (S.n !== null && cfg.lim > 0 && S.n >= cfg.lim) { tipo = 'fila'; chave = 'fila'; msg = S.n + ' exame(s) aguardando laudo'; }
    S.tipo = tipo; S.msg = msg;
    if (chave && chave !== S.chave) {
      if (tipo === 'falha') notificar('Monitor Neomed: sem dados confiáveis', msg, true);
      else if (!cfg.novo) notificar('Neomed: exames aguardando laudo', msg);
    }
    S.chave = chave;
    if (!tipo) { S.ultimoSom = 0; return; }
    if (cfg.alarme && t >= S.silencioAte && t - S.ultimoSom >= cfg.repetir * 1000) { S.ultimoSom = t; tocar(tipo); }
    // fila acumulando: push no celular (ntfy, prioridade alta = vibra), no máx. 1 a cada cfg.vibrar min, respeitando o "Silenciar"
    if (tipo === 'fila' && +cfg.vibrar > 0 && (() => { try { return souMonitor; } catch { return false; } })() && t >= S.silencioAte && t - (S.ultimoVibrar || 0) >= cfg.vibrar * 60000) {
      S.ultimoVibrar = t;
      window.postMessage({ __plantao: 'push', site: 'neomed', titulo: '🔔 Neomed: fila acumulando', texto: msg, prioridade: 4, tags: ['bell'] }, location.origin);
    }
  }


  // ---------- Painel combinado (dados da outra plataforma chegam pelo script "Ponte Monitores Plantão") ----------
  const SITE = 'neomed', NOME_SITE = 'Neomed';
  let outro = null, ultimaPub = 0, ultimaChavePub = '';
  // Mostrar o outro plantão: 1 = só quando está em uso (sumiu há mais de 2 h, esconde), 2 = sempre, 0 = nunca.
  const outroVisivel = () => !!outro && cfg.outroModo !== 0 && (cfg.outroModo === 2 || agora() - outro.ts < 2 * 3600000);
  function publicar() {
    const resumo = S.n === null ? 'sem leitura' : S.n + ' aguardando laudo';
    const res = (r => r && r.exato ? r : null)(reservaMaisAntiga());
    const nums = S.n === null ? [] : [{ r: 'Aguardando', v: S.n, cor: '#c2185b' }].concat(S.lista ? [{ r: 'Sua lista', v: S.listaTotal ?? S.lista.length, cor: '#3949ab' }] : [], S.esperaDesde && S.n ? [{ r: 'Espera', v: Math.floor((agora() - S.esperaDesde) / 1000), cor: null }] : [], res ? [{ r: res.exato ? 'Reserva' : 'Reserva+', v: Math.floor((agora() - res.desde) / 1000), cor: null }] : []);
    const chavePub = JSON.stringify(nums.filter(n => !/^(Espera|Reserva)/.test(n.r))) + S.esperaDesde + (res && res.desde) + S.laud + resumo + '|' + S.tipo + '|' + String(S.msg).replace(/\d+/g, '');
    if (chavePub === ultimaChavePub && agora() - ultimaPub < 10000) return;
    ultimaChavePub = chavePub; ultimaPub = agora();
    window.postMessage({ __plantao: 'estado', site: SITE, estado: { nome: NOME_SITE, resumo, nums, laudados: S.laud, tipo: S.tipo, msg: S.msg, ts: agora() } }, location.origin);
  }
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
    const nums = Array.isArray(outro.nums) ? outro.nums : [];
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
    if (typeof outro.laudados === 'number' && !parado) { const l = document.createElement('div'); l.className = 'olaud'; l.append('✅ Laudados hoje: '); const b = document.createElement('b'); b.textContent = outro.laudados; l.append(b); ou.append(l); }
  }


  // ---------- Uma única aba é o monitor ----------
  const meuId = Math.random().toString(36).slice(2);
  let souMonitor = false, meuClaim = 0, ultimoBat = 0;
  const dono = () => lerJSON(K_DONO);
  const gravarDono = ts => localStorage.setItem(K_DONO, JSON.stringify({ id: meuId, claim: meuClaim, ts }));
  function assumir() { souMonitor = true; meuClaim = agora(); window.name = NOME_ABA; gravarDono(agora()); ultimoBat = agora(); host.setAttribute('modo', 'monitor'); S.ultimaCarga = 0; ciclo(); }
  function rebaixar() { liberarFrameL(); souMonitor = false; if (window.name === NOME_ABA) window.name = ''; if (pipWin) pipWin.close(); liberarFrame(); host.setAttribute('modo', 'outra'); }
  function verificarDono() { const d = dono(); if (d && d.id !== meuId && d.claim > meuClaim) rebaixar(); }

  // ---------- Interface ----------
  const host = document.createElement('div');
  host.id = 'tm-neomed-host';
  const raiz = host.attachShadow({ mode: 'open' });
  raiz.innerHTML = `
<style>
:host{all:initial;position:fixed;right:12px;bottom:80px;z-index:2147483000;font:13px -apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif;color:#222}
:host([data-pip]){position:static;display:block}
:host([modo=monitor]) .badge, :host([modo=outra]) .box{display:none}
.box{width:230px;zoom:.88;background:#fff;border:1px solid #bbb;border-radius:10px;box-shadow:0 4px 18px rgba(0,0,0,.25);overflow:hidden}
:host(:not([data-pip])) .box{max-height:calc(100vh - 110px);max-height:calc(100dvh - 110px);overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
:host([data-pip]) .box{width:auto;zoom:1;border:0;border-radius:0;box-shadow:none}
.topo{display:flex;align-items:center;justify-content:space-between;padding:6px 10px;background:#fdeef1;border-bottom:1px solid #f2c4cf}
.topo b{font-size:13px;color:#c2185b}.topo button{border:0;background:none;font-size:15px;cursor:pointer;padding:0 4px}
.corpo{padding:8px 10px}
.alerta{padding:6px 8px;border-radius:6px;margin-bottom:6px;font-weight:600;font-size:12px}
.alerta.fila{background:#fde2e1;color:#b3261e}.alerta.falha{background:#fff3cd;color:#7a5300;border:1px solid #e0b100}
.num{text-align:center}.num span{display:block;font-size:12px;color:#555}.num b{display:block;font-size:44px;line-height:1.1;color:#c2185b}
.velho .num b{color:#999;text-decoration:line-through}
.status{font-size:11px;color:#555;text-align:center;margin:4px 0 6px}
.status{font-size:10px!important;opacity:.6}.botoes button{border-radius:8px!important}
.botoes{display:grid;grid-template-columns:1fr 1fr;gap:5px}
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
.laud{text-align:center;font-size:13px;margin:4px 0 2px;padding:3px 6px;border-radius:6px;background:#e8f5ec;color:#145c2e}.laud b{font-size:16px}.laud small{font-size:10px;opacity:.8}
:host([tema=escuro]) .laud{background:#1d3a28;color:#a8e6bd}
.olaud{font-size:12px;margin-top:3px;color:#145c2e}.olaud b{font-size:15px}:host([tema=escuro]) .olaud{color:#a8e6bd}
.lista{text-align:center;font-size:12px;margin:2px 0;padding:3px 6px;border-radius:6px;background:#eef1f8;color:#2b3a67}.lista b{font-size:15px}
:host([tema=escuro]) .lista{background:#262c3d;color:#b9c6ff}
.largo{grid-column:1/-1}.acao{font-size:11px;text-align:center;margin-top:5px;color:#444}:host([tema=escuro]) .acao{color:#bdc1c6}
button.disp-on{background:#6a1b9a!important;color:#fff!important;border-color:#6a1b9a!important}
.dica b{user-select:all}
:host([data-pip][compacto]) .topo,:host([data-pip][compacto]) .corpo{display:none!important}
.mini{display:none;padding:4px 6px;cursor:pointer;user-select:none;font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif}
:host([data-pip][compacto]) .mini{display:block;box-sizing:border-box}
:host([barra]) .mini{display:block}:host([barra]) .corpo,:host([barra]) .topo b{display:none}:host([barra]) .box{width:auto;zoom:1}:host([barra]) .topo{padding:0 4px;justify-content:flex-end}:host([barra]) .topo button{font-size:11px}
.mini .l{display:flex;align-items:center;justify-content:center;gap:9px;padding:2px 0}
.mini .g{font-size:26px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums}
.mini .sm{display:flex;flex-direction:column;font-size:10.5px;line-height:1.25;white-space:nowrap}
.mini .sm b{font-size:12px}.mini .x{font-size:9px;color:#888}
.mini .s{height:1px;background:#ccc;margin:3px 6px}
.mini .velho{color:#999!important;text-decoration:line-through}
.mini.fila{background:#fde2e1}.mini.falha{background:#fff3cd}
.mini .n{color:#c2185b}.mini .li{color:#3949ab}.mini .exp{color:#d93a2b;font-weight:600}
:host([tema=escuro]) .mini .s{background:#3c4043}
:host([tema=escuro]) .mini.fila{background:#4a1c1a}:host([tema=escuro]) .mini.falha{background:#4a3b00}
:host([tema=escuro]) .mini .n{color:#ff5c93}:host([tema=escuro]) .mini .li{color:#9fa8ff}:host([tema=escuro]) .mini .o{filter:brightness(1.45)}
.qr{text-align:center;margin-top:6px}.qr svg{background:#fff;padding:6px;border-radius:6px}.qr div{font-size:11px;margin-top:3px}
[hidden]{display:none!important}
</style>
<div class="box">
  <div class="mini" data-v="mini" data-a="expandir"></div>
  <div class="topo"><b>Monitor Neomed ${(typeof GM_info !== "undefined" && GM_info.script && GM_info.script.version) || "2.28.1"}</b><span><button data-a="tema" title="Modo noturno">🌙</button><button data-a="pip" title="Janela flutuante">⧉</button><button data-a="min" title="Recolher">▾</button></span></div>
  <div class="corpo">
    <div class="alerta" hidden></div>
    <div class="num"><span>Exames aguardando laudo</span><b data-v="n">–</b></div>
    <div class="laud" data-v="laud" hidden></div>
    <div class="lista" data-v="espera" hidden></div>
    <div class="lista" data-v="lista" hidden></div>
    <div class="status" data-v="status"></div>
    <div class="outro" data-v="outro" hidden></div>
    <div class="botoes">
      <button data-a="disp" class="largo"></button>
      <button data-a="alarme"></button>
      <button data-a="silenciar"></button>
    </div>
    <div class="acao" data-v="acao" hidden></div>
    <details><summary>Mais</summary>
      <div class="botoes" style="margin-bottom:8px">
        <button data-a="res1">Reservar 1 agora</button>
        <button data-a="agora">Atualizar agora</button>
        <button data-a="testar">Testar som</button>
        <button data-a="pip2">Janela flutuante</button>
        <button data-a="notif" class="largo">Ativar notificações</button>
        <button data-a="escuro" class="largo">Modo escuro: liga/desliga</button>
      </div>
      <div class="grade">
        <label>Alarme a partir de (exames)</label><input type="number" min="0" data-c="lim">
        <label>Atualizar a cada (s)</label><input type="number" min="10" max="600" data-c="atualizar">
        <label>Repetir alarme a cada (s)</label><input type="number" min="5" max="600" data-c="repetir">
        <label>Silenciar por (min)</label><input type="number" min="1" max="240" data-c="silencio">
        <label>Som a cada exame novo (1=sim, 0=não)</label><input type="number" min="0" max="1" data-c="novo">
        <label>Laudados: ler a cada (min)</label><input type="number" min="5" max="60" data-c="laudosMin">
        <label>Reservar sozinho até (exames na lista)</label><input type="number" min="1" max="200" data-c="maxLista">
        <label>Reserva automática desliga após (horas, 0=nunca)</label><input type="number" min="0" max="24" data-c="dispHoras">
        <label>Lembrar das reservas a cada (min, 0=não)</label><input type="number" min="0" max="720" data-c="lembrarMin">
        <label>A reserva expira após (min, medido: 360)</label><input type="number" min="0" max="1440" data-c="prazoMin">
        <label>Avisar antes de expirar (min, 0=não)</label><input type="number" min="0" max="240" data-c="avisoAntesMin">
        <label>Confirmação do laudo</label><select data-c="autoConfirmar"><option value="1">Confirmar sozinho, menos se parecer crítico</option><option value="0">Sempre eu confirmo</option></select>
        <label>Teclas no laudo</label><select data-c="teclaN"><option value="1">N Normal · D ADRV · A EEAA · V EEVV · S SVE Romhilt · B BRD · E BRE</option><option value="0">Desligadas</option></select>
        <label>Zoom do PDF</label><select data-c="ajustarPdf"><option value="1">Sempre ajustar à janela</option><option value="0">Deixar como vier</option></select>
        <label>Ao abrir exame</label><select data-c="rolarEcg"><option value="1">Rolar até o traçado do ECG</option><option value="0">Não rolar</option></select>
        <label>Clicar em outro modelo</label><select data-c="autoModelo"><option value="1">Já envia o laudo</option><option value="0">Só preenche</option></select>
        <label>Próximo exame (neste aparelho)</label><select data-c="proximoPos"><option value="1">1º da lista (padrão)</option><option value="2">2º</option><option value="3">3º</option><option value="4">4º</option><option value="5">5º</option><option value="99">Último da página</option><option value="999">Último da fila</option></select>
        <label>Enter no painel</label><select data-c="enterComecar"><option value="1">Começar a laudar</option><option value="0">Nada</option></select>
        <label>Clicar em "Normal"</label><select data-c="autoNormal"><option value="1">Já envia o laudo</option><option value="0">Só preenche</option></select>
        <label>Reserva que expirou</label><select data-c="recapturar"><option value="1">Reservar de volta na hora (1 vez por exame)</option><option value="0">Só avisar</option></select>
        <label>Entrar de novo sozinho se deslogar</label><select data-c="relogar"><option value="1">Sim (usa o login que o Chrome preenche)</option><option value="0">Não</option></select>
        <label>Mostrar TeleECG</label><select data-c="outroModo"><option value="1">Só quando estiver aberto (some 2 h depois de fechar)</option><option value="2">Sempre</option><option value="0">Nunca</option></select>
        <label>Avisos no celular</label><select data-c="celular"><option value="0">Nenhum (só widget)</option><option value="1">Só importantes (reserva expirando/perdida)</option><option value="2">Todos (exame novo, reservas, lembretes)</option></select>
        <label>Vibrar no celular se acumular</label><select data-c="vibrar"><option value="10">Sim, a cada 10 min</option><option value="5">Sim, a cada 5 min</option><option value="20">Sim, a cada 20 min</option><option value="0">Não</option></select>
        <label>Tipo de som</label><select data-c="som"><option value="0">Clássico</option><option value="1">8-bit (videogame)</option><option value="2">Aventura (harpa)</option></select>
        <label>Volume</label><input type="range" min="0" max="1" step="0.05" data-c="volume">
      </div>
      <div class="dica">Limite 0 = sem alarme repetido (só o aviso de exame novo).</div>
      <div class="dica" data-v="cel"></div>
      <div class="botoes" style="margin-top:6px"><button data-a="qr">QR code (Android)</button><button data-a="copiar">Copiar tópico</button><button data-a="testcel" class="largo">Testar celular</button></div>
      <div class="qr" data-v="qr" hidden></div>
      <div class="dica" style="margin-top:8px"><b>📱 Widget do iPhone</b> (app gratuito Scriptable): resumo dos dois plantões na tela inicial e na tela bloqueada.</div>
      <div class="dica" data-v="widst"></div>
      <div class="botoes" style="margin-top:6px"><button data-a="widliga" class="largo"></button><button data-a="widcopiar">Copiar script</button><button data-a="widbaixar">Baixar arquivo</button><button data-a="widtopico" class="largo">QR da fila p/ o celular (TeleECG)</button></div>
    </details>
  </div>
</div>
<div class="badge"><span data-v="badge">Monitor Neomed ativo em outra aba.</span><button data-a="assumir">Usar esta aba</button></div>`;
  const $ = s => raiz.querySelector(s);
  document.body.appendChild(host);
  // ---------- Arrastar o monitor pela barra do título (duplo clique na barra = volta ao canto) ----------
  (function arrastar() {
    const K = 'neomedMon2.pos', st = document.createElement('style');
    (document.head || document.documentElement).appendChild(st);
    const ler = () => { try { return JSON.parse(localStorage.getItem(K)); } catch { return null; } };
    const aplicar = p => {
      if (!p) { st.textContent = ''; return; }
      const x = Math.round(Math.min(Math.max(0, p.x), innerWidth - 80)), y = Math.round(Math.min(Math.max(0, p.y), innerHeight - 34));
      st.textContent = '#tm-neomed-host{left:' + x + 'px!important;top:' + y + 'px!important;right:auto!important;bottom:auto!important}';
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
    audio();
    if (a === 'alarme') { cfg.alarme = !cfg.alarme; salvarCfg(); S.ultimoSom = 0; }
    if (a === 'silenciar') S.silencioAte = S.silencioAte > agora() ? 0 : agora() + cfg.silencio * 60000;
    if (a === 'testar') { tocar('novo'); setTimeout(() => tocar('fila'), 1000); setTimeout(() => tocar('falha'), 2300); }
    if (a === 'agora') { S.sessao = null; S.apiFalhas = 0; if (apiPronta()) { S.ultimaCarga = 0; S.ultimaLista = 0; } else recarregar(); }
    if (a === 'pip' || a === 'pip2') pipWin ? pipWin.close() : abrirPip();
    if (a === 'escuro') { localStorage.setItem('neomedMon2.escuro', localStorage.getItem('neomedMon2.escuro') === '0' ? '1' : '0'); window.__tmEscuro && window.__tmEscuro(); }
    if (a === 'notif' && 'Notification' in window) Notification.requestPermission().then(() => atualizarTela());
    if (a === 'min') { if (pipWin) { cfg.compacto = true; salvarCfg(); atualizarTela(); ajustarPip(); } else { cfg.min = !cfg.min; salvarCfg(); } }
    if (a === 'expandir' && !pipWin) { cfg.min = false; salvarCfg(); atualizarTela(); return; }
    if (a === 'expandir') { cfg.compacto = false; salvarCfg(); atualizarTela(); ajustarPip(); }
    if (a === 'tema') { cfg.escuro = !cfg.escuro; salvarCfg(); aplicarTema(); }
    if (a === 'assumir') assumir();
    if (a === 'disp' && !disponivelAtivo() && !S.modoApi) { S.ultimaAcao = '⚠️ Não liguei: a leitura direta da Neomed não está funcionando' + (S.erro ? ' (' + S.erro + ')' : '') + '. Recarregue a página do painel da Neomed e tente de novo.'; }
    else if (a === 'disp') { definirDisp(disponivelAtivo() ? 0 : (+cfg.dispHoras > 0 ? agora() + cfg.dispHoras * 3600000 : SEM_FIM)); S.ultimaAcao = disponivelAtivo() ? '🤖 Reserva automática LIGADA' : '🤖 Reserva automática desligada'; S.tentados.clear(); if (disponivelAtivo()) { S.ultimaLista = 0; S.ultimaCarga = 0; } }
    if (a === 'res1') { if (!S.modoApi) S.ultimaAcao = '⚠️ Reservar pelo monitor precisa da leitura direta. Recarregue a página do painel da Neomed.'; else if (S.disponiveis[0]) reservar([S.disponiveis[0]], 'manual'); else S.ultimaAcao = 'Nenhum exame disponível agora.'; }
    if (a === 'qr' || a === 'copiar') {
      const tp = S.ntfy && /^[\w-]{1,64}$/.test(S.ntfy.topico) ? S.ntfy.topico : null;
      if (!tp) alert('Instale/atualize o script "Ponte Monitores Plantão" (1.3 ou mais nova) e recarregue esta página.');
      else if (a === 'copiar') {
        const bt = $('[data-a=copiar]');
        navigator.clipboard.writeText(tp).then(() => { bt.textContent = 'Copiado ✓'; setTimeout(() => bt.textContent = 'Copiar tópico', 2500); }, () => prompt('Copie o tópico:', tp));
      } else {
        const box = $('[data-v=qr]');
        if (!box.hidden) box.hidden = true;
        else {
          const q = qrcode(0, 'M'); q.addData('ntfy://ntfy.sh/' + tp + '?display=Plantao'); q.make();
          const n = q.getModuleCount(), NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
          let d = ''; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + c + ' ' + r + 'h1v1h-1z';
          svg.setAttribute('viewBox', '0 0 ' + n + ' ' + n); svg.setAttribute('width', '180'); svg.setAttribute('height', '180'); svg.setAttribute('shape-rendering', 'crispEdges');
          p.setAttribute('d', d); p.setAttribute('fill', '#000'); svg.append(p);
          const leg = document.createElement('div'); leg.textContent = 'Android: aponte a câmera do celular (app ntfy instalado) e toque no link.';
          box.textContent = ''; box.append(svg, leg); box.hidden = false;
        }
      }
    }
    if (a === 'widliga' || a === 'widcopiar' || a === 'widbaixar' || a === 'widtopico') {
      const te = S.ntfy && /^[\w-]{6,64}$/.test(S.ntfy.estado || '') ? S.ntfy.estado : null, ativo = !!(S.ntfy && S.ntfy.widget && S.ntfy.widget.ativo);
      if (!te) S.ultimaAcao = '⚠️ Atualize o script "Ponte Monitores Plantão" para a versão 1.4 e recarregue esta página.';
      else {
        const ligar = a === 'widliga' ? !ativo : true;
        window.postMessage({ __plantao: 'widget', site: 'neomed', ativo: ligar }, location.origin);
        if (S.ntfy.widget) S.ntfy.widget.ativo = ligar;
        S.ultimaAcao = ligar ? '📱 Widget ligado: o Mac envia o resumo para o iPhone.' : '📱 Widget desligado: o Mac parou de enviar o resumo.';
        const sc = scriptWidget(te);
        if (a === 'widtopico') {   // QR: a câmera do iPhone abre o TeleECG no Safari já com a fila ligada
          const box = $('[data-v=qr]');
          const q = qrcode(0, 'M'); q.addData('https://telessaude.hc.ufmg.br/teleecg/teleDiagnostico/GestaoEspecialista.xhtml#tmfila=' + te); q.make();
          const n = q.getModuleCount(), NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), pa = document.createElementNS(NS, 'path');
          let d = ''; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + c + ' ' + r + 'h1v1h-1z';
          svg.setAttribute('viewBox', '0 0 ' + n + ' ' + n); svg.setAttribute('width', '190'); svg.setAttribute('height', '190'); svg.setAttribute('shape-rendering', 'crispEdges');
          pa.setAttribute('d', d); pa.setAttribute('fill', '#000'); svg.append(pa);
          const leg = document.createElement('div'); leg.textContent = 'iPhone: aponte a Câmera e toque no link (abre no Safari). Pronto: a faixa da fila aparece no laudo.';
          box.textContent = ''; box.append(svg, leg); box.hidden = false;
          S.ultimaAcao = '📱 QR da fila na tela: aponte a câmera do iPhone.';
          atualizarTela(); return;
        }
        if (a === 'widcopiar') {
          const bt = $('[data-a=widcopiar]');
          navigator.clipboard.writeText(sc).then(() => { bt.textContent = 'Copiado ✓'; setTimeout(() => bt.textContent = 'Copiar script', 2500); S.ultimaAcao = '📱 Script copiado. No iPhone: Scriptable › + › colar.'; },
            () => { S.ultimaAcao = '⚠️ Não consegui copiar. Use "Baixar arquivo".'; });
        }
        if (a === 'widbaixar') {
          const link = document.createElement('a');
          link.href = URL.createObjectURL(new Blob([sc], { type: 'text/javascript' })); link.download = 'Plantao.js';
          document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 5000);
          S.ultimaAcao = '📱 Arquivo Plantao.js baixado. Mova-o para iCloud Drive › Scriptable.';
        }
      }
    }
    if (a === 'testcel') push('🔔 Teste do Monitor Neomed', 'Se você recebeu isto, o celular está pronto.', 4, [], ['iphone']);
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
      $('[data-v=badge]').textContent = d && agora() - d.ts < 120000 ? 'Monitor Neomed ativo em outra aba.' : 'Nenhuma aba está monitorando a Neomed.';
      return;
    }
    const t = agora();
    $('.box').classList.toggle('velho', S.tipo === 'falha');
    $('.corpo').hidden = !!cfg.min && !pipWin;
    $('[data-v=n]').textContent = S.n ?? '–';
    const lv = $('[data-v=laud]'); lv.textContent = '';
    if (S.laud !== null) {
      const b = document.createElement('b'), sm = document.createElement('small'); b.textContent = S.laud;
      sm.textContent = ' (às ' + hora(S.laudEm).slice(0, 5) + (S.laudErro ? ', último válido' : '') + ')';
      lv.append('✅ Laudados hoje: ', b, sm); lv.hidden = false;
    } else if (S.laudErro === 'filtro') { lv.textContent = 'Laudados hoje: o relatório não abriu com Status "Laudado" e data de hoje'; lv.hidden = false; }
    else lv.hidden = true;
    const ev = $('[data-v=espera]'); ev.hidden = !(S.esperaDesde && S.n && !S.tipo?.startsWith?.('falha'));
    if (!ev.hidden) { ev.textContent = ''; const b = document.createElement('b'); b.textContent = fmtEspera(t - S.esperaDesde); ev.append('⏱ Mais antigo esperando há ', b); }
    const li = $('[data-v=lista]'); li.textContent = '';
    if (S.lista !== null) {
      const reg = lerJSON(K_RESERVAS) || {}; let velho = null, nDesc = 0, ultDesc = 0;
      for (const e of S.lista) {
        const r = reg[e.id]; if (!r) continue;
        if (r.exato) { if (!velho || r.desde < velho.desde) velho = r; }
        else { nDesc++; ultDesc = Math.max(ultDesc, r.desde); }
      }
      const b = document.createElement('b'); b.textContent = S.listaTotal ?? S.lista.length;
      li.append('📋 Sua lista: ', b);
      if (velho) {
        const fx = faltaExpirar(velho, t);
        if (fx !== null) { const x = document.createElement('b'); x.textContent = fx > 0 ? hhmm(velho.desde + cfg.prazoMin * 60000) + ' (em ' + fmtFalta(fx) + ')' : 'agora'; if (fx <= cfg.avisoAntesMin * 60000) x.style.color = '#d93a2b'; li.append(' · ⏳ próxima expira ', x); }
      }
      if (false && nDesc) li.append(document.createElement('br'), '❔ ' + nDesc + ' sem horário de reserva conhecido (já estava' + (nDesc > 1 ? 'm' : '') + ' na lista antes do monitor)' + (cfg.prazoMin > 0 ? ': expira' + (nDesc > 1 ? 'm' : '') + ' até ' + hhmm(ultDesc + cfg.prazoMin * 60000) : ''));
      li.hidden = false;
    } else if (S.modoApi && !localStorage.getItem(K_VARS_LISTA)) { li.textContent = '📋 Clique uma vez na aba "Sua lista" da Neomed para eu acompanhar suas reservas.'; li.hidden = false; }
    else li.hidden = true;
    const bd = $('[data-a=disp]');
    bd.textContent = disponivelAtivo() ? '🤖 LIGADA' + (S.dispAte >= SEM_FIM ? '' : ' até ' + hora(S.dispAte).slice(0, 5)) + ' (máx. ' + cfg.maxLista + ') · desligar' : '🤖 Reserva automática: DESLIGADA (clique para ligar)';
    bd.className = 'largo' + (disponivelAtivo() ? ' disp-on' : '');
    bd.disabled = false; $('[data-a=res1]').disabled = false;
    if (disponivelAtivo() && S.lista === null) bd.textContent += ' (esperando "Sua lista")';
    else if (disponivelAtivo() && (S.listaTotal ?? S.lista.length) >= cfg.maxLista) bd.textContent = '🤖 LIGADA · lista cheia (' + (S.listaTotal ?? S.lista.length) + '/' + cfg.maxLista + ') · desligar';
    const ac = $('[data-v=acao]'); ac.hidden = !S.ultimaAcao; ac.textContent = S.ultimaAcao;
    const cel = $('[data-v=cel]'); cel.textContent = '';
    if (!S.ntfy || agora() - S.ntfy.em > 20000) cel.textContent = 'Celular: instale/atualize o script "Ponte Monitores Plantão" (1.3 ou mais nova).';
    else { const b = document.createElement('b'); b.textContent = S.ntfy.topico; cel.append('Celular: no app ntfy, toque em + e assine o tópico ', b, S.ntfy.ok === false ? ' · ⚠️ sem conexão com o ntfy' : ' · ✅ conectado');
      const c = S.ntfy.cota;
      if (c) {
        const x = document.createElement('div'), fim = c.zera ? hora(c.zera).slice(0, 5) : '?'; x.style.marginTop = '3px';
        x.textContent = c.bloq ? '⛔ Limite diário do ntfy grátis atingido: widget e avisos voltam por volta de ' + fim + '. (O limite vale para a rede toda: se outros aparelhos da mesma internet usam ntfy, somam junto.)'
          : '📨 ntfy: cabem mais ' + (c.resta ?? '?') + ' de ' + c.max + ' mensagens (a cota é de 24 h e vai renovando) · enviadas nas últimas 24 h: ' + c.n + ', das quais ' + (S.ntfy.widget ? S.ntfy.widget.hoje : 0) + ' do widget';
        if (c.bloq || (c.resta !== null && c.resta < 40)) x.style.color = '#d93a2b';
        cel.append(x);
      } }
    const wst = $('[data-v=widst]'), wid = S.ntfy && S.ntfy.widget, wbt = $('[data-a=widliga]');
    if (!S.ntfy || !S.ntfy.estado) { wst.textContent = 'Precisa da Ponte 1.4.'; wbt.textContent = 'Ligar widget do iPhone'; }
    else {
      wbt.textContent = wid && wid.ativo ? '📱 Widget LIGADO · desligar' : 'Ligar widget do iPhone';
      wst.textContent = wid && wid.ativo ? 'Último resumo enviado ' + (wid.ult ? 'às ' + hora(wid.ult).slice(0, 5) : '(ainda nenhum)') + ' · hoje: ' + (wid.hoje || 0) + ' envios. Vai quando algo muda, no ritmo que a cota diária do ntfy permite (a cada 3-15 min), e pelo menos a cada 35 min. O iPhone redesenha o widget quando quer (em geral a cada 15-60 min); tocar nele abre os números atuais.' : 'Desligado: o Mac não envia resumo.';
    }
    const al = $('.alerta'); al.hidden = !S.tipo; al.className = 'alerta ' + (S.tipo || ''); al.textContent = (S.tipo === 'fila' ? '🔔 ' : '⚠️ ') + S.msg;
    let st = S.atualizadoEm ? 'Lido às ' + hora(S.atualizadoEm) + ' (há ' + dur(t - S.atualizadoEm) + ')' : 'Aguardando primeira leitura';
    st += S.carregando ? ' · atualizando…' : ' · próxima em ' + dur(Math.max(0, cfg.atualizar * 1000 - (t - S.ultimaCarga)));
    if (S.modoApi) st += ' · leitura direta'; else if (S.erro) st += ' · ' + S.erro; else if (S.bloqueado) st += ' · modo recarregar aba';
    if (S.silencioAte > t) st += ' · silenciado até ' + hora(S.silencioAte).slice(0, 5);
    if (!ctx || ctx.state !== 'running') st += ' · clique no painel para liberar o som';
    $('[data-v=status]').textContent = st;
    const ba = $('[data-a=alarme]'); ba.textContent = cfg.alarme ? 'Alarme LIGADO' : 'Alarme DESLIGADO'; ba.className = cfg.alarme ? 'ligado' : 'desligado';
    $('[data-a=silenciar]').textContent = S.silencioAte > t ? 'Reativar som' : 'Silenciar ' + cfg.silencio + ' min';
    $('[data-a=notif]').hidden = !('Notification' in window) || Notification.permission === 'granted';
    $('[data-a=pip2]').textContent = pipWin ? 'Voltar para a página' : 'Janela flutuante';
    telaOutro();
    telaMini();
    if (pipWin && cfg.compacto) { const h = Math.ceil($('[data-v=mini]').getBoundingClientRect().height); if (h && Math.abs(h - (S.altMini || 0)) > 2) { S.altMini = h; ajustarPip(); } }
  }

  // ---------- Janela flutuante ----------

  // ---------- Modo compacto da janela flutuante: só números e cores (clique para ver tudo) ----------
  function telaMini() {
    const m = $('[data-v=mini]');
    host.toggleAttribute('compacto', !!cfg.compacto);
    const barra = !pipWin && !!cfg.min; host.toggleAttribute('barra', barra);
    if (!barra && (!pipWin || !cfg.compacto)) return;
    const t = agora();
    m.textContent = ''; m.className = 'mini ' + (S.tipo || '');
    m.title = 'Clique para ver o monitor completo';
    // Uma linha por plantão: números grandes à esquerda, detalhes pequenos à direita.
    const linha = (grandes, pequenos) => {
      const l = document.createElement('div'); l.className = 'l';
      for (const [v, cls, cor, vel] of grandes) { const b = document.createElement('b'); b.className = 'g ' + (cls || '') + (vel ? ' velho' : ''); b.textContent = v ?? '–'; if (cor) b.style.color = cor; l.append(b); }
      const sm = document.createElement('div'); sm.className = 'sm';
      for (const [txt, v, cls] of pequenos) { if (txt === null) continue; const d = document.createElement('div'); d.className = cls || ''; if (v !== undefined) { const b = document.createElement('b'); b.textContent = v; d.append(txt, b); } else d.textContent = txt; sm.append(d); }
      if (sm.childNodes.length) l.append(sm);
      m.append(l);
    };
    linha([[S.n, 'n', null, S.tipo === 'falha']], [
      [S.lista ? '📋 ' : null, S.lista && (S.listaTotal ?? S.lista.length) + ((r => { if (!r || !r.exato) return ''; const fx = faltaExpirar(r, t); return fx === null ? ' · ' + fmtEspera(t - r.desde) : ' · ⏳' + (fx > 0 ? fmtFalta(fx) : 'agora'); })(reservaMaisAntiga())), 'li'],
      ...((r => { const fx = r && r.exato ? faltaExpirar(r, t) : null; return fx === null || !S.lista || !S.lista.length || fx > Math.max(60, cfg.avisoAntesMin) * 60000 ? [] : [['⌛ ', (fx > 0 ? (r.exato ? '' : '≤') + fmtFalta(fx) : 'já'), fx <= cfg.avisoAntesMin * 60000 ? 'exp' : '']]; })(reservaMaisAntiga())),
      [S.laud !== null ? '✅ ' : null, S.laud],
      [S.esperaDesde ? '⏱ ' : null, S.esperaDesde && fmtEspera(t - S.esperaDesde)],
      [S.sessao ? '⚠️ sessão' : (S.atualizadoEm ? 'há ' + dur(t - S.atualizadoEm) : '') + (disponivelAtivo() ? ' · 🤖' : ''), undefined, 'x']]);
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
  function fmtEspera(ms) {
    const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), mi = Math.floor(s % 3600 / 60), se = s % 60;
    return h ? h + 'h' + String(mi).padStart(2, '0') : mi + ':' + String(se).padStart(2, '0');
  }
  function ajustarPip() {
    if (!pipWin) return;
    try {
      const alvo = cfg.compacto ? $('[data-v=mini]') : $('.box');
      const borda = Math.max(0, pipWin.outerHeight - pipWin.innerHeight);
      pipWin.resizeTo(cfg.compacto ? 240 : 300, Math.ceil(alvo.getBoundingClientRect().height) + borda + 6);
    } catch { }
  }
  let pipWin = null, saindo = false;
  async function abrirPip() {
    if (!('documentPictureInPicture' in window)) { alert('Este Chrome não oferece a janela flutuante. Atualize o Chrome.'); return; }
    if (pipWin) return;
    try { pipWin = await window.documentPictureInPicture.requestWindow(cfg.compacto ? { width: 240, height: 150 } : { width: 300, height: 640 }); } catch (e) { console.warn('[Monitor Neomed] PiP:', e); return; }
    pipWin.document.title = 'Neomed';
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
  document.addEventListener('pointerdown', () => { audio(); if (souMonitor && !pipWin && localStorage.getItem(K_PIP) === '1' && !S.bloqueado) abrirPip(); }, true);
  document.addEventListener('keydown', e => { if (e.isTrusted && souMonitor && !pipWin && localStorage.getItem(K_PIP) === '1' && !S.bloqueado) abrirPip(); }, true);

  // ---------- Relógio (Worker: não é desacelerado em segundo plano) ----------
  function ciclo() {
    if (souMonitor) {
      verificarDono();
      if (!souMonitor) { atualizarTela(); return; }
      const t = agora();
      if (t - ultimoBat > 5000) { gravarDono(t); ultimoBat = t; }
      window.postMessage({ __plantao: 'tick', site: 'neomed' }, location.origin);
      if (apiPronta() && !S.carregando) {
        if (!S.apiOcupado && t - S.ultimaCarga >= (S.sessao ? 60000 : S.modoApi ? cfg.atualizar * 1000 : 0)) atualizarApi();
        if (!S.listaOcupada && !S.sessao && t - S.ultimaLista >= (disponivelAtivo() && (S.listaTotal || 0) <= 100 ? 15000 : 30000)) atualizarLista();
        else if ((disponivelAtivo() || (cfg.recapturar !== 0 && (S.listaTotal ?? 0) > 0)) && !S.contando && !S.listaOcupada && !S.sessao && t - S.ultimaContagem >= 4000) contarLista();
      } else {
        if (S.carregando && frame && !S.bloqueado) acompanharCarga();
        if (!S.carregando && !S.sessao && t - S.ultimaCarga >= cfg.atualizar * 1000) recarregar();
      }
      if (disponivelAtivo() === false && S.dispAte) { definirDisp(0); push('🤖 Modo Disponível desligado', 'O tempo configurado acabou. Ligue de novo no monitor se ainda estiver laudando.', 3, [], ['robot']); }
      if (S.carregandoL) acompanharLaudos();
      else if (!S.carregando && !S.sessao && !S.bloqueado && t - S.ultimaLaud >= cfg.laudosMin * 60000 && t - S.inicio > 8000) carregarLaudos();
      avaliar();
      publicar();
    }
    atualizarTela();
  }
  (function relogio() {
    try {
      const w = new Worker(URL.createObjectURL(new Blob(['setInterval(function(){postMessage(0)},1000)'], { type: 'text/javascript' })));
      let caiu = false;
      w.onmessage = ciclo; w.onerror = () => { if (!caiu) { caiu = true; setInterval(ciclo, 1000); } };
      return;
    } catch { }
    setInterval(ciclo, 1000);
  })();
  addEventListener('storage', ev => { if (ev.key === K_DONO) ciclo(); if (ev.key === K_CFG) { Object.assign(cfg, lerJSON(K_CFG) || {}); raiz.querySelectorAll('[data-c]').forEach(i => i.value = cfg[i.dataset.c]); aplicarTema(); } });

  aplicarTema();
  // ---------- Início ----------
  const d0 = dono();
  if (window.name === NOME_ABA || !d0 || agora() - d0.ts > 120000) {
    // No modo reserva, a própria aba (recarregada) já é a leitura mais recente.
    if (location.pathname === PAINEL_PATH) {
      const ini = agora(), ant = sessionStorage.getItem(K_ULT);
      const tentar = setInterval(() => {
        const r = lerDoc(document);
        if (r.estado === 'ok') { clearInterval(tentar); if (ant !== null) S.n = +ant; aceitar(r.n); }
        if (agora() - ini > 30000) clearInterval(tentar);
      }, 1000);
    }
    assumir();
  } else { host.setAttribute('modo', 'outra'); atualizarTela(); }
  }
})();
