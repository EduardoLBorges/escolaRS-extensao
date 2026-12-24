/**
 * Planilha de avaliações em massa: o formato que a extensão exporta
 * (XLS do portal + matrícula e marcadores) e relê na importação.
 *
 * A exportação injeta na matriz da planilha:
 * - a coluna "Matrícula" como primeira coluna, casando o nome do
 *   aluno com o cadastro (aluno inativo sai da planilha);
 * - o marcador [INST:id] no cabeçalho de cada instrumento;
 * - a referência [REF:turma-disciplina] no título, para o diff
 *   posterior saber de onde a planilha veio.
 *
 * A importação faz o caminho inverso: localiza os marcadores
 * [INST:id], a matrícula (ou o marcador [ID:] de planilhas antigas)
 * e devolve os payloads de nota prontos para envio.
 *
 * O módulo é puro: trabalha só com a matriz de células (arrays de
 * arrays). XLSX, rede e storage continuam em
 * services/avaliacoesService.js.
 */
const PlanilhaAvaliacoes = (() => {
  function normalizarNome(nome) {
    return (nome || '').replace(/\s+/g, '').toLowerCase();
  }

  /**
   * Prepara a matriz exportada a partir da planilha original do
   * portal. Sem cabeçalho de aluno nas primeiras linhas, devolve a
   * matriz como veio. As linhas são ajustadas no lugar, como antes.
   */
  function prepararExportacao(jsonData, instrumentos, alunosInfo, referencia) {
    const alunosMap = new Map();
    if (alunosInfo) {
      alunosInfo.forEach(aluno => {
        alunosMap.set(normalizarNome(aluno.nome), aluno);
      });
    }

    // Procurar linha de CABEÇALHO (onde tem a string dos instrumentos)
    let headerRowIndex = -1;
    for (let rowIdx = 0; rowIdx < Math.min(5, jsonData.length); rowIdx++) {
      const row = jsonData[rowIdx];
      if (!row) continue;
      if (row.some(c => typeof c === 'string' && (c === 'Aluno' || c.includes('Aluno')))) {
        headerRowIndex = rowIdx;
        break;
      }
    }

    if (headerRowIndex === -1) return jsonData;

    const headerRow = jsonData[headerRowIndex];
    const oldAlunoColIdx = headerRow.findIndex(c => typeof c === 'string' && c.includes('Aluno'));

    // Mapeia IDs para colunas
    for (let colIdx = 0; colIdx < headerRow.length; colIdx++) {
      const colName = headerRow[colIdx];
      if (!colName || typeof colName !== 'string') continue;

      const instrMatch = instrumentos.find(ins => colName.toLowerCase().includes(ins.nome.toLowerCase()));
      if (instrMatch) {
        headerRow[colIdx] = `${colName} [INST:${instrMatch.id}]`;
      }
    }

    // Insere "Matrícula" como primeira coluna do cabeçalho
    headerRow.unshift('Matrícula');
    const shiftedAlunoColIdx = oldAlunoColIdx !== -1 ? oldAlunoColIdx + 1 : -1;

    // Adiciona tag de referência oculta no título ou primeira célula
    // para permitir o "diff" depois
    if (headerRowIndex > 0 && jsonData[0] && jsonData[0][0]) {
      jsonData[0][0] = `${jsonData[0][0]} [REF:${referencia.turmaId}-${referencia.discId}]`;
    }

    const newJsonData = [];

    for (let r = 0; r < jsonData.length; r++) {
      const row = jsonData[r] || [];

      if (r < headerRowIndex) {
        if (row.length > 0) row.unshift(''); // Mantém formatação anterior
        newJsonData.push(row);
      } else if (r === headerRowIndex) {
        // O cabeçalho já sofreu unshift
        newJsonData.push(row);
      } else {
        if (row.length > 0) row.unshift(''); // Adiciona espaço vazio para a matrícula inicialmente

        if (shiftedAlunoColIdx === -1) {
          newJsonData.push(row);
          continue;
        }

        const nomeBruto = row[shiftedAlunoColIdx] || '';
        if (!nomeBruto) {
          newJsonData.push(row);
          continue; // Linhas em branco estilísticas da Procergs
        }

        const nomeLimpo = nomeBruto.replace(/^\d+\.\s*/, '').trim();
        const nomeNorm = normalizarNome(nomeLimpo);

        const alunoObj = alunosMap.get(nomeNorm);
        if (alunoObj) {
          // Apenas considera quem está ativo
          const isAtivo = alunoObj.situacao ? alunoObj.situacao.ativo : true;

          if (isAtivo) {
            row[shiftedAlunoColIdx] = nomeBruto;
            row[0] = alunoObj.matricula; // Matrícula na primeira coluna
            newJsonData.push(row);
          }
          // se não estiver ativo, a row não sofre o push => removida da tabela!
        } else {
          newJsonData.push(row);
        }
      }
    }

    return newJsonData;
  }

  /**
   * Extrai os payloads de nota de uma aba importada. Sem marcadores
   * [INST:] no cabeçalho, retorna encontrouCabecalho=false para a
   * tela avisar e ignorar a aba, como antes.
   */
  function extrairNotasImportacao(jsonData, sheetName, dataRealizacao) {
    let headerRowIndex = -1;
    for (let rowIdx = 0; rowIdx < Math.min(5, jsonData.length); rowIdx++) {
      const row = jsonData[rowIdx];
      if (row && row.some(c => typeof c === 'string' && c.includes('[INST:'))) {
        headerRowIndex = rowIdx;
        break;
      }
    }

    if (headerRowIndex === -1) {
      return { encontrouCabecalho: false, itens: [] };
    }

    const headerRow = jsonData[headerRowIndex];
    const instrCols = []; // array of { idx, idInstrumento, nome }

    // 1. Mapeia Colunas Validando INST
    for (let colIdx = 0; colIdx < headerRow.length; colIdx++) {
      const colName = headerRow[colIdx];
      if (!colName || typeof colName !== 'string') continue;
      const matchIns = colName.match(/\[INST:(\d+)\]/);
      if (matchIns) {
        instrCols.push({
          idx: colIdx,
          idInstrumento: parseInt(matchIns[1], 10),
          nome: colName
        });
      }
    }

    // 2. Extrai Notas dos Alunos
    const itens = [];
    for (let r = headerRowIndex + 1; r < jsonData.length; r++) {
      const row = jsonData[r];
      if (!row || row.length === 0) continue;

      // Tenta obter o ID da primeira coluna (Matrícula) ou procura
      // pelo marcador [ID:] em qualquer coluna
      let idAluno = null;

      // 1. Checa primeira coluna (Matrícula) - prioridade
      const firstColVal = String(row[0] || '').trim();
      if (/^\d+$/.test(firstColVal)) {
        idAluno = parseInt(firstColVal, 10);
      } else {
        // 2. Fallback: procura [ID:xxx] em qualquer lugar da linha
        const matchAlunoStr = row.find(c => typeof c === 'string' && c.includes('[ID:'));
        if (matchAlunoStr) {
          const mId = matchAlunoStr.match(/\[ID:(\d+)\]/);
          if (mId) idAluno = parseInt(mId[1], 10);
        }
      }

      if (!idAluno) continue;

      // Itera sobre colunas com instrumentos identificados
      for (const insMap of instrCols) {
        const rawValue = row[insMap.idx];
        if (rawValue !== undefined && rawValue !== null && rawValue !== '') {
          const cleanedValue = String(rawValue).replace(',', '.');
          const notaFinal = parseFloat(cleanedValue);

          if (!isNaN(notaFinal)) {
            itens.push({
              sheet: sheetName,
              payload: {
                idInstrumento: insMap.idInstrumento,
                idAluno: idAluno,
                dsAproveitamento: notaFinal,
                dataRealizacao: dataRealizacao
              }
            });
          }
        }
      }
    }

    return { encontrouCabecalho: true, itens };
  }

  // Nome da aba (Turma + Disciplina): único no workbook, sem
  // caracteres proibidos pelo Excel e com no máximo 31 caracteres.
  function nomeAbaUnico(turmaNome, discNome, nomesExistentes) {
    let sheetName = `${turmaNome}_${discNome}`.replace(/[\\/?*\[\]]/g, '').substring(0, 31);
    let idxS = 1;
    while (nomesExistentes.includes(sheetName)) {
      sheetName = `${turmaNome}_${idxS}`.substring(0, 31);
      idxS++;
    }
    return sheetName;
  }

  return Object.freeze({
    prepararExportacao,
    extrairNotasImportacao,
    nomeAbaUnico,
  });
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = PlanilhaAvaliacoes;
}
