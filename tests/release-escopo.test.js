/**
 * Testes de escopo da release 0.6.1 (sem framework externo).
 *
 * Rodar com: node --test tests/release-escopo.test.js
 *
 * A release é limitada ao dashboard de notas com edição corrigida:
 * chamadas, avaliações por instrumento e OMR não fazem parte dela.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

test('release 0.6.1: manifest sem permissão de área de transferência', () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.equal(manifest.version, '0.6.1');
  assert.ok(!manifest.permissions.includes('clipboardWrite'));
  assert.ok(!('web_accessible_resources' in manifest));
});

test('módulos removidos não estão na árvore da release', () => {
  for (const rel of [
    'ui/chamada',
    'ui/avaliacoes',
    'ui/omr',
    'services/avaliacoesService.js',
    'libs/jszip.min.js',
    'libs/xlsx.full.min.js',
  ]) {
    assert.equal(exists(rel), false, rel);
  }
});

test('dashboard não navega para módulos removidos nem faz backup deles', () => {
  const html = read('ui/dashboard/dashboard.html');
  const js = read('ui/dashboard/dashboard.js');
  for (const marker of ['nav-chamadas', 'nav-avaliacoes', 'nav-omr', 'nav-export-backup', 'nav-import-backup']) {
    assert.ok(!html.includes(marker), marker);
    assert.ok(!js.includes(marker), marker);
  }
  for (const key of ['escolaRsHorariosCustomizados', 'escolaRsInfrequentes', 'escolaRsPlanosDeAula', 'escolaRsDiasLetivos']) {
    assert.ok(!js.includes(key), key);
  }
});

test('allowlist só mantém endpoints usados pelo dashboard', () => {
  const api = read('api/escolaRS.js');
  for (const removed of [
    '/^chamada$/',
    'registrarResultadoInstrumentoLista',
    'gerarXls',
    'listarAproveitamentosInstrumento',
    'registrarChamadaAula',
  ]) {
    assert.ok(!api.includes(removed), removed);
  }
  for (const kept of [
    'listarEscolasDoProfessorEChamadas',
    'listarAulasDaTurmaComResultado',
    'buscarFotoDoAluno',
    // Fallback do dashboard para resolver o ID do período.
    'listarAvaliacoesTurma',
    'gravarResultadoPeriodoEmLista',
    String.raw`v2\/calcularAproveitamentos`,
  ]) {
    assert.ok(api.includes(kept), kept);
  }
});

test('edição de notas corrigida e rascunho continuam presentes', () => {
  const html = read('ui/dashboard/dashboard.html');
  const js = read('ui/dashboard/dashboard.js');
  assert.ok(html.includes('nav-edit-period-results'));
  assert.ok(html.includes('utils/rascunhosPeriodo.js'));
  assert.ok(js.includes('gravarResultadoPeriodoEmLista'));
  assert.ok(exists('utils/rascunhosPeriodo.js'));
  assert.ok(exists('auth/authStorage.js'));
});

test('README e documentação refletem versão e escopo da release', () => {
  for (const rel of ['README.md', 'DOCUMENTACAO.md']) {
    const doc = read(rel);
    assert.ok(doc.includes('0.6.1'), rel);
    assert.ok(!doc.includes('ui/chamada'), rel);
    assert.ok(!doc.includes('ui/avaliacoes'), rel);
    assert.ok(!doc.includes('ui/omr'), rel);
  }
});
