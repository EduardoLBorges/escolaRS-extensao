/**
 * Testes da agenda de chamadas (extraída de ui/chamada/chamada.js).
 *
 * Rodar com: node --test tests/agenda-chamada.test.js
 * Nenhum dado real é usado.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function loadModule() {
  const context = vm.createContext({ console });
  for (const file of ['utils/aulasPrevistas.js', 'utils/registroConteudo.js', 'utils/agendaChamada.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), context, { filename: file });
  }
  return {
    AgendaChamada: vm.runInContext('AgendaChamada', context),
    RegistroConteudo: vm.runInContext('RegistroConteudo', context),
  };
}

function escolasFixture() {
  const disciplina = {
    id: 20,
    nome: 'Física',
    listaAulasNaTurmaDisciplina: [
      // diaSemana da API: 2 = segunda ... 6 = sexta (jsDay = diaSemana - 1)
      { diaSemana: 2, periodoAula: 1, siglaTurno: 'M', idCalenEstab: 7 },
      { diaSemana: 2, periodoAula: 2, siglaTurno: 'M' },
      { diaSemana: 4, periodoAula: 3, siglaTurno: 'T' },
    ],
    chamadas: [
      { data: '2026-03-02T00:00:00', qtPeriodos: 2, idCalenEstab: 7, registroConteudo: 'Aula' },
      { data: '04/03/2026', qtPeriodos: 1, registroConteudo: 'Óptica' },
    ],
  };
  const turma = {
    id: 10,
    nome: 'Turma Exemplo',
    dtInicioAtividade: '2026-02-01',
    periodos: [{ dataInicioPeriodo: '01/02/2026', dataFimPeriodo: '30/11/2026' }],
    disciplinas: [disciplina],
  };
  return [{ nome: 'Escola Exemplo', turmas: [turma] }];
}

function contextoFixture(overrides = {}) {
  const { AgendaChamada, RegistroConteudo } = loadModule();
  const escolas = escolasFixture();
  const mapas = AgendaChamada.mapearAulas(escolas);
  return {
    AgendaChamada,
    RegistroConteudo,
    escolas,
    contexto: {
      escolas,
      mapaPorDiaDaSemana: mapas.porDiaDaSemana,
      mapaPorDataEspecifica: mapas.porDataEspecifica,
      diasLetivos: [],
      horariosCustomizados: [],
      ignorados: {},
      ...overrides,
    },
  };
}

test('normalizarData aceita ISO, datetime e dd/mm/aaaa', () => {
  const { AgendaChamada } = loadModule();
  assert.equal(AgendaChamada.normalizarData('2026-03-02'), '2026-03-02');
  assert.equal(AgendaChamada.normalizarData('2026-03-02T10:30:00'), '2026-03-02');
  assert.equal(AgendaChamada.normalizarData('2026-03-02 10:30'), '2026-03-02');
  assert.equal(AgendaChamada.normalizarData('2/3/2026'), '2026-03-02');
  assert.equal(AgendaChamada.normalizarData(' 02/03/2026 '), '2026-03-02');
  assert.equal(AgendaChamada.normalizarData(''), '');
  assert.equal(AgendaChamada.normalizarData(null), '');
  assert.equal(AgendaChamada.normalizarData(undefined), '');
});

test('formatadores de data mantêm o formato exibido', () => {
  const { AgendaChamada } = loadModule();
  const data = new Date(2026, 2, 2); // segunda, 02/03/2026
  assert.equal(AgendaChamada.formatarDataIso(data), '2026-03-02');
  assert.equal(AgendaChamada.formatarDataBr(data), '02/03/2026');
  assert.match(AgendaChamada.formatarDataCard('2026-03-02'), /seg, 02\/03\/2026/);
  assert.equal(AgendaChamada.formatarDataCard(''), '');
});

test('mapearAulas agrupa períodos do mesmo dia e indexa o histórico por data', () => {
  const { AgendaChamada } = loadModule();
  const mapas = AgendaChamada.mapearAulas(escolasFixture());

  const segunda = mapas.porDiaDaSemana.get(1);
  assert.equal(segunda.length, 1);
  assert.deepEqual([...segunda[0].periodos], [1, 2]);
  assert.equal(segunda[0].turno, 'M');
  assert.equal(segunda[0].escolaNome, 'Escola Exemplo');
  assert.equal(segunda[0].idCalenEstab, 7);

  const quarta = mapas.porDiaDaSemana.get(3);
  assert.equal(quarta.length, 1);
  assert.deepEqual([...quarta[0].periodos], [3]);
  assert.equal(quarta[0].turno, 'T');

  assert.equal(mapas.porDiaDaSemana.get(0).length, 0);
  const historico = mapas.porDataEspecifica.get('2026-03-02');
  assert.equal(historico.length, 1);
  assert.equal(historico[0].ehHistorico, true);
  assert.deepEqual([...historico[0].periodos], [1, 2]);
  assert.equal(mapas.porDataEspecifica.get('2026-03-04').length, 1);
});

test('aulaAtivaNaData respeita início da turma, período letivo e futuro', () => {
  const { AgendaChamada } = loadModule();
  const escolas = escolasFixture();
  const aula = { turma: escolas[0].turmas[0] };
  const hoje = new Date(2026, 2, 10, 12);

  assert.equal(AgendaChamada.aulaAtivaNaData(aula, new Date(2026, 2, 2), hoje), true);
  assert.equal(AgendaChamada.aulaAtivaNaData(aula, new Date(2026, 0, 20), hoje), false);
  assert.equal(AgendaChamada.aulaAtivaNaData(aula, new Date(2026, 11, 15), hoje), false);
  assert.equal(AgendaChamada.aulaAtivaNaData(aula, new Date(2026, 2, 20), hoje), false);
});

test('horarioVigente escolhe o quadro mais recente já iniciado', () => {
  const { AgendaChamada } = loadModule();
  const horarios = [
    { id: 'a', dataInicio: '2026-02-01', aulas: [] },
    { id: 'b', dataInicio: '2026-03-01', aulas: [] },
    { id: 'c', dataInicio: '2026-04-01', aulas: [] },
  ];
  assert.equal(AgendaChamada.horarioVigente(horarios, '2026-03-15').id, 'b');
  assert.equal(AgendaChamada.horarioVigente(horarios, '2026-02-01').id, 'a');
  assert.equal(AgendaChamada.horarioVigente([], '2026-03-15'), null);
  assert.ok(!AgendaChamada.horarioVigente(horarios, '2026-01-15'));
  // não reordena a lista original
  assert.deepEqual(horarios.map(h => h.id), ['a', 'b', 'c']);
});

test('montarAula e aplicarPeriodos montam a configuração a partir dos ids', () => {
  const { AgendaChamada } = loadModule();
  const escolas = escolasFixture();
  const aula = AgendaChamada.montarAula(escolas, '10', '20');
  assert.equal(aula.escolaNome, 'Escola Exemplo');
  assert.equal(aula.turma.nome, 'Turma Exemplo');
  assert.deepEqual([...aula.periodos], [1]);
  // turnos mistos na grade -> sem turno único
  assert.equal(aula.turno, null);
  assert.equal(AgendaChamada.montarAula(escolas, 999, 20), null);

  AgendaChamada.aplicarPeriodos(aula, [3, 4], 't');
  assert.deepEqual([...aula.periodos], [3, 4]);
  assert.equal(aula.turno, 'T');
  assert.deepEqual(aula.periodosDetalhes.map(d => d.siglaTurno), ['T', 'T']);

  AgendaChamada.aplicarPeriodos(aula, [], null);
  assert.deepEqual([...aula.periodos], [1]);
  assert.equal(aula.turno, 'T');
});

test('aulasDoDia junta grade e histórico sem duplicar, e respeita ignorados', () => {
  const { AgendaChamada, contexto } = contextoFixture();
  const segunda = new Date(2026, 2, 2);
  const resultado = AgendaChamada.aulasDoDia(contexto, segunda, { hoje: new Date(2026, 2, 10) });
  assert.equal(resultado.isoDate, '2026-03-02');
  assert.equal(resultado.diaLetivo, undefined);
  assert.equal(resultado.aulas.length, 1);
  assert.deepEqual([...resultado.aulas[0].periodos], [1, 2]);

  const ignorando = { ...contexto, ignorados: { '2026-03-02': ['10-20'] } };
  assert.equal(
    AgendaChamada.aulasDoDia(ignorando, segunda, { hoje: new Date(2026, 2, 10) }).aulas.length,
    0
  );
});

test('aulasDoDia bloqueia fim de semana e dia removido, mas mantém o histórico', () => {
  const { AgendaChamada, contexto } = contextoFixture();
  const hoje = new Date(2026, 2, 10);
  // sábado 07/03/2026 sem dia letivo adicionado: sem grade e sem histórico
  assert.equal(AgendaChamada.aulasDoDia(contexto, new Date(2026, 2, 7), { hoje }).aulas.length, 0);

  // segunda removida (feriado): grade some, histórico da data continua
  const removido = {
    ...contexto,
    diasLetivos: [{ data: '2026-03-02', tipo: 'remover', observacao: 'Feriado' }],
  };
  const resultado = AgendaChamada.aulasDoDia(removido, new Date(2026, 2, 2), { hoje });
  assert.equal(resultado.diaLetivo.tipo, 'remover');
  assert.equal(resultado.aulas.length, 1);
  assert.equal(resultado.aulas[0].ehHistorico, true);
});

test('aulasDoDia usa o dia de referência em sábado letivo adicionado', () => {
  const { AgendaChamada, contexto } = contextoFixture({
    diasLetivos: [{ data: '2026-03-07', tipo: 'adicionar', diaSemanaRef: 1 }],
  });
  const resultado = AgendaChamada.aulasDoDia(contexto, new Date(2026, 2, 7), {
    hoje: new Date(2026, 2, 10),
  });
  assert.equal(resultado.aulas.length, 1);
  assert.deepEqual([...resultado.aulas[0].periodos], [1, 2]);
});

test('aulasDoDia prefere o horário customizado vigente à grade da API', () => {
  const { AgendaChamada, contexto } = contextoFixture({
    horariosCustomizados: [{
      id: 'h1',
      dataInicio: '2026-03-01',
      aulas: [{ diaSemana: 1, idTurma: 10, idDisciplina: 20, periodos: [5], turno: 'N' }],
    }],
  });
  const resultado = AgendaChamada.aulasDoDia(contexto, new Date(2026, 2, 2), {
    hoje: new Date(2026, 2, 10),
  });
  assert.equal(resultado.aulas.length, 1);
  assert.deepEqual([...resultado.aulas[0].periodos], [5]);
  assert.equal(resultado.aulas[0].turno, 'N');
});

test('aulasDoDia aplica filtro de turma e de aulas sem registro', () => {
  const { AgendaChamada, RegistroConteudo, contexto } = contextoFixture();
  const opcoes = {
    hoje: new Date(2026, 2, 10),
    aulaSemRegistroNaData: RegistroConteudo.aulaSemRegistroNaData,
  };
  // 02/03 foi salva como "Aula" (sem registro); 04/03 tem conteúdo real
  assert.equal(AgendaChamada.aulasDoDia(contexto, new Date(2026, 2, 2), {
    ...opcoes, somenteSemRegistro: true,
  }).aulas.length, 1);
  assert.equal(AgendaChamada.aulasDoDia(contexto, new Date(2026, 2, 4), {
    ...opcoes, somenteSemRegistro: true,
  }).aulas.length, 0);
  assert.equal(AgendaChamada.aulasDoDia(contexto, new Date(2026, 2, 2), {
    ...opcoes, filtroTurmaNome: 'Outra Turma',
  }).aulas.length, 0);
  assert.equal(AgendaChamada.aulasDoDia(contexto, new Date(2026, 2, 2), {
    ...opcoes, filtroTurmaNome: 'Turma Exemplo',
  }).aulas.length, 1);
});

test('aulasDoDia no modo histórico filtra pela turma sem bloquear fim de semana', () => {
  const { AgendaChamada, contexto } = contextoFixture();
  const hoje = new Date(2026, 2, 10);
  assert.equal(AgendaChamada.aulasDoDia(contexto, new Date(2026, 2, 2), {
    hoje, turmaId: 10,
  }).aulas.length, 1);
  assert.equal(AgendaChamada.aulasDoDia(contexto, new Date(2026, 2, 2), {
    hoje, turmaId: 999,
  }).aulas.length, 0);
});

test('tela de chamadas carrega o módulo da agenda antes de chamada.js', () => {
  const html = fs.readFileSync(path.join(ROOT, 'ui/chamada/chamada.html'), 'utf8');
  const agenda = html.indexOf('utils/agendaChamada.js');
  const chamada = html.indexOf('src="chamada.js"');
  assert.ok(agenda !== -1 && chamada !== -1 && agenda < chamada);
});
