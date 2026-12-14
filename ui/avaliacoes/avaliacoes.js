/**
 * avaliacoes.js - Controlador da UI de Avaliações (Multi-Tab)
 */

const service = new AvaliacoesService();

class TabController {
    constructor(id, viewEl, btnEl) {
        this.id = id;
        this.viewEl = viewEl;
        this.btnEl = btnEl;
        this.statePayloads = {};

        this.cardsView = viewEl.querySelector('.cards-view-container');
        this.cardsGrid = viewEl.querySelector('.cards-grid-container');
        this.cardsLoading = viewEl.querySelector('.cards-loading');
        this.btnExpandAll = viewEl.querySelector('.btn-expand-all');
        this.btnCollapseAll = viewEl.querySelector('.btn-collapse-all');
        
        this.gridHeader = viewEl.querySelector('.grid-header');
        this.gridTitle = viewEl.querySelector('.grid-title');
        this.gridSubtitle = viewEl.querySelector('.grid-subtitle');
        this.btnVoltarCards = viewEl.querySelector('.btn-voltar-cards');
        
        this.gridContainer = viewEl.querySelector('.grid-container-wrapper');
        this.headRow = viewEl.querySelector('.tb-notas-head-row');
        this.bodyRow = viewEl.querySelector('.tb-notas-body');
        
        this.footerAcoes = viewEl.querySelector('.footer-acoes');
        this.txtModifs = viewEl.querySelector('.txt-modificacoes');
        this.btnPreencherZeros = viewEl.querySelector('.btn-preencher-zeros');
        this.btnSalvar = viewEl.querySelector('.btn-salvar-direto');

        this.initCardsEvents();
        setTimeout(() => this.renderizarCardsTurmas(), 200);
    }

    initCardsEvents() {
        this.btnVoltarCards.addEventListener('click', () => {
            this.gridContainer.classList.add('hidden');
            this.footerAcoes.classList.add('hidden');
            this.gridHeader.classList.add('hidden');
            this.cardsView.classList.remove('hidden');
            
            const span = this.btnEl.querySelector('span');
            if(span) span.textContent = 'Nova aba';
        });
        
        this.bodyRow.addEventListener('keydown', (e) => this.navegarComSetas(e));
        this.btnPreencherZeros.addEventListener('click', () => this.preencherVaziosComZero());
        this.btnSalvar.addEventListener('click', () => this.salvarDadosLote());
        this.btnExpandAll.addEventListener('click', () => this.setAllCardsExpanded(true));
        this.btnCollapseAll.addEventListener('click', () => this.setAllCardsExpanded(false));
    }

    setCardExpanded(card, expanded) {
        const instruments = card.querySelector('.turma-card-instruments');
        const toggle = card.querySelector('.turma-card-toggle');
        instruments.hidden = !expanded;
        toggle.setAttribute('aria-expanded', String(expanded));
        toggle.setAttribute('aria-label', expanded ? 'Recolher instrumentos' : 'Expandir instrumentos');
        toggle.title = expanded ? 'Recolher instrumentos' : 'Expandir instrumentos';
    }

    setAllCardsExpanded(expanded) {
        this.cardsGrid.querySelectorAll('.turma-card').forEach(card => this.setCardExpanded(card, expanded));
    }

    preencherVaziosComZero() {
        let count = 0;
        const inputs = this.bodyRow.querySelectorAll('.grade-input');
        inputs.forEach(inp => {
            if (inp.value.trim() === '') {
                inp.value = '0';
                this.registrarMudanca(inp);
                count++;
            }
        });
        
        if (count > 0) {
            window.showToast(`${count} lacunas preenchidas com nota 0.`, 'info');
        } else {
            window.showToast(`Nenhuma lacuna vazia encontrada nesta tabela.`, 'info');
        }
    }

