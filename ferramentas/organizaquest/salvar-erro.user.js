// ==UserScript==
// @name         OrganizaQuest – Gravar erro no meu painel
// @namespace    matheusmirandaeng.com.br
// @version      1.2.0
// @description  Errou uma questão no OrganizaQuest, no Flux ou no TEC Concursos? Ou acertou no chute? Um clique grava enunciado, alternativas, gabarito e sua resposta no Caderno de Erros.
// @match        https://www.organizaquest.com.br/*
// @match        https://organizaquest.com.br/*
// @match        https://www.organizaflux.com.br/*
// @match        https://organizaflux.com.br/*
// @match        https://www.tecconcursos.com.br/*
// @match        https://matheusmirandaeng.com.br/estudos*
// @match        https://*.matheusmirandaeng.pages.dev/estudos*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/matheusdmsantos/sitepessoal/main/ferramentas/organizaquest/salvar-erro.user.js
// @downloadURL  https://raw.githubusercontent.com/matheusdmsantos/sitepessoal/main/ferramentas/organizaquest/salvar-erro.user.js
// ==/UserScript==

/* Uso pessoal. Só lê a questão que está na tela, quando o botão é clicado; não responde questões,
 * não navega sozinho e não guarda senha.
 *
 * Caminho: a questão vai para uma fila no Tampermonkey (erro:<id>), que as duas pontas enxergam.
 * Com o Painel de Estudos aberto (e com login), esta mesma extensão, rodando lá, entrega cada item por
 * postMessage ao js/estudos.erros.js, que grava e confirma; só então o item sai da fila. Com o painel
 * fechado, nada se perde: entra quando ele for aberto.
 *
 * A tela do Quest e a do Flux têm a mesma estrutura: cada alternativa é um <button> com um
 * <span data-discarded>, depois o círculo (letra, ✓ ou ✕) e o texto. Se o site mudar, ajuste resumoDe().
 *
 * No TEC, a leitura parte do texto "Você selecionou: X, alternativa incorreta" (lerTec()). Gabarito que não
 * aparece na tela é perguntado no popup.
 *
 * O botão 📌 fica sempre na tela (arraste para mudar de lugar). Errou: abre o popup. Acertou: vira "Acertei no
 * chute", que grava para revisar sem contar como erro. Antes de responder, avisa que falta a resposta. Menu do Tampermonkey > "Copiar diagnóstico" copia o esqueleto da tela.
 */
