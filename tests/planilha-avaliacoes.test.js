/**
 * Testes da planilha de avaliações (extraída de
 * services/avaliacoesService.js; XLSX/rede/storage continuam no service).
 *
 * Rodar com: node --test tests/planilha-avaliacoes.test.js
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
    fs.readFileSync(path.join(ROOT, 'utils/planilhaAvaliacoes.js'), 'utf8'),
    context,
    { filename: 'utils/planilhaAvaliacoes.js' }
  );
  return vm.runInContext('PlanilhaAvaliacoes', context);
}

function planilhaExportacaoFixture() {
  return [
    ['Turma Exemplo - Física'],
    ['Aluno', 'Prova 1', 'Trabalho'],
    ['1. Aluna Um', 8, 9],
    ['2. Aluno Dois', 5, 6],
    ['3. Aluno Inativo', 7, 7],
    ['4. Aluno Sem Cadastro', 6, 6],
    [],
  ];
}

const INSTRUMENTOS = [
  { id: 101, nome: 'Prova 1' },
  { id: 102, nome: 'Trabalho' },
];

const ALUNOS = [
  { nome: 'Aluna Um', matricula: 1001, situacao: { ativo: true } },
  { nome: 'Aluno Dois', matricula: 1002, situacao: { ativo: true } },
  { nome: 'Aluno Inativo', matricula: 1003, situacao: { ativo: false } },
];

test('prepararExportacao injeta matrícula, marcadores de instrumento e referência', () => {
  const P = loadModule();
  const resultado = P.prepararExportacao(
    planilhaExportacaoFixture(), INSTRUMENTOS, ALUNOS, { turmaId: 10, discId: 20 }
  );

  assert.deepEqual([...resultado.map(linha => [...linha])], [
    ['', 'Turma Exemplo - Física [REF:10-20]'],
    ['Matrícula', 'Aluno', 'Prova 1 [INST:101]', 'Trabalho [INST:102]'],
    [1001, '1. Aluna Um', 8, 9],
    [1002, '2. Aluno Dois', 5, 6],
    // aluno inativo sai da planilha exportada
    ['', '4. Aluno Sem Cadastro', 6, 6],
    [],
  ]);
});

test('prepararExportacao sem cabeçalho de aluno devolve a planilha como veio', () => {
  const P = loadModule();
  const original = [['Relatório'], ['sem cabecalho']];
  const resultado = P.prepararExportacao(original, INSTRUMENTOS, ALUNOS, { turmaId: 10, discId: 20 });
  assert.deepEqual([...resultado.map(linha => [...linha])], [['Relatório'], ['sem cabecalho']]);
});

test('extrairNotasImportacao lê matrícula, instrumentos e notas com vírgula', () => {
  const P = loadModule();
  const planilha = [
    ['', 'Turma Exemplo - Física [REF:10-20]'],
    ['Matrícula', 'Aluno', 'Prova 1 [INST:101]', 'Trabalho [INST:102]'],
    [1001, '1. Aluna Um', '8,5', 9],
    ['1002', '2. Aluno Dois', '', null],
    ['', 'Sem matrícula', 7, 7],
    [1004, '4. Aluno Quatro', 'abc', '6,25'],
  ];

  const resultado = P.extrairNotasImportacao(planilha, 'Turma_Física', '2026-03-10');
  assert.equal(resultado.encontrouCabecalho, true);
  assert.deepEqual([...resultado.itens.map(item => ({ sheet: item.sheet, payload: { ...item.payload } }))], [
    { sheet: 'Turma_Física', payload: { idInstrumento: 101, idAluno: 1001, dsAproveitamento: 8.5, dataRealizacao: '2026-03-10' } },
    { sheet: 'Turma_Física', payload: { idInstrumento: 102, idAluno: 1001, dsAproveitamento: 9, dataRealizacao: '2026-03-10' } },
    { sheet: 'Turma_Física', payload: { idInstrumento: 102, idAluno: 1004, dsAproveitamento: 6.25, dataRealizacao: '2026-03-10' } },
  ]);
});

test('extrairNotasImportacao aceita o marcador [ID:] como fallback da matrícula', () => {
  const P = loadModule();
  const planilha = [
    ['Matrícula', 'Aluno', 'Prova 1 [INST:101]'],
    ['', 'Aluna Um [ID:1001]', 8],
  ];
  const resultado = P.extrairNotasImportacao(planilha, 'Aba', '2026-03-10');
  assert.equal(resultado.itens.length, 1);
  assert.equal(resultado.itens[0].payload.idAluno, 1001);
});

test('extrairNotasImportacao sem marcadores [INST:] sinaliza aba ignorada', () => {
  const P = loadModule();
  const resultado = P.extrairNotasImportacao(
    [['Aluno', 'Prova 1'], ['Aluna Um', 8]], 'Aba', '2026-03-10'
  );
  assert.equal(resultado.encontrouCabecalho, false);
  assert.deepEqual([...resultado.itens], []);
});

test('nomeAbaUnico limpa caracteres proibidos, limita a 31 e desambigua', () => {
  const P = loadModule();
  assert.equal(P.nomeAbaUnico('Turma/Exemplo', 'Física', []), 'TurmaExemplo_Física');
  assert.equal(
    P.nomeAbaUnico('Turma Exemplo', 'Física', ['Turma Exemplo_Física']),
    'Turma Exemplo_1'
  );
  assert.equal(
    P.nomeAbaUnico('Turma Exemplo', 'Física', ['Turma Exemplo_Física', 'Turma Exemplo_1']),
    'Turma Exemplo_2'
  );
  assert.ok(P.nomeAbaUnico('T'.repeat(40), 'D'.repeat(40), []).length <= 31);
});

test('tela de avaliações carrega o módulo antes do service', () => {
  const html = fs.readFileSync(path.join(ROOT, 'ui/avaliacoes/avaliacoes.html'), 'utf8');
  const modulo = html.indexOf('utils/planilhaAvaliacoes.js');
  const service = html.indexOf('services/avaliacoesService.js');
  assert.ok(modulo !== -1 && service !== -1 && modulo < service);
});
