/**
 * API Module — EscolaRS
 *
 * Responsável exclusivamente pelas chamadas HTTP à API do EscolaRS.
 * Autenticação é gerenciada pelo AuthManager (auth/authManager.js),
 * que deve ser carregado antes deste módulo.
 *
 * Nenhuma função pública recebe token como parâmetro — o token é
 * obtido de forma transparente via AuthManager.getValidToken().
 */

const API_BASE_URL = 'https://secweb.procergs.com.br/ise-escolars-professor/rest/professor';
const API_TIMEOUT = 30000; // 30 segundos
const MAX_RETRY_ATTEMPTS = 2;
const TOKEN_REFRESH_TIMEOUT = 60000; // Timeout de 60s do popup de login
const PORTAL_URL = 'https://professor.escola.rs.gov.br/';
const LOG_PREFIX = '[EscolaRS API]';

// ─── Helpers de Fetch ────────────────────────────────────────────────────────

function buildFetchOptions(token, options, signal) {
  const fetchOpts = {
    method: options.method || 'GET',
    headers: {
      'Authorization': token,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    signal,
  };
  if (options.body !== undefined) {
    fetchOpts.body = JSON.stringify(options.body);
  }
  return fetchOpts;
}

function isAuthError(status) {
  return status === 401 || status === 403;
}

function isAccessTokenExpired(token) {
  if (!token) return true;
  try {
    const parts = String(token).replace(/^Bearer\s+/i, '').split('.');
    if (parts.length < 2) return false;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64));
    return typeof payload.exp === 'number' && payload.exp * 1000 < Date.now() + 30000;
  } catch {
    return false;
  }
}

async function readErrorBody(response) {
  try { return await response.text(); } catch { return ''; }
}

// ─── Allowlist de Endpoints ──────────────────────────────────────────────────
//
// fetchEscolaRS só chama rotas relativas conhecidas da API do professor.
// URL absoluta, traversal (../), query/fragmento e qualquer rota fora da
// lista são rejeitados antes de obter token ou fazer a requisição, para
// que um endpoint montado com dados inesperados não vire uma chamada
// arbitrária com o Bearer do professor.
const ALLOWED_ENDPOINT_PATTERNS = [
  /^listarEscolasDoProfessorEChamadas\/\d+$/,
  /^listarAulasDaTurmaComResultado\/[^/]+\/[^/]+\/[^/]+\/false$/,
  /^chamada$/,
  /^buscarFotoDoAluno\/[^/]+\/[^/]+$/,
  /^listarAvaliacoesTurma\/[^/]+\/[^/]+\/[^/]+$/,
  /^registrarResultadoInstrumentoLista$/,
  /^gravarResultadoPeriodoEmLista\/turma\/[^/]+\/disciplina\/[^/]+\/rh\/[^/]+\/periodo\/[^/]+$/,
  /^gerarXls\/[^/]+\/[^/]+\/[^/]+\/[^/]+$/,
  /^listarAproveitamentosInstrumento\/[^/]+$/,
  /^v2\/calcularAproveitamentos\/professor\/[^/]+\/turma\/[^/]+\/disciplina\/[^/]+\/periodo\/[^/]+\/area\/false$/,
  /^v2\/listaPeriodosTurma\/[^/]+\/[^/]+\/[^/]+$/,
  /^gerarDiarios\/[^/]+\/[^/]+\/[^/]+\/[^/]+\/(?:true|false)\/(?:true|false)\/(?:true|false)$/,
];

function isAllowedEscolaRsEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || !endpoint) return false;
  // Sem esquema, sem barra inicial, sem query/fragmento e sem segmentos
  // vazios, "." ou ".." (inclusive codificados).
  if (/^[a-z][a-z0-9+.-]*:/i.test(endpoint)) return false;
  if (endpoint.startsWith('/') || endpoint.includes('\\')) return false;
  if (/[?#\s]/.test(endpoint)) return false;
  if (/%2f|%5c|%2e/i.test(endpoint)) return false;
  const segments = endpoint.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) return false;
  return ALLOWED_ENDPOINT_PATTERNS.some((pattern) => pattern.test(endpoint));
}

// ─── Core Fetch ──────────────────────────────────────────────────────────────

