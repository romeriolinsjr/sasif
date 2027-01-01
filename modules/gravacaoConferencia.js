// ==================================================================
// Módulo: gravacaoConferencia.js
// Responsabilidade: Gravar os itens marcados na comparação do arquivo de
// conferência ou do de atualização, um processo por vez, e dizer o que ocorreu com
// cada um. Não lê a tela nem mostra mensagens.
// ==================================================================

import { auth, db } from "./firebase.js";
import { compararCada } from "./arquivoDeAtualizacao.js";
import {
  buscarApensosDoPiloto,
  buscarProcesso,
  buscarProcessosPor,
  montarAtualizacaoDeValor,
} from "./regrasProcessos.js";
import {
  ESPERA_DA_COMPARACAO_MS,
  comLimiteSemAvanco,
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
 * @param {object} tarefa - A "linha" da comparação, os "itens" marcados, o
 * "banco", com a situação do devedor na abertura, e os "esperados", com os
 * processos dele como devem estar agora, já com o que esta gravação mudou.
 */
async function gravarProcesso(tarefa) {
  const { linha, itens, banco, esperados } = tarefa;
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
 * @param {object[]} comparacoes - Os resultados de "compararComBanco", um por
 * devedor. Os devedores são gravados nessa ordem, um por vez.
 * @param {object[]} marcados - Os itens aprovados.
 * @param {(feitos: number, total: number) => void} aoAvancar
 * @returns {Promise<{resultados: Map<object, {resultado: string, motivo: string}>,
 * interrupcao: string}>} O que ocorreu com cada item marcado.
 */
export function gravarItens(comparacoes, marcados, aoAvancar) {
  const tarefas = comparacoes.flatMap((c) => montarTarefas(c, marcados));
  return gravarUmPorVez(tarefas, {
    conferir: conferirAntes,
    gravar: async (tarefa) => {
      await gravarProcesso(tarefa);
      tarefa.esperados.set(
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

/** Os processos a gravar de um devedor, na ordem da gravação. */
function montarTarefas({ linhas, banco }, marcados) {
  const esperados = new Map(banco.processos.map((p) => [p.id, p]));
  return agruparMarcados(linhas, marcados)
    .sort((a, b) => getOrdem(a) - getOrdem(b))
    .map((tarefa) => {
      const pilotoId = getPilotoId(tarefa.itens);
      const numero = esperados.get(pilotoId)?.numeroProcesso || pilotoId;
      return {
        ...tarefa,
        banco,
        esperados,
        id: getId(tarefa.linha),
        dependencias: pilotoId
          ? [{ id: pilotoId, nome: `piloto ${formatProcessoForDisplay(numero)}` }]
          : [],
      };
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
 * O que será gravado em cada processo, para o backup. "Desfazer
 * Gravação" usa isso para reconhecer o que foi alterado depois, por outro caminho.
 * @returns {{id: string, novo: boolean, campos: object}[]}
 */
export function listarPropostas(comparacoes, marcados) {
  const linhas = comparacoes.flatMap((c) => c.linhas);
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
 * Lê o banco de novo, do servidor, e corrige os resultados pelo que encontrou. Se
 * a leitura parar no meio, vale o que já foi lido.
 * @param {{conteudo: object, comparacao: object}[]} blocos - Os devedores que
 * tinham itens marcados.
 * @param {Map} resultados - O de "gravarItens", que é atualizado.
 * @param {(feitos: number, total: number) => void} aoAvancar
 * @returns {Promise<{novos: Map<object, {comparacao: object, impedimento: string}>,
 * erro: Error|null, avisos: string[]}>} A nova comparação de cada bloco lido, a
 * falha que parou a leitura e os problemas de cadastro nos processos gravados.
 */
export async function conferirGravacao(blocos, resultados, aoAvancar) {
  const lidos = new Map();
  let erro = null;
  try {
    await comLimiteSemAvanco(
      (avancar) =>
        compararCada(
          blocos.map(({ conteudo }) => conteudo),
          (novo) => {
            avancar();
            if (novo) lidos.set(novo.conteudo, novo);
            aoAvancar(lidos.size, blocos.length);
          }
        ),
      ESPERA_DA_COMPARACAO_MS
    );
  } catch (error) {
    erro = error;
  }

  const novos = new Map();
  const avisos = [];
  blocos.forEach((bloco) => {
    const novo = lidos.get(bloco.conteudo);
    if (!novo) return;
    novos.set(bloco, novo);
    if (novo.impedimento) return;
    const finais = new Map(
      novo.comparacao.linhas.flatMap((linha) =>
        linha.itens.map((item) => [item.id, item])
      )
    );
    const doBloco = bloco.comparacao.linhas
      .flatMap((linha) => linha.itens)
      .filter((item) => resultados.has(item));
    doBloco.forEach((item) => {
      const registro = resultados.get(item);
      const final = finais.get(item.id);
      registro.final = final?.banco || "";
      corrigirResultado(registro, final?.estado === "igual", final?.impedimento);
    });
    avisos.push(
      ...listarAvisosFinais(
        novo.comparacao.banco,
        new Map(doBloco.map((item) => [item, resultados.get(item)]))
      )
    );
  });
  return { novos, erro, avisos };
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