    async renderizarCardsTurmas() {
        this.cardsGrid.innerHTML = '';
        if (!window.cacheDashboard || window.cacheDashboard.length === 0) {
            this.cardsGrid.innerHTML = '<div style="grid-column: 1/-1; padding: 20px; text-align: center; color: var(--text-muted);">Nenhuma turma encontrada no cache. Abra o Dashboard primeiro.</div>';
            return;
        }

        const cardsToFetch = [];

        window.cacheDashboard.forEach(esc => {
            const section = document.createElement('div');
            section.className = 'escola-section';
            
            const title = document.createElement('h3');
            title.style.cssText = 'margin-bottom: 15px; font-size: 1.1rem; color: var(--text-muted); border-bottom: 1px solid var(--border); padding-bottom: 8px; font-weight: 600;';
            title.textContent = esc.nome;
            section.appendChild(title);

            const grid = document.createElement('div');
            grid.style.cssText = 'display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 15px;';

            let disciplinasList = [];
            
            if (esc.turmas) {
                esc.turmas.forEach(tur => {
                    if (tur.disciplinas) {
                        tur.disciplinas.forEach(disc => {
                            disciplinasList.push({ tur, disc });
                        });
                    }
                });
            }

            // Ordenar em ordem alfanumérica pelo nome (ex: "71 - Matemática")
            disciplinasList.sort((a, b) => {
                const nameA = `${a.tur.nome} - ${a.disc.disciplina || a.disc.nome}`;
                const nameB = `${b.tur.nome} - ${b.disc.disciplina || b.disc.nome}`;
                return nameA.localeCompare(nameB, undefined, { numeric: true, sensitivity: 'base' });
            });

            disciplinasList.forEach(item => {
                const tur = item.tur;
                const disc = item.disc;
                const cardTitle = `${tur.nome} - ${disc.disciplina || disc.nome}`;

                const card = document.createElement('div');
                card.className = 'turma-card';
                const header = document.createElement('div');
                header.className = 'turma-card-header';

                const openButton = document.createElement('button');
                openButton.className = 'turma-card-open';
                openButton.type = 'button';
                openButton.title = `Abrir ${cardTitle}`;
                const title = document.createElement('span');
                title.className = 'turma-card-title';
                title.textContent = cardTitle;
                openButton.appendChild(title);
                openButton.addEventListener('click', () => this.carregarTabela(esc, tur, disc));

                const instrumentsId = `turma-instruments-${this.id}-${cardsToFetch.length}`;
                const toggleButton = document.createElement('button');
                toggleButton.className = 'turma-card-toggle';
                toggleButton.type = 'button';
                toggleButton.setAttribute('aria-expanded', 'false');
                toggleButton.setAttribute('aria-controls', instrumentsId);
                toggleButton.setAttribute('aria-label', 'Expandir instrumentos');
                toggleButton.title = 'Expandir instrumentos';
                toggleButton.innerHTML = '<i data-lucide="chevron-down"></i>';
                toggleButton.addEventListener('click', () => {
                    this.setCardExpanded(card, toggleButton.getAttribute('aria-expanded') !== 'true');
                });

                const instruments = document.createElement('div');
                instruments.className = 'turma-card-instruments';
                instruments.id = instrumentsId;
                instruments.hidden = true;
                const loadingTag = document.createElement('span');
                loadingTag.className = 'instrument-loading-tag';
                loadingTag.textContent = 'Carregando instrumentos...';
                instruments.appendChild(loadingTag);

                header.append(openButton, toggleButton);
                card.append(header, instruments);
                grid.appendChild(card);

                cardsToFetch.push({
                    cardEl: card,
                    turmaId: tur.id,
                    discId: disc.id,
                    idRecHumano: service.cacheInfo.idRecHumano
                });
            });

            if (disciplinasList.length > 0) {
                section.appendChild(grid);
                this.cardsGrid.appendChild(section);
            }
        });

        // Fetch instruments in background (batched)
        this.carregarInstrumentosNosCards(cardsToFetch);
        if (window.lucide) window.lucide.createIcons();
    }

