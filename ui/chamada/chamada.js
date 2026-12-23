/**
 * Lógica do Calendário e Registro de Chamadas
 */

let state = {
  currentDate: new Date(),
  selectedDate: new Date(),
  dadosBrutos: null,
  escolas: [],
  idRecHumano: null,
  nrDoc: null,
  mapaAulasPorDiaDaSemana: new Map(),
  mapaAulasPorDataEspecifica: new Map(),
  ignorados: {},
  horariosCustomizados: [],
  infrequentes: [],
  planosDeAula: [],
  diasLetivos: [],
  currentDateDL: new Date(),
  selectedDateDL: null,
  viewFilters: { escola: '', turma: '', semRegistro: false, todasSemRegistro: false, buscaSemRegistro: '' },
  isWeekView: false,
  aulasPrevistasUltimoFoco: null,
  diarioClasseUltimoFoco: null,
  diarioClasseItens: [],
  diarioClassePeriodos: [],
  diarioClasseProfessores: [],
  diarioClasseCarregando: false,
  diarioClasseGerando: false,
  diarioClasseGerandoTodos: false,
  diarioClassePeriodoSelecionado: null,
  diarioClassePreferencia: null,
  diarioClasseRequisicao: 0
};

// --- Início: Inicialização ---
document.addEventListener('DOMContentLoaded', async () => {
  setupEventListeners();
  await loadData();
  renderCalendar();
  renderClassesForSelectedDay();
  lucide.createIcons();
});

function setupEventListeners() {
  document.addEventListener('click', (e) => {
    const isDropdownToggle = e.target.closest('.dropdown-toggle');
    if (isDropdownToggle) {
      const toggleBtn = e.target.closest('.dropdown-toggle');
      const menu = toggleBtn.nextElementSibling;
      const isHidden = menu.classList.contains('hidden');
      document.querySelectorAll('.dropdown-menu').forEach(m => m.classList.add('hidden'));
      if (isHidden) menu.classList.remove('hidden');
    } else if (!e.target.closest('.dropdown-menu')) {
      document.querySelectorAll('.dropdown-menu').forEach(m => m.classList.add('hidden'));
    }
  });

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

  document.getElementById('nav-dashboard')?.addEventListener('click', () => {
    window.location.href = '../dashboard/dashboard.html';
  });

  document.getElementById('nav-avaliacoes')?.addEventListener('click', () => {
    window.location.href = '../avaliacoes/avaliacoes.html';
  });

  document.getElementById('nav-omr')?.addEventListener('click', () => {
    window.location.href = '../avaliacoes/avaliacoes.html?open=omr';
  });

  document.getElementById('btnVoltar')?.addEventListener('click', () => {
    window.location.href = '../dashboard/dashboard.html';
  });

  document.getElementById('prevMonth').addEventListener('click', () => {
    state.currentDate.setMonth(state.currentDate.getMonth() - 1);
    renderCalendar();
  });

  document.getElementById('nextMonth').addEventListener('click', () => {
    state.currentDate.setMonth(state.currentDate.getMonth() + 1);
    renderCalendar();
  });

  // Monitorar alterações nos campos de texto
  document.getElementById('classesList').addEventListener('input', (e) => {
    if (e.target.tagName === 'TEXTAREA') {
      const card = e.target.closest('.class-card');
      if (card) card.classList.add('has-changes');
    }
  });

  // Event Delegation para botões de presença e botões de envio (corrige erro CSP do Chrome)
  document.getElementById('classesList').addEventListener('click', (e) => {
    const attendanceButton = e.target.closest('.attendance-btn');
    if (attendanceButton) {
      const row = attendanceButton.closest('.attendance-toggle');
      row.querySelectorAll('.attendance-btn').forEach(b => b.classList.remove('active'));
      attendanceButton.classList.add('active');
      const card = attendanceButton.closest('.class-card');
      if (card) card.classList.add('has-changes');
    }

    const diarioButton = e.target.closest('.diario-classe-btn');
    if (diarioButton) {
      openDiarioClasseModal({
        turmaId: diarioButton.dataset.idTurma,
        disciplinaId: diarioButton.dataset.idDisciplina
      });
    }

    const submitButton = e.target.closest('.submit-attendance');
    if (submitButton) {
      const btn = submitButton;
      submitAttendance(
        btn.dataset.formIndex,
        parseInt(btn.dataset.idTurma),
        parseInt(btn.dataset.idDisciplina),
        parseInt(btn.dataset.qtPeriodos),
        btn.dataset.dataStr,
        btn.dataset.idPeriodoAula,
        btn
      );
    }

    const toggleButton = e.target.closest('.toggle-attendance-btn');
    if (toggleButton) {
      const targetId = toggleButton.dataset.target;
      const targetEl = document.getElementById(targetId);
      if (targetEl) {
        if (targetEl.style.display === 'none') {
          targetEl.style.display = 'block';
          toggleButton.innerHTML = '<i data-lucide="chevron-up"></i> Ocultar Alunos';
          lucide.createIcons({ nodes: [toggleButton] });
        } else {
          targetEl.style.display = 'none';
          toggleButton.innerHTML = '<i data-lucide="chevron-down"></i> Mostrar Alunos';
          lucide.createIcons({ nodes: [toggleButton] });
        }
      }
    }
  });

  document.getElementById('btnViewSchedule').addEventListener('click', openViewScheduleModal);

  document.getElementById('btnCloseViewScheduleModal').addEventListener('click', () => {
    document.getElementById('viewScheduleModal').classList.add('hidden');
  });

  document.getElementById('btnAulasPrevistas')?.addEventListener('click', openAulasPrevistasModal);
  document.getElementById('btnCloseAulasPrevistasModal')?.addEventListener('click', closeAulasPrevistasModal);
  document.getElementById('aulasPrevistasModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'aulasPrevistasModal') closeAulasPrevistasModal();
  });
  document.addEventListener('keydown', (e) => {
    const modal = document.getElementById('aulasPrevistasModal');
    if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) {
      closeAulasPrevistasModal();
    }
    const diarioModal = document.getElementById('diarioClasseModal');
    if (e.key === 'Escape' && diarioModal && !diarioModal.classList.contains('hidden')) {
      closeDiarioClasseModal();
    }
    // Enter gera o diário, exceto quando o foco está num campo onde o
    // Enter tem outra função (select/textarea) ou num botão (que já
    // dispara o próprio clique).
    if (e.key === 'Enter' && diarioModal && !diarioModal.classList.contains('hidden') &&
        !['SELECT', 'TEXTAREA', 'BUTTON'].includes(e.target.tagName)) {
      e.preventDefault();
      gerarDiarioClasseSelecionado();
    }
  });

  document.getElementById('btnDiarioClasse')?.addEventListener('click', () => openDiarioClasseModal());
  document.getElementById('btnCloseDiarioClasseModal')?.addEventListener('click', closeDiarioClasseModal);
  document.getElementById('btnCancelarDiarioClasse')?.addEventListener('click', closeDiarioClasseModal);
  document.getElementById('diarioClasseModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'diarioClasseModal') closeDiarioClasseModal();
  });
  document.getElementById('diarioTurmaDisciplina')?.addEventListener('change', () => {
    atualizarResumoDiarioClasse();
    carregarPeriodosDiarioClasse();
  });
  document.getElementById('diarioPeriodo')?.addEventListener('click', (e) => {
    const chip = e.target.closest('.diario-classe-periodo-chip');
    if (chip && !chip.disabled) selecionarPeriodoDiarioClasse(chip.dataset.idPeriodo);
  });
  ['diarioSecaoChamada', 'diarioSecaoRegistros', 'diarioSecaoAproveitamentos']
    .forEach(id => {
      document.getElementById(id)?.addEventListener('change', () => {
        atualizarResumoDiarioClasse();
        atualizarBotoesDiarioClasse();
        salvarPreferenciaDiarioClasse();
      });
    });
  document.getElementById('btnGerarDiarioClasse')?.addEventListener('click', gerarDiarioClasseSelecionado);
  document.getElementById('btnGerarTodosDiarioClasse')?.addEventListener('click', gerarTodosDiariosClasse);

  document.getElementById('btnSettings').addEventListener('click', openSettingsModal);
  document.getElementById('btnCloseModal').addEventListener('click', () => {
    document.getElementById('settingsModal').classList.add('hidden');
    document.getElementById('diasLetivosContainer').classList.add('hidden');
    document.getElementById('schedulesList').classList.remove('hidden');
    document.getElementById('scheduleFormContainer').classList.add('hidden');
    renderCalendar();
    renderClassesForSelectedDay();
  });

  document.getElementById('btnBackToSchedule').addEventListener('click', () => {
    document.getElementById('settingsModal').classList.add('hidden');
    openViewScheduleModal();
  });

  document.getElementById('btnNewSchedule')?.addEventListener('click', showNewScheduleForm);

  // Backup Handlers no Floating Nav
  document.getElementById('nav-export-backup')?.addEventListener('click', exportSchedules);
  const navImportFile = document.getElementById('nav-import-file');
  document.getElementById('nav-import-backup')?.addEventListener('click', () => navImportFile?.click());
  navImportFile?.addEventListener('change', importSchedules);

  // Dias Letivos
  document.getElementById('btnDiasLetivos').addEventListener('click', openDiasLetivos);
  document.getElementById('prevMonthDL').addEventListener('click', () => {
    state.currentDateDL.setMonth(state.currentDateDL.getMonth() - 1);
    renderCalendarDL();
  });
  document.getElementById('nextMonthDL').addEventListener('click', () => {
    state.currentDateDL.setMonth(state.currentDateDL.getMonth() + 1);
    renderCalendarDL();
  });
  document.getElementById('dlTipo').addEventListener('change', (e) => {
    const isAdicionar = e.target.value === 'adicionar';
    document.getElementById('dlGroupDiaReferencia').style.display = isAdicionar ? 'block' : 'none';
  });
  document.getElementById('btnSaveDiaLetivo').addEventListener('click', saveDiaLetivo);


  // Modal de Infrequentes
  document.getElementById('btnInfrequentes').addEventListener('click', openInfrequentesModal);
  document.getElementById('searchInfrequente').addEventListener('input', renderInfrequentesList);
  document.getElementById('btnCloseInfrequentesModal').addEventListener('click', () => {
    document.getElementById('infrequentesModal').classList.add('hidden');
    renderClassesForSelectedDay();
  });

  // Modal de Planos de Aula
  document.getElementById('btnPlanosAula').addEventListener('click', openPlanosModal);
  document.getElementById('btnClosePlanosModal').addEventListener('click', () => {
    document.getElementById('planosAulaModal').classList.add('hidden');
  });
  document.getElementById('btnNovoPlanoDisciplina').addEventListener('click', showPlanoForm);

  document.getElementById('listaTodosAlunos').addEventListener('change', async (e) => {
    if (e.target.tagName === 'INPUT' && e.target.type === 'checkbox') {
      const mat = parseInt(e.target.dataset.matricula);
      if (e.target.checked) {
        if (!state.infrequentes.includes(mat)) {
          state.infrequentes.push(mat);
        }
      } else {
        state.infrequentes = state.infrequentes.filter(m => m !== mat);
      }
      await chrome.storage.local.set({ escolaRsInfrequentes: state.infrequentes });
    }
  });

  document.getElementById('settingsModal').addEventListener('click', (e) => {
    if (e.target.classList.contains('form-action-btn')) {
      const action = e.target.dataset.action;
      if (action === 'switchShiftTab') {
        window.switchShiftTab(e.target);
      }
      else if (action === 'saveNewSchedule') window.saveNewSchedule();
      else if (action === 'renderSchedulesList') renderSchedulesList();
      else if (action === 'deleteSchedule') {
        const idx = parseInt(e.target.dataset.index);
        window.deleteSchedule(idx);
      }
      else if (action === 'duplicateSchedule') {
        const idx = parseInt(e.target.dataset.index);
        window.duplicateSchedule(idx);
      }
      else if (action === 'editSchedule') {
        const idx = parseInt(e.target.dataset.index);
        window.editSchedule(idx);
      }
    }
  });
}

async function loadData() {
  setLoading(true, 'Carregando autenticação...');

  try {
    const authData = await chrome.storage.local.get(["nrDoc", "escolaRsIgnorados", "escolaRsHorariosCustomizados", "escolaRsInfrequentes", "escolaRsPlanosDeAula", "escolaRsDiasLetivos"]);

    if (!authData.nrDoc) {
      throw new Error('Usuário não autenticado. Por favor, acesse o portal EscolaRS primeiro.');
    }

    state.nrDoc = authData.nrDoc;
    state.ignorados = authData.escolaRsIgnorados || {};
    state.horariosCustomizados = authData.escolaRsHorariosCustomizados || [];
    state.infrequentes = authData.escolaRsInfrequentes || [];
    state.planosDeAula = authData.escolaRsPlanosDeAula || [];
    state.diasLetivos = authData.escolaRsDiasLetivos || [];

    setLoading(true, 'Buscando turmas e alunos...');
    // listarEscolasProfessor obtém o token via AuthManager — sem parâmetro de token.
    const dados = await listarEscolasProfessor(state.nrDoc);
    state.dadosBrutos = dados;
    state.idRecHumano = dados.idRecHumano;
    state.escolas = dados.escolas || [];

    mapearAulasDaSemana();
    initViewFilters();

    setLoading(false);
    document.getElementById('filterContainer').classList.remove('hidden');
  } catch (err) {
    console.error(err);
    showToast('Erro ao carregar dados: ' + err.message, 'error');
    setLoading(false);
  }
}

// --- Fim: Inicialização ---

function normalizeDateStr(dateStr) {
  if (!dateStr) return '';
  if (typeof dateStr !== 'string') dateStr = String(dateStr);
  dateStr = dateStr.trim();
  if (dateStr.includes('T')) dateStr = dateStr.split('T')[0];
  if (dateStr.includes(' ')) dateStr = dateStr.split(' ')[0];
  if (dateStr.includes('/')) {
    const parts = dateStr.split('/');
    if (parts.length === 3) {
      return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    }
  }
  return dateStr;
}

// --- Processamento de Dados ---
function mapearAulasDaSemana() {
  // Limpa mapas
  for (let i = 0; i <= 6; i++) {
    state.mapaAulasPorDiaDaSemana.set(i, []);
  }
  state.mapaAulasPorDataEspecifica.clear();

  state.escolas.forEach(escola => {
    escola.turmas.forEach(turma => {
      turma.disciplinas.forEach(disciplina => {

        // As aulas programadas para a semana (cenário normal)
        const listaAulas = disciplina.listaAulasNaTurmaDisciplina || [];
        listaAulas.forEach(aulaConfig => {
          const jsDay = aulaConfig.diaSemana - 1;

          if (jsDay >= 0 && jsDay <= 6) {
            const arr = state.mapaAulasPorDiaDaSemana.get(jsDay);

            const existe = arr.find(a => String(a.disciplina.id) === String(disciplina.id) && String(a.turma.id) === String(turma.id));
            const detalhePeriodo = {
              periodo: aulaConfig.periodoAula,
              siglaTurno: AulasPrevistas.normalizarSiglaTurno(aulaConfig.siglaTurno)
            };
            if (existe) {
              existe.periodos.push(aulaConfig.periodoAula);
              existe.periodosDetalhes.push(detalhePeriodo);
              existe.turno = AulasPrevistas.siglaTurnoUnica(existe.periodosDetalhes.map(detalhe => ({
                siglaTurno: detalhe.siglaTurno
              })));
            } else {
              arr.push({
                escolaNome: escola.nome,
                idCalenEstab: aulaConfig.idCalenEstab || disciplina.chamadas?.[0]?.idCalenEstab || null,
                turma: turma,
                disciplina: disciplina,
                periodos: [aulaConfig.periodoAula],
                periodosDetalhes: [detalhePeriodo],
                turno: detalhePeriodo.siglaTurno
              });
            }
          }
        });

        // Aulas do Histórico (Chamadas reais)
        const chamadas = disciplina.chamadas || [];
        chamadas.forEach(chamada => {
          const dataIso = normalizeDateStr(chamada.data);
          if (!dataIso) return;

          if (!state.mapaAulasPorDataEspecifica.has(dataIso)) {
            state.mapaAulasPorDataEspecifica.set(dataIso, []);
          }

          const arr = state.mapaAulasPorDataEspecifica.get(dataIso);
          if (!arr.find(a => String(a.disciplina.id) === String(disciplina.id) && String(a.turma.id) === String(turma.id))) {
            const periodos = chamada.qtPeriodos ? Array.from({ length: chamada.qtPeriodos }, (_, i) => i + 1) : [1];
            const turno = AulasPrevistas.siglaTurnoUnica(disciplina.listaAulasNaTurmaDisciplina);
            arr.push({
              escolaNome: escola.nome,
              idCalenEstab: chamada.idCalenEstab || null,
              turma: turma,
              disciplina: disciplina,
              periodos,
              periodosDetalhes: periodos.map(periodo => ({ periodo, siglaTurno: turno })),
              turno,
              ehHistorico: true
            });
          }
        });

      });
    });
  });
}

// --- Regras de Validação de Datas de Aula ---
function isClassActiveOnDate(aulaConfig, dayDate) {
  const { turma } = aulaConfig;
  const today = new Date();
  today.setHours(23, 59, 59, 999);

  if (dayDate > today) return false;

  if (turma.dtInicioAtividade) {
    const [y, m, d] = turma.dtInicioAtividade.split('-');
    const dtInicio = new Date(y, m - 1, d);
    dtInicio.setHours(0, 0, 0, 0);
    if (dayDate < dtInicio) return false;
  }

  if (turma.periodos && turma.periodos.length > 0) {
    let minDate = new Date(8640000000000000);
    let maxDate = new Date(-8640000000000000);

    turma.periodos.forEach(p => {
      if (p.dataInicioPeriodo) {
        const [dd, mm, yyyy] = p.dataInicioPeriodo.split('/');
        const d = new Date(yyyy, mm - 1, dd);
        if (d < minDate) minDate = d;
      }
      if (p.dataFimPeriodo) {
        const [dd, mm, yyyy] = p.dataFimPeriodo.split('/');
        const d = new Date(yyyy, mm - 1, dd);
        d.setHours(23, 59, 59, 999);
        if (d > maxDate) maxDate = d;
      }
    });

    const SENTINEL_MIN = 8640000000000000;
    const SENTINEL_MAX = -8640000000000000;

    if (minDate.getTime() !== SENTINEL_MIN && dayDate < minDate) return false;
    if (maxDate.getTime() !== SENTINEL_MAX && dayDate > maxDate) return false;
  }

  return true;
}

