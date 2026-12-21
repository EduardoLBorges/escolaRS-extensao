/**
 * AuthStatus — decisão pura sobre o estado da autenticação.
 *
 * Recebe apenas fatos já lidos do armazenamento (no service worker) e
 * devolve booleanos e um estado textual. Nenhum token sai daqui: as
 * páginas da extensão, como a tela de conexão da primeira abertura,
 * só enxergam o resultado desta função.
 */
const AuthStatus = (() => {
  // Mesma margem de segurança usada pelo AuthManager ao decidir se um
  // access token ainda serve para uma requisição imediata.
  const EXPIRY_MARGIN_MS = 30000;

  function accessTokenExpiryMs(token) {
    try {
      const raw = String(token || '').replace(/^Bearer\s+/i, '');
      const parts = raw.split('.');
      if (parts.length < 2) return null;
      const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
      return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
    } catch {
      return null;
    }
  }

  function hasValidAccessToken(token, now = Date.now()) {
    if (!token || typeof token !== 'string') return false;
    const expiryMs = accessTokenExpiryMs(token);
    // Token opaco ou sem exp: mantém a semântica do AuthManager, que o
    // considera utilizável até a API responder 401/403.
    if (expiryMs == null) return true;
    return expiryMs >= now + EXPIRY_MARGIN_MS;
  }

  /**
   * @param {Object} facts
   * @param {string|null} facts.accessToken - Access token da sessão (uso interno).
   * @param {boolean} facts.hasUsableRefreshToken - Refresh guardado e não expirado.
   * @param {string|null} facts.nrDoc - Documento do professor, se capturado.
   * @param {number} [now] - Relógio injetável para testes.
   */
  function buildStatus({ accessToken, hasUsableRefreshToken, nrDoc } = {}, now = Date.now()) {
    const validAccessToken = hasValidAccessToken(accessToken, now);
    const usableRefreshToken = hasUsableRefreshToken === true;
    const hasDocument = Boolean(nrDoc);
    const connected = validAccessToken && hasDocument;
    // Primeira abertura: sem access token válido e sem refresh para
    // renovar, não há sessão para aproveitar — é hora da tela de
    // conexão, em vez do popup cego de login.
    const needsConnection = !validAccessToken && !usableRefreshToken;

    let state = 'aguardando-login';
    if (connected) state = 'conectado';
    else if (validAccessToken && !hasDocument) state = 'aguardando-documento';
    else if (usableRefreshToken) state = 'sessao-guardada';

    return Object.freeze({
      hasValidAccessToken: validAccessToken,
      hasUsableRefreshToken: usableRefreshToken,
      hasDocument,
      connected,
      needsConnection,
      state,
    });
  }

  function shouldOpenConnection(status) {
    return status?.needsConnection === true;
  }

  return Object.freeze({
    hasValidAccessToken,
    buildStatus,
    shouldOpenConnection,
  });
})();

globalThis.AuthStatus = AuthStatus;
