(() => {
  const handlers = {
    async requestTokenRefresh(request) {
      const token = await AuthenticationService.refresh(request.staleToken || null);
      return { success: true, token };
    },

    async getStudentPhoto(request) {
      const data = await buscarFotoDoAluno(request.matricula, request.idTurma);
      return { success: true, data };
    },

    async getDashboardData(request) {
      const refresh = request.action === 'refreshDashboardData' || request.forceRefresh;
      const result = await DashboardQueryService.getDashboardData({ refresh });
      return { success: true, ...result };
    },
  };

  // Só páginas da própria extensão podem pedir token, foto de aluno ou dados
  // do dashboard. Content scripts (portal) e páginas web ficam de fora:
  // o remetente precisa ser uma URL chrome-extension:// desta extensão.
  function isExtensionPageSender(sender) {
    if (!sender || sender.id !== chrome.runtime.id) return false;
    const extensionOrigin = chrome.runtime.getURL('');
    return typeof sender.url === 'string' && sender.url.startsWith(extensionOrigin);
  }

  function resolveHandler(action) {
    if (action === 'requestTokenRefresh') return handlers.requestTokenRefresh;
    if (action === 'getStudentPhoto') return handlers.getStudentPhoto;
    if (action === 'getDashboardData' || action === 'refreshDashboardData') {
      return handlers.getDashboardData;
    }
    return null;
  }

  self.RuntimeMessageController = Object.freeze({
    register() {
      chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        const handler = resolveHandler(request?.action);
        if (!handler) return false;
        if (!isExtensionPageSender(sender)) {
          sendResponse({ success: false, error: 'Remetente não autorizado.' });
          return false;
        }

        handler(request)
          .then(sendResponse)
          .catch((error) => {
            console.error(`[Background] Ação ${request.action} falhou:`, error);
            sendResponse({ success: false, error: error.message });
          });
        return true;
      });
    },
  });
})();
