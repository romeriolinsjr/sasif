// ==================================================================
// Módulo: exclusoes.js
// Responsabilidade: Excluir um registro com tudo o que está ligado a ele.
// Regra única, usada por processos, devedores, investigações e demandas.
// ==================================================================

import { mensagemDeFalha } from "./acesso.js";
import { db, storage } from "./firebase.js";
import {
  showLoadingOverlay,
  hideLoadingOverlay,
  updateLoadingOverlay,
} from "./ui.js";
import { apagarCaminhos, lerDoServidor } from "./configuracoes.js";

// Nome de cada item na janela de confirmação: [singular, plural].
const NOMES = {
  processos: ["processo", "processos"],
  corresponsaveis: ["corresponsável", "corresponsáveis"],
  penhoras: ["constrição", "constrições"],
  audiencias: ["audiência", "audiências"],
  anexos: ["anexo", "anexos"],
  incidentesProcessuais: ["incidente", "incidentes"],
  historicoValores: ["registro de valor", "registros de valor"],
};

/** Divide uma lista em blocos: o Firestore aceita dez valores por consulta. */
function emBlocos(lista, tamanho = 10) {
  const blocos = [];
  for (let i = 0; i < lista.length; i += tamanho)
    blocos.push(lista.slice(i, i + tamanho));
  return blocos;
}

/**
 * Levanta tudo o que está ligado aos processos, inclusive os próprios.
 * @param {object[]} processos - Processos do mesmo devedor, com 'id'.
 * @returns {Promise<{arquivos: string[], documentos: Map<string, Set<string>>}>}
 *   Os arquivos no Storage e, por coleção, os caminhos dos documentos.
 */
async function levantarProcessos(processos) {
  const documentos = new Map(
    Object.keys(NOMES).map((colecao) => [colecao, new Set()])
  );
  const arquivos = [];
  const devedorId = processos[0]?.devedorId;

  for (const bloco of emBlocos(processos)) {
    const ids = bloco.map((p) => p.id);
    const numeros = bloco.map((p) => p.numeroProcesso).filter(Boolean);
    const consultas = [
      "corresponsaveis",
      "penhoras",
      "audiencias",
      "anexos",
    ].map(async (colecao) => {
      const { docs } = await lerDoServidor(
        db.collection(colecao).where("processoId", "in", ids)
      );
      docs.forEach((doc) => {
        documentos.get(colecao).add(doc.ref.path);
        if (colecao === "anexos" && doc.data().storagePath)
          arquivos.push(doc.data().storagePath);
      });
    });
    // O incidente se liga ao processo pelo número, que pode estar repetido
    // em outro devedor.
    if (numeros.length > 0)
      consultas.push(
        lerDoServidor(
          db
            .collection("incidentesProcessuais")
            .where("numeroProcessoPrincipal", "in", numeros)
        ).then(({ docs }) =>
          docs
            .filter((doc) => doc.data().devedorId === devedorId)
            .forEach((doc) =>
              documentos.get("incidentesProcessuais").add(doc.ref.path)
            )
        )
      );
    ids.forEach((id) => {
      documentos.get("processos").add(`processos/${id}`);
      consultas.push(
        lerDoServidor(
          db.collection("processos").doc(id).collection("historicoValores")
        ).then(({ docs }) =>
          docs.forEach((doc) =>
            documentos.get("historicoValores").add(doc.ref.path)
          )
        )
      );
    });
    await Promise.all(consultas);
  }
  return { arquivos, documentos };
}

/** Texto com as quantidades, para a janela de confirmação. */
export function listarQuantidades(quantidades) {
  return quantidades
    .filter(([quantidade]) => quantidade > 0)
    .map(
      ([quantidade, singular, plural]) =>
        `- ${quantidade} ${quantidade === 1 ? singular : plural}`
    )
    .join("\n");
}

/**
 * Apaga um arquivo do Storage. O arquivo que já não existe não impede a
 * exclusão; qualquer outra falha interrompe.
 * @param {string} caminhoOuEndereco - O caminho ou o endereço (URL) do arquivo.
 */
