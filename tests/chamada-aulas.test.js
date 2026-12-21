/**
 * Testes locais do modal de aulas previstas/dadas e do class-meta com turno.
 *
 * Rodar com: node --test tests/chamada-aulas.test.js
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
    fs.readFileSync(path.join(ROOT, 'utils/aulasPrevistas.js'), 'utf8'),
    context,
    { filename: 'utils/aulasPrevistas.js' }
  );
  context.AulasPrevistas = vm.runInContext('AulasPrevistas', context);
  return context.AulasPrevistas;
}

function escolasFixture() {
  return [{
    nome: 'Escola Exemplo',
    turmas: [
      {
        id: 10,
        nome: 'Turma A',
        disciplinas: [{
          id: 20,
          nome: 'Física',
          qtAulasPrevistas: 80,
          qtAulasExecutadas: 74,
          listaAulasNaTurmaDisciplina: [
            { idTurma: 10, idDisciplina: 20, diaSemana: 2, siglaTurno: 'M', periodoAula: 2 },
            { idTurma: 10, idDisciplina: 20, diaSemana: 2, siglaTurno: 'M', periodoAula: 1 },
            { idTurma: 10, idDisciplina: 20, diaSemana: 4, siglaTurno: 'M', periodoAula: 3 },
          ],
        }],
      },
      {
        id: 11,
        nome: 'Turma B',
        disciplinas: [{
          id: 21,
          nome: 'Matemática',
          qtAulasPrevistas: 0,
          qtAulasExecutadas: 0,
          listaAulasNaTurmaDisciplina: [],
        }],
      },
      {
        id: 12,
        nome: 'Turma C',
        disciplinas: [{
          id: 22,
          nome: 'Química',
          // Cache/resposta antiga sem os novos campos.
        }],
      },
    ],
  }];
}

test('resume previstas, dadas, faltantes, percentual e grade semanal', () => {
  const AulasPrevistas = loadModule();
  const { itens, totais } = AulasPrevistas.montarRelacao(escolasFixture());
  const fisica = itens.find(item => item.disciplinaNome === 'Física');

  assert.equal(fisica.previstas, 80);
  assert.equal(fisica.executadas, 74);
  assert.equal(fisica.faltantes, 6);
  assert.equal(fisica.percentual, 92.5);
  assert.equal(fisica.aulasSemanais, 3);
  assert.deepEqual([...fisica.turnos], ['M']);
  assert.equal(fisica.gradeTexto, 'Segunda (M): 1º, 2º · Quarta (M): 3º');

  assert.equal(totais.previstas, 80);
  assert.equal(totais.executadas, 74);
  assert.equal(totais.faltantes, 6);
  assert.equal(totais.percentual, 92.5);
});

test('previstas zero ou ausentes não geram percentual inválido', () => {
  const AulasPrevistas = loadModule();
  const { itens } = AulasPrevistas.montarRelacao(escolasFixture());
  const matematica = itens.find(item => item.disciplinaNome === 'Matemática');
  const quimica = itens.find(item => item.disciplinaNome === 'Química');

  assert.equal(matematica.faltantes, 0);
  assert.equal(matematica.percentual, null);
  assert.equal(matematica.gradeTexto, '—');

  assert.equal(quimica.previstas, null);
  assert.equal(quimica.executadas, null);
  assert.equal(quimica.faltantes, null);
  assert.equal(quimica.percentual, null);
  assert.equal(quimica.gradeTexto, '—');
});

test('executadas acima das previstas limita faltantes e percentual', () => {
  const AulasPrevistas = loadModule();
  const item = AulasPrevistas.resumirDisciplina(
    { nome: 'Escola Exemplo' },
    { nome: 'Turma A' },
    { nome: 'Física', qtAulasPrevistas: 10, qtAulasExecutadas: 12 }
  );

  assert.equal(item.faltantes, 0);
  assert.equal(item.percentual, 100);
});

test('class-meta mostra período com sigla do turno quando disponível', () => {
  const AulasPrevistas = loadModule();

  assert.equal(
    AulasPrevistas.formatarPeriodosComTurno(
      [1, 2],
      [{ periodo: 1, siglaTurno: 'M' }, { periodo: 2, siglaTurno: 'm' }]
    ),
    '1º (M), 2º (M)'
  );
  assert.equal(
    AulasPrevistas.formatarPeriodosComTurno([3, 4], null, 'T'),
    '3º (T), 4º (T)'
  );
  assert.equal(AulasPrevistas.formatarPeriodosComTurno([1, 2]), '1º, 2º');
  assert.equal(AulasPrevistas.formatarPeriodosComTurno([]), '—');
});

test('sigla única só é usada quando a grade não mistura turnos', () => {
  const AulasPrevistas = loadModule();

  assert.equal(AulasPrevistas.siglaTurnoUnica([
    { siglaTurno: 'M' },
    { siglaTurno: 'm' },
  ]), 'M');
  assert.equal(AulasPrevistas.siglaTurnoUnica([
    { siglaTurno: 'M' },
    { siglaTurno: 'N' },
  ]), null);
  assert.equal(AulasPrevistas.siglaTurnoUnica(undefined), null);
});
