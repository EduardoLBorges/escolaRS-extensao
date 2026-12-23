/**
 * Detecção de aulas salvas sem registro de habilidades/conteúdo.
 *
 * Ao salvar uma chamada sem conteúdo, a extensão grava registroConteudo
 * como "Aula"; registros vindos do portal também podem trazer
 * "undefined" ou vir vazios. Essas aulas já têm chamada salva, mas
 * estão sem o registro de habilidades — é essa pendência que o filtro
 * "Sem registro" do registro de chamadas identifica.
 *
 * Aula ainda não registrada (sem chamada salva na data) NÃO entra:
 * ela é pendência de chamada, não de registro de conteúdo.
 *
 * O módulo é puro (sem DOM/storage/rede) para poder ser testado fora
 * do Chrome.
 */
const RegistroConteudo = (() => {
  const CONTEUDOS_SEM_REGISTRO = new Set(['', 'aula', 'undefined', 'null']);

  function normalizarConteudo(valor) {
    if (valor === null || valor === undefined) return '';
    return String(valor).trim().toLowerCase();
  }

  function conteudoSemRegistro(valor) {
    return CONTEUDOS_SEM_REGISTRO.has(normalizarConteudo(valor));
  }

  // Só chamada já salva conta; sem chamada, não é "sem registro".
  function chamadaSemRegistro(chamada) {
    if (!chamada || typeof chamada !== 'object') return false;
    return conteudoSemRegistro(chamada.registroConteudo);
  }

  /**
   * Status único do cartão da aula. "Sem registro" é uma chamada salva,
   * mas sem registro de habilidades/conteúdo; por isso substitui o selo
   * "Salva" em vez de aparecer ao lado dele.
   */
  function statusChamada(chamada) {
    if (!chamada || typeof chamada !== 'object') {
      return {
        codigo: 'pendente',
        rotulo: 'Pendente',
        descricao: 'Chamada ainda não salva',
      };
    }
    if (chamadaSemRegistro(chamada)) {
      return {
        codigo: 'sem-registro',
        rotulo: 'Sem registro',
        descricao: 'Aula salva sem registro de habilidades',
      };
    }
    return {
      codigo: 'salva',
      rotulo: 'Salva',
      descricao: 'Chamada salva com registro de habilidades',
    };
  }

  /**
   * Matrículas com falta numa chamada salva.
   *
   * A API lista em `alunoFaltas` os alunos com faltas, enquanto o estado
   * local logo após salvar guarda todos os alunos e marca as faltas no
   * array `faltas`. Quando há esse detalhe, só contam entradas com
   * períodos de falta; sem detalhe, vale a lista da API. Duplicidades da
   * mesma matrícula contam uma vez.
   */
  function matriculasComFalta(chamada) {
    if (!chamada || typeof chamada !== 'object' || !Array.isArray(chamada.alunoFaltas)) {
      return [];
    }

    const entradas = chamada.alunoFaltas.filter(item =>
      item && typeof item === 'object' &&
      item.matricula !== undefined && item.matricula !== null && item.matricula !== '');
    const temDetalheFaltas = entradas.some(item =>
      Array.isArray(item.faltas) ||
      (item.faltasJustificadas && typeof item.faltasJustificadas === 'object' &&
        Object.keys(item.faltasJustificadas).length > 0));
    const comFalta = temDetalheFaltas
      ? entradas.filter(item =>
        (Array.isArray(item.faltas) && item.faltas.length > 0) ||
        (!Array.isArray(item.faltas) && item.faltasJustificadas &&
          typeof item.faltasJustificadas === 'object' &&
          Object.keys(item.faltasJustificadas).length > 0))
      : entradas;

    const vistas = new Set();
    return comFalta
      .map(item => item.matricula)
      .filter(matricula => {
        const chave = String(matricula);
        if (vistas.has(chave)) return false;
        vistas.add(chave);
        return true;
      });
  }

  function contarFaltas(chamada) {
    return matriculasComFalta(chamada).length;
  }

  // Resumo para o cabeçalho do cartão. Sem chamada salva não há resumo;
  // com chamada salva, zero faltas aparece como "Sem faltas" para o
  // professor confirmar de relance que a frequência foi registrada.
  function resumoFaltas(chamada) {
    if (!chamada || typeof chamada !== 'object') return '';
    const total = contarFaltas(chamada);
    if (total === 0) return 'Sem faltas';
    return total === 1 ? '1 falta' : `${total} faltas`;
  }

  // Semana e histórico são visões de varredura: cartão já salvo começa
  // recolhido. Dia é visão de trabalho e pendente sempre começa aberto.
  function deveRecolherCard(chamada, visao) {
    return Boolean(chamada && typeof chamada === 'object' &&
      (visao === 'semana' || visao === 'historico'));
  }

  function normalizarData(valor) {
    if (!valor) return '';
    let texto = String(valor).trim();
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

  function chamadaNaData(disciplina, isoDate) {
    const chamadas = disciplina?.chamadas;
    if (!Array.isArray(chamadas) || !isoDate) return null;
    return chamadas.find(c => normalizarData(c?.data) === isoDate) || null;
  }

  function aulaSemRegistroNaData(disciplina, isoDate) {
    return chamadaSemRegistro(chamadaNaData(disciplina, isoDate));
  }

  // Conta aulas sem registro numa lista de itens { disciplina, isoDate }
  // (views de dia/semana/histórico montam itens nesse formato).
  function contarSemRegistro(itens) {
    if (!Array.isArray(itens)) return 0;
    return itens.filter(item =>
      aulaSemRegistroNaData(item?.disciplina || item?.aulaConfig?.disciplina, item?.isoDate)
    ).length;
  }

  function periodosDaChamada(disciplina, chamada, isoDate) {
    // A grade semanal traz os períodos reais daquela turma/disciplina
    // naquele dia da semana (diaSemana 1 = domingo, como no restante
    // da tela de chamadas). Sem grade correspondente (aula extra, por
    // exemplo), cai para a quantidade salva na chamada: 1..qtPeriodos.
    const data = new Date(`${isoDate}T12:00:00Z`);
    const diaSemana = Number.isNaN(data.getTime()) ? null : data.getUTCDay() + 1;
    const grade = Array.isArray(disciplina?.listaAulasNaTurmaDisciplina)
      ? disciplina.listaAulasNaTurmaDisciplina
      : [];
    const doDia = grade.filter(aula => Number(aula?.diaSemana) === diaSemana);
    const periodosGrade = [...new Set(doDia
      .map(aula => Number(aula?.periodoAula))
      .filter(periodo => Number.isFinite(periodo) && periodo > 0))]
      .sort((a, b) => a - b);
    const turno = doDia.find(aula => aula?.siglaTurno)?.siglaTurno || null;

    if (periodosGrade.length > 0) {
      return { periodos: periodosGrade, turno };
    }
    const qtPeriodos = Number(chamada?.qtPeriodos);
    const total = Number.isFinite(qtPeriodos) && qtPeriodos > 0 ? Math.trunc(qtPeriodos) : 1;
    return {
      periodos: Array.from({ length: total }, (_, indice) => indice + 1),
      turno,
    };
  }

  /**
   * Todas as aulas sem registro dos dados sincronizados, de todas as
   * escolas/turmas/disciplinas e de todo o período disponível.
   *
   * `ignorados` segue o formato da tela: { 'yyyy-mm-dd': ['turmaId-disciplinaId'] }.
   * Aulas ignoradas ficam fora, como nas demais visões. Duplicidades da
   * mesma turma/disciplina/data contam uma vez só.
   *
   * Ordenação: mais recentes primeiro; no mesmo dia, turma e disciplina
   * em ordem alfabética/numérica.
   */
  function listarTodasSemRegistro(escolas, ignorados = {}) {
    if (!Array.isArray(escolas)) return [];
    const vistos = new Set();
    const itens = [];

    escolas.forEach(escola => {
      const turmas = Array.isArray(escola?.turmas) ? escola.turmas : [];
      turmas.forEach(turma => {
        const disciplinas = Array.isArray(turma?.disciplinas) ? turma.disciplinas : [];
        disciplinas.forEach(disciplina => {
          const chamadas = Array.isArray(disciplina?.chamadas) ? disciplina.chamadas : [];
          chamadas.forEach(chamada => {
            if (!chamadaSemRegistro(chamada)) return;
            const isoDate = normalizarData(chamada.data);
            if (!isoDate) return;

            const chave = `${turma?.id}-${disciplina?.id}-${isoDate}`;
            if (vistos.has(chave)) return;
            vistos.add(chave);

            const ignoradosNoDia = Array.isArray(ignorados?.[isoDate])
              ? ignorados[isoDate]
              : [];
            if (ignoradosNoDia.includes(`${turma?.id}-${disciplina?.id}`)) return;

            const { periodos, turno } = periodosDaChamada(disciplina, chamada, isoDate);
            itens.push({
              escolaNome: escola?.nome || '',
              turmaId: turma?.id,
              turmaNome: turma?.nome || '',
              disciplinaId: disciplina?.id,
              disciplinaNome: disciplina?.nome || '',
              isoDate,
              periodos,
              turno,
              qtPeriodos: periodos.length,
            });
          });
        });
      });
    });

    return itens.sort((a, b) => {
      const porData = b.isoDate.localeCompare(a.isoDate);
      if (porData !== 0) return porData;
      const porTurma = a.turmaNome.localeCompare(b.turmaNome, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
      if (porTurma !== 0) return porTurma;
      return a.disciplinaNome.localeCompare(b.disciplinaNome, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    });
  }

  // Busca sem acento/caixa: "fisica" acha "Física", "101" acha a turma.
  function normalizarBusca(valor) {
    return String(valor ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  function textoBuscavel(item) {
    const [ano, mes, dia] = String(item?.isoDate || '').split('-');
    const dataBr = ano && mes && dia ? `${dia}/${mes}/${ano}` : '';
    return normalizarBusca([
      item?.turmaNome,
      item?.disciplinaNome,
      item?.escolaNome,
      item?.isoDate,
      dataBr,
      dia && mes ? `${dia}/${mes}` : '',
      ano,
    ].filter(Boolean).join(' '));
  }

  /**
   * Filtra a lista global por turma/disciplina/escola/data enquanto o
   * professor digita. Vários termos valem como "e" (ex.: "101 fisica",
   * "fisica 02/03"). Termo vazio devolve a lista inteira.
   */
  function filtrarSemRegistro(itens, termo) {
    if (!Array.isArray(itens)) return [];
    const termos = normalizarBusca(termo).split(/\s+/).filter(Boolean);
    if (termos.length === 0) return [...itens];
    return itens.filter(item => {
      const texto = textoBuscavel(item);
      return termos.every(parte => texto.includes(parte));
    });
  }

  /**
   * Agrupa a lista global por turma/disciplina para atacar uma turma
   * por vez. Grupos com mais pendências primeiro (desempate alfabético
   * por turma/disciplina); dentro do grupo, mais recentes primeiro.
   */
  function agruparSemRegistroPorTurma(itens) {
    if (!Array.isArray(itens)) return [];
    const grupos = new Map();
    itens.forEach(item => {
      const chave = `${item?.escolaNome || ''}|${item?.turmaId ?? item?.turmaNome}|${item?.disciplinaId ?? item?.disciplinaNome}`;
      if (!grupos.has(chave)) {
        grupos.set(chave, {
          escolaNome: item?.escolaNome || '',
          turmaId: item?.turmaId,
          turmaNome: item?.turmaNome || '',
          disciplinaId: item?.disciplinaId,
          disciplinaNome: item?.disciplinaNome || '',
          itens: [],
        });
      }
      grupos.get(chave).itens.push(item);
    });

    const ordenados = [...grupos.values()];
    ordenados.forEach(grupo => {
      grupo.itens.sort((a, b) => b.isoDate.localeCompare(a.isoDate));
      grupo.total = grupo.itens.length;
    });
    return ordenados.sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      const porTurma = a.turmaNome.localeCompare(b.turmaNome, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
      if (porTurma !== 0) return porTurma;
      return a.disciplinaNome.localeCompare(b.disciplinaNome, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    });
  }

  // Resumo da lista global: total de pendências e turmas distintas
  // (mesma turma em disciplinas diferentes conta uma turma só).
  function resumirSemRegistro(itens) {
    if (!Array.isArray(itens)) return { total: 0, turmas: 0 };
    const turmas = new Set(itens.map(item =>
      `${item?.escolaNome || ''}|${item?.turmaId ?? item?.turmaNome}`));
    return { total: itens.length, turmas: turmas.size };
  }

  return {
    normalizarConteudo,
    conteudoSemRegistro,
    chamadaSemRegistro,
    statusChamada,
    matriculasComFalta,
    contarFaltas,
    resumoFaltas,
    deveRecolherCard,
    normalizarData,
    chamadaNaData,
    aulaSemRegistroNaData,
    contarSemRegistro,
    listarTodasSemRegistro,
    normalizarBusca,
    filtrarSemRegistro,
    agruparSemRegistroPorTurma,
    resumirSemRegistro,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = RegistroConteudo;
}