export async function apagarArquivo(caminhoOuEndereco) {
  let referencia;
  if (/^https?:/.test(caminhoOuEndereco)) {
    try {
      referencia = storage.refFromURL(caminhoOuEndereco);
    } catch (error) {
      console.warn("O endereço não é de um arquivo do Storage:", error);
      return;
    }
  } else {
    referencia = storage.ref(caminhoOuEndereco);
  }
  try {
    await referencia.delete();
  } catch (error) {
    if (error.code !== "storage/object-not-found") throw error;
  }
}

/**
 * Exclui, depois da confirmação: primeiro os arquivos, depois os documentos
 * vinculados e, por último, os principais. Assim, se algo falhar no meio, o
 * registro principal continua na tela, e basta repetir a exclusão.
 * @param {Function} levantar - Função assíncrona que devolve 'mensagem',
 *   'arquivos' e 'caminhos' (os principais no fim), ou null para desistir.
 * @returns {Promise<boolean>} Se a exclusão foi concluída.
 */
export async function excluirComVinculos(levantar) {
  let plano;
  showLoadingOverlay("Conferindo os dados vinculados...");
  try {
    plano = await levantar();
  } catch (error) {
    console.error("Erro ao conferir os dados vinculados:", error);
    hideLoadingOverlay();
    alert(
      "Não foi possível conferir os dados vinculados. Nada foi excluído. Verifique a internet e tente de novo."
    );
    return false;
  }
  hideLoadingOverlay();
  if (!plano || !confirm(plano.mensagem)) return false;

  showLoadingOverlay("Excluindo...");
  try {
    for (const [i, arquivo] of plano.arquivos.entries()) {
      updateLoadingOverlay(
        Math.round((i / plano.arquivos.length) * 100),
        `Excluindo os arquivos: ${i} / ${plano.arquivos.length}...`
      );
      await apagarArquivo(arquivo);
    }
    await apagarCaminhos(plano.caminhos, "Excluindo");
    return true;
  } catch (error) {
    console.error("Erro na exclusão:", error);
    alert(
      mensagemDeFalha(
        error,
        "A exclusão não foi concluída. Parte dos dados vinculados pode já ter sido apagada.\n\nVerifique a internet e repita a exclusão.",
        "A exclusão não foi concluída: sua conta não tem permissão para excluir estes dados. Parte dos dados vinculados pode já ter sido apagada."
      )
    );
    return false;
  } finally {
    hideLoadingOverlay();
  }
}

/** Caminhos dos documentos levantados, com os processos no fim. */
function juntarCaminhos({ documentos }) {
  return Object.keys(NOMES)
    .filter((colecao) => colecao !== "processos")
    .concat("processos")
    .flatMap((colecao) => [...documentos.get(colecao)]);
}

function quantidadesDe({ documentos }) {
  return Object.keys(NOMES).map((colecao) => [
    documentos.get(colecao).size,
    ...NOMES[colecao],
  ]);
}

/**
 * Exclui um processo, com os acessórios e, se houver, os apensos.
 * @param {object} processo - O processo, com 'id'.
 * @param {object[]} apensos - Os apensos que devem ser excluídos com ele.
 * @param {string} pergunta - O início da mensagem de confirmação.
 */
export function excluirProcessoComVinculos(processo, apensos, pergunta) {
  return excluirComVinculos(async () => {
    const levantado = await levantarProcessos([...apensos, processo]);
    return {
      mensagem: `${pergunta}\n\nSerão excluídos PERMANENTEMENTE:\n${listarQuantidades(
        quantidadesDe(levantado)
      )}\n\nEsta ação não pode ser desfeita.`,
      arquivos: levantado.arquivos,
      caminhos: juntarCaminhos(levantado),
    };
  });
}

/**
 * Exclui um devedor, com os processos e acessórios. É impedida enquanto houver
 * demanda estrutural.
 */