// --- Renderização do Calendário ---
function renderCalendar() {
  const year = state.currentDate.getFullYear();
  const month = state.currentDate.getMonth();

  const monthNames = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

  document.getElementById('currentMonthYear').textContent = `${monthNames[month]} ${year}`;

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  const startDayOfWeek = firstDay.getDay();
  const totalDays = lastDay.getDate();

  const selectedStart = new Date(state.selectedDate);
  selectedStart.setDate(selectedStart.getDate() - selectedStart.getDay());
  selectedStart.setHours(0, 0, 0, 0);
  const selectedEnd = new Date(selectedStart);
  selectedEnd.setDate(selectedStart.getDate() + 6);
  selectedEnd.setHours(23, 59, 59, 999);

  const calendarDays = document.getElementById('calendarDays');
  calendarDays.innerHTML = '';

  // Preenche dias vazios iniciais
  for (let i = 0; i < startDayOfWeek; i++) {
    const emptyDate = new Date(year, month, i - startDayOfWeek + 1);
    const emptyDiv = document.createElement('div');
    emptyDiv.className = 'cal-day empty';
    if (state.isWeekView && emptyDate >= selectedStart && emptyDate <= selectedEnd) {
      emptyDiv.classList.add('selected');
    }
    calendarDays.appendChild(emptyDiv);
  }

  const today = new Date();

  // Preenche os dias do mês
  for (let d = 1; d <= totalDays; d++) {
    const currentIterDate = new Date(year, month, d);
    const dayOfWeek = currentIterDate.getDay();

    const dayDiv = document.createElement('div');
    dayDiv.className = 'cal-day';
    dayDiv.textContent = d;

    const isoDate = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

    // Tem aula neste dia? 
    // Verifica Dias Letivos Configurados
    const dlItem = state.diasLetivos.find(dl => dl.data === isoDate);
    let jsDay = dayOfWeek;
    if (dlItem && dlItem.tipo === 'adicionar') {
      jsDay = dlItem.diaSemanaRef;
    }

    const customSchedule = getCustomScheduleForDate(isoDate);
    let aulasRegulares = [];

    if (dlItem && dlItem.tipo === 'remover') {
      aulasRegulares = [];
      dayDiv.classList.add('disabled'); // Marca visualmente como feriado/removido
      dayDiv.title = dlItem.observacao || 'Feriado / Dia não letivo';
    } else if (!dlItem && (dayOfWeek === 0 || dayOfWeek === 6)) {
      aulasRegulares = [];
      dayDiv.classList.add('disabled'); // Bloqueado por padrão no final de semana
      dayDiv.title = 'Final de Semana';
    } else if (customSchedule) {
      const customClasses = customSchedule.aulas.filter(a => a.diaSemana == jsDay);
      customClasses.forEach(c => {
        const foundAulaConfig = buildAulaConfigFromIds(c.idTurma, c.idDisciplina);
        if (foundAulaConfig) {
          aplicarPeriodosComTurno(foundAulaConfig, c.periodos, c.turno);
          aulasRegulares.push(foundAulaConfig);
        }
      });
    } else {
      const aulasDesteDiaSemana = state.mapaAulasPorDiaDaSemana.get(jsDay) || [];
      aulasRegulares = aulasDesteDiaSemana.filter(aula => (dlItem && dlItem.tipo === 'adicionar') || isClassActiveOnDate(aula, currentIterDate));
    }

    if (dlItem && dlItem.tipo === 'adicionar') {
      dayDiv.style.borderBottom = '3px solid var(--primary)';
      dayDiv.title = dlItem.observacao || 'Dia letivo adicionado';
    }

    // Histórico de aulas específicas para esta data
    const aulasHistorico = state.mapaAulasPorDataEspecifica.get(isoDate) || [];

    // Mesclar sem duplicatas
    const aulasDoDiaMap = new Map();
    [...aulasRegulares, ...aulasHistorico].forEach(aula => {
      const ch = `${aula.turma.id}-${aula.disciplina.id}`;
      if (!aulasDoDiaMap.has(ch)) {
        aulasDoDiaMap.set(ch, aula);
      }
    });
    const aulasTotais = Array.from(aulasDoDiaMap.values());

    // Filtrar aulas ignoradas pelo usuário
    const ignoradosNoDia = state.ignorados[isoDate] || [];
    let aulasFiltradas = aulasTotais.filter(aula => !ignoradosNoDia.includes(`${aula.turma.id}-${aula.disciplina.id}`));

    // Filtros de View
    if (state.viewFilters.turma) {
      aulasFiltradas = aulasFiltradas.filter(a => a.turma?.nome === state.viewFilters.turma || (a.nomeDisc && a.nomeDisc.includes(state.viewFilters.turma)));
    }
    if (state.viewFilters.semRegistro) {
      aulasFiltradas = aulasFiltradas.filter(a => RegistroConteudo.aulaSemRegistroNaData(a.disciplina, isoDate));
    }
    // Hoje?
    if (d === today.getDate() && month === today.getMonth() && year === today.getFullYear()) {
      dayDiv.classList.add('today');
    }

    // Selecionado?
    if (state.isWeekView) {
      if (currentIterDate >= selectedStart && currentIterDate <= selectedEnd) {
        dayDiv.classList.add('selected');
      }
    } else {
      if (d === state.selectedDate.getDate() && month === state.selectedDate.getMonth() && year === state.selectedDate.getFullYear()) {
        dayDiv.classList.add('selected');
      }
    }

    if (currentIterDate > today) {
      // Futuro fica disabled
      dayDiv.classList.add('disabled');
    } else {
      // É um dia válido para click, independente de ter aula ou não

      // Avalia Status (Completo/Pendente) se houver aulas
      if (aulasFiltradas.length > 0) {
        let registeredCount = 0;
        aulasFiltradas.forEach(aula => {
          const chamadas = aula.disciplina.chamadas || [];
          if (chamadas.find(c => normalizeDateStr(c.data) === isoDate)) {
            registeredCount++;
          }
        });

        if (registeredCount === aulasFiltradas.length) {
          dayDiv.classList.add('has-class-complete');
        } else {
          dayDiv.classList.add('has-class-pending');
        }
      }

      dayDiv.addEventListener('click', () => {
        state.selectedDate = new Date(year, month, d);
        renderCalendar();
        renderClassesForSelectedDay();
      });
    }

    calendarDays.appendChild(dayDiv);
  }

  // Opcional: preencher os "emptys" finais para a visão da semana fechar redondinha se exceder o mes
  const lastDayOfWeek = lastDay.getDay(); // 0 a 6
  if (lastDayOfWeek < 6) {
    for (let i = 1; i <= 6 - lastDayOfWeek; i++) {
      const emptyDate = new Date(year, month + 1, i);
      const emptyDiv = document.createElement('div');
      emptyDiv.className = 'cal-day empty';
      if (state.isWeekView && emptyDate >= selectedStart && emptyDate <= selectedEnd) {
        emptyDiv.classList.add('selected');
      }
      calendarDays.appendChild(emptyDiv);
    }
  }
}

// Contador do chip "Neste período": quantas aulas sem registro de
// habilidades existem no que está sendo exibido (dia, semana ou
// histórico da turma), já considerando o filtro de turma.
function atualizarContadorSemRegistro(total) {
  const badge = document.getElementById('semRegistroCount');
  if (badge) {
    badge.textContent = String(total);
    badge.classList.toggle('hidden', !(total > 0));
    badge.title = total === 1
      ? '1 aula sem registro de habilidades no período exibido'
      : `${total} aulas sem registro de habilidades no período exibido`;
  }
  atualizarContadorTodasSemRegistro();
}

// Contador do chip "Todas" e total em destaque no bloco
// "Pendências de registro": total global dos dados sincronizados,
// independente de dia/semana/turma exibidos.
function atualizarContadorTodasSemRegistro(total) {
  const quantidade = typeof total === 'number'
    ? total
    : RegistroConteudo.listarTodasSemRegistro(state.escolas, state.ignorados).length;
  const rotulo = quantidade === 1
    ? '1 aula sem registro de habilidades em todas as turmas'
    : `${quantidade} aulas sem registro de habilidades em todas as turmas`;
  ['todasSemRegistroCount', 'pendenciasRegistroTotal'].forEach(id => {
    const badge = document.getElementById(id);
    if (!badge) return;
    badge.textContent = String(quantidade);
    badge.classList.toggle('hidden', !(quantidade > 0));
    badge.title = rotulo;
  });
}

// --- Lista global: todas as aulas sem registro ---
// Resumo no topo, busca por turma/disciplina/data e grupos por
// turma/disciplina (mais pendências primeiro) para atacar uma turma
// por vez. A busca só re-renderiza os resultados, sem perder o foco.
function renderTodasSemRegistro() {
  const container = document.getElementById('classesList');
  const itens = RegistroConteudo.listarTodasSemRegistro(state.escolas, state.ignorados);
  atualizarContadorTodasSemRegistro(itens.length);
  document.getElementById('selectedDayTitle').innerHTML =
    `Todas as aulas sem registro <span class="text-primary">(${itens.length})</span>`;

  if (itens.length === 0) {
    state.viewFilters.buscaSemRegistro = '';
    container.innerHTML = '<p class="empty-state">Nenhuma aula sem registro de habilidades em todas as turmas. 🎉</p>';
    return;
  }

  container.innerHTML = `
    <p class="todas-sem-registro-resumo" id="todasSemRegistroResumo"></p>
    <input type="search" id="buscaSemRegistro" class="form-control todas-sem-registro-busca"
      placeholder="Buscar por turma, disciplina ou data (ex.: 101, Física, 02/03)"
      aria-label="Buscar nas aulas sem registro"
      value="${escapeHtml(state.viewFilters.buscaSemRegistro)}">
    <div id="todasSemRegistroResultados"></div>`;

  const busca = document.getElementById('buscaSemRegistro');
  busca.addEventListener('input', () => {
    state.viewFilters.buscaSemRegistro = busca.value;
    renderResultadosTodasSemRegistro(itens);
  });

  renderResultadosTodasSemRegistro(itens);
}

function renderResultadosTodasSemRegistro(itens) {
  const termo = state.viewFilters.buscaSemRegistro || '';
  const filtrados = RegistroConteudo.filtrarSemRegistro(itens, termo);
  const resumo = RegistroConteudo.resumirSemRegistro(filtrados);
  const buscando = termo.trim().length > 0;

  const resumoEl = document.getElementById('todasSemRegistroResumo');
  if (resumoEl) {
    const pendencias = resumo.total === 1 ? '1 pendência' : `${resumo.total} pendências`;
    const turmas = resumo.turmas === 1 ? '1 turma' : `${resumo.turmas} turmas`;
    resumoEl.innerHTML = buscando
      ? `<strong>${pendencias}</strong> de ${itens.length} · <strong>${turmas}</strong> para “${escapeHtml(termo.trim())}”. Clique numa aula para corrigir o registro dela, ou em “Abrir turma” para ver as pendências da turma em sequência.`
      : `<strong>${pendencias}</strong> · <strong>${turmas}</strong>, de todo o período sincronizado, agrupadas por turma (mais pendências primeiro). Clique numa aula para corrigir o registro dela, ou em “Abrir turma” para ver as pendências da turma em sequência.`;
  }

  const resultados = document.getElementById('todasSemRegistroResultados');
  if (!resultados) return;

  if (filtrados.length === 0) {
    resultados.innerHTML = `<p class="empty-state">Nenhuma aula sem registro encontrada para “${escapeHtml(termo.trim())}”. Tente outra turma, disciplina ou data.</p>`;
    return;
  }

  const linha = (item) => {
    const [ano, mes, dia] = item.isoDate.split('-');
    const data = new Date(Number(ano), Number(mes) - 1, Number(dia), 12);
    const dataStr = data.toLocaleDateString('pt-BR', {
      weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric',
    });
    const periodos = AulasPrevistas.formatarPeriodosComTurno(
      item.periodos,
      item.periodos.map(periodo => ({ periodo, siglaTurno: item.turno })),
      item.turno
    );
    const meta = [
      dataStr,
      `${item.qtPeriodos} Período(s): ${periodos}`,
    ].filter(Boolean).join(' • ');
    return `
      <button type="button" class="todas-sem-registro-item"
        data-iso-date="${escapeHtml(item.isoDate)}"
        data-id-turma="${escapeHtml(item.turmaId)}"
        data-id-disciplina="${escapeHtml(item.disciplinaId)}"
        title="Abrir o cartão desta aula para corrigir o registro">
        <span>
          <span class="todas-sem-registro-titulo">${escapeHtml(item.turmaNome)} - ${escapeHtml(item.disciplinaNome)}<span class="sem-registro-badge">Sem registro</span></span>
          <span class="todas-sem-registro-meta">${escapeHtml(meta)}</span>
        </span>
        <span class="todas-sem-registro-abrir">Abrir aula →</span>
      </button>`;
  };

  resultados.innerHTML = RegistroConteudo.agruparSemRegistroPorTurma(filtrados)
    .map(grupo => `
      <section class="todas-sem-registro-grupo">
        <div class="todas-sem-registro-grupo-cabecalho">
          <span>${escapeHtml(grupo.turmaNome)} - ${escapeHtml(grupo.disciplinaNome)}</span>
          <span class="todas-sem-registro-grupo-count" title="${grupo.total === 1 ? '1 pendência nesta turma' : `${grupo.total} pendências nesta turma`}">${grupo.total}</span>
          ${grupo.escolaNome ? `<span class="todas-sem-registro-grupo-escola">${escapeHtml(grupo.escolaNome)}</span>` : ''}
          <button type="button" class="todas-sem-registro-abrir-turma"
            data-turma-nome="${escapeHtml(grupo.turmaNome)}"
            title="Abrir o Histórico Contínuo da turma ${escapeHtml(grupo.turmaNome)} mostrando só as aulas sem registro">
            Abrir turma →
          </button>
        </div>
        <div class="todas-sem-registro-lista">${grupo.itens.map(linha).join('')}</div>
      </section>`)
    .join('');

  resultados.querySelectorAll('.todas-sem-registro-item').forEach(botao => {
    botao.addEventListener('click', () => abrirAulaSemRegistro(
      botao.dataset.isoDate,
      botao.dataset.idTurma,
      botao.dataset.idDisciplina
    ));
  });
  resultados.querySelectorAll('.todas-sem-registro-abrir-turma').forEach(botao => {
    botao.addEventListener('click', () => abrirTurmaSemRegistro(botao.dataset.turmaNome));
  });
}