    async carregarInstrumentosNosCards(cardsData) {
        if (!cardsData || cardsData.length === 0) return;
        this.cardsLoading.classList.remove('hidden');
        
        const batchSize = 3;
        for (let i = 0; i < cardsData.length; i += batchSize) {
            const batch = cardsData.slice(i, i + batchSize);
            
            await Promise.all(batch.map(async (data) => {
                try {
                    // Usando o client oficial da API que faz silent refresh e tratamentos de 401
                    const arrayAvals = await fetchEscolaRS(`listarAvaliacoesTurma/${data.turmaId}/${data.discId}/${data.idRecHumano}`);
                    
                    // Group instruments by period
                    const periodosGrouped = {};
                    if (Array.isArray(arrayAvals)) {
                        arrayAvals.forEach(per => {
                            if (per.instrumentos && Array.isArray(per.instrumentos) && per.instrumentos.length > 0) {
                                const perNome = per.descricao || 'Outros';
                                if (!periodosGrouped[perNome]) {
                                    periodosGrouped[perNome] = [];
                                }
                                periodosGrouped[perNome].push(...per.instrumentos);
                            }
                        });
                    }

                    const container = data.cardEl.querySelector('.turma-card-instruments');
                    container.innerHTML = '';

                    const periodKeys = Object.keys(periodosGrouped);
                    if (periodKeys.length === 0) {
                        container.innerHTML = '<span class="instrument-tag" style="background:#fef2f2; color:#991b1b;">Sem instrumentos cadastrados</span>';
                    } else {
                        periodKeys.forEach((pNome, idx) => {
                            const groupEl = document.createElement('div');
                            groupEl.className = 'period-group';
                            if (idx > 0) {
                                groupEl.classList.add('period-separator');
                            }
                            
                            const titleEl = document.createElement('div');
                            titleEl.className = 'period-label';
                            titleEl.textContent = pNome;
                            groupEl.appendChild(titleEl);

                            const tagsRow = document.createElement('div');
                            tagsRow.className = 'period-tags-row';

                            periodosGrouped[pNome].forEach(inst => {
                                const tag = document.createElement('span');
                                tag.className = 'instrument-tag';
                                tag.textContent = inst.nome;
                                tag.title = `${inst.nome} • ${pNome}`;
                                tagsRow.appendChild(tag);
                            });

                            groupEl.appendChild(tagsRow);
                            container.appendChild(groupEl);
                        });
                    }
                } catch (e) {
                    const container = data.cardEl.querySelector('.turma-card-instruments');
                    container.innerHTML = '<span class="instrument-tag" style="background:#fef2f2; color:#991b1b;">Erro ao carregar</span>';
                }
            }));
        }
        
        this.cardsLoading.classList.add('hidden');
    }

    async carregarTabela(escola, turma, disciplina, periodoId = null) {
        if (!periodoId && window.periodosGlobais && window.periodosGlobais.length > 0) {
            periodoId = window.periodosGlobais[0].id;
        }

        if (!periodoId) {
            window.showToast('Nenhum período disponível para carregar.', 'warning');
            return;
        }

        const periodoObj = window.periodosGlobais.find(p => p.id == periodoId);
        const perNome = periodoObj ? periodoObj.descricao : 'Período';
        const isSemestre = perNome.toLowerCase().includes('sem');
        
        const discNome = disciplina.disciplina || disciplina.nome;
        const turmNome = turma.nome;
        
        this.cardsView.classList.add('hidden');

        // Render period tabs
        const periodTabsContainer = this.viewEl.querySelector('.period-tabs-container');
        periodTabsContainer.innerHTML = '';
        window.periodosGlobais.forEach(p => {
            const btn = document.createElement('button');
            btn.className = `period-tab-button ${p.id == periodoId ? 'active' : ''}`;
            btn.textContent = p.descricao;
            btn.addEventListener('click', () => {
                this.carregarTabela(escola, turma, disciplina, p.id);
            });
            periodTabsContainer.appendChild(btn);
        });
        periodTabsContainer.classList.remove('hidden');
        
        this.gridTitle.textContent = `${discNome}`;
        this.gridSubtitle.textContent = `${escola.nome} • ${turmNome} • ${perNome}`;
        this.gridHeader.classList.remove('hidden');

        const iconOriginal = this.gridTitle.innerHTML;
        this.gridTitle.innerHTML = `<i data-lucide="loader" class="spinner-small" style="display:inline-block; margin-right:8px;"></i> Carregando...`;
        if (window.lucide) window.lucide.createIcons();

        try {
            const data = await service.carregarDadosTabelaDireta(turma.id, disciplina.id, isSemestre, periodoId, service.cacheInfo.idRecHumano);
            this.renderizarDataGrid(data.instrumentos, data.alunos);
            
            this.gridContainer.classList.remove('hidden');
            this.footerAcoes.classList.remove('hidden');
            this.statePayloads = {};
            this.atualizarFooter();
            
            const span = this.btnEl.querySelector('span');
            if(span) span.textContent = `${discNome} / ${turmNome.substring(0,6)}`;
            
            window.showToast(`(Aba) Carregado: ${data.alunos.length} alunos!`, 'success');
        } catch (err) {
            window.showToast(`(Aba) Erro: ${err.message}`, 'error');
            this.cardsView.classList.remove('hidden');
            this.gridHeader.classList.add('hidden');
        } finally {
            this.gridTitle.textContent = discNome;
            if (window.lucide) window.lucide.createIcons();
        }
    }

