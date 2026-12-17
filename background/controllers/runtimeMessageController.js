(() => {
  // Capturas de autenticação são serializadas: documento e tokens de
  // uma mesma captura precisam ser registrados sem interleaving com a
  // captura seguinte (troca de professor limpa a autenticação anterior).
  let captureQueue = Promise.resolve();

  const handlers = {
    async captureAuthentication(request) {
      const capture = {};
      if (typeof request.accessToken === 'string' && request.accessToken.length <= 8192) {
        capture.accessToken = request.accessToken;
      }
      if (typeof request.refreshToken === 'string' && request.refreshToken.length <= 8192) {
        capture.refreshToken = request.refreshToken;
      }
      if (typeof request.clientId === 'string' && request.clientId.length <= 256) {
        capture.clientId = request.clientId;
      }
      if (typeof request.nrDoc === 'string' && /^\d{7,14}$/.test(request.nrDoc)) {
        capture.nrDoc = request.nrDoc;
      }
      if (!Object.keys(capture).length) {
        return { success: false, error: 'Captura vazia.' };
      }
      captureQueue = captureQueue
        .catch(() => {})
        .then(() => AuthStorage.captureAuthentication(capture));
      await captureQueue;
      if (capture.accessToken) AuthManager.update(capture.accessToken);
      return { success: true };
    },

    // Status para a tela de conexão da primeira abertura: só
    // booleanos e estado textual, nunca o token.
    async getAuthStatus() {
      const status = await AuthenticationService.getStatus();
      return { success: true, status };
    },

    async openPortalForConnection() {
      const result = await AuthenticationService.openPortalForConnection();
      return { success: true, ...result };
    },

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

  // A captura de autenticação só é aceita do content script rodando
  // nas origens oficiais do portal/SOE, no frame principal.
  const CAPTURE_ORIGINS = [
    'https://professor.escola.rs.gov.br',
    'https://www.soe.rs.gov.br',
  ];

  function isPortalContentScriptSender(sender) {
    if (!sender || sender.id !== chrome.runtime.id || !sender.tab) return false;
    if (sender.frameId !== undefined && sender.frameId !== 0) return false;
    try {
      return CAPTURE_ORIGINS.includes(new URL(sender.url).origin);
    } catch {
      return false;
    }
  }

  function resolveHandler(action) {
    if (action === 'captureAuthentication') return handlers.captureAuthentication;
    if (action === 'getAuthStatus') return handlers.getAuthStatus;
    if (action === 'openPortalForConnection') return handlers.openPortalForConnection;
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
        const authorized = request.action === 'captureAuthentication'
          ? isPortalContentScriptSender(sender)
          : isExtensionPageSender(sender);
        if (!authorized) {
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
