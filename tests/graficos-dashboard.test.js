/**
 * Testes dos dados dos gráficos do dashboard (extraídos de
 * ui/dashboard/dashboard.js; o desenho com Chart.js continua na tela).
 *
 * Rodar com: node --test tests/graficos-dashboard.test.js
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
  for (const file of ['utils/notas.js', 'utils/graficosDashboard.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), context, { filename: file });
  }
  return vm.runInContext('GraficosDashboard', context);
}

function aluno(mediaFinal, notas = []) {
  return { mediaFinal, notas };
}

function notaPeriodo(nomePeriodo, nota) {
  return { nomePeriodo, nota };
}

test('notaParaGrafico usa a média final no geral e a nota do período quando selecionado', () => {
  const G = loadModule();
  const a = aluno(7.5, [notaPeriodo('1° Trim', '8,0'), notaPeriodo('2° Trim', '--')]);
  assert.equal(G.notaParaGrafico(a, null), 7.5);
  assert.equal(G.notaParaGrafico(a, '1° Trim'), 8);
  assert.equal(G.notaParaGrafico(a, '2° Trim'), null);
  assert.equal(G.notaParaGrafico(aluno(null), null), null);
  assert.equal(G.notaParaGrafico(aluno('abc'), null), null);
});

test('distribuicao conta aprovados, recuperação, reprovados e sem nota', () => {
  const G = loadModule();
  const alunos = [aluno(9), aluno(6), aluno(5.5), aluno(5), aluno(4.9), aluno(null)];
  assert.deepEqual({ ...G.distribuicao(alunos, null) }, {
    aprovados: 2,
    recuperacao: 2,
    reprovados: 1,
    semNota: 1,
    total: 6,
  });
});

test('histograma agrupa nas faixas atuais, com 10 na última', () => {
  const G = loadModule();
  const alunos = [0, 1.9, 2, 3.9, 4, 4.9, 5, 5.9, 6, 7.9, 8, 10]
    .map(media => aluno(media));
  alunos.push(aluno(null));
  const resultado = G.histograma(alunos, null);
  assert.deepEqual([...resultado.contagens], [2, 2, 2, 2, 2, 2]);
  assert.equal(resultado.comNota, 12);
  assert.deepEqual([...resultado.faixas.map(f => f.label)],
    ['0 – 2', '2 – 4', '4 – 5', '5 – 6', '6 – 8', '8 – 10']);
});

test('mediasPorPeriodo ignora períodos sem nota lançada', () => {
  const G = loadModule();
  const alunos = [
    aluno(null, [notaPeriodo('1° Trim', '6,0'), notaPeriodo('2° Trim', '8,0')]),
    aluno(null, [notaPeriodo('1° Trim', '8,0')]),
    aluno(null, []),
  ];
  assert.deepEqual(
    [...G.mediasPorPeriodo(alunos, ['1° Trim', '2° Trim', '3° Trim'])],
    [7, 8, null]
  );
});

test('recuperacaoPorPeriodo conta só quem foi para ER e recuperou ou não', () => {
  const G = loadModule();
  const alunos = [
    // foi para ER e recuperou
    aluno(null, [notaPeriodo('1° Trim', '4,0'), notaPeriodo('ER 1° Trim', '7,0')]),
    // foi para ER e não recuperou
    aluno(null, [notaPeriodo('1° Trim', '5,0'), notaPeriodo('Exame de Recuperação 1° Trim', '5,5')]),
    // nota regular suficiente: ER não conta
    aluno(null, [notaPeriodo('1° Trim', '7,0'), notaPeriodo('ER 1° Trim', '8,0')]),
    // sem ER
    aluno(null, [notaPeriodo('1° Trim', '3,0')]),
    // sem notas
    aluno(null, null),
  ];
  const resultado = G.recuperacaoPorPeriodo(alunos, ['1° Trim', '2° Trim']);
  assert.deepEqual([...resultado.map(d => ({ ...d }))], [
    { label: '1° Trim', comER: 2, recuperou: 1, naoRecuperou: 1 },
    { label: '2° Trim', comER: 0, recuperou: 0, naoRecuperou: 0 },
  ]);
});

test('dashboard carrega o módulo de gráficos antes de dashboard.js', () => {
  const html = fs.readFileSync(path.join(ROOT, 'ui/dashboard/dashboard.html'), 'utf8');
  const modulo = html.indexOf('utils/graficosDashboard.js');
  const tela = html.indexOf('src="dashboard.js"');
  assert.ok(modulo !== -1 && tela !== -1 && modulo < tela);
});
