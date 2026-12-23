/**
 * Testes do filtro "Sem registro" do registro de chamadas.
 *
 * Rodar com: node --test tests/registro-conteudo.test.js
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
  vm.runInContext(
    fs.readFileSync(path.join(ROOT, 'utils/registroConteudo.js'), 'utf8'),
    context,
    { filename: 'utils/registroConteudo.js' }
  );
  return vm.runInContext('RegistroConteudo', context);
}

test('conteúdo vazio, "Aula" e "undefined" contam como sem registro', () => {
  const R = loadModule();
  for (const valor of ['', '   ', null, undefined, 'Aula', 'aula', ' AULA ', 'undefined', 'Undefined', 'null']) {
    assert.equal(R.conteudoSemRegistro(valor), true, JSON.stringify(valor));
  }
});

test('conteúdo real não conta como sem registro', () => {
  const R = loadModule();
  for (const valor of ['Aula de revisão', 'Movimento uniforme', 'Habilidade EF09CI01', 'undefined behavior']) {
    assert.equal(R.conteudoSemRegistro(valor), false, valor);
  }
});

test('só chamada já salva conta; aula sem chamada não entra', () => {
  const R = loadModule();
  assert.equal(R.chamadaSemRegistro(null), false);
  assert.equal(R.chamadaSemRegistro(undefined), false);
  assert.equal(R.chamadaSemRegistro({ registroConteudo: 'Aula' }), true);
  assert.equal(R.chamadaSemRegistro({}), true);
  assert.equal(R.chamadaSemRegistro({ registroConteudo: 'Óptica geométrica' }), false);
});

test('aulaSemRegistroNaData casa a chamada da data', () => {
  const R = loadModule();
  const disciplina = {
    chamadas: [
      { data: '2026-03-02', registroConteudo: 'Aula' },
      { data: '03/03/2026', registroConteudo: 'undefined' },
      { data: '2026-03-04T00:00:00', registroConteudo: 'Leis de Newton' },
    ],
  };
  assert.equal(R.aulaSemRegistroNaData(disciplina, '2026-03-02'), true);
  assert.equal(R.aulaSemRegistroNaData(disciplina, '2026-03-03'), true);
  assert.equal(R.aulaSemRegistroNaData(disciplina, '2026-03-04'), false);
  // Sem chamada salva na data: pendência de chamada, não de registro.
  assert.equal(R.aulaSemRegistroNaData(disciplina, '2026-03-05'), false);
  assert.equal(R.aulaSemRegistroNaData(null, '2026-03-02'), false);
  assert.equal(R.aulaSemRegistroNaData({}, '2026-03-02'), false);
});

test('contarSemRegistro conta itens de dia/semana/histórico', () => {
  const R = loadModule();
  const disc = (conteudo) => ({ chamadas: [{ data: '2026-03-02', registroConteudo: conteudo }] });
  const itens = [
    { disciplina: disc('Aula'), isoDate: '2026-03-02' },
    { aulaConfig: { disciplina: disc('undefined') }, isoDate: '2026-03-02' },
    { disciplina: disc('Termodinâmica'), isoDate: '2026-03-02' },
    { disciplina: { chamadas: [] }, isoDate: '2026-03-02' },
  ];
  assert.equal(R.contarSemRegistro(itens), 2);
  assert.equal(R.contarSemRegistro(null), 0);
});

test('listarTodasSemRegistro reúne todas as turmas, ordena e respeita ignoradas', () => {
  const R = loadModule();
  const escolas = [
    {
      nome: 'Escola A',
      turmas: [
        {
          id: 10,
          nome: 'Turma 102',
          disciplinas: [{
            id: 20,
            nome: 'Física',
            // 2026-03-02 é segunda-feira (diaSemana 2): períodos reais 3 e 4.
            listaAulasNaTurmaDisciplina: [
              { diaSemana: 2, periodoAula: 4, siglaTurno: 'M' },
              { diaSemana: 2, periodoAula: 3, siglaTurno: 'M' },
              { diaSemana: 4, periodoAula: 1, siglaTurno: 'M' },
            ],
            chamadas: [
              { data: '2026-03-02', registroConteudo: 'Aula', qtPeriodos: 2 },
              { data: '2026-03-02', registroConteudo: 'undefined', qtPeriodos: 2 },
              { data: '2026-03-04', registroConteudo: 'Leis de Newton', qtPeriodos: 1 },
            ],
          }],
        },
        {
          id: 11,
          nome: 'Turma 101',
          disciplinas: [{
            id: 21,
            nome: 'Projeto Integrador',
            chamadas: [
              { data: '05/03/2026', registroConteudo: '', qtPeriodos: 3 },
              { data: '2026-03-06', registroConteudo: 'undefined', qtPeriodos: 1 },
            ],
          }],
        },
      ],
    },
    {
      nome: 'Escola B',
      turmas: [{
        id: 12,
        nome: 'Turma 201',
        disciplinas: [{
          id: 22,
          nome: 'Física',
          chamadas: [{ data: '2026-03-05T00:00:00', registroConteudo: 'aula', qtPeriodos: 1 }],
        }],
      }],
    },
  ];

  const todas = R.listarTodasSemRegistro(escolas, {
    '2026-03-06': ['11-21'],
  });

  // Mais recentes primeiro; duplicidade 102/2026-03-02 conta uma vez;
  // a ignorada de 2026-03-06 fica fora; conteúdo real não entra.
  assert.deepEqual(
    [...todas.map(item => [item.isoDate, item.turmaNome, item.disciplinaNome])],
    [
      ['2026-03-05', 'Turma 101', 'Projeto Integrador'],
      ['2026-03-05', 'Turma 201', 'Física'],
      ['2026-03-02', 'Turma 102', 'Física'],
    ]
  );
  // Sem grade no dia: períodos 1..qtPeriodos.
  assert.deepEqual([...todas[0].periodos], [1, 2, 3]);
  assert.equal(todas[0].qtPeriodos, 3);
  // Com grade no dia: períodos reais e turno.
  assert.deepEqual([...todas[2].periodos], [3, 4]);
  assert.equal(todas[2].turno, 'M');
  assert.equal(todas[2].escolaNome, 'Escola A');

  assert.deepEqual([...R.listarTodasSemRegistro(null)], []);
  assert.deepEqual([...R.listarTodasSemRegistro([])], []);
  assert.deepEqual([...R.listarTodasSemRegistro([{ turmas: null }])], []);
});

test('tela de chamadas carrega o módulo e expõe os chips do filtro', () => {
  const html = fs.readFileSync(path.join(ROOT, 'ui/chamada/chamada.html'), 'utf8');
  assert.match(html, /utils\/registroConteudo\.js/);
  assert.match(html, /id="chkSemRegistro"/);
  assert.match(html, /id="semRegistroCount"/);
  assert.match(html, /id="chkTodasSemRegistro"/);
  assert.match(html, /id="todasSemRegistroCount"/);
  assert.match(html, /Pendências de registro/);
  assert.match(html, /id="pendenciasRegistroTotal"/);
  assert.match(html, /Neste período/);
  assert.match(html, />\s*Todas\s*</);

  // Lista global: cada grupo tem "Abrir turma" (Histórico Contínuo
  // da turma com o filtro ativo), além de "Abrir aula" por linha.
  const js = fs.readFileSync(path.join(ROOT, 'ui/chamada/chamada.js'), 'utf8');
  assert.match(js, /todas-sem-registro-abrir-turma/);
  assert.match(js, /Abrir turma →/);
  assert.match(js, /function abrirTurmaSemRegistro\(turmaNome\)/);
  assert.match(js, /state\.viewFilters\.turma = turmaNome/);
});

test('agrupa por turma, busca sem acento e resume pendências', () => {
  const R = loadModule();
  const item = (turmaId, turmaNome, disciplinaId, disciplinaNome, isoDate, escolaNome = 'Escola A') =>
    ({ turmaId, turmaNome, disciplinaId, disciplinaNome, isoDate, escolaNome, periodos: [1], qtPeriodos: 1 });
  const itens = [
    item(1, '101M', 10, 'Física', '2026-03-02'),
    item(1, '101M', 10, 'Física', '2026-03-09'),
    item(1, '101M', 11, 'Projeto Integrador', '2026-03-05'),
    item(2, '102M', 10, 'Física', '2026-03-03'),
    item(2, '102M', 10, 'Física', '2026-03-04'),
    item(2, '102M', 10, 'Física', '2026-03-06'),
  ];

  // Mais pendências primeiro; dentro do grupo, mais recentes primeiro.
  const grupos = R.agruparSemRegistroPorTurma(itens);
  assert.deepEqual(
    [...grupos.map(g => [g.turmaNome, g.disciplinaNome, g.total])],
    [['102M', 'Física', 3], ['101M', 'Física', 2], ['101M', 'Projeto Integrador', 1]]
  );
  assert.deepEqual([...grupos[0].itens.map(i => i.isoDate)],
    ['2026-03-06', '2026-03-04', '2026-03-03']);
  assert.deepEqual([...R.agruparSemRegistroPorTurma(null)], []);

  // Busca por turma/disciplina/data, sem acento e com vários termos.
  assert.equal(R.filtrarSemRegistro(itens, '').length, 6);
  assert.equal(R.filtrarSemRegistro(itens, 'fisica').length, 5);
  assert.equal(R.filtrarSemRegistro(itens, '101 fisica').length, 2);
  assert.equal(R.filtrarSemRegistro(itens, '02/03').length, 1);
  assert.equal(R.filtrarSemRegistro(itens, '2026-03-09').length, 1);
  assert.equal(R.filtrarSemRegistro(itens, 'quimica').length, 0);
  assert.deepEqual([...R.filtrarSemRegistro(null, '101')], []);

  // Resumo: mesma turma em duas disciplinas conta uma turma só.
  assert.deepEqual({ ...R.resumirSemRegistro(itens) }, { total: 6, turmas: 2 });
  assert.deepEqual({ ...R.resumirSemRegistro([]) }, { total: 0, turmas: 0 });
});

test('status do cartão distingue pendente, salva e sem registro', () => {
  const R = loadModule();
  assert.deepEqual({ ...R.statusChamada(null) }, {
    codigo: 'pendente',
    rotulo: 'Pendente',
    descricao: 'Chamada ainda não salva',
  });
  assert.equal(R.statusChamada({ registroConteudo: 'Aula' }).codigo, 'sem-registro');
  assert.equal(R.statusChamada({ registroConteudo: 'undefined' }).rotulo, 'Sem registro');
  assert.equal(R.statusChamada({ registroConteudo: 'Leis de Newton' }).codigo, 'salva');
  assert.equal(R.statusChamada({ registroConteudo: 'Leis de Newton' }).rotulo, 'Salva');
});

test('resumo de faltas aceita lista da API e estado local completo', () => {
  const R = loadModule();

  // Sem chamada salva não há resumo no cabeçalho.
  assert.equal(R.resumoFaltas(null), '');
  assert.equal(R.contarFaltas(null), 0);

  // API: alunoFaltas lista só quem faltou; duplicidade conta uma vez.
  const daApi = {
    registroConteudo: 'Óptica',
    alunoFaltas: [{ matricula: 1 }, { matricula: 2 }, { matricula: '2' }],
  };
  assert.deepEqual([...R.matriculasComFalta(daApi)], [1, 2]);
  assert.equal(R.resumoFaltas(daApi), '2 faltas');

  // Estado local após salvar: todos os alunos, falta marcada em `faltas`.
  const local = {
    registroConteudo: 'Óptica',
    alunoFaltas: [
      { matricula: 1, ausenciaFisica: false },
      { matricula: 2, faltas: [1, 2], faltasJustificadas: { 1: false, 2: false } },
      { matricula: 3, faltas: [] },
    ],
  };
  assert.deepEqual([...R.matriculasComFalta(local)], [2]);
  assert.equal(R.resumoFaltas(local), '1 falta');

  // Chamada salva sem faltas confirma de relance: "Sem faltas".
  assert.equal(R.resumoFaltas({ registroConteudo: 'Óptica', alunoFaltas: [] }), 'Sem faltas');
  assert.equal(R.resumoFaltas({ registroConteudo: 'Aula' }), 'Sem faltas');
});

test('só cartão salvo recolhe, e só na semana/histórico', () => {
  const R = loadModule();
  const salva = { registroConteudo: 'Termodinâmica' };
  const semRegistro = { registroConteudo: 'Aula' };

  assert.equal(R.deveRecolherCard(salva, 'semana'), true);
  assert.equal(R.deveRecolherCard(salva, 'historico'), true);
  assert.equal(R.deveRecolherCard(semRegistro, 'historico'), true);
  assert.equal(R.deveRecolherCard(salva, 'dia'), false);
  assert.equal(R.deveRecolherCard(null, 'semana'), false);
  assert.equal(R.deveRecolherCard(null, 'historico'), false);
  assert.equal(R.deveRecolherCard(salva, undefined), false);
});

test('cartão expõe status, faltas e controle acessível de recolher', () => {
  const js = fs.readFileSync(path.join(ROOT, 'ui/chamada/chamada.js'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'ui/chamada/chamada.css'), 'utf8');

  // Visões passam o contexto; dia mantém o cartão expandido.
  assert.match(js, /createClassForm\(item\.aulaConfig, item\.dataStr, index, item\.isoDate, \{ visao: 'semana' \}\)/);
  assert.match(js, /createClassForm\(aulaConfig, dataStr, index, isoDate, \{ visao: 'dia' \}\)/);
  assert.match(js, /createClassForm\(item, item\.dataStr, idx, item\.isoDate, \{ visao: 'historico' \}\)/);

  // Um selo de status só, resumo de faltas e corpo recolhível.
  assert.match(js, /class-status-badge class-status-badge--\$\{statusCard\.codigo\}/);
  assert.match(js, /class-faltas-resumo/);
  assert.match(js, /class-card-body/);
  assert.match(js, /class-card-toggle/);
  assert.match(js, /aria-expanded=/);
  assert.match(js, /aria-controls=/);
  assert.doesNotMatch(js, /class-title[^`]*sem-registro-badge/);

  // Abrir pendência da lista global expande antes de destacar/focar.
  assert.match(js, /expandirCardAula\(cartao\);\s+cartao\.classList\.add\('sem-registro-destaque'\)/);

  // Borda lateral por status e corpo oculto quando recolhido.
  assert.match(css, /\.class-card\.status-pendente/);
  assert.match(css, /\.class-card\.status-salva/);
  assert.match(css, /\.class-card\.status-sem-registro/);
  assert.match(css, /\.class-card-body\[hidden\]/);
});
