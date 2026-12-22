/**
 * Geração do diário de classe (relatório em PDF do portal EscolaRS).
 *
 * Fluxo observado no portal (tela /relatorio-diario-classe):
 * - GET v2/listaPeriodosTurma/{turmaId}/{disciplinaId}/{idRecHumano}
 *   → { listaPeriodos: [{ idPeriodoAval, descricao }],
 *       listaProfessores: [{ idRecHumano }] }
 * - GET gerarDiarios/{turmaId}/{disciplinaId}/{idRecHumano}/{idPeriodoAval}/
 *       {chamada}/{registros}/{aproveitamentos}
 *   → { falhou, mensagem, pdf } com o PDF em base64; os três últimos
 *   segmentos são booleanos ("true"/"false") das seções do diário.
 *
 * O módulo é puro (sem DOM/storage/rede) para poder ser testado fora do
 * Chrome. Nenhuma função registra token ou dados pessoais.
 */
const DiarioClasse = (() => {
  function idValido(valor) {
    return valor !== null && valor !== undefined && String(valor).trim() !== '';
  }

  function segmentoId(valor, nome) {
    if (!idValido(valor)) {
      throw new Error(`Não foi possível gerar o diário: falta o identificador de ${nome}.`);
    }
    return encodeURIComponent(String(valor).trim());
  }

  function segmentoBooleano(valor) {
    return valor ? 'true' : 'false';
  }

  function montarEndpointPeriodos(turmaId, disciplinaId, idRecHumano) {
    return 'v2/listaPeriodosTurma/' +
      `${segmentoId(turmaId, 'turma')}/` +
      `${segmentoId(disciplinaId, 'disciplina')}/` +
      `${segmentoId(idRecHumano, 'professor')}`;
  }

  function montarEndpointGerar(opcoes) {
    const {
      turmaId,
      disciplinaId,
      idRecHumano,
      idPeriodoAval,
      chamada,
      registros,
      aproveitamentos,
    } = opcoes || {};
    return 'gerarDiarios/' +
      `${segmentoId(turmaId, 'turma')}/` +
      `${segmentoId(disciplinaId, 'disciplina')}/` +
      `${segmentoId(idRecHumano, 'professor')}/` +
      `${segmentoId(idPeriodoAval, 'período')}/` +
      `${segmentoBooleano(chamada)}/` +
      `${segmentoBooleano(registros)}/` +
      `${segmentoBooleano(aproveitamentos)}`;
  }

  /**
   * Header Date-App no formato que o portal envia: "yyyy-MM-dd HH:mm:ss"
   * no horário local.
   */
  function formatarDataApp(data = new Date()) {
    const pad = (valor) => String(valor).padStart(2, '0');
    return `${data.getFullYear()}-${pad(data.getMonth() + 1)}-${pad(data.getDate())} ` +
      `${pad(data.getHours())}:${pad(data.getMinutes())}:${pad(data.getSeconds())}`;
  }

  function normalizarPeriodos(resposta) {
    const lista = Array.isArray(resposta?.listaPeriodos) ? resposta.listaPeriodos : [];
    const vistos = new Set();
    const periodos = [];
    for (const periodo of lista) {
      if (!idValido(periodo?.idPeriodoAval)) continue;
      const id = String(periodo.idPeriodoAval);
      if (vistos.has(id)) continue;
      vistos.add(id);
      // Na rede estadual, os períodos de avaliação 9, 10 e 11 são o
      // 1º, 2º e 3º trimestres; quando a API não traz uma descrição
      // própria, mostrar o trimestre em vez do código interno.
      const trimestres = { 9: '1º Trimestre', 10: '2º Trimestre', 11: '3º Trimestre' };
      const descricaoApi = String(periodo.descricao || '').trim();
      const descricaoGenerica = !descricaoApi ||
        descricaoApi === id ||
        descricaoApi.toLowerCase() === `período ${id}` ||
        descricaoApi.toLowerCase() === `periodo ${id}`;
      periodos.push({
        idPeriodoAval: periodo.idPeriodoAval,
        descricao: descricaoGenerica
          ? (trimestres[id] || `Período ${id}`)
          : descricaoApi,
      });
    }
    return periodos;
  }

  /**
   * Trimestre "atual" estimado pela data, para pré-selecionar o chip do
   * período (ids 9/10/11 = 1º/2º/3º trimestres). Heurística simples do
   * ano letivo: janeiro a maio → 1º (9), junho a setembro → 2º (10) e
   * outubro a dezembro → 3º (11). É só um padrão inicial: o professor
   * pode trocar o chip antes de gerar.
   */
  function periodoAtualPorData(data = new Date()) {
    const mes = data && typeof data.getMonth === 'function' &&
        !Number.isNaN(data.getTime())
      ? data.getMonth() + 1
      : new Date().getMonth() + 1;
    if (mes >= 10) return 11;
    if (mes >= 6) return 10;
    return 9;
  }

  /**
   * Período pré-selecionado ao carregar os chips: a última escolha
   * lembrada vence; sem ela, o trimestre atual estimado pela data; sem
   * nenhum dos dois na lista, o primeiro período. Devolve o objeto do
   * período ou null se a lista estiver vazia.
   */
  function escolherPeriodoPadrao(periodos, { idLembrado, data } = {}) {
    const lista = Array.isArray(periodos) ? periodos : [];
    if (lista.length === 0) return null;
    if (idValido(idLembrado)) {
      const lembrado = lista.find(p => String(p.idPeriodoAval) === String(idLembrado));
      if (lembrado) return lembrado;
    }
    const atual = periodoAtualPorData(data);
    return lista.find(p => String(p.idPeriodoAval) === String(atual)) || lista[0];
  }

  /** Quantas seções do diário estão marcadas (0 a 3). */
  function contarSecoes(secoes) {
    if (!secoes || typeof secoes !== 'object') return 0;
    return ['chamada', 'registros', 'aproveitamentos']
      .filter(chave => Boolean(secoes[chave])).length;
  }

  /**
   * Linha discreta de conferência do modal:
   * "Turma · Disciplina · Período · 3 seções". Partes ausentes são
   * omitidas; sem nada, devolve ''.
   */
  function montarResumoDiario({ turmaNome, disciplinaNome, periodoDescricao, secoes } = {}) {
    const partes = [turmaNome, disciplinaNome, periodoDescricao]
      .map(parte => String(parte || '').trim())
      .filter(Boolean);
    const total = contarSecoes(secoes);
    if (total > 0) partes.push(total === 1 ? '1 seção' : `${total} seções`);
    return partes.join(' · ');
  }

  /**
   * Saneia a última escolha salva em chrome.storage.local antes de
   * restaurar o modal. Só ids e booleanos das seções; qualquer formato
   * inesperado vira null (modal abre com os padrões).
   */
  function normalizarPreferenciaDiario(valor) {
    if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return null;
    const secoes = valor.secoes && typeof valor.secoes === 'object'
      ? {
        chamada: Boolean(valor.secoes.chamada),
        registros: Boolean(valor.secoes.registros),
        aproveitamentos: Boolean(valor.secoes.aproveitamentos),
      }
      : null;
    return {
      turmaId: idValido(valor.turmaId) ? valor.turmaId : null,
      disciplinaId: idValido(valor.disciplinaId) ? valor.disciplinaId : null,
      idPeriodoAval: idValido(valor.idPeriodoAval) ? valor.idPeriodoAval : null,
      secoes,
    };
  }

  function normalizarProfessores(resposta) {
    const lista = Array.isArray(resposta?.listaProfessores) ? resposta.listaProfessores : [];
    const vistos = new Set();
    const professores = [];
    for (const professor of lista) {
      const id = professor && typeof professor === 'object'
        ? professor.idRecHumano
        : professor;
      if (!idValido(id)) continue;
      const chave = String(id);
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      professores.push(id);
    }
    return professores;
  }

  /**
   * Professor que entra na geração: o próprio professor logado quando ele
   * está na lista da turma/disciplina; senão, o único professor da lista;
   * com vários e o logado fora dela, devolve null para a UI pedir a escolha
   * (o portal mostra um seletor nesse caso). Sem lista, usa o logado.
   */
  function escolherProfessor(professores, idRecHumanoAtual) {
    const lista = Array.isArray(professores) ? professores : [];
    if (idValido(idRecHumanoAtual) &&
        lista.some((id) => String(id) === String(idRecHumanoAtual))) {
      return idRecHumanoAtual;
    }
    if (lista.length === 1) return lista[0];
    if (lista.length === 0) return idValido(idRecHumanoAtual) ? idRecHumanoAtual : null;
    return null;
  }

  /**
   * Interpreta a resposta de gerarDiarios. Em falha, devolve a mensagem do
   * servidor para a UI mostrar (no portal ela vira um toast); sucesso sem
   * PDF também é tratado como falha, para não baixar arquivo vazio.
   */
  function interpretarResposta(resposta) {
    if (!resposta || typeof resposta !== 'object') {
      return { ok: false, mensagem: 'Erro ao gerar o diário.' };
    }
    if (resposta.falhou) {
      const mensagem = String(resposta.mensagem || '').trim();
      return { ok: false, mensagem: mensagem || 'Erro ao gerar o diário.' };
    }
    const pdf = typeof resposta.pdf === 'string' ? resposta.pdf.trim() : '';
    if (!pdf) {
      const mensagem = String(resposta.mensagem || '').trim();
      return { ok: false, mensagem: mensagem || 'O servidor não retornou o PDF do diário.' };
    }
    return { ok: true, pdf };
  }

  /**
   * Converte o PDF em base64 para bytes, aceitando prefixo data: e quebras
   * de linha. Lança erro se o conteúdo não for base64 válido.
   */
  function base64ParaBytes(base64, decodificar = globalThis.atob) {
    if (typeof base64 !== 'string' || !base64.trim()) {
      throw new Error('O servidor não retornou o PDF do diário.');
    }
    if (typeof decodificar !== 'function') {
      throw new Error('Não foi possível decodificar o PDF do diário neste navegador.');
    }
    const limpo = base64
      .replace(/^data:[^,]*,/, '')
      .replace(/\s+/g, '');
    let binario;
    try {
      binario = decodificar(limpo);
    } catch {
      throw new Error('O PDF do diário retornou em formato inválido.');
    }
    const bytes = new Uint8Array(binario.length);
    for (let i = 0; i < binario.length; i++) {
      bytes[i] = binario.charCodeAt(i);
    }
    return bytes;
  }

  function trechoNomeArquivo(valor) {
    return String(valor || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  /**
   * Nome amigável do PDF baixado, só com turma/disciplina/período (sem
   * dados de alunos). Sem nomes disponíveis, cai para os ids, como o
   * portal faz ("{turmaId}-{idPeriodoAval}.pdf").
   */
  function nomeArquivoDiario({ turmaNome, disciplinaNome, periodoDescricao, turmaId, idPeriodoAval } = {}) {
    const partes = [
      'Diario-de-Classe',
      trechoNomeArquivo(turmaNome) || trechoNomeArquivo(turmaId),
      trechoNomeArquivo(disciplinaNome),
      trechoNomeArquivo(periodoDescricao) || trechoNomeArquivo(idPeriodoAval),
    ].filter(Boolean);
    return `${partes.join('_')}.pdf`;
  }

  /**
   * Achata escolas → turmas → disciplinas dos dados já sincronizados para o
   * seletor do modal, sem duplicar turma/disciplina.
   */
  function listarTurmasDisciplinas(escolas) {
    const vistos = new Set();
    const itens = [];
    for (const escola of Array.isArray(escolas) ? escolas : []) {
      for (const turma of Array.isArray(escola?.turmas) ? escola.turmas : []) {
        for (const disciplina of Array.isArray(turma?.disciplinas) ? turma.disciplinas : []) {
          if (!idValido(turma?.id) || !idValido(disciplina?.id)) continue;
          const chave = `${turma.id}|${disciplina.id}`;
          if (vistos.has(chave)) continue;
          vistos.add(chave);
          itens.push({
            escolaNome: escola?.nome || 'Escola não informada',
            turmaId: turma.id,
            turmaNome: turma.nome || 'Turma não informada',
            disciplinaId: disciplina.id,
            disciplinaNome: disciplina.nome || 'Disciplina não informada',
          });
        }
      }
    }
    itens.sort((a, b) =>
      a.escolaNome.localeCompare(b.escolaNome, 'pt-BR') ||
      a.turmaNome.localeCompare(b.turmaNome, 'pt-BR', { numeric: true }) ||
      a.disciplinaNome.localeCompare(b.disciplinaNome, 'pt-BR'));
    return itens;
  }

  return Object.freeze({
    montarEndpointPeriodos,
    montarEndpointGerar,
    formatarDataApp,
    normalizarPeriodos,
    periodoAtualPorData,
    escolherPeriodoPadrao,
    contarSecoes,
    montarResumoDiario,
    normalizarPreferenciaDiario,
    normalizarProfessores,
    escolherProfessor,
    interpretarResposta,
    base64ParaBytes,
    nomeArquivoDiario,
    listarTurmasDisciplinas,
  });
})();
