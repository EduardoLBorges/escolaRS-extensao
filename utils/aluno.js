/**
 * Retorna os alunos ativos de uma lista.
 * @param {Array} alunos 
 * @returns {Array}
 */
function getAlunosAtivos(alunos) {
  return (alunos || []).filter(aluno => aluno.situacao?.ativo === true);
}

/**
 * Partes do nome do aluno para exibição: nome e, se inativo, a
 * descrição da situação. Retorna texto puro estruturado; quem renderiza
 * deve inserir cada parte como texto (ou escapar separadamente) e só
 * então montar o HTML intencional ao redor.
 * @param {Object} aluno
 * @returns {{ nome: string, situacaoDescricao: string|null }}
 */
function getPartesNomeComSituacao(aluno) {
  const inativo = aluno.situacao && aluno.situacao.ativo !== true && aluno.situacao.descricao;
  return {
    nome: aluno.nome ?? '',
    situacaoDescricao: inativo ? aluno.situacao.descricao : null,
  };
}

/**
 * Retorna o nome do aluno formatado com sua situação (se inativo),
 * em texto puro, seguro para exportação e para escapeHtml.
 * @param {Object} aluno
 * @returns {string}
 */
function getNomeComSituacao(aluno) {
  const { nome, situacaoDescricao } = getPartesNomeComSituacao(aluno);
  return situacaoDescricao ? `${nome} (${situacaoDescricao})` : nome;
}
