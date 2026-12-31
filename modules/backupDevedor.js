// ==================================================================
// Módulo: backupDevedor.js
// Responsabilidade: Backup de um só devedor, baixado antes de gravar o arquivo de
// conferência e de "Desfazer Gravação": o cadastro, os processos e o histórico de
// valores. Não serve para a restauração, que o recusa.
// ==================================================================

import { auth, db } from "./firebase.js";
import { hideLoadingOverlay, showLoadingOverlay } from "./ui.js";
import {
  TIPO_BACKUP_DE_DEVEDOR,
  abrirJanela,
  downloadBackupFile,
  explicarErro,
  lerDoServidor,
  lerProcessosParaBackup,
  marcarDatas,
} from "./configuracoes.js";
import { comLimite } from "./gravacaoPorProcesso.js";
import { escaparTexto } from "./utils.js";

const VERSAO = 1;
const ESPERA_DO_BACKUP_MS = 60000;

const ehObjeto = (valor) =>
  valor !== null && typeof valor === "object" && !Array.isArray(valor);

const contar = ({ processos }) => ({
  devedor: 1,
  processos: processos.length,
  historicoValores: processos.reduce(
    (total, { historicoValores }) => total + historicoValores.length,
    0
  ),
});

/**
 * Lê o devedor do servidor e monta o texto do arquivo.
 * @param {object[]} propostas - O que se vai gravar em seguida em cada processo:
 * {id, novo, campos}. Sem isso, não se saberia, ao desfazer, o que foi alterado
 * depois por outro caminho.
 */
async function gerarBackupDoDevedor(devedorId, propostas) {
  const [doc, { docs }] = await Promise.all([
    lerDoServidor(db.collection("grandes_devedores").doc(devedorId)),
    lerDoServidor(
      db.collection("processos").where("devedorId", "==", devedorId)
    ),
  ]);
  if (!doc.exists) throw new Error("O devedor não está mais cadastrado.");
  const dados = {
    devedor: { id: doc.id, ...doc.data() },
    processos: await lerProcessosParaBackup(docs),
  };
  const info = {
    sistema: "SASIF",
    tipo: TIPO_BACKUP_DE_DEVEDOR,
    versao: VERSAO,
    projeto: db.app.options.projectId,
    geradoEm: new Date().toISOString(),
    quantidades: contar(dados),
  };
  const gravacao = {
    uidUsuario: auth.currentUser.uid,
    processos: propostas,
  };
  return JSON.stringify(
    { _info: info, ...marcarDatas({ ...dados, gravacao }) },
    null,
    2
  );
}

/**
 * Gera, confere e baixa o backup do devedor. Se algo falhar, mostra o motivo.
 * @returns {Promise<boolean>} Se falso, quem chama não deve gravar nada.
 */
export async function fazerBackupDoDevedor(devedorId, nomeDoArquivo, propostas) {
  showLoadingOverlay("Gerando o backup do devedor antes da gravação...");
  try {
    const conteudo = await comLimite(
      gerarBackupDoDevedor(devedorId, propostas),
      ESPERA_DO_BACKUP_MS
    );
    lerBackupDoDevedor(conteudo);
    downloadBackupFile(conteudo, nomeDoArquivo);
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
export const montarAvisoDoBackup = (nomeDoArquivo) =>
  `<p class="conf-backup"><strong>Backup do devedor:</strong> confira se o arquivo "${escaparTexto(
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
 * Confere se o texto é o backup íntegro de um devedor deste banco. Se não for, dá
 * erro. Não acessa o banco.
 * @returns {{info: object, devedor: object, processos: object[],
 * gravacao: {uidUsuario: string, processos: object[]}}}
 */
export function lerBackupDoDevedor(texto) {
  let conteudo;
  try {
    conteudo = JSON.parse(texto);
  } catch (error) {
    throw new Error("O arquivo está danificado ou não é um backup do SASIF.");
  }
  const info = ehObjeto(conteudo) ? conteudo._info : null;
  if (info?.sistema !== "SASIF" || info.tipo !== TIPO_BACKUP_DE_DEVEDOR)
    throw new Error(
      'O arquivo não é o backup de um devedor. Escolha o que foi baixado antes da gravação, com o nome iniciado por "backup-devedor-".'
    );
  if (info.versao !== VERSAO)
    throw new Error("O backup foi gerado em outra versão do SASIF e não pode ser lido.");
  const projeto = db.app.options.projectId;
  if (info.projeto !== projeto)
    throw new Error(
      `Este backup foi gerado em outro banco de dados (${info.projeto}) e não pode ser usado aqui (${projeto}).`
    );

  const { devedor, processos, gravacao } = conteudo;
  const temId = (item) => ehObjeto(item) && typeof item.id === "string" && item.id;
  const integro =
    temId(devedor) &&
    Array.isArray(processos) &&
    processos.every(
      (p) =>
        temId(p) &&
        !p.id.includes("/") &&
        p.devedorId === devedor.id &&
        Array.isArray(p.historicoValores)
    ) &&
    new Set(processos.map((p) => p.id)).size === processos.length &&
    Array.isArray(gravacao?.processos) &&
    gravacao.processos.every((p) => temId(p) && ehObjeto(p.campos));
  if (!integro) throw new Error("O arquivo está danificado.");
  const quantidades = contar(conteudo);
  for (const nome in quantidades)
    if (quantidades[nome] !== info.quantidades?.[nome])
      throw new Error("O arquivo está incompleto: as quantidades não conferem.");
  return { info, ...lerDatas({ devedor, processos, gravacao }) };
}
