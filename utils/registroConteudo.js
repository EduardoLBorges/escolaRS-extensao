/**
 * Detecção de aulas salvas sem registro de habilidades/conteúdo.
 *
 * Ao salvar uma chamada sem conteúdo, a extensão grava registroConteudo
 * como "Aula"; registros vindos do portal também podem trazer
 * "undefined" ou vir vazios. Essas aulas já têm chamada salva, mas
 * estão sem o registro de habilidades — é essa pendência que o filtro
 * "Sem registro" do registro de chamadas identifica.
 *
 * Aula ainda não registrada (sem chamada salva na data) NÃO entra:
 * ela é pendência de chamada, não de registro de conteúdo.
 *
 * O módulo é puro (sem DOM/storage/rede) para poder ser testado fora
 * do Chrome.
 */
const RegistroConteudo = (() => {
  const CONTEUDOS_SEM_REGISTRO = new Set(['', 'aula', 'undefined', 'null']);

  function normalizarConteudo(valor) {
    if (valor === null || valor === undefined) return '';
    return String(valor).trim().toLowerCase();
  }

  function conteudoSemRegistro(valor) {
    return CONTEUDOS_SEM_REGISTRO.has(normalizarConteudo(valor));
  }

  // Só chamada já salva conta; sem chamada, não é "sem registro".
  function chamadaSemRegistro(chamada) {
    if (!chamada || typeof chamada !== 'object') return false;
    return conteudoSemRegistro(chamada.registroConteudo);
  }

  function normalizarData(valor) {
    if (!valor) return '';
    let texto = String(valor).trim();
    if (texto.includes('T')) texto = texto.split('T')[0];
    if (texto.includes(' ')) texto = texto.split(' ')[0];
    if (texto.includes('/')) {
      const partes = texto.split('/');
      if (partes.length === 3) {
        return `${partes[2]}-${partes[1].padStart(2, '0')}-${partes[0].padStart(2, '0')}`;
      }
    }
    return texto;
  }

  function chamadaNaData(disciplina, isoDate) {
    const chamadas = disciplina?.chamadas;
    if (!Array.isArray(chamadas) || !isoDate) return null;
    return chamadas.find(c => normalizarData(c?.data) === isoDate) || null;
  }

  function aulaSemRegistroNaData(disciplina, isoDate) {
    return chamadaSemRegistro(chamadaNaData(disciplina, isoDate));
  }

  // Conta aulas sem registro numa lista de itens { disciplina, isoDate }
  // (views de dia/semana/histórico montam itens nesse formato).
  function contarSemRegistro(itens) {
    if (!Array.isArray(itens)) return 0;
    return itens.filter(item =>
      aulaSemRegistroNaData(item?.disciplina || item?.aulaConfig?.disciplina, item?.isoDate)
    ).length;
  }

  return {
    normalizarConteudo,
    conteudoSemRegistro,
    chamadaSemRegistro,
    normalizarData,
    chamadaNaData,
    aulaSemRegistroNaData,
    contarSemRegistro,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = RegistroConteudo;
}
