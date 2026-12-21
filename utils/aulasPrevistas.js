/**
 * Resumo de aulas previstas/executadas e da grade semanal de uma disciplina.
 *
 * Os campos vêm de listarEscolasDoProfessorEChamadas:
 * - disciplina.qtAulasPrevistas
 * - disciplina.qtAulasExecutadas
 * - disciplina.listaAulasNaTurmaDisciplina[] com diaSemana, siglaTurno e
 *   periodoAula.
 *
 * O módulo é puro (sem DOM/storage) para poder ser testado fora do Chrome e
 * tolera respostas/cache antigos sem esses campos.
 */
const AulasPrevistas = (() => {
  const NOMES_DIAS = {
    1: 'Domingo',
    2: 'Segunda',
    3: 'Terça',
    4: 'Quarta',
    5: 'Quinta',
    6: 'Sexta',
    7: 'Sábado',
  };

  const NOMES_TURNOS = {
    M: 'Manhã',
    T: 'Tarde',
    N: 'Noite',
  };

  function numeroOuNull(valor) {
    if (valor === null || valor === undefined || valor === '') return null;
    const numero = Number(valor);
    return Number.isFinite(numero) ? numero : null;
  }

  function normalizarSiglaTurno(valor) {
    if (typeof valor !== 'string') return null;
    const sigla = valor.trim().charAt(0).toUpperCase();
    return sigla || null;
  }

  function nomeTurno(sigla) {
    const normalizada = normalizarSiglaTurno(sigla);
    return normalizada ? (NOMES_TURNOS[normalizada] || normalizada) : null;
  }

  function resumirGrade(listaAulas) {
    const grupos = new Map();

    for (const aula of Array.isArray(listaAulas) ? listaAulas : []) {
      const diaSemana = numeroOuNull(aula?.diaSemana);
      const periodo = numeroOuNull(aula?.periodoAula);
      if (diaSemana === null || periodo === null) continue;

      const siglaTurno = normalizarSiglaTurno(aula.siglaTurno);
      const chave = `${diaSemana}|${siglaTurno || ''}`;
      if (!grupos.has(chave)) {
        grupos.set(chave, {
          diaSemana,
          diaNome: NOMES_DIAS[diaSemana] || `Dia ${diaSemana}`,
          siglaTurno,
          turnoNome: nomeTurno(siglaTurno),
          periodos: [],
        });
      }

      const grupo = grupos.get(chave);
      if (!grupo.periodos.includes(periodo)) grupo.periodos.push(periodo);
    }

    return [...grupos.values()]
      .map(grupo => ({ ...grupo, periodos: [...grupo.periodos].sort((a, b) => a - b) }))
      .sort((a, b) => a.diaSemana - b.diaSemana ||
        String(a.siglaTurno || '').localeCompare(String(b.siglaTurno || '')) ||
        (a.periodos[0] || 0) - (b.periodos[0] || 0));
  }

  function formatarGrade(grade) {
    if (!Array.isArray(grade) || grade.length === 0) return '—';
    return grade.map(grupo => {
      const periodos = grupo.periodos.map(periodo => `${periodo}º`).join(', ');
      const turno = grupo.siglaTurno ? ` (${grupo.siglaTurno})` : '';
      return `${grupo.diaNome}${turno}: ${periodos}`;
    }).join(' · ');
  }

  function resumirDisciplina(escola, turma, disciplina) {
    const previstas = numeroOuNull(disciplina?.qtAulasPrevistas);
    const executadas = numeroOuNull(disciplina?.qtAulasExecutadas);
    const faltantes = previstas !== null && executadas !== null
      ? Math.max(previstas - executadas, 0)
      : null;
    const percentual = previstas !== null && previstas > 0 && executadas !== null
      ? Math.min(Math.max((executadas / previstas) * 100, 0), 100)
      : null;
    const grade = resumirGrade(disciplina?.listaAulasNaTurmaDisciplina);
    const turnos = [...new Set(grade.map(grupo => grupo.siglaTurno).filter(Boolean))];

    return {
      escolaNome: escola?.nome || 'Escola não informada',
      turmaNome: turma?.nome || 'Turma não informada',
      disciplinaNome: disciplina?.nome || 'Disciplina não informada',
      previstas,
      executadas,
      faltantes,
      percentual,
      grade,
      gradeTexto: formatarGrade(grade),
      aulasSemanais: grade.reduce((total, grupo) => total + grupo.periodos.length, 0),
      turnos,
    };
  }

  function montarRelacao(escolas) {
    const itens = [];

    for (const escola of Array.isArray(escolas) ? escolas : []) {
      for (const turma of Array.isArray(escola?.turmas) ? escola.turmas : []) {
        for (const disciplina of Array.isArray(turma?.disciplinas) ? turma.disciplinas : []) {
          itens.push(resumirDisciplina(escola, turma, disciplina));
        }
      }
    }

    itens.sort((a, b) =>
      a.escolaNome.localeCompare(b.escolaNome, 'pt-BR') ||
      a.turmaNome.localeCompare(b.turmaNome, 'pt-BR', { numeric: true }) ||
      a.disciplinaNome.localeCompare(b.disciplinaNome, 'pt-BR'));

    // Totais só somam itens completos, para não misturar previstas de uma
    // disciplina com executadas ausentes de outra em respostas antigas.
    const totais = itens.reduce((acc, item) => {
      if (item.previstas !== null && item.executadas !== null) {
        acc.previstas += item.previstas;
        acc.executadas += item.executadas;
        acc.faltantes += item.faltantes;
      }
      return acc;
    }, { previstas: 0, executadas: 0, faltantes: 0 });

    totais.percentual = totais.previstas > 0
      ? Math.min(Math.max((totais.executadas / totais.previstas) * 100, 0), 100)
      : null;

    return { itens, totais };
  }

  /**
   * Formata os períodos do class-meta, acrescentando a sigla do turno quando
   * conhecida. Aceita detalhes alinhados ([{ periodo, siglaTurno }]), uma
   * lista de siglas alinhada aos períodos ou uma sigla única de fallback.
   */
  function formatarPeriodosComTurno(periodos, detalhesOuSiglas, siglaFallback) {
    const listaPeriodos = (Array.isArray(periodos) ? periodos : [])
      .map(numeroOuNull)
      .filter(periodo => periodo !== null);
    if (listaPeriodos.length === 0) return '—';

    const detalhes = Array.isArray(detalhesOuSiglas) ? detalhesOuSiglas : [];
    const fallback = normalizarSiglaTurno(siglaFallback);

    return listaPeriodos.map((periodo, indice) => {
      const detalhe = detalhes[indice];
      const sigla = normalizarSiglaTurno(
        detalhe && typeof detalhe === 'object' ? detalhe.siglaTurno : detalhe
      ) || fallback;
      return sigla ? `${periodo}º (${sigla})` : `${periodo}º`;
    }).join(', ');
  }

  function siglaTurnoUnica(listaAulas) {
    const siglas = [...new Set(
      (Array.isArray(listaAulas) ? listaAulas : [])
        .map(aula => normalizarSiglaTurno(aula?.siglaTurno))
        .filter(Boolean)
    )];
    return siglas.length === 1 ? siglas[0] : null;
  }

  return Object.freeze({
    numeroOuNull,
    normalizarSiglaTurno,
    nomeTurno,
    resumirGrade,
    formatarGrade,
    resumirDisciplina,
    montarRelacao,
    formatarPeriodosComTurno,
    siglaTurnoUnica,
  });
})();
