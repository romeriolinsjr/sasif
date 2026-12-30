// ==================================================================
// Módulo: gravacaoConferencia.js
// Responsabilidade: Gravar os itens marcados na comparação do arquivo de
// conferência, um processo por vez, e dizer o que ocorreu com cada um. Não lê a
// tela nem mostra mensagens.
// ==================================================================

import { auth, db } from "./firebase.js";
import { explicarErro, marcarDatas } from "./configuracoes.js";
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
import { Aviso, executarTransacao } from "./transacao.js";
import { formatProcessoForDisplay } from "./utils.js";

/** O que ocorreu com o item. */
export const RESULTADOS = {
  gravado: "Gravado",
  alterado: "Gravado, mas a conferir",
  falhou: "Não gravado",
  naoConfirmado: "Não confirmado",
  naoTentado: "Não tentado",
};

const ESPERA_DA_LEITURA_MS = 30000;
// Se uma gravação ficou sem resposta, o Firebase pode segurar também as leituras,
// até a página ser recarregada.
const ESPERA_DA_COMPARACAO_MS = 45000;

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
const CAMPOS_DE_IDENTIDADE = ["devedorId", "numeroProcesso"];
const CAMPOS_DO_PILOTO = [
  ...CAMPOS_DE_IDENTIDADE,
  "tipoProcesso", "exequenteId", "status", "motivoSuspensaoId",
];
const NOMES_DOS_CAMPOS = {
  status: "status",
  motivoSuspensaoId: "motivo da suspensão",
  tipoProcesso: "tipo",
  processoPilotoId: "piloto",
  exequenteId: "exequente",
  valorAtual: "valor ou data do cálculo",
  valorDivida: "valor",
  cdas: "CDAs",
  devedorId: "devedor",
  numeroProcesso: "número",
};

/** Interrompe a gravação: os processos seguintes não são tentados. */
class Interrupcao extends Error {
  constructor(motivo, resultado) {
    super(motivo);
    this.resultado = resultado;
  }
}

function comLimite(promessa, limite) {
  let relogio;
  const espera = new Promise((_, reject) => {
    relogio = setTimeout(
      () => reject(new Error("O banco de dados não respondeu a tempo.")),
      limite
    );
  });
  return Promise.race([promessa, espera]).finally(() => clearTimeout(relogio));
}

/**
 * Texto para comparar datas e campos ausentes. Os campos vão em ordem alfabética,
 * porque o banco pode devolver o mesmo grupo de campos em ordens diferentes.
 */
const normalizar = (valor) =>
  JSON.stringify(marcarDatas(valor ?? null), (_, parte) =>
    parte && typeof parte === "object" && !Array.isArray(parte)
      ? Object.fromEntries(
          Object.keys(parte)
            .sort()
            .map((campo) => [campo, parte[campo]])
        )
      : parte
  );
const lerCampo = (processo, campo) =>
  campo === "status" ? processo.status || "Ativo" : processo[campo];

function listarMudancas(antes, agora, campos) {
  return [
    ...new Set(
      campos
        .filter(
          (campo) =>
            normalizar(lerCampo(antes, campo)) !==
            normalizar(lerCampo(agora, campo))
        )
        .map((campo) => NOMES_DOS_CAMPOS[campo])
    ),
  ];
}

const mudou = (oQue, mudancas) =>
  new Aviso(
    `${oQue} mudou no SASIF depois que você abriu o arquivo (${mudancas.join(", ")}).`
  );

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

