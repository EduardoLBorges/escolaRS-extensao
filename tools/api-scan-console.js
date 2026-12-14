/*
 * Scanner somente leitura para o portal EscolaRS.
 * Uso: Chrome DevTools > Sources > Snippets > criar snippet, colar este arquivo,
 * selecionar o frame de professor.escola.rs.gov.br e executar com a sessão logada.
 *
 * O scanner faz somente GET. Ele não imprime token, caminho com IDs, nem valores
 * de resposta. Não gera arquivo nem relatório consolidado; mostra apenas status.
 */
(async () => {
  'use strict';

  const API_BASE = 'https://secweb.procergs.com.br/ise-escolars-professor/rest/professor';
  const MAX_CLASS_DISCIPLINES = 1;
  const MAX_PERIODS = 1;
  const MAX_SCAN_MS = 45000;
  const scanStartedAt = Date.now();

  function decodeJwtPayload(token) {
    try {
      const jwt = String(token).replace(/^Bearer\s+/i, '').split('.');
      if (jwt.length < 2) return null;
      const base64 = jwt[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(decodeURIComponent(Array.from(atob(base64), c =>
        `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`
      ).join('')));
    } catch {
      return null;
    }
  }

  function findCredentials() {
    const stores = [window.localStorage, window.sessionStorage];
    let foundToken = null;
    let foundDoc = null;

    for (const storage of stores) {
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        const value = storage.getItem(key) || '';
        let parsed;
        try { parsed = JSON.parse(value); } catch { parsed = null; }

        if (!foundToken && parsed && typeof parsed === 'object') {
          const access = parsed.access_token || parsed.accessToken;
          if (access) {
            const scheme = parsed.token_type || parsed.tokenType || 'Bearer';
            foundToken = /^Bearer\s/i.test(access) ? access : `${scheme} ${access}`;
            const profile = parsed.profile || parsed.user || {};
            foundDoc = profile.nrDoc || profile.cpf || profile.preferred_username ||
              parsed.nrDoc || parsed.cpf || null;
          }
        }

        if (!foundDoc && /^(nrdoc|cpf)$/i.test(key)) foundDoc = value;
        if (!foundDoc && parsed && typeof parsed === 'object') {
          const profile = parsed.profile || parsed.user || parsed;
          foundDoc = profile.nrDoc || profile.cpf || profile.preferred_username || null;
        }
      }
    }

    if (foundToken) {
      const claims = decodeJwtPayload(foundToken);
      foundDoc = foundDoc || claims?.nrDoc || claims?.cpf || claims?.documento ||
        claims?.preferred_username || null;
    }

    if (!foundToken) throw new Error('Token não encontrado no localStorage/sessionStorage. Confirme que o login terminou e tente novamente.');
    if (!foundDoc) {
      foundDoc = window.prompt('Documento do professor (usado apenas nesta aba; não será exibido no relatório):');
    }
    foundDoc = String(foundDoc || '').replace(/\D/g, '');
    if (!foundDoc) throw new Error('Documento não encontrado. O scanner foi cancelado.');
    return { token: foundToken, nrDoc: foundDoc };
  }

  async function get(route, routeTemplate, token) {
    const remainingMs = MAX_SCAN_MS - (Date.now() - scanStartedAt);
    if (remainingMs <= 0) {
      console.warn(`Scanner EscolaRS: limite de tempo atingido; ${routeTemplate} não consultada`);
      return { ok: false, body: undefined };
    }
    console.info(`Scanner EscolaRS: consultando ${routeTemplate}`);
    const date = new Date();
    const pad = value => String(value).padStart(2, '0');
    const dateApp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    const controller = new AbortController();
    const timeoutMs = Math.min(10000, remainingMs);
    let timeoutId;
    try {
      const request = fetch(`${API_BASE}/${route}`, {
        method: 'GET',
        headers: {
          Authorization: token,
          Accept: 'application/json, text/plain, */*',
          'Content-Type': 'application/json',
          'Date-App': dateApp,
        },
        credentials: 'omit',
        cache: 'no-store',
        signal: controller.signal,
      });
      const timeout = new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
          controller.abort();
          reject(Object.assign(new Error('request timeout'), { name: 'AbortError' }));
        }, timeoutMs);
      });
      const response = await Promise.race([request, timeout]);
      let body;
      try { body = await response.json(); } catch { body = undefined; }
      console.info(`Scanner EscolaRS: ${routeTemplate} → HTTP ${response.status}`);
      return { ok: response.ok, body };
    } catch (error) {
      const status = error?.name === 'AbortError' ? 'TIMEOUT' : 'FETCH/CORS error';
      console.warn(`Scanner EscolaRS: ${routeTemplate} → ${status}`);
      return { ok: false, body: undefined };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  function findClassDisciplinePairs(root) {
    const pairs = [];
    const seen = new WeakSet();
    let idRecHumano = null;
    const visit = (value, depth = 0) => {
      if (!value || typeof value !== 'object' || depth > 12 || seen.has(value)) return;
      seen.add(value);
      if (!idRecHumano && value.idRecHumano != null) idRecHumano = value.idRecHumano;
      if (Array.isArray(value.turmas)) {
        for (const turma of value.turmas) {
          if (!turma || turma.id == null || !Array.isArray(turma.disciplinas)) continue;
          for (const disciplina of turma.disciplinas) {
            if (disciplina?.id != null) pairs.push({ turmaId: turma.id, discId: disciplina.id });
          }
        }
      }
      for (const child of Array.isArray(value) ? value : Object.values(value)) visit(child, depth + 1);
    };
    visit(root);
    return { idRecHumano, pairs };
  }

  function extractPeriods(...roots) {
    const found = [];
    const seen = new WeakSet();
    const visit = (value, depth = 0) => {
      if (!value || typeof value !== 'object' || depth > 10 || seen.has(value)) return;
      seen.add(value);
      if (Array.isArray(value)) {
        for (const item of value) visit(item, depth + 1);
        return;
      }
      if (value.id != null && typeof value.id !== 'object' &&
          (value.descricao != null || value.dataInicio != null || value.dataFim != null)) {
        found.push(value.id);
      }
      for (const child of Object.values(value)) visit(child, depth + 1);
    };
    roots.forEach(root => visit(root));
    return [...new Set(found)].slice(0, MAX_PERIODS);
  }

  try {
    console.info('Scanner EscolaRS: lendo sessão do portal e preparando consultas GET.');
    const { token, nrDoc } = findCredentials();
    console.info('Scanner EscolaRS: iniciando consultas GET; token e valores de resposta não serão exibidos.');

    const schools = await get(
      `listarEscolasDoProfessorEChamadas/${encodeURIComponent(nrDoc)}`,
      'GET /listarEscolasDoProfessorEChamadas/{nrDoc}', token
    );

    await get(
      `notificacoes/${encodeURIComponent(nrDoc)}`,
      'GET /notificacoes/{nrDoc}', token
    );

    if (schools.ok) {
      const { idRecHumano, pairs } = findClassDisciplinePairs(schools.body);
      const selectedPairs = pairs.slice(0, MAX_CLASS_DISCIPLINES);
      if (idRecHumano != null && selectedPairs.length) {
        let periodRoutesAttempted = false;
        for (const pair of selectedPairs) {
          const classPath = `listarAulasDaTurmaComResultado/${encodeURIComponent(pair.turmaId)}/${encodeURIComponent(pair.discId)}/${encodeURIComponent(idRecHumano)}/false`;
          const evalPath = `listarAvaliacoesTurma/${encodeURIComponent(pair.turmaId)}/${encodeURIComponent(pair.discId)}/${encodeURIComponent(idRecHumano)}`;
          const [classResult, evalResult] = await Promise.all([
            get(classPath, 'GET /listarAulasDaTurmaComResultado/{turmaId}/{discId}/{idRecHumano}/false', token),
            get(evalPath, 'GET /listarAvaliacoesTurma/{turmaId}/{discId}/{idRecHumano}', token),
          ]);

          if (!periodRoutesAttempted) {
            const periods = extractPeriods(classResult.body, evalResult.body);
            periodRoutesAttempted = true;
            for (const periodId of periods) {
              const xlsPath = `gerarXls/${encodeURIComponent(pair.turmaId)}/${encodeURIComponent(pair.discId)}/${encodeURIComponent(idRecHumano)}/${encodeURIComponent(periodId)}`;
              await get(xlsPath, 'GET /gerarXls/{turmaId}/{discId}/{idRecHumano}/{periodoId}', token);
              const calcPath = `v2/calcularAproveitamentos/professor/${encodeURIComponent(idRecHumano)}/turma/${encodeURIComponent(pair.turmaId)}/disciplina/${encodeURIComponent(pair.discId)}/periodo/${encodeURIComponent(periodId)}/area/false`;
              await get(calcPath, 'GET /v2/calcularAproveitamentos/professor/{idRecHumano}/turma/{turmaId}/disciplina/{discId}/periodo/{periodoId}/area/false', token);
            }
          }
        }
      } else {
        console.warn('Scanner EscolaRS: não encontrou combinações turma/disciplina na resposta de escolas; nenhuma outra rota foi consultada.');
      }
    }

    console.info(`Scanner concluído em ${Math.ceil((Date.now() - scanStartedAt) / 1000)} s. Nenhum relatório foi gerado.`);
    console.info('Foram feitas somente chamadas GET; nenhuma operação de escrita foi executada.');
  } catch (error) {
    console.error(`Scanner não executado: ${error.message}`);
  }
})();