(function () {
  'use strict';
  const FILA = 'erro:';
  const pagina = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const naFila = () => GM_listValues().filter(k => k.startsWith(FILA));

  if (/matheusmirandaeng/.test(location.hostname) || pagina.__testePainel) painel();
  else questoes();

  /* ================= No Painel de Estudos: entrega a fila ================= */
  function painel() {
    let pronto = false;
    const entregar = () => {
      if (!pronto) return;
      naFila().forEach(k => { const item = GM_getValue(k); if (item) pagina.postMessage({ tipo: item.acerto ? 'questao-rever' : item.origem === 'tec' ? 'erro-externo' : 'organiza-erro', item: JSON.parse(JSON.stringify(item)) }, location.origin); });
    };
    window.addEventListener('message', ev => {
      if (ev.origin !== location.origin || !ev.data) return;
      if (ev.data.tipo === 'organiza-erro-pronto') { pronto = true; entregar(); }
      if (ev.data.tipo === 'organiza-erro-ok') {
        const k = FILA + ev.data.id, item = GM_getValue(k);
        // Mudou depois da entrega (motivo ou regra)? Fica na fila e vai de novo
        if (item && item.rev === ev.data.rev) GM_deleteValue(k);
      }
    });
    GM_addValueChangeListener('aviso', entregar);
    pagina.postMessage({ tipo: 'organiza-erro-oi' }, location.origin);
  }

  /* ================= No OrganizaQuest / Flux / TEC ================= */
  function questoes() {
    const NO_TEC = /(^|\.)tecconcursos\.com\.br$/.test(location.hostname) || !!pagina.__testeTec;
    const MOTIVOS = [['conteudo', '📖 Não sabia'], ['esqueci', '🧠 Esqueci'], ['leitura', '👀 Li errado'],
      ['pegadinha', '⚖️ Pegadinha'], ['pressa', '⏱ Pressa/chute'], ['gabarito', '❓ Gabarito discutível']];
    const CONFIANCAS = [['chute', '🎲 Chutei'], ['duvida', '🤔 Fiquei na dúvida'], ['', '📌 Só quero rever']];
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const texto = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
    const CERTO = 'M20 6 9 17l-5-5';   // desenho do ✓ na alternativa certa

    const alternativasDe = raiz => [...raiz.querySelectorAll('button')].filter(b => b.querySelector(':scope > [data-discarded]'));

    // Cartão da questão respondida que está na tela (null se não há, ou se ainda não foi respondida)
    function cartaoRespondido() {
      const visto = new Set();
      for (const b of alternativasDe(document)) {
        const lista = b.parentElement;
        if (visto.has(lista)) continue;
        visto.add(lista);
        if (!lista.offsetParent) continue;
        let c = lista;
        while (c && c !== document.body && !c.querySelector('span.font-mono')) c = c.parentElement;
        if (!c || c === document.body) c = lista.parentElement;
        const fim = [...c.querySelectorAll('span')].map(s => /^Você (errou|acertou)[.!]?$/.exec(texto(s))).find(Boolean);
        if (fim) return { cartao: c, lista, acertou: fim[1] === 'acertou' };
      }
      return null;
    }

    function resumoDe({ cartao, lista, acertou }) {
      const ops = alternativasDe(lista).map((b, i, todas) => {
        const circulo = b.querySelector(':scope > [data-discarded]').nextElementSibling;
        const corpo = circulo && circulo.nextElementSibling;
        const svg = circulo && circulo.querySelector('svg');
        const t = texto(corpo);
        const ce = todas.length === 2 && /^(certo|errado)$/i.test(t);
        return { letra: ce ? t[0].toUpperCase() : 'ABCDE'[i], corpo, ce,
          certa: !!svg && [...svg.querySelectorAll('path')].some(p => p.getAttribute('d') === CERTO), marcada: !!svg };
      });
      const certa = ops.find(o => o.certa), marcada = ops.find(o => o.marcada && !o.certa);
      // Linha de dados: os dois primeiros itens com ícone são a disciplina e o assunto
      const enunciado = lista.previousElementSibling;
      let passagem = enunciado && enunciado.previousElementSibling;
      if (!passagem || !/^\s*Texto Associado/i.test(passagem.textContent)) passagem = null;
      const linha = (passagem || enunciado || lista).previousElementSibling;
      const dados = linha ? [...linha.children].filter(x => x.tagName === 'SPAN' && x.querySelector('svg')).map(texto) : [];
      return { codigo: texto(cartao.querySelector('span.font-mono')), disciplina: dados[0] || '', assunto: dados[1] || '',
        tipo: ops.length && ops.every(o => o.ce) ? 'ce' : 'me', gabarito: certa && certa.letra, resposta: (acertou ? certa && certa.letra : marcada && marcada.letra) || null, acertou,
        ops, enunciado, passagem };
    }

    /* ---------- TEC Concursos ---------- */
    const visivel = el => !!(el && el.getClientRects().length);
    const VALOR = '\\s*:?\\s*(?:a\\s+|é\\s+)?(?:letra|alternativa|op[cç][aã]o)?\\s*[:"“]?\\s*(certo|errado|[a-e])(?![\\wÀ-ú])';
    const RESULTADO = new RegExp('voc[êe]\\s+(?:selecionou|marcou|respondeu)' + VALOR, 'i');
    const GABARITO = new RegExp('(?:gabarito(?:\\s+oficial)?|(?:resposta|alternativa|op[cç][aã]o)\\s+(?:correta|certa))' + VALOR, 'i');
    const ENUNCIADO = '[class*="questao-enunciado"]';

    // Menor elemento visível com "Você selecionou: X …"
    function resultadosTec() {
      const nos = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), els = [];
      for (let n; (n = nos.nextNode());) {
        if (!/voc[êe]\s+(selecionou|marcou|respondeu)/i.test(n.data)) continue;
        let el = n.parentElement;
        for (let i = 0; i < 3 && el && !(RESULTADO.test(texto(el)) && /incorret|corret|errou|acertou/i.test(texto(el))); i++) el = el.parentElement;
        const t = el ? texto(el) : '';
        if (el && el !== document.body && visivel(el) && t.length < 400 && !el.closest('[class*="comentario"]') && RESULTADO.test(t) && /incorret|corret|errou|acertou/i.test(t)) els.push(el);
      }
      return els;
    }

    function lerTec() {
      // Com várias questões na página, vale a mais perto do meio da tela
      const meio = innerHeight / 2, dist = el => { const b = el.getBoundingClientRect(); return Math.abs((b.top + b.bottom) / 2 - meio); };
      const res = resultadosTec().sort((a, b) => dist(a) - dist(b))[0];
      if (!res) return null;
      let raiz = res;
      // Resultado dentro do próprio enunciado: parte do bloco de fora
      for (let e; (e = raiz.closest(ENUNCIADO));) raiz = e.parentElement;
      while (raiz.parentElement && raiz !== document.body && !raiz.querySelector(ENUNCIADO)) raiz = raiz.parentElement;
      // Só os blocos de fora: o enunciado e, se vierem separadas, as alternativas (nunca os comentários)
      const blocos = [...raiz.querySelectorAll(ENUNCIADO)].filter(el => visivel(el) && !el.parentElement.closest(ENUNCIADO) && !el.closest('[class*="comentario"]'));
      const enunciado = blocos.find(b => texto(b).length > 10) || null;
      const tudo = blocos.map(texto).join(' ');
      const t = texto(res);
      const curto = v => (/^certo$/i.test(v) ? 'C' : /^errado$/i.test(v) ? 'E' : v.toUpperCase());
      const marcou = RESULTADO.exec(t)[1];
      const opcoes = [...raiz.querySelectorAll('[class*="alternativa"], label, li')].filter(visivel).map(texto);
      const ce = /^(certo|errado)$/i.test(marcou) || (/^[ce]$/i.test(marcou) && opcoes.some(o => /^(\W*c\W+)?certo$/i.test(o)) && opcoes.some(o => /^(\W*e\W+)?errado$/i.test(o)));
      const resposta = curto(marcou), acertou = !/incorret|errou/i.test(t);
      // Gabarito só na linha do resultado ou logo ao lado: o comentário do professor pode trazer outro
      const vizinho = res.parentElement && texto(res.parentElement).length < 500 ? texto(res.parentElement) : '';
      const g = GABARITO.exec(t.replace(RESULTADO, ' ')) || GABARITO.exec(vizinho.replace(RESULTADO, ' '));
      let gabarito = g ? curto(g[1]) : null;
      if (acertou) gabarito = resposta;
      else if (ce) gabarito = resposta === 'C' ? 'E' : 'C';     // errou: só sobra a outra
      else if (gabarito === resposta) gabarito = null;
      // Número: link da questão ou "#1234567", subindo a partir da questão
      let codigo = (location.pathname.match(/^\/questoes\/(\d{3,})/) || [])[1] || '';
      let topo = raiz;
      for (let c = raiz; !codigo && c; c = c.parentElement) {
        const a = [...c.querySelectorAll('a[href*="/questoes/"]')].map(x => (x.getAttribute('href').match(/\/questoes\/(\d{3,})/) || [])[1]).find(Boolean);
        codigo = a || (texto(c).match(/#\s?(\d{5,})/) || [])[1] || '';
        topo = c;
      }
      const campo = nome => {
        for (let c = raiz; c; c = c.parentElement) {
          const el = [...c.querySelectorAll(`[class*="${nome}"]`)].find(x => visivel(x) && !x.closest(ENUNCIADO) && texto(x).length > 2 && texto(x).length < 200);
          if (el) return texto(el.querySelector('a') || el).replace(/^(mat[ée]ria|assunto)\s*:?\s*/i, '');
          if (c === topo) break;
        }
        return '';
      };
      return { tec: true, codigo, disciplina: campo('materia'), assunto: campo('assunto'), tipo: ce ? 'ce' : 'me', gabarito, resposta, acertou,
        enunciado, blocos, res, chave: `${codigo}|${tudo.slice(0, 80)}`, raiz };
    }

    async function montarTec(q) {
      let html = '';
      for (const b of q.blocos) {
        const c = b.cloneNode(true);
        const orig = [...b.querySelectorAll('*')], copia = [...c.querySelectorAll('*')];
        const tirar = [];
        orig.forEach((el, i) => {
          const t = texto(el);
          if (el === q.res || /^(script|style|input|select|textarea)$/i.test(el.tagName) || /(^|\s)(ng-hide)(\s|$)/.test(el.className) ||
            (t.length < 400 && (RESULTADO.test(t) || /^gabarito\s*:/i.test(t)))) tirar.push(copia[i]);
        });
        tirar.forEach(x => x.remove());
        // Letra e texto da alternativa na mesma linha
        c.querySelectorAll('li').forEach(li => { const d = document.createElement('div'); d.append(...li.childNodes); li.replaceWith(d); });
        html += `<div>${await htmlDe(c)}</div>`;
      }
      return html;
    }

    // Esqueleto da tela (marcas, classes e o começo de cada texto) para ajustar a leitura
    function diagnostico() {
      const linhas = [`TEC ${location.pathname.replace(/\d{4,}/g, 'N')} v1.2.0`];
      const q = lerTec();
      const base = (q && q.raiz) || document.querySelector(ENUNCIADO)?.parentElement?.parentElement || document.body;
      const andar = (el, n) => {
        if (linhas.length > 350 || /^(SCRIPT|STYLE|SVG|NAV|HEADER|FOOTER|IFRAME)$/i.test(el.tagName) || el === host) return;
        const proprio = [...el.childNodes].filter(x => x.nodeType === 3).map(x => x.data).join(' ').replace(/\s+/g, ' ').trim();
        linhas.push(`${' '.repeat(Math.min(n, 20))}${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().replace(/\s+/g, '.') : ''}${visivel(el) ? '' : ' (oculto)'}${proprio ? ' "' + proprio.slice(0, 50).replace(/\S+@\S+/g, '…') + '"' : ''}`);
        [...el.children].forEach(x => andar(x, n + 1));
      };
      andar(base, 0);
      return linhas.join('\n').slice(0, 25000);
    }
    async function copiarDiagnostico() {
      const t = diagnostico();
      try { await navigator.clipboard.writeText(t); alert('Diagnóstico copiado. Cole na conversa com o Claude.'); }
      catch { prompt('Copie este texto (Ctrl+C):', t); }
    }

    // Imagem embutida (os links do site podem vencer); sem permissão para ler, fica o link
    async function embutir(src) {
      try {
        const blob = await (await fetch(src)).blob();
        const bmp = await createImageBitmap(blob);
        const f = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
        const cv = document.createElement('canvas');
        cv.width = Math.round(bmp.width * f); cv.height = Math.round(bmp.height * f);
        const g = cv.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
        g.drawImage(bmp, 0, 0, cv.width, cv.height);
        return cv.toDataURL('image/jpeg', 0.85);
      } catch { return src; }
    }

    // HTML do trecho sem cores e classes do site; fórmula vira o LaTeX dela
    async function htmlDe(el) {
      if (!el) return '';
      const c = el.cloneNode(true);
      c.querySelectorAll('.katex').forEach(k => {
        const tex = k.querySelector('annotation');
        k.replaceWith(tex ? `$${tex.textContent}$` : k.textContent);
      });
      c.querySelectorAll('button, svg, .sr-only').forEach(x => x.remove());
      for (const img of c.querySelectorAll('img')) { const src = img.src; img.removeAttribute('srcset'); img.src = await embutir(src); }
      c.querySelectorAll('*').forEach(x => [...x.attributes].forEach(a => { if (!/^(src|colspan|rowspan|width)$/.test(a.name)) x.removeAttribute(a.name); }));
      return c.innerHTML;
    }

    async function montar(q) {
      if (q.tec) return montarTec(q);
      const passagem = q.passagem && q.passagem.lastElementChild && q.passagem.lastElementChild.lastElementChild;
      let html = passagem ? `<div><b>Texto associado</b></div><div>${await htmlDe(passagem)}</div><hr>` : '';
      html += `<div>${await htmlDe(q.enunciado)}</div>`;
      if (q.tipo === 'me') for (const o of q.ops) {
        const h = await htmlDe(o.corpo);
        html += `<div><b>${o.letra})</b> ${/<(img|table|ul|ol)/i.test(h) ? h : esc(texto(new DOMParser().parseFromString(h, 'text/html').body))}</div>`;
      }
      return html;
    }

    /* ---------- Popup ---------- */
    const host = document.createElement('div');
    host.id = 'mm-gravar-erro';
    host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;display:none';
    const sh = host.attachShadow({ mode: 'open' });
    sh.innerHTML = `<style>
      * { box-sizing: border-box; font-family: system-ui, sans-serif; }
      .cx { width: 310px; max-width: calc(100vw - 32px); background: #1c2033; color: #e8eaf2; border: 1px solid #3b4260; border-radius: 14px; padding: 12px; box-shadow: 0 10px 30px rgba(0,0,0,.35); font-size: 13px; line-height: 1.4; }
      .topo { display: flex; gap: 8px; align-items: flex-start; }
      .topo div { flex: 1; min-width: 0; }
      small { color: #a9b0c8; display: block; overflow-wrap: anywhere; }
      button { cursor: pointer; border: 1px solid #3b4260; background: #262b42; color: #e8eaf2; border-radius: 9px; padding: 6px 9px; font-size: 12.5px; }
      button:hover { border-color: #6d8dff; }
      button:focus-visible, textarea:focus-visible { outline: 2px solid #8fa8ff; outline-offset: 1px; }
      button[aria-pressed="true"] { background: #33448a; border-color: #8fa8ff; }
      .x { border: 0; background: none; font-size: 15px; padding: 0 4px; }
      .gravar { width: 100%; margin-top: 10px; padding: 11px; font-size: 14px; font-weight: 700; background: #c93f4c; border-color: #c93f4c; color: #fff; }
      .gravar:disabled { opacity: .6; cursor: default; }
      .ops { display: flex; flex-wrap: wrap; gap: 5px; margin: 8px 0; }
      textarea { width: 100%; min-height: 48px; resize: vertical; border-radius: 9px; border: 1px solid #3b4260; background: #141726; color: #e8eaf2; padding: 7px; font-size: 13px; }
      .bola { width: 42px; height: 42px; border-radius: 50%; padding: 0; font-size: 18px; display: block; margin-left: auto; box-shadow: 0 6px 18px rgba(0,0,0,.35); }
      .pilula { display: flex; gap: 6px; align-items: center; justify-content: flex-end; }
      .pilula .chute { border-radius: 22px; padding: 11px 15px; font-size: 13.5px; font-weight: 700; background: #33448a; border-color: #8fa8ff; box-shadow: 0 6px 18px rgba(0,0,0,.35); }
      .cx.solto { width: auto; background: none; border: 0; padding: 0; box-shadow: none; }
      .cx.solto, .topo { touch-action: none; }
      .ok { color: #7fe0a7; font-weight: 600; }
      .ruim { color: #ffb3a8; }
    </style><div class="cx" role="region" aria-label="Gravar erro no meu painel"></div>`;
    const cx = sh.querySelector('.cx');
    document.documentElement.appendChild(host);
    // Digitar a regra não aciona atalhos do site
    ['keydown', 'keyup', 'keypress'].forEach(t => host.addEventListener(t, ev => ev.stopPropagation()));

    let atual = null;      // chave da questão mostrada
    let item = null;       // o que foi gravado agora (para juntar motivo e regra)
    let erro = '';
    let aberto = false;    // popup aberto pelo 📌
    const fechadas = new Set();
    const gravadas = () => GM_getValue('gravadas', {});
    const idGravada = q => (q.tec ? 'tec:' : '') + q.codigo;   // os números dos dois sites podem coincidir
    const hojeBR = () => new Date().toLocaleDateString('pt-BR');

    function enviar() {
      item.rev = (item.rev || 0) + 1;
      GM_setValue(FILA + item.id, item);
      GM_setValue('aviso', `${item.id}:${item.rev}`);
    }

    // Sempre na tela: 📌 sozinho, ou "Acertei no chute" quando a questão da tela foi acertada
    function desenharSolto(q) {
      cx.classList.add('solto');
      cx.innerHTML = q && q.acertou && !fechadas.has(atual)
        ? `<div class="pilula"><button class="chute" data-a="gravar">🎲 Acertei no chute</button><button class="bola" data-a="fechar" aria-label="Recolher" title="Recolher">✕</button></div>`
        : '<button class="bola" data-a="abrir" aria-label="Gravar questão para revisar" title="Gravar questão para revisar (arraste para mover)">📌</button>';
    }

    function desenhar(q) {
      if (!item && !aberto && (!q || q.acertou || fechadas.has(atual))) return desenharSolto(q);
      cx.classList.remove('solto');
      if (!q) {
        cx.innerHTML = `<div class="topo"><div><b>📌 Gravar questão</b><small>Responda a questão primeiro. Assim ela é gravada com o gabarito e a sua resposta.</small></div>
          <button class="x" data-a="fechar" aria-label="Fechar">✕</button></div>`;
        return;
      }
      const antes = gravadas()[idGravada(q)];
      const cab = `<div class="topo"><div><b>${item ? `<span class="ok">✓ ${item.acerto ? 'Guardada para revisar' : 'Erro gravado'}</span>` : q.acertou ? '✓ Você acertou esta' : '❌ Você errou esta'}</b>
        <small>${esc([q.disciplina, q.assunto].filter(Boolean).join(' › ') || q.codigo)}</small>
        <small>Gabarito ${esc(q.gabarito || '?')} · você marcou ${esc(q.resposta || '?')}</small></div>
        <button class="x" data-a="fechar" aria-label="Fechar">✕</button></div>`;
      if (!item && q.tec && !q.enunciado) {
        cx.innerHTML = `${cab}<small class="ruim" role="alert">Não consegui ler o enunciado desta tela.</small><div class="ops"><button data-a="diag">Copiar diagnóstico</button></div>`;
        return;
      }
      if (!item && q.tec && !q.gabarito) {
        cx.innerHTML = `${cab}<small>Qual é o gabarito?</small>${antes ? `<small>Já gravada em ${esc(antes)}.</small>` : ''}
          <div class="ops" role="group" aria-label="Gabarito">${'ABCDE'.split('').filter(l => l !== q.resposta).map(l => `<button data-g="${l}">${l}</button>`).join('')}</div>
          <small>Escolher a letra já grava o erro.</small>`;
        return;
      }
      if (!item) {
        cx.innerHTML = `${cab}${erro ? `<small class="ruim" role="alert">${esc(erro)}</small>` : ''}${antes ? `<small>Já gravada em ${esc(antes)}.</small>` : ''}
          <button class="gravar" data-a="gravar">${q.acertou ? '🎲 Gravar para revisar' : antes ? 'Gravar que errei de novo' : 'Gravar erro'}</button>`;
        return;
      }
      cx.innerHTML = `${cab}<small data-s role="status"></small>
        <div class="ops" role="group" aria-label="${item.acerto ? 'Como acertou' : 'Por que errou'}">${item.acerto ? CONFIANCAS.map(([v, r]) => `<button data-c="${v}" aria-pressed="${(item.confianca || '') === v}">${r}</button>`).join('') : MOTIVOS.map(([v, r]) => `<button data-m="${v}" aria-pressed="${item.motivo === v}">${r}</button>`).join('')}</div>
        <textarea placeholder="A regra certa, em uma frase (opcional)" aria-label="A regra certa, em uma frase">${esc(item.regra || '')}</textarea>`;
      estado();
    }

    function estado() {
      const s = cx.querySelector('[data-s]');
      if (s && item) s.textContent = GM_getValue(FILA + item.id) ? 'Guardado. Entra no caderno quando o painel estiver aberto.' : 'Já está no seu Caderno de Erros.';
    }

    async function gravar(bt) {
      const q = lerAtual();
      if (q && bt.dataset.g) q.gabarito = bt.dataset.g;
      if (!q || !q.gabarito || !q.enunciado) { erro = 'Não consegui ler esta questão. O site pode ter mudado.'; if (q) { aberto = true; desenhar(q); } return; }
      bt.disabled = true;
      bt.textContent = 'Gravando…';
      const chave = atual;
      const enunciado = await montar(q);
      const novo = { id: 'err_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9), rev: 0, em: new Date().toISOString(),
        codigo: q.codigo, disciplina: q.disciplina, assunto: q.assunto, tipo: q.tipo, gabarito: q.gabarito, resposta: q.resposta, enunciado, motivo: null, regra: '', ...(q.tec ? { origem: 'tec' } : {}), ...(q.acertou ? { acerto: true, confianca: 'chute' } : {}) };
      const trocou = chave !== atual;   // passou para outra questão enquanto lia: grava assim mesmo
      const mostrada = item;
      item = novo;
      enviar();
      if (q.codigo) GM_setValue('gravadas', { ...gravadas(), [idGravada(q)]: hojeBR() });
      if (trocou) { item = mostrada; return; }
      erro = '';
      desenhar(q);
      setTimeout(estado, 1500);
    }

    cx.addEventListener('click', ev => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.a === 'fechar') { salvarRegra(); if (atual) fechadas.add(atual); aberto = false; item = null; desenhar(lerAtual()); }
      else if (b.dataset.a === 'abrir') { aberto = true; desenhar(lerAtual()); }
      else if (b.dataset.c !== undefined && item) {
        item.confianca = b.dataset.c || null;
        cx.querySelectorAll('[data-c]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.c === b.dataset.c)));
        enviar(); estado(); setTimeout(estado, 1500);
      }
      else if (b.dataset.a === 'gravar' || b.dataset.g) gravar(b);
      else if (b.dataset.a === 'diag') copiarDiagnostico();
      else if (b.dataset.m && item) {
        item.motivo = item.motivo === b.dataset.m ? null : b.dataset.m;
        cx.querySelectorAll('[data-m]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.m === item.motivo)));
        enviar(); estado(); setTimeout(estado, 1500);
      }
    });
    function salvarRegra() {
      const t = cx.querySelector('textarea');
      if (!t || !item || t.value.trim() === (item.regra || '')) return;
      item.regra = t.value.trim();
      enviar(); estado(); setTimeout(estado, 1500);
    }
    cx.addEventListener('focusout', ev => { if (ev.target.tagName === 'TEXTAREA') salvarRegra(); });
    window.addEventListener('pagehide', salvarRegra);

    /* Arrastar pelo botão ou pelo topo; o lugar fica guardado (distância do canto de baixo, à direita) */
    function posicionar() {
      const [x, y] = GM_getValue('lugar', [16, 16]);
      host.style.right = Math.max(4, Math.min(x, innerWidth - 60)) + 'px';
      host.style.bottom = Math.max(4, Math.min(y, innerHeight - 60)) + 'px';
      host.style.left = host.style.top = '';
      // Aberto perto da borda, não sai da tela
      const b = host.getBoundingClientRect();
      if (b.width && b.left < 4) host.style.right = Math.max(4, innerWidth - b.width - 4) + 'px';
      if (b.height && b.top < 4) host.style.bottom = Math.max(4, innerHeight - b.height - 4) + 'px';
    }
    let arrasto = null, arrastou = false;
    cx.addEventListener('pointerdown', ev => {
      arrastou = false;
      if (ev.button || !ev.target.closest('.solto, .topo') || ev.target.closest('.x')) return;
      const b = host.getBoundingClientRect();
      arrasto = { x: ev.clientX, y: ev.clientY, r: innerWidth - b.right, b: innerHeight - b.bottom };
    });
    addEventListener('pointermove', ev => {
      if (!arrasto || (!arrastou && Math.hypot(ev.clientX - arrasto.x, ev.clientY - arrasto.y) < 6)) return;
      arrastou = true;
      const b = host.getBoundingClientRect();
      arrasto.lugar = [Math.max(4, Math.min(arrasto.r + arrasto.x - ev.clientX, innerWidth - b.width - 4)), Math.max(4, Math.min(arrasto.b + arrasto.y - ev.clientY, innerHeight - b.height - 4))];
      host.style.right = arrasto.lugar[0] + 'px'; host.style.bottom = arrasto.lugar[1] + 'px';
    }, true);
    const soltar = () => { if (arrasto && arrasto.lugar) GM_setValue('lugar', arrasto.lugar); arrasto = null; };
    addEventListener('pointerup', soltar, true);
    addEventListener('pointercancel', soltar, true);
    // Soltar depois de arrastar não conta como clique
    cx.addEventListener('click', ev => { if (arrastou) { ev.stopImmediatePropagation(); arrastou = false; } }, true);
    addEventListener('resize', posicionar);
    new MutationObserver(posicionar).observe(cx, { childList: true });

    // O site troca de questão sem recarregar a página: observa e mostra o popup só na questão errada
    function lerAtual() {
      if (NO_TEC) return lerTec();
      const alvo = cartaoRespondido();
      return alvo && resumoDe(alvo);
    }
    /* Onde o 📌 fica: no TEC e no Quest, sempre; no Flux (agenda, metas…), só com uma questão na tela.
       Quadros pequenos dentro da página (anúncio, chat) ficam sem. */
    const mostrarSempre = NO_TEC || /organizaquest/.test(location.hostname);
    const cabe = window === window.top || innerWidth >= 400;
    function conferir() {
      const q = lerAtual();
      const chave = q ? `${q.acertou ? 'ok' : 'x'}|${q.chave || `${q.codigo}|${texto(q.enunciado).slice(0, 80)}`}` : null;
      if (chave !== atual) { salvarRegra(); atual = chave; item = null; erro = ''; aberto = false; if (q) fechadas.delete(chave); desenhar(q); }
      host.style.display = cabe && (q || mostrarSempre || alternativasDe(document).some(b => b.offsetParent)) ? 'block' : 'none';
    }
    let espera = null;
    new MutationObserver(() => { if (!espera) espera = setTimeout(() => { espera = null; conferir(); }, 250); })
      .observe(document.body, { childList: true, subtree: true, ...(NO_TEC ? { characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] } : {}) });
    if (NO_TEC) {
      addEventListener('scroll', () => { if (!espera) espera = setTimeout(() => { espera = null; conferir(); }, 250); }, { passive: true, capture: true });
      GM_registerMenuCommand('Copiar diagnóstico da questão (TEC)', copiarDiagnostico);
    }
    desenhar(null);
    conferir();
    posicionar();
  }
})();
