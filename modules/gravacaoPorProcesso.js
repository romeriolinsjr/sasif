// ==================================================================
// Módulo: gravacaoPorProcesso.js
// Responsabilidade: O que a gravação do arquivo de conferência e "Desfazer
// Gravação" fazem igual: uma transação por processo, conferência do que estava na
// tela, falhas e interrupção. Não lê a tela nem mostra mensagens.
// ==================================================================

import { db } from "./firebase.js";
import { explicarErro, marcarDatas } from "./configuracoes.js";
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
// até a página ser recarregada. Conta só o tempo sem avanço.
export const ESPERA_DA_COMPARACAO_MS = 45000;

export const CAMPOS_DE_IDENTIDADE = ["devedorId", "numeroProcesso"];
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

export function comLimite(promessa, limite) {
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
 * Dá erro se a operação ficar parada por mais que o limite. Cada avanço recomeça a
 * contagem: com muitos devedores, a demora não é falha.
 * @param {(avancar: () => void) => Promise} operacao - Chama "avancar" a cada parte
 * concluída. Depois do limite, "avancar" dá erro, para que a operação pare.
 */
export function comLimiteSemAvanco(operacao, limite) {
  let relogio;
  let terminou = false;
  const espera = new Promise((resolve, reject) => {
    const avancar = () => {
      if (terminou) throw new Error("A operação já foi encerrada.");
      clearTimeout(relogio);
      relogio = setTimeout(
        () => reject(new Error("O banco de dados não respondeu a tempo.")),
        limite
      );
    };
    avancar();
    operacao(avancar).then(resolve, reject);
  });
  return espera.finally(() => {
    terminou = true;
    clearTimeout(relogio);
  });
}

/**
 * Texto para comparar datas e campos ausentes. Os campos vão em ordem alfabética,
 * porque o banco pode devolver o mesmo grupo de campos em ordens diferentes.
 */
export const normalizar = (valor) =>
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

export function listarMudancas(antes, agora, campos) {
  return [
    ...new Set(
      campos
        .filter(
          (campo) =>
            normalizar(lerCampo(antes, campo)) !==
            normalizar(lerCampo(agora, campo))
        )
        .map((campo) => NOMES_DOS_CAMPOS[campo] || "outros dados")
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

/** Se o banco já tem tudo o que seria gravado. */
function jaTemOProposto(atual, campos) {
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
 * Grava um processo numa transação, se nada do que importa mudou desde que foi
 * mostrado na tela.
 * @param {object} gravacao
 * @param {object} gravacao.processoRef - O documento do processo.
 * @param {object|null} gravacao.processo - Como estava na tela; null, se novo.
 * @param {object} gravacao.campos - O que será gravado.
 * @param {object} [gravacao.finais] - Como os campos devem ficar no banco, se
 * "campos" tiver comandos do Firebase, como o de apagar.
 * @param {object} [gravacao.registro] - O registro do histórico de valores.
 * @param {string[]} gravacao.conferidos - Campos que não podem ter mudado.
 * @param {object} [gravacao.piloto] - O piloto do vínculo, como deve estar agora.
 * @param {{ref: object, campo: string, nome: string, antes: object[]}[]}
 * gravacao.cadastros - Precisam existir com o mesmo nome.
 */
export async function gravarEmTransacao({
  processoRef,
  processo,
  campos,
  finais = campos,
  registro,
  conferidos,
  piloto,
  cadastros,
}) {
  // Criado fora da transação: se ela for repetida, o registro é o mesmo.
  const historicoRef = processoRef.collection("historicoValores").doc();
  let enviada = false;
  try {
    await executarTransacao(async (transacao) => {
      if (processo) {
        const doc = await transacao.get(processoRef);
        if (!doc.exists)
          throw new Aviso("O processo foi excluído depois que você abriu o arquivo.");
        const mudancas = listarMudancas(processo, doc.data(), [
          ...CAMPOS_DE_IDENTIDADE,
          ...conferidos,
        ]);
        if (mudancas.length > 0) {
          // O Firebase repete a transação quando a resposta se perde: a mudança
          // encontrada pode ser desta mesma gravação.
          if (enviada && jaTemOProposto(doc.data(), finais))
            throw Object.assign(new Error("Resposta perdida."), {
              code: "unknown",
            });
          throw mudou("O processo", mudancas);
        }
      }
      if (piloto) {
        const doc = await transacao.get(
          db.collection("processos").doc(piloto.id)
        );
        if (!doc.exists) throw new Aviso("O piloto não está mais cadastrado.");
        const mudancas = listarMudancas(piloto, doc.data(), CAMPOS_DO_PILOTO);
        if (mudancas.length > 0)
          throw mudou(
            `O piloto ${formatProcessoForDisplay(piloto.numeroProcesso)}`,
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
      if (registro) transacao.set(historicoRef, registro);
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

// ==================================================================
// GRAVAÇÃO DE TODOS
// ==================================================================

/**
 * Grava um processo por vez, na ordem recebida. Um problema num processo não
 * impede os demais, salvo os que dependem dele; falta de internet, de resposta ou
 * de permissão interrompe.
 * @param {object[]} tarefas - Cada uma com o "id" do processo, os "itens" que
 * recebem o resultado e as "dependencias": {id, nome}.
 * @param {(tarefa: object) => Promise} conferir - Consultas anteriores à gravação.
 * @param {(tarefa: object) => Promise} gravar
 * @param {(feitos: number, total: number) => void} aoAvancar
 * @returns {Promise<{resultados: Map<object, {resultado: string, motivo: string}>,
 * interrupcao: string}>} O que ocorreu com cada item. Com vários devedores, a fila
 * é uma só: a interrupção em um alcança os seguintes.
 */
export async function gravarUmPorVez(tarefas, { conferir, gravar, aoAvancar }) {
  const resultados = new Map();
  const anotar = ({ itens }, resultado, motivo = "") =>
    itens.forEach((item) => resultados.set(item, { resultado, motivo }));
  /** Processos que não foram gravados, com o motivo. */
  const comFalha = new Map();
  let interrupcao = "";

  for (const [i, tarefa] of tarefas.entries()) {
    if (interrupcao) {
      anotar(tarefa, "naoTentado", "A gravação foi interrompida antes deste processo.");
      continue;
    }
    aoAvancar(i, tarefas.length);

    const dependencia = tarefa.dependencias.find(({ id }) => comFalha.has(id));
    if (dependencia) {
      const motivo = `Depende do ${dependencia.nome}, que não foi gravado: ${comFalha.get(
        dependencia.id
      )}`;
      anotar(tarefa, "naoTentado", motivo);
      comFalha.set(tarefa.id, motivo);
      continue;
    }

    try {
      if (!navigator.onLine)
        throw new Interrupcao("Sem internet.", "naoTentado");
      try {
        await comLimite(conferir(tarefa), ESPERA_DA_LEITURA_MS);
      } catch (error) {
        if (error instanceof Aviso || error.code === "permission-denied")
          throw error;
        // Só leitura: nada foi enviado para gravação.
        throw new Interrupcao(explicarErro(error), "naoTentado");
      }
      await gravar(tarefa);
      anotar(tarefa, "gravado");
    } catch (error) {
      console.error("Falha ao gravar um processo:", error);
      const motivo = explicarErro(error);
      anotar(
        tarefa,
        error.resultado || "falhou",
        error.resultado === "naoConfirmado"
          ? `${motivo} A gravação pode ter ocorrido.`
          : motivo
      );
      comFalha.set(tarefa.id, motivo);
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
 * Corrige o resultado de um item pelo que se leu do banco depois da gravação.
 * @param {object} registro - "resultado" e "motivo", que são atualizados.
 * @param {boolean} estaNoBanco - Se o banco está como se pretendia gravar.
 * @param {string} [impedimento] - O que se descobriu na nova leitura.
 */
export function corrigirResultado(registro, estaNoBanco, impedimento) {
  if (registro.resultado === "naoConfirmado") {
    registro.resultado = estaNoBanco ? "gravado" : "falhou";
    registro.motivo = estaNoBanco
      ? "O banco demorou a responder, mas a comparação final confirmou a gravação."
      : "O banco não respondeu a tempo, e a comparação final não encontrou a mudança.";
  } else if (registro.resultado === "gravado" && !estaNoBanco) {
    registro.resultado = "alterado";
    registro.motivo =
      impedimento ||
      "Foi gravado, mas a comparação final encontrou outro conteúdo. Outra pessoa pode ter alterado o processo em seguida.";
  } else if (registro.resultado !== "gravado" && estaNoBanco) {
    registro.motivo += " Na comparação final, o SASIF já estava assim.";
  }
}

/**
 * Problemas do vínculo de um processo, com a situação atual dos processos do
 * devedor.
 */
export function listarProblemasDoVinculo(processo, processos) {
  const exibido = formatProcessoForDisplay(processo.numeroProcesso);
  const piloto = processos.find((p) => p.id === processo.processoPilotoId);
  const problemas = [];
  if (processo.tipoProcesso === "apenso" && piloto?.tipoProcesso !== "piloto")
    problemas.push(`O apenso ${exibido} está sem piloto válido.`);
  if (
    processo.tipoProcesso !== "piloto" &&
    processos.some(
      (p) => p.tipoProcesso === "apenso" && p.processoPilotoId === processo.id
    )
  )
    problemas.push(`O processo ${exibido} não é piloto, mas tem apenso vinculado.`);
  return problemas;
}
