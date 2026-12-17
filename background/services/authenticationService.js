(() => {
  const PORTAL_URL = 'https://professor.escola.rs.gov.br/';
  const PORTAL_TAB_PATTERNS = [
    'https://professor.escola.rs.gov.br/*',
    'https://www.soe.rs.gov.br/*',
  ];

  async function waitForDocumentNumber(timeoutMs = 3000) {
    const current = await chrome.storage.local.get('nrDoc');
    if (current.nrDoc) return current.nrDoc;

    return new Promise((resolve) => {
      let timeoutId;
      const finish = (nrDoc) => {
        chrome.storage.onChanged.removeListener(listener);
        clearTimeout(timeoutId);
        resolve(nrDoc || null);
      };
      const listener = (changes, namespace) => {
        if (namespace === 'local' && changes.nrDoc?.newValue) finish(changes.nrDoc.newValue);
      };
      chrome.storage.onChanged.addListener(listener);
      timeoutId = setTimeout(() => finish(null), timeoutMs);
      chrome.storage.local.get('nrDoc').then(({ nrDoc }) => {
        if (nrDoc) finish(nrDoc);
      });
    });
  }

  async function ensureAuthenticated() {
    // getValidToken já tenta refresh/popup. Repetir a operação aqui podia abrir
    // um segundo popup depois de uma falha e gerar refresh duplicado.
    const token = await AuthManager.getValidToken();
    const nrDoc = await waitForDocumentNumber();
    if (!nrDoc) {
      throw new Error('Documento do professor não encontrado. Abra o portal EscolaRS e aguarde o carregamento.');
    }
    // Não faz uma chamada grande de escolas apenas para validar a sessão;
    // o primeiro GET real do dashboard trata 401/403 pelo fluxo normal de refresh.
    return { token, nrDoc };
  }

  /**
   * Status da autenticação para as páginas da extensão: só booleanos
   * e o estado textual, nunca o token em si.
   */
  async function getStatus() {
    const [accessToken, hasUsableRefreshToken, nrDoc] = await Promise.all([
      AuthStorage.getAccessToken(),
      AuthStorage.hasUsableRefreshToken(),
      AuthStorage.getDocumentNumber(),
    ]);
    return AuthStatus.buildStatus({ accessToken, hasUsableRefreshToken, nrDoc });
  }

  /**
   * Abre o portal para o login da primeira conexão. Se já houver aba
   * do portal/SOE aberta, foca e recarrega essa aba: aba aberta antes
   * da instalação não tem o content script injetado, e o recarregamento
   * é o que permite capturar a sessão já existente.
   */
  async function openPortalForConnection() {
    const tabs = await chrome.tabs.query({ url: PORTAL_TAB_PATTERNS });
    const existing = tabs.find((tab) => tab.id != null);
    if (existing) {
      await chrome.tabs.update(existing.id, { active: true });
      if (existing.windowId != null) {
        await chrome.windows.update(existing.windowId, { focused: true });
      }
      await chrome.tabs.reload(existing.id);
      return { reusedTab: true };
    }
    await chrome.tabs.create({ url: PORTAL_URL });
    return { reusedTab: false };
  }

  self.AuthenticationService = Object.freeze({
    ensureAuthenticated,
    getStatus,
    openPortalForConnection,
    refresh(staleToken = null) {
      return trySilentTokenRefresh(staleToken);
    },
  });
})();
