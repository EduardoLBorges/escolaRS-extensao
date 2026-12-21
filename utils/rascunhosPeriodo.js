/**
 * Rascunhos locais de edição de notas de período do Dashboard.
 *
 * Guarda apenas o mínimo necessário para reaplicar uma alteração ainda
 * não sincronizada após recarregar a página: identificadores estáveis,
 * valor original e novo valor. Não guarda nome, foto nem objetos da
 * tela. O rascunho é local (chrome.storage.local) e nunca representa
 * nota já gravada na PROCERGS.
 */
const RascunhosPeriodo = (() => {
  const VERSAO = 1;

  function normalizarValor(valor) {
    if (valor == null) return null;
    const texto = String(valor).trim().replace(',', '.');
    if (texto === '') return null;
    const numero = Number(texto);
    return Number.isFinite(numero) ? numero.toFixed(1) : texto;
  }

  function valoresIguais(a, b) {
    return normalizarValor(a) === normalizarValor(b);
  }

  function identificadorResultado(resultado) {
    if (!resultado) return 'sem-resultado';
    if (resultado.idResultadoPeriodo != null) return `rp:${resultado.idResultadoPeriodo}`;
    const idPeriodo = resultado.idPeriodo ?? resultado.idPeriodoAvaliacao ?? resultado.periodoId ?? '';
    return `p:${idPeriodo}:${resultado.nomePeriodo || ''}`;
  }

  function chave(alunoId, turmaId, disciplinaId, resultado) {
    return [alunoId, turmaId, disciplinaId, identificadorResultado(resultado)]
      .map(valor => String(valor ?? ''))
      .join('_');
  }

  function serializarItem(alteracao) {
    const { aluno, disciplina, periodo, resultado } = alteracao;
    const alunoId = aluno?.matricula ?? aluno?.idAluno ?? aluno?.id;
    return {
      key: alteracao.key,
      turmaId: disciplina?.turmaId ?? null,
      disciplinaId: disciplina?.id ?? null,
      disciplinaNome: disciplina?.nome ?? null,
      periodo: periodo ?? resultado?.nomePeriodo ?? null,
      alunoId: alunoId ?? null,
      idAluno: resultado?.idAluno ?? alunoId ?? null,
      idPeriodo: resultado?.idPeriodo ?? resultado?.idPeriodoAvaliacao ?? resultado?.periodoId ?? null,
      nomePeriodo: resultado?.nomePeriodo ?? null,
      idResultadoPeriodo: resultado?.idResultadoPeriodo ?? null,
      idAproveitAval: resultado?.idAproveitAval ?? null,
      idArea: resultado?.idArea ?? null,
      tpExpRes: resultado?.tpExpRes ?? null,
      area: resultado?.area ?? false,
      resultadoOriginal: normalizarValor(alteracao.resultadoOriginal ?? resultado?.resultado),
      aproveitamento: normalizarValor(alteracao.aproveitamento),
      originalNota: alteracao.originalNota ?? null,
    };
  }

  function criarPayload(alteracoes, idRecHumano, agora = new Date()) {
    return {
      versao: VERSAO,
      idRecHumano: idRecHumano ?? null,
      atualizadoEm: agora.toISOString(),
      itens: (alteracoes || []).map(serializarItem),
    };
  }

  function itemValido(item) {
    return Boolean(item && typeof item === 'object'
      && item.key && item.turmaId != null && item.disciplinaId != null
      && item.alunoId != null
      && (item.idResultadoPeriodo != null || item.idPeriodo != null || item.nomePeriodo));
  }

  /**
   * Retorna os itens válidos, ou null se o payload pertence a outro
   * professor / está em formato desconhecido (deve ser descartado).
   */
  function validarPayload(payload, idRecHumano) {
    if (!payload || typeof payload !== 'object' || payload.versao !== VERSAO) return null;
    if (payload.idRecHumano == null || idRecHumano == null
      || String(payload.idRecHumano) !== String(idRecHumano)) return null;
    if (!Array.isArray(payload.itens)) return null;
    return payload.itens.filter(itemValido);
  }

  function mesmoId(a, b) {
    return a != null && b != null && String(a) === String(b);
  }

  function resultadoCorresponde(resultado, item) {
    if (item.idResultadoPeriodo != null) {
      return mesmoId(resultado.idResultadoPeriodo, item.idResultadoPeriodo);
    }
    const idPeriodo = resultado.idPeriodo ?? resultado.idPeriodoAvaliacao ?? resultado.periodoId;
    if (item.idPeriodo != null && !mesmoId(idPeriodo, item.idPeriodo)) return false;
    if (item.nomePeriodo && resultado.nomePeriodo !== item.nomePeriodo) return false;
    return item.idPeriodo != null || Boolean(item.nomePeriodo);
  }

  /**
   * Localiza aluno/disciplina/resultado atuais correspondentes ao item.
   * Retorna null para rascunho órfão (turma, aluno ou resultado sumiu).
   */
  function localizar(dashboardData, item) {
    for (const escola of dashboardData?.escolas || []) {
      for (const turma of escola.turmas || []) {
        if (!mesmoId(turma.id, item.turmaId)) continue;
        for (const disc of turma.disciplinas || []) {
          if (!mesmoId(disc.id, item.disciplinaId)) continue;
          for (const aluno of disc.alunos || []) {
            const idsAluno = [aluno.matricula, aluno.idAluno, aluno.id];
            if (!idsAluno.some(id => mesmoId(id, item.alunoId))) continue;
            const resultados = aluno.listaResultados || [];
            const resultIndex = resultados.findIndex(resultado =>
              resultadoCorresponde(resultado, item)
              && (item.idAluno == null || resultado.idAluno == null
                || mesmoId(resultado.idAluno, item.idAluno)));
            if (resultIndex < 0) return null;
            return {
              aluno,
              disciplina: {
                id: disc.id,
                turmaId: turma.id,
                nome: item.disciplinaNome || disc.disciplina || 'Disciplina',
              },
              resultado: resultados[resultIndex],
              resultIndex,
            };
          }
          return null;
        }
        return null;
      }
    }
    return null;
  }

  /**
   * Decide o destino de um rascunho diante do valor oficial atual:
   * - 'aplicar': oficial continua igual ao original do rascunho;
   * - 'ja-sincronizado': oficial já é o valor do rascunho;
   * - 'conflito': oficial mudou por fora; não sobrescrever em silêncio.
   */
  function classificar(item, resultadoAtual) {
    const atual = resultadoAtual?.resultado;
    if (valoresIguais(atual, item.aproveitamento)) return 'ja-sincronizado';
    if (valoresIguais(atual, item.resultadoOriginal)) return 'aplicar';
    return 'conflito';
  }

  /**
   * Aplica no cache do dashboard apenas itens já confirmados pela API,
   * para o reload seguinte não montar a tela com a nota antiga.
   *
   * Muta somente os aluno/resultado localizados na cópia em cache:
   * atualiza resultado.resultado, a nota correspondente em aluno.notas
   * e a mediaFinal recalculada. Não toca em fetchedAt (o restante dos
   * dados continua sendo daquela sincronização) nem grava alterações
   * pendentes/com erro, que simplesmente não devem vir nesta lista.
   *
   * opcoes.encontrarNota(aluno, resultado) e
   * opcoes.calcularMediaFinal(listaResultados) vêm da página, que já
   * conhece essas regras; sem elas, só resultado.resultado é atualizado.
   *
   * Retorna { atualizados, naoLocalizados } sem lançar em cache
   * ausente/inválido ou item órfão.
   */
  function aplicarConfirmadosNoCache(cache, itens, opcoes = {}) {
    const lista = Array.isArray(itens) ? itens : [];
    const resumo = { atualizados: 0, naoLocalizados: 0 };
    if (!cache || typeof cache !== 'object' || !cache.data || lista.length === 0) {
      resumo.naoLocalizados = lista.length;
      return resumo;
    }

    for (const item of lista) {
      const localizado = item ? localizar(cache.data, item) : null;
      if (!localizado) {
        resumo.naoLocalizados++;
        continue;
      }
      const { aluno, resultado } = localizado;
      const aproveitamento = normalizarValor(item.aproveitamento);
      resultado.resultado = aproveitamento;

      const nota = typeof opcoes.encontrarNota === 'function'
        ? opcoes.encontrarNota(aluno, resultado)
        : null;
      if (nota) {
        nota.nota = aproveitamento == null
          ? null
          : String(aproveitamento).replace('.', ',');
        if ('resultado' in nota) nota.resultado = aproveitamento;
        // Valor confirmado é oficial: marcadores de pré-visualização
        // não devem fazer a tela reverter a nota depois.
        delete nota.originalNota;
        delete nota.isPreVisAdded;
      }

      if (typeof opcoes.calcularMediaFinal === 'function') {
        aluno.mediaFinal = opcoes.calcularMediaFinal(aluno.listaResultados || []);
      }
      resumo.atualizados++;
    }
    return resumo;
  }

  return Object.freeze({
    VERSAO,
    chave,
    serializarItem,
    criarPayload,
    validarPayload,
    localizar,
    classificar,
    aplicarConfirmadosNoCache,
    valoresIguais,
    normalizarValor,
  });
})();