    renderizarDataGrid(instrumentos, alunos) {
        this.headRow.innerHTML = `<th class="col-aluno">Nome do Aluno</th>`;
        this.bodyRow.innerHTML = '';
        
        if (instrumentos.length === 0) {
            const th = document.createElement('th');
            th.innerHTML = `Avaliações`;
            th.style.textAlign = 'center';
            this.headRow.appendChild(th);
        } else {
            instrumentos.forEach(ins => {
                const th = document.createElement('th');
                th.innerHTML = `${escapeHtml(ins.nome)}<br><small style="color:var(--text-muted);font-weight:normal;">Peso: ${escapeHtml(ins.peso || 1)}</small>`;
                this.headRow.appendChild(th);
            });
        }

        alunos.forEach(alu => {
            const tr = document.createElement('tr');
            tr.innerHTML = `<td class="cell-text col-aluno" style="font-weight: 500;">${escapeHtml(alu.nome)}</td>`;
            
            if (instrumentos.length === 0) {
                const td = document.createElement('td');
                td.innerHTML = `<div style="color:var(--text-muted); font-size: 0.9rem; font-style: italic; text-align: center; padding: 10px;">Nenhuma avaliação registrada para o período.</div>`;
                tr.appendChild(td);
            } else {
                instrumentos.forEach(ins => {
                    const td = document.createElement('td');
                    const prevVal = alu.notas[ins.id] !== undefined ? alu.notas[ins.id] : '';
                    
                    const inp = document.createElement('input');
                    inp.type = 'number';
                    inp.step = '0.5';
                    inp.min = '0';
                    inp.max = '10';
                    inp.className = 'grade-input';
                    inp.value = prevVal;
                    inp.setAttribute('data-id-aluno', alu.matricula);
                    inp.setAttribute('data-id-inst', ins.id);
                    const resultadoExistente = alu.idResultados?.[ins.id];
                    if (resultadoExistente?.idResultadoInstrumento != null) {
                        inp.setAttribute('data-id-resultado', resultadoExistente.idResultadoInstrumento);
                    }
                    if (resultadoExistente?.dataRealizacao) {
                        inp.setAttribute('data-data-resultado', resultadoExistente.dataRealizacao);
                    }
                    inp.setAttribute('data-original-val', prevVal);
                    
                    let dataParaEnvio = ins.dataAplicacao || ins.dataRealizacao || ins.data;
                    const dataMat = alu.dataMatricula; 
                    const hojeStr = new Date().toISOString().split('T')[0];

                    if (dataParaEnvio && dataMat) {
                        const dInst = new Date(dataParaEnvio);
                        const dMat = new Date(dataMat);
                        if (dMat > dInst) {
                            dataParaEnvio = hojeStr;
                        }
                    } else if (!dataParaEnvio) {
                        dataParaEnvio = hojeStr;
                    }
               
                    inp.setAttribute('data-data-realizacao', dataParaEnvio);
                    
                    inp.addEventListener('input', () => this.registrarMudanca(inp));
                    inp.addEventListener('keydown', (e) => {
                        if (e.key !== '[' && e.key !== ']') return;
                        e.preventDefault();

                        const atual = inp.value.trim() === '' ? 0 : Number(inp.value);
                        const incremento = e.key === '[' ? 0.5 : -0.5;
                        inp.value = String(Math.min(10, Math.max(0, atual + incremento)));
                        inp.dispatchEvent(new Event('input', { bubbles: true }));
                    });
                    
                    td.appendChild(inp);
                    tr.appendChild(td);
                });
            }
            
            this.bodyRow.appendChild(tr);
        });
    }

    registrarMudanca(inp) {
        const idA = inp.getAttribute('data-id-aluno');
        const idI = inp.getAttribute('data-id-inst');
        const oV = String(inp.getAttribute('data-original-val'));
        const nV = String(inp.value).trim();
    
        const dataResolvida = inp.getAttribute('data-data-realizacao');
        
        const key = `${idA}-${idI}`;
        
        if (nV !== oV) {
            inp.classList.add('changed');
            this.statePayloads[key] = {
                payload: {
                    idInstrumento: parseInt(idI, 10),
                    idAluno: parseInt(idA, 10),
                    ...(nV === '' && inp.getAttribute('data-id-resultado')
                        ? { idResultadoInstrumento: parseInt(inp.getAttribute('data-id-resultado'), 10) }
                        : {}),
                    dsAproveitamento: nV === '' ? null : parseFloat(nV),
                    dataRealizacao: nV === ''
                        ? (inp.getAttribute('data-data-resultado') || dataResolvida)
                        : dataResolvida
                },
                inputRef: inp
            };
        } else {
            inp.classList.remove('changed');
            delete this.statePayloads[key];
        }
        
        this.atualizarFooter();
    }
    
