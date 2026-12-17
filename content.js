/**
 * Content Script da Extensão EscolaRS
 * Injetado em professor.escola.rs.gov.br e www.soe.rs.gov.br
 * Objetivo: Capturar tokens (access e refresh) e nrDoc invisivelmente
 * e enviá-los ao service worker, que decide o armazenamento
 * (auth/authStorage.js): access token em storage.session e refresh
 * token criptografado. O content script não grava tokens por conta
 * própria — storage.session é restrito a contextos confiáveis e o
 * IndexedDB desta página pertence à origem do portal, não à extensão.
 */

// Capturas próximas no tempo são agrupadas numa mensagem só, para o
// service worker registrar documento e tokens atomicamente (uma troca
// de professor limpa a autenticação anterior antes de guardar a nova).
let pendingCapture = {};
let captureTimer = null;
let lastSentCapture = '';

function queueCapture(fields) {
  pendingCapture = { ...pendingCapture, ...fields };
  if (captureTimer) clearTimeout(captureTimer);
  captureTimer = setTimeout(sendCapture, 300);
}

function sendCapture() {
  captureTimer = null;
  const capture = pendingCapture;
  pendingCapture = {};
  if (!Object.keys(capture).length) return;
  const signature = JSON.stringify(capture);
  if (signature === lastSentCapture) return;
  lastSentCapture = signature;
  try {
    chrome.runtime.sendMessage({ action: 'captureAuthentication', ...capture }, () => {
      if (chrome.runtime.lastError) {
        // Sem service worker disponível, libera a assinatura para a
        // próxima recaptura (foco, pageshow, navegação) tentar de novo
        // em vez de ser descartada como duplicada.
        if (lastSentCapture === signature) lastSentCapture = '';
      }
    });
  } catch (e) {
    // Contexto da extensão invalidado (ex.: extensão recarregada).
    if (lastSentCapture === signature) lastSentCapture = '';
  }
}

function saveNrDocIfFound(val) {
  if (!val) return;
  const clean = String(val).trim().replace(/\D/g, '');
  if (clean.length >= 7 && clean.length <= 14) {
    queueCapture({ nrDoc: clean });
  }
}

function extractDocFromJwt(jwtStr) {
  try {
    const raw = String(jwtStr).replace(/^Bearer\s+/i, '');
    const parts = raw.split('.');
    if (parts.length < 2) return null;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload.nrDoc || payload.cpf || payload.preferred_username || payload.sub || null;
  } catch {
    return null;
  }
}

function extractClientIdFromJwt(jwtStr) {
  try {
    const raw = String(jwtStr).replace(/^Bearer\s+/i, '');
    const parts = raw.split('.');
    if (parts.length < 2) return null;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    const audience = payload.aud;
    return typeof audience === 'string' ? audience : Array.isArray(audience) ? audience[0] : null;
  } catch {
    return null;
  }
}

function captureIndexedDbInfo() {
  try {
    if (typeof indexedDB === 'undefined') return;
    const request = indexedDB.open('ise_professor');
    request.onerror = () => {};
    request.onsuccess = (event) => {
      try {
        const db = event.target.result;
        if (!db.objectStoreNames.contains('usuario')) return;
        const transaction = db.transaction(['usuario'], 'readonly');
        const objectStore = transaction.objectStore('usuario');
        const cursorRequest = objectStore.openCursor();
        const storeData = {};
        cursorRequest.onsuccess = (ev) => {
          const cursor = ev.target.result;
          if (cursor) {
            storeData[cursor.key] = cursor.value;
            cursor.continue();
          } else {
            const doc = storeData['nrDoc'] || (storeData['usuario'] && storeData['usuario'].nrDoc);
            if (doc) saveNrDocIfFound(doc);
          }
        };
      } catch (e) {}
    };
  } catch (e) {}
}

function captureOidcInfo() {
  try {
    const storages = [localStorage, sessionStorage];
    storages.forEach(storage => {
      if (!storage) return;

      const directDoc = storage.getItem('nrDoc') || storage.getItem('cpf');
      if (directDoc) saveNrDocIfFound(directDoc);

      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key) continue;
        const val = storage.getItem(key);
        if (val && val.includes('refresh_token')) {
          try {
            const parsed = JSON.parse(val);
            const capture = {};
            if (parsed.refresh_token) capture.refreshToken = parsed.refresh_token;
            if (parsed.access_token && parsed.token_type) {
              capture.accessToken = `${parsed.token_type} ${parsed.access_token}`;
              const docFromAccess = extractDocFromJwt(parsed.access_token);
              if (docFromAccess) {
                const cleanDoc = String(docFromAccess).replace(/\D/g, '');
                if (cleanDoc.length >= 7 && cleanDoc.length <= 14) capture.nrDoc = cleanDoc;
              }
              const clientId = extractClientIdFromJwt(parsed.access_token);
              if (clientId) capture.clientId = clientId;
            }
            if (parsed.id_token) {
              const docFromId = extractDocFromJwt(parsed.id_token);
              if (docFromId && !capture.nrDoc) {
                const cleanDoc = String(docFromId).replace(/\D/g, '');
                if (cleanDoc.length >= 7 && cleanDoc.length <= 14) capture.nrDoc = cleanDoc;
              }
              const clientId = extractClientIdFromJwt(parsed.id_token);
              if (clientId && !capture.clientId) capture.clientId = clientId;
            }
            if (Object.keys(capture).length) queueCapture(capture);
            if (parsed.profile) {
              const profileDoc = parsed.profile.nrDoc || parsed.profile.cpf || parsed.profile.preferred_username || parsed.profile.sub;
              if (profileDoc) saveNrDocIfFound(profileDoc);
            }
          } catch (e) {
            // Ignora se não for JSON válido
          }
        }
      }
    });
  } catch (err) {
    console.warn('[EscolaRS Extensão] Erro ao tentar extrair dados OIDC do storage:', err);
  }
}

function captureAll() {
  captureOidcInfo();
  captureIndexedDbInfo();
}

// Executa a captura na inicialização e após breve intervalo (garante carregamento de IndexedDB)
captureAll();
setTimeout(captureAll, 1500);

// Ouve qualquer alteração feita no storage pelo front-end do portal
window.addEventListener('storage', captureAll);

// Recaptura ao voltar para a aba (pageshow cobre o retorno pelo
// histórico/bfcache; focus cobre a troca de aba): na primeira
// abertura, o professor pode logar, trocar de aba e voltar sem que
// haja nova navegação nem evento de storage.
window.addEventListener('pageshow', captureAll);
window.addEventListener('focus', captureAll);
