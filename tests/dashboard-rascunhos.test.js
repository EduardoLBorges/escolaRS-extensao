/**
 * Testes locais dos problemas do Dashboard (sem framework externo).
 *
 * Rodar com: node --test tests/dashboard-rascunhos.test.js
 *
 * Cobre o nome de aluno inativo (sem <span> literal e sem XSS) e o
 * rascunho local de edição de notas (persistir, restaurar após reload,
 * limpar confirmados, manter erros, descartar no valor original e na
 * troca de professor). Nenhum dado real é usado.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const STORAGE_KEY = 'escolaRsResultadosPeriodoPendentes';

function loadModules(extra = {}) {
  const context = vm.createContext({ console, ...extra });
  for (const file of ['utils/dom.js', 'utils/aluno.js', 'utils/rascunhosPeriodo.js', 'utils/notas.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), context, { filename: file });
  }
  // const de topo não vira propriedade do contexto; expõe explicitamente.
  context.RascunhosPeriodo = vm.runInContext('RascunhosPeriodo', context);
  context.calcularMediaFinal = vm.runInContext('calcularMediaFinal', context);
  return context;
}

function makeStorageArea(store) {
  return {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const result = {};
      for (const key of list) if (key in store) result[key] = store[key];
      return result;
    },
    async set(values) { Object.assign(store, values); },
    async remove(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete store[key];
    },
  };
}

function dashboardFixture() {
  return {
    idRecHumano: 42,
    escolas: [{
      nome: 'Escola Exemplo',
      turmas: [{
        id: 10,
        nome: 'Turma Exemplo',
        disciplinas: [{
          id: 20,
          disciplina: 'Física',
          alunos: [
            {
              nome: 'Aluno Um', matricula: 1001,
              situacao: { ativo: true },
              listaResultados: [{
                idAluno: 1001, idPeriodo: 1, nomePeriodo: '1º Trimestre',
                idResultadoPeriodo: 501, tpExpRes: 'N', area: false, resultado: '5.0',
              }],
            },
            {
              nome: 'Aluno Dois', matricula: 1002,
              situacao: { ativo: true },
              listaResultados: [{
                idAluno: 1002, idPeriodo: 1, nomePeriodo: '1º Trimestre',
                idResultadoPeriodo: 502, tpExpRes: 'N', area: false, resultado: '6.0',
              }],
            },
          ],
        }],
      }],
    }],
  };
}

function alteracaoDe(dashboardData, indiceAluno, aproveitamento) {
  const disc = dashboardData.escolas[0].turmas[0].disciplinas[0];
  const aluno = disc.alunos[indiceAluno];
  const resultado = aluno.listaResultados[0];
  const disciplina = { id: disc.id, turmaId: 10, nome: disc.disciplina };
  return {
    key: `chave-${indiceAluno}`,
    aluno, disciplina, periodo: '1º Trimestre', resultado,
    aproveitamento, resultIndex: 0, originalNota: resultado.resultado,
    resultadoOriginal: resultado.resultado,
  };
}

// Simula persistirRascunhosResultadosPeriodo + restaurar do dashboard.js,
// usando o mesmo módulo e formato de payload da página.
async function persistir(ctx, store, alteracoes, idRecHumano) {
  const area = makeStorageArea(store);
  if (alteracoes.length === 0) {
    await area.remove(STORAGE_KEY);
    return;
  }
  await area.set({
    [STORAGE_KEY]: ctx.RascunhosPeriodo.criarPayload(alteracoes, idRecHumano),
  });
}

async function restaurar(ctx, store, dashboardData) {
  const area = makeStorageArea(store);
  const payload = (await area.get(STORAGE_KEY))[STORAGE_KEY];
  if (!payload) return [];
  const itens = ctx.RascunhosPeriodo.validarPayload(payload, dashboardData.idRecHumano);
  if (!itens) {
    await area.remove(STORAGE_KEY);
    return [];
  }
  const restauradas = [];
  for (const item of itens) {
    const localizado = ctx.RascunhosPeriodo.localizar(dashboardData, item);
    if (!localizado || ctx.RascunhosPeriodo.classificar(item, localizado.resultado) !== 'aplicar') continue;
    restauradas.push({ item, ...localizado });
  }
  return restauradas;
}

test('inativo: partes estruturadas, texto puro sem <span> e sem XSS', () => {
  const ctx = loadModules();
  const aluno = {
    nome: '<img src=x onerror=alert(1)>',
    situacao: { ativo: false, descricao: '<script>alert(2)</script>' },
  };
  const partes = ctx.getPartesNomeComSituacao(aluno);
  assert.equal(partes.nome, aluno.nome);
  assert.equal(partes.situacaoDescricao, aluno.situacao.descricao);

  const texto = ctx.getNomeComSituacao(aluno);
  assert.ok(!texto.includes('<span'), 'texto puro não contém tag span');
  assert.equal(texto, `${aluno.nome} (${aluno.situacao.descricao})`);

  // Mesmo se alguém escapar a string inteira, não aparece <span> literal.
  const escapado = ctx.escapeHtml(texto);
  assert.ok(!escapado.includes('<span'));
  assert.ok(!escapado.includes('<img'));
  assert.ok(!escapado.includes('<script>'));

  const ativo = { nome: 'Aluno Ativo', situacao: { ativo: true, descricao: 'Ativo' } };
  assert.equal(ctx.getPartesNomeComSituacao(ativo).situacaoDescricao, null);
  assert.equal(ctx.getNomeComSituacao(ativo), 'Aluno Ativo');
});

test('editar persiste rascunho mínimo e restaurar após reload reaplica pendente', async () => {
  const ctx = loadModules();
  const store = {};
  const antes = dashboardFixture();
  await persistir(ctx, store, [alteracaoDe(antes, 0, '7.5')], antes.idRecHumano);

  const payload = store[STORAGE_KEY];
  assert.equal(payload.itens.length, 1);
  const item = payload.itens[0];
  assert.equal(item.aproveitamento, '7.5');
  assert.equal(item.resultadoOriginal, '5.0');
  assert.equal(item.idResultadoPeriodo, 501);
  assert.ok(!('nome' in item) && !('fotoBase64' in item), 'rascunho sem nome/foto');
  assert.doesNotThrow(() => JSON.stringify(payload));

  // "Recarregar": dados novos vindos do cache/API, mesmo oficial.
  const depois = dashboardFixture();
  const restauradas = await restaurar(ctx, store, depois);
  assert.equal(restauradas.length, 1);
  assert.equal(restauradas[0].aluno.matricula, 1001);
  assert.equal(restauradas[0].item.aproveitamento, '7.5');
  assert.equal(restauradas[0].resultado.resultado, '5.0', 'oficial não é sobrescrito');
});

test('salvamento confirmado limpa o item; item com erro continua persistido', async () => {
  const ctx = loadModules();
  const store = {};
  const dados = dashboardFixture();
  const pendentes = new Map([
    ['chave-0', alteracaoDe(dados, 0, '7.5')],
    ['chave-1', alteracaoDe(dados, 1, '8.0')],
  ]);
  await persistir(ctx, store, [...pendentes.values()], dados.idRecHumano);
  assert.equal(store[STORAGE_KEY].itens.length, 2);

  // API confirmou o primeiro; o segundo falhou e segue no mapa.
  pendentes.delete('chave-0');
  await persistir(ctx, store, [...pendentes.values()], dados.idRecHumano);
  assert.equal(store[STORAGE_KEY].itens.length, 1);
  assert.equal(store[STORAGE_KEY].itens[0].alunoId, 1002);

  pendentes.clear();
  await persistir(ctx, store, [], dados.idRecHumano);
  assert.ok(!(STORAGE_KEY in store), 'sem pendências, a chave some');
});

test('voltar ao valor original e já sincronizado não restauram pendência', async () => {
  const ctx = loadModules();
  const store = {};
  const dados = dashboardFixture();

  // Rascunho igual ao oficial (voltou ao original / já sincronizou fora).
  await persistir(ctx, store, [alteracaoDe(dados, 0, '5.0')], dados.idRecHumano);
  assert.equal((await restaurar(ctx, store, dashboardFixture())).length, 0);

  // Oficial mudou por fora para outro valor: conflito, não sobrescreve.
  await persistir(ctx, store, [alteracaoDe(dados, 0, '7.5')], dados.idRecHumano);
  const conflitante = dashboardFixture();
  conflitante.escolas[0].turmas[0].disciplinas[0].alunos[0].listaResultados[0].resultado = '9.0';
  assert.equal((await restaurar(ctx, store, conflitante)).length, 0);

  // Órfão: aluno sumiu dos dados atuais.
  const orfao = dashboardFixture();
  orfao.escolas[0].turmas[0].disciplinas[0].alunos = [];
  assert.equal((await restaurar(ctx, store, orfao)).length, 0);
});

test('troca de professor descarta o rascunho', async () => {
  const ctx = loadModules();
  const store = {};
  const dados = dashboardFixture();
  await persistir(ctx, store, [alteracaoDe(dados, 0, '7.5')], dados.idRecHumano);

  const outroProfessor = dashboardFixture();
  outroProfessor.idRecHumano = 99;
  assert.equal((await restaurar(ctx, store, outroProfessor)).length, 0);
  assert.ok(!(STORAGE_KEY in store), 'rascunho de outro professor é removido');
});

test('clearAuthentication remove o rascunho junto da sessão', async () => {
  const store = { [STORAGE_KEY]: { versao: 1, itens: [] }, nrDoc: '12345678901' };
  const context = vm.createContext({
    console,
    chrome: { storage: { local: makeStorageArea(store), session: makeStorageArea({}) } },
  });
  vm.runInContext(
    fs.readFileSync(path.join(ROOT, 'auth/authStorage.js'), 'utf8'),
    context,
    { filename: 'auth/authStorage.js' }
  );
  await context.AuthStorage.clearAuthentication();
  assert.ok(!(STORAGE_KEY in store));
});

function cacheFixture() {
  const resultados = (base, valores) => valores.map((valor, i) => ({
    idAluno: base, idPeriodo: i + 1, nomePeriodo: `${i + 1}º Trimestre`,
    idResultadoPeriodo: base * 10 + i + 1, tpExpRes: 'N', area: false,
    resultado: valor,
  }));
  const aluno = (matricula, valores) => {
    const listaResultados = resultados(matricula, valores);
    return {
      nome: `Aluno ${matricula}`, matricula,
      situacao: { ativo: true },
      listaResultados,
      notas: listaResultados.map(res => ({ ...res, trimestre: res.nomePeriodo, nota: res.resultado })),
      mediaFinal: 6.1,
    };
  };
  return {
    fetchedAt: '2026-12-17T12:00:00.000Z',
    data: {
      idRecHumano: 42,
      escolas: [{
        nome: 'Escola Exemplo',
        turmas: [{
          id: 10, nome: 'Turma Exemplo',
          disciplinas: [{
            id: 20, disciplina: 'Física',
            alunos: [aluno(1001, ['5.0', '6.0', '7.0']), aluno(1002, ['6.0', '6.0', '6.0'])],
          }],
        }],
      }],
    },
  };
}

function opcoesCache(ctx) {
  return {
    calcularMediaFinal: ctx.calcularMediaFinal,
    encontrarNota: (aluno, resultado) => (aluno.notas || []).find(nota =>
      String(nota.idResultadoPeriodo) === String(resultado.idResultadoPeriodo)),
  };
}

test('confirmado pela API atualiza o cache e preserva fetchedAt; pendente fica fora', () => {
  const ctx = loadModules();
  const cache = cacheFixture();
  const dadosPagina = structuredClone(cache.data);
  const disc = dadosPagina.escolas[0].turmas[0].disciplinas[0];

  // Só o primeiro foi confirmado; o segundo segue pendente/com erro
  // e não entra na lista enviada ao cache.
  const confirmado = {
    key: 'chave-0', aluno: disc.alunos[0],
    disciplina: { id: 20, turmaId: 10, nome: 'Física' },
    periodo: '1º Trimestre', resultado: disc.alunos[0].listaResultados[0],
    aproveitamento: '8.0', resultadoOriginal: '5.0',
  };
  const item = ctx.RascunhosPeriodo.serializarItem(confirmado);
  const resumo = ctx.RascunhosPeriodo.aplicarConfirmadosNoCache(cache, [item], opcoesCache(ctx));

  assert.deepEqual({ ...resumo }, { atualizados: 1, naoLocalizados: 0 });
  assert.equal(cache.fetchedAt, '2026-12-17T12:00:00.000Z', 'fetchedAt original preservado');
  const [um, dois] = cache.data.escolas[0].turmas[0].disciplinas[0].alunos;
  assert.equal(um.listaResultados[0].resultado, '8.0');
  assert.equal(um.notas[0].nota, '8,0');
  assert.equal(um.notas[0].resultado, '8.0');
  assert.equal(um.mediaFinal, 7.0, 'média recalculada com a nota confirmada');
  assert.equal(dois.listaResultados[0].resultado, '6.0', 'pendente não entra no cache');
  assert.equal(dois.notas[0].nota, '6.0');
});

test('cache ausente ou item órfão não quebra e conta não localizados', () => {
  const ctx = loadModules();
  const item = {
    key: 'x', turmaId: 10, disciplinaId: 20, alunoId: 9999, idAluno: 9999,
    idPeriodo: 1, nomePeriodo: '1º Trimestre', idResultadoPeriodo: 99991,
    aproveitamento: '9.0',
  };
  assert.deepEqual(
    { ...ctx.RascunhosPeriodo.aplicarConfirmadosNoCache(null, [item], opcoesCache(ctx)) },
    { atualizados: 0, naoLocalizados: 1 }
  );
  assert.deepEqual(
    { ...ctx.RascunhosPeriodo.aplicarConfirmadosNoCache({}, [item], opcoesCache(ctx)) },
    { atualizados: 0, naoLocalizados: 1 }
  );
  const cache = cacheFixture();
  const antes = structuredClone(cache);
  assert.deepEqual(
    { ...ctx.RascunhosPeriodo.aplicarConfirmadosNoCache(cache, [item], opcoesCache(ctx)) },
    { atualizados: 0, naoLocalizados: 1 }
  );
  assert.deepEqual(cache, antes, 'órfão não altera o cache');
  assert.deepEqual(
    { ...ctx.RascunhosPeriodo.aplicarConfirmadosNoCache(cache, [], opcoesCache(ctx)) },
    { atualizados: 0, naoLocalizados: 0 }
  );
});
