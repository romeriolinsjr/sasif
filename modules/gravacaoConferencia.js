// ==================================================================
// Módulo: gravacaoConferencia.js
// Responsabilidade: Gravar os itens marcados na comparação do arquivo de
// conferência, um processo por vez, e dizer o que ocorreu com cada um. Não lê a
// tela nem mostra mensagens.
// ==================================================================

import { auth, db } from "./firebase.js";
import {
  compararComBanco,
  lerSituacaoNoBanco,
} from "./comparacaoConferencia.js";
import {
  buscarApensosDoPiloto,
  buscarProcesso,
  buscarProcessosPor,
  montarAtualizacaoDeValor,
} from "./regrasProcessos.js";
import {
  ESPERA_DA_COMPARACAO_MS,
  comLimite,
  corrigirResultado,
  gravarEmTransacao,
  gravarUmPorVez,
  listarProblemasDoVinculo,
} from "./gravacaoPorProcesso.js";
import { Aviso } from "./transacao.js";
import { formatProcessoForDisplay } from "./utils.js";

/**
 * O que não pode ter mudado desde a abertura do arquivo: o que o item grava e
 * aquilo de que ele depende. Mudança nos demais campos não impede a gravação.
 */
const CAMPOS_CONFERIDOS = {
  status: ["status", "motivoSuspensaoId", "tipoProcesso", "processoPilotoId"],
  tipo: [
    "status", "motivoSuspensaoId", "tipoProcesso", "processoPilotoId",
    "exequenteId",
  ],
  valor: ["valorAtual", "valorDivida"],
  cdas: ["cdas"],
};

// ==================================================================
// GRAVAÇÃO DE UM PROCESSO
// ==================================================================

/**
 * Consultas que a transação não consegue fazer. São feitas logo antes dela e
 * repetidas na comparação final.
 */
async function conferirAntes({ linha, itens }) {
  const { numero, processo } = linha;
  const tipo = itens.find((item) => item.bloco === "tipo");
  const mudaDeTipo = tipo && tipo.campos.tipoProcesso !== processo.tipoProcesso;
  const [comMesmoNumero, comMesmoId, apensos] = await Promise.all([
    buscarProcessosPor("numeroProcesso", numero),
    processo ? null : buscarProcesso(numero),
    mudaDeTipo ? buscarApensosDoPiloto(processo.id, processo.devedorId) : [],
  ]);
  if (!processo && (comMesmoNumero.length > 0 || comMesmoId))
    throw new Aviso("O processo foi cadastrado depois que você abriu o arquivo.");
  if (comMesmoNumero.some((p) => p.id !== processo?.id))
    throw new Aviso("O número passou a estar cadastrado mais de uma vez no SASIF.");
  if (apensos.length > 0)
    throw new Aviso(
      `Há ${apensos.length} apenso(s) vinculado(s) a este processo, e o tipo não pode ser alterado.`
    );
}

/** Junta os campos dos itens. O valor leva também o registro do histórico. */
function montarGravacao({ linha, itens }) {
  const { valorAtual, ...campos } = Object.assign(
    {},
    ...itens.map((item) => item.campos)
  );
  const quem = { uidUsuario: auth.currentUser.uid };
  const agora = firebase.firestore.FieldValue.serverTimestamp();
  const valor = valorAtual?.data
    ? montarAtualizacaoDeValor(valorAtual.valor, valorAtual.data)
    : null;
  if (linha.processo)
    return {
      campos: { ...campos, ...valor?.campos, ...quem, atualizadoEm: agora },
      registro: valor?.registro,
    };
  // Processo novo: o nome com ponto criaria um campo errado.
  return {
    campos: {
      ...campos,
      valorAtual: valor
        ? { valor: valor.registro.valor, data: valor.registro.data }
        : { valor: 0, data: agora },
      ...quem,
      criadoEm: agora,
    },
    registro: valor?.registro,
  };
}

/**
 * Grava um processo, se nada do que importa mudou desde a abertura do arquivo.
 * @param {object} tarefa - A "linha" da comparação e os "itens" marcados.
 * @param {object} contexto - "banco", com a situação na abertura, e "esperados",
 * com os processos como devem estar agora, já com o que esta gravação mudou.
 */
async function gravarProcesso(tarefa, { banco, esperados }) {
  const { linha, itens } = tarefa;
  const { processo } = linha;
  const processosRef = db.collection("processos");
  const processoRef = processosRef.doc(processo?.id || linha.numero);
  const { campos, registro } = montarGravacao(tarefa);
  const pilotoId = getPilotoId(itens);

  // Os cadastros usados precisam existir com o mesmo nome.
  const cadastros = [
    campos.motivoSuspensaoId && {
      ref: db.collection("motivos_suspensao").doc(campos.motivoSuspensaoId),
      campo: "descricao",
      nome: "O motivo da suspensão",
      antes: banco.motivos,
    },
    !processo && {
      ref: db.collection("exequentes").doc(campos.exequenteId),
      campo: "nome",
      nome: "O exequente",
      antes: banco.exequentes,
    },
    !processo && {
      ref: db.collection("grandes_devedores").doc(campos.devedorId),
      campo: "cnpj",
      nome: "O devedor",
      antes: [banco.devedor],
    },
  ].filter(Boolean);

  await gravarEmTransacao({
    processoRef,
    processo,
    campos,
    registro,
    conferidos: itens.flatMap((item) => CAMPOS_CONFERIDOS[item.bloco]),
    piloto: pilotoId && (esperados.get(pilotoId) || { id: pilotoId }),
    cadastros,
  });
}