export function excluirDevedorComVinculos(devedorId, razaoSocial) {
  return excluirComVinculos(async () => {
    const doDevedor = (colecao) =>
      lerDoServidor(db.collection(colecao).where("devedorId", "==", devedorId));

    if (!(await doDevedor("demandasEstruturais")).empty) {
      alert(
        `Não é possível excluir ${razaoSocial}, porque há uma demanda estrutural deste devedor.\n\nNada foi excluído. Se a demanda não for mais necessária, exclua-a antes, em Demandas Estruturais.`
      );
      return null;
    }

    const processos = (await doDevedor("processos")).docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));
    const levantado = await levantarProcessos(processos);
    // Alcança também o que sobrou de processos excluídos antes.
    for (const colecao of ["incidentesProcessuais", "audiencias"])
      (await doDevedor(colecao)).docs.forEach((doc) =>
        levantado.documentos.get(colecao).add(doc.ref.path)
      );
    const lista = listarQuantidades(quantidadesDe(levantado));
    return {
      mensagem: `ATENÇÃO!\n\nTem certeza que deseja excluir o devedor ${razaoSocial}?\n\n${
        lista
          ? `Também serão excluídos PERMANENTEMENTE:\n${lista}`
          : "Não há dados vinculados a ele."
      }\n\nEsta ação não pode ser desfeita.`,
      arquivos: levantado.arquivos,
      caminhos: [
        ...juntarCaminhos(levantado),
        `grandes_devedores/${devedorId}`,
      ],
    };
  });
}

/** Exclui uma investigação fiscal, com as suas audiências. */
export function excluirInvestigacaoComVinculos(investigacaoId) {
  return excluirComVinculos(async () => {
    const { docs } = await lerDoServidor(
      db.collection("audiencias").where("investigacaoId", "==", investigacaoId)
    );
    const lista = listarQuantidades([[docs.length, ...NOMES.audiencias]]);
    return {
      mensagem: `Tem certeza que deseja excluir este processo de investigação?${
        lista ? `\n\nTambém serão excluídas:\n${lista}` : ""
      }\n\nEsta ação é irreversível.`,
      arquivos: [],
      caminhos: [
        ...docs.map((doc) => doc.ref.path),
        `investigacoesFiscais/${investigacaoId}`,
      ],
    };
  });
}

/** Exclui uma demanda estrutural, com os arquivos dos eventos. */
export function excluirDemandaComVinculos(demandaId, razaoSocial) {
  return excluirComVinculos(async () => {
    const doc = await db
      .collection("demandasEstruturais")
      .doc(demandaId)
      .get({ source: "server" });
    const demanda = doc.data() || {};
    const eventos = demanda.eventos || [];
    const atos = demanda.atosDeAudiencia || [];
    const arquivos = eventos.map((e) => e.anexoURL).filter(Boolean);
    const lista = listarQuantidades([
      [(demanda.eixos || []).length, "eixo", "eixos"],
      [(demanda.atores || []).length, "ator", "atores"],
      [eventos.length, "evento do histórico", "eventos do histórico"],
      [arquivos.length, "arquivo anexo", "arquivos anexos"],
      [atos.length, "ato processual", "atos processuais"],
      [
        atos.flatMap((ato) => ato.encaminhamentos || []).length,
        "encaminhamento",
        "encaminhamentos",
      ],
    ]);
    return {
      mensagem: `Tem certeza que deseja excluir a demanda estrutural de ${razaoSocial}?${
        lista ? `\n\nSerão excluídos PERMANENTEMENTE:\n${lista}` : ""
      }\n\nEsta ação não pode ser desfeita. O devedor e os processos não são excluídos.`,
      arquivos,
      caminhos: [`demandasEstruturais/${demandaId}`],
    };
  });
}

/**
 * Confere se um exequente ou motivo está em uso. Se estiver, avisa.
 * @param {string} campo - O campo do processo que guarda o identificador.
 * @param {string} id - O identificador do exequente ou motivo.
 * @param {string} nome - "exequente" ou "motivo", para a mensagem.
 * @returns {Promise<boolean>} Se a exclusão pode continuar.
 */
export async function podeExcluirCadastro(campo, id, nome) {
  try {
    const { size } = await lerDoServidor(
      db.collection("processos").where(campo, "==", id)
    );
    if (size === 0) return true;
    alert(
      `Este ${nome} não pode ser excluído, porque está em uso em ${size} processo(s).\n\nAntes de excluir, altere esses processos.`
    );
  } catch (error) {
    console.error("Erro ao conferir o uso:", error);
    alert(
      "Não foi possível conferir se o cadastro está em uso. Nada foi excluído. Verifique a internet."
    );
  }
  return false;
}