/**
 * Ponto central de todas as chamadas à API do EscolaRS.
 * Obtém o token via AuthManager, aplica timeout e faz retry automático em 401/403.
 *
 * @param {string} endpoint - Endpoint relativo (sem a base URL).
 * @param {Object} [options={}] - Opções de fetch: method, body.
 * @param {number} [timeout=API_TIMEOUT]
 * @returns {Promise<Object>} Resposta JSON da API.
 */
async function fetchEscolaRS(endpoint, options = {}, timeout = API_TIMEOUT) {
  if (!isAllowedEscolaRsEndpoint(endpoint)) {
    throw new Error(`Endpoint não permitido: ${endpoint}`);
  }
  const url = `${API_BASE_URL}/${endpoint}`;

  for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
    // Sempre obtém o token mais atualizado do AuthManager no início de cada tentativa.
    const token = await AuthManager.getValidToken();

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    let response;
    try {
      response = await fetch(url, buildFetchOptions(token, options, controller.signal));
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error(`Timeout na requisição (${timeout}ms) para: ${endpoint}`);
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }

    if (response.ok) {
      // Algumas rotas podem confirmar a operação sem corpo (HTTP 204).
      if (response.status === 204) return null;
      return response.json();
    }

    // Na primeira tentativa com erro de auth, delega a recuperação ao AuthManager.
    if (isAuthError(response.status) && attempt === 1) {
      const newToken = await AuthManager.handleAuthFailure(token);
      if (newToken) continue; // Segunda tentativa usará o token renovado via getValidToken()
    }

    const errorBody = await readErrorBody(response);
    throw new Error(`Erro na API (${response.status}: ${response.statusText}). Detalhes: ${errorBody}`);
  }
}

// ─── Renovação de Token (exclusivo do Service Worker) ───────────────────────
//
// Estas funções são chamadas pelo AuthManager quando está no contexto SW.
// Não fazem sentido em contexto de página (chrome.windows não está disponível
// de forma previsível em páginas da extensão).

/**
 * Usa o refresh_token via POST à SOE para obter um novo access_token silenciosamente.
 * @param {string} refreshToken
 * @returns {Promise<string|null>}
 */
async function executeBackgroundTokenRefresh(refreshToken) {
  try {
    const escolaRsToken = await AuthStorage.getAccessToken();
    const token = String(escolaRsToken || '').replace(/^Bearer\s+/i, '');
    const tokenPayload = token.split('.')[1];
    let clientId = await AuthStorage.getClientId();

    // Migra instalações existentes: o access token emitido pelo portal inclui
    // o client_id na claim aud (string ou array, conforme o formato do JWT).
    if (!clientId && tokenPayload) {
      try {
        const payload = JSON.parse(atob(tokenPayload.replace(/-/g, '+').replace(/_/g, '/')));
        clientId = typeof payload.aud === 'string'
          ? payload.aud
          : Array.isArray(payload.aud) ? payload.aud[0] : null;
      } catch {
        // O erro abaixo informa que não há client_id disponível sem expor tokens.
      }
    }
    if (!clientId) throw new Error('client_id não encontrado nos dados de autenticação. Faça login novamente no portal.');

    const url = 'https://www.soe.rs.gov.br/soeauth/connect/token';
    const body = new URLSearchParams({
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
      client_id: clientId,
    });

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!res.ok) throw new Error(`SOE retornou ${res.status}`);

    const data = await res.json();
    if (data.access_token && data.token_type) {
      const novoToken = `${data.token_type} ${data.access_token}`;
      await AuthStorage.setAccessToken(novoToken);
      if (clientId) await AuthStorage.setClientId(clientId);
      if (data.refresh_token) await AuthStorage.setRefreshToken(data.refresh_token);
      if (typeof AuthManager !== 'undefined' && AuthManager.update) {
        AuthManager.update(novoToken);
      }
      return novoToken;
    }
    return null;
  } catch (err) {
    console.error(`${LOG_PREFIX} executeBackgroundTokenRefresh falhou:`, err);
    return null;
  }
}

/**
 * Tenta renovar o token silenciosamente.
 * Estratégia: POST com refresh_token → fallback para popup de login.
 * Chamada pelo AuthManager quando está no contexto Service Worker.
 *
 * @param {string|null} staleToken - Token expirado (para comparação).
 * @returns {Promise<string>} Novo token.
 */