/** O piloto a que os itens vinculam o processo, se houver. */
const getPilotoId = (itens) =>
  itens.map((item) => item.campos.processoPilotoId).find(Boolean);

// ==================================================================
// GRAVAÇÃO DOS ITENS MARCADOS
// ==================================================================

/** Pilotos, demais e apensos: o piloto precisa existir antes do apenso. */
function getOrdem({ linha, itens }) {
  const tipo =
    itens.map((item) => item.campos.tipoProcesso).find(Boolean) ||
    linha.processo?.tipoProcesso;
  return { piloto: 0, apenso: 2 }[tipo] ?? 1;
}

/**
 * Grava os itens marcados, um processo por vez. Um problema num processo não
 * impede os demais; falta de internet, de resposta ou de permissão interrompe.
 * @param {object} comparacao - O resultado de "compararComBanco".
 * @param {object[]} marcados - Os itens aprovados.
 * @param {(feitos: number, total: number) => void} aoAvancar
 * @returns {Promise<{resultados: Map<object, {resultado: string, motivo: string}>,
 * interrupcao: string}>} O que ocorreu com cada item marcado.
 */
export async function gravarItens({ linhas, banco }, marcados, aoAvancar) {
  const esperados = new Map(banco.processos.map((p) => [p.id, p]));
  const tarefas = agruparMarcados(linhas, marcados)
    .sort((a, b) => getOrdem(a) - getOrdem(b))
    .map((tarefa) => {
      const pilotoId = getPilotoId(tarefa.itens);
      const numero = esperados.get(pilotoId)?.numeroProcesso || pilotoId;
      return {
        ...tarefa,
        id: getId(tarefa.linha),
        dependencias: pilotoId
          ? [{ id: pilotoId, nome: `piloto ${formatProcessoForDisplay(numero)}` }]
          : [],
      };
    });
  return gravarUmPorVez(tarefas, {
    conferir: conferirAntes,
    gravar: async (tarefa) => {
      await gravarProcesso(tarefa, { banco, esperados });
      esperados.set(
        tarefa.id,
        Object.assign(
          { id: tarefa.id },
          tarefa.linha.processo,
          ...tarefa.itens.map((item) => item.campos)
        )
      );
    },
    aoAvancar,
  });
}

/** O processo novo recebe o número como identificador. */
const getId = ({ processo, numero }) => processo?.id || numero;

/** Os processos com itens marcados, cada um com esses itens. */
function agruparMarcados(linhas, marcados) {
  const aprovados = new Set(marcados);
  return linhas
    .map((linha) => ({
      linha,
      itens: linha.itens.filter((item) => aprovados.has(item)),
    }))
    .filter(({ itens }) => itens.length > 0);
}

/**
 * O que será gravado em cada processo, para o backup do devedor. "Desfazer
 * Gravação" usa isso para reconhecer o que foi alterado depois, por outro caminho.
 * @returns {{id: string, novo: boolean, campos: object}[]}
 */
export function listarPropostas({ linhas }, marcados) {
  return agruparMarcados(linhas, marcados).map(({ linha, itens }) => {
    const campos = Object.assign({}, ...itens.map((item) => item.campos));
    const { valorAtual } = campos;
    if (valorAtual?.data) {
      const { valor, data } = montarAtualizacaoDeValor(
        valorAtual.valor,
        valorAtual.data
      ).registro;
      campos.valorAtual = { ...linha.processo?.valorAtual, valor, data };
    }
    return { id: getId(linha), novo: !linha.processo, campos };
  });
}

// ==================================================================
// COMPARAÇÃO FINAL
// ==================================================================

/**
 * Lê o banco de novo, do servidor, e corrige os resultados pelo que encontrou.
 * @param {object} conteudo - O arquivo de conferência.
 * @param {Map} resultados - O de "gravarItens", que é atualizado.
 * @returns {Promise<{comparacao: object, avisos: string[]}>} A nova comparação e
 * os problemas de cadastro encontrados nos processos gravados.
 */
export async function conferirGravacao(conteudo, resultados) {
  const banco = await comLimite(
    lerSituacaoNoBanco(conteudo),
    ESPERA_DA_COMPARACAO_MS
  );
  const comparacao = compararComBanco(conteudo, banco);
  const finais = new Map(
    comparacao.linhas.flatMap((linha) =>
      linha.itens.map((item) => [item.id, item])
    )
  );
  resultados.forEach((registro, item) => {
    const final = finais.get(item.id);
    registro.final = final?.banco || "";
    corrigirResultado(registro, final?.estado === "igual", final?.impedimento);
  });
  return { comparacao, avisos: listarAvisosFinais(banco, resultados) };
}

/** Repete, depois da gravação, as consultas feitas fora das transações. */
function listarAvisosFinais({ processos, deOutros }, resultados) {
  const todos = [...processos, ...deOutros];
  const avisos = new Set();
  resultados.forEach(({ resultado }, item) => {
    if (!["gravado", "alterado"].includes(resultado)) return;
    const numero = item.numero;
    const exibido = formatProcessoForDisplay(numero);
    const gravados = todos.filter((p) => p.numeroProcesso === numero);
    if (gravados.length > 1)
      avisos.add(`O processo ${exibido} está cadastrado mais de uma vez.`);
    if (["tipo", "novo"].includes(item.bloco))
      gravados.forEach((p) =>
        listarProblemasDoVinculo(p, processos).forEach((a) => avisos.add(a))
      );
  });
  return [...avisos];
}
