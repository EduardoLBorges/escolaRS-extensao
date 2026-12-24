/**
 * Agenda do registro de chamadas: quais aulas existem em cada dia.
 *
 * Concentra a lógica que antes vivia espalhada em ui/chamada/chamada.js
 * (e duplicada entre o calendário mensal, a lista do dia e o histórico
 * contínuo): normalização de datas, mapeamento da grade semanal e do
 * histórico de chamadas, vigência do horário customizado, dias letivos
 * adicionados/removidos e os filtros de turma/sem registro.
 *
 * O módulo é puro (sem DOM/storage/rede): recebe escolas, mapas e
 * configurações como dados e devolve as aulas do dia. Depende apenas de
 * AulasPrevistas (turnos), carregado antes dele na tela de chamadas.
 */
const AgendaChamada = (() => {
  function normalizarData(valor) {
    if (!valor) return '';
    let texto = typeof valor !== 'string' ? String(valor) : valor;
    texto = texto.trim();
    if (texto.includes('T')) texto = texto.split('T')[0];
    if (texto.includes(' ')) texto = texto.split(' ')[0];
    if (texto.includes('/')) {
      const partes = texto.split('/');
      if (partes.length === 3) {
        return `${partes[2]}-${partes[1].padStart(2, '0')}-${partes[0].padStart(2, '0')}`;
      }
    }
    return texto;
  }

  function formatarDataIso(data) {
    return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}-${String(data.getDate()).padStart(2, '0')}`;
  }

  function formatarDataBr(data) {
    return `${String(data.getDate()).padStart(2, '0')}/${String(data.getMonth() + 1).padStart(2, '0')}/${data.getFullYear()}`;
  }

  function formatarDataCard(isoDate) {
    const data = new Date(`${isoDate}T12:00:00`);
    if (Number.isNaN(data.getTime())) return isoDate || '';
    const diaSemana = data.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    const dataFormatada = data.toLocaleDateString('pt-BR');
    return `${diaSemana}, ${dataFormatada}`;
  }

  /**
   * Indexa as aulas das escolas em dois mapas:
   * - porDiaDaSemana: jsDay (0=domingo) -> aulas da grade semanal,
   *   com os períodos do mesmo dia agrupados numa aula só;
   * - porDataEspecifica: data ISO -> aulas com chamada já salva
   *   (histórico), marcadas com ehHistorico.
   */
  function mapearAulas(escolas) {
    const porDiaDaSemana = new Map();
    for (let i = 0; i <= 6; i++) {
      porDiaDaSemana.set(i, []);
    }
    const porDataEspecifica = new Map();

    escolas.forEach(escola => {
      escola.turmas.forEach(turma => {
        turma.disciplinas.forEach(disciplina => {
          // As aulas programadas para a semana (cenário normal)
          const listaAulas = disciplina.listaAulasNaTurmaDisciplina || [];
          listaAulas.forEach(aulaConfig => {
            const jsDay = aulaConfig.diaSemana - 1;

            if (jsDay >= 0 && jsDay <= 6) {
              const arr = porDiaDaSemana.get(jsDay);

              const existe = arr.find(a => String(a.disciplina.id) === String(disciplina.id) && String(a.turma.id) === String(turma.id));
              const detalhePeriodo = {
                periodo: aulaConfig.periodoAula,
                siglaTurno: AulasPrevistas.normalizarSiglaTurno(aulaConfig.siglaTurno)
              };
              if (existe) {
                existe.periodos.push(aulaConfig.periodoAula);
                existe.periodosDetalhes.push(detalhePeriodo);
                existe.turno = AulasPrevistas.siglaTurnoUnica(existe.periodosDetalhes.map(detalhe => ({
                  siglaTurno: detalhe.siglaTurno
                })));
              } else {
                arr.push({
                  escolaNome: escola.nome,
                  idCalenEstab: aulaConfig.idCalenEstab || disciplina.chamadas?.[0]?.idCalenEstab || null,
                  turma: turma,
                  disciplina: disciplina,
                  periodos: [aulaConfig.periodoAula],
                  periodosDetalhes: [detalhePeriodo],
                  turno: detalhePeriodo.siglaTurno
                });
              }
            }
          });

          // Aulas do Histórico (Chamadas reais)
          const chamadas = disciplina.chamadas || [];
          chamadas.forEach(chamada => {
            const dataIso = normalizarData(chamada.data);
            if (!dataIso) return;

            if (!porDataEspecifica.has(dataIso)) {
              porDataEspecifica.set(dataIso, []);
            }

            const arr = porDataEspecifica.get(dataIso);
            if (!arr.find(a => String(a.disciplina.id) === String(disciplina.id) && String(a.turma.id) === String(turma.id))) {
              const periodos = chamada.qtPeriodos ? Array.from({ length: chamada.qtPeriodos }, (_, i) => i + 1) : [1];
              const turno = AulasPrevistas.siglaTurnoUnica(disciplina.listaAulasNaTurmaDisciplina);
              arr.push({
                escolaNome: escola.nome,
                idCalenEstab: chamada.idCalenEstab || null,
                turma: turma,
                disciplina: disciplina,
                periodos,
                periodosDetalhes: periodos.map(periodo => ({ periodo, siglaTurno: turno })),
                turno,
                ehHistorico: true
              });
            }
          });
        });
      });
    });

    return { porDiaDaSemana, porDataEspecifica };
  }

  // A aula só está ativa na data se ela não é futura e cai dentro do
  // início de atividade da turma e dos períodos letivos dela.
  function aulaAtivaNaData(aulaConfig, data, hoje = new Date()) {
    const { turma } = aulaConfig;
    const limiteHoje = new Date(hoje);
    limiteHoje.setHours(23, 59, 59, 999);

    if (data > limiteHoje) return false;

    if (turma.dtInicioAtividade) {
      const [y, m, d] = turma.dtInicioAtividade.split('-');
      const dtInicio = new Date(y, m - 1, d);
      dtInicio.setHours(0, 0, 0, 0);
      if (data < dtInicio) return false;
    }

    if (turma.periodos && turma.periodos.length > 0) {
      let minDate = new Date(8640000000000000);
      let maxDate = new Date(-8640000000000000);

      turma.periodos.forEach(p => {
        if (p.dataInicioPeriodo) {
          const [dd, mm, yyyy] = p.dataInicioPeriodo.split('/');
          const d = new Date(yyyy, mm - 1, dd);
          if (d < minDate) minDate = d;
        }
        if (p.dataFimPeriodo) {
          const [dd, mm, yyyy] = p.dataFimPeriodo.split('/');
          const d = new Date(yyyy, mm - 1, dd);
          d.setHours(23, 59, 59, 999);
          if (d > maxDate) maxDate = d;
        }
      });

      const SENTINEL_MIN = 8640000000000000;
      const SENTINEL_MAX = -8640000000000000;

      if (minDate.getTime() !== SENTINEL_MIN && data < minDate) return false;
      if (maxDate.getTime() !== SENTINEL_MAX && data > maxDate) return false;
    }

    return true;
  }

  // O quadro vigente é o mais recente cuja data de início já chegou.
  function horarioVigente(horariosCustomizados, isoDate) {
    if (!horariosCustomizados || horariosCustomizados.length === 0) return null;
    const ordenados = [...horariosCustomizados].sort((a, b) => b.dataInicio.localeCompare(a.dataInicio));
    return ordenados.find(h => h.dataInicio <= isoDate);
  }

  function aplicarPeriodos(aulaConfig, periodos, turno) {
    const siglaTurno = AulasPrevistas.normalizarSiglaTurno(turno) || aulaConfig.turno || null;
    aulaConfig.periodos = Array.isArray(periodos) && periodos.length > 0 ? periodos : [1];
    aulaConfig.turno = siglaTurno;
    aulaConfig.periodosDetalhes = aulaConfig.periodos.map(periodo => ({
      periodo,
      siglaTurno
    }));
    return aulaConfig;
  }

  function montarAula(escolas, idTurma, idDisciplina) {
    let aulaConfig = null;
    escolas.forEach(e => {
      e.turmas.forEach(t => {
        if (parseInt(t.id) === parseInt(idTurma)) {
          t.disciplinas.forEach(d => {
            if (parseInt(d.id) === parseInt(idDisciplina)) {
              const turno = AulasPrevistas.siglaTurnoUnica(d.listaAulasNaTurmaDisciplina);
              aulaConfig = {
                escolaNome: e.nome,
                idCalenEstab: null,
                turma: t,
                disciplina: d,
                periodos: [1], // Default
                periodosDetalhes: [{ periodo: 1, siglaTurno: turno }],
                turno
              };
            }
          });
        }
      });
    });
    return aulaConfig;
  }

  /**
   * Resolve as aulas de um dia: grade semanal ou horário customizado
   * vigente, mais o histórico da data, sem duplicar turma/disciplina,
   * sem as ignoradas e já com os filtros da tela aplicados.
   *
   * contexto: { escolas, mapaPorDiaDaSemana, mapaPorDataEspecifica,
   *             diasLetivos, horariosCustomizados, ignorados }
   * opcoes: { hoje, filtroTurmaNome, somenteSemRegistro,
   *           aulaSemRegistroNaData, turmaId }
   *
   * Com turmaId (histórico contínuo), dias letivos e o bloqueio de fim
   * de semana não se aplicam e só entram aulas daquela turma.
   *
   * Retorna { isoDate, diaLetivo, aulas }; diaLetivo é a configuração
   * do dia (adicionar/remover), quando existe, para a tela marcar o
   * calendário.
   */
  function aulasDoDia(contexto, data, opcoes = {}) {
    const isoDate = formatarDataIso(data);
    const diaDaSemana = data.getDay();
    const modoTurma = opcoes.turmaId !== undefined && opcoes.turmaId !== null;

    const diaLetivo = modoTurma
      ? undefined
      : contexto.diasLetivos.find(dl => dl.data === isoDate);
    let jsDay = diaDaSemana;
    if (diaLetivo && diaLetivo.tipo === 'adicionar') {
      jsDay = diaLetivo.diaSemanaRef;
    }

    const horarioCustomizado = horarioVigente(contexto.horariosCustomizados, isoDate);
    let aulasRegulares = [];

    if (diaLetivo && diaLetivo.tipo === 'remover') {
      // Feriado ou recesso: sem aulas regulares
      aulasRegulares = [];
    } else if (!modoTurma && !diaLetivo && (diaDaSemana === 0 || diaDaSemana === 6)) {
      // Finais de semana bloqueados por padrão se não forem "Adicionados"
      aulasRegulares = [];
    } else if (horarioCustomizado) {
      const aulasCustomizadas = horarioCustomizado.aulas.filter(a =>
        a.diaSemana == jsDay && (!modoTurma || a.idTurma == opcoes.turmaId));
      aulasCustomizadas.forEach(c => {
        const aulaConfig = montarAula(contexto.escolas, c.idTurma, c.idDisciplina);
        if (aulaConfig) {
          aplicarPeriodos(aulaConfig, c.periodos, c.turno);
          aulasRegulares.push(aulaConfig);
        }
      });
    } else {
      const aulasDaGrade = contexto.mapaPorDiaDaSemana.get(jsDay) || [];
      // Se for dia adicionado, ignoramos aulaAtivaNaData para não barrar
      // o sábado que geralmente estaria inativo
      aulasRegulares = aulasDaGrade.filter(aula =>
        (!modoTurma || aula.turma.id === opcoes.turmaId) &&
        ((diaLetivo && diaLetivo.tipo === 'adicionar') ||
          aulaAtivaNaData(aula, data, opcoes.hoje)));
    }

    let aulasHistorico = contexto.mapaPorDataEspecifica.get(isoDate) || [];
    if (modoTurma) {
      aulasHistorico = aulasHistorico.filter(aula => aula.turma.id === opcoes.turmaId);
    }

    const aulasDoDiaMap = new Map();
    [...aulasRegulares, ...aulasHistorico].forEach(aula => {
      const chave = `${aula.turma.id}-${aula.disciplina.id}`;
      if (!aulasDoDiaMap.has(chave)) aulasDoDiaMap.set(chave, aula);
    });

    const ignoradosNoDia = contexto.ignorados[isoDate] || [];
    let aulas = Array.from(aulasDoDiaMap.values())
      .filter(aula => !ignoradosNoDia.includes(`${aula.turma.id}-${aula.disciplina.id}`));

    if (opcoes.filtroTurmaNome) {
      aulas = aulas.filter(aula =>
        aula.turma?.nome === opcoes.filtroTurmaNome ||
        (aula.nomeDisc && aula.nomeDisc.includes(opcoes.filtroTurmaNome)));
    }
    if (opcoes.somenteSemRegistro && opcoes.aulaSemRegistroNaData) {
      aulas = aulas.filter(aula => opcoes.aulaSemRegistroNaData(aula.disciplina, isoDate));
    }

    return { isoDate, diaLetivo, aulas };
  }

  return Object.freeze({
    normalizarData,
    formatarDataIso,
    formatarDataBr,
    formatarDataCard,
    mapearAulas,
    aulaAtivaNaData,
    horarioVigente,
    aplicarPeriodos,
    montarAula,
    aulasDoDia,
  });
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = AgendaChamada;
}
