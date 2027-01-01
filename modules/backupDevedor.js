// ==================================================================
// Módulo: backupDevedor.js
// Responsabilidade: Backup de um só devedor ou parcial, com alguns, baixado antes
// de gravar o arquivo de conferência ou o de atualização e antes de "Desfazer
// Gravação": o cadastro, os processos e o histórico de valores. Não serve para a
// restauração, que o recusa.
// ==================================================================

import { auth, db } from "./firebase.js";
import {
  hideLoadingOverlay,
  showLoadingOverlay,
  updateLoadingOverlay,
} from "./ui.js";
import { emBlocos } from "./conferenciaPje.js";
import {
  TIPO_BACKUP_DE_DEVEDOR,
  TIPO_BACKUP_PARCIAL,
  abrirJanela,
  downloadBackupFile,
  explicarErro,
  lerDoServidor,
  lerProcessosParaBackup,
  marcarDatas,
} from "./configuracoes.js";
import { comLimiteSemAvanco } from "./gravacaoPorProcesso.js";
import { escaparTexto } from "./utils.js";

const VERSAO = 1;
/** Tempo sem avanço. */
const ESPERA_DO_BACKUP_MS = 60000;
/** Devedores lidos do banco ao mesmo tempo. */
const DEVEDORES_POR_VEZ = 5;

const ehObjeto = (valor) =>
  valor !== null && typeof valor === "object" && !Array.isArray(valor);

/** O de um só devedor tem a parte "devedor"; o parcial, a lista "devedores". */
const contar = (partes, parcial) => {
  const processos = partes.flatMap((parte) => parte.processos);
  return {
    ...(parcial ? { devedores: partes.length } : { devedor: 1 }),
    processos: processos.length,
    historicoValores: processos.reduce(
      (total, { historicoValores }) => total + historicoValores.length,
      0
    ),
  };
};

/** Lê do servidor o cadastro, os processos e o histórico de um devedor. */
async function lerDevedor(devedorId, avancar) {
  const [doc, { docs }] = await Promise.all([
    lerDoServidor(db.collection("grandes_devedores").doc(devedorId)),
    lerDoServidor(
      db.collection("processos").where("devedorId", "==", devedorId)
    ),
  ]);
  if (!doc.exists) throw new Error("O devedor não está mais cadastrado.");
  avancar();
  return {
    devedor: { id: doc.id, ...doc.data() },
    processos: await lerProcessosParaBackup(docs, avancar),
  };
}

/** Lê os devedores e monta o texto do arquivo. */
async function gerarBackup({ devedores, parcial, propostas }, avancar) {
  let feitos = 0;
  const partes = (
    await emBlocos(devedores, DEVEDORES_POR_VEZ, (bloco) =>
      Promise.all(
        bloco.map(async ({ id, razaoSocial }) => {
          const parte = await lerDevedor(id, avancar).catch((error) => {
            // Com vários, é preciso saber em qual deles ocorreu.
            if (parcial && !error.code)
              error.message = `${razaoSocial}: ${error.message}`;
            throw error;
          });
          feitos++;
          if (parcial)
            updateLoadingOverlay(
              Math.round((feitos / devedores.length) * 100),
              `Backup: ${feitos} de ${devedores.length} devedores...`
            );
          return parte;
        })
      )
    )
  ).flat();
  const info = {
    sistema: "SASIF",
    tipo: parcial ? TIPO_BACKUP_PARCIAL : TIPO_BACKUP_DE_DEVEDOR,
    ...(parcial && { parcial: true }),
    versao: VERSAO,
    projeto: db.app.options.projectId,
    geradoEm: new Date().toISOString(),
    quantidades: contar(partes, parcial),
  };
  const gravacao = {
    uidUsuario: auth.currentUser.uid,
    processos: propostas,
  };
  const dados = parcial ? { devedores: partes } : partes[0];
  return JSON.stringify(
    { _info: info, ...marcarDatas({ ...dados, gravacao }) },
    null,
    2
  );
}

/**
 * Gera, confere e baixa o backup. Se algo falhar, mostra o motivo.
 * @param {object} pedido
 * @param {{id: string, razaoSocial: string}[]} pedido.devedores
 * @param {boolean} pedido.parcial - Se falso, é o backup de um só devedor.
 * @param {string} pedido.nomeDoArquivo
 * @param {object[]} pedido.propostas - O que se vai gravar em seguida em cada
 * processo: {id, novo, campos}. Sem isso, não se saberia, ao desfazer, o que foi
 * alterado depois por outro caminho.
 * @returns {Promise<boolean>} Se falso, quem chama não deve gravar nada.
 */
