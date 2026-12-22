/**
 * Testes locais da geração do diário de classe.
 *
 * Rodar com: node --test tests/diario-classe.test.js
 * Nenhum dado real é usado; rede e autenticação são mockadas.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function loadDiarioClasse() {
  const context = vm.createContext({ console, atob });
  vm.runInContext(
    fs.readFileSync(path.join(ROOT, 'utils/diarioClasse.js'), 'utf8'),
    context,
    { filename: 'utils/diarioClasse.js' }
  );
  return vm.runInContext('DiarioClasse', context);
}

function loadApi(fetchImpl) {
  const context = vm.createContext({
    console,
    atob,
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: fetchImpl,
    AuthManager: {
      getValidToken: async () => 'Bearer token-de-teste',
      handleAuthFailure: async () => null,
    },
  });
  vm.runInContext(
    fs.readFileSync(path.join(ROOT, 'utils/diarioClasse.js'), 'utf8'),
    context,
    { filename: 'utils/diarioClasse.js' }
  );
  vm.runInContext(
    fs.readFileSync(path.join(ROOT, 'api/escolaRS.js'), 'utf8'),
    context,
    { filename: 'api/escolaRS.js' }
  );
  return context;
}

test('monta endpoints de períodos e de geração no formato do portal', () => {
  const DiarioClasse = loadDiarioClasse();

  assert.equal(
    DiarioClasse.montarEndpointPeriodos(10, 20, 30),
    'v2/listaPeriodosTurma/10/20/30'
  );
  assert.equal(
    DiarioClasse.montarEndpointGerar({
      turmaId: 10,
      disciplinaId: 20,
      idRecHumano: 30,
      idPeriodoAval: 40,
      chamada: true,
      registros: true,
      aproveitamentos: true,
    }),
    'gerarDiarios/10/20/30/40/true/true/true'
  );
  assert.equal(
    DiarioClasse.montarEndpointGerar({
      turmaId: 10,
      disciplinaId: 20,
      idRecHumano: 30,
      idPeriodoAval: 41,
      chamada: true,
      registros: false,
      aproveitamentos: undefined,
    }),
    'gerarDiarios/10/20/30/41/true/false/false'
  );
  assert.throws(
    () => DiarioClasse.montarEndpointGerar({ turmaId: 10, disciplinaId: 20 }),
    /identificador de professor/
  );
  assert.throws(
    () => DiarioClasse.montarEndpointPeriodos(10, '', 30),
    /identificador de disciplina/
  );
});

test('allowlist aceita as rotas do diário e rejeita variações fora do padrão', () => {
  const context = loadApi(async () => { throw new Error('não deveria chamar a rede'); });
  const permitido = vm.runInContext('isAllowedEscolaRsEndpoint', context);

  assert.equal(permitido('v2/listaPeriodosTurma/10/20/30'), true);
  assert.equal(permitido('gerarDiarios/10/20/30/40/true/false/true'), true);
  assert.equal(permitido('gerarDiarios/10/20/30/40/sim/nao/talvez'), false);
  assert.equal(permitido('gerarDiarios/10/20/30/40/true/true'), false);
  assert.equal(permitido('v2/listaPeriodosTurma/10/../30'), false);
  assert.equal(permitido('gerarDiarios/10/20/30/40/true/true/true?x=1'), false);
});

test('gerarDiarioClasse chama a URL do portal com Bearer e Date-App', async () => {
  const chamadas = [];
  const context = loadApi(async (url, options) => {
    chamadas.push({ url, options });
    return {
      ok: true,
      status: 200,
      json: async () => ({ falhou: false, mensagem: '', pdf: 'JVBERi0=' }),
    };
  });
  const gerarDiarioClasse = vm.runInContext('gerarDiarioClasse', context);

  const resposta = await gerarDiarioClasse({
    turmaId: 10,
    disciplinaId: 20,
    idRecHumano: 30,
    idPeriodoAval: 40,
    chamada: true,
    registros: false,
    aproveitamentos: true,
  });

  assert.equal(resposta.pdf, 'JVBERi0=');
  assert.equal(chamadas.length, 1);
  assert.equal(
    chamadas[0].url,
    'https://secweb.procergs.com.br/ise-escolars-professor/rest/professor/' +
      'gerarDiarios/10/20/30/40/true/false/true'
  );
  assert.equal(chamadas[0].options.method, 'GET');
  assert.equal(chamadas[0].options.headers.Authorization, 'Bearer token-de-teste');
  assert.equal(chamadas[0].options.headers['Content-Type'], 'application/json');
  assert.match(
    chamadas[0].options.headers['Date-App'],
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/
  );
  assert.equal(chamadas[0].options.body, undefined);
});

test('listarPeriodosTurmaDiario chama a rota auxiliar de períodos', async () => {
  const chamadas = [];
  const context = loadApi(async (url, options) => {
    chamadas.push({ url, options });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        listaPeriodos: [{ idPeriodoAval: 40, descricao: '1° Trim' }],
        listaProfessores: [{ idRecHumano: 30 }],
      }),
    };
  });
  const listarPeriodosTurmaDiario = vm.runInContext('listarPeriodosTurmaDiario', context);

  const resposta = await listarPeriodosTurmaDiario(10, 20, 30);

  assert.equal(resposta.listaPeriodos[0].descricao, '1° Trim');
  assert.equal(
    chamadas[0].url,
    'https://secweb.procergs.com.br/ise-escolars-professor/rest/professor/' +
      'v2/listaPeriodosTurma/10/20/30'
  );
  assert.match(
    chamadas[0].options.headers['Date-App'],
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/
  );
});

test('normaliza períodos e professores tolerando resposta incompleta', () => {
  const DiarioClasse = loadDiarioClasse();

  const periodos = DiarioClasse.normalizarPeriodos({
    listaPeriodos: [
      { idPeriodoAval: 40, descricao: '1° Trim' },
      { idPeriodoAval: 41, descricao: '' },
      { idPeriodoAval: 40, descricao: 'duplicado' },
      { descricao: 'sem id' },
    ],
  });
  assert.deepEqual(
    [...periodos.map(p => [p.idPeriodoAval, p.descricao])],
    [[40, '1° Trim'], [41, 'Período 41']]
  );
  const trimestres = DiarioClasse.normalizarPeriodos({
    listaPeriodos: [
      { idPeriodoAval: 9, descricao: '' },
      { idPeriodoAval: 10, descricao: 'Período 10' },
      { idPeriodoAval: 11, descricao: '11' },
    ],
  });
  assert.deepEqual(
    [...trimestres.map(p => p.descricao)],
    ['1º Trimestre', '2º Trimestre', '3º Trimestre']
  );
  assert.deepEqual([...DiarioClasse.normalizarPeriodos(null)], []);
  assert.deepEqual([...DiarioClasse.normalizarPeriodos({})], []);

  assert.deepEqual(
    [...DiarioClasse.normalizarProfessores({
      listaProfessores: [{ idRecHumano: 30 }, { idRecHumano: 31 }, { idRecHumano: 30 }, {}],
    })],
    [30, 31]
  );
});

test('escolhe o professor logado, o único da lista ou pede escolha', () => {
  const DiarioClasse = loadDiarioClasse();

  assert.equal(DiarioClasse.escolherProfessor([30, 31], 30), 30);
  assert.equal(DiarioClasse.escolherProfessor([31], 30), 31);
  assert.equal(DiarioClasse.escolherProfessor([], 30), 30);
  assert.equal(DiarioClasse.escolherProfessor([31, 32], 30), null);
  assert.equal(DiarioClasse.escolherProfessor([], null), null);
});

test('interpreta falhou/mensagem e sucesso sem PDF como erro visível', () => {
  const DiarioClasse = loadDiarioClasse();

  assert.deepEqual(
    { ...DiarioClasse.interpretarResposta({ falhou: true, mensagem: 'Turma sem chamada no período.', pdf: null }) },
    { ok: false, mensagem: 'Turma sem chamada no período.' }
  );
  assert.deepEqual(
    { ...DiarioClasse.interpretarResposta({ falhou: true, mensagem: '', pdf: null }) },
    { ok: false, mensagem: 'Erro ao gerar o diário.' }
  );
  assert.deepEqual(
    { ...DiarioClasse.interpretarResposta({ falhou: false, mensagem: '', pdf: '' }) },
    { ok: false, mensagem: 'O servidor não retornou o PDF do diário.' }
  );
  assert.deepEqual(
    { ...DiarioClasse.interpretarResposta(null) },
    { ok: false, mensagem: 'Erro ao gerar o diário.' }
  );
  assert.deepEqual(
    { ...DiarioClasse.interpretarResposta({ falhou: false, mensagem: '', pdf: 'JVBERi0=' }) },
    { ok: true, pdf: 'JVBERi0=' }
  );
});

test('converte o PDF em base64 para bytes baixáveis', async () => {
  const DiarioClasse = loadDiarioClasse();
  // "%PDF-" em base64, com prefixo data: e quebra de linha.
  const bytes = DiarioClasse.base64ParaBytes('data:application/pdf;base64,JVBE\nRi0=');

  assert.deepEqual([...bytes], [0x25, 0x50, 0x44, 0x46, 0x2d]);

  const blob = new Blob([bytes], { type: 'application/pdf' });
  assert.equal(blob.type, 'application/pdf');
  assert.equal(blob.size, 5);
  assert.equal(await blob.text(), '%PDF-');

  assert.throws(() => DiarioClasse.base64ParaBytes(''), /não retornou o PDF/);
  assert.throws(() => DiarioClasse.base64ParaBytes('!!!não-é-base64!!!'), /formato inválido/);
});

test('nome do arquivo usa turma, disciplina e período sem dados de alunos', () => {
  const DiarioClasse = loadDiarioClasse();

  assert.equal(
    DiarioClasse.nomeArquivoDiario({
      turmaNome: '101M',
      disciplinaNome: 'Física',
      periodoDescricao: '1° Trim',
      turmaId: 10,
      idPeriodoAval: 40,
    }),
    'Diario-de-Classe_101M_Fisica_1-Trim.pdf'
  );
  assert.equal(
    DiarioClasse.nomeArquivoDiario({ turmaId: 10, idPeriodoAval: 40 }),
    'Diario-de-Classe_10_40.pdf'
  );
});

test('lista turmas/disciplinas dos dados sincronizados sem duplicar', () => {
  const DiarioClasse = loadDiarioClasse();
  const itens = DiarioClasse.listarTurmasDisciplinas([{
    nome: 'Escola Exemplo',
    turmas: [
      { id: 11, nome: 'Turma B', disciplinas: [{ id: 21, nome: 'Matemática' }] },
      {
        id: 10,
        nome: 'Turma A',
        disciplinas: [
          { id: 20, nome: 'Física' },
          { id: 20, nome: 'Física' },
          { nome: 'Sem id' },
        ],
      },
    ],
  }]);

  assert.deepEqual(
    [...itens.map(i => `${i.turmaNome}/${i.disciplinaNome}`)],
    ['Turma A/Física', 'Turma B/Matemática']
  );
  assert.deepEqual([...DiarioClasse.listarTurmasDisciplinas(null)], []);
});

test('trimestre atual estimado pela data segue a heurística do ano letivo', () => {
  const DiarioClasse = loadDiarioClasse();
  const em = (mes) => DiarioClasse.periodoAtualPorData(new Date(2026, mes - 1, 15));

  assert.equal(em(1), 9);
  assert.equal(em(2), 9);
  assert.equal(em(5), 9);
  assert.equal(em(6), 10);
  assert.equal(em(9), 10);
  assert.equal(em(10), 11);
  assert.equal(em(12), 11);
});

test('período padrão: lembrado vence, depois trimestre atual, depois o primeiro', () => {
  const DiarioClasse = loadDiarioClasse();
  const periodos = [
    { idPeriodoAval: 9, descricao: '1º Trimestre' },
    { idPeriodoAval: 10, descricao: '2º Trimestre' },
    { idPeriodoAval: 11, descricao: '3º Trimestre' },
  ];
  const outubro = new Date(2026, 9, 15);

  assert.equal(
    DiarioClasse.escolherPeriodoPadrao(periodos, { idLembrado: 9, data: outubro }).idPeriodoAval, 9);
  assert.equal(
    DiarioClasse.escolherPeriodoPadrao(periodos, { data: outubro }).idPeriodoAval, 11);
  assert.equal(
    DiarioClasse.escolherPeriodoPadrao(periodos, { idLembrado: 99, data: outubro }).idPeriodoAval, 11);
  assert.equal(
    DiarioClasse.escolherPeriodoPadrao([{ idPeriodoAval: 40, descricao: 'Único' }], { data: outubro })
      .idPeriodoAval, 40);
  assert.equal(DiarioClasse.escolherPeriodoPadrao([], { data: outubro }), null);
  assert.equal(DiarioClasse.escolherPeriodoPadrao(null), null);
});

test('resumo do modal e contagem de seções', () => {
  const DiarioClasse = loadDiarioClasse();

  assert.equal(
    DiarioClasse.contarSecoes({ chamada: true, registros: true, aproveitamentos: true }), 3);
  assert.equal(DiarioClasse.contarSecoes({ chamada: true }), 1);
  assert.equal(DiarioClasse.contarSecoes({}), 0);
  assert.equal(DiarioClasse.contarSecoes(null), 0);

  assert.equal(
    DiarioClasse.montarResumoDiario({
      turmaNome: '101M',
      disciplinaNome: 'Física',
      periodoDescricao: '2º Trimestre',
      secoes: { chamada: true, registros: true, aproveitamentos: true },
    }),
    '101M · Física · 2º Trimestre · 3 seções'
  );
  assert.equal(
    DiarioClasse.montarResumoDiario({
      turmaNome: '101M',
      secoes: { chamada: true },
    }),
    '101M · 1 seção'
  );
  assert.equal(DiarioClasse.montarResumoDiario({}), '');
  assert.equal(DiarioClasse.montarResumoDiario(), '');
});

test('preferência lembrada é saneada antes de restaurar o modal', () => {
  const DiarioClasse = loadDiarioClasse();

  const preferencia = DiarioClasse.normalizarPreferenciaDiario({
    turmaId: 10,
    disciplinaId: 20,
    idPeriodoAval: 10,
    secoes: { chamada: true, registros: false, aproveitamentos: 1 },
    nomeAluno: 'não deve voltar',
  });
  assert.deepEqual(
    { ...preferencia, secoes: { ...preferencia.secoes } },
    {
      turmaId: 10,
      disciplinaId: 20,
      idPeriodoAval: 10,
      secoes: { chamada: true, registros: false, aproveitamentos: true },
    }
  );
  assert.deepEqual(
    { ...DiarioClasse.normalizarPreferenciaDiario({}) },
    { turmaId: null, disciplinaId: null, idPeriodoAval: null, secoes: null }
  );
  assert.equal(DiarioClasse.normalizarPreferenciaDiario(null), null);
  assert.equal(DiarioClasse.normalizarPreferenciaDiario('texto'), null);
  assert.equal(DiarioClasse.normalizarPreferenciaDiario([1, 2]), null);
});

test('modal do diário existe na tela de chamada com seções marcadas', () => {
  const html = fs.readFileSync(path.join(ROOT, 'ui/chamada/chamada.html'), 'utf8');

  assert.match(html, /id="btnDiarioClasse"/);
  assert.match(html, /id="diarioClasseModal"/);
  assert.match(html, /id="diarioTurmaDisciplina"/);
  assert.match(html, /id="diarioPeriodo" class="diario-classe-periodos" role="radiogroup"/);
  assert.match(html, /id="diarioClasseResumo"/);
  assert.match(html, /id="btnGerarTodosDiarioClasse"/);
  assert.match(html, /id="diarioSecaoChamada" checked/);
  assert.match(html, /id="diarioSecaoRegistros" checked/);
  assert.match(html, /id="diarioSecaoAproveitamentos" checked/);
  assert.match(html, /id="btnGerarDiarioClasse"/);
  // O util do diário precisa carregar antes da API que o usa.
  assert.ok(
    html.indexOf('utils/diarioClasse.js') < html.indexOf('api/escolaRS.js'),
    'diarioClasse.js deve ser carregado antes de escolaRS.js'
  );
});
