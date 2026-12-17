/**
 * Testes locais do pacote de autenticação v2 (sem framework externo).
 *
 * Rodar com: node --test tests/auth-v2.test.js
 *
 * Usa mocks de chrome.storage e IndexedDB; a criptografia é o
 * WebCrypto real do Node. Nenhum dado real é usado.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function makeStorageArea(store) {
  return {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const result = {};
      for (const key of list) {
        if (key in store) result[key] = store[key];
      }
      return result;
    },
    async set(values) {
      Object.assign(store, values);
    },
    async remove(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete store[key];
    },
  };
}

// IndexedDB mínimo: guarda a CryptoKey gerada pelo módulo.
function makeIndexedDb() {
  const records = new Map();
  const stores = new Set();
  return {
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = {
          objectStoreNames: { contains: (name) => stores.has(name) },
          createObjectStore: (name) => stores.add(name),
          transaction: () => ({
            objectStore: () => ({
              get: (key) => {
                const req = {};
                queueMicrotask(() => {
                  req.result = records.get(key);
                  req.onsuccess?.();
                });
                return req;
              },
              put: (value, key) => {
                const req = {};
                queueMicrotask(() => {
                  records.set(key, value);
                  req.result = key;
                  req.onsuccess?.();
                });
                return req;
              },
            }),
          }),
          close() {},
        };
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };
}

function loadAuthStorage({ withSession = true, local = {}, session = {} } = {}) {
  const chrome = {
    storage: {
      local: makeStorageArea(local),
      ...(withSession ? { session: makeStorageArea(session) } : {}),
      onChanged: { addListener() {} },
    },
  };
  const context = vm.createContext({
    chrome,
    indexedDB: makeIndexedDb(),
    crypto: globalThis.crypto,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    console,
    setTimeout,
    clearTimeout,
  });
  const code = fs.readFileSync(path.join(ROOT, 'auth/authStorage.js'), 'utf8');
  vm.runInContext(code, context);
  return { AuthStorage: context.AuthStorage, local, session };
}

test('migração: access token sai do local para a sessão e refresh é criptografado', async () => {
  const local = {
    escolaRsToken: 'Bearer access-antigo',
    escolaRsRefreshToken: 'refresh-em-texto-puro',
  };
  const session = {};
  const { AuthStorage } = loadAuthStorage({ local, session });

  await AuthStorage.migrateLegacyStorage();

  assert.equal(session.escolaRsToken, 'Bearer access-antigo');
  assert.equal('escolaRsToken' in local, false);
  assert.equal('escolaRsRefreshToken' in local, false);
  const record = local.escolaRsRefreshTokenEncrypted;
  assert.ok(record, 'registro criptografado existe');
  assert.equal(record.alg, 'AES-GCM');
  assert.ok(!JSON.stringify(record).includes('refresh-em-texto-puro'));
  assert.equal(await AuthStorage.getRefreshToken(), 'refresh-em-texto-puro');
  assert.equal(await AuthStorage.getAccessToken(), 'Bearer access-antigo');
});

test('sem storage.session: access token fica só em memória, fora do disco', async () => {
  const local = { escolaRsToken: 'Bearer access-antigo' };
  const { AuthStorage } = loadAuthStorage({ withSession: false, local });

  assert.equal(AuthStorage._internals.hasSessionStorage(), false);
  assert.equal(await AuthStorage.getAccessToken(), 'Bearer access-antigo');
  assert.equal('escolaRsToken' in local, false);
});

test('criptografar e descriptografar refresh token (ida e volta)', async () => {
  const { AuthStorage, local } = loadAuthStorage();
  assert.equal(await AuthStorage.setRefreshToken('refresh-secreto'), true);
  assert.ok(!JSON.stringify(local).includes('refresh-secreto'));
  assert.equal(await AuthStorage.getRefreshToken(), 'refresh-secreto');
});

test('refresh token guardado expira após o prazo máximo e limpa a autenticação', async () => {
  const { AuthStorage, local, session } = loadAuthStorage();
  await AuthStorage.captureAuthentication({
    accessToken: 'Bearer access',
    refreshToken: 'refresh-secreto',
    clientId: 'cliente-portal',
    nrDoc: '12345678901',
  });
  // Envelhece o registro além dos 30 dias.
  local.escolaRsRefreshTokenEncrypted.storedAt =
    Date.now() - AuthStorage.REFRESH_TOKEN_MAX_AGE_MS - 1000;

  assert.equal(await AuthStorage.getRefreshToken(), null);
  assert.equal('escolaRsRefreshTokenEncrypted' in local, false);
  assert.equal('escolaRsClientId' in local, false);
  assert.equal('escolaRsToken' in session, false);
  // O documento permanece: quem expirou foi o refresh, não o login.
  assert.equal(local.nrDoc, '12345678901');
});

test('troca de professor limpa autenticação e cache antes de guardar a nova', async () => {
  const local = { dashboardCache: { data: { escolas: [] } } };
  const session = {};
  const { AuthStorage } = loadAuthStorage({ local, session });

  await AuthStorage.captureAuthentication({
    accessToken: 'Bearer professor-a',
    refreshToken: 'refresh-a',
    clientId: 'cliente-portal',
    nrDoc: '11111111111',
  });
  assert.equal(session.escolaRsToken, 'Bearer professor-a');

  // Novo documento sem tokens na captura: nada do professor A pode restar.
  await AuthStorage.setDocumentNumber('22222222222');
  assert.equal('escolaRsToken' in session, false);
  assert.equal('escolaRsRefreshTokenEncrypted' in local, false);
  assert.equal('escolaRsClientId' in local, false);
  assert.equal('dashboardCache' in local, false);
  assert.equal(local.nrDoc, '22222222222');
});

test('clearAuthentication com removeDocument apaga também o nrDoc (logout)', async () => {
  const { AuthStorage, local, session } = loadAuthStorage();
  await AuthStorage.captureAuthentication({
    accessToken: 'Bearer access',
    refreshToken: 'refresh-secreto',
    clientId: 'cliente-portal',
    nrDoc: '12345678901',
  });
  await AuthStorage.clearAuthentication({ removeDocument: true });
  assert.deepEqual(Object.keys(local), []);
  assert.deepEqual(Object.keys(session), []);
});

function loadEndpointAllowlist() {
  const context = vm.createContext({
    console,
    setTimeout,
    clearTimeout,
    AbortController,
    URLSearchParams,
    atob,
    AuthManager: { getValidToken: async () => 'Bearer x' },
    AuthStorage: {},
    chrome: { storage: { local: makeStorageArea({}) } },
    fetch: async () => { throw new Error('fetch não deve ser chamado'); },
  });
  const code = fs.readFileSync(path.join(ROOT, 'api/escolaRS.js'), 'utf8');
  vm.runInContext(code, context);
  return context;
}

test('allowlist aceita as rotas do dashboard da release', () => {
  const { isAllowedEscolaRsEndpoint } = loadEndpointAllowlist();
  const allowed = [
    'listarEscolasDoProfessorEChamadas/12345678901',
    'listarAulasDaTurmaComResultado/10/20/30/false',
    'buscarFotoDoAluno/12345/10',
    'listarAvaliacoesTurma/10/20/30',
    'gravarResultadoPeriodoEmLista/turma/10/disciplina/20/rh/30/periodo/40',
    'v2/calcularAproveitamentos/professor/30/turma/10/disciplina/20/periodo/40/area/false',
  ];
  for (const endpoint of allowed) {
    assert.equal(isAllowedEscolaRsEndpoint(endpoint), true, endpoint);
  }
});

test('allowlist rejeita URL absoluta, traversal e rota desconhecida', () => {
  const { isAllowedEscolaRsEndpoint } = loadEndpointAllowlist();
  const rejected = [
    'https://secweb.procergs.com.br/ise-escolars-professor/rest/professor/chamada',
    '//evil.example/chamada',
    '/chamada',
    '../chamada',
    'chamada/../listarEscolasDoProfessorEChamadas/123',
    'listarEscolasDoProfessorEChamadas/%2e%2e%2fchamada',
    'chamada?x=1',
    'rotaDesconhecida/123',
    'chamada',
    'registrarResultadoInstrumentoLista',
    'gerarXls/10/20/30/40',
    'listarAproveitamentosInstrumento/99',
    'listarEscolasDoProfessorEChamadas/abc',
    'listarAulasDaTurmaComResultado/10/20/30/true',
    '',
    null,
    undefined,
  ];
  for (const endpoint of rejected) {
    assert.equal(isAllowedEscolaRsEndpoint(endpoint), false, String(endpoint));
  }
});
