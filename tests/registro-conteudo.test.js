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

test('tela de chamadas carrega o módulo e expõe o chip do filtro', () => {
  const html = fs.readFileSync(path.join(ROOT, 'ui/chamada/chamada.html'), 'utf8');
  assert.match(html, /utils\/registroConteudo\.js/);
  assert.match(html, /id="chkSemRegistro"/);
  assert.match(html, /id="semRegistroCount"/);
});