/** Se o banco já tem tudo o que seria gravado. */
function jaTemOProposto(atual, { campos }) {
  return Object.entries(campos)
    .filter(([campo]) => !["uidUsuario", "atualizadoEm"].includes(campo))
    .every(([campo, valor]) => {
      const noBanco = campo
        .split(".")
        .reduce((objeto, parte) => objeto?.[parte], atual);
      return normalizar(noBanco) === normalizar(valor);
    });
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
  // Criado fora da transação: se ela for repetida, o registro é o mesmo.
  const historicoRef = processoRef.collection("historicoValores").doc();
  const gravacao = montarGravacao(tarefa);
  const { campos } = gravacao;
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

  let enviada = false;
  try {
    await executarTransacao(async (transacao) => {
      if (processo) {
        const doc = await transacao.get(processoRef);
        if (!doc.exists)
          throw new Aviso("O processo foi excluído depois que você abriu o arquivo.");
        const mudancas = listarMudancas(processo, doc.data(), [
          ...CAMPOS_DE_IDENTIDADE,
          ...itens.flatMap((item) => CAMPOS_CONFERIDOS[item.bloco]),
        ]);
        if (mudancas.length > 0) {
          // O Firebase repete a transação quando a resposta se perde: a mudança
          // encontrada pode ser desta mesma gravação.
          if (enviada && jaTemOProposto(doc.data(), gravacao))
            throw Object.assign(new Error("Resposta perdida."), {
              code: "unknown",
            });
          throw mudou("O processo", mudancas);
        }
      }
      if (pilotoId) {
        const doc = await transacao.get(processosRef.doc(pilotoId));
        const esperado = esperados.get(pilotoId);
        if (!doc.exists) throw new Aviso("O piloto não está mais cadastrado.");
        const mudancas = listarMudancas(esperado, doc.data(), CAMPOS_DO_PILOTO);
        if (mudancas.length > 0)
          throw mudou(
            `O piloto ${formatProcessoForDisplay(esperado.numeroProcesso)}`,
            mudancas
          );
      }
      for (const { ref, campo, nome, antes } of cadastros) {
        const doc = await transacao.get(ref);
        const anterior = antes.find((item) => item.id === ref.id);
        if (!doc.exists || doc.data()[campo] !== anterior?.[campo])
          throw new Aviso(
            `${nome} foi alterado ou excluído depois que você abriu o arquivo.`
          );
      }
      if (processo) transacao.update(processoRef, campos);
      else transacao.set(processoRef, campos);
      if (gravacao.registro) transacao.set(historicoRef, gravacao.registro);
      enviada = true;
    });
  } catch (error) {
    if (error instanceof Aviso || error.code === "permission-denied") throw error;
    const semResposta = ["tempo-esgotado", "unavailable", "deadline-exceeded"];
    // Depois do envio, uma falha não garante que o banco não gravou.
    if (error.code === "tempo-esgotado" || (enviada && !ehRecusa(error)))
      throw new Interrupcao(
        "O banco de dados não respondeu a tempo.",
        "naoConfirmado"
      );
    if (semResposta.includes(error.code))
      throw new Interrupcao(explicarErro(error), "falhou");
    throw error;
  }
}