// Sai da lista global e abre o Histórico Contínuo da turma com o
// filtro "Sem registro" ativo. O histórico é por turma (não por
// disciplina): se a turma tem pendências em mais de uma disciplina,
// todas aparecem em sequência. A navegação existente identifica a
// turma pelo nome (filterTurma), como no seletor da sidebar.
function abrirTurmaSemRegistro(turmaNome) {
  if (!turmaNome) return;

  state.viewFilters.turma = turmaNome;
  state.viewFilters.semRegistro = true;
  state.viewFilters.todasSemRegistro = false;

  const selectTurma = document.getElementById('filterTurma');
  if (selectTurma) selectTurma.value = turmaNome;
  const chkSemRegistro = document.getElementById('chkSemRegistro');
  if (chkSemRegistro) chkSemRegistro.checked = true;
  const chkTodas = document.getElementById('chkTodasSemRegistro');
  if (chkTodas) chkTodas.checked = false;
  document.getElementById('btnClearFilters')?.classList.remove('hidden');

  applyFiltersToViews();
  document.getElementById('classesList')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Sai da lista global e abre o dia da aula com o filtro "Sem registro"
// ativo, destacando o cartão correspondente para a correção.
function abrirAulaSemRegistro(isoDate, idTurma, idDisciplina) {
  const [ano, mes, dia] = String(isoDate || '').split('-').map(Number);
  if (!ano || !mes || !dia) return;

  state.selectedDate = new Date(ano, mes - 1, dia);
  state.currentDate = new Date(ano, mes - 1, 1);
  state.isWeekView = false;
  state.viewFilters.turma = '';
  state.viewFilters.semRegistro = true;
  state.viewFilters.todasSemRegistro = false;

  const selectTurma = document.getElementById('filterTurma');
  if (selectTurma) selectTurma.value = '';
  const chkSemRegistro = document.getElementById('chkSemRegistro');
  if (chkSemRegistro) chkSemRegistro.checked = true;
  const chkTodas = document.getElementById('chkTodasSemRegistro');
  if (chkTodas) chkTodas.checked = false;
  const chkWeek = document.getElementById('chkWeekView');
  if (chkWeek) chkWeek.checked = false;
  document.getElementById('btnClearFilters')?.classList.remove('hidden');

  applyFiltersToViews();

  const botao = [...document.querySelectorAll('#classesList .submit-attendance')]
    .find(btn => String(btn.dataset.idTurma) === String(idTurma) &&
      String(btn.dataset.idDisciplina) === String(idDisciplina));
  const cartao = botao?.closest('.class-card');
  if (cartao) {
    expandirCardAula(cartao);
    cartao.classList.add('sem-registro-destaque');
    cartao.scrollIntoView({ behavior: 'smooth', block: 'start' });
    cartao.querySelector('textarea')?.focus({ preventScroll: true });
  }
}

// --- Renderização das Aulas do Dia Selecionado ---
function renderClassesForSelectedDay() {
  const container = document.getElementById('classesList');
  container.innerHTML = '';

  if (state.isWeekView) {
    const selectedStart = new Date(state.selectedDate);
    selectedStart.setDate(selectedStart.getDate() - selectedStart.getDay());
    selectedStart.setHours(0, 0, 0, 0);
    const selectedEnd = new Date(selectedStart);
    selectedEnd.setDate(selectedStart.getDate() + 6);
    selectedEnd.setHours(23, 59, 59, 999);

    const titleStart = formatDate(selectedStart).slice(0, 5);
    const titleEnd = formatDate(selectedEnd);
    document.getElementById('selectedDayTitle').innerHTML = `Aulas da Semana <span class="text-primary">${titleStart} a ${titleEnd}</span>`;

    let curr = new Date(selectedStart);
    let todasAulasSemanas = [];

    while (curr <= selectedEnd) {
      const classesToRender = getClassesObjForDate(curr);
      if (classesToRender.length > 0) {
        const dataStr = formatDate(curr);
        const isoDate = formatDateIso(curr);

        classesToRender.forEach((aulaConfig) => {
          todasAulasSemanas.push({
            aulaConfig,
            dataStr,
            isoDate
          });
        });
      }
      curr.setDate(curr.getDate() + 1);
    }

    atualizarContadorSemRegistro(state.viewFilters.semRegistro
      ? todasAulasSemanas.length
      : RegistroConteudo.contarSemRegistro(todasAulasSemanas));

    if (todasAulasSemanas.length === 0) {
      container.innerHTML = state.viewFilters.semRegistro
        ? '<p class="empty-state">Nenhuma aula sem registro de habilidades nesta semana. 🎉</p>'
        : '<p class="empty-state">Nenhuma aula programada ou correspondente ao filtro para esta semana.</p>';
    } else {
      // Ordenação Alfabética e Numérica pelo Nome da Turma (Ex: Turma 101, Turma 102, Turma A)
      todasAulasSemanas.sort((a, b) => {
        const tA = a.aulaConfig.turma.nome || "";
        const tB = b.aulaConfig.turma.nome || "";
        const res = tA.localeCompare(tB, undefined, { numeric: true, sensitivity: 'base' });
        if (res !== 0) return res;
        return new Date(a.isoDate) - new Date(b.isoDate);
      });

      todasAulasSemanas.forEach((item, index) => {
        container.appendChild(createClassForm(item.aulaConfig, item.dataStr, index, item.isoDate, { visao: 'semana' }));
      });
    }
  } else {
    const dataStr = formatDate(state.selectedDate);
    document.getElementById('selectedDayTitle').innerHTML = `Aulas do dia <span class="text-primary">${dataStr}</span>`;

    const classesToRender = getClassesObjForDate(state.selectedDate);
    const isoDate = formatDateIso(state.selectedDate);

    atualizarContadorSemRegistro(state.viewFilters.semRegistro
      ? classesToRender.length
      : RegistroConteudo.contarSemRegistro(
        classesToRender.map(disciplina => ({ disciplina: disciplina.disciplina, isoDate }))));

    if (classesToRender.length === 0) {
      container.innerHTML = state.viewFilters.semRegistro
        ? '<p class="empty-state">Nenhuma aula sem registro de habilidades neste dia. 🎉</p>'
        : '<p class="empty-state">Nenhuma aula programada ou correspondente ao filtro para este dia.</p>';
    } else {
      classesToRender.forEach((aulaConfig, index) => {
        container.appendChild(createClassForm(aulaConfig, dataStr, index, isoDate, { visao: 'dia' }));
      });
    }

    // Adiciona o botão de nova aula extra só na visão de dia
    const btnExtra = document.createElement('button');
    btnExtra.className = 'btn btn-secondary';
    btnExtra.style.width = '100%';
    btnExtra.innerHTML = '<i data-lucide="plus"></i> Adicionar Aula Manual';
    lucide.createIcons({ nodes: [btnExtra] });
    btnExtra.onclick = () => renderExtraClassForm(dataStr, isoDate);
    container.appendChild(btnExtra);
  }

  // Adiciona o botão "Enviar Todos" se houver aulas listadas
  const submitBtns = container.querySelectorAll('.submit-attendance');
  if (submitBtns.length > 0) {
    const btnEnviarTodos = document.createElement('button');
    btnEnviarTodos.className = 'btn btn-success btn-enviar-todos';
    btnEnviarTodos.innerHTML = '<i data-lucide="check-circle"></i> Enviar Todos os Registros';
    btnEnviarTodos.onclick = async () => {
      const originalText = btnEnviarTodos.innerHTML;

      const allBtns = container.querySelectorAll('.submit-attendance');
      const btnsToSend = [];
      for (const btn of allBtns) {
        const card = btn.closest('.class-card');
        if (!card.classList.contains('completed') || card.classList.contains('has-changes')) {
          btnsToSend.push(btn);
        }
      }

      if (btnsToSend.length === 0) {
        btnEnviarTodos.innerHTML = '<i data-lucide="check"></i> Nada novo para enviar!';
        lucide.createIcons({ nodes: [btnEnviarTodos] });
        setTimeout(() => {
          btnEnviarTodos.innerHTML = originalText;
          lucide.createIcons({ nodes: [btnEnviarTodos] });
        }, 3000);
        return;
      }

      btnEnviarTodos.disabled = true;
      btnEnviarTodos.innerHTML = '<div class="spinner" style="width:16px;height:16px;border-width:2px;display:inline-block;vertical-align:middle;margin-right:8px;border-top-color:white;"></div> Enviando ' + btnsToSend.length + '...';

      for (const btn of btnsToSend) {
        await window.submitAttendance(
          btn.dataset.formIndex,
          parseInt(btn.dataset.idTurma),
          parseInt(btn.dataset.idDisciplina),
          parseInt(btn.dataset.qtPeriodos),
          btn.dataset.dataStr,
          btn.dataset.idPeriodoAula,
          btn
        );
      }

      btnEnviarTodos.innerHTML = '<i data-lucide="check"></i> Todos Enviados!';
      lucide.createIcons({ nodes: [btnEnviarTodos] });

      setTimeout(() => {
        btnEnviarTodos.disabled = false;
        btnEnviarTodos.innerHTML = originalText;
        lucide.createIcons({ nodes: [btnEnviarTodos] });
      }, 3000);
    };
    container.appendChild(btnEnviarTodos);
  }

  lucide.createIcons({ nodes: [container] });
}

function getClassesObjForDate(dateObj) {
  let jsDay = dateObj.getDay();
  const isoDate = formatDateIso(dateObj);

  // Verifica Dias Letivos Configurados
  const dlItem = state.diasLetivos.find(dl => dl.data === isoDate);
  if (dlItem && dlItem.tipo === 'adicionar') {
    jsDay = dlItem.diaSemanaRef;
  }

  const customSchedule = getCustomScheduleForDate(isoDate);

  let aulasRegulares = [];

  if (dlItem && dlItem.tipo === 'remover') {
    // Feriado ou recesso: sem aulas regulares
    aulasRegulares = [];
  } else if (!dlItem && (dateObj.getDay() === 0 || dateObj.getDay() === 6)) {
    // Finais de semana bloqueados por padrão se não forem "Adicionados"
    aulasRegulares = [];
  } else if (customSchedule) {
    const customClasses = customSchedule.aulas.filter(a => a.diaSemana == jsDay);
    customClasses.forEach(c => {
      const foundAulaConfig = buildAulaConfigFromIds(c.idTurma, c.idDisciplina);
      if (foundAulaConfig) {
        aplicarPeriodosComTurno(foundAulaConfig, c.periodos, c.turno);
        aulasRegulares.push(foundAulaConfig);
      }
    });
  } else {
    const rawAulas = state.mapaAulasPorDiaDaSemana.get(jsDay) || [];
    // Se for dia adicionado, ignoramos isClassActiveOnDate para não barrar o sábado que geralmente estaria inativo
    aulasRegulares = rawAulas.filter(aula => (dlItem && dlItem.tipo === 'adicionar') || isClassActiveOnDate(aula, dateObj));
  }

  const aulasHistorico = state.mapaAulasPorDataEspecifica.get(isoDate) || [];

  const aulasDoDiaMap = new Map();
  [...aulasRegulares, ...aulasHistorico].forEach(aula => {
    const ch = `${aula.turma.id}-${aula.disciplina.id}`;
    if (!aulasDoDiaMap.has(ch)) aulasDoDiaMap.set(ch, aula);
  });

  const ignoradosNoDia = state.ignorados[isoDate] || [];
  const aulasFiltradas = Array.from(aulasDoDiaMap.values()).filter(aula => !ignoradosNoDia.includes(`${aula.turma.id}-${aula.disciplina.id}`));

  let classesToRender = [...aulasFiltradas];
  if (state.viewFilters.turma) {
    classesToRender = classesToRender.filter(c => c.turma?.nome === state.viewFilters.turma || (c.nomeDisc && c.nomeDisc.includes(state.viewFilters.turma)));
  }
  if (state.viewFilters.semRegistro) {
    classesToRender = classesToRender.filter(c => RegistroConteudo.aulaSemRegistroNaData(c.disciplina, isoDate));
  }
  return classesToRender;
}


function formatDateIso(dateObj) {
  return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`;
}

function renderExtraClassForm(dataStr, isoDate) {
  // Lógica para adicionar uma turma/disciplina específica será implementada a seguir
  // Por ora apenas emite um aviso ou constrói o combobox
  const container = document.getElementById('classesList');
  // Remove empty state and button to append form
  const empty = container.querySelector('.empty-state');
  if (empty) empty.remove();

  const lastBtn = container.querySelector('.btn-secondary');
  if (lastBtn) lastBtn.remove();

  // Criar seletor
  const div = document.createElement('div');
  div.className = 'class-card extra-class-selector';

  let options = '<option value="">-- Selecione a Turma e Disciplina --</option>';
  state.escolas.forEach(e => {
    e.turmas.forEach(t => {
      t.disciplinas.forEach(d => {
        options += `<option value="${t.id}|${d.id}">${e.nome} - ${t.nome} - ${d.nome}</option>`;
      });
    });
  });

  div.innerHTML = `
    <h3 style="margin-bottom: 15px;">Adicionar Aula Manual</h3>
    <div class="form-group">
      <select id="extraClassSelect" class="form-control">
        ${options}
      </select>
    </div>
    <div class="class-actions">
      <button class="btn btn-primary" onclick="confirmExtraClass('${dataStr}', '${isoDate}')">Continuar</button>
      <button class="btn btn-secondary" onclick="renderClassesForSelectedDay()">Cancelar</button>
    </div>
  `;
  container.appendChild(div);
}

window.confirmExtraClass = (dataStr, isoDate) => {
  const select = document.getElementById('extraClassSelect');
  if (!select.value) return;

  const [idTurma, idDisc] = select.value.split('|');

  const aulaConfig = buildAulaConfigFromIds(idTurma, idDisc);
  if (aulaConfig) {
    // Adiciona temporariamente ao mapa de data especifica para que seja renderizado
    if (!state.mapaAulasPorDataEspecifica.has(isoDate)) {
      state.mapaAulasPorDataEspecifica.set(isoDate, []);
    }
    state.mapaAulasPorDataEspecifica.get(isoDate).push(aulaConfig);
    renderClassesForSelectedDay();
  }
}

function formatarDataCard(isoDate) {
  const data = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(data.getTime())) return isoDate || '';
  const diaSemana = data.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
  const dataFormatada = data.toLocaleDateString('pt-BR');
  return `${diaSemana}, ${dataFormatada}`;
}

// Recolhe/expande só o corpo do cartão; cabeçalho (título, data/meta,
// status, faltas e opções) continua visível para a varredura.
function definirCardAulaRecolhido(cartao, recolhido) {
  if (!cartao) return;
  cartao.classList.toggle('recolhido', recolhido);

  const corpo = cartao.querySelector('.class-card-body');
  if (corpo) corpo.hidden = recolhido;

  const botao = cartao.querySelector('.class-card-toggle');
  if (botao) {
    const acao = recolhido ? 'Expandir' : 'Recolher';
    botao.setAttribute('aria-expanded', String(!recolhido));
    botao.setAttribute('aria-label',
      `${acao} cartão da aula ${botao.dataset.aula || ''}`.trim());
    const rotulo = botao.querySelector('.class-card-toggle-label');
    if (rotulo) rotulo.textContent = acao;
  }
}

function expandirCardAula(cartao) {
  definirCardAulaRecolhido(cartao, false);
}

// Mantém selo, borda lateral e resumo de faltas coerentes depois de
// salvar/atualizar sem precisar re-renderizar a lista inteira.
function atualizarResumoCardAula(cartao, chamada) {
  if (!cartao) return;
  const status = RegistroConteudo.statusChamada(chamada);

  cartao.classList.remove('status-pendente', 'status-salva', 'status-sem-registro');
  cartao.classList.add(`status-${status.codigo}`);
  cartao.classList.toggle('completed', Boolean(chamada));
  if (status.codigo !== 'sem-registro') {
    cartao.classList.remove('sem-registro-destaque');
  }

  const selo = cartao.querySelector('.class-status-badge');
  if (selo) {
    selo.className = `class-status-badge class-status-badge--${status.codigo}`;
    selo.textContent = status.rotulo;
    selo.title = status.descricao;
  }

  const faltas = cartao.querySelector('.class-faltas-resumo');
  if (faltas) {
    const totalFaltas = RegistroConteudo.contarFaltas(chamada);
    faltas.textContent = chamada
      ? `• ${RegistroConteudo.resumoFaltas(chamada)}`
      : '';
    faltas.hidden = !chamada;
    faltas.classList.toggle('tem-faltas', totalFaltas > 0);
  }
}

function createClassForm(aulaConfig, dataStr, index, isoDate, opcoes = {}) {
  const div = document.createElement('div');
  div.className = 'class-card';
  const visao = opcoes.visao || 'dia';

  const { turma, disciplina, escolaNome, periodos, periodosDetalhes, turno } = aulaConfig;

  const [d, m, y] = dataStr.split('/');
  // isoDate is passed via param agora

  // Verifica se já existe chamada registrada
  let chamadaExistente = null;
  if (disciplina.chamadas && disciplina.chamadas.length > 0) {
    chamadaExistente = disciplina.chamadas.find(c => normalizeDateStr(c.data) === isoDate);
  }

  const statusCard = RegistroConteudo.statusChamada(chamadaExistente);
  const totalFaltasCard = RegistroConteudo.contarFaltas(chamadaExistente);
  const recolhidoInicial = RegistroConteudo.deveRecolherCard(chamadaExistente, visao);
  div.classList.add(`status-${statusCard.codigo}`);
  if (chamadaExistente) {
    div.classList.add('completed');
  }
  if (recolhidoInicial) {
    div.classList.add('recolhido');
  }

  const matriculasComFalta = new Set(
    RegistroConteudo.matriculasComFalta(chamadaExistente).map(String)
  );

  const registroConteudo = chamadaExistente ? chamadaExistente.registroConteudo : '';
  const textBtnEnvio = chamadaExistente ? "Atualizar Registro" : "Enviar Registro";
  const idPeriodoAulaExistente = chamadaExistente ? chamadaExistente.idPeriodoAulaData : "";

  const alunos = disciplina.alunosEAulas?.alunos?.filter(a => a.situacao.id === 1 || a.situacao.id === 2) || [];

  alunos.sort((a, b) => {
    const numA = parseInt(a.nroNaTurma, 10);
    const numB = parseInt(b.nroNaTurma, 10);

    if (!isNaN(numA) && !isNaN(numB)) {
      if (numA !== numB) return numA - numB;
    } else if (!isNaN(numA)) {
      return -1;
    } else if (!isNaN(numB)) {
      return 1;
    }

    const nomeA = a.nomeAluno || a.nome || '';
    const nomeB = b.nomeAluno || b.nome || '';
    return nomeA.localeCompare(nomeB);
  });

  const formId = `form-${index}`;

  let studentsHtml = '';
  alunos.forEach(aluno => {
    const isInfrequente = state.infrequentes.includes(aluno.matricula);
    let isFalta = false;

    if (chamadaExistente) {
      isFalta = matriculasComFalta.has(String(aluno.matricula));
    } else {
      isFalta = isInfrequente;
    }

    const clsPresente = isFalta ? "" : "active";
    const clsFalta = isFalta ? "active" : "";

    studentsHtml += `
      <div class="student-row" data-matricula="${aluno.matricula}">
        <div class="student-info">
          <span class="student-number" style="margin-right: 10px; font-weight: bold; width: 20px; display: inline-block;">${aluno.nroNaTurma || '-'}</span>
          <span class="student-name">${aluno.nome}</span>
        </div>
        <div class="attendance-toggle">
          <button type="button" class="attendance-btn present ${clsPresente}">Presente</button>
          <button type="button" class="attendance-btn absent ${clsFalta}">Falta</button>
        </div>
      </div>
    `;
  });

  const qtPeriodos = periodos.length || 1;

  // --- Slider de sugestões do Plano de Aula (Autopreenchimento) ---
  let sliderHtml = '';
  let registroConteudoInicial = registroConteudo;

  const planosDaTurmaDisc = (state.planosDeAula || []).filter(p =>
    String(p.disciplinaId) === String(disciplina.id) &&
    String(p.serie) === String(turma.idSerie)
  );
  const todasAulasDosPlanos = planosDaTurmaDisc.flatMap(p => p.aulas || []).sort((a, b) => a.ordem - b.ordem);

  if (todasAulasDosPlanos.length > 0) {
    // Analisar histórico para autopreenchimento
    const historicoConteudos = (disciplina.chamadas || [])
      .filter(c => normalizeDateStr(c.data) !== normalizeDateStr(isoDate))
      .map(c => c.registroConteudo || '');

    const normalizeConteudo = texto => String(texto || '').trim().toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ');
    const objetosJaRegistrados = new Set(
      historicoConteudos.flatMap(conteudo =>
        conteudo.split(/\r?\n/).map(linha => normalizeConteudo(linha)).filter(Boolean)
      )
    );
    const indicesUsados = new Set();

    let highestUsedIndex = -1;
    todasAulasDosPlanos.forEach((aula, idx) => {
      const objText = normalizeConteudo(aula.objetoConhecimento);
      if (objText && objetosJaRegistrados.has(objText)) {
        indicesUsados.add(idx);
        highestUsedIndex = idx;
      }
    });

    let autoFillIndex = -1;
    if (!chamadaExistente) {
      if (highestUsedIndex >= 0 && highestUsedIndex < todasAulasDosPlanos.length - 1) {
        autoFillIndex = highestUsedIndex + 1;
      } else if (highestUsedIndex === -1) {
        autoFillIndex = 0;
      }

      if (autoFillIndex !== -1) {
        const nextAula = todasAulasDosPlanos[autoFillIndex];
        const hab = nextAula.habilidade ? `Habilidade: ${nextAula.habilidade}\n` : '';
        const est = nextAula.estrategia ? `Estratégia: ${nextAula.estrategia}\n` : '';
        const obj = nextAula.objetoConhecimento || '';
        registroConteudoInicial = `${obj}\n${hab}${est}`.trim();
      }
    }

    const chips = todasAulasDosPlanos.map((aula, idx) => {
      const isUsed = indicesUsados.has(idx);
      const isAutoFilled = idx === autoFillIndex;
      const extraClass = isUsed ? 'used-chip' : (isAutoFilled ? 'plano-chip--active' : '');
      const indicator = isUsed
        ? '<span class="plano-chip-used-indicator" title="Aula já registrada" aria-label="Aula já registrada"><i data-lucide="check"></i></span>'
        : '';

      return `
        <div class="plano-chip ${extraClass}" 
             data-form-index="${index}" 
             data-habilidade="${(aula.habilidade || '').replace(/"/g, '&quot;')}" 
             data-estrategia="${(aula.estrategia || '').replace(/"/g, '&quot;')}"
             data-objeto="${(aula.objetoConhecimento || '').replace(/"/g, '&quot;')}"
             title="${isUsed ? 'Aula já registrada. ' : ''}Estratégia: ${(aula.estrategia || '').replace(/"/g, '&quot;')}"
             role="button" tabindex="0" aria-label="Aula ${aula.ordem}: ${(aula.objetoConhecimento || '').replace(/"/g, '&quot;')}${isUsed ? ', já registrada' : ''}">
          ${indicator}<span class="plano-chip-num">Aula ${aula.ordem}</span>
          <span class="plano-chip-text">${aula.objetoConhecimento || '—'}</span>
        </div>
      `;
    }).join('');

    sliderHtml = `
      <div class="plano-sugestoes-wrapper">
        <span class="plano-sugestoes-label"><i data-lucide="lightbulb"></i> Sugestões do Plano</span>
        <div class="plano-chips-slider">${chips}</div>
      </div>
    `;
  }
  // --- Fim slider ---

  const corpoCardId = `class-card-body-${index}-${isoDate}`;
  const nomeAulaCard = `${turma.nome} - ${disciplina.nome}`;
  const acaoToggleCard = recolhidoInicial ? 'Expandir' : 'Recolher';
  // Na visão de dia o cartão fica expandido como antes, sem controle.
  // Semana/histórico ganham o controle; pendente começa expandido.
  const toggleCardHtml = visao === 'dia' ? '' : `
      <button type="button" class="class-card-toggle"
        aria-expanded="${String(!recolhidoInicial)}"
        aria-controls="${escapeHtml(corpoCardId)}"
        aria-label="${acaoToggleCard} cartão da aula ${escapeHtml(nomeAulaCard)}"
        data-aula="${escapeHtml(nomeAulaCard)}">
        <span class="class-card-toggle-label">${acaoToggleCard}</span>
        <i data-lucide="chevron-down"></i>
      </button>`;

  div.innerHTML = `
    <div class="class-header" style="justify-content: flex-start; align-items: center; gap: 10px;">
      <div style="flex-grow: 1; min-width: 0;">
        <h3 class="class-title"><span>${escapeHtml(turma.nome)} - ${escapeHtml(disciplina.nome)}</span><span class="class-status-badge class-status-badge--${statusCard.codigo}" title="${escapeHtml(statusCard.descricao)}">${escapeHtml(statusCard.rotulo)}</span></h3>
        <p class="class-meta">${escapeHtml(formatarDataCard(isoDate))} • ${escapeHtml(escolaNome)} • ${qtPeriodos} Período(s): ${escapeHtml(AulasPrevistas.formatarPeriodosComTurno(periodos, periodosDetalhes, turno))} <span class="class-faltas-resumo${totalFaltasCard > 0 ? ' tem-faltas' : ''}"${chamadaExistente ? '' : ' hidden'}>${chamadaExistente ? `• ${escapeHtml(RegistroConteudo.resumoFaltas(chamadaExistente))}` : ''}</span></p>
      </div>
      ${toggleCardHtml}
      <div class="dropdown" style="position: relative;">
        <button type="button" class="btn-icon dropdown-toggle" title="Opções" style="background:transparent; border:none; color:var(--text-muted);">
          <i data-lucide="more-vertical"></i>
        </button>
        <div class="dropdown-menu hidden">
          <button type="button" class="dropdown-item diario-classe-btn" data-id-turma="${turma.id}" data-id-disciplina="${disciplina.id}">
            <i data-lucide="file-text"></i> Gerar diário de classe
          </button>
          <button type="button" class="dropdown-item text-danger ignore-class-btn" data-id-turma="${turma.id}" data-id-disciplina="${disciplina.id}" data-iso-date="${isoDate}">
            <i data-lucide="eye-off"></i> Ignorar Pendência
          </button>
        </div>
      </div>
    </div>
    <div class="class-card-body" id="${escapeHtml(corpoCardId)}"${recolhidoInicial ? ' hidden' : ''}>
    ${sliderHtml}
    <div class="form-group">
      <label>Conteúdo da Aula</label>
      <textarea class="form-control" rows="3" id="conteudo-${index}" placeholder="Digite o conteúdo abordado ou observações...">${registroConteudoInicial}</textarea>
    </div>
    
    <div class="form-group">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
         <label style="margin-bottom: 0;">Lista de Presença</label>
         <button class="btn btn-sm btn-secondary toggle-attendance-btn" data-target="students-${index}"><i data-lucide="chevron-down"></i> Mostrar Alunos</button>
      </div>
      <div class="students-list" id="students-${index}" style="display: none;">
        ${studentsHtml}
      </div>
    </div>
    
    <div class="class-actions">
      <button class="btn btn-primary submit-attendance" 
        data-form-index="${index}" 
        data-id-turma="${turma.id}" 
        data-id-disciplina="${disciplina.id}" 
        data-qt-periodos="${qtPeriodos}" 
        data-data-str="${dataStr}"
        data-id-periodo-aula="${idPeriodoAulaExistente}">
        ${textBtnEnvio}
      </button>
    </div>
    </div>
  `;

  const toggleCard = div.querySelector('.class-card-toggle');
  if (toggleCard) {
    toggleCard.addEventListener('click', () => {
      definirCardAulaRecolhido(div, !div.classList.contains('recolhido'));
    });
  }

  // Event Listener do slider (auto-fill)
  div.querySelectorAll('.plano-chip').forEach(chip => {
    chip.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      chip.click();
    });
    chip.addEventListener('click', (e) => {
      const applyToForm = (targetDiv, formIndex, targetChip) => {
        const textarea = document.getElementById(`conteudo-${formIndex}`);
        if (!textarea) return;
        const habilidade = targetChip.dataset.habilidade ? `Habilidade: ${targetChip.dataset.habilidade}\n` : '';
        const estrategia = targetChip.dataset.estrategia ? `Estratégia: ${targetChip.dataset.estrategia}\n` : '';
        const objeto = targetChip.dataset.objeto || '';
        textarea.value = `${objeto}\n${habilidade}${estrategia}`.trim();
        targetChip.classList.add('plano-chip--active');
        setTimeout(() => targetChip.classList.remove('plano-chip--active'), 600);
        targetDiv.classList.add('has-changes');
      };

      // Aplica ao form atual
      applyToForm(div, index, chip);

      // Triple click logic para replicar
      if (e.detail === 3) {
        const targetObjeto = chip.dataset.objeto;
        if (!targetObjeto) return;

        const allCards = document.querySelectorAll('.class-card');
        let appliedCount = 0;

        allCards.forEach(card => {
          if (card === div) return; // já aplicado

          // Procura um chip idêntico (mesmo objeto de conhecimento) no card
          const chipsInCard = card.querySelectorAll('.plano-chip');
          let matchingChip = null;
          for (const c of chipsInCard) {
            if (c.dataset.objeto === targetObjeto) {
              matchingChip = c;
              break;
            }
          }

          if (matchingChip) {
            const cardFormIndex = matchingChip.dataset.formIndex;
            applyToForm(card, cardFormIndex, matchingChip);
            appliedCount++;
          }
        });

        if (appliedCount > 0) {
          showToast(`Conteúdo replicado para mais ${appliedCount} turma(s)!`, 'success');
        } else {
          showToast(`Nenhuma outra turma possui este mesmo plano no dia.`, 'error');
        }
      }
    });
  });
  // Drag-to-scroll no wrapper de sugestões
  const wrapper = div.querySelector('.plano-sugestoes-wrapper');
  if (wrapper) {
    let isDragging = false;
    let startX = 0;
    let startScrollLeft = 0;

    wrapper.addEventListener('mousedown', (e) => {
      isDragging = true;
      startX = e.pageX - wrapper.offsetLeft;
      startScrollLeft = wrapper.scrollLeft;
      wrapper.classList.add('plano-grabbing');
      e.preventDefault(); // Evita selecionar texto durante o arraste
    });

    wrapper.addEventListener('mouseleave', () => {
      isDragging = false;
      wrapper.classList.remove('plano-grabbing');
    });

    wrapper.addEventListener('mouseup', () => {
      isDragging = false;
      wrapper.classList.remove('plano-grabbing');
    });

    wrapper.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      const x = e.pageX - wrapper.offsetLeft;
      const walk = (x - startX) * 1.2; // Multiplicador de velocidade
      wrapper.scrollLeft = startScrollLeft - walk;
    });

    // Auto-scroll para a primeira aula não utilizada. Cartão recolhido
    // não tem geometria útil; o slider volta ao início ao expandir.
    setTimeout(() => {
      if (div.classList.contains('recolhido')) return;
      const firstUnused = wrapper.querySelector('.plano-chip:not(.used-chip)');
      if (firstUnused) {
        const wrapperRect = wrapper.getBoundingClientRect();
        const chipRect = firstUnused.getBoundingClientRect();
        // Calcula a posição exata baseada nas dimensões em tela
        const scrollAmount = wrapper.scrollLeft + (chipRect.left - wrapperRect.left) - 15;
        wrapper.scrollTo({ left: Math.max(0, scrollAmount), behavior: 'smooth' });
      }
    }, 150);
  }

  // Renderizar ícones nos elementos dinâmicos do card
  lucide.createIcons({ nodes: [div] });

  return div;
}

// --- Interação do Formulário ---

window.submitAttendance = async (formIndex, idTurma, idDisciplina, qtPeriodos, dataStr, idPeriodoAulaExistente, btn) => {
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Enviando...';

  try {
    const conteudo = document.getElementById(`conteudo-${formIndex}`).value;
    const studentsContainer = document.getElementById(`students-${formIndex}`);
    const rows = studentsContainer.querySelectorAll('.student-row');

    const alunoFaltas = [];

    // Gerar arrays de faltas completos baseados no qtPeriodos (ex: [1], [1, 2], [1, 2, 3])
    const arrFaltas = Array.from({ length: qtPeriodos }, (_, i) => i + 1);
    const faltasJustificadas = {};
    arrFaltas.forEach(f => faltasJustificadas[f.toString()] = false);

    rows.forEach(row => {
      const isAbsent = row.querySelector('.absent.active');
      const matricula = parseInt(row.dataset.matricula);

      if (isAbsent) {
        alunoFaltas.push({
          matricula: matricula,
          faltas: arrFaltas,
          faltasJustificadas: faltasJustificadas,
          ausenciaFisica: false
        });
      } else {
        alunoFaltas.push({
          matricula: matricula,
          ausenciaFisica: false
        });
      }
    });

    // Buscar chamadas existentes e dados para o payload
    // Na API, idCalenEstab e idSerie etc. Como construir?
    // Podemos tentar pegar da turma
    let turmaDados = state.escolas.flatMap(e => e.turmas).find(t => String(t.id) === String(idTurma));

    // Pegar o iso date (YYYY-MM-DD)
    const [d, m, y] = dataStr.split('/');
    const isoDate = `${y}-${m}-${d}`;

    const now = new Date();
    const dataVersaoLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

    const payload = {
      idTurma: idTurma,
      idDisciplina: idDisciplina,
      idRecHumano: state.idRecHumano,
      idCalenEstab: 0, // A API pode aceitar zerado se não soubermos
      idCurso: turmaDados.idCurso || 0,
      idSerie: turmaDados.idSerie || 0,
      data: isoDate,
      qtPeriodos: qtPeriodos,
      registroConteudo: conteudo || "Aula",
      alunoFaltas: alunoFaltas,
      dataVersao: dataVersaoLocal,
      alunoAusenteFisicamente: [],
      ctrDthInc: "",
      ctrDthAtu: ""
    };

    if (idPeriodoAulaExistente) {
      payload.idPeriodoAulaData = parseInt(idPeriodoAulaExistente);
    }

    // Tenta arrumar o idCalenEstab
    try {
      const disc = turmaDados.disciplinas.find(d => String(d.id) === String(idDisciplina));
      if (disc && disc.chamadas && disc.chamadas.length > 0) {
        payload.idCalenEstab = disc.chamadas[0].idCalenEstab;
      }
    } catch (e) { }

    console.log("Enviando payload:", payload);

    await registrarChamadaAula(
      idTurma,
      idDisciplina,
      isoDate,
      state.idRecHumano,
      payload
    );

    // Salvar localmente no state para persistir durante a mesma sessão sem F5
    const discToUpdate = turmaDados.disciplinas.find(d => String(d.id) === String(idDisciplina));
    if (discToUpdate) {
      if (!discToUpdate.chamadas) discToUpdate.chamadas = [];

      let existing = discToUpdate.chamadas.find(c => normalizeDateStr(c.data) === isoDate);
      if (existing) {
        existing.alunoFaltas = alunoFaltas;
        existing.registroConteudo = conteudo;
      } else {
        discToUpdate.chamadas.push({
          data: isoDate,
          alunoFaltas: alunoFaltas,
          registroConteudo: conteudo,
          qtPeriodos: payload.periodos ? payload.periodos.length : payload.qtPeriodos
        });
      }

      mapearAulasDaSemana(); // Reconstrói os mapas do calendário e histórico com os novos dados
    }

    showToast('Chamada registrada com sucesso!', 'success');

    // Atualiza imediatamente status/faltas do cartão, sem recolhê-lo:
    // quem acabou de salvar continua vendo o formulário para conferir.
    const card = btn.closest('.class-card');
    if (card) {
      atualizarResumoCardAula(card, {
        registroConteudo: conteudo,
        alunoFaltas: alunoFaltas
      });
      card.classList.remove('has-changes');
    }

    // Muda o texto original para não voltar para "Enviar Chamada"
    btn.textContent = 'Atualizar Registro';
    btn.disabled = false; // Permite re-enviar (atualizar) imediatamente sem refresh
    return; // Evita cair no caso de erro que restaura o texto antigo
  } catch (err) {
    console.error(err);
    showToast('Erro ao gravar: ' + err.message, 'error');
  }

  // O finally manual (apenas caso de erro executa para restaurar o disabled e o form)
  btn.disabled = false;
  btn.textContent = originalText;
};

// Event Delegation para Ignore
document.getElementById('classesList').addEventListener('click', async (e) => {
  const ignoreBtn = e.target.closest('.ignore-class-btn');
  if (ignoreBtn) {
    const btn = ignoreBtn;
    const isoDate = btn.dataset.isoDate;
    const key = `${btn.dataset.idTurma}-${btn.dataset.idDisciplina}`;

    if (!state.ignorados[isoDate]) {
      state.ignorados[isoDate] = [];
    }

    if (!state.ignorados[isoDate].includes(key)) {
      state.ignorados[isoDate].push(key);
      await chrome.storage.local.set({ escolaRsIgnorados: state.ignorados });
      showToast('Aula ignorada para essa data.', 'success');

      renderClassesForSelectedDay();
      renderCalendar(); // atualizar bolinhas do calendario
    }
  }
});

// --- Utilidades ---
function setLoading(isLoading, text = '') {
  const loading = document.getElementById('loading');
  const calendarLayout = document.getElementById('calendarContainer');
  const textEl = document.getElementById('loadingText');

  if (isLoading) {
    loading.classList.remove('hidden');
    calendarLayout.classList.add('hidden');
    textEl.textContent = text;
  } else {
    loading.classList.add('hidden');
    calendarLayout.classList.remove('hidden');
  }
}

function showToast(message, type = 'success') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;

  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 3500);
}

function formatDate(dateObj) {
  return `${String(dateObj.getDate()).padStart(2, '0')}/${String(dateObj.getMonth() + 1).padStart(2, '0')}/${dateObj.getFullYear()}`;
}

// --- Subsistema de Horários Customizados ---

function getCustomScheduleForDate(isoDate) {
  if (!state.horariosCustomizados || state.horariosCustomizados.length === 0) return null;
  // Ordena de forma decrescente pela data (do mais recente para o mais antigo)
  const sorted = [...state.horariosCustomizados].sort((a, b) => b.dataInicio.localeCompare(a.dataInicio));
  // O quadro vigente é o primeiro cuja data de início é menor ou igual à data consultada
  return sorted.find(h => h.dataInicio <= isoDate);
}

function aplicarPeriodosComTurno(aulaConfig, periodos, turno) {
  const siglaTurno = AulasPrevistas.normalizarSiglaTurno(turno) || aulaConfig.turno || null;
  aulaConfig.periodos = Array.isArray(periodos) && periodos.length > 0 ? periodos : [1];
  aulaConfig.turno = siglaTurno;
  aulaConfig.periodosDetalhes = aulaConfig.periodos.map(periodo => ({
    periodo,
    siglaTurno
  }));
  return aulaConfig;
}

function buildAulaConfigFromIds(idTurma, idDisc) {
  let aulaConfig = null;
  state.escolas.forEach(e => {
    e.turmas.forEach(t => {
      if (parseInt(t.id) === parseInt(idTurma)) {
        t.disciplinas.forEach(d => {
          if (parseInt(d.id) === parseInt(idDisc)) {
            const turno = AulasPrevistas.siglaTurnoUnica(d.listaAulasNaTurmaDisciplina);
            aulaConfig = {
              escolaNome: e.nome,
              idCalenEstab: null,
              turma: t,
              disciplina: d,
              periodos: [1], // Default
              periodosDetalhes: [{ periodo: 1, siglaTurno: turno }],
              turno
            };
          }
        });
      }
    });
  });
  return aulaConfig;
}

// --- Modal Logic ---

function formatarNumeroAulas(valor) {
  return valor === null || valor === undefined ? '—' : String(valor);
}

function formatarPercentualAulas(valor) {
  return valor === null || valor === undefined
    ? '—'
    : `${valor.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
}