async function trySilentTokenRefresh(staleToken = null) {
  let windowId = null;
  let storageListener = null;
  let windowRemovedListener = null;
  let timeoutId = null;

  const cleanup = () => {
    if (storageListener) chrome.storage.onChanged.removeListener(storageListener);
    if (windowRemovedListener) chrome.windows.onRemoved.removeListener(windowRemovedListener);
    if (timeoutId) clearTimeout(timeoutId);
    if (windowId) {
      const idToClose = windowId;
      windowId = null;
      chrome.windows.remove(idToClose).catch(() => {});
    }
  };

  try {
    // 1. Verifica se já existe token mais novo na sessão (outra requisição pode ter renovado).
    const stored = await AuthStorage.getAccessToken();
    // Um token diferente também pode estar vencido; só reutilize um token válido.
    if (stored && stored !== staleToken && !isAccessTokenExpired(stored)) return stored;

    // 2. Tenta POST com o refresh_token (mais rápido e silencioso).
    // getRefreshToken descriptografa o registro guardado e aplica a
    // expiração máxima; sem registro válido, cai para o popup de login.
    const refreshToken = await AuthStorage.getRefreshToken();
    if (refreshToken) {
      console.log(`${LOG_PREFIX} Tentando renovação via POST (refresh_token)...`);
      const newToken = await executeBackgroundTokenRefresh(refreshToken);
      if (newToken) {
        console.log(`${LOG_PREFIX} Renovação via POST bem-sucedida.`);
        return newToken;
      }
    }

    // 3. Fallback: abre popup de login e aguarda o token (e nrDoc) aparecerem no storage.
    console.log(`${LOG_PREFIX} Fallback para popup de login...`);
    return await new Promise((resolve, reject) => {
      let resolved = false;

      const finishSuccess = (token) => {
        if (resolved) return;
        resolved = true;
        if (typeof AuthManager !== 'undefined' && AuthManager.update) {
          AuthManager.update(token);
        }
        cleanup();
        resolve(token);
      };

      storageListener = async (changes, namespace) => {
        const tokenChanged = namespace === 'session' && changes.escolaRsToken?.newValue;
        const documentChanged = namespace === 'local' && changes.nrDoc?.newValue;
        if (!tokenChanged && !documentChanged) return;

        {
          const curToken = await AuthStorage.getAccessToken();
          const curDoc = await AuthStorage.getDocumentNumber();
          // Só conclui com token novo E documento: concluir só com o
          // token era a corrida da primeira abertura, em que o
          // dashboard abria sem nrDoc e a autenticação falhava. Se o
          // documento ainda não chegou, segue aguardando a próxima
          // mudança no storage (ou o timeout/ fechamento do popup).
          if (curToken && curToken !== staleToken && curDoc) {
            finishSuccess(curToken);
          }
        }
      };

      chrome.storage.onChanged.addListener(storageListener);

      windowRemovedListener = (removedWinId) => {
        if (removedWinId === windowId) {
          windowId = null;
          cleanup();
          if (!resolved) {
            reject(new Error('Janela de login fechada pelo usuário.'));
          }
        }
      };
      chrome.windows.onRemoved.addListener(windowRemovedListener);

      timeoutId = setTimeout(() => {
        cleanup();
        if (!resolved) {
          reject(new Error('Timeout na renovação do token via popup.'));
        }
      }, TOKEN_REFRESH_TIMEOUT);

      chrome.windows.create(
        { url: PORTAL_URL, state: 'normal', width: 450, height: 650, focused: true, type: 'popup' },
        (win) => {
          if (chrome.runtime.lastError) {
            cleanup();
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            windowId = win.id;
          }
        }
      );
    });
  } catch (err) {
    cleanup();
    throw err;
  }
}

// ─── Funções Públicas da API ─────────────────────────────────────────────────
//
// Nenhuma função recebe ou manipula token. A autenticação é completamente
// transparente — gerenciada por fetchEscolaRS + AuthManager.

async function listarEscolasProfessor(nrDoc) {
  return fetchEscolaRS(`listarEscolasDoProfessorEChamadas/${nrDoc}`);
}

async function listarResultadosTurma(turmaId, discId, idRecHumano) {
  return fetchEscolaRS(`listarAulasDaTurmaComResultado/${turmaId}/${discId}/${idRecHumano}/false`);
}

async function registrarChamadaAula(turmaId, discId, data, idRecHumano, payload) {
  return fetchEscolaRS(`chamada`, { method: 'POST', body: payload });
}

