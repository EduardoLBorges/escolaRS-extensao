/**
 * AuthStorage — armazenamento de autenticação (pacote v2).
 *
 * - Access token: apenas em chrome.storage.session (some ao fechar o
 *   navegador). Sem storage.session (Chrome antigo), fica só em memória
 *   no contexto atual — nunca é gravado em chrome.storage.local.
 * - Refresh token: criptografado em repouso com AES-GCM (WebCrypto),
 *   chave não exportável guardada no IndexedDB da origem da extensão.
 *   Nunca é gravado em texto puro; se a criptografia falhar, o refresh
 *   é descartado e o fluxo degrada para novo login no portal.
 * - client_id e nrDoc: identificadores não secretos, em storage.local.
 *
 * Carregado antes de auth/authManager.js em todos os contextos da
 * extensão (service worker e páginas). O content script NÃO usa este
 * módulo: ele envia a captura ao service worker via runtime message,
 * porque storage.session é restrito a contextos confiáveis e o
 * IndexedDB do portal pertence a outra origem.
 */
const AuthStorage = (() => {
  const ACCESS_TOKEN_KEY = 'escolaRsToken';
  const LEGACY_REFRESH_TOKEN_KEY = 'escolaRsRefreshToken';
  const ENCRYPTED_REFRESH_TOKEN_KEY = 'escolaRsRefreshTokenEncrypted';
  const CLIENT_ID_KEY = 'escolaRsClientId';
  const DOCUMENT_KEY = 'nrDoc';
  const DASHBOARD_CACHE_KEY = 'dashboardCache';

  // Tempo máximo que um refresh token guardado pode ser reutilizado.
  // Cada rotação bem-sucedida renova o carimbo (janela deslizante).
  const REFRESH_TOKEN_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

  const KEY_DB_NAME = 'escolaRS-auth-v2';
  const KEY_STORE_NAME = 'keys';
  const KEY_RECORD_ID = 'refresh-token-key';

  const LOG = '[AuthStorage]';

  // Fallback em memória quando chrome.storage.session não existe.
  let _memoryAccessToken = null;
  let _migrationPromise = null;
  let _keyPromise = null;

  function sessionArea() {
    const area = typeof chrome !== 'undefined' ? chrome.storage?.session : null;
    return area && typeof area.get === 'function' && typeof area.set === 'function'
      ? area
      : null;
  }

  function localGet(keys) {
    return chrome.storage.local.get(keys);
  }

  function localSet(values) {
    return chrome.storage.local.set(values);
  }

  function localRemove(keys) {
    return chrome.storage.local.remove(keys);
  }

  // ─── Base64 ──────────────────────────────────────────────────────────────

  function bytesToBase64(bytes) {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function base64ToBytes(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  // ─── Chave AES-GCM não exportável no IndexedDB ───────────────────────────

  function openKeyDatabase() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB indisponível neste contexto.'));
        return;
      }
      const request = indexedDB.open(KEY_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(KEY_STORE_NAME)) {
          db.createObjectStore(KEY_STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Falha ao abrir o IndexedDB de chaves.'));
    });
  }

  function idbRequest(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Falha no IndexedDB de chaves.'));
    });
  }

  async function getOrCreateKey() {
    if (!_keyPromise) {
      _keyPromise = (async () => {
        if (!globalThis.crypto?.subtle) {
          throw new Error('WebCrypto indisponível neste contexto.');
        }
        const db = await openKeyDatabase();
        try {
          const readTx = db.transaction(KEY_STORE_NAME, 'readonly');
          const existing = await idbRequest(readTx.objectStore(KEY_STORE_NAME).get(KEY_RECORD_ID));
          if (existing) return existing;

          const key = await crypto.subtle.generateKey(
            { name: 'AES-GCM', length: 256 },
            false, // não exportável: a chave nunca sai do IndexedDB
            ['encrypt', 'decrypt'],
          );
          const writeTx = db.transaction(KEY_STORE_NAME, 'readwrite');
          await idbRequest(writeTx.objectStore(KEY_STORE_NAME).put(key, KEY_RECORD_ID));
          return key;
        } finally {
          db.close?.();
        }
      })();
      // Não cacheia falha: uma próxima tentativa pode conseguir a chave.
      _keyPromise.catch(() => { _keyPromise = null; });
    }
    return _keyPromise;
  }

  async function encryptRefreshToken(refreshToken) {
    const key = await getOrCreateKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      new TextEncoder().encode(refreshToken),
    );
    return {
      v: 1,
      alg: 'AES-GCM',
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
      storedAt: Date.now(),
    };
  }

  async function decryptRefreshToken(record) {
    const key = await getOrCreateKey();
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(record.iv) },
      key,
      base64ToBytes(record.ciphertext),
    );
    return new TextDecoder().decode(plaintext);
  }

  function isRefreshRecordExpired(record, now = Date.now()) {
    const storedAt = Number(record?.storedAt);
    return !Number.isFinite(storedAt) || now - storedAt > REFRESH_TOKEN_MAX_AGE_MS;
  }

  // ─── Access token (sessão) ───────────────────────────────────────────────

  async function setAccessToken(token) {
    _memoryAccessToken = token || null;
    const area = sessionArea();
    if (area) {
      if (token) await area.set({ [ACCESS_TOKEN_KEY]: token });
      else await area.remove(ACCESS_TOKEN_KEY);
    }
    // Garante que nenhuma cópia antiga permaneça gravada em disco.
    await localRemove(ACCESS_TOKEN_KEY);
    return _memoryAccessToken;
  }

  async function getAccessToken() {
    await migrateLegacyStorage();
    const area = sessionArea();
    if (area) {
      const stored = await area.get(ACCESS_TOKEN_KEY);
      if (stored[ACCESS_TOKEN_KEY]) {
        _memoryAccessToken = stored[ACCESS_TOKEN_KEY];
        return _memoryAccessToken;
      }
    }
    return _memoryAccessToken;
  }

  async function clearAccessToken() {
    _memoryAccessToken = null;
    const area = sessionArea();
    if (area) await area.remove(ACCESS_TOKEN_KEY);
    await localRemove(ACCESS_TOKEN_KEY);
  }

  // ─── Refresh token (criptografado) ───────────────────────────────────────

  async function setRefreshToken(refreshToken) {
    if (!refreshToken) return false;
    try {
      const record = await encryptRefreshToken(refreshToken);
      await localSet({ [ENCRYPTED_REFRESH_TOKEN_KEY]: record });
      await localRemove(LEGACY_REFRESH_TOKEN_KEY);
      return true;
    } catch (error) {
      // Sem criptografia, sem persistência: descarta em vez de gravar
      // texto puro. O próximo uso cai para o login no portal.
      console.warn(`${LOG} Não foi possível criptografar o refresh token; ele não será guardado.`, error?.message || error);
      await localRemove(LEGACY_REFRESH_TOKEN_KEY).catch(() => {});
      return false;
    }
  }

  async function getRefreshToken() {
    await migrateLegacyStorage();
    const stored = await localGet(ENCRYPTED_REFRESH_TOKEN_KEY);
    const record = stored[ENCRYPTED_REFRESH_TOKEN_KEY];
    if (!record) return null;

    if (isRefreshRecordExpired(record)) {
      console.log(`${LOG} Refresh token guardado expirou; removendo autenticação persistida.`);
      await clearAuthentication();
      return null;
    }

    try {
      return await decryptRefreshToken(record);
    } catch (error) {
      console.warn(`${LOG} Não foi possível descriptografar o refresh token; removendo o registro.`, error?.message || error);
      await localRemove(ENCRYPTED_REFRESH_TOKEN_KEY);
      return null;
    }
  }

  /**
   * Diz se há refresh token guardado dentro do prazo, sem
   * descriptografar nem devolver o valor. Serve para a decisão de
   * primeira abertura e para o status exibido às páginas da extensão.
   */
  async function hasUsableRefreshToken() {
    await migrateLegacyStorage();
    const stored = await localGet(ENCRYPTED_REFRESH_TOKEN_KEY);
    const record = stored[ENCRYPTED_REFRESH_TOKEN_KEY];
    return Boolean(record) && !isRefreshRecordExpired(record);
  }

  // ─── client_id e documento ───────────────────────────────────────────────

  async function setClientId(clientId) {
    if (!clientId) return;
    await localSet({ [CLIENT_ID_KEY]: clientId });
  }

  async function getClientId() {
    const stored = await localGet(CLIENT_ID_KEY);
    return stored[CLIENT_ID_KEY] || null;
  }

  async function getDocumentNumber() {
    const stored = await localGet(DOCUMENT_KEY);
    return stored[DOCUMENT_KEY] || null;
  }

  /**
   * Registra o documento do professor. Se ele mudou em relação ao
   * anterior, limpa antes toda a autenticação e o cache do dashboard
   * do professor anterior.
   */
  async function setDocumentNumber(documentNumber) {
    const clean = String(documentNumber || '').replace(/\D/g, '');
    if (!clean) return null;
    const previous = await getDocumentNumber();
    if (previous && previous !== clean) {
      await clearAuthentication();
    }
    if (previous !== clean) {
      await localSet({ [DOCUMENT_KEY]: clean });
    }
    return clean;
  }

  // ─── Limpeza e migração ──────────────────────────────────────────────────

  /**
   * Remove access token, refresh token (criptografado e legado),
   * client_id e cache do dashboard. O nrDoc só é removido quando
   * removeDocument é verdadeiro (logout detectado).
   */
  async function clearAuthentication({ removeDocument = false } = {}) {
    _memoryAccessToken = null;
    const area = sessionArea();
    if (area) await area.remove(ACCESS_TOKEN_KEY).catch(() => {});
    const keys = [
      // Rascunhos de notas do professor anterior não sobrevivem à troca.
      'escolaRsResultadosPeriodoPendentes',
      ACCESS_TOKEN_KEY,
      LEGACY_REFRESH_TOKEN_KEY,
      ENCRYPTED_REFRESH_TOKEN_KEY,
      CLIENT_ID_KEY,
      DASHBOARD_CACHE_KEY,
    ];
    if (removeDocument) keys.push(DOCUMENT_KEY);
    await localRemove(keys);
    if (typeof AuthManager !== 'undefined' && AuthManager.invalidate) {
      AuthManager.invalidate();
    }
  }

  /**
   * Migração única do formato antigo: access token sai de
   * storage.local para storage.session/memória e o refresh token em
   * texto puro é criptografado e apagado.
   */
  function migrateLegacyStorage() {
    if (!_migrationPromise) {
      _migrationPromise = (async () => {
        const legacy = await localGet([ACCESS_TOKEN_KEY, LEGACY_REFRESH_TOKEN_KEY]);
        if (legacy[ACCESS_TOKEN_KEY]) {
          await setAccessToken(legacy[ACCESS_TOKEN_KEY]);
        }
        if (legacy[LEGACY_REFRESH_TOKEN_KEY]) {
          await setRefreshToken(legacy[LEGACY_REFRESH_TOKEN_KEY]);
        }
      })();
      _migrationPromise.catch((error) => {
        console.warn(`${LOG} Migração do armazenamento antigo falhou.`, error?.message || error);
        _migrationPromise = null;
      });
    }
    return _migrationPromise;
  }

  /**
   * Ponto único de captura vindo do portal (content script via
   * service worker) ou do webRequest. O documento é registrado
   * primeiro para que uma troca de professor limpe a autenticação
   * anterior antes de guardar a nova.
   */
  async function captureAuthentication({ accessToken, refreshToken, clientId, nrDoc } = {}) {
    if (nrDoc) await setDocumentNumber(nrDoc);
    if (clientId) await setClientId(clientId);
    if (accessToken) await setAccessToken(accessToken);
    if (refreshToken) await setRefreshToken(refreshToken);
  }

  return Object.freeze({
    REFRESH_TOKEN_MAX_AGE_MS,
    setAccessToken,
    getAccessToken,
    clearAccessToken,
    setRefreshToken,
    getRefreshToken,
    hasUsableRefreshToken,
    setClientId,
    getClientId,
    getDocumentNumber,
    setDocumentNumber,
    clearAuthentication,
    migrateLegacyStorage,
    captureAuthentication,
    // Expostos para testes locais com mocks.
    _internals: Object.freeze({
      encryptRefreshToken,
      decryptRefreshToken,
      isRefreshRecordExpired,
      hasSessionStorage: () => Boolean(sessionArea()),
    }),
  });
})();

globalThis.AuthStorage = AuthStorage;