/** Falhas em que o banco respondeu que não gravou. */
const ehRecusa = (error) =>
  [
    "aborted", "failed-precondition", "invalid-argument", "not-found",
    "already-exists", "out-of-range", "resource-exhausted", "unauthenticated",
  ].includes(error.code);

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
  const aprovados = new Set(marcados);
  const tarefas = linhas
    .map((linha) => ({
      linha,
      itens: linha.itens.filter((item) => aprovados.has(item)),
    }))
    .filter(({ itens }) => itens.length > 0)
    .sort((a, b) => getOrdem(a) - getOrdem(b));

  const resultados = new Map();
  const anotar = ({ itens }, resultado, motivo = "") =>
    itens.forEach((item) => resultados.set(item, { resultado, motivo }));
  const esperados = new Map(banco.processos.map((p) => [p.id, p]));
  /** Pilotos que não foram gravados, com o motivo. */
  const pilotosComFalha = new Map();
  let interrupcao = "";

  for (const [i, tarefa] of tarefas.entries()) {
    const { processo, numero } = tarefa.linha;
    const id = processo?.id || numero;
    if (interrupcao) {
      anotar(tarefa, "naoTentado", "A gravação foi interrompida antes deste processo.");
      continue;
    }
    aoAvancar(i, tarefas.length);

    const pilotoId = getPilotoId(tarefa.itens);
    if (pilotosComFalha.has(pilotoId)) {
      anotar(
        tarefa,
        "naoTentado",
        `Depende do piloto ${formatProcessoForDisplay(
          esperados.get(pilotoId)?.numeroProcesso || pilotoId
        )}, que não foi gravado: ${pilotosComFalha.get(pilotoId)}`
      );
      continue;
    }

    try {
      if (!navigator.onLine)
        throw new Interrupcao("Sem internet.", "naoTentado");
      try {
        await comLimite(conferirAntes(tarefa), ESPERA_DA_LEITURA_MS);
      } catch (error) {
        if (error instanceof Aviso || error.code === "permission-denied")
          throw error;
        // Só leitura: nada foi enviado para gravação.
        throw new Interrupcao(explicarErro(error), "naoTentado");
      }
      await gravarProcesso(tarefa, { banco, esperados });
      anotar(tarefa, "gravado");
      esperados.set(
        id,
        Object.assign({}, processo, ...tarefa.itens.map((item) => item.campos))
      );
    } catch (error) {
      console.error("Falha ao gravar um processo da conferência:", error);
      const motivo = explicarErro(error);
      anotar(
        tarefa,
        error.resultado || "falhou",
        error.resultado === "naoConfirmado"
          ? `${motivo} A gravação pode ter ocorrido.`
          : motivo
      );
      pilotosComFalha.set(id, motivo);
      if (error instanceof Interrupcao || error.code === "permission-denied")
        interrupcao = motivo;
    }
  }
  aoAvancar(tarefas.length, tarefas.length);
  return { resultados, interrupcao };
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
    const estaNoBanco = final?.estado === "igual";
    if (registro.resultado === "naoConfirmado") {
      registro.resultado = estaNoBanco ? "gravado" : "falhou";
      registro.motivo = estaNoBanco
        ? "O banco demorou a responder, mas a comparação final confirmou a gravação."
        : "O banco não respondeu a tempo, e a comparação final não encontrou a mudança.";
    } else if (registro.resultado === "gravado" && !estaNoBanco) {
      registro.resultado = "alterado";
      registro.motivo =
        final?.impedimento ||
        "Foi gravado, mas a comparação final encontrou outro conteúdo. Outra pessoa pode ter alterado o processo em seguida.";
    } else if (registro.resultado !== "gravado" && estaNoBanco) {
      registro.motivo += " Na comparação final, o SASIF já estava assim.";
    }
  });
  return { comparacao, avisos: listarAvisosFinais(banco, resultados) };
}

/** Repete, depois da gravação, as consultas feitas fora das transações. */
function listarAvisosFinais({ processos, deOutros }, resultados) {
  const porId = new Map(processos.map((p) => [p.id, p]));
  const todos = [...processos, ...deOutros];
  const avisos = new Set();
  resultados.forEach(({ resultado }, item) => {
    if (!["gravado", "alterado"].includes(resultado)) return;
    const numero = item.numero;
    const exibido = formatProcessoForDisplay(numero);
    const gravados = todos.filter((p) => p.numeroProcesso === numero);
    if (gravados.length > 1)
      avisos.add(`O processo ${exibido} está cadastrado mais de uma vez.`);
    gravados.forEach((p) => {
      if (!["tipo", "novo"].includes(item.bloco)) return;
      if (
        p.tipoProcesso === "apenso" &&
        porId.get(p.processoPilotoId)?.tipoProcesso !== "piloto"
      )
        avisos.add(`O apenso ${exibido} está sem piloto válido.`);
      if (
        p.tipoProcesso !== "piloto" &&
        processos.some(
          (a) => a.tipoProcesso === "apenso" && a.processoPilotoId === p.id
        )
      )
        avisos.add(`O processo ${exibido} não é piloto, mas tem apenso vinculado.`);
    });
  });
  return [...avisos];
}