async function buscarFotoDoAluno(matricula, idTurma) {
  return fetchEscolaRS(`buscarFotoDoAluno/${matricula}/${idTurma}`);
}

async function listarAvaliacoesTurma(turmaId, discId, profId) {
  return fetchEscolaRS(`listarAvaliacoesTurma/${turmaId}/${discId}/${profId}`);
}

async function registrarResultadoInstrumentoLista(payload) {
  return fetchEscolaRS(`registrarResultadoInstrumentoLista`, { method: 'POST', body: payload });
}

/**
 * Grava o resultado/aproveitamento de período dos alunos em lote.
 *
 * Formato esperado de cada item:
 * {
 *   idAluno: number,
 *   idTurma: number,
 *   idDisciplina: number,
 *   idProfessor: number,
 *   idPeriodo: number,
 *   idArea?: number,
 *   aproveitamento: string, // ex: "6.0"
 *   tpExpRes: string,       // ex: "N"
 *   area: boolean           // ex: false
 * }
 *
 * @param {Array<Object>|Object} payload - Lista de resultados ou objeto único; todos os itens devem compartilhar turma, disciplina, professor e período
 * @returns {Promise<Object>} Resposta da API
 */
async function gravarResultadoPeriodoEmLista(payload) {
  const body = Array.isArray(payload) ? payload : [payload];
  const primeiro = body[0];
  if (!primeiro || ['idTurma', 'idDisciplina', 'idProfessor', 'idPeriodo'].some(campo => primeiro[campo] == null)) {
    throw new Error('Não foi possível salvar os resultados: faltam os identificadores de turma, disciplina, professor ou período.');
  }

  const mesmaRota = body.every(item =>
    String(item.idTurma) === String(primeiro.idTurma) &&
    String(item.idDisciplina) === String(primeiro.idDisciplina) &&
    String(item.idProfessor) === String(primeiro.idProfessor) &&
    String(item.idPeriodo) === String(primeiro.idPeriodo)
  );
  if (!mesmaRota) {
    throw new Error('Os resultados precisam pertencer à mesma turma, disciplina, professor e período.');
  }

  const endpoint = `gravarResultadoPeriodoEmLista/turma/${encodeURIComponent(primeiro.idTurma)}` +
    `/disciplina/${encodeURIComponent(primeiro.idDisciplina)}` +
    `/rh/${encodeURIComponent(primeiro.idProfessor)}` +
    `/periodo/${encodeURIComponent(primeiro.idPeriodo)}`;
  const agora = new Date();
  const dataApp = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')} ${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}:${String(agora.getSeconds()).padStart(2, '0')}`;
  return fetchEscolaRS(endpoint, {
    method: 'POST',
    body,
    headers: { 'date-app': dataApp }
  });
}

// ─── Diário de Classe ────────────────────────────────────────────────────────
//
// Mesmas rotas da tela "Diário de Classe" do portal. A montagem/validação
// dos endpoints fica em utils/diarioClasse.js (DiarioClasse), que a página
// de chamada carrega antes deste módulo; as funções abaixo só são chamadas
// de lá. O portal envia o header Date-App nessas rotas, além do Bearer e
// do Content-Type JSON que fetchEscolaRS já aplica.

async function listarPeriodosTurmaDiario(turmaId, discId, idRecHumano) {
  const endpoint = DiarioClasse.montarEndpointPeriodos(turmaId, discId, idRecHumano);
  return fetchEscolaRS(endpoint, {
    headers: { 'Date-App': DiarioClasse.formatarDataApp() },
  });
}

/**
 * Gera o PDF do diário de classe de uma turma/disciplina/período.
 *
 * @param {Object} opcoes - { turmaId, disciplinaId, idRecHumano,
 *   idPeriodoAval, chamada, registros, aproveitamentos } — os três últimos
 *   são booleanos das seções incluídas no diário.
 * @returns {Promise<Object>} { falhou, mensagem, pdf } com pdf em base64.
 */
async function gerarDiarioClasse(opcoes) {
  const endpoint = DiarioClasse.montarEndpointGerar(opcoes);
  // A geração do PDF pode demorar mais que uma chamada comum.
  return fetchEscolaRS(endpoint, {
    headers: { 'Date-App': DiarioClasse.formatarDataApp() },
  }, 120000);
}
