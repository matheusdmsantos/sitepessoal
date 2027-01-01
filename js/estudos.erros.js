/* ─── js/estudos.erros.js — Caderno de Erros ───
 *
 * Cada questão errada do TEC vira um cartão ligado a um tópico do edital: enunciado
 * (colado do site, com imagens), gabarito, a resposta dada, o motivo do erro e a
 * regra certa em uma frase.
 *
 * Revisão por cartão: o enunciado aparece sem o gabarito e a pessoa responde de novo.
 * Acertou, o intervalo cresce (INTERVALOS: 1, 7, 30 e 90 dias); errou, volta para
 * amanhã. Depois de acertar em todas as etapas, a questão está dominada.
 *
 * Os dados ficam na tabela erros (supabase/erros.sql). Sem ela, ficam só neste
 * navegador (localStorage 'est_erros') e são enviados quando a tabela aparecer.
 *
 * Depende de estudos.v5.js (editaisData, currentEditalId, dataLocal, navigateTo),
 * de estudos.plano.js (renderSecao) e de estudos.sessao.js (colar e imagens).
 */
(function () {
  const sb = window.supabaseClient;
  const INTERVALOS = [1, 7, 30, 90];   // dias até a revisão, por etapa
  const MOTIVOS = [
    { id: 'conteudo', icone: '📖', nome: 'Não sabia o conteúdo' },
    { id: 'esqueci', icone: '🧠', nome: 'Sabia, mas esqueci' },
    { id: 'leitura', icone: '👀', nome: 'Li errado / não vi a palavra-chave' },
    { id: 'pegadinha', icone: '⚖️', nome: 'Caí na pegadinha da banca' },
    { id: 'pressa', icone: '⏱', nome: 'Pressa ou chute' },
    { id: 'gabarito', icone: '❓', nome: 'Gabarito discutível' }
  ];
  const OPCOES = { ce: [['C', 'Certo'], ['E', 'Errado']], me: ['A', 'B', 'C', 'D', 'E'].map(l => [l, l]) };
  // De onde veio a questão (erros.origem, supabase/organiza.sql); vazio no banco = TEC
  const ORIGENS = [['tec', 'TEC'], ['organizaquest', 'OrganizaQuest'], ['sensei', 'Sensei (inéditas)'], ['outra', 'Outra']];
  const rotuloQuestao = er => (er.tec_id ? ` · Questão ${er.tec_id} ${!er.origem || er.origem === 'tec' ? 'do TEC' : `(${(ORIGENS.find(o => o[0] === er.origem) || [])[1] || 'outra'})`}` : '');
  const LOCAL = 'est_erros';
  const ULTIMO = 'est_erros_ultimo';   // disciplina/tópico do último registro

  let erros = [];
  let remoto = false;
  let carregado = false;
  let filtro = { disc: '', topico: '', pdf: '', sub: '', motivo: '', situacao: '', busca: '', ponto: '' };
  let temLog = false;   // coluna erros.revisoes_log (supabase/motor-interface.sql)
  let temOrigem = true; // colunas erros.origem e erros.atividade_id; sem a tabela, valem no navegador
  const CONFIANCA = [['certeza', 'Certeza'], ['duvida', 'Dúvida'], ['chute', 'Chute']];
  /* Motor de estudos (edital por PDF): PDF e subtópico no lugar do tópico, confiança, agenda 2/7/21
     (estMotorErros) e "Gabarito discutível" fora da agenda. Nos outros editais, tudo como antes. */
  const modoMotor = () => !!(window.estMotorErros && window.estPlano && window.estPlano.editalAtivoPorPdf && window.estPlano.editalAtivoPorPdf());
  const naAgenda = er => (modoMotor() ? window.estMotorErros.naAgenda(er) : !er.dominado_em);
  let abertos = new Set();
  let form = null;      // { id?, tipo, gabarito, resposta, motivo } enquanto o formulário está aberto
  let fila = null;      // { itens, i, respondida }

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hoje = () => dataLocal();
  const novoId = () => 'err_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const motivo = id => MOTIVOS.find(m => m.id === id);

  function somarDias(str, n) {
    const d = new Date(str + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return dataLocal(d);
  }

  function fmtData(str) {
    if (!str) return '';
    const [a, m, d] = str.slice(0, 10).split('-');
    return `${d}/${m}${a !== String(new Date().getFullYear()) ? '/' + a.slice(2) : ''}`;
  }

  const rotuloOpcao = (tipo, v) => v === '' || v == null ? 'Em branco'
    : ((OPCOES[tipo] || OPCOES.ce).find(o => o[0] === v) || [v, v])[1];

  /* =============================================
     DADOS
  ============================================= */
  function lerLocal() {
    try { return JSON.parse(localStorage.getItem(LOCAL)) || []; } catch { return []; }
  }

  function salvarLocal() {
    try { localStorage.setItem(LOCAL, JSON.stringify(erros)); }
    catch (e) { aviso('Sem espaço no navegador para guardar o erro. Rode o supabase/erros.sql.'); }
  }

  async function carregar() {
    const user = await window.authReady;
    if (!user) return;
    const { data, error } = await sb.from('erros').select('*');
    temLog = !error && !(await sb.from('erros').select('revisoes_log').limit(1)).error;
    temOrigem = !!error || !(await sb.from('erros').select('origem, atividade_id').limit(1)).error;
    if (!error) {
      remoto = true;
      erros = data || [];
      // Envia o que tinha sido guardado só aqui antes de a tabela existir
      const locais = lerLocal().filter(l => !erros.some(r => r.id === l.id));
      if (locais.length) {
        const r = await sb.from('erros').upsert(locais.map(({ dono, ...l }) => l));
        if (!r.error) { erros.push(...locais); localStorage.removeItem(LOCAL); }
      } else {
        localStorage.removeItem(LOCAL);
      }
    } else {
      console.warn('Tabela erros indisponível; o caderno fica só neste navegador.', error);
      erros = lerLocal();
    }
    carregado = true;
    renderTudo();
  }

  async function gravar(e) {
    e.atualizado_em = new Date().toISOString();
    if (!remoto) { salvarLocal(); return true; }
    const { dono, _releitura, ...linha } = e;   // o banco preenche o dono; _releitura só vale na tela
    if (!temOrigem) { delete linha.origem; delete linha.atividade_id; }
    const { error } = await sb.from('erros').upsert(linha);
    if (error) {
      console.error('Erro ao salvar no caderno de erros:', error);
      aviso('Não foi possível salvar no servidor. Confira sua conexão.');
      return false;
    }
    return true;
  }

  /* Aproveitar estudos (js/estudos.aproveitar.js): cada erro do tópico antigo vai, com a etapa
     de revisão, só para o primeiro tópico novo ligado a ele, para o cartão não aparecer em dobro */
  async function copiarPara(novo, ligacoes) {
    if (!carregado) await carregar();
    const discDoNovo = {};
    novo.disciplinas.forEach(d => d.topicos.forEach(t => { discDoNovo[t.id] = d.id; }));
    const primeiro = {};
    Object.entries(ligacoes).forEach(([n, a]) => { if (!primeiro[a]) primeiro[a] = n; });
    const copias = Object.entries(primeiro)
      .filter(([, n]) => !erros.some(e => e.topico_id === n))
      .flatMap(([a, n]) => erros.filter(e => e.topico_id === a)
        .map(({ dono, ...e }) => ({ ...e, id: novoId(), edital_id: novo.id, disciplina_id: discDoNovo[n], topico_id: n })));
    for (const e of copias) {
      erros.push(e);
      if (!(await gravar(e))) break;
    }
    renderTudo();
    return copias.length;
  }

  async function apagar(id) {
    erros = erros.filter(e => e.id !== id);
    if (!remoto) { salvarLocal(); return; }
    const { error } = await sb.from('erros').delete().eq('id', id);
    if (error) { console.error(error); aviso('Não foi possível excluir no servidor.'); }
  }

  /* =============================================
     EDITAL: disciplinas e tópicos
  ============================================= */
  const editalAtual = () => (typeof editaisData !== 'undefined' ? editaisData : []).find(e => e.id === currentEditalId);

  function acharTopico(tId) {
    for (const e of (typeof editaisData !== 'undefined' ? editaisData : [])) {
      for (const d of e.disciplinas) {
        const t = d.topicos.find(x => x.id === tId);
        if (t) return { e, d, t };
      }
    }
    return null;
  }

  function acharDisc(dId) {
    for (const e of (typeof editaisData !== 'undefined' ? editaisData : [])) {
      const d = e.disciplinas.find(x => x.id === dId);
      if (d) return { e, d };
    }
    return null;
  }

  const nomeDisc = er => (acharDisc(er.disciplina_id) || {}).d?.nome || er.disciplina_nome || 'Sem disciplina';
  const nomeSub = er => { const s = window.estSub && er.topico_id && window.estSub.doRegistro(er.topico_id, er.subtopico_id); return s ? s.nome : ''; };
  const nomePdf = er => (er.material_id && window.estPlano && window.estPlano.pdfsDaDisciplina ? (window.estPlano.pdfsDaDisciplina(er.disciplina_id).find(p => p.id === er.material_id) || {}).nome : '') || '';
  const nomeTopico = er => (er.topico_id && (acharTopico(er.topico_id) || {}).t?.nome) || er.topico_nome || '';

  // Assunto de um edital desativado que não veio para o ativo (estudos.aproveitar.js)
  const fora = er => !!(er.topico_id && window.estAproveitar && window.estAproveitar.estaFora(er.topico_id));

  // Erros do edital ativo (os de editais apagados e os de assuntos fora do edital também aparecem)
  function doEdital() {
    const e = editalAtual();
    return erros.filter(er => !e || er.edital_id === e.id || !acharDisc(er.disciplina_id) || fora(er));
  }

  const temErro = tId => erros.some(er => er.topico_id === tId);

  /* =============================================
     SITUAÇÃO E REVISÃO
  ============================================= */
  function situacao(er) {
    if (er.dominado_em) return 'dominada';
    if (!naAgenda(er)) return 'fora';   // gabarito discutível: fica registrado, sem revisão
    if (er.proxima && er.proxima <= hoje()) return 'hoje';
    return 'revisao';
  }

  // Falta o motivo ou o tópico (ex.: gravado com um clique no OrganizaQuest)
  /* Acertou sem ter certeza (chute, dúvida): a resposta gravada é o próprio gabarito. Entra nas revisões,
     mas não conta como erro; se errar numa revisão, passa a contar. */
  const acertou = er => !!er.resposta && er.resposta === er.gabarito;
  const acerto = er => acertou(er) && (er.revisoes || 0) <= (er.acertos || 0);
  const ROTULO_ACERTO = { chute: '🎲 Acertei no chute', duvida: '🤔 Acertei na dúvida' };

  const incompleto = er => !er.dominado_em && ((!er.motivo && !acerto(er)) || !er.topico_id || !acharTopico(er.topico_id));

  const pendentes = lista => lista.filter(er => situacao(er) === 'hoje')
    .sort((a, b) => (a.proxima || '').localeCompare(b.proxima || ''));

  /* Refazer da semana: os erros registrados nos últimos 7 dias, ainda não dominados e na agenda, sem
     esperar a data marcada (dia de refazer os erros no fim de semana). A resposta conta como uma
     revisão normal: acertou, avança; errou, volta para o começo. Mais antigos primeiro. */
  const DIAS_SEMANA = 7;
  const daSemana = lista => {
    const corte = new Date(Date.now() - DIAS_SEMANA * 86400000).toISOString();
    return lista.filter(er => !er.dominado_em && naAgenda(er) && (er.criado_em || '') >= corte)
      .sort((a, b) => (a.criado_em || '').localeCompare(b.criado_em || ''));
  };

  function aplicarResposta(er, r) {
    const certo = r === er.gabarito;
    er.revisoes = (er.revisoes || 0) + 1;
    if (certo) er.acertos = (er.acertos || 0) + 1;
    er.ultima_revisao = hoje();
    if (modoMotor()) {
      // Agenda do motor (2, 7 e 21 dias; 3 acertos seguidos = dominado); o log guarda cada resposta
      const passo = er.etapa || 0;
      const { releitura, ...campos } = window.estMotorErros.responder(er, certo, hoje());
      Object.assign(er, campos);
      if (temLog) er.revisoes_log = [...(er.revisoes_log || []), { data: hoje(), acertou: certo, passo }];
      er._releitura = releitura;
      return certo;
    }
    if (certo) {
      er.etapa = (er.etapa || 0) + 1;
      if (er.etapa >= INTERVALOS.length) { er.dominado_em = hoje(); er.proxima = null; }
      else er.proxima = somarDias(hoje(), INTERVALOS[er.etapa]);
    } else {
      er.etapa = 0;
      er.dominado_em = null;
      er.proxima = somarDias(hoje(), INTERVALOS[0]);
    }
    return certo;
  }

  /* =============================================
     HTML COLADO: limpeza e segurança
     O enunciado vem do site do TEC; só ficam tags de texto, tabelas e imagens.
  ============================================= */
  const TAGS_OK = new Set(['P', 'DIV', 'BR', 'SPAN', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'STRIKE', 'DEL', 'SUB', 'SUP',
    'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'IMG', 'A', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'PRE', 'CODE', 'HR']);
  const TAGS_FORA = /^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|FORM|INPUT|BUTTON|TEXTAREA|SELECT|SVG|MATH|LINK|META|TITLE|NOSCRIPT|VIDEO|AUDIO)$/;

  function sanitizar(html) {
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    doc.body.querySelectorAll('*').forEach(el => {
      if (TAGS_FORA.test(el.tagName)) { el.remove(); return; }
      if (!TAGS_OK.has(el.tagName)) { el.replaceWith(...el.childNodes); return; }
      [...el.attributes].forEach(a => {
        const n = a.name.toLowerCase();
        const ok = n === 'style' || n === 'width' || n === 'colspan' || n === 'rowspan' ||
          (n === 'src' && el.tagName === 'IMG' && /^(data:image\/|https:)/i.test(a.value)) ||
          (n === 'href' && /^https?:/i.test(a.value));
        if (!ok) el.removeAttribute(a.name);
      });
      if (el.tagName === 'A') { el.target = '_blank'; el.rel = 'noopener'; }
      if (el.tagName === 'IMG' && !el.getAttribute('src')) el.remove();
    });
    return doc.body.innerHTML;
  }

  const textoDe = html => {
    const tpl = document.createElement('template');
    // Espaço entre parágrafos, para o trecho não juntar "correta.A) Todo…"
    tpl.innerHTML = String(html || '').replace(/<\/(p|div|li|tr|td|th|h\d)>|<br\s*\/?>/gi, m => m + ' ');
    return tpl.content.textContent.replace(/\s+/g, ' ').trim();
  };

  // Insere no cursor; sem cursor no campo, acrescenta no fim
  function inserirHtml(html, el) {
    const sel = window.getSelection();
    const noCampo = el && sel.rangeCount && el.contains(sel.getRangeAt(0).commonAncestorContainer);
    if (noCampo && document.execCommand('insertHTML', false, html)) return;
    if (el) el.insertAdjacentHTML('beforeend', html);
  }

  // Editor simples (contenteditable): cola do TEC limpo e imagens reduzidas
  function prepararEditor(el, aoColar) {
    el.addEventListener('paste', async ev => {
      const d = ev.clipboardData;
      if (!d) return;
      ev.preventDefault();
      const arquivos = Array.from(d.items || []).filter(i => i.kind === 'file' && i.type.startsWith('image/')).map(i => i.getAsFile());
      const html = d.getData('text/html');
      const texto = d.getData('text/plain');
      const temTexto = html && new DOMParser().parseFromString(html, 'text/html').body.textContent.trim();
      if (arquivos.length && !temTexto) {
        for (const f of arquivos) {
          try { inserirHtml(`<img src="${await reduzir(f)}" alt="">`, el); }
          catch (e) { aviso('Não foi possível colar a imagem.'); }
        }
      } else if (html) {
        const limpar = window.estSessao && window.estSessao.limparHtmlColado;
        inserirHtml(sanitizar(limpar ? limpar(html) : html), el);
      } else if (texto) {
        inserirHtml(esc(texto).replace(/\r?\n/g, '<br>'), el);
      }
      if (aoColar) aoColar(texto || textoDe(html));
    });
    el.addEventListener('drop', async ev => {
      const arquivos = Array.from(ev.dataTransfer?.files || []).filter(f => f.type.startsWith('image/'));
      if (!arquivos.length) return;
      ev.preventDefault();
      el.focus();
      for (const f of arquivos) inserirHtml(`<img src="${await reduzir(f)}" alt="">`, el);
    });
  }

  function reduzir(arquivo) {
    if (window.estSessao && window.estSessao.reduzirImagem) return window.estSessao.reduzirImagem(arquivo);
    return new Promise((ok, falha) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.onerror = falha;
      r.readAsDataURL(arquivo);
    });
  }

  // "Gabarito: C", "Você selecionou: Errado", "Sua resposta: letra B" no texto colado
  function lerRespostas(t) {
    const VALOR = '(?:\\s*:\\s*(?:letra\\s+|alternativa\\s+)?|\\s+(?:foi\\s+|[ée]\\s+|a\\s+)?(?:letra|alternativa|op[cç][aã]o)\\s+)(certo|errado|[a-e])(?![\\wÀ-ú])';
    const achar = quem => { const m = new RegExp(quem + VALOR, 'i').exec(t); return m ? m[1].toUpperCase() : null; };
    return { gabarito: achar('gabarito(?:\\s+oficial)?') || achar('resposta\\s+correta'), resposta: achar('voc[êe]\\s+(?:selecionou|marcou|respondeu)') || achar('sua\\s+resposta') };
  }

  /* Pistas no texto colado: número da questão no TEC e o formato (Certo/Errado ou A–E) */
  function detectar(texto) {
    const t = String(texto || '');
    const resp = lerRespostas(t);
    const id = (t.match(/tecconcursos\.com\.br\/questoes\/(\d+)/i) || t.match(/quest[aã]o\s*(?:n[ºo°.]*\s*)?#?\s*(\d{5,})/i) || [])[1];
    if (id && form.origem === 'tec' && !$('est-erro-tec').value.trim()) $('est-erro-tec').value = id;
    const alternativas = (t.match(/(^|\n|\s)[A-E]\s*[)\-.]\s+\S/g) || []).length;
    if (!form.gabarito) {
      if (/\bcerto\b[\s\S]{0,40}\berrado\b/i.test(t) && alternativas < 3) mudarTipo('ce');
      else if (alternativas >= 3) mudarTipo('me');
      const curto = v => (v === 'CERTO' ? 'C' : v === 'ERRADO' ? 'E' : v);
      if (resp.gabarito) {
        if (/^(CERTO|ERRADO)$/.test(resp.gabarito)) mudarTipo('ce');
        else if (!/^[CE]$/.test(resp.gabarito)) mudarTipo('me');
        form.gabarito = curto(resp.gabarito);
      }
      if (resp.resposta && OPCOES[form.tipo].some(o => o[0] === curto(resp.resposta))) form.resposta = curto(resp.resposta);
      if (resp.gabarito || resp.resposta) {
        renderOpcoes();
        aviso('Marquei as respostas que achei no texto: confira. Apague essas linhas do enunciado, para não aparecerem na revisão.');
      }
    }
  }

  // "1234567", "#1234567" ou a URL da questão
  function lerTec(valor, origem = 'tec') {
    const v = String(valor || '').trim();
    if (!v) return { tec_id: null, link: null };
    // Fora do TEC não há como montar o link pelo número: fica o código como foi escrito
    if (origem !== 'tec') return /^https?:\/\//i.test(v) ? { tec_id: null, link: v } : { tec_id: v.slice(0, 40), link: null };
    const id = (v.match(/questoes\/(\d+)/) || v.match(/^#?\s*(\d{4,})$/) || [])[1] || null;
    const link = /^https?:\/\//i.test(v) ? v : id ? `https://www.tecconcursos.com.br/questoes/${id}` : null;
    return { tec_id: id, link };
  }

  /* =============================================
     FORMULÁRIO: registrar / editar
  ============================================= */
  function preencherDiscs(edital, dId, tId) {
    const sel = $('est-erro-disc');
    const discs = edital ? edital.disciplinas : [];
    sel.innerHTML = '<option value="">Escolha a disciplina</option>' +
      discs.map(d => `<option value="${esc(d.id)}">${esc(d.nome)}</option>`).join('');
    sel.value = discs.some(d => d.id === dId) ? dId : '';
    preencherTopicos(tId);
  }

  function preencherTopicos(tId) {
    const ref = acharDisc($('est-erro-disc').value);
    const sel = $('est-erro-topico');
    if (modoMotor()) {
      // PDF no lugar do tópico (o item do PDF continua gravado em topico_id)
      const pdfs = ref ? window.estPlano.pdfsDaDisciplina(ref.d.id) : [];
      sel.innerHTML = '<option value="">Escolha o PDF</option>' + pdfs.map(p => `<option value="${esc(p.id)}">${esc(p.nome)}</option>`).join('');
      const alvo = pdfs.find(p => p.id === tId || p.item === tId);
      sel.value = alvo ? alvo.id : '';
      preencherSubs('');
      return;
    }
    const tops = ref ? ref.d.topicos : [];
    sel.innerHTML = '<option value="">Sem tópico</option>' +
      tops.map(t => `<option value="${esc(t.id)}">${esc(t.nome.length > 90 ? t.nome.slice(0, 89) + '…' : t.nome)}</option>`).join('');
    sel.value = tops.some(t => t.id === tId) ? tId : '';
    preencherSubs('');
  }

  /* Assunto (subtópico) do item escolhido: só aparece se o item tem assuntos e a coluna
     erros.subtopico_id existe (supabase/subtopicos.sql) */
  function preencherSubs(subId) {
    const sub = window.estSub;
    const tId = $('est-erro-topico').value;
    const pdf = modoMotor() && tId ? window.estPlano.pdfsDaDisciplina($('est-erro-disc').value).find(p => p.id === tId) : null;
    const lista = !sub || !sub.temErros() || !tId ? [] : pdf ? sub.doTopico(pdf.item).filter(s => s.material_id === pdf.id) : modoMotor() ? [] : sub.doTopico(tId);
    // Fora do edital por PDF, dá para criar o assunto aqui mesmo (é ele que separa os pontos fracos)
    const podeCriar = !modoMotor() && !!(sub && sub.temErros() && tId);
    $('est-erro-sub-campo').hidden = !lista.length && !podeCriar;
    $('est-erro-sub').innerHTML = `<option value="">${modoMotor() ? 'Sem subtópico' : 'Sem assunto'}</option>` +
      lista.map(s => `<option value="${esc(s.id)}">${esc(s.nome)}</option>`).join('') + (podeCriar ? '<option value="+">+ Criar assunto…</option>' : '');
    $('est-erro-sub').value = lista.some(s => s.id === subId) ? subId : '';
  }

  function renderOpcoes() {
    const grupo = (campo, valor, comBranco) => (OPCOES[form.tipo].concat(comBranco ? [['', 'Em branco']] : []))
      .map(([v, rotulo]) => `<button type="button" class="est-erro-op ${valor === v ? 'ativa' : ''}" data-campo="${campo}" data-valor="${esc(v)}" aria-pressed="${valor === v}">${esc(rotulo)}</button>`).join('');
    $('est-erro-gabarito').innerHTML = grupo('gabarito', form.gabarito, false);
    $('est-erro-resposta').innerHTML = grupo('resposta', form.resposta, form.tipo === 'ce');
    document.querySelectorAll('input[name="est-erro-tipo"]').forEach(r => { r.checked = r.value === form.tipo; });
    $('est-erro-conf-campo').hidden = !modoMotor();
    $('est-erro-conf').innerHTML = CONFIANCA.map(([v, r]) => `<button type="button" class="est-erro-op ${form.confianca === v ? 'ativa' : ''}" data-campo="confianca" data-valor="${v}" aria-pressed="${form.confianca === v}">${r}</button>`).join('');
    $('est-erro-motivos').innerHTML = MOTIVOS.map(m => `
      <button type="button" class="est-erro-motivo ${form.motivo === m.id ? 'ativa' : ''}" data-campo="motivo" data-valor="${m.id}" aria-pressed="${form.motivo === m.id}">
        <span aria-hidden="true">${m.icone}</span> ${esc(m.nome)}
      </button>`).join('');
  }

  function mudarTipo(tipo) {
    if (form.tipo === tipo) return;
    form.tipo = tipo;
    form.gabarito = null;
    form.resposta = null;
    renderOpcoes();
  }

  function lerUltimo() {
    try { return JSON.parse(localStorage.getItem(ULTIMO)) || {}; } catch { return {}; }
  }

  /* contexto: { discId, topicoId } (ficha do tópico, janela de estudo) ou um erro para editar */
  function novo(contexto = {}) {
    abrirForm(null, contexto);
  }

  function editar(id) {
    const er = erros.find(x => x.id === id);
    if (er) abrirForm(er, {});
  }

  function abrirForm(er, contexto) {
    const ultimo = lerUltimo();
    const dId = er ? er.disciplina_id : contexto.discId || ultimo.discId;
    // No modo do motor, o campo de tópico é o PDF: o erro já registrado e o contexto podem vir com o PDF ou com o item dele
    const tId = er ? er.material_id || er.topico_id : contexto.materialId || contexto.topicoId || (contexto.discId ? '' : ultimo.materialId || ultimo.topicoId);
    const edital = er ? (acharDisc(er.disciplina_id) || {}).e || editalAtual() : editalAtual();
    form = {
      id: er ? er.id : null,
      tipo: er ? er.tipo : 'ce',
      gabarito: er ? er.gabarito : null,
      resposta: er ? er.resposta : null,
      motivo: er ? er.motivo : null,
      confianca: er ? er.confianca || null : null,
      origem: (er ? er.origem : contexto.origem || ultimo.origem) || 'tec',
      atividadeId: er ? er.atividade_id || null : contexto.atividadeId || null,   // atividade da meta do Organiza
      blocoId: er ? er.bloco_id || null : contexto.blocoId || null,   // erro registrado a partir de um bloco (calibração)
      edital
    };
    $('est-erro-topico-rotulo').textContent = modoMotor() ? 'PDF' : 'Tópico do edital';
    $('est-erro-sub-rotulo').textContent = modoMotor() ? 'Subtópico' : 'Assunto';
    $('est-erro-form-titulo').textContent = er ? 'Editar erro' : 'Registrar questão errada';
    $('est-erro-origem').innerHTML = ORIGENS.map(([v, r]) => `<option value="${v}" ${v === form.origem ? 'selected' : ''}>${esc(r)}</option>`).join('');
    $('est-erro-origem-campo').hidden = !temOrigem;
    mudarOrigem();
    $('est-erro-tec').value = er ? (er.link || er.tec_id || '') : '';
    $('est-erro-enunciado').innerHTML = er ? sanitizar(er.enunciado) : '';
    $('est-erro-comentario').innerHTML = er ? sanitizar(er.comentario) : '';
    $('est-erro-regra').value = er ? er.regra || '' : '';
    $('est-erro-comentario-bloco').open = !!(er && er.comentario);
    $('est-erro-outro').hidden = !!er;
    preencherDiscs(edital, dId, tId);
    preencherSubs(er ? er.subtopico_id : contexto.subtopicoId || (contexto.topicoId || contexto.discId ? '' : ultimo.subtopicoId));
    renderOpcoes();
    statusForm('');
    $('est-modal-erro').classList.add('active');
    setTimeout(() => (er ? $('est-erro-regra') : $('est-erro-enunciado')).focus(), 50);
  }

  function mudarOrigem() {
    form.origem = $('est-erro-origem').value;
    const tec = form.origem === 'tec';
    $('est-erro-tec-rotulo').textContent = tec ? 'Questão no TEC (link ou número)' : 'Questão (link ou código)';
    $('est-erro-tec').placeholder = tec ? 'https://www.tecconcursos.com.br/questoes/1234567' : 'Opcional';
  }

  function fecharForm() {
    $('est-modal-erro').classList.remove('active');
    form = null;
  }

  function statusForm(msg) {
    const el = $('est-erro-form-status');
    el.textContent = msg;
    el.hidden = !msg;
  }

  async function salvarForm(outro) {
    if (!form) return;
    const enunciado = sanitizar($('est-erro-enunciado').innerHTML);
    const discId = $('est-erro-disc').value;
    const pdf = modoMotor() && $('est-erro-topico').value ? window.estPlano.pdfsDaDisciplina(discId).find(p => p.id === $('est-erro-topico').value) : null;
    const topicoId = pdf ? pdf.item : $('est-erro-topico').value;
    if (!textoDe(enunciado) && !/<img/i.test(enunciado)) return statusForm('Cole o enunciado da questão.');
    if (!form.gabarito) return statusForm('Marque o gabarito.');
    if (!discId) return statusForm('Escolha a disciplina.');
    const refD = acharDisc(discId);
    const refT = topicoId ? acharTopico(topicoId) : null;
    const tec = lerTec($('est-erro-tec').value, form.origem);
    const comentario = sanitizar($('est-erro-comentario').innerHTML);
    const existente = form.id ? erros.find(x => x.id === form.id) : null;
    const er = existente || {
      id: novoId(), etapa: 0, proxima: somarDias(hoje(), INTERVALOS[0]),
      revisoes: 0, acertos: 0, ultima_revisao: null, dominado_em: null, criado_em: new Date().toISOString()
    };
    if (modoMotor() && (!existente || existente.motivo !== form.motivo)) {
      // Agenda do motor: 1ª revisão em 2 dias; "Gabarito discutível" fica fora (sem próxima revisão)
      const ag = window.estMotorErros.agendar({ motivo: form.motivo, recorrencias: er.recorrencias || 0 }, hoje());
      if (!existente || !existente.revisoes) Object.assign(er, ag || { proxima: null });
      else if (!ag) er.proxima = null;
      else if (!er.proxima && !er.dominado_em) er.proxima = ag.proxima;
    }
    Object.assign(er, {
      edital_id: refD ? refD.e.id : null,
      disciplina_id: discId,
      topico_id: topicoId || null,
      disciplina_nome: refD ? refD.d.nome : null,
      topico_nome: refT ? refT.t.nome : null,
      tec_id: tec.tec_id,
      link: tec.link,
      tipo: form.tipo,
      gabarito: form.gabarito,
      resposta: form.resposta,
      motivo: form.motivo,
      regra: $('est-erro-regra').value.trim() || null,
      enunciado,
      comentario: textoDe(comentario) || /<img/i.test(comentario) ? comentario : null
    });
    if (temOrigem) { er.origem = form.origem === 'tec' ? null : form.origem; er.atividade_id = form.atividadeId; }
    // Sem a coluna no banco, o campo não vai (o upsert falharia)
    if (window.estSub && window.estSub.temErros()) er.subtopico_id = (topicoId && $('est-erro-sub').value) || null;
    if (modoMotor()) {
      er.material_id = pdf ? pdf.id : null;
      er.confianca = form.confianca || null;
      if (temLog && form.blocoId) er.bloco_id = form.blocoId;
    }
    if (topicoId) await ligarNome(er);
    const subtopicoId = er.subtopico_id || '';
    const materialId = er.material_id || '';
    if (!existente) erros.push(er);
    try { localStorage.setItem(ULTIMO, JSON.stringify({ discId, topicoId, subtopicoId, materialId, origem: form.origem })); } catch { /* só conveniência */ }
    $('est-erro-salvar').disabled = true;
    const ok = await gravar(er);
    $('est-erro-salvar').disabled = false;
    renderTudo();
    if (window.estOrganiza) window.estOrganiza.atualizar();
    if (!ok) return;
    if (outro) {
      toast('Erro registrado. Cole a próxima questão.');
      abrirForm(null, { discId, topicoId, subtopicoId, materialId, blocoId: form.blocoId, origem: form.origem, atividadeId: form.atividadeId });
    } else {
      fecharForm();
      toast(existente ? 'Erro atualizado.' : !er.proxima ? 'Erro registrado. “Gabarito discutível” não entra nas revisões.'
        : `Erro registrado. A primeira revisão é em ${fmtData(er.proxima)}.`);
    }
  }

  /* =============================================
     REVISÃO POR CARTÃO
  ============================================= */
  // "Passo 2 de 3 (7 dias)" na agenda do motor
  function passoTexto(er) {
    const passos = window.estConfig.erros.passos, k = Math.min(er.etapa || 0, passos.length - 1);
    return `Passo ${k + 1} de ${passos.length} (${passos[k]} dias)`;
  }
  function paginasDoSub(er) {
    const s = er.subtopico_id && window.estSub && window.estSub.porId(er.subtopico_id);
    return s && s.pag_ini ? ` (p. ${s.pag_ini}–${s.pag_fim})` : '';
  }

  // aoTerminar: chamado quando a fila acaba (meta "Revisão de erros" do plano)
  function revisar(ids, aoTerminar) {
    const lista = ids ? ids.map(id => erros.find(e => e.id === id)).filter(Boolean) : pendentes(aoTerminar ? doEdital() : filtrados());
    if (!lista.length) { toast('Nenhuma questão para revisar agora.'); if (aoTerminar) aoTerminar(); return; }
    fila = { itens: lista, i: 0, respondida: null, certos: 0, aoTerminar };
    renderCartao();
    $('est-modal-erro-rev').classList.add('active');
  }

  function renderCartao() {
    const er = fila.itens[fila.i];
    const r = fila.respondida;
    const certo = r !== null && r === er.gabarito;
    const m = motivo(er.motivo);
    const ultimo = fila.i === fila.itens.length - 1;
    $('est-erro-rev-conteudo').innerHTML = `
      <div class="est-erro-rev-topo">
        <div>
          <span class="est-plano-tag">Revisão de erros · ${fila.i + 1} de ${fila.itens.length}${modoMotor() && r === null ? ` · ${passoTexto(er)}` : ''}</span>
          <h2 class="est-modal-title" id="est-erro-rev-titulo">${esc(nomeTopico(er) || nomeDisc(er))}</h2>
          <span class="est-plano-sub">${esc(nomeDisc(er))}${esc(rotuloQuestao(er))}${fora(er) ? ' · <span class="est-erro-selo fora">Fora do edital</span>' : ''}</span>
        </div>
        <button type="button" class="est-modal-close" data-acao="fechar-rev" aria-label="Fechar revisão">✕</button>
      </div>
      <div class="est-erro-enunciado-ver">${sanitizar(er.enunciado)}</div>
      <div class="est-erro-rev-ops" role="group" aria-label="Sua resposta">
        ${OPCOES[er.tipo === 'me' ? 'me' : 'ce'].map(([v, rotulo]) => `
          <button type="button" class="est-erro-op grande ${r === null ? '' : v === er.gabarito ? 'certa' : v === r ? 'errada' : ''}"
            data-acao="responder" data-valor="${esc(v)}" ${r === null ? '' : 'disabled'}>${esc(rotulo)}</button>`).join('')}
      </div>
      ${r === null ? `
      <div class="est-erro-rev-rodape">
        <button type="button" class="est-plano-btn sutil" data-acao="pular">Pular</button>
      </div>` : `
      <div class="est-erro-resultado ${certo ? 'bom' : 'ruim'}" role="status">
        <strong>${certo ? '✓ Acertou!' : acertou(er) ? '✗ Errou desta vez.' : '✗ Errou de novo.'}</strong>
        <span>${er.dominado_em ? 'Questão dominada: sai das revisões.' : `${modoMotor() ? `${passoTexto(er)}. ` : ''}Volta em ${fmtData(er.proxima)}.`}</span>
      </div>
      ${er._releitura ? `<p class="est-erro-regra"><span>Releitura</span>Errou de novo um erro de conteúdo: releia ${esc(nomeSub(er) || nomeTopico(er) || 'o assunto')}${paginasDoSub(er)} antes da próxima revisão.</p>` : ''}
      <dl class="est-erro-detalhes">
        <div><dt>Gabarito</dt><dd>${esc(rotuloOpcao(er.tipo, er.gabarito))}</dd></div>
        <div><dt>${acertou(er) ? 'Na primeira vez' : 'Quando errou'}</dt><dd>${esc(rotuloOpcao(er.tipo, er.resposta))}</dd></div>
        ${m ? `<div><dt>Motivo</dt><dd>${m.icone} ${esc(m.nome)}</dd></div>` : ''}
      </dl>
      ${er.regra ? `<p class="est-erro-regra"><span>Regra</span>${esc(er.regra)}</p>` : ''}
      ${er.comentario ? `<details class="est-erro-coment"><summary>Comentário</summary><div class="est-erro-enunciado-ver">${sanitizar(er.comentario)}</div></details>` : ''}
      <div class="est-erro-rev-rodape">
        ${er.link ? `<a class="est-plano-btn sutil" href="${esc(er.link)}" target="_blank" rel="noopener">${!er.origem ? 'Abrir no TEC' : 'Abrir a questão'} ↗</a>` : '<span></span>'}
        <button type="button" class="est-plano-btn primario" data-acao="proxima">${ultimo ? 'Concluir' : 'Próxima →'}</button>
      </div>`}`;
  }

  async function responder(v) {
    const er = fila.itens[fila.i];
    delete er._releitura;
    fila.respondida = v;
    if (aplicarResposta(er, v)) fila.certos++;
    renderCartao();
    const { _releitura, ...linha } = er;
    await gravar(linha);
    if (_releitura && window.estPlano && window.estPlano.criarReleitura) {
      const r = window.estPlano.criarReleitura(er);
      if (r) toast(`Releitura de ${fmtData(r.dia)} incluída no plano.`);
    }
    if (window.estPlano && window.estPlano.renderTudo) window.estPlano.renderTudo();
    renderTudo();
  }

  function proxima() {
    fila.i++;
    fila.respondida = null;
    if (fila.i >= fila.itens.length) {
      const n = fila.itens.length;
      toast(`Revisão concluída: ${fila.certos} de ${n} acerto${n === 1 ? '' : 's'}.`);
      const fim = fila.aoTerminar;
      fecharRevisao();
      if (fim) fim();
      return;
    }
    renderCartao();
  }

  function fecharRevisao() {
    $('est-modal-erro-rev').classList.remove('active');
    fila = null;
  }

  /* =============================================
     SEÇÃO "CADERNO DE ERROS"
  ============================================= */
  function filtrados() {
    const busca = filtro.busca.trim().toLowerCase();
    return doEdital().filter(er =>
      (!filtro.disc || er.disciplina_id === filtro.disc) &&
      (!filtro.topico || er.topico_id === filtro.topico) &&
      (!filtro.pdf || er.material_id === filtro.pdf) &&
      (!filtro.sub || er.subtopico_id === filtro.sub) &&
      (!filtro.ponto || chavePonto(er) === filtro.ponto) &&
      (!filtro.motivo || (filtro.motivo === 'acertos' ? acertou(er) : er.motivo === filtro.motivo)) &&
      (!filtro.situacao || (filtro.situacao === 'aberto' ? !er.dominado_em : filtro.situacao === 'completar' ? incompleto(er) : situacao(er) === filtro.situacao)) &&
      (!busca || `${textoDe(er.enunciado)} ${er.regra || ''} ${er.tec_id || ''} ${nomeTopico(er)}`.toLowerCase().includes(busca)));
  }

  function bannerLocal() {
    return remoto ? '' : `<div class="est-plano-banner">⚠️ A tabela <code>erros</code> ainda não existe no Supabase: rode o <code>supabase/erros.sql</code>. Até lá, o caderno fica só neste navegador.</div>`;
  }

  /* Os erros juntados por assunto, para o Desempenho (estudos.painel.js) e os testes (sem assunto, pelo item; sem item, pela disciplina),
     do que tem mais erros para o que tem menos. "Gabarito discutível" fica fora: não é erro seu. */
  const DIAS_PONTOS = 30;
  const chavePonto = er => [er.disciplina_id || er.disciplina_nome || '', er.topico_id || er.topico_nome || '', (er.topico_id && er.subtopico_id) || ''].join('|');
  function pontos(lista, periodo = '', h = hoje()) {
    const corte = somarDias(h, -DIAS_PONTOS), antes = somarDias(h, -2 * DIAS_PONTOS);
    const dia = er => (er.criado_em ? dataLocal(new Date(er.criado_em)) : '');
    const grupos = new Map();
    lista.filter(er => er.motivo !== 'gabarito' && !acerto(er)).forEach(er => {
      const k = chavePonto(er), d = dia(er);
      if (!grupos.has(k)) grupos.set(k, { k, itens: [], n: 0, recentes: 0, anteriores: 0, reerros: 0, dominados: 0, motivos: {} });
      const g = grupos.get(k);
      if (d > corte) g.recentes++;
      else if (d > antes) g.anteriores++;
      if (periodo && d <= corte) return;
      g.itens.push(er); g.n++;
      g.reerros += Math.max(0, (er.revisoes || 0) - (er.acertos || 0));
      if (er.dominado_em) g.dominados++;
      if (er.motivo) g.motivos[er.motivo] = (g.motivos[er.motivo] || 0) + 1;
    });
    return [...grupos.values()].filter(g => g.n)
      .map(g => ({ ...g, motivo: (Object.entries(g.motivos).sort((a, b) => b[1] - a[1])[0] || [null])[0] }))
      .sort((a, b) => b.n - a.n || b.reerros - a.reerros || b.recentes - a.recentes);
  }

  const nomePonto = er => nomeSub(er) || nomeTopico(er) || 'Sem tópico';
  function htmlItem(er) {
    const aberto = abertos.has(er.id);
    const m = motivo(er.motivo);
    const sit = situacao(er);
    const selo = sit === 'dominada' ? '<span class="est-erro-selo bom">✓ Dominada</span>'
      : sit === 'hoje' ? '<span class="est-erro-selo hoje">Revisar hoje</span>'
      : sit === 'fora' ? '<span class="est-erro-selo" title="Gabarito discutível: fica registrado, sem revisão nem estatística">Sem revisão</span>'
      : `<span class="est-erro-selo">Revisão ${fmtData(er.proxima)}</span>`;
    const txt = textoDe(er.enunciado);
    return `
      <article class="est-erro ${aberto ? 'aberto' : ''} ${fora(er) ? 'fora' : ''}">
        <header class="est-erro-cab">
          <div class="est-erro-ref">
            <span class="est-plano-tag">${esc(nomeDisc(er))}</span>
            <span class="est-erro-topico">${esc((modoMotor() && nomePdf(er)) || nomeTopico(er) || 'Sem tópico')}${nomeSub(er) ? ` <span class="est-erro-sub">› ${esc(nomeSub(er))}</span>` : ''}</span>
          </div>
          <div class="est-erro-selos">
            ${incompleto(er) ? `<button type="button" class="est-erro-selo completar" data-acao="editar" data-id="${esc(er.id)}" title="Falta ${[!er.motivo && !acerto(er) && 'o motivo', (!er.topico_id || !acharTopico(er.topico_id)) && 'o tópico'].filter(Boolean).join(' e ')}: clique para completar">✏️ Completar</button>` : ''}
            ${fora(er) ? '<span class="est-erro-selo fora" title="Assunto de um edital desativado que não está no edital ativo">Fora do edital</span>' : ''}
            ${acertou(er) ? `<span class="est-erro-selo motivo" title="Você acertou, mas quis rever. Só conta como erro se errar na revisão">${ROTULO_ACERTO[er.confianca] || '📌 Acertei, para rever'}</span>` : ''}
            ${m ? `<span class="est-erro-selo motivo" title="${esc(m.nome)}">${m.icone} ${esc(m.nome)}</span>` : ''}
            ${selo}
          </div>
        </header>
        ${aberto
          ? `<div class="est-erro-enunciado-ver">${sanitizar(er.enunciado)}</div>
             <dl class="est-erro-detalhes">
               <div><dt>Gabarito</dt><dd>${esc(rotuloOpcao(er.tipo, er.gabarito))}</dd></div>
               <div><dt>Sua resposta</dt><dd>${esc(rotuloOpcao(er.tipo, er.resposta))}</dd></div>
               <div><dt>Revisões</dt><dd>${er.revisoes ? `${er.acertos || 0} de ${er.revisoes} certas` : 'nenhuma ainda'}</dd></div>
               <div><dt>Registrado</dt><dd>${fmtData(er.criado_em)}</dd></div>
               ${er.confianca ? `<div><dt>Confiança</dt><dd>${esc((CONFIANCA.find(c => c[0] === er.confianca) || [])[1] || er.confianca)}</dd></div>` : ''}
               ${er.recorrencias ? `<div><dt>Recorrências</dt><dd>${er.recorrencias}</dd></div>` : ''}
             </dl>
             ${er.regra ? `<p class="est-erro-regra"><span>Regra</span>${esc(er.regra)}</p>` : ''}
             ${er.comentario ? `<details class="est-erro-coment"><summary>Comentário</summary><div class="est-erro-enunciado-ver">${sanitizar(er.comentario)}</div></details>` : ''}`
          : `<p class="est-erro-trecho">${esc(txt.length > 240 ? txt.slice(0, 240) + '…' : txt || '(imagem)')}</p>
             ${er.regra ? `<p class="est-erro-regra curta"><span>Regra</span>${esc(er.regra)}</p>` : ''}`}
        <footer class="est-erro-acoes">
          <button type="button" class="est-plano-btn sutil" data-acao="abrir" data-id="${er.id}" aria-expanded="${aberto}">${aberto ? 'Recolher' : 'Ver questão'}</button>
          <button type="button" class="est-plano-btn" data-acao="revisar-um" data-id="${er.id}">▶ Revisar</button>
          ${er.link ? `<a class="est-plano-btn sutil" href="${esc(er.link)}" target="_blank" rel="noopener">${!er.origem ? 'TEC' : 'Questão'} ↗</a>` : ''}
          <span class="est-erro-espaco"></span>
          <button type="button" class="est-plano-btn sutil" data-acao="editar" data-id="${er.id}">Editar</button>
          <button type="button" class="est-plano-btn sutil est-erro-excluir" data-acao="excluir" data-id="${er.id}">Excluir</button>
        </footer>
      </article>`;
  }

  // Filtros de PDF e subtópico (modo do motor), no lugar do de tópico
  function filtrosPdf(refD, todos) {
    const pdfs = refD ? window.estPlano.pdfsDaDisciplina(refD.d.id).filter(p => todos.some(x => x.material_id === p.id)) : [];
    const pdf = pdfs.find(p => p.id === filtro.pdf);
    const subs = pdf && window.estSub ? window.estSub.doTopico(pdf.item).filter(s => s.material_id === pdf.id && todos.some(x => x.subtopico_id === s.id)) : [];
    return `
        <select class="est-form-select" data-filtro="pdf" aria-label="PDF" ${refD ? '' : 'disabled'}>
          <option value="">${refD ? 'Todos os PDFs' : 'Escolha a disciplina'}</option>
          ${pdfs.map(p => `<option value="${esc(p.id)}" ${filtro.pdf === p.id ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}
        </select>
        <select class="est-form-select" data-filtro="sub" aria-label="Subtópico" ${pdf ? '' : 'disabled'}>
          <option value="">${pdf ? 'Todos os subtópicos' : 'Escolha o PDF'}</option>
          ${subs.map(s => `<option value="${esc(s.id)}" ${filtro.sub === s.id ? 'selected' : ''}>${esc(s.nome)}</option>`).join('')}
        </select>`;
  }

  function render() {
    const el = $('est-erros');
    if (!el) return;
    if (!carregado) { el.innerHTML = '<p class="est-plano-vazio">Carregando o caderno…</p>'; return; }
    const e = editalAtual();
    const todos = doEdital();
    const lista = filtrados().sort((a, b) => (b.criado_em || '').localeCompare(a.criado_em || ''));
    const paraHoje = pendentes(filtrados()).length;
    const semana = daSemana(filtrados()).length;
    const discs = e ? e.disciplinas.filter(d => todos.some(x => x.disciplina_id === d.id)) : [];
    const refD = filtro.disc && acharDisc(filtro.disc);
    const tops = refD ? refD.d.topicos.filter(t => todos.some(x => x.topico_id === t.id)) : [];
    const n = s => todos.filter(x => situacao(x) === s).length;

    el.innerHTML = `
      ${bannerLocal()}
      <div class="est-plano-topo">
        <div>
          <h2 class="est-plano-titulo">❌ Caderno de Erros</h2>
          <span class="est-plano-sub">${e ? esc(e.titulo) + ' · ' : ''}${modoMotor() ? 'cada questão errada volta em 2, 7 e 21 dias; três acertos seguidos e ela está dominada' : 'cada questão errada volta em 1, 7, 30 e 90 dias até você acertar todas as vezes'}</span>
        </div>
        <div class="est-plano-topo-acoes">
          <button type="button" class="est-plano-btn sutil" data-pn="desempenho">📈 Principais erros</button>
          <button type="button" class="est-plano-btn" data-acao="novo">＋ Registrar erro</button>
          <button type="button" class="est-plano-btn" data-acao="refazer-semana" ${semana ? '' : 'disabled'} title="Refaz todos os erros registrados nos últimos ${DIAS_SEMANA} dias (com os filtros desta tela), sem esperar a data marcada">↻ Refazer os da semana ${semana ? `(${semana})` : ''}</button>
          <button type="button" class="est-plano-btn primario" data-acao="revisar" ${paraHoje ? '' : 'disabled'}>▶ Revisar ${paraHoje ? `(${paraHoje})` : ''}</button>
        </div>
      </div>

      ${todos.length ? `
      <div class="est-plano-kpis">
        <div class="est-plano-kpi"><span>Registrados</span><strong>${todos.length}</strong></div>
        <div class="est-plano-kpi"><span>Para revisar hoje</span><strong>${n('hoje')}</strong></div>
        <div class="est-plano-kpi"><span>Em revisão</span><strong>${n('revisao')}</strong></div>
        <div class="est-plano-kpi"><span>Dominados</span><strong>${n('dominada')}</strong></div>
      </div>

      ${window.estPainel ? window.estPainel.htmlFaltam() : ''}

      <div class="est-erro-filtros" role="search">
        <input type="search" class="est-form-input" id="est-erro-busca" placeholder="Buscar no enunciado, na regra ou nº da questão" value="${esc(filtro.busca)}" aria-label="Buscar erros" />
        <select class="est-form-select" data-filtro="disc" aria-label="Disciplina">
          <option value="">Todas as disciplinas</option>
          ${discs.map(d => `<option value="${esc(d.id)}" ${filtro.disc === d.id ? 'selected' : ''}>${esc(d.nome)}</option>`).join('')}
        </select>
        ${modoMotor() ? filtrosPdf(refD, todos) : `
        <select class="est-form-select" data-filtro="topico" aria-label="Tópico" ${refD ? '' : 'disabled'}>
          <option value="">${refD ? 'Todos os tópicos' : 'Escolha a disciplina'}</option>
          ${tops.map(t => `<option value="${esc(t.id)}" ${filtro.topico === t.id ? 'selected' : ''}>${esc(t.nome.length > 70 ? t.nome.slice(0, 69) + '…' : t.nome)}</option>`).join('')}
        </select>`}
        <select class="est-form-select" data-filtro="motivo" aria-label="Motivo">
          <option value="">Todos os motivos</option>
          ${MOTIVOS.map(m => `<option value="${m.id}" ${filtro.motivo === m.id ? 'selected' : ''}>${m.icone} ${esc(m.nome)}</option>`).join('')}
          <option value="acertos" ${filtro.motivo === 'acertos' ? 'selected' : ''}>🎲 Acertei, mas quero rever</option>
        </select>
        <select class="est-form-select" data-filtro="situacao" aria-label="Situação">
          <option value="">Todas as situações</option>
          <option value="aberto" ${filtro.situacao === 'aberto' ? 'selected' : ''}>Abertos (não dominados)</option>
          <option value="completar" ${filtro.situacao === 'completar' ? 'selected' : ''}>✏️ A completar</option>
          <option value="hoje" ${filtro.situacao === 'hoje' ? 'selected' : ''}>Para revisar hoje</option>
          <option value="revisao" ${filtro.situacao === 'revisao' ? 'selected' : ''}>Em revisão</option>
          <option value="dominada" ${filtro.situacao === 'dominada' ? 'selected' : ''}>Dominadas</option>
        </select>
      </div>

      ${filtro.ponto && lista.length ? `<div class="est-erro-ponto-filtro">Só os erros de <strong>${esc(nomePonto(lista[0]))}</strong> <button type="button" class="est-plano-btn" data-acao="ponto" data-valor="${esc(filtro.ponto)}">✕ Ver todos</button></div>` : ''}
      <div class="est-erro-lista" id="est-erro-lista">
        ${lista.length ? lista.map(htmlItem).join('') : '<p class="est-plano-vazio">Nenhum erro com estes filtros.</p>'}
      </div>` : `
      <div class="est-plano-card est-erro-vazio">
        <p class="est-plano-texto">Ainda não há erros registrados${e ? ' neste edital' : ''}.</p>
        <p class="est-plano-sub">Errou uma questão no Organiza, no Sensei ou no TEC? Copie o enunciado (ou tire um print), clique em <strong>＋ Registrar erro</strong> e cole. Marque o gabarito, o motivo do erro e a regra certa em uma frase. Também dá para registrar pela ficha do tópico (Edital Verticalizado) e pela janela de estudo.</p>
      </div>`}`;
    atualizarSelo();
  }

  // Número de questões para revisar hoje no item do menu
  function atualizarSelo() {
    const item = document.querySelector('.est-sidebar-item[data-section="erros"]');
    if (!item) return;
    let selo = item.querySelector('.est-erro-contador');
    const n = carregado ? pendentes(doEdital()).length : 0;
    if (!n) { if (selo) selo.remove(); return; }
    if (!selo) {
      selo = document.createElement('span');
      selo.className = 'est-erro-contador';
      item.appendChild(selo);
    }
    selo.textContent = n;
    selo.title = `${n} questão${n === 1 ? '' : 'ões'} para revisar hoje`;
  }

  function renderTudo() {
    if (typeof currentSection !== 'undefined' && currentSection === 'erros') render();
    else atualizarSelo();
    if (window.estPainel) window.estPainel.atualizar();
    if (window.estEdital && ((typeof currentSection !== 'undefined' && currentSection === 'edital') || document.querySelector('#est-ed-ficha.aberta'))) window.estEdital.render();
  }

  /* Bloco da ficha lateral do tópico (estudos.edital.js) */
  function blocoFicha(eId, dId, tId) {
    const lista = erros.filter(x => x.topico_id === tId);
    const hojeN = lista.filter(x => situacao(x) === 'hoje').length;
    const dom = lista.filter(x => situacao(x) === 'dominada').length;
    const arg = JSON.stringify({ discId: dId, topicoId: tId }).replace(/"/g, '&quot;');
    return `
      <section class="est-ed-ficha-bloco">
        <h3>Caderno de erros</h3>
        ${lista.length
          ? `<p class="est-ed-ficha-resumo">${lista.length} quest${lista.length === 1 ? 'ão' : 'ões'} no caderno${hojeN ? ` · <strong>${hojeN} para revisar hoje</strong>` : ''}${dom ? ` · ${dom} dominada${dom === 1 ? '' : 's'}` : ''}</p>`
          : '<p class="est-ed-ficha-vazio">Nenhum erro registrado neste tópico.</p>'}
        <div class="est-ed-ficha-linha">
          <button type="button" class="est-plano-btn" onclick="estErros.novo(${arg})">＋ Registrar erro</button>
          ${lista.length ? `<button type="button" class="est-ed-link" onclick="estErros.verTopico('${esc(dId)}', '${esc(tId)}')">Ver no caderno</button>` : ''}
          ${hojeN ? `<button type="button" class="est-ed-link" onclick="estErros.revisarTopico('${esc(tId)}')">▶ Revisar agora</button>` : ''}
        </div>
      </section>`;
  }

  function verTopico(dId, tId) {
    verFiltro({ disc: dId, topico: tId });
  }

  // Abre o caderno já filtrado (Início, Desempenho e ficha do tópico)
  function verFiltro(f) {
    filtro = { disc: '', topico: '', pdf: '', sub: '', motivo: '', situacao: '', busca: '', ponto: '', ...f };
    if (window.estEdital) window.estEdital.fecharFicha();
    navigateTo('erros');
  }

  function revisarTopico(tId) {
    revisar(pendentes(erros.filter(x => x.topico_id === tId)).map(x => x.id));
  }

  /* =============================================
     AVISOS
  ============================================= */
  async function mudarAssunto(ids, subId) {
    for (const id of ids) {
      const er = erros.find(x => x.id === id);
      if (!er) continue;
      er.subtopico_id = subId || null;
      await gravar(er);
    }
    renderTudo();
  }

  function toast(msg) {
    if (window.estPlano && window.estPlano.aviso) window.estPlano.aviso(msg);
  }
  const aviso = toast;

  /* =============================================
     EVENTOS
  ============================================= */
  function init() {
    if (!$('est-modal-erro')) return;

    // A seção é desenhada quando o menu a abre (navigateTo → estPlano.renderSecao)
    if (window.estPlano && window.estPlano.renderSecao) {
      const original = window.estPlano.renderSecao;
      window.estPlano.renderSecao = secao => { original(secao); if (secao === 'erros') render(); };
    }

    const sec = $('est-erros');
    sec.addEventListener('click', async ev => {
      const b = ev.target.closest('[data-acao]');
      if (!b) return;
      const id = b.dataset.id;
      switch (b.dataset.acao) {
        case 'novo': novo(filtro.disc ? { discId: filtro.disc, topicoId: filtro.topico } : {}); break;
        case 'revisar': revisar(); break;
        case 'refazer-semana': revisar(daSemana(filtrados()).map(x => x.id)); break;
        case 'revisar-um': revisar([id]); break;
        case 'editar': editar(id); break;
        case 'abrir':
          abertos.has(id) ? abertos.delete(id) : abertos.add(id);
          render();
          break;
        case 'ponto':
          filtro.ponto = filtro.ponto === b.dataset.valor ? '' : b.dataset.valor;
          if (filtro.ponto) Object.assign(filtro, { topico: '', pdf: '', sub: '', motivo: '', situacao: '', busca: '' });
          render();
          if (filtro.ponto) $('est-erro-lista').scrollIntoView({ block: 'center' });
          break;
        case 'excluir':
          if (!(await window.customConfirm('Excluir esta questão do caderno de erros?'))) return;
          await apagar(id);
          renderTudo();
          break;
      }
    });
    sec.addEventListener('change', ev => {
      const campo = ev.target.dataset.filtro;
      if (!campo) return;
      filtro[campo] = ev.target.value;
      if (['disc', 'topico', 'pdf', 'sub'].includes(campo)) filtro.ponto = '';
      if (campo === 'disc') { filtro.topico = ''; filtro.pdf = ''; filtro.sub = ''; }
      if (campo === 'pdf') filtro.sub = '';
      render();
    });
    let atraso = null;
    sec.addEventListener('input', ev => {
      if (ev.target.id !== 'est-erro-busca') return;
      clearTimeout(atraso);
      atraso = setTimeout(() => {
        filtro.busca = ev.target.value;
        const pos = ev.target.selectionStart;
        render();
        const campo = $('est-erro-busca');
        campo.focus();
        campo.setSelectionRange(pos, pos);
      }, 250);
    });

    // Formulário
    prepararEditor($('est-erro-enunciado'), detectar);
    prepararEditor($('est-erro-comentario'));
    $('est-modal-erro').addEventListener('click', ev => {
      if (ev.target.id === 'est-modal-erro') return fecharForm();
      const b = ev.target.closest('button[data-campo]');
      if (!b || !form) return;
      const v = b.dataset.valor;
      form[b.dataset.campo] = form[b.dataset.campo] === v ? null : v;
      renderOpcoes();
    });
    document.querySelectorAll('input[name="est-erro-tipo"]').forEach(r =>
      r.addEventListener('change', () => { if (r.checked) mudarTipo(r.value); }));
    $('est-erro-disc').addEventListener('change', () => preencherTopicos(''));
    $('est-erro-topico').addEventListener('change', () => preencherSubs(''));
    $('est-erro-sub').addEventListener('change', async ev => {
      if (ev.target.value !== '+') return;
      const tId = $('est-erro-topico').value;
      preencherSubs('');
      const s = await window.estSub.novoPerguntando(tId);   // confere nome repetido ou parecido
      if (s && form && $('est-erro-topico').value === tId) preencherSubs(s.id);
    });
    $('est-erro-origem').addEventListener('change', mudarOrigem);
    $('est-erro-tec').addEventListener('change', ev => detectar(ev.target.value));
    $('est-erro-form').addEventListener('submit', ev => { ev.preventDefault(); salvarForm(false); });
    $('est-erro-outro').addEventListener('click', () => salvarForm(true));
    $('est-erro-cancelar').addEventListener('click', fecharForm);
    $('est-modal-erro-close').addEventListener('click', fecharForm);

    // Revisão
    $('est-modal-erro-rev').addEventListener('click', ev => {
      if (ev.target.id === 'est-modal-erro-rev') return fecharRevisao();
      const b = ev.target.closest('[data-acao]');
      if (!b || !fila) return;
      if (b.dataset.acao === 'responder') responder(b.dataset.valor);
      else if (b.dataset.acao === 'proxima') proxima();
      else if (b.dataset.acao === 'pular') { fila.respondida = null; proxima(); }
      else if (b.dataset.acao === 'fechar-rev') fecharRevisao();
    });

    // Janela de estudo: registra o erro no tópico que está aberto
    const botaoSessao = $('est-sessao-erro');
    if (botaoSessao) botaoSessao.addEventListener('click', () => {
      const c = window.estSessao && window.estSessao.contexto();
      const e = editalAtual();
      const d = c && e && e.disciplinas.find(x => x.nome === c.disc);
      const t = d && d.topicos.find(x => x.nome === c.topico);
      novo({ discId: d ? d.id : '', topicoId: t ? t.id : '', subtopicoId: (c && c.subtopicoId) || '' });
    });

    carregar();
  }

  /* =============================================
     ORGANIZAQUEST: o userscript ferramentas/organizaquest/salvar-erro.user.js (Tampermonkey) entrega aqui,
     por postMessage da própria página, a questão gravada com um clique no site. Cada item vem com id e rev;
     a confirmação só sai depois de gravar, e o mesmo item pode voltar com o motivo ou a regra.
  ============================================= */
  const NOMES_ORIGEM = 'est_erros_nome_origem';   // id do erro → "Disciplina - Assunto" como o Organiza chama
  const lerNomes = () => { try { return JSON.parse(localStorage.getItem(NOMES_ORIGEM)) || {}; } catch { return {}; } };
  const txt = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

  // Disciplina, item e assunto do edital ativo mais parecidos com os nomes do Organiza
  function destinoDe(nome) {
    const e = editalAtual();
    const s = e && window.estCadernos ? window.estCadernos.sugerir(e, nome) : {};
    const d = e && e.disciplinas.find(x => x.id === s.discId);
    const t = d && d.topicos.find(x => x.id === s.topicoId);
    const sub = t && s.subtopicoId && window.estSub ? window.estSub.porId(s.subtopicoId) : null;
    return { e, d, t, sub };
  }

  function aplicarDestino(er, { e, d, t, sub }) {
    er.edital_id = e ? e.id : null;
    er.disciplina_id = d ? d.id : null;
    if (d) er.disciplina_nome = d.nome;
    er.topico_id = t ? t.id : null;
    if (t) er.topico_nome = t.nome;
    if (window.estSub && window.estSub.temErros()) er.subtopico_id = sub ? sub.id : null;
    if (modoMotor()) {
      const pdfs = d ? window.estPlano.pdfsDaDisciplina(d.id) : [];
      const pdf = pdfs.find(p => sub && p.id === sub.material_id) || pdfs.find(p => t && p.item === t.id);
      er.material_id = pdf ? pdf.id : null;
    }
  }

  /* O usuário escolheu o tópico de um erro vindo do Organiza: a ligação do nome fica lembrada e vale
     também para os outros erros com o mesmo nome que ainda estão sem tópico */
  async function ligarNome(er) {
    const nomes = lerNomes(), nome = nomes[er.id];
    if (!nome || !window.estCadernos) return;
    window.estCadernos.lembrar(nome, { discId: er.disciplina_id, topicoId: er.topico_id, subtopicoId: er.subtopico_id });
    for (const x of erros.filter(y => y !== er && !y.topico_id && nomes[y.id] === nome)) {
      aplicarDestino(x, destinoDe(nome));
      await gravar(x);
    }
  }

  /* Assuntos dos erros (com os nomes do Organiza) que não têm tópico no edital ativo:
     [{ disc, topico, ids }]. Entram no edital quando o usuário manda (adicionarAoEdital). */
  const nomeIgual = (a, b) => normNome(a) === normNome(b);
  const normNome = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^\s*\d+(\.\d+)*[.)]?\s+/, '').replace(/\s+/g, ' ').trim().toLowerCase();
  function faltamNoEdital() {
    const e = editalAtual();
    if (!e || e.status === 'desativado') return [];
    const g = new Map();
    erros.forEach(er => {
      if ((er.edital_id && er.edital_id !== e.id) || (er.topico_id && acharTopico(er.topico_id))) return;
      const disc = nomeDisc(er), topico = er.topico_nome;
      if (!topico || disc === 'Sem disciplina') return;
      const k = normNome(disc) + '|' + normNome(topico);
      if (!g.has(k)) g.set(k, { disc, topico, ids: [] });
      g.get(k).ids.push(er.id);
    });
    return [...g.values()];
  }

  async function adicionarAoEdital() {
    const e = editalAtual(), faltam = faltamNoEdital();
    let feitos = 0, falhou = false;
    for (const f of faltam) {
      let d = e.disciplinas.find(x => nomeIgual(x.nome, f.disc));
      const base = Date.now() + '_o' + String(feitos).padStart(3, '0');
      if (!d) {
        d = { id: 'd_' + base, nome: f.disc, ordem: null, topicos: [] };
        const { error } = await sb.from('disciplinas').insert({ id: d.id, edital_id: e.id, nome: d.nome });
        if (error) { console.error(error); falhou = true; break; }
        e.disciplinas.push(d);
      }
      let t = d.topicos.find(x => nomeIgual(x.nome, f.topico));
      if (!t) {
        t = { id: 't_' + base, nome: f.topico, estudado: false, questoesFeitas: 0, questoesCertas: 0, tecLink: '', tempoGasto: 0, origem: null };
        const { error } = await sb.from('topicos').insert({ id: t.id, disciplina_id: d.id, nome: t.nome, estudado: false, questoes_feitas: 0, questoes_certas: 0, tec_link: '', tempo_gasto: 0 });
        if (error) { console.error(error); falhou = true; break; }
        d.topicos.push(t);
      }
      for (const id of f.ids) {
        const er = erros.find(x => x.id === id);
        Object.assign(er, { edital_id: e.id, disciplina_id: d.id, disciplina_nome: d.nome, topico_id: t.id, topico_nome: t.nome });
        if (!(await gravar(er))) falhou = true;
      }
      feitos++;
    }
    saveEditais();
    renderTudo();
    toast(falhou ? 'Nem tudo foi gravado no servidor. Confira a conexão, recarregue a página e tente de novo.' : `${feitos} assunto${feitos === 1 ? '' : 's'} no edital.`);
  }

  async function receber(it) {
    if (!it || !/^err_[a-z0-9]{8,40}$/.test(it.id)) return false;
    const doTec = it.origem === 'tec';   // no banco, origem vazia = TEC
    const tipo = it.tipo === 'ce' ? 'ce' : 'me';
    const opcao = v => (OPCOES[tipo].some(o => o[0] === v) ? v : null);
    const gabarito = opcao(it.gabarito), codigo = txt(it.codigo, 40), h = hoje();
    const quando = isNaN(new Date(it.em)) ? new Date() : new Date(it.em);
    const naSorte = !!it.acerto && it.resposta === it.gabarito, conf = ['chute', 'duvida'].includes(it.confianca) ? it.confianca : null;
    const mot = motivo(it.motivo) ? it.motivo : null, regra = txt(it.regra, 1000);
    if (!gabarito) return false;
    const nome = [txt(it.disciplina, 200), txt(it.assunto, 300)].filter(Boolean).join(' - ');
    const e0 = editalAtual();
    let er = erros.find(x => x.id === it.id) ||
      (codigo && erros.find(x => (doTec ? !x.origem || x.origem === 'tec' : x.origem === 'organizaquest') && x.tec_id === codigo && x.edital_id === (e0 ? e0.id : null)));
    const novoErro = !er;
    const antes = er ? { ...er } : null;
    if (novoErro) {
      er = { id: it.id, etapa: 0, proxima: somarDias(h, INTERVALOS[0]), revisoes: 0, acertos: 0, ultima_revisao: null, dominado_em: null,
        criado_em: quando.toISOString(), tec_id: codigo || null, link: doTec && /^\d{3,12}$/.test(codigo) ? `https://www.tecconcursos.com.br/questoes/${codigo}` : null, tipo, gabarito, resposta: opcao(it.resposta), motivo: null, regra: null,
        enunciado: sanitizar(it.enunciado), comentario: null, origem: doTec ? null : 'organizaquest', atividade_id: null,
        disciplina_nome: txt(it.disciplina, 200) || null, topico_nome: txt(it.assunto, 300) || null };
      aplicarDestino(er, destinoDe(nome));
      if (naSorte) er.confianca = conf;
      else if (modoMotor()) er.confianca = null;
    } else if (naSorte && er.id !== it.id) {
      // Já está no caderno e agora acertou sem certeza: não conta como revisão certa, só volta logo
      const amanha = somarDias(h, INTERVALOS[0]);
      er.dominado_em = null;
      er.etapa = Math.min(er.etapa || 0, INTERVALOS.length - 1);
      if (er.motivo !== 'gabarito' && (!er.proxima || er.proxima > amanha)) er.proxima = amanha;
    } else if (er.id !== it.id && dataLocal(quando) > [er.ultima_revisao || '', er.criado_em ? dataLocal(new Date(er.criado_em)) : ''].sort()[1]) {
      // A mesma questão, errada de novo em outro dia: conta como revisão errada
      er.resposta = opcao(it.resposta);
      aplicarResposta(er, er.resposta === er.gabarito ? null : er.resposta);
    }
    if (naSorte && er.id === it.id) er.confianca = conf;
    if (mot || er.id === it.id) er.motivo = mot;
    if (regra) er.regra = regra;
    if (modoMotor() && (novoErro || antes.motivo !== er.motivo) && !er.revisoes) {
      Object.assign(er, window.estMotorErros.agendar({ motivo: er.motivo, recorrencias: er.recorrencias || 0 }, h) || { proxima: null });
    }
    if (novoErro) erros.push(er);
    if (!(await gravar(er))) {
      if (novoErro) erros = erros.filter(x => x !== er); else Object.assign(er, antes);
      return false;
    }
    if (nome) try { localStorage.setItem(NOMES_ORIGEM, JSON.stringify({ ...lerNomes(), [er.id]: nome })); } catch { /* só conveniência */ }
    renderTudo();
    if (novoErro) toast(`${naSorte ? 'Questão para rever' : 'Erro'} do ${doTec ? 'TEC' : 'OrganizaQuest'} gravad${naSorte ? 'a' : 'o'}: ${nomeSub(er) || nomeTopico(er) || nomeDisc(er)}.`);
    return true;
  }

  // Um de cada vez, para o motivo não passar na frente da questão
  let entrega = Promise.resolve();
  window.addEventListener('message', ev => {
    if (ev.source !== window || ev.origin !== location.origin || !ev.data) return;
    if (ev.data.tipo === 'organiza-erro-oi') avisarPronto();
    // 'erro-externo' = outros sites (TEC). Tipo próprio: um painel antigo ignora, e a questão espera na fila
    if (ev.data.tipo === 'organiza-erro' || ev.data.tipo === 'erro-externo' || ev.data.tipo === 'questao-rever') {
      const it = ev.data.item;
      entrega = entrega.then(() => receber(it)).then(ok => { if (ok) window.postMessage({ tipo: 'organiza-erro-ok', id: it.id, rev: it.rev }, location.origin); })
        .catch(e => console.error('Erro do OrganizaQuest não gravado:', e));
    }
  });
  // Só recebe com o caderno, o edital, os assuntos e os PDFs carregados (é por eles que o erro acha o tópico)
  let esperando = null;
  function avisarPronto() {
    clearTimeout(esperando);
    if (carregado && editalAtual() && window.estPlano && window.estPlano.carregado()) window.postMessage({ tipo: 'organiza-erro-pronto' }, location.origin);
    else esperando = setTimeout(avisarPronto, 500);
  }

  document.addEventListener('DOMContentLoaded', init);

  // Resumo de véspera: editar a regra de um erro
  async function atualizarRegra(id, regra) {
    const er = erros.find(x => x.id === id);
    if (!er) return false;
    er.regra = regra;
    const ok = await gravar(er);
    renderTudo();
    return ok;
  }

  // C2: itens vencidos hoje no edital ativo (o card "Revisão de erros" do plano)
  const vencidosHoje = () => (carregado ? pendentes(doEdital()) : []);

  window.estErros = { novo, editar, revisar, revisarTopico, verTopico, blocoFicha, render, copiarPara, temErro, vencidosHoje, modoMotor, atualizarRegra,
    todos: () => erros, mudarAssunto, pontos, lerRespostas,
    // Para o Início e o Desempenho (estudos.painel.js)
    pronto: () => carregado, motivos: MOTIVOS, doEdital, pendentes, daSemana, incompleto, nomeDisc, nomePonto, chavePonto, acharTopico, verFiltro, acerto,
    faltamNoEdital, adicionarAoEdital };
})();