    atualizarFooter() {
        const count = Object.keys(this.statePayloads).length;
        this.txtModifs.textContent = count === 0 ? "0 alterações na aba" : `${count} avaliações prontas para gravação`;
        this.btnSalvar.disabled = count === 0;
    }

    async salvarDadosLote() {
        const ks = Object.keys(this.statePayloads);
        if (ks.length === 0) return;
        
        const listToPost = ks.map(k => this.statePayloads[k]);
        
        this.btnSalvar.disabled = true;
        this.btnSalvar.innerHTML = `<i data-lucide="loader" class="spinner-small"></i> Salvando...`;
        if (window.lucide) window.lucide.createIcons();

        try {
            const enviosObj = listToPost.map(l => ({ payload: l.payload }));
            const resultado = await service.enviarNotas(enviosObj,
                (p) => {}, 
                (logMsg, tpo) => { console.log(`[Aba ${this.id}]`, logMsg); }
            );

            const failedPayloads = new Set(resultado.failedPayloads);
            listToPost.forEach((item, index) => {
                if (failedPayloads.has(item.payload)) return;

                item.inputRef.classList.remove('changed');
                item.inputRef.classList.add('saved');
                item.inputRef.setAttribute('data-original-val', item.inputRef.value.trim());
                delete this.statePayloads[ks[index]];
                setTimeout(() => item.inputRef.classList.remove('saved'), 3000);
            });
            this.atualizarFooter();

            if (resultado.failedPayloads.length) {
                window.showToast(`${resultado.saved} nota(s) salvas; ${resultado.failedPayloads.length} falharam e continuam pendentes.`, 'error');
            } else {
                window.showToast(`Sucesso! ${resultado.saved} nota(s) gravadas.`, 'success');
            }

        } catch (err) {
            window.showToast(`Falha no envio da Aba: ${err.message}`, 'error');
        } finally {
            this.btnSalvar.innerHTML = `<i data-lucide="save"></i> Salvar Lançamentos Aba`;
            this.btnSalvar.disabled = Object.keys(this.statePayloads).length === 0;
            if (window.lucide) window.lucide.createIcons();
        }
    }

