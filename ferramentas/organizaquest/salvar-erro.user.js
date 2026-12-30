// ==UserScript==
// @name         OrganizaQuest – Gravar erro no meu painel
// @namespace    matheusmirandaeng.com.br
// @version      1.0.0
// @description  Errou uma questão no OrganizaQuest (ou no Flux)? Um clique grava enunciado, alternativas, gabarito e sua resposta no Caderno de Erros.
// @match        https://www.organizaquest.com.br/*
// @match        https://organizaquest.com.br/*
// @match        https://www.organizaflux.com.br/*
// @match        https://organizaflux.com.br/*
// @match        https://matheusmirandaeng.com.br/estudos*
// @match        https://*.matheusmirandaeng.pages.dev/estudos*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_addValueChangeListener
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
 * <span data-discarded>, depois o círculo (letra, ✓ ou ✕) e o texto. Se o site mudar, ajuste lerQuestao().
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
      naFila().forEach(k => { const item = GM_getValue(k); if (item) pagina.postMessage({ tipo: 'organiza-erro', item: JSON.parse(JSON.stringify(item)) }, location.origin); });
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

  /* ================= No OrganizaQuest / Flux ================= */
  function questoes() {
    const MOTIVOS = [['conteudo', '📖 Não sabia'], ['esqueci', '🧠 Esqueci'], ['leitura', '👀 Li errado'],
      ['pegadinha', '⚖️ Pegadinha'], ['pressa', '⏱ Pressa/chute'], ['gabarito', '❓ Gabarito discutível']];
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const texto = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
    const CERTO = 'M20 6 9 17l-5-5';   // desenho do ✓ na alternativa certa

    const alternativasDe = raiz => [...raiz.querySelectorAll('button')].filter(b => b.querySelector(':scope > [data-discarded]'));

    // Cartão da questão errada que está na tela (null se não há, ou se ainda não foi respondida)
    function cartaoErrado() {
      const visto = new Set();
      for (const b of alternativasDe(document)) {
        const lista = b.parentElement;
        if (visto.has(lista)) continue;
        visto.add(lista);
        if (!lista.offsetParent) continue;
        let c = lista;
        while (c && c !== document.body && !c.querySelector('span.font-mono')) c = c.parentElement;
        if (!c || c === document.body) c = lista.parentElement;
        if ([...c.querySelectorAll('span')].some(s => texto(s) === 'Você errou.')) return { cartao: c, lista };
      }
      return null;
    }

    function resumoDe({ cartao, lista }) {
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
        tipo: ops.length && ops.every(o => o.ce) ? 'ce' : 'me', gabarito: certa && certa.letra, resposta: (marcada && marcada.letra) || null,
        ops, enunciado, passagem };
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
    const fechadas = new Set();
    const gravadas = () => GM_getValue('gravadas', {});
    const hojeBR = () => new Date().toLocaleDateString('pt-BR');

    function enviar() {
      item.rev = (item.rev || 0) + 1;
      GM_setValue(FILA + item.id, item);
      GM_setValue('aviso', `${item.id}:${item.rev}`);
    }

    function desenhar(q) {
      const antes = gravadas()[q.codigo];
      const cab = `<div class="topo"><div><b>${item ? '<span class="ok">✓ Erro gravado</span>' : '❌ Você errou esta'}</b>
        <small>${esc([q.disciplina, q.assunto].filter(Boolean).join(' › ') || q.codigo)}</small>
        <small>Gabarito ${esc(q.gabarito || '?')} · você marcou ${esc(q.resposta || '?')}</small></div>
        <button class="x" data-a="fechar" aria-label="Fechar">✕</button></div>`;
      if (!item) {
        cx.innerHTML = `${cab}${erro ? `<small class="ruim" role="alert">${esc(erro)}</small>` : ''}${antes ? `<small>Já gravada em ${esc(antes)}.</small>` : ''}
          <button class="gravar" data-a="gravar">${antes ? 'Gravar que errei de novo' : 'Gravar erro'}</button>`;
        return;
      }
      cx.innerHTML = `${cab}<small data-s role="status"></small>
        <div class="ops" role="group" aria-label="Por que errou">${MOTIVOS.map(([v, r]) => `<button data-m="${v}" aria-pressed="${item.motivo === v}">${r}</button>`).join('')}</div>
        <textarea placeholder="A regra certa, em uma frase (opcional)" aria-label="A regra certa, em uma frase">${esc(item.regra || '')}</textarea>`;
      estado();
    }

    function estado() {
      const s = cx.querySelector('[data-s]');
      if (s && item) s.textContent = GM_getValue(FILA + item.id) ? 'Guardado. Entra no caderno quando o painel estiver aberto.' : 'Já está no seu Caderno de Erros.';
    }

    async function gravar(bt) {
      const alvo = cartaoErrado();
      const q = alvo && resumoDe(alvo);
      if (!q || !q.gabarito || !q.enunciado) { erro = 'Não consegui ler esta questão. O site pode ter mudado.'; if (q) desenhar(q); return; }
      bt.disabled = true;
      bt.textContent = 'Gravando…';
      const chave = atual;
      const enunciado = await montar(q);
      const novo = { id: 'err_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9), rev: 0, em: new Date().toISOString(),
        codigo: q.codigo, disciplina: q.disciplina, assunto: q.assunto, tipo: q.tipo, gabarito: q.gabarito, resposta: q.resposta, enunciado, motivo: null, regra: '' };
      const trocou = chave !== atual;   // passou para outra questão enquanto lia: grava assim mesmo
      const mostrada = item;
      item = novo;
      enviar();
      if (q.codigo) GM_setValue('gravadas', { ...gravadas(), [q.codigo]: hojeBR() });
      if (trocou) { item = mostrada; return; }
      erro = '';
      desenhar(q);
      setTimeout(estado, 1500);
    }

    cx.addEventListener('click', ev => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.a === 'fechar') { salvarRegra(); fechadas.add(atual); host.style.display = 'none'; }
      else if (b.dataset.a === 'gravar') gravar(b);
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

    // O site troca de questão sem recarregar a página: observa e mostra o popup só na questão errada
    function conferir() {
      const alvo = cartaoErrado();
      const q = alvo && resumoDe(alvo);
      const chave = q ? `${q.codigo}|${texto(q.enunciado).slice(0, 80)}` : null;
      if (chave !== atual) { salvarRegra(); atual = chave; item = null; erro = ''; if (q) { fechadas.delete(chave); desenhar(q); } }
      host.style.display = q && !fechadas.has(chave) ? 'block' : 'none';
    }
    let espera = null;
    new MutationObserver(() => { if (!espera) espera = setTimeout(() => { espera = null; conferir(); }, 250); })
      .observe(document.body, { childList: true, subtree: true });
    conferir();
  }
})();
