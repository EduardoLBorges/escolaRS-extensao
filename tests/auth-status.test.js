/**
 * Testes da decisão de primeira abertura (auth/authStatus.js).
 *
 * Rodar com: node --test tests/auth-status.test.js
 * Nenhum dado real é usado; os JWTs são montados só com o campo exp.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const NOW = Date.parse('2026-12-17T12:00:00Z');

function loadAuthStatus() {
  const context = vm.createContext({ atob, console });
  const code = fs.readFileSync(path.join(ROOT, 'auth/authStatus.js'), 'utf8');
  vm.runInContext(code, context);
  return context.AuthStatus;
}

function jwtExpiringIn(seconds) {
  const encode = (value) => Buffer.from(JSON.stringify(value))
    .toString('base64url');
  const exp = Math.floor(NOW / 1000) + seconds;
  return `Bearer ${encode({ alg: 'none' })}.${encode({ exp })}.assinatura`;
}

test('primeira abertura: sem token, refresh nem documento pede conexão', () => {
  const AuthStatus = loadAuthStatus();
  const status = AuthStatus.buildStatus(
    { accessToken: null, hasUsableRefreshToken: false, nrDoc: null },
    NOW,
  );
  assert.equal(status.hasValidAccessToken, false);
  assert.equal(status.hasUsableRefreshToken, false);
  assert.equal(status.hasDocument, false);
  assert.equal(status.connected, false);
  assert.equal(status.needsConnection, true);
  assert.equal(status.state, 'aguardando-login');
  assert.equal(AuthStatus.shouldOpenConnection(status), true);
});

test('refresh guardado utilizável mantém o fluxo normal, sem tela de conexão', () => {
  const AuthStatus = loadAuthStatus();
  const status = AuthStatus.buildStatus(
    { accessToken: null, hasUsableRefreshToken: true, nrDoc: '12345678901' },
    NOW,
  );
  assert.equal(status.needsConnection, false);
  assert.equal(status.connected, false);
  assert.equal(status.state, 'sessao-guardada');
  assert.equal(AuthStatus.shouldOpenConnection(status), false);
});

test('token válido com documento é conectado', () => {
  const AuthStatus = loadAuthStatus();
  const status = AuthStatus.buildStatus(
    { accessToken: jwtExpiringIn(3600), hasUsableRefreshToken: false, nrDoc: '12345678901' },
    NOW,
  );
  assert.equal(status.hasValidAccessToken, true);
  assert.equal(status.connected, true);
  assert.equal(status.needsConnection, false);
  assert.equal(status.state, 'conectado');
});

test('token válido sem documento aguarda o documento, sem pedir novo login', () => {
  const AuthStatus = loadAuthStatus();
  const status = AuthStatus.buildStatus(
    { accessToken: jwtExpiringIn(3600), hasUsableRefreshToken: false, nrDoc: null },
    NOW,
  );
  assert.equal(status.connected, false);
  assert.equal(status.needsConnection, false);
  assert.equal(status.state, 'aguardando-documento');
});

test('token expirado ou dentro da margem de segurança não conta como válido', () => {
  const AuthStatus = loadAuthStatus();
  for (const seconds of [-60, 10]) {
    const status = AuthStatus.buildStatus(
      { accessToken: jwtExpiringIn(seconds), hasUsableRefreshToken: false, nrDoc: '12345678901' },
      NOW,
    );
    assert.equal(status.hasValidAccessToken, false);
    assert.equal(status.needsConnection, true);
  }
});

test('token opaco sem exp mantém a semântica do AuthManager', () => {
  const AuthStatus = loadAuthStatus();
  const status = AuthStatus.buildStatus(
    { accessToken: 'Bearer token-opaco', hasUsableRefreshToken: false, nrDoc: '12345678901' },
    NOW,
  );
  assert.equal(status.hasValidAccessToken, true);
  assert.equal(status.connected, true);
});

test('status nunca carrega o token', () => {
  const AuthStatus = loadAuthStatus();
  const token = jwtExpiringIn(3600);
  const status = AuthStatus.buildStatus(
    { accessToken: token, hasUsableRefreshToken: true, nrDoc: '12345678901' },
    NOW,
  );
  assert.equal(JSON.stringify(status).includes(token), false);
  assert.deepEqual(
    Object.keys(status).sort(),
    [
      'connected',
      'hasDocument',
      'hasUsableRefreshToken',
      'hasValidAccessToken',
      'needsConnection',
      'state',
    ],
  );
});
