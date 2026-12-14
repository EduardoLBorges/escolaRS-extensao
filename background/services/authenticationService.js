(() => {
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

  self.AuthenticationService = Object.freeze({
    ensureAuthenticated,
    refresh(staleToken = null) {
      return trySilentTokenRefresh(staleToken);
    },
  });
})();
