/**
 * Tela de conexão da primeira abertura.
 *
 * Só enxerga booleanos de status vindos do service worker — nenhum
 * token passa por esta página. Enquanto a captura não completa, ela
 * continua verificando sem timeout: o login no portal pode demorar o
 * tempo que o professor precisar.
 */
(() => {
  const statusBox = document.querySelector('#conexao-status');
  const statusText = document.querySelector('#conexao-status-texto');
  const portalButton = document.querySelector('#btn-abrir-portal');
  const dashboardButton = document.querySelector('#btn-abrir-dashboard');

  const STATUS_MESSAGES = {
    'aguardando-login': 'Aguardando login no portal...',
    'aguardando-documento': 'Sessão capturada, aguardando o documento do professor...',
    'sessao-guardada': 'Sessão guardada encontrada. Você já pode abrir o dashboard.',
    conectado: 'Conectado! Abrindo o dashboard...',
  };

  let redirecting = false;
  let checking = false;

  function sendMessage(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(response || null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function renderStatus(status) {
    const state = status?.state || 'aguardando-login';
    statusBox.dataset.state = state;
    statusText.textContent = STATUS_MESSAGES[state] || STATUS_MESSAGES['aguardando-login'];
    dashboardButton.hidden = !(status?.connected || status?.hasUsableRefreshToken);
  }

  async function checkStatus() {
    if (checking || redirecting) return;
    checking = true;
    try {
      const response = await sendMessage({ action: 'getAuthStatus' });
      const status = response?.success ? response.status : null;
      if (!status) return;
      renderStatus(status);
      if (status.connected) {
        redirecting = true;
        // Breve pausa para o professor ver o "Conectado!" antes de trocar.
        setTimeout(() => {
          window.location.replace('../dashboard/dashboard.html');
        }, 600);
      }
    } finally {
      checking = false;
    }
  }

  portalButton.addEventListener('click', async () => {
    portalButton.disabled = true;
    try {
      await sendMessage({ action: 'openPortalForConnection' });
    } finally {
      portalButton.disabled = false;
      void checkStatus();
    }
  });

  dashboardButton.addEventListener('click', () => {
    window.location.replace('../dashboard/dashboard.html');
  });

  // A captura grava token (storage.session) e documento
  // (storage.local); qualquer mudança nesses lugares reavalia o status
  // na hora, sem esperar o próximo ciclo da verificação periódica.
  chrome.storage.onChanged.addListener((changes, namespace) => {
    if ((namespace === 'session' && 'escolaRsToken' in changes)
      || (namespace === 'local' && 'nrDoc' in changes)) {
      void checkStatus();
    }
  });

  window.addEventListener('focus', () => void checkStatus());
  setInterval(() => void checkStatus(), 1000);
  void checkStatus();

  if (window.lucide) lucide.createIcons();
})();