export async function fazerBackup(pedido) {
  showLoadingOverlay(
    `Gerando o backup ${
      pedido.parcial ? "dos devedores" : "do devedor"
    } antes da gravação...`
  );
  try {
    const conteudo = await comLimiteSemAvanco(
      (avancar) => gerarBackup(pedido, avancar),
      ESPERA_DO_BACKUP_MS
    );
    lerBackup(conteudo);
    downloadBackupFile(conteudo, pedido.nomeDoArquivo);
    return true;
  } catch (error) {
    console.error("Erro no backup antes da gravação:", error);
    hideLoadingOverlay();
    await abrirJanela({
      titulo: "A gravação não foi iniciada",
      paragrafos: [
        `Não foi possível gerar o backup: ${explicarErro(error)}`,
        "Nada foi gravado. As suas marcações continuam na tela. Tente de novo.",
      ],
      botoes: [{ texto: "Fechar", valor: true }],
    });
    return false;
  } finally {
    hideLoadingOverlay();
  }
}

/** O navegador não informa se o arquivo foi salvo; por isso, o usuário confere. */
export const montarAvisoDoBackup = (nomeDoArquivo, parcial) =>
  `<p class="conf-backup"><strong>Backup ${
    parcial ? "dos devedores" : "do devedor"
  }:</strong> confira se o arquivo "${escaparTexto(
    nomeDoArquivo
  )}" está na sua pasta de downloads. Se não estiver, clique em "Cancelar".</p>`;

/** Desfaz "marcarDatas". O que não tinha a marca não é convertido. */
function lerDatas(dados) {
  if (Array.isArray(dados)) return dados.map(lerDatas);
  if (!ehObjeto(dados)) return dados;
  const marca = dados._fsTimestamp;
  if (marca)
    return new firebase.firestore.Timestamp(marca.seconds, marca.nanoseconds);
  return Object.fromEntries(
    Object.entries(dados).map(([campo, valor]) => [campo, lerDatas(valor)])
  );
}

/**
 * Confere se o texto é o backup íntegro de um devedor, ou parcial, deste banco. Se
 * não for, dá erro. Não acessa o banco.
 * @returns {{info: object, parcial: boolean, partes: {devedor: object,
 * processos: object[], gravacao: {uidUsuario: string, processos: object[]}}[]}}
 * Uma parte por devedor. A gravação é a mesma em todas.
 */
export function lerBackup(texto) {
  let conteudo;
  try {
    conteudo = JSON.parse(texto);
  } catch (error) {
    throw new Error("O arquivo está danificado ou não é um backup do SASIF.");
  }
  const info = ehObjeto(conteudo) ? conteudo._info : null;
  const parcial = info?.tipo === TIPO_BACKUP_PARCIAL;
  if (
    info?.sistema !== "SASIF" ||
    (!parcial && info.tipo !== TIPO_BACKUP_DE_DEVEDOR)
  )
    throw new Error(
      'O arquivo não é o backup feito antes de uma gravação. Escolha o que foi baixado antes dela, com o nome iniciado por "backup-devedor-" ou "backup-parcial-".'
    );
  if (info.versao !== VERSAO)
    throw new Error("O backup foi gerado em outra versão do SASIF e não pode ser lido.");
  const projeto = db.app.options.projectId;
  if (info.projeto !== projeto)
    throw new Error(
      `Este backup foi gerado em outro banco de dados (${info.projeto}) e não pode ser usado aqui (${projeto}).`
    );

  const { gravacao } = conteudo;
  const partes = parcial ? conteudo.devedores : [conteudo];
  const temId = (item) => ehObjeto(item) && typeof item.id === "string" && item.id;
  const semRepeticao = (itens) =>
    new Set(itens.map(({ id }) => id)).size === itens.length;
  const integro =
    Array.isArray(partes) &&
    partes.length > 0 &&
    partes.every(
      (parte) =>
        temId(parte?.devedor) &&
        Array.isArray(parte.processos) &&
        parte.processos.every(
          (p) =>
            temId(p) &&
            !p.id.includes("/") &&
            p.devedorId === parte.devedor.id &&
            Array.isArray(p.historicoValores)
        )
    ) &&
    semRepeticao(partes.map(({ devedor }) => devedor)) &&
    semRepeticao(partes.flatMap(({ processos }) => processos)) &&
    Array.isArray(gravacao?.processos) &&
    gravacao.processos.every((p) => temId(p) && ehObjeto(p.campos));
  if (!integro) throw new Error("O arquivo está danificado.");
  const quantidades = contar(partes, parcial);
  for (const nome in quantidades)
    if (quantidades[nome] !== info.quantidades?.[nome])
      throw new Error("O arquivo está incompleto: as quantidades não conferem.");
  const lida = lerDatas(gravacao);
  return {
    info,
    parcial,
    partes: partes.map(({ devedor, processos }) => ({
      ...lerDatas({ devedor, processos }),
      gravacao: lida,
    })),
  };
}
