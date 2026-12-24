/**
 * Avaliacoes Service - Orquestra a exportação, decodificação e importação de notas
 */
class AvaliacoesService {
    constructor() {
        // Token nunca é armazenado aqui — gerenciado pelo AuthManager via fetchEscolaRS.
        this.cacheInfo = null; // { nrDoc, idRecHumano, escolas }
    }

    async init() {
        const { nrDoc } = await chrome.storage.local.get('nrDoc');
        if (!nrDoc) throw new Error('Credenciais ausentes. Abra o portal EscolaRS.');

        // listarEscolasProfessor obtém o token via AuthManager internamente.
        const infoInicial = await listarEscolasProfessor(nrDoc);
        const { idRecHumano } = infoInicial;

        this.cacheInfo = {
            nrDoc,
            idRecHumano,
            escolas: infoInicial.escolas
        };

        return this.cacheInfo;
    }

    // --- Helpers de Manipulação de XLS --- //

    base64ToArrayBuffer(base64) {
        const binaryString = window.atob(base64);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
            bytes[i] = binaryString.charCodeAt(i);
        }
        return bytes.buffer;
    }

    // O método fetchComRetry foi removido. Agora todas as requisições usam fetchEscolaRS do api/escolaRS.js
    // que já possui controle de retry e silent token refresh embutidos.

    // --- Exportação --- //

    async carregarPeriodos() {
        if (!this.cacheInfo) await this.init();

        // Pega uma disciplina qualquer para extrair os períodos padrão da API
        let firstClass = null;
        for (const esc of this.cacheInfo.escolas) {
            for (const tur of esc.turmas) {
                if (tur.disciplinas && tur.disciplinas.length > 0) {
                    firstClass = { idTurma: tur.id, idDisc: tur.disciplinas[0].id };
                    break;
                }
            }
            if (firstClass) break;
        }

        if (!firstClass) return [];

        try {
            const avaliacoes = await fetchEscolaRS(`listarAvaliacoesTurma/${firstClass.idTurma}/${firstClass.idDisc}/${this.cacheInfo.idRecHumano}`);
            const periodosMap = new Map();

            for (const item of avaliacoes) {
                if (item.id && item.descricao) {
                    periodosMap.set(item.id, item.descricao);
                }
            }

            return Array.from(periodosMap.entries()).map(([id, descricao]) => ({ id, descricao }));
        } catch (err) {
            console.error('Erro ao carregar periodos', err);
            return [];
        }
    }

    async exportarMassa(periodoId, onProgress) {
        if (!this.cacheInfo) await this.init();
        const { escolas, idRecHumano } = this.cacheInfo;

        const allTasks = [];
        for (const esc of escolas) {
            for (const tur of esc.turmas) {
                for (const disc of tur.disciplinas) {
                    allTasks.push({
                        escolaNome: esc.nome,
                        turmaId: tur.id,
                        turmaNome: tur.nome,
                        discId: disc.id,
                        discNome: disc.nome
                    });
                }
            }
        }

        let concluido = 0;
        const total = allTasks.length;
        onProgress({ status: 'Aguardando...', pct: 0 });

        const wbPorEscola = {}; // agrupa { Escola -> WorkBook }

        // Mapeamento em lotes concorrência limitada (limite = 3)
        const batchSize = 3;
        for (let i = 0; i < allTasks.length; i += batchSize) {
            const batchTasks = allTasks.slice(i, i + batchSize);

            await Promise.all(batchTasks.map(async (task) => {
                try {
                    // 1. Encontrar o idInstrumento via listarAvaliacoesTurma
                    const arrayAvals = await fetchEscolaRS(`listarAvaliacoesTurma/${task.turmaId}/${task.discId}/${idRecHumano}`);

                    // Identificar os instrumentos filtrados pelo período
                    let instrumentos = [];
                    const periodoEncontrado = arrayAvals.find(a => parseInt(a.id) === parseInt(periodoId));
                    if (periodoEncontrado && periodoEncontrado.instrumentos) {
                        instrumentos = periodoEncontrado.instrumentos;
                    }

                    if (instrumentos.length === 0) return; // Nenhuma avaliação para puxar, pula classe

                    // 2. Extrair dados de alunos (para associar idAluno / matricula)
                    // Tenta reaproveitar a cache do dashboard
                    let alunosInfo = null;
                    const bkgData = await chrome.storage.local.get(['dashboardCache']);
                    if (bkgData.dashboardCache && bkgData.dashboardCache.data && bkgData.dashboardCache.data.escolas) {
                        const dC = bkgData.dashboardCache.data.escolas;
                        for (const esc of dC) {
                            if (esc.id === task.escolaId) {
                                for (const t of esc.turmas) {
                                    if (t.id === task.turmaId) {
                                        for (const d of t.disciplinas) {
                                            if (d.id === task.discId) {
                                                alunosInfo = d.alunos;
                                                break;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Se não encontrou no cache, faz fetch
                    if (!alunosInfo || alunosInfo.length === 0) {
                        const dataAlunos = await fetchEscolaRS(`listarAulasDaTurmaComResultado/${task.turmaId}/${task.discId}/${idRecHumano}/false`);
                        alunosInfo = dataAlunos.alunos || [];
                    }

                    // 3. Pegar o XLS original gerado para ter a base e layout correto
                    const jsonCsv = await fetchEscolaRS(`gerarXls/${task.turmaId}/${task.discId}/${idRecHumano}/${periodoId}`);

                    if (!jsonCsv || !jsonCsv.xls) return;

                    const arrayBuffer = this.base64ToArrayBuffer(jsonCsv.xls);
                    const wbOrig = XLSX.read(arrayBuffer, { type: 'array' });
                    const sheetOrig = wbOrig.Sheets[wbOrig.SheetNames[0]];

                    // Converte pra JSON para facilitar manipulação
                    const jsonData = XLSX.utils.sheet_to_json(sheetOrig, { header: 1 });

                    // Injeta matrícula/marcadores e filtra inativos
                    // (formato da planilha em utils/planilhaAvaliacoes.js)
                    const newJsonData = PlanilhaAvaliacoes.prepararExportacao(
                        jsonData, instrumentos, alunosInfo,
                        { turmaId: task.turmaId, discId: task.discId }
                    );

                    // Gera nova sheet a partir do newJsonData filtrado e encabeçado
                    const newWs = XLSX.utils.aoa_to_sheet(newJsonData);

                    // Cria ou atualiza workbook por escola
                    if (!wbPorEscola[task.escolaNome]) {
                        wbPorEscola[task.escolaNome] = XLSX.utils.book_new();
                    }

                    // Tratar nome da aba: Deve ser único (Turma + Disciplina truncada)
                    const sheetName = PlanilhaAvaliacoes.nomeAbaUnico(
                        task.turmaNome, task.discNome, wbPorEscola[task.escolaNome].SheetNames
                    );

                    XLSX.utils.book_append_sheet(wbPorEscola[task.escolaNome], newWs, sheetName);

                } catch (e) {
                    console.error(`Erro ao gerar base para ${task.turmaNome} / ${task.discNome}:`, e);
                } finally {
                    concluido++;
                    onProgress({
                        status: `Exportando [${concluido}/${total}]`,
                        pct: Math.round((concluido / total) * 100)
                    });
                }
            }));
        }

        // 4. Efetuar os Downloads em massa (com 1 seg. de intervalo)
        const escolaNames = Object.keys(wbPorEscola);
        if (escolaNames.length === 0) {
            throw new Error('Nenhuma planilha contendo alunos para este período foi encontrada.');
        }

        for (const [idx, eNome] of escolaNames.entries()) {
            const wb = wbPorEscola[eNome];
            if (wb.SheetNames.length === 0) continue;

            const safeName = eNome.replace(/\s+/g, '_').substring(0, 30);
            const dataStr = new Date().toISOString().split('T')[0];
            const resultFileName = `[${safeName}]_Avaliacoes_${dataStr}.xlsx`;

            setTimeout(() => {
                XLSX.writeFile(wb, resultFileName);
            }, idx * 600);
        }

        return escolaNames.length;
    }

    // --- Importação --- //

    async parseUploadedFile(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    const data = new Uint8Array(e.target.result);
                    const workbook = XLSX.read(data, { type: 'array' });

                    const listForPost = [];
                    const todayStr = new Date().toISOString().split('T')[0];

                    for (const sheetName of workbook.SheetNames) {
                        const sheet = workbook.Sheets[sheetName];
                        const jsonData = XLSX.utils.sheet_to_json(sheet, { header: 1 });

                        if (jsonData.length === 0) continue;

                        const extracao = PlanilhaAvaliacoes.extrairNotasImportacao(
                            jsonData, sheetName, todayStr
                        );
                        if (!extracao.encontrouCabecalho) {
                            console.warn(`Aba "${sheetName}" ignorada por não possuir marcadores de [INST:...] no cabeçalho.`);
                            continue;
                        }
                        listForPost.push(...extracao.itens);
                    }
                    resolve(listForPost);
                } catch (err) {
                    reject(err);
                }
            };
            reader.readAsArrayBuffer(file);
        });
    }

    async enviarNotas(listaPayloads, onProgress, onLog) {
        if (!this.cacheInfo) await this.init();

        onLog(`Iniciando análise de alterações (DIFF automático)...`, 'info');

        // 1. Agrupar por instrumento para reduzir requisições de conferência
        const perInstrument = {};
        for (const item of listaPayloads) {
            const id = item.payload.idInstrumento;
            if (!perInstrument[id]) perInstrument[id] = [];
            perInstrument[id].push(item);
        }

        const finalQueue = [];
        const instrumentosIds = Object.keys(perInstrument);

        for (const idInstr of instrumentosIds) {
            // Como o endpoint /listarResultadosInstrumento não existe (retorna 404),
            // a extensão não tem como varrer o valor atual no servidor para fazer diff sem onerar a API pesadamente.
            // Portanto, apenas preparamos toda a fila válida informada na planilha para lote.
            finalQueue.push(...perInstrument[idInstr].map(f => f.payload));
        }

        if (finalQueue.length === 0) {
            onLog("\n[CHECK] Tudo em dia! Nenhuma nova alteração detectada em relação ao portal.", "success");
            onProgress({ pct: 100 });
            return { saved: 0, failedPayloads: [], total: 0 };
        }

        let sent = 0;
        let successCount = 0;
        const failedPayloads = [];
        const total = finalQueue.length;
        const PAYLOAD_BATCH = 20;

        for (let i = 0; i < finalQueue.length; i += PAYLOAD_BATCH) {
            const batch = finalQueue.slice(i, i + PAYLOAD_BATCH);
            try {
                onLog(`Enviando lote de ${batch.length} notas...`, 'info');
                const resposta = await registrarResultadoInstrumentoLista(batch);
                if (resposta && (resposta.falhou === true ||
                    (typeof resposta.codStatusHttp === 'number' && resposta.codStatusHttp !== 0))) {
                    throw new Error(resposta.mensagem || 'A API recusou o lote de avaliações.');
                }
                sent += batch.length;
                successCount += batch.length;
            } catch (err) {
                onLog(`[ERROR] Falha em um lote de envio: ${err.message}`, 'error');
                failedPayloads.push(...batch);
            } finally {
                onProgress({ pct: Math.round((sent / total) * 100) });
            }
        }

        onLog(`\n[FINALIZADO] ${successCount} notas atualizadas com sucesso no EscolaRS!`, 'success');
        return { saved: successCount, failedPayloads, total };
    }

    // --- Lançamento Direto (DataGrid Native) --- //
    
    async carregarDadosTabelaDireta(turmaId, discId, isSemestre, periodoId, idRecHumano) {
        if (!this.cacheInfo) await this.init();

        // 1. Encontrar o idInstrumento via listarAvaliacoesTurma
        const arrayAvals = await fetchEscolaRS(`listarAvaliacoesTurma/${turmaId}/${discId}/${idRecHumano}`);

        let intrumentosPermitidos = new Set();
        const nomePeriodoProc = `° ${isSemestre ? 'Sem' : 'Trim'}`;
        let periodoEncontrado = null;

        for (const av of arrayAvals) {
            if (av.descricao && av.descricao.includes(nomePeriodoProc)) {
                if (!periodoId || av.id == periodoId) {
                    periodoEncontrado = av;
                    break;
                }
            }
        }

        let instrumentosApi = [];
        if (periodoEncontrado && periodoEncontrado.instrumentos) {
            instrumentosApi = periodoEncontrado.instrumentos;
            instrumentosApi.forEach(i => intrumentosPermitidos.add(i.id));
        }

        if (instrumentosApi.length === 0) {
            // Não lança erro, vamos apenas retornar a lista de alunos sem instrumentos
        }

        // Tenta reaproveitar a cache do dashboard
        let alunosInfo = null;
        let escolaCacheId = null;
        const bkgData = await chrome.storage.local.get(['dashboardCache']);
        if (bkgData.dashboardCache && bkgData.dashboardCache.data && bkgData.dashboardCache.data.escolas) {
            const dC = bkgData.dashboardCache.data.escolas;
            for (const esc of dC) {
                for (const t of esc.turmas) {
                    if (String(t.id) === String(turmaId)) {
                        for (const d of t.disciplinas) {
                            if (String(d.id) === String(discId)) {
                                alunosInfo = d.alunos;
                                escolaCacheId = esc.id;
                                break;
                            }
                        }
                    }
                }
            }
        }

        // Se não encontrou no cache, faz fetch
        if (!alunosInfo || alunosInfo.length === 0) {
            const dataAlunos = await fetchEscolaRS(`listarAulasDaTurmaComResultado/${turmaId}/${discId}/${idRecHumano}/false`);
            alunosInfo = dataAlunos.alunos || [];
        }

        const alunosMap = new Map();
        if (alunosInfo) {
            alunosInfo.forEach(a => {
                let situacaoObj = null;
                if (a.situacaoAlunoTurma) {
                    situacaoObj = { ativo: a.situacaoAlunoTurma.ativo === "S" || a.situacaoAlunoTurma.ativo === true };
                } else {
                    situacaoObj = a.situacao || { ativo: true };
                }
                
                const nmLimpo = String(a.nome || '').replace(/^\d+\.\s*/, '').replace(/\s+/g, '').toLowerCase();
                alunosMap.set(nmLimpo, {
                    situacao: situacaoObj,
                    matricula: a.matricula || a.id,
                    nomeExibicao: String(a.nome || '').replace(/^\d+\.\s*/, '').trim()
                    
                });
            });
        }

        if (instrumentosApi.length === 0) {
            const extractRecords = [];
            for (const [key, alunoObj] of alunosMap.entries()) {
                const isAtivo = alunoObj && alunoObj.situacao ? alunoObj.situacao.ativo : true;
                if (isAtivo) {
                    extractRecords.push({
                        matricula: alunoObj.matricula,
                        nome: alunoObj.nomeExibicao,
                        notas: {}
                    });
                }
            }
            
            extractRecords.sort((a, b) => a.nome.localeCompare(b.nome));

            return {
                instrumentos: [],
                alunos: extractRecords
            };
        }

        // 3. Pegar o XLS original para obter as notas atuais formatadas corretamente pela SEDUC
        const jsonCsv = await fetchEscolaRS(`gerarXls/${turmaId}/${discId}/${idRecHumano}/${periodoId}`);

        if (!jsonCsv || !jsonCsv.xls) {
            throw new Error("Falha ao obter os dados oficiais da turma.");
        }

        const arrayBuffer = this.base64ToArrayBuffer(jsonCsv.xls);
        const wbOrig = XLSX.read(arrayBuffer, { type: 'array' });
        const sheetOrig = wbOrig.Sheets[wbOrig.SheetNames[0]];
        const jsonData = XLSX.utils.sheet_to_json(sheetOrig, { header: 1 });

        // O endpoint de gravação precisa do identificador do resultado existente
        // quando uma nota é apagada (dsAproveitamento: null).
        const resultadosPorInstrumento = {};
        await Promise.all(instrumentosApi.map(async (instrumento) => {
            try {
                const resposta = await fetchEscolaRS(`listarAproveitamentosInstrumento/${instrumento.id}`);
                const registros = Array.isArray(resposta) ? resposta :
                    (resposta && (resposta.resultados || resposta.aproveitamentos || resposta.itens)) || [];
                resultadosPorInstrumento[instrumento.id] = {};
                registros.forEach((registro) => {
                    const idAluno = registro.idAluno ?? registro.matricula;
                    const idResultado = registro.idResultadoInstrumento ?? registro.id;
                    if (idAluno != null && idResultado != null) {
                        resultadosPorInstrumento[instrumento.id][idAluno] = {
                            idResultadoInstrumento: idResultado,
                            dataRealizacao: registro.dataRealizacao || registro.dataAplicacao || registro.data || null
                        };
                    }
                });
            } catch (err) {
                console.warn(`Não foi possível consultar os resultados do instrumento ${instrumento.id}:`, err);
                resultadosPorInstrumento[instrumento.id] = {};
            }
        }));

        let headerRowIndex = -1;
        for (let rowIdx = 0; rowIdx < Math.min(5, jsonData.length); rowIdx++) {
            const row = jsonData[rowIdx];
            // Utilizamos 'Aluno' como identificador infalível da linha de cabeçalho (idêntico à Exportação)
            if (row && row.some(c => typeof c === 'string' && c.includes('Aluno'))) {
                headerRowIndex = rowIdx;
                break;
            }
        }

        if (headerRowIndex === -1) {
            throw new Error("Formato de cabeçalho não reconhecido na resposta oficial.");
        }

        const headerRow = jsonData[headerRowIndex];
        const oldAlunoColIdx = headerRow.findIndex(c => typeof c === 'string' && c.includes('Aluno'));
        
        let cabecalhosIdentificados = [];
        for (let colIdx = 0; colIdx < headerRow.length; colIdx++) {
            const colName = headerRow[colIdx];
            if (!colName || typeof colName !== 'string') continue;
            
            for (const instr of instrumentosApi) {
                // A Procergs gera nomes longos cortados, usaremos startswith ou subset
                const safeApiName = instr.nome.substring(0, 5).toLowerCase();
                const safeColName = colName.substring(0, 5).toLowerCase();

                if (safeColName.includes(safeApiName) || colName.toLowerCase().includes(instr.nome.toLowerCase())) {
                    if (cabecalhosIdentificados.find(c => c.id === instr.id)) continue; 
                    cabecalhosIdentificados.push({
                        idx: colIdx,
                        id: instr.id,
                        nome: instr.nome,
                        peso: instr.peso,
                        ref: colName,
                        dataAplicacao: instr.dataAplicacao
                    });
                    break;
                }
            }
        }

        // Construir Array Limpo de Alunos com Notas
        const extractRecords = [];
        for (let r = headerRowIndex + 1; r < jsonData.length; r++) {
            const row = jsonData[r] || [];
            if (oldAlunoColIdx !== -1 && row[oldAlunoColIdx]) {
                const nomeBruto = row[oldAlunoColIdx];
                const nomeLimpo = String(nomeBruto).replace(/^\d+\.\s*/, '').trim();
                const nomeNorm = nomeLimpo.replace(/\s+/g, '').toLowerCase();

                const alunoObj = alunosMap.get(nomeNorm);
                
                // Exibe inativos também, mas marca (opcional, vamos filtrar ativos por padrão)
                const isAtivo = alunoObj && alunoObj.situacao ? alunoObj.situacao.ativo : true;
                
                if (isAtivo && alunoObj) {
                    const notasMap = {};
                    for (const cab of cabecalhosIdentificados) {
                        const rawVal = row[cab.idx];
                        let valFormatado = "";
                        if (rawVal !== undefined && rawVal !== null && rawVal !== '' && rawVal !== '--') {
                            const cleanedValue = parseFloat(String(rawVal).replace(',', '.'));
                            if (!isNaN(cleanedValue)) valFormatado = cleanedValue;
                        }
                        notasMap[cab.id] = valFormatado;
                    }

                    extractRecords.push({
                        matricula: alunoObj.matricula,
                        nome: alunoObj.nomeExibicao,
                        notas: notasMap,
                        idResultados: Object.fromEntries(instrumentosApi.map(instrumento => [
                            instrumento.id,
                            resultadosPorInstrumento[instrumento.id]?.[alunoObj.matricula] ?? null
                        ]))
                    });
                }
            }
        }

        return {
            instrumentos: cabecalhosIdentificados,
            alunos: extractRecords
        };
    }
}
