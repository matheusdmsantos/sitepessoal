/* ─── js/estudos.painel.js — Início e Desempenho, montados do Caderno de Erros ───
 *
 * Quem planeja o estudo é o Organiza; o Painel cuida do que foi errado, do que precisa ser
 * revisto e das regras aprendidas. O Início diz o que fazer hoje; o Desempenho mostra os
 * principais erros. Nada é gravado aqui: tudo é recalculado da tabela erros.
 *
 * "Gabarito discutível" e acerto no chute (estErros.acerto) ficam fora das contas: não são erros.
 * calcular() é pura (testes em ferramentas/testes/motor.html); a tela usa window.estErros.
 */
(function () {
  const SEMANAS = 12, VISTOS = 8, POUCOS = 10, REGRAS = 5;
  const PERIODOS = [['', 'Tudo'], ['90', '90 dias'], ['30', '30 dias'], ['7', '7 dias']];
  // Rampa azul do menos para o mais, a mesma do estudos.plano.js (validada no fundo #222640)
  const RAMPA = ['#256abf', '#3987e5', '#6da7ec', '#9ec5f4', '#cde2fb'];
  const TEXTO = ['#fff', '#fff', '#141624', '#141624', '#141624'];

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const pl = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const dm = d => d.slice(8, 10) + '/' + d.slice(5, 7);
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const mais = (dia, n) => { const d = new Date(dia + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };

  /* itens: [{ dia, disc, chave, nome, motivo, regra, revisoes, acertos, dominado }]
     periodo: dias para trás ('' = tudo); disc: nome da disciplina ('' = todas); h: hoje (AAAA-MM-DD) */
  function calcular(itens, { periodo = '', disc = '', h }) {
    const validos = itens.filter(x => x.motivo !== 'gabarito');
    const n = Number(periodo) || 0;
    const noPeriodo = (x, de, ate) => x.dia > de && x.dia <= ate;
    const daDisc = validos.filter(x => !disc || norm(x.disc) === norm(disc));
    const recorte = lista => (n ? lista.filter(x => noPeriodo(x, mais(h, -n), h)) : lista);
    const lista = recorte(daDisc);
    const juntar = (l, chave, nome) => {
      const g = new Map();
      l.forEach(x => {
        const k = chave(x);
        if (!g.has(k)) g.set(k, { chave: k, nome: nome(x), disc: x.disc, n: 0, reerros: 0, dominados: 0, motivos: {} });
        const y = g.get(k);
        y.n++;
        y.reerros += Math.max(0, x.revisoes - x.acertos);
        if (x.dominado) y.dominados++;
        if (x.motivo) y.motivos[x.motivo] = (y.motivos[x.motivo] || 0) + 1;
      });
      return [...g.values()].sort((a, b) => b.n - a.n || b.reerros - a.reerros || a.nome.localeCompare(b.nome));
    };
    const segunda = mais(h, -((new Date(h + 'T12:00:00').getDay() + 6) % 7));
    const semanas = Array.from({ length: SEMANAS }, (_, i) => {
      const inicio = mais(segunda, -7 * (SEMANAS - 1 - i)), fim = mais(inicio, 6);
      return { inicio, fim, n: daDisc.filter(x => x.dia >= inicio && x.dia <= fim).length };
    });
    const soma = f => lista.reduce((a, x) => a + f(x), 0);
    const revisoes = soma(x => x.revisoes), acertos = soma(x => x.acertos);
    return {
      total: lista.length,
      // Só há comparação com um período de tamanho definido e com dados no anterior
      anterior: n ? daDisc.filter(x => noPeriodo(x, mais(h, -2 * n), mais(h, -n))).length : null,
      dominados: lista.filter(x => x.dominado).length,
      revisoes, acertoRevisao: revisoes ? Math.round(acertos / revisoes * 100) : null, reerros: revisoes - acertos,
      assuntos: juntar(lista, x => x.chave, x => x.nome),
      disciplinas: juntar(recorte(validos), x => norm(x.disc), x => x.disc),   // a lista não muda com o filtro
      motivos: Object.entries(lista.reduce((a, x) => { if (x.motivo) a[x.motivo] = (a[x.motivo] || 0) + 1; return a; }, {}))
        .map(([id, q]) => ({ id, n: q })).sort((a, b) => b.n - a.n),
      semMotivo: lista.filter(x => !x.motivo).length,
      semanas
    };
  }

  /* ---------- Dados da tela ---------- */
  let periodo = '', disc = '';
  const E = () => window.estErros;
  const edital = () => (typeof editaisData !== 'undefined' ? editaisData : []).find(e => e.id === currentEditalId);
  const itens = () => E().doEdital().filter(er => !E().acerto(er)).map(er => ({
    er, dia: er.criado_em ? dataLocal(new Date(er.criado_em)) : '', disc: E().nomeDisc(er), chave: E().chavePonto(er), nome: semNumero(E().nomePonto(er)),
    motivo: er.motivo || null, regra: er.regra || '', revisoes: er.revisoes || 0, acertos: er.acertos || 0, dominado: !!er.dominado_em
  }));
  const semNumero = s => s.replace(/^\s*\d+(\.\d+)*[.)]?\s+(?=\D)/, '');   // "1.2 Crase" → "Crase"
  const motivoDe = id => E().motivos.find(m => m.id === id) || { icone: '', nome: id };
  const principal = g => { const m = Object.entries(g.motivos).sort((a, b) => b[1] - a[1])[0]; return m ? motivoDe(m[0]) : null; };
  const balao = (v, l) => `data-v="${esc(v)}" data-l="${esc(l)}"`;
  const semErros = () => {
    const outros = E().todos().length;
    return `
      <div class="est-plano-card est-pn-vazio">
        <strong>Nenhum erro neste edital ainda</strong>
        <p class="est-plano-sub">Errou uma questão no OrganizaQuest? Clique em <b>Gravar erro</b> no popup e ela aparece aqui. Questões de outros lugares entram por <b>＋ Registrar erro</b>.</p>
        ${outros ? `<p class="est-plano-sub">Você tem ${pl(outros, 'erro registrado', 'erros registrados')} em outro edital: troque o edital na aba Edital Verticalizado para ver.</p>` : ''}
        <button type="button" class="est-plano-btn primario" data-pn="novo">＋ Registrar erro</button>
      </div>`;
  };

  /* Assuntos dos erros que ainda não estão no edital (os nomes vêm do Organiza) */
  function htmlFaltam() {
    const f = E().faltamNoEdital();
    if (!f.length) return '';
    return `
      <div class="est-plano-card est-pn-faltam">
        <div>
          <strong>📥 ${pl(f.length, 'assunto do Organiza ainda não está', 'assuntos do Organiza ainda não estão')} no edital</strong>
          <ul>${f.slice(0, 6).map(x => `<li>${esc(x.topico)} <small>${esc(x.disc)} · ${pl(x.ids.length, 'erro', 'erros')}</small></li>`).join('')}${f.length > 6 ? `<li><small>e mais ${f.length - 6}</small></li>` : ''}</ul>
          <p class="est-plano-sub">Se algum já existe com outro nome, abra o erro e escolha o tópico certo em vez de adicionar.</p>
        </div>
        <button type="button" class="est-plano-btn primario" data-pn="adicionar">＋ Adicionar ao edital</button>
      </div>`;
  }

  /* ---------- Início: o que fazer hoje ---------- */
  function renderInicio() {
    const el = $('est-painel-inicio');
    if (!el || !E()) return;
    if (!E().pronto()) { el.innerHTML = '<p class="est-plano-vazio">Carregando seus erros…</p>'; return; }
    const lista = E().doEdital();
    const hoje = E().pendentes(lista).length, completar = lista.filter(E().incompleto).length, semana = E().daSemana(lista).length;
    if (!lista.length) { el.innerHTML = semErros(); return; }
    const c = calcular(itens(), { h: dataLocal() });
    const fds = [0, 6].includes(new Date().getDay());
    const tarefa = (cls, n, titulo, texto, acao, rotulo) => `
      <article class="est-pn-tarefa ${n ? cls : 'feito'}">
        <strong class="est-pn-num">${n || '✓'}</strong>
        <div><h3>${titulo}</h3><p>${texto}</p></div>
        ${n ? `<button type="button" class="est-plano-btn ${cls === 'principal' ? 'primario' : ''}" data-pn="${acao}">${rotulo}</button>` : ''}
      </article>`;
    el.innerHTML = `
      <div class="est-pn-tarefas">
        ${tarefa(!fds || !semana ? 'principal' : '', hoje, 'Revisar hoje', hoje ? 'Questões do caderno que precisam voltar hoje.' : 'Nada para revisar hoje.', 'revisar', '▶ Começar')}
        ${tarefa(fds ? 'principal' : '', semana, 'Refazer os da semana', semana ? 'Questões gravadas nos últimos 7 dias, para refazer no fim de semana.' : 'Nada gravado nos últimos 7 dias.', 'semana', '↻ Refazer')}
        ${tarefa('', completar, 'Completar', completar ? 'Erros sem motivo ou sem tópico no edital.' : 'Todos os erros têm motivo e tópico.', 'completar', '✏️ Completar')}
      </div>
      ${htmlFaltam()}
      <div class="est-plano-card">
        <div class="est-pn-topo-card"><h2 class="est-plano-card-title">🎯 Seus assuntos com mais erros</h2><button type="button" class="est-plano-btn sutil" data-pn="desempenho">Ver desempenho ›</button></div>
        ${htmlAssuntos(c, 3, true)}
      </div>`;
  }

  /* Lista de assuntos: barra pelo nº de erros; clicar abre os erros dele no caderno */
  function htmlAssuntos(c, max, comResumo) {
    if (!c.assuntos.length) return '<p class="est-plano-vazio">Nenhum erro neste período.</p>';
    const topo = c.assuntos[0].n, porChave = new Map(itens().map(x => [x.chave, x.er]));
    return `<ol class="est-pn-lista">${c.assuntos.slice(0, max).map(g => {
      const m = principal(g), er = porChave.get(g.chave), t = er && er.topico_id && E().acharTopico(er.topico_id);
      return `<li>
        <button type="button" class="est-pn-linha" data-pn="assunto" data-valor="${esc(g.chave)}" ${balao(pl(g.n, 'erro', 'erros'), g.nome)}>
          <span class="est-pn-nome">${esc(g.nome)}<small>${esc([g.disc, m && `${m.icone} ${m.nome}`, g.reerros && `errou de novo ${g.reerros}×`, g.dominados && pl(g.dominados, 'dominado', 'dominados')].filter(Boolean).join(' · '))}</small></span>
          <span class="est-pn-barra"><i style="width:${g.n / topo * 100}%"></i></span>
          <strong>${g.n}</strong>
        </button>
        ${comResumo && t ? `<button type="button" class="est-plano-btn sutil" data-pn="resumo" data-valor="${esc(er.topico_id)}">📄 Resumo</button>` : ''}
      </li>`; }).join('')}</ol>`;
  }

  /* ---------- Desempenho ---------- */
  function htmlSemanas(c) {
    const W = 460, H = 190, base = 160, topo = 16, esq = 28, max = Math.max(4, ...c.semanas.map(s => s.n));
    const passo = Math.ceil(max / 4), teto = passo * 4, y = v => base - v / teto * (base - topo);
    const banda = (W - esq) / c.semanas.length, larg = Math.min(24, banda * 0.6), ult = c.semanas.length - 1;
    const maior = c.semanas.reduce((a, s, i) => (s.n >= c.semanas[a].n ? i : a), 0);
    return `<svg viewBox="0 0 ${W} ${H}" class="est-pn-svg" role="img" aria-label="Erros registrados por semana, nas últimas ${SEMANAS} semanas">
      ${[0, 1, 2, 3, 4].map(i => `<line class="est-viz-grade-linha" x1="${esq}" x2="${W}" y1="${y(i * passo)}" y2="${y(i * passo)}"/><text class="est-viz-eixo" x="${esq - 6}" y="${y(i * passo) + 4}" text-anchor="end">${i * passo}</text>`).join('')}
      ${c.semanas.map((s, i) => {
        const x = esq + banda * i + (banda - larg) / 2, t = y(s.n), r = Math.min(4, base - t);
        return `${s.n ? `<path class="est-viz-barra" d="M${x},${base}V${t + r}Q${x},${t} ${x + r},${t}H${x + larg - r}Q${x + larg},${t} ${x + larg},${t + r}V${base}Z"/>` : ''}
        ${s.n && (i === ult || i === maior) ? `<text class="est-viz-rotulo" x="${x + larg / 2}" y="${t - 5}" text-anchor="middle">${s.n}</text>` : ''}
        ${(ult - i) % 3 === 0 ? `<text class="est-viz-eixo" x="${x + larg / 2}" y="${H - 10}" text-anchor="middle">${dm(s.inicio)}</text>` : ''}
        <rect class="est-viz-hit" x="${esq + banda * i}" y="${topo}" width="${banda}" height="${base - topo}" ${balao(pl(s.n, 'erro', 'erros'), `${dm(s.inicio)} a ${dm(s.fim)}`)}/>`;
      }).join('')}</svg>`;
  }

  const barras = (linhas, vazio) => {
    if (!linhas.length) return `<p class="est-plano-vazio">${vazio}</p>`;
    const max = Math.max(...linhas.map(l => l.n)), total = linhas.reduce((a, l) => a + l.n, 0);
    return `<ul class="est-pn-lista">${linhas.map(l => `<li><button type="button" class="est-pn-linha ${l.ativa ? 'ativa' : ''}" data-pn="${l.acao}" data-valor="${esc(l.valor)}" ${l.acao === 'disc' ? `aria-pressed="${!!l.ativa}"` : ''} ${balao(`${pl(l.n, 'erro', 'erros')} (${Math.round(l.n / total * 100)}%)`, l.nome)}>
      <span class="est-pn-nome">${esc(l.nome)}</span><span class="est-pn-barra"><i style="width:${l.n / max * 100}%"></i></span><strong>${l.n}</strong></button></li>`).join('')}</ul>`;
  };

  /* Disciplina × motivo: onde cada tipo de erro se concentra */
  function htmlMapa(c) {
    const linhas = c.disciplinas.filter(d => (!disc || norm(d.nome) === norm(disc)) && Object.keys(d.motivos).length);
    const cols = E().motivos.filter(m => m.id !== 'gabarito' && linhas.some(d => d.motivos[m.id]));
    if (!linhas.length) return '<p class="est-plano-vazio">Marque o motivo dos erros para ver este quadro.</p>';
    const max = Math.max(...linhas.flatMap(d => Object.values(d.motivos)));
    const nivel = v => Math.min(4, Math.ceil(v / max * 5) - 1);
    return `<div class="est-pn-rolagem"><table class="est-pn-mapa">
      <thead><tr><th scope="col">Disciplina</th>${cols.map(m => `<th scope="col">${m.icone} ${esc(m.nome.split(' / ')[0])}</th>`).join('')}</tr></thead>
      <tbody>${linhas.map(d => `<tr><th scope="row">${esc(d.nome)}</th>${cols.map(m => {
        const v = d.motivos[m.id] || 0;
        return `<td>${v ? `<span style="background:${RAMPA[nivel(v)]};color:${TEXTO[nivel(v)]}" ${balao(pl(v, 'erro', 'erros'), `${d.nome} · ${m.nome}`)}>${v}</span>` : '<span class="zero">·</span>'}</td>`; }).join('')}</tr>`).join('')}</tbody>
    </table></div>`;
  }

  function htmlRegras(c) {
    const chaves = new Map(c.assuntos.map((g, i) => [g.chave, i]));
    const corte = periodo ? mais(dataLocal(), -Number(periodo)) : '';
    const l = itens().filter(x => x.regra.trim() && !x.dominado && x.motivo !== 'gabarito' && chaves.has(x.chave) && (!corte || x.dia > corte))
      .sort((a, b) => (b.revisoes - b.acertos) - (a.revisoes - a.acertos) || chaves.get(a.chave) - chaves.get(b.chave) || b.dia.localeCompare(a.dia));
    if (!l.length) return '<p class="est-plano-vazio">Escreva a regra certa ao gravar um erro e ela aparece aqui.</p>';
    return `<ul class="est-pn-regras">${l.slice(0, REGRAS).map(x => `<li>${esc(x.regra)}<small>${esc(x.nome)}</small></li>`).join('')}</ul>`;
  }

  function frase(c) {
    if (c.total < POUCOS) return `Ainda são poucos erros (${c.total}) para tirar conclusões. O quadro fica mais confiável conforme você grava.`;
    const g = c.assuntos[0], m = principal(g), mm = m && Math.max(...Object.values(g.motivos));
    const empate = c.assuntos.filter(x => x.n === g.n);
    if (empate.length > 1) return `Seus maiores pontos de atenção são ${empate.slice(0, 2).map(x => `<b>${esc(x.nome)}</b>`).join(' e ')}${empate.length > 2 ? ` (e mais ${empate.length - 2})` : ''}, com ${pl(g.n, 'erro', 'erros')} cada.`;
    return `Seu maior ponto de atenção é <b>${esc(g.nome)}</b>, com ${pl(g.n, 'erro', 'erros')}${m && mm > g.n / 2 ? `, na maioria por “${esc(m.nome.toLowerCase())}”` : ''}.`;
  }

  // Acertos sem certeza: entram nas revisões, não nas contas de erro
  function htmlSorte() {
    const n = E().doEdital().filter(E().acerto).length;
    return n ? `<p class="est-plano-sub">🎲 Além dos erros, você guardou ${pl(n, 'questão que acertou', 'questões que acertou')} sem ter certeza. <button type="button" class="est-plano-btn sutil" data-pn="sorte">Ver ›</button></p>` : '';
  }

  function renderDesempenho() {
    const el = $('est-plano-desempenho');
    if (!el || !E()) return;
    if (window.estPlano.ligarBalao) window.estPlano.ligarBalao(el);
    if (!E().pronto()) { el.innerHTML = '<p class="est-plano-vazio">Carregando seus erros…</p>'; return; }
    const todos = itens(), e = edital();
    if (disc && !todos.some(x => norm(x.disc) === norm(disc))) disc = '';
    const topo = `<div class="est-plano-topo"><div><h2 class="est-plano-titulo">📈 Desempenho</h2><span class="est-plano-sub">${e ? esc(e.titulo) + ' · ' : ''}o que o seu Caderno de Erros mostra</span></div></div>`;
    if (!todos.length) { el.innerHTML = topo + semErros() + htmlSorte(); return; }
    const c = calcular(todos, { periodo, disc, h: dataLocal() });
    const nomes = [...new Map(todos.map(x => [norm(x.disc), x.disc])).values()].sort((a, b) => a.localeCompare(b));
    const dif = c.anterior === null ? null : c.total - c.anterior;
    const kpi = (r, v, d, cls = '') => `<div class="est-plano-kpi ${cls}"><span>${r}</span><strong>${v}</strong><small>${d}</small></div>`;
    const card = (t, sub, corpo, cls = '') => `<div class="est-plano-card ${cls}"><h3 class="est-plano-card-title">${t}</h3>${sub ? `<p class="est-plano-sub">${sub}</p>` : ''}${corpo}</div>`;
    el.innerHTML = `
      ${topo}
      <div class="est-pn-filtros">
        <div class="est-erro-ops" role="group" aria-label="Período">${PERIODOS.map(([v, r]) => `<button type="button" class="est-erro-op ${periodo === v ? 'ativa' : ''}" data-pn="periodo" data-valor="${v}" aria-pressed="${periodo === v}">${r}</button>`).join('')}</div>
        <select class="est-form-select" data-pn-disc aria-label="Disciplina"><option value="">Todas as disciplinas</option>${nomes.map(n => `<option ${norm(n) === norm(disc) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      </div>
      <div class="est-pn-destaque">
        <div class="est-pn-heroi"><strong>${c.total}</strong><span>${c.total === 1 ? 'erro registrado' : 'erros registrados'}${dif === null ? '' : `<small>${!c.anterior ? `sem erros nos ${periodo} dias antes` : dif > 0 ? `▲ ${dif} a mais que nos ${periodo} dias antes` : dif < 0 ? `▼ ${-dif} a menos que nos ${periodo} dias antes` : `igual aos ${periodo} dias antes`}</small>`}</span></div>
        <p>${frase(c)}</p>
      </div>
      ${htmlSorte()}
      <div class="est-plano-kpis est-pn-kpis">
        ${kpi('Dominados', c.dominados, `${c.total ? Math.round(c.dominados / c.total * 100) : 0}% dos erros`)}
        ${kpi('Acerto nas revisões', c.acertoRevisao === null ? '—' : c.acertoRevisao + '%', c.revisoes ? pl(c.revisoes, 'revisão feita', 'revisões feitas') : 'nenhuma revisão ainda')}
        ${kpi('Errou de novo', c.reerros, c.reerros === 1 ? 'vez, ao revisar' : 'vezes, ao revisar')}
        ${kpi('Assuntos com erro', c.assuntos.length, pl(disc ? 1 : c.disciplinas.length, 'disciplina', 'disciplinas'))}
      </div>
      ${card('🎯 Seus principais erros', 'Clique num assunto para ver as questões. A conta é de erros gravados: assunto mais treinado também tende a somar mais.', htmlAssuntos(c, VISTOS) + (c.assuntos.length > VISTOS ? `<p class="est-plano-sub">E mais ${pl(c.assuntos.length - VISTOS, 'assunto', 'assuntos')} com menos erros.</p>` : ''))}
      <div class="est-pn-duas">
        ${card('🧠 Por que você erra', c.semMotivo ? `${pl(c.semMotivo, 'erro está sem motivo e não entra', 'erros estão sem motivo e não entram')} aqui.` : '', barras(c.motivos.map(m => ({ n: m.n, nome: `${motivoDe(m.id).icone} ${motivoDe(m.id).nome}`, acao: 'motivo', valor: m.id })), 'Nenhum erro com motivo neste período.'))}
        ${card('📚 Por disciplina', 'Clique para filtrar o painel.', barras(c.disciplinas.map(d => ({ n: d.n, nome: d.nome, acao: 'disc', valor: d.nome, ativa: norm(d.nome) === norm(disc) })), 'Nenhum erro neste período.'))}
        ${card('🗓️ Erros por semana', `Últimas ${SEMANAS} semanas${disc ? ' · ' + esc(disc) : ''}. O período escolhido acima não muda este gráfico.`, htmlSemanas(c))}
        ${card('📌 Regras para reler', 'As que você mais errou de novo, depois as dos assuntos com mais erros.', htmlRegras(c))}
      </div>
      ${card('🔎 Onde cada tipo de erro se concentra', 'Quantos erros por disciplina e motivo. Mais claro = mais erros.', htmlMapa(c))}`;
  }

  /* ---------- Ligações ---------- */
  function atualizar() {
    const s = typeof currentSection !== 'undefined' ? currentSection : '';
    if (s === 'inicio') renderInicio();
    if (s === 'desempenho') renderDesempenho();
  }

  async function agir(b) {
    const v = b.dataset.valor;
    switch (b.dataset.pn) {
      case 'novo': E().novo({}); break;
      case 'revisar': E().revisar(E().pendentes(E().doEdital()).map(x => x.id)); break;
      case 'semana': E().revisar(E().daSemana(E().doEdital()).map(x => x.id)); break;
      case 'completar': E().verFiltro({ situacao: 'completar' }); break;
      case 'desempenho': navigateTo('desempenho'); break;
      case 'assunto': E().verFiltro({ ponto: v }); break;
      case 'motivo': E().verFiltro({ motivo: v }); break;
      case 'sorte': E().verFiltro({ motivo: 'acertos' }); break;
      case 'resumo': { const r = E().acharTopico(v); if (r) window.estSessao.abrirResumo(r.d.nome, r.t.nome); break; }
      case 'periodo': periodo = v; renderDesempenho(); break;
      case 'disc': disc = norm(disc) === norm(v) ? '' : v; renderDesempenho(); break;
      case 'adicionar': b.disabled = true; await E().adicionarAoEdital(); break;
    }
  }

  function init() {
    if (!$('est-painel-inicio') || !window.estPlano) return;
    const original = window.estPlano.renderSecao;
    window.estPlano.renderSecao = s => { original(s); if (s === 'inicio') renderInicio(); if (s === 'desempenho') renderDesempenho(); if (s === 'edital' && window.estEdital) window.estEdital.render(); };
    document.addEventListener('click', ev => { const b = ev.target.closest('[data-pn]'); if (b) agir(b); });
    document.addEventListener('change', ev => { if (ev.target.matches('[data-pn-disc]')) { disc = ev.target.value; renderDesempenho(); } });
  }
  document.addEventListener('DOMContentLoaded', init);

  window.estPainel = { calcular, atualizar, htmlFaltam };
})();
