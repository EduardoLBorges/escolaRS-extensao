(() => {
  const API_URL_PATTERNS = [
    'https://*.procergs.com.br/*',
    'https://professor.escola.rs.gov.br/*',
  ];
  const NOTIFICATION_ICON = 'images/icons/icon128.png';
  const NOTIFICATION_TITLE = 'EscolaRS Export';

  let lastToken = null;
  let lastDocumentNumber = null;

  // Token e documento da mesma requisição são registrados juntos via
  // AuthStorage: numa troca de professor, a autenticação anterior é
  // limpa antes de guardar a nova.
  function captureFromRequest(details) {
    const authorization = details.requestHeaders
      ?.find((header) => header.name.toLowerCase() === 'authorization')?.value;
    const hasToken = /^Bearer\s+.+$/i.test(authorization || '');
    const documentNumber = details.url.match(/listarEscolasDoProfessorEChamadas\/(\d+)/)?.[1];

    const capture = {};
    if (hasToken && authorization !== lastToken) capture.accessToken = authorization;
    if (documentNumber && documentNumber !== lastDocumentNumber) capture.nrDoc = documentNumber;
    if (!Object.keys(capture).length) return;

    if (capture.accessToken) lastToken = capture.accessToken;
    if (capture.nrDoc) lastDocumentNumber = capture.nrDoc;
    AuthStorage.captureAuthentication(capture)
      .then(() => {
        if (capture.accessToken) AuthManager.update(capture.accessToken);
      })
      .catch((error) => {
        console.warn('[Background] Falha ao registrar captura de autenticação:', error.message);
      });
  }

  function notify(message) {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: NOTIFICATION_ICON,
      title: NOTIFICATION_TITLE,
      message,
    });
  }

  async function openExtensionPage(path) {
    const pageUrl = chrome.runtime.getURL(path);
    const tabs = await chrome.tabs.query({ url: pageUrl });
    if (tabs.length) {
      await chrome.tabs.update(tabs[0].id, { active: true });
      await chrome.windows.update(tabs[0].windowId, { focused: true });
      return;
    }
    await chrome.tabs.create({ url: pageUrl });
  }

  function openDashboard() {
    return openExtensionPage('ui/dashboard/dashboard.html');
  }

  function openConnectionPage() {
    return openExtensionPage('ui/conexao/conexao.html');
  }

  self.ExtensionEventController = Object.freeze({
    register() {
      chrome.webRequest.onBeforeSendHeaders.addListener(
        (details) => {
          captureFromRequest(details);
        },
        { urls: API_URL_PATTERNS },
        ['requestHeaders'],
      );

      // Migração do formato antigo (access token em storage.local e
      // refresh token em texto puro) logo na subida do service worker.
      AuthStorage.migrateLegacyStorage().catch((error) => {
        console.warn('[Background] Migração de autenticação falhou:', error.message);
      });

      chrome.storage.onChanged.addListener((changes, namespace) => {
        if (namespace === 'session'
            && changes.escolaRsToken && !changes.escolaRsToken.newValue) {
          lastToken = null;
          AuthManager.invalidate();
        }
        if (namespace !== 'local') return;
        if (changes.nrDoc && !changes.nrDoc.newValue) {
          // Logout detectado: limpa autenticação e cache por completo.
          lastDocumentNumber = null;
          lastToken = null;
          AuthStorage.clearAuthentication({ removeDocument: true }).catch(() => {});
        }
        // Troca de professor no mesmo navegador: a autenticação anterior
        // já foi limpa por AuthStorage.setDocumentNumber antes do novo
        // documento ser gravado; aqui resta garantir o cache de alunos.
        if (changes.nrDoc?.oldValue && changes.nrDoc?.newValue
            && changes.nrDoc.oldValue !== changes.nrDoc.newValue) {
          DashboardCacheRepository.clear();
        }
      });

      chrome.action.onClicked.addListener(async () => {
        try {
          // Primeira abertura: sem access token válido e sem refresh
          // guardado, não há sessão para aproveitar. Em vez do popup
          // cego de login, abre a tela de conexão, que orienta o login
          // no portal e espera a captura sem desistir por timeout.
          const status = await AuthenticationService.getStatus();
          if (AuthStatus.shouldOpenConnection(status)) {
            await openConnectionPage();
            return;
          }
          await AuthenticationService.ensureAuthenticated();
          await openDashboard();
        } catch (error) {
          console.warn('[Background] Falha ao abrir dashboard:', error.message);
          notify('Falha de autenticação com o Portal EscolaRS. Tente novamente.');
        }
      });
    },
  });
})();
