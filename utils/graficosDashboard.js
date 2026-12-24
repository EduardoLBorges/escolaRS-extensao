/**
 * Dados dos gráficos do dashboard: distribuição de desempenho,
 * histograma por faixa, evolução da média e recuperação (ER).
 *
 * Só o cálculo mora aqui; o desenho com Chart.js (cores, títulos,
 * tooltips) continua em ui/dashboard/dashboard.js, que recebe estes
 * números prontos. O módulo é puro (sem DOM) e depende apenas de
 * getNotaTexto/ehResultadoER de utils/notas.js, carregado antes dele.
 */
const GraficosDashboard = (() => {
  const FAIXAS_HISTOGRAMA = Object.freeze([
    { label: '0 – 2', min: 0, max: 2 },
    { label: '2 – 4', min: 2, max: 4 },
    { label: '4 – 5', min: 4, max: 5 },
    { label: '5 – 6', min: 5, max: 6 },
    { label: '6 – 8', min: 6, max: 8 },
    { label: '8 – 10', min: 8, max: 10.1 },
  ].map(faixa => Object.freeze(faixa)));

  /**
   * Nota numérica do aluno para o período selecionado, ou a média
   * final quando nenhum período está selecionado. Sem nota -> null.
   */
  function notaParaGrafico(aluno, periodoSelecionado) {
    if (!periodoSelecionado) {
      return aluno.mediaFinal != null && Number.isFinite(Number(aluno.mediaFinal))
        ? Number(aluno.mediaFinal)
        : null;
    }
    const notaTxt = getNotaTexto(aluno.notas, periodoSelecionado);
    if (notaTxt === '--') return null;
    const valor = parseFloat(String(notaTxt).replace('*', '').replace(',', '.'));
    return isNaN(valor) ? null : valor;
  }

  function distribuicao(alunos, periodoSelecionado) {
    let aprovados = 0, recuperacao = 0, reprovados = 0, semNota = 0;

    for (const aluno of alunos) {
      const nota = notaParaGrafico(aluno, periodoSelecionado);
      if (nota !== null) {
        if (nota >= 6) aprovados++;
        else if (nota >= 5) recuperacao++;
        else reprovados++;
      } else {
        semNota++;
      }
    }

    return { aprovados, recuperacao, reprovados, semNota, total: alunos.length };
  }

  function histograma(alunos, periodoSelecionado) {
    const contagens = FAIXAS_HISTOGRAMA.map(() => 0);
    let comNota = 0;

    for (const aluno of alunos) {
      const nota = notaParaGrafico(aluno, periodoSelecionado);
      if (nota !== null) {
        comNota++;
        for (let i = 0; i < FAIXAS_HISTOGRAMA.length; i++) {
          if (nota >= FAIXAS_HISTOGRAMA[i].min && nota < FAIXAS_HISTOGRAMA[i].max) {
            contagens[i]++;
            break;
          }
        }
      }
    }

    return { faixas: FAIXAS_HISTOGRAMA, contagens, comNota };
  }

  // Média da turma em cada período; período sem nenhuma nota -> null.
  function mediasPorPeriodo(alunos, periodos) {
    return periodos.map(periodo => {
      const notas = [];
      for (const aluno of alunos) {
        const notaTxt = getNotaTexto(aluno.notas, periodo);
        const nota = parseFloat(String(notaTxt).replace('*', '').replace(',', '.'));
        if (!isNaN(nota)) notas.push(nota);
      }
      return notas.length > 0 ? (notas.reduce((a, b) => a + b, 0) / notas.length) : null;
    });
  }

  /**
   * Por período: quantos alunos foram para o Exame de Recuperação
   * (nota regular < 6 com nota de ER lançada) e quantos recuperaram.
   */
  function recuperacaoPorPeriodo(alunos, periodos) {
    return periodos.map(periodo => {
      const numMatch = periodo.match(/\d+/);
      if (!numMatch) return { label: periodo, comER: 0, recuperou: 0, naoRecuperou: 0 };
      const numPeriodo = numMatch[0];
      const isSemestre = periodo.toLowerCase().includes('sem');

      let comER = 0, recuperou = 0, naoRecuperou = 0;

      for (const aluno of alunos) {
        if (!aluno.notas) continue;

        let notaRegular = null;
        let notaER = null;

        for (const item of aluno.notas) {
          const nome = (item.trimestre || item.nomePeriodo || '').toLowerCase();
          if (!nome || !nome.includes(numPeriodo)) continue;

          if (ehResultadoER(nome)) {
            const valor = parseFloat(String(item.nota || '').replace(',', '.'));
            if (!isNaN(valor)) notaER = valor;
          } else if ((isSemestre && nome.includes('sem')) || (!isSemestre && nome.includes('trim'))) {
            const valor = parseFloat(String(item.nota || '').replace(',', '.'));
            if (!isNaN(valor)) notaRegular = valor;
          }
        }

        if (notaER !== null && notaRegular !== null && notaRegular < 6) {
          comER++;
          if (notaER >= 6) recuperou++;
          else naoRecuperou++;
        }
      }

      return { label: periodo, comER, recuperou, naoRecuperou };
    });
  }

  return Object.freeze({
    notaParaGrafico,
    distribuicao,
    histograma,
    mediasPorPeriodo,
    recuperacaoPorPeriodo,
  });
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = GraficosDashboard;
}