    navegarComSetas(e) {
        if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.key)) return;

        const currentInput = e.target;
        
        if (!currentInput.classList.contains('grade-input')) return;

        const currentTd = currentInput.closest('td');
        const currentTr = currentInput.closest('tr');
        if (!currentTd || !currentTr) return;

        const cellIndex = Array.from(currentTr.children).indexOf(currentTd);
        let targetRow = null;
        let targetCell = null;

        if (e.key === 'ArrowUp') {
            e.preventDefault();
            targetRow = currentTr.previousElementSibling;
            if (targetRow) targetCell = targetRow.children[cellIndex];
        } 
        else if (e.key === 'ArrowDown' || e.key === 'Enter') {
            e.preventDefault();
            targetRow = currentTr.nextElementSibling;
            if (targetRow) targetCell = targetRow.children[cellIndex];
        }
        else if (e.key === 'ArrowLeft') {
            targetCell = currentTd.previousElementSibling;
        }
        else if (e.key === 'ArrowRight') {
            targetCell = currentTd.nextElementSibling;
        }
        if (targetCell) {
            const nextInput = targetCell.querySelector('.grade-input');
            if (nextInput) {
                if (['ArrowLeft', 'ArrowRight'].includes(e.key)) e.preventDefault(); 
                
                nextInput.focus();
                
                nextInput.select(); 
            }
        }
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    if (window.lucide) window.lucide.createIcons();

    const loadingState = document.getElementById('loading');
    const tabsContainer = document.getElementById('tabsContainer');
    const tabsList = document.getElementById('tabsList');
    const tabViewsContainer = document.getElementById('tabViewsContainer');
    const btnNovaAba = document.getElementById('btnNovaAba');
    const tabTemplate = document.getElementById('tabTemplate');
    
    // Globais do Header
    const btnVoltar = document.getElementById('btnVoltar');

    // Expondo vars pro Escopo da Classe Externa
    window.cacheDashboard = null;
    window.periodosGlobais = [];

    // Gerenciamento de Abas
    let tabCount = 0;
    let activeTabId = null;
    const tabsData = new Map(); // id -> Tab Instance

    // Exportar globais que a classe precisa chamar
    window.showToast = showToast;

    // --- Inicia a Visualização --- //
    try {
        await service.init();
        
        // Puxar os períodos
        window.periodosGlobais = await service.carregarPeriodos();

        // Carregar dados de Escolas do cache do dashboard para os combos
        const stData = await chrome.storage.local.get(['dashboardCache']);
        if (stData.dashboardCache && stData.dashboardCache.data) {
            window.cacheDashboard = stData.dashboardCache.data.escolas;
        } else {
            showToast('Nenhum dado de turmas no cache. Abra o Dashboard primeiro.', 'warning');
            cacheDashboard = [];
        }

        loadingState.classList.add('hidden');
        tabsContainer.classList.remove('hidden');
        
        // Inicializar a primeira aba automaticamente
        criarAba();

    } catch (err) {
        showToast(`Erro na inicialização: ${err.message}`, 'error');
        loadingState.innerHTML = `<p style="color:var(--error);">Falha: ${escapeHtml(err.message)}</p>`;
    }

    // Floating Nav Drawer Toggle
    const btnNavToggle = document.querySelector('#btnNavToggle');
    const floatingNav = document.querySelector('#floatingNav');
    if (btnNavToggle && floatingNav) {
        btnNavToggle.addEventListener('click', (e) => {
            e.stopPropagation();
            floatingNav.classList.toggle('hidden');
        });

        document.addEventListener('click', (e) => {
            if (!floatingNav.contains(e.target) && !btnNavToggle.contains(e.target)) {
                floatingNav.classList.add('hidden');
            }
        });
    }

    // Backup Handlers
    document.querySelector('#nav-export-backup')?.addEventListener('click', async () => {
        const data = await chrome.storage.local.get([
            'escolaRsHorariosCustomizados',
            'escolaRsInfrequentes',
            'escolaRsPlanosDeAula',
            'escolaRsDiasLetivos'
        ]);

        const config = {
            horariosCustomizados: data.escolaRsHorariosCustomizados || [],
            infrequentes: data.escolaRsInfrequentes || [],
            planosDeAula: data.escolaRsPlanosDeAula || [],
            diasLetivos: data.escolaRsDiasLetivos || []
        };

        if (!config.horariosCustomizados.length && !config.infrequentes.length && !config.planosDeAula.length && !config.diasLetivos.length) {
            alert("Não há dados de configurações para exportar.");
            return;
        }

        const jsonStr = JSON.stringify(config, null, 2);
        const blob = new Blob([jsonStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `backup_escolaRS_${new Date().toISOString().split('T')[0]}.json`;
        a.click();
        URL.revokeObjectURL(url);
    });

    const navImportFile = document.querySelector('#nav-import-file');
    document.querySelector('#nav-import-backup')?.addEventListener('click', () => {
        navImportFile?.click();
    });

    navImportFile?.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async (evt) => {
            try {
                const parsed = JSON.parse(evt.target.result);
                let storageUpdate = {};

                if (Array.isArray(parsed)) {
                    storageUpdate.escolaRsHorariosCustomizados = parsed;
                } else if (parsed && typeof parsed === 'object') {
                    if (parsed.horariosCustomizados) storageUpdate.escolaRsHorariosCustomizados = parsed.horariosCustomizados;
                    if (parsed.infrequentes) storageUpdate.escolaRsInfrequentes = parsed.infrequentes;
                    if (parsed.planosDeAula) storageUpdate.escolaRsPlanosDeAula = parsed.planosDeAula;
                    if (parsed.diasLetivos) storageUpdate.escolaRsDiasLetivos = parsed.diasLetivos;
                } else {
                    throw new Error('Formato JSON inválido.');
                }

                await chrome.storage.local.set(storageUpdate);
                alert('Backup das configurações importado com sucesso!');
                window.location.reload();
            } catch (err) {
                alert('Erro ao importar backup: ' + err.message);
            }
            e.target.value = '';
        };
        reader.readAsText(file);
    });

    // Modal OMR Handlers
    const btnOMR = document.getElementById('btnOMR');
    const omrModal = document.getElementById('omrModal');
    const btnCloseOMRModal = document.getElementById('btnCloseOMRModal');

    const openOMRModal = () => {
        if (!omrModal) return;
        omrModal.classList.remove('hidden');
        omrModal.querySelectorAll('.tab-nav-btn').forEach(btn => {
            const active = btn.dataset.tab === 'leitor';
            btn.classList.toggle('active', active);
        });
        omrModal.querySelectorAll('.tab-content').forEach(tab => {
            const active = tab.id === 'tab-leitor';
            tab.classList.toggle('active', active);
            tab.classList.toggle('hidden', !active);
        });
        if (window.lucide) window.lucide.createIcons();
        if (typeof window.atualizarPreviewGrade === 'function') {
            window.atualizarPreviewGrade();
        }
    };

    btnOMR?.addEventListener('click', openOMRModal);
    document.getElementById('nav-omr')?.addEventListener('click', openOMRModal);

    btnCloseOMRModal?.addEventListener('click', () => {
        omrModal?.classList.add('hidden');
    });

    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('open') === 'omr') {
        openOMRModal();
    }

    document.getElementById('nav-dashboard')?.addEventListener('click', () => {
        window.location.href = '../dashboard/dashboard.html';
    });

    document.getElementById('nav-chamadas')?.addEventListener('click', () => {
        window.location.href = '../chamada/chamada.html';
    });

    // --- Módulo Multi-Abas --- //

    btnNovaAba.addEventListener('click', () => criarAba());

    function criarAba() {
        tabCount++;
        const tId = `tab-${tabCount}`;
        
        // 1. Criar Botão da Aba
        const btn = document.createElement('button');
        btn.className = 'tab-button tab-label';
        btn.innerHTML = `<span>Nova aba</span> <div class="tab-close" data-target="${escapeHtml(tId)}"><i data-lucide="x"></i></div>`;
        btn.addEventListener('click', (e) => {
            if(e.target.closest('.tab-close')) return; // ignora se clicou no fechar
            alternarAba(tId);
        });
        tabsList.appendChild(btn);

        // Evento de Fcehar
        btn.querySelector('.tab-close').addEventListener('click', (e) => {
            e.stopPropagation();
            fecharAba(tId);
        });

        // 2. Instanciar View da Aba
        const clone = tabTemplate.content.cloneNode(true);
        const viewEl = clone.querySelector('.tab-view');
        viewEl.id = tId;
        tabViewsContainer.appendChild(clone);

        // 3. Classe de controle local
        const tabInstance = new TabController(tId, viewEl, btn);
        tabsData.set(tId, tabInstance);
        
        alternarAba(tId);
        if (window.lucide) window.lucide.createIcons();
    }

    function alternarAba(id) {
        if (!tabsData.has(id)) return;
        
        // Ocultar todas
        document.querySelectorAll('.tab-button').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-view').forEach(v => {
            v.classList.remove('active-view');
            v.classList.add('hidden');
        });

        const instance = tabsData.get(id);
        instance.btnEl.classList.add('active');
        instance.viewEl.classList.add('active-view');
        instance.viewEl.classList.remove('hidden');
        activeTabId = id;
    }

    function fecharAba(id) {
        if (!tabsData.has(id)) return;
        const instance = tabsData.get(id);
        
        instance.btnEl.remove();
        instance.viewEl.remove();
        tabsData.delete(id);
        
        // Se fechou a aba atual, foca em outra
        if (activeTabId === id) {
            const remaining = Array.from(tabsData.keys());
            if (remaining.length > 0) {
                alternarAba(remaining[remaining.length - 1]);
            } else {
                activeTabId = null;
                // Abre uma nova aba limpa se fechar a ultima?
                criarAba(); 
            }
        }
    }



    // --- Helpers Utilitários --- //

    function showToast(message, type = 'info') {
        const container = document.getElementById('toastContainer');
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        
        let icon = 'info';
        if (type === 'success') icon = 'check-circle';
        if (type === 'error') icon = 'alert-circle';
        if (type === 'warning') icon = 'alert-triangle';

        toast.innerHTML = `<i data-lucide="${escapeHtml(icon)}"></i> <span>${escapeHtml(message)}</span>`;
        container.appendChild(toast);
        
        if (window.lucide) window.lucide.createIcons();
        setTimeout(() => toast.remove(), 5000);
    }
});
