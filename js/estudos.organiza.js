/* =============================================
   METAS DO ORGANIZA (estudos.organiza.js, window.estOrganiza)
   O Organiza (OrganizaFlux) entrega uma meta por vez, com prazo (7 dias por padrão) e atividades de
   prioridade A, B ou C. Aqui ficam a meta em andamento e, em cada atividade:
   - Registrar: tempo, feitas e certas (em partes, como no Flux); com item do edital, vira sessão no
     histórico e entra nos totais (estPlano.registrarSessao);
   - Entendi: uma ou duas frases, guardadas na atividade e acrescentadas ao resumo do assunto;
   - Errei: abre o Caderno de Erros no assunto, com a origem (OrganizaQuest) e a atividade;
   - Copiar observação: texto curto para o campo Observação do Flux.
   Concluiu antes do prazo: a tela sugere usar os dias que sobram na meta do Sensei (Cadernos do TEC).
   Tabelas em supabase/organiza.sql; sem elas, fica no navegador e sobe quando existirem.
============================================= */
(function () {
  const LOCAL = 'est_organiza';
  const DIAS_META = 7;            // prazo padrão do Flux
  const PALAVRAS_OBS = 100;       // o campo Observação do Flux é pequeno
  const TIPOS = [['diagnostico', 'Diagnóstico'], ['embasamento', 'Embasamento'], ['fixacao', 'Fixação'], ['revisao', 'Revisão'], ['simulado', 'Simulado'], ['outro', 'Outro']];
  const PRIORIDADES = [['A', 'A · essencial'], ['B', 'B · aprofundamento'], ['C', 'C · complementar']];

  let metas = [], ativs = [];
  let remoto = null;              // null: não carregado; true: tabelas; false: só neste navegador

  const sb = () => window.supabaseClient;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const aviso = m => (window.estPlano ? window.estPlano.aviso(m) : alert(m));
  const novoId = p => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const dl = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const hoje = () => dl(new Date());
  const mais = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return dl(d); };
  const diasEntre = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
  const ddmm = s => s.slice(8, 10) + '/' + s.slice(5, 7);
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const fmtMin = m => (window.estPlano ? window.estPlano.fmtMin(m) : m + ' min');
  const norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const vazio = h => !h || !h.trim() || h === '<p><br></p>';
  const nomeTipo = t => (TIPOS.find(x => x[0] === t) || [])[1] || '';
  const linkOk = l => /^https?:\/\//i.test(l || '');
  const editalAtivo = () => (typeof editaisData !== 'undefined' ? editaisData : []).find(e => e.id === currentEditalId);

  function acharTopico(tId) {
    for (const e of (typeof editaisData !== 'undefined' ? editaisData : [])) for (const d of e.disciplinas) {
      const t = d.topicos.find(x => x.id === tId);
      if (t) return { e, d, t };
    }
    return null;
  }

  /* ---------- contas (puras, testadas) ---------- */
  const totais = a => (a.registros || []).reduce((s, r) => ({ feitas: s.feitas + (r.feitas || 0), certas: s.certas + (r.certas || 0), minutos: s.minutos + (r.minutos || 0) }), { feitas: 0, certas: 0, minutos: 0 });

  // Andamento da meta: as A são as que travam a próxima (no Flux, B e C não travam)
  function andamento(meta, lista, h = hoje()) {
    const feitas = lista.filter(a => a.concluida_em).length;
    const as = lista.filter(a => a.prioridade === 'A');
    const asFeitas = as.filter(a => a.concluida_em).length;
    return { total: lista.length, feitas, as: as.length, asFeitas,
      essencialPronto: lista.length > 0 && asFeitas === as.length,
      faltam: diasEntre(h, meta.prazo), sobraram: meta.concluida_em ? diasEntre(meta.concluida_em, meta.prazo) : null };
  }

  // Um pedaço de texto que é só tipo, prioridade, duração, link ou enfeite da tela. null = é nome de atividade.
  function lerAtributo(t) {
    const n = norm(t);
    if (/^https?:\/\/\S+$/i.test(t)) return { link: t };
    if (/^\d+\s*%$/.test(n) || /^(pendente|em andamento|concluid[ao]|concluir( atividade)?|iniciar|registrar( parte)?|ignorar|adiar|abrir caderno|caderno|obrigatoria|recomendada|complementar|essencial|aprofundamento|flux da meta|avancar mais|atividades?|\d+)$/.test(n)) return {};
    let m = /^(?:prioridade\s*)?\(?([abc])\)?(?:\s*[-·:]\s*(?:obrigatoria|essencial|recomendada|aprofundamento|complementar))?$/.exec(n);
    if (m) return { prioridade: m[1].toUpperCase() };
    m = /^(?:(\d+)\s*h(?:oras?)?\s*(?:e\s*)?(\d+)?\s*(?:min(?:utos)?)?|(\d+)\s*min(?:utos)?)$/.exec(n);
    if (m) return { minutos_previstos: m[3] ? +m[3] : +m[1] * 60 + +(m[2] || 0) };
    if (/^revisao( teorica| de questoes| mista| questoes)?$/.test(n)) return { tipo: 'revisao' };
    const tp = TIPOS.find(x => norm(x[1]) === n);
    return tp ? { tipo: tp[0] } : null;
  }

  /* Texto copiado da meta do Flux (ou digitado): uma atividade por linha, "Disciplina - Assunto".
     Tipo, prioridade, duração e link valem na mesma linha (separados por | ou tabulação) ou nas linhas de
     baixo. Uma linha só com o nome de uma disciplina do edital vira a disciplina das próximas.
     Devolve { nome (da meta), atividades }. */
  function lerMeta(texto, disciplinas = []) {
    let nome = '', disc = '';
    const atividades = [], nomesDisc = disciplinas.map(norm);
    String(texto || '').split(/\r?\n/).forEach(linha => {
      let atual = null;
      const partes = linha.split(/\t|\s+\|\s+|\s+·\s+/).map(p => p.replace(/^[\s•○●◯✓✔☐☑*▪–-]+/, '').trim()).filter(Boolean);
      const soltos = {};
      partes.forEach(p => {
        const at = lerAtributo(p);
        if (at) { Object.assign(atual || soltos, at); return; }
        const m = /^meta\s*(\d+)\b/i.exec(p);
        if (m && !atividades.length) { nome = 'Meta ' + m[1]; return; }
        if (nomesDisc.includes(norm(p))) { if (atual) atual.nome = `${p} - ${atual.nome}`; else disc = p; return; }
        if (atual) { atual.nome += ' - ' + p; return; }
        const temDisc = disc && !nomesDisc.some(x => norm(p).startsWith(x + ' - '));
        atual = { nome: temDisc ? `${disc} - ${p}` : p, tipo: null, prioridade: 'A', minutos_previstos: null, link: null };
        atividades.push(atual);
      });
      const alvo = atual || atividades[atividades.length - 1];
      if (alvo) Object.assign(alvo, soltos);
    });
    return { nome, atividades };
  }

  /* Texto do campo Observação do Flux: placar, o que revisar (regra certa dos erros) e o que ficou
     entendido, num parágrafo só de até ~100 palavras. */
  function observacao(a, erros = []) {
    const t = totais(a);
    const ponto = s => String(s).replace(/\s+/g, ' ').trim().replace(/[.;]+$/, '');
    const cabeca = `${ponto(a.nome)}${t.feitas ? `: ${t.certas}/${t.feitas}` : ''}.`;
    const partes = [
      ['Revisar:', erros.map(e => e.regra).filter(Boolean).map(ponto)],
      ['Entendi:', (a.entendimentos || []).map(x => ponto(x.texto))]
    ];
    let txt = cabeca, sobra = 0;
    const palavras = s => s.split(/\s+/).filter(Boolean).length;
    partes.forEach(([rotulo, itens]) => {
      let bloco = '', n = 0;
      itens.forEach(i => {
        const mais1 = `${bloco ? '; ' : ' ' + rotulo + ' '}(${n + 1}) ${i}`;
        if (palavras(txt + bloco + mais1) > PALAVRAS_OBS) { sobra++; return; }
        bloco += mais1; n++;
      });
      if (bloco) txt += bloco + '.';
    });
    const semRegra = erros.filter(e => !e.regra).length;
    if (semRegra) txt += ` ${plural(semRegra, 'erro', 'erros')} sem regra anotada, rever.`;
    return { texto: txt, sobra };
  }

  /* ---------- dados ---------- */
  const semTabela = e => e && (e.code === '42P01' || e.code === 'PGRST205');
  const lerLocal = () => { try { return JSON.parse(localStorage.getItem(LOCAL)) || {}; } catch (e) { return {}; } };
  function gravarLocal() {
    try { localStorage.setItem(LOCAL, JSON.stringify({ metas, ativs })); return true; }
    catch (e) { aviso('Sem espaço neste navegador para guardar a meta. Rode o supabase/organiza.sql.'); return false; }
  }
  const semDono = ({ dono, ...l }) => l;

  // Busca de novo a cada abertura da seção: a meta pode ter mudado no outro aparelho
  async function carregar() {
    const [m, a] = await Promise.all([sb().from('curso_metas').select('*'), sb().from('curso_atividades').select('*')]);
    const erro = m.error || a.error;
    if (erro) {
      if (remoto && !semTabela(erro)) { aviso('Não deu para atualizar as metas: ' + erro.message); return; }   // fica o que já estava na tela
      if (!semTabela(erro)) throw erro;
      remoto = false;
      const l = lerLocal();
      metas = l.metas || []; ativs = l.ativs || [];
      return;
    }
    remoto = true;
    metas = m.data || []; ativs = a.data || [];
    const l = lerLocal();
    if ((l.metas || []).length) {
      const mm = l.metas.filter(x => !metas.some(y => y.id === x.id)), aa = (l.ativs || []).filter(x => !ativs.some(y => y.id === x.id));
      const r1 = mm.length ? await sb().from('curso_metas').upsert(mm.map(semDono)) : {};
      const r2 = !r1.error && aa.length ? await sb().from('curso_atividades').upsert(aa.map(semDono)) : {};
      if (!r1.error) metas.push(...mm);
      if (!r1.error && !r2.error) { ativs.push(...aa); localStorage.removeItem(LOCAL); }
      else aviso('As metas guardadas neste navegador ainda não subiram: ' + (r1.error || r2.error).message);
    }
  }

  function falhou(error) {
    console.error('Organiza: não gravou.', error);
    aviso('Não foi possível salvar no servidor: ' + error.message);
    return false;
  }

  async function mudarMeta(id, campos) {
    const m = metas.find(x => x.id === id);
    if (!m) return false;
    if (remoto) {
      const { error } = await sb().from('curso_metas').update(campos).eq('id', id);
      if (error) return falhou(error);
    }
    Object.assign(m, campos);
    return remoto ? true : gravarLocal();
  }

  /* Muda uma atividade a partir da versão do servidor (registros e entendimentos são listas: a cópia
     velha desta tela apagaria o que entrou pelo outro aparelho). fn recebe a atividade e devolve os campos. */
  async function mudarAtiv(id, fn) {
    const a = ativs.find(x => x.id === id);
    if (!a) return false;
    if (remoto) {
      if (!navigator.onLine) { aviso('Sem internet: nada foi salvo.'); return false; }
      const { data, error } = await sb().from('curso_atividades').select('*').eq('id', id).maybeSingle();
      if (error) return falhou(error);
      if (!data) { aviso('Esta atividade foi apagada em outro aparelho.'); return false; }
      Object.assign(a, data);
    }
    const campos = fn(a);
    if (remoto) {
      const { error } = await sb().from('curso_atividades').update(campos).eq('id', id);
      if (error) return falhou(error);
    }
    Object.assign(a, campos);
    return remoto ? true : gravarLocal();
  }

  const doEdital = () => { const e = editalAtivo(); return metas.filter(m => m.curso === 'organiza' && (!e || !m.edital_id || m.edital_id === e.id)); };
  const daMeta = id => ativs.filter(a => a.meta_id === id).sort((a, b) => a.prioridade.localeCompare(b.prioridade) || a.ordem - b.ordem);
  const errosDa = id => (window.estErros ? window.estErros.todos() : []).filter(e => e.atividade_id === id);

  /* ---------- resumo do assunto ---------- */
  const paragrafos = ts => ts.map(t => `<p>💡 ${esc(t).replace(/\r?\n/g, '<br>')}</p>`).join('');

  // Põe o bloco no fim da página do assunto (cria se faltar); sem assunto, nas anotações gerais do item
  function acrescentar(conteudo, titulo, bloco) {
    const pags = window.estSessao.separarPaginas(conteudo || '');
    let p = titulo ? pags.find(x => !x.semTitulo && norm(x.titulo) === norm(titulo)) : pags.find(x => x.semTitulo);
    if (!p) {
      p = { titulo: titulo || 'Anotações', html: '', semTitulo: !titulo };
      if (titulo) pags.push(p); else pags.unshift(p);
    }
    p.html = (vazio(p.html) ? '' : p.html) + bloco;
    return window.estSessao.juntarPaginas(pags.filter(x => !(x.semTitulo && vazio(x.html))));
  }

  /* Acrescenta ao resumo do item a partir da versão do servidor; se outro aparelho gravou no meio,
     lê de novo e repete. Não passa pelo salvarResumo do v5, que grava por cima sem conferir. */
  async function anexarAoResumo(topicoId, subtopicoId, textos) {
    const ref = acharTopico(topicoId);
    if (!ref || !textos.length || !navigator.onLine) return false;
    const sub = subtopicoId && window.estSub ? window.estSub.doRegistro(topicoId, subtopicoId) : null;
    const disc = ref.d.nome.trim(), top = ref.t.nome.trim(), key = makeResumoKey(ref.d.nome, ref.t.nome), bloco = paragrafos(textos);
    const tab = () => sb().from('resumos');
    for (let i = 0; i < 4; i++) {
      const { data, error } = await tab().select('id, conteudo, updated_at').eq('disciplina_nome', disc).eq('topico_nome', top).limit(1);
      if (error) { console.error('Organiza: não leu o resumo.', error); return false; }
      const atual = data[0];
      // Sem linha no servidor, parte do que este navegador já tem (resumo que nunca subiu)
      const html = acrescentar(atual ? atual.conteudo : (resumosMap[key] || {}).conteudo, sub ? sub.nome : '', bloco);
      const agora = new Date().toISOString();
      let id = atual && atual.id, r;
      if (atual) {
        const q = tab().update({ conteudo: html, updated_at: agora }).eq('id', id);
        r = await (atual.updated_at == null ? q.is('updated_at', null) : q.eq('updated_at', atual.updated_at)).select('id');
      } else {
        id = novoId('r');
        r = await tab().insert({ id, topico_id: ref.t.id, disciplina_nome: disc, topico_nome: top, conteudo: html, updated_at: agora }).select('id');
      }
      if (r.error) { console.error('Organiza: não gravou no resumo.', r.error); return false; }
      if (!r.data.length) continue;
      resumosMap[key] = { ...(resumosMap[key] || {}), id, conteudo: html, disciplina_nome: disc, topico_nome: top };
      try {
        const b = JSON.parse(localStorage.getItem('est_resumos_backup') || '{}');
        b[key] = html;
        localStorage.setItem('est_resumos_backup', JSON.stringify(b));
      } catch (e) { /* sem espaço: está no servidor */ }
      return true;
    }
    return false;
  }

  /* O que foi anotado ou registrado antes de ligar a atividade a um item (ou sem internet) segue
     para o resumo e para o histórico assim que der. Devolve false se algo ficou para trás. */
  async function enviarPendentes(id) {
    const a = ativs.find(x => x.id === id);
    if (!a || !a.topico_id || !acharTopico(a.topico_id)) return true;
    let ok = true;
    const ent = a.entendimentos.filter(x => !x.no_resumo);
    if (ent.length) {
      if (await anexarAoResumo(a.topico_id, a.subtopico_id, ent.map(x => x.texto))) {
        const ids = ent.map(x => x.id);
        ok = await mudarAtiv(id, at => ({ entendimentos: at.entendimentos.map(x => (ids.includes(x.id) ? { ...x, no_resumo: true } : x)) }));
      } else ok = false;
    }
    for (const r of a.registros.filter(x => !x.sessao_id)) {
      const s = await window.estPlano.registrarSessao({ topico_id: a.topico_id }, {
        minutos: r.minutos, questoes: r.feitas, acertos: r.certas, tipo: r.feitas ? 'questoes' : 'estudo', data: r.data,
        assuntos: a.subtopico_id ? [{ subtopico_id: a.subtopico_id, minutos: r.minutos, questoes: r.feitas, acertos: r.certas }] : []
      });
      if (!s || !(await mudarAtiv(id, at => ({ registros: at.registros.map(x => (x.id === r.id ? { ...x, sessao_id: s.id } : x)) })))) ok = false;
    }
    return ok;
  }

  /* ---------- tela ---------- */
  function htmlAtiv(a) {
    const ref = a.topico_id && acharTopico(a.topico_id);
    const sub = ref && window.estSub ? window.estSub.doRegistro(a.topico_id, a.subtopico_id) : null;
    const t = totais(a), er = errosDa(a.id), id = `data-id="${esc(a.id)}"`;
    const pendente = a.entendimentos.some(x => !x.no_resumo) || a.registros.some(x => !x.sessao_id);
    return `<li class="est-org-ativ ${a.concluida_em ? 'feita' : ''}">
      <div class="est-org-cab">
        <span class="est-org-prio p${esc(a.prioridade)}" title="Prioridade ${esc(a.prioridade)}">${esc(a.prioridade)}</span>
        <div class="est-org-nome"><strong>${a.concluida_em ? '✓ ' : ''}${esc(a.nome)}</strong>
          <small>${[nomeTipo(a.tipo), a.minutos_previstos && 'previsto ' + fmtMin(a.minutos_previstos), ref ? `${ref.t.nome}${sub ? ' › ' + sub.nome : ''}` : ''].filter(Boolean).map(esc).join(' · ')}</small>
          ${ref ? '' : `<small class="est-org-falta">Sem item do edital: o que você registrar fica só aqui. <button type="button" class="est-org-link" data-a="editar" ${id}>Escolher o item</button></small>`}
          ${ref && pendente ? `<small class="est-org-falta">Há anotação ou registro que ainda não foi para o resumo ou o histórico. <button type="button" class="est-org-link" data-a="enviar" ${id}>Enviar agora</button></small>` : ''}
        </div>
        <span class="est-cad-nums">${t.feitas ? `${t.certas}/${t.feitas} · <strong>${Math.round(t.certas / t.feitas * 100)}%</strong>` : ''}${t.minutos ? `${t.feitas ? ' · ' : ''}${fmtMin(t.minutos)}` : ''}</span>
      </div>
      <div class="est-org-acoes">
        <button type="button" class="est-plano-btn" data-a="registrar" ${id}>⏱ Registrar</button>
        <button type="button" class="est-plano-btn" data-a="entendi" ${id}>💡 Entendi${a.entendimentos.length ? ` (${a.entendimentos.length})` : ''}</button>
        <button type="button" class="est-plano-btn" data-a="errei" ${id}>❌ Errei${er.length ? ` (${er.length})` : ''}</button>
        <button type="button" class="est-plano-btn sutil" data-a="obs" ${id}>📋 Copiar observação</button>
        ${ref ? `<button type="button" class="est-plano-btn sutil" data-a="resumo" ${id}>📄 Resumo</button>` : ''}
        ${linkOk(a.link) ? `<a class="est-plano-btn sutil" href="${esc(a.link)}" target="_blank" rel="noopener">Abrir ↗</a>` : ''}
        <button type="button" class="est-plano-btn sutil" data-a="editar" ${id}>Editar</button>
        ${a.concluida_em ? `<button type="button" class="est-plano-btn sutil" data-a="reabrir" ${id}>Reabrir</button>` : ''}
      </div>
      ${a.registros.length || a.entendimentos.length ? `<details class="est-org-det"><summary>O que registrei</summary><ul>
        ${a.registros.map(r => `<li>${ddmm(r.data)}: ${[r.feitas && `${r.certas}/${r.feitas} questões`, r.minutos && fmtMin(r.minutos)].filter(Boolean).join(' · ')} <button type="button" class="est-cad-x" data-a="tirar-reg" ${id} data-r="${esc(r.id)}" aria-label="Apagar o registro de ${ddmm(r.data)}">✕</button></li>`).join('')}
        ${a.entendimentos.map(x => `<li>💡 ${esc(x.texto)} <button type="button" class="est-cad-x" data-a="tirar-ent" ${id} data-r="${esc(x.id)}" aria-label="Apagar este entendimento">✕</button></li>`).join('')}
      </ul></details>` : ''}
    </li>`;
  }

  function htmlMeta(m) {
    const lista = daMeta(m.id), s = andamento(m, lista), id = `data-id="${esc(m.id)}"`;
    const prazo = s.faltam > 0 ? `faltam ${plural(s.faltam, 'dia', 'dias')}` : s.faltam === 0 ? 'o prazo é hoje' : `atrasada há ${plural(-s.faltam, 'dia', 'dias')}`;
    return `<div class="est-plano-card">
      <div class="est-org-topo"><div><h3 class="est-plano-card-title">🎯 ${esc(m.nome)}</h3>
        <p class="est-plano-sub">${ddmm(m.inicio)} a ${ddmm(m.prazo)} · <strong class="${s.faltam < 0 ? 'est-cad-desce' : ''}">${prazo}</strong> · ${s.feitas} de ${plural(s.total, 'atividade', 'atividades')} (essenciais: ${s.asFeitas} de ${s.as})</p></div>
        <div class="est-plano-topo-acoes">
          <button type="button" class="est-plano-btn sutil" data-a="editar-meta" ${id}>Editar meta</button>
          <button type="button" class="est-plano-btn" data-a="mais" ${id}>+ Atividade</button>
          <button type="button" class="est-plano-btn ${s.essencialPronto ? 'primario' : ''}" data-a="concluir" ${id}>✓ Concluir meta</button>
        </div></div>
      <div class="est-org-barra" role="progressbar" aria-label="Atividades concluídas" aria-valuemin="0" aria-valuemax="${s.total}" aria-valuenow="${s.feitas}"><span style="width:${s.total ? s.feitas / s.total * 100 : 0}%"></span></div>
      <ul class="est-org-lista">${lista.map(htmlAtiv).join('') || '<li class="est-plano-vazio">Nenhuma atividade nesta meta.</li>'}</ul>
    </div>`;
  }

  function desenhar() {
    const el = $('est-organiza');
    if (!el) return;
    const lista = doEdital().sort((a, b) => b.inicio.localeCompare(a.inicio) || String(b.criado_em).localeCompare(String(a.criado_em)));
    const abertas = lista.filter(m => !m.concluida_em).reverse(), prontas = lista.filter(m => m.concluida_em);
    const h = hoje();
    const folga = abertas.length ? null : prontas.find(m => m.concluida_em < m.prazo && h < m.prazo);
    const abertos = new Set([...el.querySelectorAll('details[open][data-k]')].map(d => d.dataset.k));
    el.innerHTML = `
      <div class="est-plano-topo"><div>
          <h2 class="est-plano-titulo">🎯 Metas do Organiza</h2>
          <span class="est-plano-sub">Registre cada atividade, o que entendeu e o que errou: vai para o assunto certo do edital.</span></div>
        <div class="est-plano-topo-acoes"><button type="button" class="est-plano-btn ${abertas.length ? '' : 'primario'}" data-a="nova">+ Nova meta</button></div></div>
      ${remoto === false ? '<div class="est-plano-card est-cad-aviso">As metas estão ficando só neste navegador. Rode <code>supabase/organiza.sql</code> no Supabase para guardar no servidor (o que já está aqui sobe sozinho).</div>' : ''}
      ${folga ? `<div class="est-plano-card est-org-folga"><p><strong>${esc(folga.nome)} concluída. ${diasEntre(h, folga.prazo) === 1 ? 'Sobra 1 dia' : `Sobram ${diasEntre(h, folga.prazo)} dias`} até o prazo (${ddmm(folga.prazo)}).</strong> Hora de avançar no Sensei. Quando a próxima meta do Organiza abrir, crie-a aqui.</p>
        <button type="button" class="est-plano-btn primario" data-a="sensei">Registrar meta do Sensei</button></div>` : ''}
      ${abertas.map(htmlMeta).join('')}
      ${!abertas.length && !folga ? '<div class="est-plano-card"><p class="est-plano-vazio">Nenhuma meta em andamento neste edital. Clique em “+ Nova meta” e cole ou digite as atividades da meta do OrganizaFlux.</p></div>' : ''}
      ${prontas.length ? `<div class="est-plano-card"><h3 class="est-plano-card-title">Metas concluídas</h3>${prontas.map(m => {
        const s = andamento(m, daMeta(m.id)), t = daMeta(m.id).map(totais).reduce((x, y) => ({ feitas: x.feitas + y.feitas, certas: x.certas + y.certas, minutos: x.minutos + y.minutos }), { feitas: 0, certas: 0, minutos: 0 });
        return `<details class="est-org-det" data-k="${esc(m.id)}" ${abertos.has(m.id) ? 'open' : ''}><summary><strong>${esc(m.nome)}</strong> · concluída em ${ddmm(m.concluida_em)} (${s.sobraram > 0 ? plural(s.sobraram, 'dia', 'dias') + ' antes' : s.sobraram === 0 ? 'no prazo' : plural(-s.sobraram, 'dia', 'dias') + ' depois'})${t.feitas ? ` · ${t.certas}/${t.feitas} (${Math.round(t.certas / t.feitas * 100)}%)` : ''}${t.minutos ? ' · ' + fmtMin(t.minutos) : ''}</summary>
          <button type="button" class="est-plano-btn sutil" data-a="reabrir-meta" data-id="${esc(m.id)}">Reabrir meta</button>
          <ul class="est-org-lista">${daMeta(m.id).map(htmlAtiv).join('')}</ul></details>`;
      }).join('')}</div>` : ''}`;
  }

  async function render() {
    const el = $('est-organiza');
    if (!el) return;
    if (remoto === null) el.innerHTML = '<p class="est-plano-vazio">Carregando…</p>';
    try { await carregar(); } catch (e) {
      console.error('Organiza: não carregou.', e);
      if (remoto === null) { el.innerHTML = '<div class="est-plano-card"><p class="est-plano-vazio">Não deu para carregar as metas. Confira a conexão e abra esta tela de novo.</p></div>'; return; }
    }
    desenhar();
  }

  /* ---------- janelas ---------- */
  function janela(titulo, corpo, { larga = false, salvar = 'Salvar' } = {}) {
    const ov = document.createElement('div');
    ov.className = 'est-modal-overlay active';
    ov.style.zIndex = '1040';
    ov.innerHTML = `<div class="est-modal est-cad-form ${larga ? 'est-cad-meta' : ''}" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
      <div class="est-modal-header"><h2 class="est-modal-title">${esc(titulo)}</h2><button type="button" class="est-modal-close" data-f aria-label="Fechar">✕</button></div>
      <div class="est-cad-campos">${corpo}<p class="est-cad-msg" role="alert"></p>
        <div class="est-motor-acoes"><button type="button" class="est-btn-cancelar" data-f>Cancelar</button><button type="button" class="est-btn-register" data-s>${esc(salvar)}</button></div></div></div>`;
    document.body.appendChild(ov);
    const j = { ov, c: k => ov.querySelector(`[data-k="${k}"]`), msg: t => { ov.querySelector('.est-cad-msg').textContent = t; }, fechar: () => ov.remove() };
    // Clicar fora não fecha: perderia o texto digitado
    ov.addEventListener('click', ev => { if (ev.target.closest('[data-f]')) j.fechar(); });
    // aoSalvar devolve true quando pode fechar
    j.aoSalvar = fn => ov.querySelector('[data-s]').addEventListener('click', async ev => {
      const b = ev.currentTarget;
      if (b.disabled) return;
      b.disabled = true;
      j.msg('');
      try { if (await fn()) j.fechar(); }
      catch (e) { console.error(e); j.msg('Não deu para salvar: ' + e.message); }
      finally { b.disabled = false; }
    });
    return j;
  }

  const opcoes = (lista, sel, vazioTxt) => (vazioTxt ? `<option value="">${esc(vazioTxt)}</option>` : '') + lista.map(([v, n]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(n)}</option>`).join('');
  const comNome = l => l.map(x => [x.id, x.nome]);
  const itensDe = (e, dId, sel) => opcoes(comNome((e.disciplinas.find(d => d.id === dId) || { topicos: [] }).topicos), sel, 'Item do edital…');
  const subsDe = (tId, sel) => { const l = tId && window.estSub ? window.estSub.doNivel1(tId) : []; return opcoes(comNome(l), sel, l.length ? '(item inteiro)' : 'sem assuntos'); };

  function htmlLinha(e, a, i) {
    const n = esc(a.nome || 'atividade nova');
    return `<div class="est-cad-lin" data-i="${i}">
      <div class="est-org-l1"><input type="text" class="est-form-input" data-c="nome" maxlength="200" value="${esc(a.nome || '')}" placeholder="Disciplina - Assunto" aria-label="Nome da atividade" />
        <button type="button" class="est-cad-x" data-tirar aria-label="Tirar ${n}">✕</button></div>
      <div class="est-org-l2">
        <select class="est-form-select" data-c="disc" aria-label="Disciplina de ${n}">${opcoes(comNome(e.disciplinas), a.disciplina_id, 'Disciplina…')}</select>
        <select class="est-form-select" data-c="item" aria-label="Item do edital de ${n}">${itensDe(e, a.disciplina_id, a.topico_id)}</select>
        <select class="est-form-select" data-c="sub" aria-label="Assunto de ${n}">${subsDe(a.topico_id, a.subtopico_id)}</select>
        <select class="est-form-select" data-c="tipo" aria-label="Tipo de ${n}">${opcoes(TIPOS, a.tipo, 'Tipo…')}</select>
        <select class="est-form-select" data-c="prio" aria-label="Prioridade de ${n}">${opcoes(PRIORIDADES, a.prioridade || 'A')}</select>
        <input type="number" class="est-form-input" data-c="min" min="0" inputmode="numeric" value="${a.minutos_previstos || ''}" placeholder="Min" aria-label="Minutos previstos de ${n}" />
        <input type="url" class="est-form-input" data-c="link" value="${esc(a.link || '')}" placeholder="Link (opcional)" aria-label="Link de ${n}" />
      </div></div>`;
  }

  function ligarLinhas(e, caixa) {
    caixa.addEventListener('change', ev => {
      const lin = ev.target.closest('.est-cad-lin'), k = ev.target.dataset.c;
      if (!lin) return;
      const s = x => lin.querySelector(`[data-c="${x}"]`);
      if (k === 'disc') { s('item').innerHTML = itensDe(e, ev.target.value, ''); s('sub').innerHTML = subsDe('', ''); }
      if (k === 'item') s('sub').innerHTML = subsDe(ev.target.value, '');
      // Nome digitado à mão: sugere disciplina e item, se ainda não foram escolhidos
      if (k === 'nome' && !s('disc').value) {
        const g = sugerir(e, ev.target.value);
        if (g.discId) { s('disc').value = g.discId; s('item').innerHTML = itensDe(e, g.discId, g.topicoId); s('sub').innerHTML = subsDe(g.topicoId, g.subtopicoId); }
      }
    });
    caixa.addEventListener('click', ev => { if (ev.target.closest('[data-tirar]')) ev.target.closest('.est-cad-lin').remove(); });
  }

  // Lê uma linha do formulário; lança o motivo se algo estiver errado
  function lerLinha(lin) {
    const v = k => lin.querySelector(`[data-c="${k}"]`).value.trim();
    if (!v('nome')) throw new Error('há uma atividade sem nome (use ✕ para tirar a linha).');
    if (v('link') && !linkOk(v('link'))) throw new Error(`o link de “${v('nome')}” precisa começar com http:// ou https://.`);
    return { nome: v('nome'), tipo: v('tipo') || null, prioridade: v('prio') || 'A', minutos_previstos: parseInt(v('min'), 10) || null, link: v('link') || null,
      disciplina_id: v('disc') || null, topico_id: v('item') || null, subtopico_id: v('sub') || null };
  }

  const sugerir = (e, nome) => (window.estCadernos && nome ? window.estCadernos.sugerir(e, nome) : { discId: '', topicoId: '', subtopicoId: '' });
  const comSugestao = (e, a) => { const g = sugerir(e, a.nome); return { ...a, disciplina_id: g.discId, topico_id: g.topicoId, subtopico_id: g.subtopicoId }; };

  function novaMeta() {
    const e = editalAtivo();
    if (!e || !e.disciplinas.length) { aviso('Escolha um edital com disciplinas antes de criar a meta.'); return; }
    const nums = doEdital().map(m => parseInt((/(\d+)/.exec(m.nome) || [])[1], 10)).filter(Boolean);
    const j = janela('Nova meta do Organiza', `
      <div class="est-org-l3">
        <label class="est-form-group">Nome <input type="text" class="est-form-input" data-k="nome" maxlength="80" value="${nums.length ? 'Meta ' + (Math.max(...nums) + 1) : ''}" placeholder="Meta 1" /></label>
        <label class="est-form-group">Início <input type="date" class="est-form-input" data-k="inicio" value="${hoje()}" /></label>
        <label class="est-form-group">Prazo <input type="date" class="est-form-input" data-k="prazo" value="${mais(hoje(), DIAS_META)}" /></label></div>
      <label class="est-form-group">Cole a meta do Flux ou digite uma atividade por linha
        <textarea class="est-form-input" data-k="texto" rows="5" placeholder="Direito Administrativo - Atos administrativos | Fixação | A | 60 min&#10;Auditoria - Normas da INTOSAI | Embasamento | B"></textarea></label>
      <div class="est-cad-linhas" data-k="linhas"></div>
      <button type="button" class="est-plano-btn" data-k="mais">+ Atividade</button>
      <p class="est-plano-sub">Confira a disciplina e o item sugeridos: é neles que seus erros e entendimentos vão ficar. Dá para escolher depois.</p>`, { larga: true, salvar: 'Criar meta' });
    const caixa = j.c('linhas');
    let n = 0;
    ligarLinhas(e, caixa);
    j.c('texto').addEventListener('input', () => {
      const r = lerMeta(j.c('texto').value, e.disciplinas.map(d => d.nome));
      if (r.nome) j.c('nome').value = r.nome;
      caixa.innerHTML = r.atividades.map(a => htmlLinha(e, comSugestao(e, a), n++)).join('');
    });
    j.c('inicio').addEventListener('change', () => { if (j.c('inicio').value) j.c('prazo').value = mais(j.c('inicio').value, DIAS_META); });
    // Depois de mexer nas linhas, mudar o texto refaria tudo: o texto fica travado
    caixa.addEventListener('change', () => { j.c('texto').readOnly = true; });
    j.c('mais').addEventListener('click', () => { j.c('texto').readOnly = true; caixa.insertAdjacentHTML('beforeend', htmlLinha(e, {}, n++)); caixa.lastElementChild.querySelector('[data-c="nome"]').focus(); });
    j.c('texto').focus();
    j.aoSalvar(async () => {
      const nome = j.c('nome').value.trim(), inicio = j.c('inicio').value, prazo = j.c('prazo').value;
      if (!nome) { j.msg('Dê um nome à meta (ex.: Meta 6).'); return false; }
      if (!inicio || !prazo || prazo < inicio) { j.msg('Confira as datas: o prazo não pode ser antes do início.'); return false; }
      const linhas = [...caixa.querySelectorAll('.est-cad-lin')].map(lerLinha);
      if (!linhas.length) { j.msg('Coloque ao menos uma atividade.'); return false; }
      const m = { id: novoId('cm'), curso: 'organiza', edital_id: e.id, nome, inicio, prazo, concluida_em: null, criado_em: new Date().toISOString() };
      const as = linhas.map((l, i) => ({ id: novoId('ca'), meta_id: m.id, ordem: i, ...l, registros: [], entendimentos: [], concluida_em: null }));
      if (remoto) {
        const r1 = await sb().from('curso_metas').insert(m);
        if (r1.error) return falhou(r1.error);
        const r2 = await sb().from('curso_atividades').insert(as);
        if (r2.error) { await sb().from('curso_metas').delete().eq('id', m.id); return falhou(r2.error); }
      }
      metas.push(m); ativs.push(...as);
      if (!remoto) gravarLocal();
      desenhar();
      return true;
    });
  }

  function editarMeta(id) {
    const m = metas.find(x => x.id === id);
    const j = janela('Editar meta', `<label class="est-form-group">Nome <input type="text" class="est-form-input" data-k="nome" maxlength="80" value="${esc(m.nome)}" /></label>
      <div class="est-org-l3"><label class="est-form-group">Início <input type="date" class="est-form-input" data-k="inicio" value="${m.inicio}" /></label>
      <label class="est-form-group">Prazo <input type="date" class="est-form-input" data-k="prazo" value="${m.prazo}" /></label></div>
      <button type="button" class="est-plano-btn perigo" data-k="apagar">Apagar meta</button>`);
    j.c('apagar').addEventListener('click', async () => {
      if (!(await window.customConfirm(`Apagar “${m.nome}” e as atividades dela? Sessões, erros e resumos já registrados continuam no painel.`))) return;
      if (remoto) { const { error } = await sb().from('curso_metas').delete().eq('id', id); if (error) { falhou(error); return; } }
      metas = metas.filter(x => x.id !== id); ativs = ativs.filter(a => a.meta_id !== id);
      if (!remoto) gravarLocal();
      j.fechar(); desenhar();
    });
    j.aoSalvar(async () => {
      const nome = j.c('nome').value.trim(), inicio = j.c('inicio').value, prazo = j.c('prazo').value;
      if (!nome || !inicio || !prazo || prazo < inicio) { j.msg('Confira o nome e as datas (o prazo não pode ser antes do início).'); return false; }
      const ok = await mudarMeta(id, { nome, inicio, prazo });
      if (ok) desenhar();
      return ok;
    });
  }

  // Criar (sem id) ou editar uma atividade
  function formAtiv(metaId, id) {
    const m = metas.find(x => x.id === metaId), a = id ? ativs.find(x => x.id === id) : {};
    const ref = a.topico_id && acharTopico(a.topico_id);
    const e = (ref && ref.e) || editaisData.find(x => x.id === m.edital_id) || editalAtivo();
    if (!e) return;
    // Com registro no histórico, trocar o item deixaria os números no item antigo
    const preso = !!(id && ref && (a.registros.some(r => r.sessao_id) || a.entendimentos.some(x => x.no_resumo)));
    const j = janela(id ? 'Editar atividade' : 'Nova atividade', `<div data-k="linhas">${htmlLinha(e, a, 0)}</div>
      ${preso ? '<p class="est-plano-sub">O item e o assunto não mudam porque já há registro no histórico ou anotação no resumo deles. Para trocar, apague antes o que está em “O que registrei”.</p>' : ''}
      ${id ? '<button type="button" class="est-plano-btn perigo" data-k="apagar">Apagar atividade</button>' : ''}`, { larga: true });
    j.ov.querySelector('[data-tirar]').remove();
    ligarLinhas(e, j.c('linhas'));
    if (preso) ['disc', 'item', 'sub'].forEach(k => { j.ov.querySelector(`[data-c="${k}"]`).disabled = true; });
    if (id) j.c('apagar').addEventListener('click', async () => {
      if (!(await window.customConfirm(`Apagar “${a.nome}”? Sessões, erros e resumos já registrados continuam no painel.`))) return;
      if (remoto) { const { error } = await sb().from('curso_atividades').delete().eq('id', id); if (error) { falhou(error); return; } }
      ativs = ativs.filter(x => x.id !== id);
      if (!remoto) gravarLocal();
      j.fechar(); desenhar();
    });
    j.aoSalvar(async () => {
      const l = lerLinha(j.ov.querySelector('.est-cad-lin'));
      if (id) {
        if (!(await mudarAtiv(id, () => l))) return false;
        if (!(await enviarPendentes(id))) aviso('Atividade salva, mas parte do que você anotou ainda não foi para o resumo ou o histórico.');
      } else {
        const nova = { id: novoId('ca'), meta_id: metaId, ordem: daMeta(metaId).reduce((x, y) => Math.max(x, y.ordem), -1) + 1, ...l, registros: [], entendimentos: [], concluida_em: null };
        if (remoto) { const { error } = await sb().from('curso_atividades').insert(nova); if (error) return falhou(error); }
        ativs.push(nova);
        if (!remoto) gravarLocal();
      }
      desenhar();
      return true;
    });
  }

  function registrar(id) {
    const a = ativs.find(x => x.id === id);
    const j = janela('Registrar atividade', `<p class="est-plano-sub"><strong>${esc(a.nome)}</strong><br>Informe só esta parte; o total é a soma. Deixe as questões vazias se foi só teoria.</p>
      <div class="est-cad-linha">
        <label class="est-form-group">Minutos <input type="number" class="est-form-input" data-k="min" min="0" inputmode="numeric" /></label>
        <label class="est-form-group">Feitas <input type="number" class="est-form-input" data-k="feitas" min="0" inputmode="numeric" /></label>
        <label class="est-form-group">Certas <input type="number" class="est-form-input" data-k="certas" min="0" inputmode="numeric" /></label>
        <label class="est-form-group">Data <input type="date" class="est-form-input" data-k="data" value="${hoje()}" max="${hoje()}" /></label></div>
      <label class="est-form-group">💡 O que entendi (opcional)<textarea class="est-form-input" data-k="ent" rows="3" maxlength="1000"></textarea></label>
      <label class="est-org-check"><input type="checkbox" data-k="fim" checked /> Concluir a atividade</label>`);
    j.c('min').focus();
    j.aoSalvar(async () => {
      const n = k => parseInt(j.c(k).value, 10) || 0;
      const r = { id: novoId('p'), data: j.c('data').value || hoje(), minutos: n('min'), feitas: n('feitas'), certas: n('certas'), sessao_id: null };
      const ent = j.c('ent').value.trim(), fim = j.c('fim').checked;
      if (r.minutos < 0 || r.feitas < 0 || r.certas < 0 || r.certas > r.feitas) { j.msg('Confira os números: as certas precisam estar entre 0 e as feitas.'); return false; }
      if (r.feitas && j.c('certas').value === '') { j.msg('Informe quantas você acertou (pode ser 0).'); return false; }
      const tem = r.minutos || r.feitas;
      if (!tem && !ent && !fim) { j.msg('Informe o tempo, as questões ou o que entendeu.'); return false; }
      if (!(await mudarAtiv(id, at => ({
        registros: tem ? [...at.registros, r] : at.registros,
        entendimentos: ent ? [...at.entendimentos, { id: novoId('e'), data: hoje(), texto: ent, no_resumo: false }] : at.entendimentos,
        ...(fim ? { concluida_em: at.concluida_em || hoje() } : {})
      })))) return false;
      if (!(await enviarPendentes(id))) aviso('Registrado aqui, mas ainda não foi para o resumo ou o histórico. Use “Enviar agora” na atividade.');
      if (typeof renderDashboard === 'function') renderDashboard();
      desenhar();
      const erradas = r.feitas - r.certas;
      if (erradas > 0) window.customConfirm(`Você errou ${plural(erradas, 'questão', 'questões')}. Registrar no Caderno de Erros agora?`).then(sim => { if (sim) errei(id); });
      return true;
    });
  }

  function entendi(id) {
    const a = ativs.find(x => x.id === id);
    const j = janela('O que entendi', `<p class="est-plano-sub"><strong>${esc(a.nome)}</strong><br>${a.topico_id ? 'Uma ou duas frases, com as suas palavras. Entra no fim do resumo deste assunto.' : 'Fica guardado aqui e vai para o resumo quando você escolher o item do edital.'}</p>
      <label class="est-form-group">Entendimento<textarea class="est-form-input" data-k="txt" rows="4" maxlength="1000" placeholder="Ex.: Revogação é por conveniência; anulação é por ilegalidade."></textarea></label>`);
    j.c('txt').focus();
    j.aoSalvar(async () => {
      const texto = j.c('txt').value.trim();
      if (!texto) { j.msg('Escreva o que você entendeu.'); return false; }
      if (!(await mudarAtiv(id, at => ({ entendimentos: [...at.entendimentos, { id: novoId('e'), data: hoje(), texto, no_resumo: false }] })))) return false;
      const ok = await enviarPendentes(id);
      aviso(!ok ? 'Guardado aqui, mas ainda não foi para o resumo. Use “Enviar agora” na atividade.' : a.topico_id ? 'Anotado no resumo do assunto.' : 'Anotado na atividade.');
      desenhar();
      return true;
    });
  }

  function errei(id) {
    const a = ativs.find(x => x.id === id);
    const ref = a.topico_id && acharTopico(a.topico_id);
    const extra = { origem: 'organizaquest', atividadeId: a.id };
    if (ref && window.estCadernos) window.estCadernos.registrarErros({ disciplina_id: ref.d.id, topico_id: a.topico_id, subtopico_id: a.subtopico_id }, extra);
    else window.estErros.novo({ discId: a.disciplina_id || '', ...extra });
  }

  function copiarObs(id) {
    const a = ativs.find(x => x.id === id);
    const o = observacao(a, errosDa(id));
    const j = janela('Observação para o Flux', `<label class="est-form-group">Confira e ajuste antes de copiar<textarea class="est-form-input" data-k="txt" rows="7">${esc(o.texto)}</textarea></label>
      ${o.sobra ? `<p class="est-plano-sub">${plural(o.sobra, 'anotação ficou', 'anotações ficaram')} de fora para o texto caber no campo (até ${PALAVRAS_OBS} palavras).</p>` : ''}`, { salvar: 'Copiar' });
    j.aoSalvar(async () => {
      try { await navigator.clipboard.writeText(j.c('txt').value); }
      catch (e) { j.c('txt').select(); j.msg('O navegador não deixou copiar. O texto está selecionado: use Ctrl+C.'); return false; }
      aviso('Observação copiada.');
      return true;
    });
  }

  async function tirarRegistro(id, rId) {
    const a = ativs.find(x => x.id === id), r = a && a.registros.find(x => x.id === rId);
    if (!r || !(await window.customConfirm('Apagar este registro? As questões e o tempo saem também do item e do histórico.'))) return;
    if (!(await mudarAtiv(id, at => ({ registros: at.registros.filter(x => x.id !== rId) })))) return;
    if (r.sessao_id) window.estCadernos.tirarSessao({ topico_id: a.topico_id, feitas: r.feitas, certas: r.certas, minutos: r.minutos, sessao_id: r.sessao_id });
    desenhar();
  }

  async function tirarEntendimento(id, eId) {
    const a = ativs.find(x => x.id === id), x = a && a.entendimentos.find(y => y.id === eId);
    if (!x || !(await window.customConfirm(x.no_resumo ? 'Apagar desta atividade? No resumo do assunto ele continua (apague lá, se quiser).' : 'Apagar este entendimento?'))) return;
    if (await mudarAtiv(id, at => ({ entendimentos: at.entendimentos.filter(y => y.id !== eId) }))) desenhar();
  }

  async function concluirMeta(id) {
    const m = metas.find(x => x.id === id), s = andamento(m, daMeta(id));
    if (!s.essencialPronto && !(await window.customConfirm(`${s.as - s.asFeitas ? `Faltam ${plural(s.as - s.asFeitas, 'atividade essencial', 'atividades essenciais')} (A). ` : ''}Concluir “${m.nome}” mesmo assim?`))) return;
    if (await mudarMeta(id, { concluida_em: hoje() })) desenhar();
  }

  const ACOES = {
    nova: novaMeta, registrar, entendi, errei, obs: copiarObs, concluir: concluirMeta,
    editar: id => formAtiv(ativs.find(x => x.id === id).meta_id, id), mais: id => formAtiv(id), 'editar-meta': editarMeta,
    resumo: id => { const ref = acharTopico(ativs.find(x => x.id === id).topico_id); if (ref) window.estSessao.abrirResumo(ref.d.nome, ref.t.nome); },
    enviar: async id => { aviso(await enviarPendentes(id) ? 'Enviado.' : 'Ainda não deu para enviar. Confira a conexão.'); desenhar(); },
    reabrir: async id => { if (await mudarAtiv(id, () => ({ concluida_em: null }))) desenhar(); },
    'reabrir-meta': async id => { if (await mudarMeta(id, { concluida_em: null })) desenhar(); },
    'tirar-reg': tirarRegistro, 'tirar-ent': tirarEntendimento,
    sensei: () => { navigateTo('cadernos'); window.estCadernos.meta(); }
  };

  function init() {
    const sec = $('est-organiza');
    if (!sec) return;
    const original = window.estPlano.renderSecao;
    window.estPlano.renderSecao = s => { original(s); if (s === 'organiza') render(); };
    sec.addEventListener('click', ev => {
      const b = ev.target.closest('[data-a]');
      if (b && ACOES[b.dataset.a]) ACOES[b.dataset.a](b.dataset.id, b.dataset.r);
    });
  }
  document.addEventListener('DOMContentLoaded', init);

  // Chamado pelo Caderno de Erros depois de gravar (o contador "Errei (N)" muda)
  const atualizar = () => { if (remoto !== null && typeof currentSection !== 'undefined' && currentSection === 'organiza') desenhar(); };

  window.estOrganiza = { render, atualizar, lerMeta, andamento, observacao, acrescentar };
})();