function renderAulasPrevistasModal() {
  const container = document.getElementById('aulasPrevistasContent');
  if (!container) return;

  const { itens, totais } = AulasPrevistas.montarRelacao(state.escolas);
  if (itens.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <i data-lucide="calendar-x" style="width:48px;height:48px;margin:0 auto 10px;color:#cbd5e1;display:block;"></i>
        Nenhuma turma encontrada nos dados sincronizados.
      </div>`;
    lucide.createIcons({ nodes: [container] });
    return;
  }

  const itensPorEscola = new Map();
  itens.forEach(item => {
    if (!itensPorEscola.has(item.escolaNome)) itensPorEscola.set(item.escolaNome, []);
    itensPorEscola.get(item.escolaNome).push(item);
  });

  const escolasHtml = [...itensPorEscola.entries()].map(([escolaNome, itensEscola]) => `
    <section class="aulas-previstas-escola">
      <h3>${escapeHtml(escolaNome)}</h3>
      <div class="aulas-previstas-table-wrap">
        <table class="aulas-previstas-table">
          <thead>
            <tr>
              <th>Turma / Disciplina</th>
              <th style="text-align:center;">Previstas</th>
              <th style="text-align:center;">Dadas</th>
              <th style="text-align:center;">Faltantes</th>
              <th>Progresso</th>
              <th>Grade semanal</th>
            </tr>
          </thead>
          <tbody>
            ${itensEscola.map(item => {
              const percentual = item.percentual;
              const largura = percentual === null ? 0 : percentual;
              const grade = item.gradeTexto === '—'
                ? '—'
                : `${item.gradeTexto}${item.aulasSemanais ? ` · ${item.aulasSemanais} aula(s)/semana` : ''}`;
              return `
                <tr>
                  <td>
                    <div class="aulas-previstas-turma">${escapeHtml(item.turmaNome)}</div>
                    <div class="aulas-previstas-disciplina">${escapeHtml(item.disciplinaNome)}</div>
                  </td>
                  <td class="aulas-numero">${formatarNumeroAulas(item.previstas)}</td>
                  <td class="aulas-numero">${formatarNumeroAulas(item.executadas)}</td>
                  <td class="aulas-numero">${formatarNumeroAulas(item.faltantes)}</td>
                  <td>
                    <div class="aulas-previstas-progress" aria-label="Progresso de ${escapeHtml(item.turmaNome)}">
                      <span class="aulas-previstas-progress-label">${formatarPercentualAulas(percentual)}</span>
                      <div class="aulas-previstas-progress-bar" aria-hidden="true">
                        <div class="aulas-previstas-progress-fill" style="width: ${largura}%;"></div>
                      </div>
                    </div>
                  </td>
                  <td class="aulas-previstas-grade">${escapeHtml(grade)}</td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `).join('');

  container.innerHTML = `
    <div class="aulas-previstas-summary" aria-label="Resumo geral de aulas">
      <div class="aulas-previstas-summary-card">
        <span class="aulas-previstas-summary-label">Previstas</span>
        <span class="aulas-previstas-summary-value">${formatarNumeroAulas(totais.previstas)}</span>
      </div>
      <div class="aulas-previstas-summary-card">
        <span class="aulas-previstas-summary-label">Dadas</span>
        <span class="aulas-previstas-summary-value">${formatarNumeroAulas(totais.executadas)}</span>
      </div>
      <div class="aulas-previstas-summary-card">
        <span class="aulas-previstas-summary-label">Faltantes</span>
        <span class="aulas-previstas-summary-value">${formatarNumeroAulas(totais.faltantes)}</span>
      </div>
      <div class="aulas-previstas-summary-card">
        <span class="aulas-previstas-summary-label">Progresso</span>
        <span class="aulas-previstas-summary-value">${formatarPercentualAulas(totais.percentual)}</span>
      </div>
    </div>
    ${escolasHtml}
  `;
}

function openAulasPrevistasModal() {
  const modal = document.getElementById('aulasPrevistasModal');
  if (!modal) return;
  state.aulasPrevistasUltimoFoco = document.activeElement;
  renderAulasPrevistasModal();
  modal.classList.remove('hidden');
  document.getElementById('btnCloseAulasPrevistasModal')?.focus();
}

function closeAulasPrevistasModal() {
  const modal = document.getElementById('aulasPrevistasModal');
  if (!modal || modal.classList.contains('hidden')) return;
  modal.classList.add('hidden');
  if (state.aulasPrevistasUltimoFoco && typeof state.aulasPrevistasUltimoFoco.focus === 'function') {
    state.aulasPrevistasUltimoFoco.focus();
  }
  state.aulasPrevistasUltimoFoco = null;
}

// --- Modal de Geração do Diário de Classe ---

function setDiarioClasseStatus(mensagem, tipo = 'info') {
  const status = document.getElementById('diarioClasseStatus');
  if (!status) return;
  if (!mensagem) {
    status.textContent = '';
    status.className = 'diario-classe-status hidden';
    return;
  }
  status.textContent = mensagem;
  status.className = `diario-classe-status ${tipo}`;
}

const DIARIO_CLASSE_PREFERENCIA_KEY = 'escolaRsDiarioClassePreferencia';
const DIARIO_CLASSE_SECOES = [
  ['diarioSecaoChamada', 'chamada'],
  ['diarioSecaoRegistros', 'registros'],
  ['diarioSecaoAproveitamentos', 'aproveitamentos'],
];

function secoesDiarioClasseSelecionadas() {
  const secoes = {};
  DIARIO_CLASSE_SECOES.forEach(([id, chave]) => {
    secoes[chave] = Boolean(document.getElementById(id)?.checked);
  });
  return secoes;
}

function periodoDiarioClasseSelecionado() {
  return state.diarioClassePeriodos.find(
    p => String(p.idPeriodoAval) === String(state.diarioClassePeriodoSelecionado)) || null;
}

function atualizarResumoDiarioClasse() {
  const resumo = document.getElementById('diarioClasseResumo');
  if (!resumo) return;
  const item = itemDiarioClasseSelecionado();
  const periodo = periodoDiarioClasseSelecionado();
  const texto = DiarioClasse.montarResumoDiario({
    turmaNome: item?.turmaNome,
    disciplinaNome: item?.disciplinaNome,
    periodoDescricao: periodo?.descricao,
    secoes: secoesDiarioClasseSelecionadas(),
  });
  resumo.textContent = texto;
  resumo.classList.toggle('hidden', !texto);
}

function atualizarBotoesDiarioClasse() {
  const ocupado = state.diarioClasseCarregando || state.diarioClasseGerando;
  const semSecoes = DiarioClasse.contarSecoes(secoesDiarioClasseSelecionadas()) === 0;
  const btnGerar = document.getElementById('btnGerarDiarioClasse');
  if (btnGerar) {
    btnGerar.disabled = ocupado || semSecoes || !periodoDiarioClasseSelecionado();
    btnGerar.innerHTML = state.diarioClasseGerando && !state.diarioClasseGerandoTodos
      ? '<span class="diario-classe-spinner" aria-hidden="true"></span> Gerando...'
      : '<i data-lucide="download"></i> Gerar';
    lucide.createIcons({ nodes: [btnGerar] });
  }
  const btnTodos = document.getElementById('btnGerarTodosDiarioClasse');
  if (btnTodos) {
    btnTodos.disabled = ocupado || semSecoes || state.diarioClassePeriodos.length === 0;
    btnTodos.innerHTML = state.diarioClasseGerandoTodos
      ? '<span class="diario-classe-spinner" aria-hidden="true"></span> Gerando todos...'
      : '<i data-lucide="files"></i> Gerar todos os trimestres';
    lucide.createIcons({ nodes: [btnTodos] });
  }
  // Validação imediata: sem nenhuma seção, avisa e mantém Gerar travado.
  const modalAberto = !document.getElementById('diarioClasseModal')?.classList.contains('hidden');
  if (semSecoes && !ocupado && modalAberto) {
    setDiarioClasseStatus('Selecione ao menos uma seção do diário.', 'error');
  }
  const selectTurma = document.getElementById('diarioTurmaDisciplina');
  if (selectTurma) selectTurma.disabled = state.diarioClasseGerando;
  const selectProfessor = document.getElementById('diarioProfessor');
  if (selectProfessor) selectProfessor.disabled = state.diarioClasseGerando;
  document.querySelectorAll('.diario-classe-periodo-chip').forEach(chip => {
    chip.disabled = ocupado;
  });
  DIARIO_CLASSE_SECOES.forEach(([id]) => {
    const checkbox = document.getElementById(id);
    if (checkbox) checkbox.disabled = state.diarioClasseGerando;
  });
}

function renderizarPeriodosDiarioClasse() {
  const container = document.getElementById('diarioPeriodo');
  if (!container) return;
  container.innerHTML = state.diarioClassePeriodos.map(periodo => {
    const selecionado = String(periodo.idPeriodoAval) ===
      String(state.diarioClassePeriodoSelecionado);
    return `
      <button type="button" class="diario-classe-periodo-chip${selecionado ? ' selecionado' : ''}"
        role="radio" aria-checked="${selecionado}"
        data-id-periodo="${escapeHtml(periodo.idPeriodoAval)}">${escapeHtml(periodo.descricao)}</button>
    `;
  }).join('');
}

function selecionarPeriodoDiarioClasse(idPeriodoAval) {
  state.diarioClassePeriodoSelecionado = idPeriodoAval;
  renderizarPeriodosDiarioClasse();
  atualizarResumoDiarioClasse();
  atualizarBotoesDiarioClasse();
  salvarPreferenciaDiarioClasse();
}

/**
 * Lembra a última escolha do modal (turma/disciplina, período e seções)
 * para reabrir já pronto no fechamento do trimestre. Só ids e
 * booleanos, sem nomes nem dados de alunos.
 */
function salvarPreferenciaDiarioClasse() {
  const item = itemDiarioClasseSelecionado();
  if (!item) return;
  const preferencia = {
    turmaId: item.turmaId,
    disciplinaId: item.disciplinaId,
    idPeriodoAval: state.diarioClassePeriodoSelecionado ??
      state.diarioClassePreferencia?.idPeriodoAval ?? null,
    secoes: secoesDiarioClasseSelecionadas(),
  };
  state.diarioClassePreferencia = preferencia;
  try {
    chrome.storage.local.set({ [DIARIO_CLASSE_PREFERENCIA_KEY]: preferencia });
  } catch {
    // Sem storage, o modal apenas abre com os padrões na próxima vez.
  }
}

async function carregarPreferenciaDiarioClasse() {
  try {
    const dados = await chrome.storage.local.get([DIARIO_CLASSE_PREFERENCIA_KEY]);
    state.diarioClassePreferencia = DiarioClasse.normalizarPreferenciaDiario(
      dados?.[DIARIO_CLASSE_PREFERENCIA_KEY]);
  } catch {
    state.diarioClassePreferencia = null;
  }
  return state.diarioClassePreferencia;
}

function itemDiarioClasseSelecionado() {
  const select = document.getElementById('diarioTurmaDisciplina');
  const indice = Number(select?.value);
  return Number.isInteger(indice) ? state.diarioClasseItens[indice] || null : null;
}

function preencherTurmasDiarioClasse(preselecao) {
  const select = document.getElementById('diarioTurmaDisciplina');
  if (!select) return;
  state.diarioClasseItens = DiarioClasse.listarTurmasDisciplinas(state.escolas);

  const itensPorEscola = new Map();
  state.diarioClasseItens.forEach((item, indice) => {
    if (!itensPorEscola.has(item.escolaNome)) itensPorEscola.set(item.escolaNome, []);
    itensPorEscola.get(item.escolaNome).push({ item, indice });
  });

  select.innerHTML = [...itensPorEscola.entries()].map(([escolaNome, itens]) => `
    <optgroup label="${escapeHtml(escolaNome)}">
      ${itens.map(({ item, indice }) => `
        <option value="${indice}">${escapeHtml(item.turmaNome)} - ${escapeHtml(item.disciplinaNome)}</option>
      `).join('')}
    </optgroup>
  `).join('');

  // Pré-seleção explícita (botão da turma) vence a última escolha lembrada.
  const alvo = preselecao || state.diarioClassePreferencia;
  if (alvo) {
    const indice = state.diarioClasseItens.findIndex(item =>
      String(item.turmaId) === String(alvo.turmaId) &&
      String(item.disciplinaId) === String(alvo.disciplinaId));
    if (indice >= 0) select.value = String(indice);
  }
}

async function carregarPeriodosDiarioClasse() {
  state.diarioClasseRequisicao++;
  const item = itemDiarioClasseSelecionado();
  const grupoProfessor = document.getElementById('diarioProfessorGroup');
  const selectProfessor = document.getElementById('diarioProfessor');
  state.diarioClassePeriodos = [];
  state.diarioClasseProfessores = [];
  state.diarioClassePeriodoSelecionado = null;
  state.diarioClasseCarregando = false;
  renderizarPeriodosDiarioClasse();
  atualizarResumoDiarioClasse();
  grupoProfessor?.classList.add('hidden');

  if (!item) {
    setDiarioClasseStatus('Nenhuma turma encontrada nos dados sincronizados.', 'error');
    atualizarBotoesDiarioClasse();
    return;
  }
  if (state.idRecHumano == null) {
    setDiarioClasseStatus('Professor não identificado. Recarregue a página após sincronizar.', 'error');
    atualizarBotoesDiarioClasse();
    return;
  }

  const requisicao = ++state.diarioClasseRequisicao;
  state.diarioClasseCarregando = true;
  setDiarioClasseStatus('Carregando períodos...', 'info');
  atualizarBotoesDiarioClasse();
  try {
    const resposta = await listarPeriodosTurmaDiario(item.turmaId, item.disciplinaId, state.idRecHumano);
    // Se o usuário trocou de turma durante a chamada, ignora a resposta antiga.
    if (requisicao !== state.diarioClasseRequisicao) return;

    state.diarioClassePeriodos = DiarioClasse.normalizarPeriodos(resposta);
    state.diarioClasseProfessores = DiarioClasse.normalizarProfessores(resposta);

    // Chip pré-selecionado: última escolha lembrada, senão o trimestre
    // atual estimado pela data, senão o primeiro período.
    const padrao = DiarioClasse.escolherPeriodoPadrao(state.diarioClassePeriodos, {
      idLembrado: state.diarioClassePreferencia?.idPeriodoAval,
    });
    state.diarioClassePeriodoSelecionado = padrao?.idPeriodoAval ?? null;
    renderizarPeriodosDiarioClasse();
    atualizarResumoDiarioClasse();

    // Como no portal, o seletor de professor só aparece com mais de um
    // professor na turma/disciplina; o padrão é o professor logado.
    if (state.diarioClasseProfessores.length > 1 && selectProfessor) {
      const escolhido = DiarioClasse.escolherProfessor(
        state.diarioClasseProfessores, state.idRecHumano);
      selectProfessor.innerHTML = state.diarioClasseProfessores.map(id => `
        <option value="${escapeHtml(id)}">${String(id) === String(state.idRecHumano) ? 'Eu (professor logado)' : `Professor ${escapeHtml(id)}`}</option>
      `).join('');
      selectProfessor.value = String(escolhido ?? state.diarioClasseProfessores[0]);
      grupoProfessor?.classList.remove('hidden');
    }

    if (state.diarioClassePeriodos.length === 0) {
      setDiarioClasseStatus('Nenhum período disponível para esta turma/disciplina.', 'error');
    } else {
      setDiarioClasseStatus('');
    }
  } catch (err) {
    if (requisicao === state.diarioClasseRequisicao) {
      setDiarioClasseStatus('Erro ao carregar períodos: ' + err.message, 'error');
    }
  } finally {
    if (requisicao === state.diarioClasseRequisicao) {
      state.diarioClasseCarregando = false;
      atualizarBotoesDiarioClasse();
    }
  }
}

async function openDiarioClasseModal(preselecao) {
  const modal = document.getElementById('diarioClasseModal');
  if (!modal) return;
  state.diarioClasseUltimoFoco = document.activeElement;
  // Última escolha lembrada; a pré-seleção explícita vence na turma.
  await carregarPreferenciaDiarioClasse();
  preencherTurmasDiarioClasse(preselecao);
  // Seções lembradas, ou todas marcadas por padrão, como no portal.
  const secoesLembradas = state.diarioClassePreferencia?.secoes;
  DIARIO_CLASSE_SECOES.forEach(([id, chave]) => {
    const checkbox = document.getElementById(id);
    if (checkbox) checkbox.checked = secoesLembradas ? secoesLembradas[chave] : true;
  });
  setDiarioClasseStatus('');
  atualizarResumoDiarioClasse();
  modal.classList.remove('hidden');
  lucide.createIcons({ nodes: [modal] });
  document.getElementById('diarioTurmaDisciplina')?.focus();
  carregarPeriodosDiarioClasse();
}

function closeDiarioClasseModal() {
  const modal = document.getElementById('diarioClasseModal');
  if (!modal || modal.classList.contains('hidden')) return;
  modal.classList.add('hidden');
  if (state.diarioClasseUltimoFoco && typeof state.diarioClasseUltimoFoco.focus === 'function') {
    state.diarioClasseUltimoFoco.focus();
  }
  state.diarioClasseUltimoFoco = null;
}

function baixarPdfDiarioClasse(pdfBase64, nomeArquivo) {
  const bytes = DiarioClasse.base64ParaBytes(pdfBase64);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function contextoGeracaoDiarioClasse() {
  const item = itemDiarioClasseSelecionado();
  if (!item) {
    setDiarioClasseStatus('Selecione a turma/disciplina e o período.', 'error');
    return null;
  }
  const selectProfessor = document.getElementById('diarioProfessor');
  const idRecHumano = state.diarioClasseProfessores.length > 1 && selectProfessor?.value
    ? selectProfessor.value
    : DiarioClasse.escolherProfessor(state.diarioClasseProfessores, state.idRecHumano);
  if (idRecHumano == null) {
    setDiarioClasseStatus('Selecione o professor do diário.', 'error');
    return null;
  }
  const secoes = secoesDiarioClasseSelecionadas();
  if (DiarioClasse.contarSecoes(secoes) === 0) {
    setDiarioClasseStatus('Selecione ao menos uma seção do diário.', 'error');
    atualizarBotoesDiarioClasse();
    return null;
  }
  return { item, idRecHumano, secoes };
}

/**
 * Gera e baixa o PDF de um período. Devolve o nome do arquivo em caso
 * de sucesso; lança Error com a mensagem do servidor em caso de falha,
 * para quem chamou decidir como mostrar (um a um ou em lote).
 */
async function gerarEBaixarDiarioClasse({ item, idRecHumano, secoes }, periodo) {
  let resposta;
  try {
    resposta = await gerarDiarioClasse({
      turmaId: item.turmaId,
      disciplinaId: item.disciplinaId,
      idRecHumano,
      idPeriodoAval: periodo.idPeriodoAval,
      chamada: secoes.chamada,
      registros: secoes.registros,
      aproveitamentos: secoes.aproveitamentos
    });
  } catch (err) {
    throw new Error('Erro ao gerar o diário: ' + err.message);
  }
  const resultado = DiarioClasse.interpretarResposta(resposta);
  if (!resultado.ok) throw new Error(resultado.mensagem);
  const nomeArquivo = DiarioClasse.nomeArquivoDiario({
    turmaNome: item.turmaNome,
    disciplinaNome: item.disciplinaNome,
    periodoDescricao: periodo.descricao,
    turmaId: item.turmaId,
    idPeriodoAval: periodo.idPeriodoAval
  });
  baixarPdfDiarioClasse(resultado.pdf, nomeArquivo);
  return nomeArquivo;
}

async function gerarDiarioClasseSelecionado() {
  if (state.diarioClasseGerando || state.diarioClasseCarregando) return;
  const periodo = periodoDiarioClasseSelecionado();
  if (!periodo) {
    setDiarioClasseStatus('Selecione a turma/disciplina e o período.', 'error');
    return;
  }
  const contexto = contextoGeracaoDiarioClasse();
  if (!contexto) return;

  state.diarioClasseGerando = true;
  setDiarioClasseStatus('Gerando o diário de classe...', 'info');
  atualizarBotoesDiarioClasse();
  try {
    const nomeArquivo = await gerarEBaixarDiarioClasse(contexto, periodo);
    salvarPreferenciaDiarioClasse();
    // Modal continua aberto para gerar outro diário em seguida.
    setDiarioClasseStatus(`Diário baixado: ${nomeArquivo}`, 'success');
    showToast('Diário de classe gerado!', 'success');
  } catch (err) {
    setDiarioClasseStatus(err.message, 'error');
    showToast(err.message, 'error');
  } finally {
    state.diarioClasseGerando = false;
    atualizarBotoesDiarioClasse();
  }
}

/**
 * Gera os PDFs de todos os períodos carregados, um após o outro, com
 * progresso no status. Se um falhar, para e informa qual período
 * falhou (os anteriores já foram baixados).
 */
async function gerarTodosDiariosClasse() {
  if (state.diarioClasseGerando || state.diarioClasseCarregando) return;
  if (state.diarioClassePeriodos.length === 0) {
    setDiarioClasseStatus('Nenhum período disponível para esta turma/disciplina.', 'error');
    return;
  }
  const contexto = contextoGeracaoDiarioClasse();
  if (!contexto) return;

  const periodos = [...state.diarioClassePeriodos];
  state.diarioClasseGerando = true;
  state.diarioClasseGerandoTodos = true;
  atualizarBotoesDiarioClasse();
  let baixados = 0;
  try {
    for (const periodo of periodos) {
      setDiarioClasseStatus(
        `Gerando ${baixados + 1} de ${periodos.length}: ${periodo.descricao}...`, 'info');
      try {
        await gerarEBaixarDiarioClasse(contexto, periodo);
      } catch (err) {
        const mensagem = baixados > 0
          ? `${baixados} diário(s) baixado(s). Falhou no ${periodo.descricao}: ${err.message}`
          : `Falhou no ${periodo.descricao}: ${err.message}`;
        setDiarioClasseStatus(mensagem, 'error');
        showToast(mensagem, 'error');
        return;
      }
      baixados++;
    }
    salvarPreferenciaDiarioClasse();
    setDiarioClasseStatus(
      `Diários baixados: ${baixados} de ${periodos.length} trimestres.`, 'success');
    showToast('Diários de classe gerados!', 'success');
  } finally {
    state.diarioClasseGerando = false;
    state.diarioClasseGerandoTodos = false;
    atualizarBotoesDiarioClasse();
  }
}

function openSettingsModal() {
  document.getElementById('viewScheduleModal').classList.add('hidden');
  document.getElementById('settingsModal').classList.remove('hidden');
  renderSchedulesList();
}

function openViewScheduleModal() {
  document.getElementById('viewScheduleModal').classList.remove('hidden');
  renderActiveScheduleView();
}

function renderActiveScheduleView() {
  const container = document.getElementById('activeScheduleGridContainer');
  const todayIso = new Date().toISOString().split('T')[0];
  const customSchedule = getCustomScheduleForDate(todayIso);

  let activeAulas = [];
  if (customSchedule) {
    activeAulas = customSchedule.aulas;
  } else {
    // Extrai horários a partir do default (listaAulasNaTurmaDisciplina)
    state.escolas.forEach(e => {
      e.turmas.forEach(t => {
        t.disciplinas.forEach(d => {
          const arr = d.listaAulasNaTurmaDisciplina || [];
          arr.forEach(ac => {
            if (ac.siglaTurno && typeof ac.siglaTurno === 'string') {
              activeAulas.push({
                diaSemana: ac.diaSemana - 1, // Torna 1=Seg a 5=Sex
                periodos: [ac.periodoAula],
                turno: ac.siglaTurno.charAt(0).toUpperCase(),
                turmaNome: t.nome,
                discNome: d.nome,
                escolaNome: e.nome
              });
            }
          });
        });
      });
    });
  }

  const shifts = ['M', 'T', 'N'];
  const shiftNames = { 'M': 'Manhã', 'T': 'Tarde', 'N': 'Noite' };

  const subtleColors = ['#f0fdf4', '#eff6ff', '#fff7ed', '#faf5ff', '#fef2f2', '#ecfdf5', '#fefce8', '#f8fafc'];
  const escColorsMap = {};
  let colorIndex = 0;

  let html = '';

  shifts.forEach(shift => {
    let hasClasses = false;
    const lookup = { 1: {}, 2: {}, 3: {}, 4: {}, 5: {} };

    activeAulas.forEach(a => {
      let currentTurno = a.turno || 'M';
      if (currentTurno === shift) {
        let tName = a.turmaNome;
        let dName = a.discNome;
        let eName = a.escolaNome;

        // Se vier de cronograma customizado, resgatar os nomes
        if (!tName && a.idTurma) {
          let found = false;
          state.escolas.forEach(e => {
            if (found) return;
            const ft = e.turmas.find(tx => tx.id == a.idTurma);
            if (ft) {
              tName = ft.nome;
              eName = e.nome;
              const fd = ft.disciplinas.find(dx => dx.id == a.idDisciplina);
              if (fd) dName = fd.nome;
              found = true;
            }
          });
        }

        if (!tName) tName = "Aula";
        if (!dName) dName = "";
        if (!eName) eName = "Escola Desconhecida";

        if (!escColorsMap[eName]) {
          escColorsMap[eName] = subtleColors[colorIndex % subtleColors.length];
          colorIndex++;
        }

        const bgColor = escColorsMap[eName];

        a.periodos.forEach(p => {
          hasClasses = true;
          if (lookup[a.diaSemana]) {
            lookup[a.diaSemana][p] = `<div style="background:${bgColor}; padding:4px 2px; border-radius:4px; border:1px solid #e2e8f0; line-height:1.2; height:100%;">
                <strong style="font-size:0.8rem; color:#1e293b;">${tName.substring(0, 18)}</strong><br>
                <span style="font-size:0.7rem; color:#475569;">${dName.substring(0, 25)}</span>
             </div>`;
          }
        });
      }
    });

    if (!hasClasses) return;

    html += `
      <div class="shift-grid-container" style="margin-bottom: 25px;">
        <h3 style="margin-bottom: 10px; padding-bottom: 5px; border-bottom: 2px solid #e2e8f0; color: #334155; display:inline-flex; align-items:center; gap:6px; font-size:1.1rem;">
          <i data-lucide="${shift === 'M' ? 'sun' : (shift === 'T' ? 'cloud-sun' : 'moon')}"></i> Turno da ${shiftNames[shift]}
        </h3>
        <table class="grid-table" style="table-layout: fixed; width: 100%;">
          <thead>
            <tr style="font-size: 0.85rem; color:#64748b;">
              <th style="width: 55px; text-align: center;">P</th>
              <th>Segunda</th>
              <th>Terça</th>
              <th>Quarta</th>
              <th>Quinta</th>
              <th>Sexta</th>
            </tr>
          </thead>
          <tbody>
            ${[1, 2, 3, 4, 5, 6].map(per => `
              <tr>
                <td style="text-align: center; font-weight: bold; background: #f1f5f9; color:#475569;">${per}º</td>
                ${[1, 2, 3, 4, 5].map(day => {
      const content = (lookup[day] && lookup[day][per]) ? lookup[day][per] : '<span style="color:#e2e8f0;">-</span>';
      return `<td style="padding: 4px; text-align:center; vertical-align:middle; height:48px;">${content}</td>`;
    }).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  });

  if (!html) {
    html = `<div class="empty-state" style="margin-top:40px;">
        <i data-lucide="calendar-x" style="width:48px;height:48px;margin:0 auto 10px;color:#cbd5e1;display:block;"></i>
        Nenhum horário cadastrado para a sua grade vigente. Adicione horários clicando em Configurar.
      </div>`;
  } else {
    // Build legend
    const escNames = Object.keys(escColorsMap);
    if (escNames.length > 0) {
      let legendHtml = `<div style="margin-top: 10px; padding-top: 15px; border-top: 1px dashed #e2e8f0; font-size: 0.85rem; color: #64748b;">
        <div style="margin-bottom: 8px; font-weight: 500;">Legenda de Escolas:</div>
        <div style="display:flex; flex-wrap:wrap; gap: 15px;">`;
      escNames.forEach(en => {
        legendHtml += `<div style="display:inline-flex; align-items:center; gap:6px;">
            <div style="width:14px; height:14px; border-radius:3px; background:${escColorsMap[en]}; border:1px solid #cbd5e1;"></div>
            <span>${en}</span>
         </div>`;
      });
      legendHtml += `</div></div>`;
      html += legendHtml;
    }
  }

  container.innerHTML = html;
  lucide.createIcons({ nodes: [container] });
}

function renderSchedulesList() {
  const container = document.getElementById('schedulesList');
  document.getElementById('scheduleFormContainer').classList.add('hidden');
  container.classList.remove('hidden');
  container.innerHTML = '<h3 style="margin-bottom: 15px;">Quadros de Horários Ativos</h3>';

  if (!state.horariosCustomizados || state.horariosCustomizados.length === 0) {
    container.innerHTML += '<p class="empty-state">Nenhum quadro de horários configurado. O sistema usará o padrão sincronizado da Seduc.</p>';
    return;
  }

  // Ordena por vigência (do mais recente para o mais antigo)
  state.horariosCustomizados.sort((a, b) => new Date(b.dataInicio) - new Date(a.dataInicio));
  chrome.storage.local.set({ escolaRsHorariosCustomizados: state.horariosCustomizados });

  state.horariosCustomizados.forEach((h, index) => {
    const div = document.createElement('div');
    div.className = 'schedule-item';

    div.innerHTML = `
      <div class="schedule-item-header" style="display: flex; flex-direction: column; gap: 10px;">
        <span style="font-weight: 600; font-size: 1.1em; color: #2d3748;">${h.nome} <small style="font-weight: normal; color: #718096;">(Vigente a partir de ${h.dataInicio.split('-').reverse().join('/')})</small></span>
        <div class="class-actions" style="display: flex; gap: 10px; margin-top: 5px;">
          <button class="btn btn-secondary form-action-btn" data-action="duplicateSchedule" data-index="${index}"><i data-lucide="copy"></i> Duplicar</button>
          <button class="btn btn-secondary form-action-btn" data-action="editSchedule" data-index="${index}"><i data-lucide="pencil"></i> Editar</button>
          <button class="btn btn-danger form-action-btn" data-action="deleteSchedule" data-index="${index}"><i data-lucide="trash-2"></i> Remover</button>
        </div>
      </div>
    `;
    container.appendChild(div);
  });
  lucide.createIcons({ nodes: [container] });
}

window.deleteSchedule = async (index) => {
  if (confirm('Tem certeza que deseja remover este quadro de horário da sua extensão?')) {
    state.horariosCustomizados.splice(index, 1);
    await chrome.storage.local.set({ escolaRsHorariosCustomizados: state.horariosCustomizados });
    renderSchedulesList();
  }
};

window.duplicateSchedule = async (index) => {
  const original = state.horariosCustomizados[index];
  const copy = JSON.parse(JSON.stringify(original)); // Deep copy

  copy.id = Date.now().toString();
  copy.nome = copy.nome + ' (Cópia)';

  state.horariosCustomizados.push(copy);
  await chrome.storage.local.set({ escolaRsHorariosCustomizados: state.horariosCustomizados });

  showToast('Quadro duplicado com sucesso!', 'success');
  renderSchedulesList();
};

function showNewScheduleForm() {
  document.getElementById('schedulesList').classList.add('hidden');
  const container = document.getElementById('scheduleFormContainer');
  container.classList.remove('hidden');

  let options = '<option value="">-- Selecione Turma e Disciplina --</option>';
  state.escolas.forEach(e => {
    e.turmas.forEach(t => {
      t.disciplinas.forEach(d => {
        options += `<option value="${t.id}|${d.id}">${t.nome} - ${e.nome} - ${d.nome}</option>`;
      });
    });
  });

  container.innerHTML = `
    <h3 style="margin-bottom: 20px;">Criar Novo Quadro de Horário</h3>
    <div style="display:flex; gap:15px; margin-top:15px;">
      <div class="form-group" style="flex:2;">
        <label>Nome do Semestre/Quadro</label>
        <input type="text" id="schNome" class="form-control" placeholder="Ex: Ajuste após paralisação">
      </div>
      <div class="form-group" style="flex:1;">
        <label>Início da Vigência</label>
        <input type="date" id="schDataInicio" class="form-control">
      </div>
    </div>
    
    <div class="form-grid-creator" style="margin-top: 20px;">
      <h4 style="margin-bottom: 10px;">Quadro Semanal por Turno</h4>
      
      <div class="shift-tabs" style="display:flex; gap:10px; margin-bottom: 15px; border-bottom: 1px solid #e2e8f0; padding-bottom: 5px;">
        <button class="btn shift-tab-btn active form-action-btn" data-target="grid-M" data-action="switchShiftTab" style="flex:1;"><i data-lucide="sun"></i> Manhã</button>
        <button class="btn shift-tab-btn form-action-btn" data-target="grid-T" data-action="switchShiftTab" style="flex:1; background:#f1f5f9; color:#555;"><i data-lucide="cloud-sun"></i> Tarde</button>
        <button class="btn shift-tab-btn form-action-btn" data-target="grid-N" data-action="switchShiftTab" style="flex:1; background:#f1f5f9; color:#555;"><i data-lucide="moon"></i> Noite</button>
      </div>
      
      ${['M', 'T', 'N'].map(shift => `
        <div id="grid-${shift}" class="shift-grid-container ${shift !== 'M' ? 'hidden' : ''}">
          <table class="grid-table template-schedule-grid" data-turno="${shift}" style="table-layout: fixed; width: 100%;">
            <thead>
              <tr style="font-size: 0.85rem;">
                <th style="width: 50px; text-align: center;">P</th>
                <th>Segunda</th>
                <th>Terça</th>
                <th>Quarta</th>
                <th>Quinta</th>
                <th>Sexta</th>
              </tr>
            </thead>
            <tbody>
              ${[1, 2, 3, 4, 5, 6].map(per => `
                <tr>
                  <td style="text-align: center; font-weight: bold; background: #fafafa;">${per}º</td>
                  ${[1, 2, 3, 4, 5].map(day => `
                    <td style="padding: 2px;">
                      <select class="form-control schedule-cell-select" data-turno="${shift}" data-dia="${day}" data-periodo="${per}" style="width: 100%; padding: 4px; font-size: 0.75rem; border: 1px solid transparent; cursor: pointer; height: 100%;">
                        ${options}
                      </select>
                    </td>
                  `).join('')}
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `).join('')}
    </div>

    <div class="class-actions" style="justify-content: flex-start; gap: 15px; margin-top:20px;">
      <button class="btn btn-primary form-action-btn" data-action="saveNewSchedule">Salvar Quadro Definitivo</button>
      <button class="btn btn-secondary form-action-btn" data-action="renderSchedulesList">Cancelar</button>
    </div>
  `;

  window._editingScheduleId = null;
  // Limpar selections primeiro
  document.querySelectorAll('.schedule-cell-select').forEach(sel => sel.value = "");

  // Auto-preencher com horários padrão da Procergs
  state.escolas.forEach(e => {
    e.turmas.forEach(t => {
      t.disciplinas.forEach(d => {
        const listaAulas = d.listaAulasNaTurmaDisciplina || [];
        listaAulas.forEach(aulaConfig => {
          const day = aulaConfig.diaSemana - 1; // 2=Seg -> 1, 6=Sex -> 5
          const per = aulaConfig.periodoAula;

          let shift = "";
          if (aulaConfig.siglaTurno && typeof aulaConfig.siglaTurno === 'string') {
            shift = aulaConfig.siglaTurno.charAt(0).toUpperCase(); // Pega apenas 'M', 'T' ou 'N'
          }

          if (shift && day >= 1 && day <= 5 && per) {
            const select = document.querySelector(`.schedule-cell-select[data-turno="${shift}"][data-dia="${day}"][data-periodo="${per}"]`);
            if (select) {
              // Somente sobrescreve se ainda estiver vazio, evitando duplicação em caso de choque no mesmo período (?)
              // Mas como é preenchimento oficial, podemos forçar o último da lista ou apenas setar.
              select.value = `${t.id}|${d.id}`;
            }
          }
        });
      });
    });
  });

  lucide.createIcons({ nodes: [container] });
}


window.switchShiftTab = (btn) => {
  // get all tabs, remove active
  document.querySelectorAll('.shift-tab-btn').forEach(b => {
    b.classList.remove('active');
    b.style.background = '#f1f5f9';
    b.style.color = '#555';
  });

  // activate target btn
  btn.classList.add('active');
  btn.style.background = '';
  btn.style.color = '';

  // hide all grids
  document.querySelectorAll('.shift-grid-container').forEach(g => g.classList.add('hidden'));
  // show target grid
  document.getElementById(btn.dataset.target).classList.remove('hidden');
};

window.editSchedule = (index) => {
  const h = state.horariosCustomizados[index];
  showNewScheduleForm();

  document.getElementById('schNome').value = h.nome;
  document.getElementById('schDataInicio').value = h.dataInicio;

  h.aulas.forEach(a => {
    const turno = a.turno || 'M';
    a.periodos.forEach(p => {
      const select = document.querySelector(`.schedule-cell-select[data-turno="${turno}"][data-dia="${a.diaSemana}"][data-periodo="${p}"]`);
      if (select) select.value = `${a.idTurma}|${a.idDisciplina}`;
    });
  });

  window._editingScheduleId = h.id;
};

window.saveNewSchedule = async () => {
  const nome = document.getElementById('schNome').value;
  const dI = document.getElementById('schDataInicio').value;

  if (!nome || !dI) return alert('Preencha os campos de Nome e Data Inicial do Quadro.');

  const aulas = [];

  ['M', 'T', 'N'].forEach(turno => {
    for (let day = 1; day <= 5; day++) {
      let lastVal = null;
      let currentPeriods = [];

      for (let p = 1; p <= 6; p++) {
        const sel = document.querySelector(`.schedule-cell-select[data-turno="${turno}"][data-dia="${day}"][data-periodo="${p}"]`);
        const val = sel ? sel.value : "";

        if (val === lastVal && val !== "") {
          currentPeriods.push(p);
        } else {
          if (lastVal) {
            const [idTurma, idDisciplina] = lastVal.split('|');
            aulas.push({
              turno: turno,
              diaSemana: day,
              idTurma: parseInt(idTurma),
              idDisciplina: parseInt(idDisciplina),
              periodos: currentPeriods
            });
          }
          lastVal = val;
          currentPeriods = val ? [p] : [];
        }
      }
      if (lastVal) {
        const [idTurma, idDisciplina] = lastVal.split('|');
        aulas.push({
          turno: turno,
          diaSemana: day,
          idTurma: parseInt(idTurma),
          idDisciplina: parseInt(idDisciplina),
          periodos: currentPeriods
        });
      }
    }
  });

  if (aulas.length === 0) return alert('Adicione pelo menos uma aula na grade desse quadro.');

  const targetId = window._editingScheduleId || Date.now().toString();

  const h = {
    id: targetId,
    nome: nome,
    dataInicio: dI,
    aulas: aulas
  };

  if (window._editingScheduleId) {
    const idx = state.horariosCustomizados.findIndex(c => c.id === targetId);
    if (idx !== -1) state.horariosCustomizados[idx] = h;
  } else {
    state.horariosCustomizados.push(h);
  }

  await chrome.storage.local.set({ escolaRsHorariosCustomizados: state.horariosCustomizados });
  showToast('Quadro salvo com sucesso!', 'success');
  window._editingScheduleId = null;
  renderSchedulesList();
};

function exportSchedules() {
  const config = {
    horariosCustomizados: state.horariosCustomizados || [],
    infrequentes: state.infrequentes || [],
    planosDeAula: state.planosDeAula || [],
    diasLetivos: state.diasLetivos || []
  };

  if (config.horariosCustomizados.length === 0 && config.infrequentes.length === 0 && config.planosDeAula.length === 0 && config.diasLetivos.length === 0) {
    alert("Não há configurações para exportar.");
    return;
  }
  const data = JSON.stringify(config, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'configuracoes_escolaRs.json';
  a.click();
}

function importSchedules(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const parsed = JSON.parse(e.target.result);

      // Retrocompatibilidade: Se for array, é um backup antigo de horários apenas
      if (Array.isArray(parsed)) {
        state.horariosCustomizados = parsed;
      } else if (parsed && typeof parsed === 'object') {
        if (parsed.horariosCustomizados) state.horariosCustomizados = parsed.horariosCustomizados;
        if (parsed.infrequentes) state.infrequentes = parsed.infrequentes;
        if (parsed.planosDeAula) state.planosDeAula = parsed.planosDeAula;
        if (parsed.diasLetivos) state.diasLetivos = parsed.diasLetivos;
      } else {
        throw new Error('Formato inválido.');
      }

      await chrome.storage.local.set({
        escolaRsHorariosCustomizados: state.horariosCustomizados,
        escolaRsInfrequentes: state.infrequentes,
        escolaRsPlanosDeAula: state.planosDeAula,
        escolaRsDiasLetivos: state.diasLetivos
      });
      showToast('Configurações importadas com sucesso!', 'success');
      renderSchedulesList();
    } catch (err) {
      alert('Arquivo inválido ou corrompido: ' + err.message);
    }
    // reset input
    event.target.value = '';
  };
  reader.readAsText(file);
}

// --- Gestão de Alunos Infrequentes  ---
window.initViewFilters = () => {
  const trmSelect = document.getElementById('filterTurma');
  const btnClear = document.getElementById('btnClearFilters');

  // Obter todas as turmas de todas as escolas
  const turmas = [...new Set(state.escolas.flatMap(e => e.turmas.map(t => t.nome)))].sort();

  trmSelect.innerHTML = '<option value="">Nenhuma turma selecionada...</option>';
  turmas.forEach(t => {
    trmSelect.innerHTML += `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`;
  });

  const chkSemRegistro = document.getElementById('chkSemRegistro');
  const chkTodasSemRegistro = document.getElementById('chkTodasSemRegistro');
  const atualizarBotaoLimpar = () => {
    btnClear.classList.toggle('hidden',
      !state.viewFilters.turma && !state.viewFilters.semRegistro &&
      !state.viewFilters.todasSemRegistro);
  };
  atualizarContadorTodasSemRegistro();

  // Listeners. "Todas" é uma visão global própria: ao
  // ativá-la, turma/semana deixam de limitar a lista; escolher turma,
  // semana ou o filtro do período sai da visão global.
  trmSelect.addEventListener('change', (e) => {
    state.viewFilters.turma = e.target.value;
    state.viewFilters.todasSemRegistro = false;
    if (chkTodasSemRegistro) chkTodasSemRegistro.checked = false;
    atualizarBotaoLimpar();
    applyFiltersToViews();
  });

  if (chkSemRegistro) {
    chkSemRegistro.addEventListener('change', (e) => {
      state.viewFilters.semRegistro = e.target.checked;
      state.viewFilters.todasSemRegistro = false;
      if (chkTodasSemRegistro) chkTodasSemRegistro.checked = false;
      atualizarBotaoLimpar();
      applyFiltersToViews();
    });
  }

  if (chkTodasSemRegistro) {
    chkTodasSemRegistro.addEventListener('change', (e) => {
      state.viewFilters.todasSemRegistro = e.target.checked;
      if (e.target.checked) {
        state.viewFilters.turma = '';
        state.viewFilters.semRegistro = false;
        trmSelect.value = '';
        if (chkSemRegistro) chkSemRegistro.checked = false;
      }
      atualizarBotaoLimpar();
      applyFiltersToViews();
    });
  }

  btnClear.addEventListener('click', () => {
    trmSelect.value = '';
    state.viewFilters.turma = '';
    state.viewFilters.semRegistro = false;
    state.viewFilters.todasSemRegistro = false;
    state.viewFilters.buscaSemRegistro = '';
    if (chkSemRegistro) chkSemRegistro.checked = false;
    if (chkTodasSemRegistro) chkTodasSemRegistro.checked = false;
    btnClear.classList.add('hidden');
    applyFiltersToViews();
  });

  const chkWeek = document.getElementById('chkWeekView');
  if (chkWeek) {
    chkWeek.addEventListener('change', (e) => {
      state.isWeekView = e.target.checked;
      state.viewFilters.todasSemRegistro = false;
      if (chkTodasSemRegistro) chkTodasSemRegistro.checked = false;
      atualizarBotaoLimpar();
      applyFiltersToViews();
    });
  }
};

function applyFiltersToViews() {
  if (state.viewFilters.todasSemRegistro) {
    document.getElementById('calendarDays').style.opacity = '0.3';
    document.getElementById('calendarDays').style.pointerEvents = 'none';
    renderTodasSemRegistro();
  } else if (state.viewFilters.turma) {
    document.getElementById('calendarDays').style.opacity = '0.3';
    document.getElementById('calendarDays').style.pointerEvents = 'none';
    renderHistoricalClassesForTurma();
  } else {
    document.getElementById('calendarDays').style.opacity = '1';
    document.getElementById('calendarDays').style.pointerEvents = 'auto';
    renderCalendar();
    renderClassesForSelectedDay();
  }
}

function renderHistoricalClassesForTurma() {
  const container = document.getElementById('classesList');
  container.innerHTML = '';
  document.getElementById('selectedDayTitle').innerHTML = `Histórico Contínuo da Turma <span style="color:var(--primary)">${escapeHtml(state.viewFilters.turma)}</span>`;

  let foundTurma = null;
  state.escolas.forEach(e => {
    e.turmas.forEach(t => {
      if (t.nome === state.viewFilters.turma) {
        foundTurma = t;
      }
    });
  });

  if (!foundTurma) return;

  const today = new Date();
  today.setHours(23, 59, 59, 999);

  // Data inicio do periodo letivo (ou fallback pra fevereiro do ano atual)
  let dtInicio = new Date(today.getFullYear(), 1, 1);
  if (foundTurma.dtInicioAtividade) {
    const [y, m, d] = foundTurma.dtInicioAtividade.split('-');
    dtInicio = new Date(y, m - 1, d);
  }

  const currDateIter = new Date(dtInicio);
  currDateIter.setHours(12, 0, 0, 0);

  let todasAulasHistoricas = [];

  while (currDateIter <= today) {
    const isoDate = `${currDateIter.getFullYear()}-${String(currDateIter.getMonth() + 1).padStart(2, '0')}-${String(currDateIter.getDate()).padStart(2, '0')}`;
    const dayOfWeek = currDateIter.getDay();
    const dataStr = currDateIter.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });

    let aulasRegularesFallback = [];
    const customSchedule = getCustomScheduleForDate(isoDate);

    if (customSchedule) {
      const rs = customSchedule.aulas.filter(a => a.diaSemana == dayOfWeek && a.idTurma == foundTurma.id);
      rs.forEach(r => {
        const foundAulaconf = buildAulaConfigFromIds(r.idTurma, r.idDisciplina);
        if (foundAulaconf) {
          aplicarPeriodosComTurno(foundAulaconf, r.periodos, r.turno);
          aulasRegularesFallback.push(foundAulaconf);
        }
      });
    } else {
      const diasSem = state.mapaAulasPorDiaDaSemana.get(dayOfWeek) || [];
      aulasRegularesFallback = diasSem.filter(a => a.turma.id === foundTurma.id && isClassActiveOnDate(a, currDateIter));
    }

    const historicoDataEspec = state.mapaAulasPorDataEspecifica.get(isoDate) || [];
    const aulasNesseDiaHistorico = historicoDataEspec.filter(a => a.turma.id === foundTurma.id);

    const aulasDoDiaMap = new Map();
    [...aulasRegularesFallback, ...aulasNesseDiaHistorico].forEach(aula => {
      const ch = `${aula.turma.id}-${aula.disciplina.id}`;
      if (!aulasDoDiaMap.has(ch)) aulasDoDiaMap.set(ch, aula);
    });

    const todasAsAulasDoDiaParaTurma = Array.from(aulasDoDiaMap.values());

    const ignoradosNoDia = state.ignorados[isoDate] || [];
    const validClasses = todasAsAulasDoDiaParaTurma.filter(aula => !ignoradosNoDia.includes(`${aula.turma.id}-${aula.disciplina.id}`));

    validClasses.forEach(c => {
      todasAulasHistoricas.push({ ...c, dataStr, isoDate });
    });

    currDateIter.setDate(currDateIter.getDate() + 1);
  }

  atualizarContadorSemRegistro(RegistroConteudo.contarSemRegistro(todasAulasHistoricas));

  if (state.viewFilters.semRegistro) {
    todasAulasHistoricas = todasAulasHistoricas.filter(item =>
      RegistroConteudo.aulaSemRegistroNaData(item.disciplina, item.isoDate));
  }

  if (todasAulasHistoricas.length === 0) {
    container.innerHTML = state.viewFilters.semRegistro
      ? '<p class="empty-state">Nenhuma aula sem registro de habilidades para esta turma até hoje. 🎉</p>'
      : '<p class="empty-state">Nenhuma aula encontrada para esta turma no intervalo até hoje.</p>';
    return;
  }

  todasAulasHistoricas.sort((a, b) => new Date(b.isoDate) - new Date(a.isoDate));

  todasAulasHistoricas.forEach((item, idx) => {
    container.appendChild(createClassForm(item, item.dataStr, idx, item.isoDate, { visao: 'historico' }));
  });
}

// --- Gestão de Alunos Infrequentes  ---
window.openInfrequentesModal = () => {
  document.getElementById('infrequentesModal').classList.remove('hidden');
  document.getElementById('searchInfrequente').value = '';

  const mapaAlunos = new Map();
  state.escolas.forEach(e => {
    e.turmas.forEach(t => {
      t.disciplinas.forEach(d => {
        const alunos = d.alunosEAulas?.alunos || [];
        alunos.forEach(a => {
          if (a.situacao.id === 1 || a.situacao.id === 2) {
            if (!mapaAlunos.has(a.matricula)) {
              mapaAlunos.set(a.matricula, { ...a, turmaNome: t.nome, escolaNome: e.nome });
            }
          }
        });
      });
    });
  });

  window._todosAlunosParaInfrequentes = Array.from(mapaAlunos.values()).sort((a, b) => a.nome.localeCompare(b.nome));
  renderInfrequentesList();
};

window.renderInfrequentesList = () => {
  const list = document.getElementById('listaTodosAlunos');
  const q = document.getElementById('searchInfrequente').value.toLowerCase();

  // Agrupar alunos
  const agrupado = {};
  window._todosAlunosParaInfrequentes.forEach(a => {
    const textToSearch = `${a.nome.toLowerCase()} ${a.turmaNome.toLowerCase()} ${a.escolaNome.toLowerCase()}`;
    if (!q || textToSearch.includes(q)) {
      const nomeGrupo = `${a.turmaNome} - ${a.escolaNome}`;
      if (!agrupado[nomeGrupo]) agrupado[nomeGrupo] = [];
      agrupado[nomeGrupo].push(a);
    }
  });

  const chaves = Object.keys(agrupado).sort((a, b) => a.localeCompare(b));

  let html = '';
  if (chaves.length === 0) {
    html = '<p style="padding:15px; text-align:center; color:#888;">Nenhum aluno encontrado.</p>';
  } else {
    chaves.forEach((grupoName) => {
      const alunos = agrupado[grupoName];
      alunos.sort((a, b) => a.nome.localeCompare(b.nome));

      let studentsHtml = '';
      alunos.forEach(a => {
        const isChecked = state.infrequentes.includes(a.matricula) ? 'checked' : '';
        studentsHtml += `<label class="infrequente-item">
                     <input type="checkbox" data-matricula="${a.matricula}" ${isChecked}>
                     <div><strong>${a.nome}</strong></div>
                   </label>`;
      });

      // Se estiver pesquisando, abre todos os details que deram match
      const openAttr = q.length > 0 ? 'open' : '';
      html += `
          <details class="turma-group" ${openAttr}>
             <summary class="turma-group-summary">${grupoName} <span class="turma-badge">${alunos.length} Aluno(s)</span></summary>
             <div class="turma-group-content">
                ${studentsHtml}
             </div>
          </details>
        `;
    });
  }

  list.innerHTML = html;
};

// ===================================================
// --- GESTÃO DE PLANOS DE AULA ---
// ===================================================

function openPlanosModal() {
  document.getElementById('planosAulaModal').classList.remove('hidden');
  renderPlanosList();

  // Event Delegation para todos os botões do modal de Planos (CSP safe)
  const modal = document.getElementById('planosAulaModal');
  // Remove listener antigo para não duplicar
  if (modal._planosDelegate) modal.removeEventListener('click', modal._planosDelegate);
  modal._planosDelegate = async (e) => {
    const btn = e.target.closest('.plano-action-btn');
    if (!btn) return;
    const action = btn.dataset.action;
    const planoId = btn.dataset.planoId;
    const aulaId = btn.dataset.aulaId;

    if (action === 'deleteAula') await deleteAulaDaPlano(planoId, aulaId);
    else if (action === 'showAddAulaForm') showAddAulaForm(planoId);
    else if (action === 'deletePlano') await deletePlano(planoId);
    else if (action === 'addAulaNaPlano') await addAulaNaPlano(planoId);
    else if (action === 'cancelAddAula') document.getElementById(`addAulaForm-${planoId}`).classList.add('hidden');
    else if (action === 'savePlano') await savePlano();
    else if (action === 'cancelPlanoForm') document.getElementById('planosFormContainer').classList.add('hidden');
    else if (action === 'editAula') editAulaInline(planoId, aulaId);
    else if (action === 'saveEditAula') await saveEditAulaInline(planoId, aulaId);
    else if (action === 'cancelEditAula') renderPlanosList();
  };
  modal.addEventListener('click', modal._planosDelegate);
}

function renderPlanosList() {
  const container = document.getElementById('planosListContainer');
  document.getElementById('planosFormContainer').classList.add('hidden');

  if (!state.planosDeAula || state.planosDeAula.length === 0) {
    container.innerHTML = '<p class="empty-state">Nenhum plano de aula criado ainda. Clique em "Novo Plano" para começar.</p>';
    return;
  }

  // Helper para buscar o label da série a partir do idSerie
  const getSerieLabel = (idSerie) => {
    for (const e of state.escolas) {
      for (const t of e.turmas) {
        if (String(t.idSerie) === String(idSerie)) {
          const cdS = t.cdSerie || idSerie;
          const tipoLabel = t.cdTipoEnsino === 'S2' ? 'EJA' : t.cdTipoEnsino === 'R2' ? 'Médio Regular' : (t.cdTipoEnsino || '');
          return tipoLabel ? `${cdS}ª Série - ${tipoLabel}` : `${cdS}ª Série`;
        }
      }
    }
    return `Série ${idSerie}`;
  };

  // Agrupar por disciplina
  const porDisc = {};
  state.planosDeAula.forEach(p => {
    const discObj = state.escolas.flatMap(e => e.turmas.flatMap(t => t.disciplinas)).find(d => String(d.id) === String(p.disciplinaId));
    const discNome = discObj ? discObj.nome : `Disciplina ${p.disciplinaId}`;
    if (!porDisc[discNome]) porDisc[discNome] = [];
    porDisc[discNome].push(p);
  });

  let html = '';
  Object.keys(porDisc).sort().forEach(discNome => {
    html += `<details class="plano-disc-group" open><summary class="plano-disc-summary">${discNome}</summary>`;

    // Agrupar por série dentro da disciplina
    const porSerie = {};
    porDisc[discNome].forEach(p => {
      if (!porSerie[p.serie]) porSerie[p.serie] = [];
      porSerie[p.serie].push(p);
    });

    Object.keys(porSerie).sort().forEach(serie => {
      const serieLabel = getSerieLabel(serie);
      porSerie[serie].forEach(plano => {
        const aulasSorted = [...(plano.aulas || [])].sort((a, b) => a.ordem - b.ordem);
        const aulaItems = aulasSorted.map(aula => `
          <div class="plano-aula-item" draggable="true" data-plano-id="${plano.id}" data-aula-id="${aula.idAula}" data-ordem="${aula.ordem}">
            <span class="plano-drag-handle" title="Arraste para reordenar"><i data-lucide="grip-vertical"></i></span>
            <div class="plano-aula-content">
              <strong>Aula ${aula.ordem}:</strong> ${aula.objetoConhecimento || '—'}
              ${aula.habilidade ? `<br><small><b>Habilidade:</b> ${aula.habilidade}</small>` : ''}
              ${aula.estrategia ? `<br><small><b>Estratégia:</b> ${aula.estrategia}</small>` : ''}
            </div>
            <div style="display:flex; gap:6px;">
              <button class="btn btn-sm btn-secondary plano-action-btn" data-action="editAula" data-plano-id="${plano.id}" data-aula-id="${aula.idAula}"><i data-lucide="edit-2"></i></button>
              <button class="btn btn-sm btn-danger plano-action-btn" data-action="deleteAula" data-plano-id="${plano.id}" data-aula-id="${aula.idAula}"><i data-lucide="x"></i></button>
            </div>
          </div>
        `).join('');

        html += `
          <details class="plano-serie-group" open>
            <summary class="plano-serie-summary">
              ${serieLabel}
              <div style="display:inline-flex;gap:6px;margin-left:10px;">
                <button class="btn btn-sm btn-danger plano-action-btn" data-action="deletePlano" data-plano-id="${plano.id}"><i data-lucide="trash-2"></i> Remover Plano</button>
              </div>
            </summary>
            <div class="plano-aulas-list" id="aulasList-${plano.id}">
              ${aulaItems || '<p style="padding:10px;color:#888;">Nenhuma aula adicionada.</p>'}
              <div style="padding: 10px 12px;">
                <button class="btn btn-sm btn-secondary plano-action-btn" data-action="showAddAulaForm" data-plano-id="${plano.id}" style="width: 100%; border: 1px dashed var(--primary); background: transparent;"><i data-lucide="plus"></i> Adicionar Nova Aula</button>
              </div>
            </div>
            <div id="addAulaForm-${plano.id}" class="plano-add-aula-form hidden" style="padding:15px;border-top:1px solid var(--border);">
              <div class="form-group">
                <label>Objeto do Conhecimento</label>
                <input type="text" id="novaAulaObjeto-${plano.id}" class="form-control" placeholder="Ex: Cinemática - Movimento Uniforme">
              </div>
              <div class="form-group">
                <label>Habilidade Trabalhada</label>
                <textarea id="novaAulaHabilidade-${plano.id}" class="form-control" rows="2" placeholder="Ex: Analisar e interpretar gráficos de posição..."></textarea>
              </div>
              <div class="form-group">
                <label>Estratégia Adotada</label>
                <textarea id="novaAulaEstrategia-${plano.id}" class="form-control" rows="2" placeholder="Ex: Aula expositiva com resolução de problemas..."></textarea>
              </div>
              <div class="class-actions" style="padding-top:8px;">
                <button class="btn btn-primary plano-action-btn" data-action="addAulaNaPlano" data-plano-id="${plano.id}">Adicionar Aula</button>
                <button class="btn btn-secondary plano-action-btn" data-action="cancelAddAula" data-plano-id="${plano.id}" style="margin-left:8px;">Cancelar</button>
              </div>
            </div>
          </details>
        `;
      });
    });
    html += '</details>';
  });

  container.innerHTML = html;
  lucide.createIcons({ nodes: [container] });
  setupDragAndDrop();
}

function showPlanoForm() {
  const container = document.getElementById('planosFormContainer');
  container.classList.remove('hidden');

  // Disciplinas únicas por id, ordenadas por nome
  const disciplinasMap = new Map();
  state.escolas.forEach(e => e.turmas.forEach(t => t.disciplinas.forEach(d => {
    if (!disciplinasMap.has(d.id)) disciplinasMap.set(d.id, d.nome);
  })));

  // Mapa de séries: idSerie -> { cdSerie, cdTipoEnsino, discIds: Set<discId> }
  const seriesMap = new Map();
  state.escolas.forEach(e => e.turmas.forEach(t => {
    const idSerie = t.idSerie;
    if (!idSerie) return;
    if (!seriesMap.has(idSerie)) {
      seriesMap.set(idSerie, {
        cdSerie: t.cdSerie || String(idSerie),
        cdTipoEnsino: t.cdTipoEnsino || '',
        discIds: new Set()
      });
    }
    t.disciplinas.forEach(d => seriesMap.get(idSerie).discIds.add(d.id));
  }));

  // Helper: formata o label da série
  const formatSerieLabel = (s) => {
    let tipoLabel = '';
    if (s.cdTipoEnsino === 'S2') tipoLabel = 'EJA';
    else if (s.cdTipoEnsino === 'R2') tipoLabel = 'Médio Regular';
    else if (s.cdTipoEnsino) tipoLabel = s.cdTipoEnsino;
    return tipoLabel ? `${s.cdSerie}ª Série - ${tipoLabel}` : `${s.cdSerie}ª Série`;
  };

  let discOptions = '<option value="">-- Selecione a disciplina --</option>';
  [...disciplinasMap.entries()].sort((a, b) => a[1].localeCompare(b[1])).forEach(([id, nome]) => {
    discOptions += `<option value="${id}">${nome}</option>`;
  });

  container.innerHTML = `
    <div style="border:1px solid var(--border);border-radius:var(--radius-lg);padding:16px;">
      <h3 style="margin-bottom:14px;">Novo Plano de Aula</h3>
      <div style="display:flex;gap:12px;flex-wrap:wrap;">
        <div class="form-group" style="flex:1;min-width:200px;">
          <label>Disciplina</label>
          <select id="novoPlanoDisc" class="form-control">${discOptions}</select>
        </div>
        <div class="form-group" style="flex:1;min-width:200px;">
          <label>Série</label>
          <select id="novoPlanoSerie" class="form-control">
            <option value="">-- Selecione a disciplina primeiro --</option>
          </select>
        </div>
      </div>
      <div class="class-actions" style="padding-top:8px;">
        <button class="btn btn-primary plano-action-btn" data-action="savePlano">Criar Plano</button>
        <button class="btn btn-secondary plano-action-btn" data-action="cancelPlanoForm" style="margin-left:8px;">Cancelar</button>
      </div>
    </div>
  `;

  // Listener: filtra as séries que possuem a disciplina selecionada
  document.getElementById('novoPlanoDisc').addEventListener('change', (ev) => {
    const discId = parseInt(ev.target.value);
    const serieSelect = document.getElementById('novoPlanoSerie');

    if (!discId) {
      serieSelect.innerHTML = '<option value="">-- Selecione a disciplina primeiro --</option>';
      return;
    }

    const seriesFiltradas = [...seriesMap.entries()]
      .filter(([, s]) => s.discIds.has(discId))
      .sort((a, b) => {
        if (a[1].cdTipoEnsino !== b[1].cdTipoEnsino) return a[1].cdTipoEnsino.localeCompare(b[1].cdTipoEnsino);
        return parseInt(a[1].cdSerie) - parseInt(b[1].cdSerie);
      });

    if (seriesFiltradas.length === 0) {
      serieSelect.innerHTML = '<option value="">Nenhuma série encontrada</option>';
      return;
    }

    serieSelect.innerHTML = '<option value="">-- Selecione a série --</option>';
    seriesFiltradas.forEach(([idSerie, s]) => {
      serieSelect.innerHTML += `<option value="${escapeHtml(idSerie)}">${escapeHtml(formatSerieLabel(s))}</option>`;
    });
  });
}

window.savePlano = async () => {
  const discId = document.getElementById('novoPlanoDisc').value;
  const serie = document.getElementById('novoPlanoSerie').value;
  if (!discId || !serie) return alert('Selecione Disciplina e Série.');

  // Evitar duplicata
  const jaExiste = state.planosDeAula.find(p => String(p.disciplinaId) === String(discId) && String(p.serie) === String(serie));
  if (jaExiste) {
    showToast('Já existe um plano para essa disciplina/série.', 'error');
    return;
  }

  const novoPlano = {
    id: 'plano-' + Date.now(),
    disciplinaId: discId,
    serie: serie,
    aulas: []
  };

  state.planosDeAula.push(novoPlano);
  await chrome.storage.local.set({ escolaRsPlanosDeAula: state.planosDeAula });
  showToast('Plano criado! Adicione as aulas clicando em "+ Aula".', 'success');
  renderPlanosList();
};

window.showAddAulaForm = (planoId) => {
  document.getElementById(`addAulaForm-${planoId}`).classList.remove('hidden');
};

window.addAulaNaPlano = async (planoId) => {
  const objeto = document.getElementById(`novaAulaObjeto-${planoId}`).value.trim();
  const habilidade = document.getElementById(`novaAulaHabilidade-${planoId}`).value.trim();
  const estrategia = document.getElementById(`novaAulaEstrategia-${planoId}`).value.trim();

  const plano = state.planosDeAula.find(p => p.id === planoId);
  if (!plano) return;

  const maxOrdem = plano.aulas.reduce((max, a) => Math.max(max, a.ordem), 0);
  plano.aulas.push({
    idAula: 'aula-' + Date.now(),
    ordem: maxOrdem + 1,
    objetoConhecimento: objeto,
    habilidade: habilidade,
    estrategia: estrategia
  });

  await chrome.storage.local.set({ escolaRsPlanosDeAula: state.planosDeAula });
  showToast('Aula adicionada!', 'success');
  renderPlanosList();
};

window.deleteAulaDaPlano = async (planoId, aulaId) => {
  const plano = state.planosDeAula.find(p => p.id === planoId);
  if (!plano) return;
  plano.aulas = plano.aulas.filter(a => a.idAula !== aulaId);
  // Renumerar
  plano.aulas.sort((a, b) => a.ordem - b.ordem).forEach((a, i) => a.ordem = i + 1);
  await chrome.storage.local.set({ escolaRsPlanosDeAula: state.planosDeAula });
  renderPlanosList();
};

window.deletePlano = async (planoId) => {
  if (!confirm('Remover este plano e todas as suas aulas?')) return;
  state.planosDeAula = state.planosDeAula.filter(p => p.id !== planoId);
  await chrome.storage.local.set({ escolaRsPlanosDeAula: state.planosDeAula });
  showToast('Plano removido.', 'success');
  renderPlanosList();
};

function setupDragAndDrop() {
  document.querySelectorAll('.plano-aula-item').forEach(item => {
    item.addEventListener('dragstart', e => {
      e.dataTransfer.setData('text/plain', JSON.stringify({
        planoId: item.dataset.planoId,
        aulaId: item.dataset.aulaId
      }));
      item.classList.add('plano-item--dragging');
    });
    item.addEventListener('dragend', () => item.classList.remove('plano-item--dragging'));
    item.addEventListener('dragover', e => {
      e.preventDefault();
      item.classList.add('plano-item--dragover');
    });
    item.addEventListener('dragleave', () => item.classList.remove('plano-item--dragover'));
    item.addEventListener('drop', async e => {
      e.preventDefault();
      item.classList.remove('plano-item--dragover');
      const { planoId, aulaId: fromAulaId } = JSON.parse(e.dataTransfer.getData('text/plain'));
      const toAulaId = item.dataset.aulaId;
      if (String(fromAulaId) === String(toAulaId) || String(planoId) !== String(item.dataset.planoId)) return;

      const plano = state.planosDeAula.find(p => String(p.id) === String(planoId));
      if (!plano) return;

      plano.aulas.sort((a, b) => a.ordem - b.ordem);
      const fromIndex = plano.aulas.findIndex(a => String(a.idAula) === String(fromAulaId));
      const toIndex = plano.aulas.findIndex(a => String(a.idAula) === String(toAulaId));
      if (fromIndex === -1 || toIndex === -1) return;

      // Insert logic
      const [movedAula] = plano.aulas.splice(fromIndex, 1);
      plano.aulas.splice(toIndex, 0, movedAula);

      // Recalcula ordens
      plano.aulas.forEach((a, i) => {
        a.ordem = i + 1;
      });

      await chrome.storage.local.set({ escolaRsPlanosDeAula: state.planosDeAula });
      renderPlanosList();
    });
  });
}

// --- DIAS LETIVOS ---
function openDiasLetivos() {
  document.getElementById('schedulesList').classList.add('hidden');
  document.getElementById('scheduleFormContainer').classList.add('hidden');
  document.getElementById('diasLetivosContainer').classList.remove('hidden');

  state.currentDateDL = new Date();
  state.selectedDateDL = null;
  document.getElementById('dlFormFields').classList.add('hidden');
  document.getElementById('dlSelectedDateTitle').textContent = 'Selecione um dia no calendário';

  renderCalendarDL();
  renderDiasLetivosList();
}

function renderCalendarDL() {
  const year = state.currentDateDL.getFullYear();
  const month = state.currentDateDL.getMonth();
  const monthNames = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  document.getElementById('currentMonthYearDL').textContent = `${monthNames[month]} ${year}`;

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startDayOfWeek = firstDay.getDay();
  const totalDays = lastDay.getDate();

  const calendarDays = document.getElementById('calendarDaysDL');
  calendarDays.innerHTML = '';

  for (let i = 0; i < startDayOfWeek; i++) {
    const emptyDiv = document.createElement('div');
    emptyDiv.className = 'cal-day empty';
    calendarDays.appendChild(emptyDiv);
  }

  const today = new Date();

  for (let d = 1; d <= totalDays; d++) {
    const dayDiv = document.createElement('div');
    dayDiv.className = 'cal-day';
    dayDiv.textContent = d;

    const isoDate = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

    if (d === today.getDate() && month === today.getMonth() && year === today.getFullYear()) {
      dayDiv.classList.add('today');
    }

    if (state.selectedDateDL && d === state.selectedDateDL.getDate() && month === state.selectedDateDL.getMonth() && year === state.selectedDateDL.getFullYear()) {
      dayDiv.classList.add('selected');
    }

    const dlItem = state.diasLetivos.find(dl => dl.data === isoDate);
    if (dlItem) {
      if (dlItem.tipo === 'remover') {
        dayDiv.style.border = '2px solid var(--danger)';
      } else {
        dayDiv.style.border = '2px solid var(--primary)';
      }
    }

    dayDiv.addEventListener('click', () => {
      state.selectedDateDL = new Date(year, month, d);
      renderCalendarDL();

      const dataStr = `${String(d).padStart(2, '0')}/${String(month + 1).padStart(2, '0')}/${year}`;
      document.getElementById('dlSelectedDateTitle').innerHTML = `Configurar <span class="text-primary">${dataStr}</span>`;
      document.getElementById('dlFormFields').classList.remove('hidden');

      if (dlItem) {
        document.getElementById('dlTipo').value = dlItem.tipo;
        if (dlItem.tipo === 'adicionar') {
          document.getElementById('dlGroupDiaReferencia').style.display = 'block';
          document.getElementById('dlDiaSemanaRef').value = dlItem.diaSemanaRef;
        } else {
          document.getElementById('dlGroupDiaReferencia').style.display = 'none';
        }
        document.getElementById('dlObservacao').value = dlItem.observacao || '';
      } else {
        document.getElementById('dlTipo').value = 'adicionar';
        document.getElementById('dlGroupDiaReferencia').style.display = 'block';
        document.getElementById('dlDiaSemanaRef').value = '1';
        document.getElementById('dlObservacao').value = '';
      }
    });

    calendarDays.appendChild(dayDiv);
  }
}

function renderDiasLetivosList() {
  const container = document.getElementById('diasLetivosList');
  container.innerHTML = '';

  if (state.diasLetivos.length === 0) {
    container.innerHTML = '<p class="empty-state">Nenhum dia letivo configurado.</p>';
    return;
  }

  // Ordenar por data
  const ordenados = [...state.diasLetivos].sort((a, b) => new Date(a.data) - new Date(b.data));

  ordenados.forEach((dl) => {
    const [y, m, d] = dl.data.split('-');
    const dataStr = `${d}/${m}/${y}`;
    const tipoStr = dl.tipo === 'adicionar' ? 'Adicionado (Sábado Letivo/Reposição)' : 'Removido (Feriado/Recesso)';
    let refStr = '';
    if (dl.tipo === 'adicionar') {
      const dias = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
      refStr = ` - Ref: ${dias[dl.diaSemanaRef]}`;
    }

    const div = document.createElement('div');
    div.className = 'dia-letivo-item';
    div.innerHTML = `
      <div>
        <div class="dl-date">${dataStr}</div>
        <div class="dl-type ${dl.tipo}">${tipoStr}${refStr}</div>
        <div class="dl-obs">${dl.observacao || ''}</div>
      </div>
      <button class="btn btn-sm btn-secondary" onclick="deleteDiaLetivo('${dl.data}')"><i data-lucide="trash"></i></button>
    `;
    container.appendChild(div);
  });
  lucide.createIcons();
}

async function saveDiaLetivo() {
  if (!state.selectedDateDL) {
    showToast('Selecione uma data no calendário.', 'error');
    return;
  }

  const isoDate = `${state.selectedDateDL.getFullYear()}-${String(state.selectedDateDL.getMonth() + 1).padStart(2, '0')}-${String(state.selectedDateDL.getDate()).padStart(2, '0')}`;
  const tipo = document.getElementById('dlTipo').value;
  const diaSemanaRef = parseInt(document.getElementById('dlDiaSemanaRef').value);
  const observacao = document.getElementById('dlObservacao').value.trim();

  const index = state.diasLetivos.findIndex(dl => dl.data === isoDate);
  const novoItem = { data: isoDate, tipo, observacao };
  if (tipo === 'adicionar') {
    novoItem.diaSemanaRef = diaSemanaRef;
  }

  if (index >= 0) {
    state.diasLetivos[index] = novoItem;
  } else {
    state.diasLetivos.push(novoItem);
  }

  await chrome.storage.local.set({ escolaRsDiasLetivos: state.diasLetivos });
  showToast('Dia letivo salvo com sucesso!', 'success');

  renderCalendarDL();
  renderDiasLetivosList();

  // Update main calendar
  renderCalendar();
  renderClassesForSelectedDay();
}

window.deleteDiaLetivo = async (data) => {
  state.diasLetivos = state.diasLetivos.filter(dl => dl.data !== data);
  await chrome.storage.local.set({ escolaRsDiasLetivos: state.diasLetivos });
  showToast('Dia letivo removido com sucesso!', 'success');

  renderCalendarDL();
  renderDiasLetivosList();

  // Update main calendar
  renderCalendar();
  renderClassesForSelectedDay();
};

window.editAulaInline = (planoId, aulaId) => {
  const plano = state.planosDeAula.find(p => String(p.id) === String(planoId));
  if (!plano) return;
  const aula = plano.aulas.find(a => String(a.idAula) === String(aulaId));
  if (!aula) return;

  const itemDiv = document.querySelector(`.plano-aula-item[data-plano-id="${planoId}"][data-aula-id="${aulaId}"]`);
  if (!itemDiv) return;

  itemDiv.innerHTML = `
    <div style="width: 100%; display: flex; flex-direction: column; gap: 10px;">
      <div class="form-group">
        <label>Objeto do Conhecimento (Aula ${aula.ordem})</label>
        <input type="text" id="editAulaObjeto-${aulaId}" class="form-control" value="${(aula.objetoConhecimento || '').replace(/"/g, '&quot;')}">
      </div>
      <div class="form-group">
        <label>Habilidade Trabalhada</label>
        <textarea id="editAulaHabilidade-${aulaId}" class="form-control" rows="2">${(aula.habilidade || '')}</textarea>
      </div>
      <div class="form-group">
        <label>Estratégia Adotada</label>
        <textarea id="editAulaEstrategia-${aulaId}" class="form-control" rows="2">${(aula.estrategia || '')}</textarea>
      </div>
      <div class="class-actions" style="padding-top:8px;">
        <button class="btn btn-primary plano-action-btn" data-action="saveEditAula" data-plano-id="${planoId}" data-aula-id="${aulaId}">Salvar Alterações</button>
        <button class="btn btn-secondary plano-action-btn" data-action="cancelEditAula" style="margin-left:8px;">Cancelar</button>
      </div>
    </div>
  `;
};

window.saveEditAulaInline = async (planoId, aulaId) => {
  const plano = state.planosDeAula.find(p => String(p.id) === String(planoId));
  if (!plano) return;
  const aula = plano.aulas.find(a => String(a.idAula) === String(aulaId));
  if (!aula) return;

  const novoObj = document.getElementById(`editAulaObjeto-${aulaId}`).value.trim();
  const novaHab = document.getElementById(`editAulaHabilidade-${aulaId}`).value.trim();
  const novaEst = document.getElementById(`editAulaEstrategia-${aulaId}`).value.trim();

  aula.objetoConhecimento = novoObj;
  aula.habilidade = novaHab;
  aula.estrategia = novaEst;

  await chrome.storage.local.set({ escolaRsPlanosDeAula: state.planosDeAula });
  renderPlanosList();
  showToast('Aula editada com sucesso!', 'success');
};




