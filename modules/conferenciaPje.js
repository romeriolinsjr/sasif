// ==================================================================
// Módulo: conferenciaPje.js
// Responsabilidade: Conferência dos processos com o PJe: a página e as
// exportações (a planilha com todos os devedores e o arquivo de conferência de um
// devedor). As exportações não gravam nada. O arquivo preenchido e o de
// atualização são abertos por importacaoConferencia.js, e o backup feito antes da
// gravação, por telaDesfazer.js.
// ==================================================================

import { db } from "./firebase.js";
import { EM_PRODUCAO } from "./ambiente.js";
import {
  contentArea,
  pageTitle,
  showToast,
  exibirJanela,
  showLoadingOverlay,
  hideLoadingOverlay,
} from "./ui.js";
import { navigateTo } from "./navigation.js";
import {
  carimboDeHora,
  downloadBackupFile,
  explicarErro,
  lerDoServidor,
} from "./configuracoes.js";
import { ordenarProcessosParaExportacao } from "./devedores.js";
import {
  escolherArquivoDeAtualizacao,
  escolherArquivoDeConferencia,
} from "./importacaoConferencia.js";
import { buscarDataDoCalculo } from "./regrasProcessos.js";
import { escolherBackupDoDevedor } from "./telaDesfazer.js";
import * as state from "./state.js";
import {
  escaparTexto,
  formatCNPJForDisplay,
  formatProcessoForDisplay,
  getDataDoCalculoInformada,
  getValorDaDivida,
  simplificarTexto,
} from "./utils.js";

const COLUNAS = [
  "Devedor",
  "CNPJ",
  "Número do Processo",
  "Exequente",
  "Tipo",
  "Status",
  "Motivo da Suspensão",
  "Valor",
  "Data do Cálculo",
  "Processo Piloto",
  "Observação",
];

export function renderConferenciaPjePage() {
  pageTitle.textContent = "Conferência com o PJe";
  document.title = "SASIF | Conferência com o PJe";
  const ehAdministrador =
    state.currentUserProfile?.perfil === "administrador";
  contentArea.innerHTML = `
    <div class="dashboard-actions">
      <button id="back-to-config-btn" class="btn-secondary">← Voltar para Configurações</button>
    </div>
    <div class="settings-grid">
      <div class="setting-card" id="exportar-conferencia">
        <h3>Exportar Processos (CSV)</h3>
        <p>Gera um arquivo único, com os processos de todos os devedores. Nenhum dado é alterado.</p>
      </div>
      <div class="setting-card" id="exportar-arquivo-conferencia">
        <h3>Exportar Arquivo de Conferência</h3>
        <p>Gera um arquivo com a situação de todos os processos de um devedor, inclusive as CDAs. Nenhum dado é alterado.</p>
      </div>
      ${
        ehAdministrador
          ? `<div class="setting-card" id="importar-arquivo-conferencia">
        <h3>Atualizar Um Devedor</h3>
        <p>Compara com o SASIF o arquivo de conferência preenchido de um devedor e grava os itens que você aprovar.</p>
      </div>
      <div class="setting-card" id="importar-arquivo-atualizacao">
        <h3>Atualizar Vários Devedores</h3>
        <p>Compara com o SASIF um arquivo com mudanças de vários devedores e grava os itens que você aprovar.</p>
      </div>
      <div class="setting-card" id="desfazer-gravacao">
        <h3>Desfazer Gravação</h3>
        <p>Abre o backup feito antes de uma gravação, de um ou de vários devedores, e devolve aos valores anteriores os processos que você marcar. Se houver mais de um backup, comece pelo mais novo.</p>
      </div>`
          : ""
      }
    </div>`;

  document
    .getElementById("back-to-config-btn")
    .addEventListener("click", () => navigateTo("configuracoes"));
  document
    .getElementById("exportar-conferencia")
    .addEventListener("click", exportarParaConferencia);
  document
    .getElementById("exportar-arquivo-conferencia")
    .addEventListener("click", renderEscolhaDoDevedorModal);
  document
    .getElementById("importar-arquivo-conferencia")
    ?.addEventListener("click", escolherArquivoDeConferencia);
  document
    .getElementById("importar-arquivo-atualizacao")
    ?.addEventListener("click", escolherArquivoDeAtualizacao);
  document
    .getElementById("desfazer-gravacao")
    ?.addEventListener("click", escolherBackupDoDevedor);

  // Só no ambiente de teste: cartão "Gerar Arquivo de Importação Fictício".
  if (!EM_PRODUCAO && ehAdministrador) {
    import("../teste/arquivoFicticio.js")
      .then(({ adicionarCartaoArquivoFicticio }) =>
        adicionarCartaoArquivoFicticio(montarArquivoDeConferencia)
      )
      .catch((error) =>
        console.error("Falha ao carregar o gerador de arquivo fictício:", error)
      );
  }
}

/** Lê do servidor: sem internet, dá erro, em vez de gerar arquivo incompleto. */
export async function lerItens(consulta) {
  const { docs } = await lerDoServidor(consulta);
  return docs.map((doc) => ({ ...doc.data(), id: doc.id }));
}

async function exportarParaConferencia() {
  showLoadingOverlay("Gerando o arquivo...");
  try {
    const [devedores, processos, exequentes, motivos] = await Promise.all(
      ["grandes_devedores", "processos", "exequentes", "motivos_suspensao"].map(
        (colecao) => lerItens(db.collection(colecao))
      )
    );
    if (devedores.length === 0 && processos.length === 0) {
      showToast("Não há processos para exportar.", "warning");
      return;
    }

    const linhas = montarLinhas(devedores, processos, exequentes, motivos);
    baixarCsv(
      [COLUNAS, ...linhas],
      `SASIF-Conferencia_PJe-${new Date()
        .toLocaleDateString("pt-BR")
        .replace(/\//g, "-")}.csv`
    );
    showToast(
      `Arquivo gerado com ${processos.length} processo(s) de ${devedores.length} devedor(es).`,
      "success"
    );
  } catch (error) {
    console.error("Erro ao exportar para a conferência:", error);
    showToast(
      `Não foi possível gerar o arquivo: ${explicarErro(error)}`,
      "error"
    );
  } finally {
    hideLoadingOverlay();
  }
}

function agruparPor(processos, campo) {
  return processos.reduce((mapa, proc) => {
    const chave = proc[campo] || "";
    if (!mapa.has(chave)) mapa.set(chave, []);
    mapa.get(chave).push(proc);
    return mapa;
  }, new Map());
}

function montarContexto(devedores, processos, motivos) {
  return {
    devedoresPorId: new Map(devedores.map((d) => [d.id, d])),
    processosPorId: new Map(processos.map((p) => [p.id, p])),
    motivosPorId: new Map(motivos.map((m) => [m.id, m])),
    porNumero: agruparPor(processos, "numeroProcesso"),
  };
}

/** Uma linha por processo; o devedor sem processos também tem a sua. */
function montarLinhas(devedores, processos, exequentes, motivos) {
  const porDevedor = agruparPor(processos, "devedorId");
  const contexto = montarContexto(devedores, processos, motivos);

  // A ordem da lista de Grandes Devedores: prioridade e razão social.
  const ordenados = [...devedores].sort(
    (a, b) =>
      (a.nivelPrioridade || 0) - (b.nivelPrioridade || 0) ||
      (a.razaoSocial || "").localeCompare(b.razaoSocial || "")
  );

  const linhas = [];
  const incluirProcessos = (doDevedor, devedor) =>
    ordenarProcessosParaExportacao(doDevedor, exequentes).forEach((proc) =>
      linhas.push(montarLinha(proc, devedor, contexto))
    );

  ordenados.forEach((devedor) => {
    const doDevedor = porDevedor.get(devedor.id);
    if (doDevedor) {
      incluirProcessos(doDevedor, devedor);
      return;
    }
    const linha = COLUNAS.map(() => "");
    linha[0] = devedor.razaoSocial;
    linha[1] = formatCNPJForDisplay(devedor.cnpj);
    linha[linha.length - 1] = "Sem processos cadastrados";
    linhas.push(linha);
  });
  porDevedor.forEach((doDevedor, devedorId) => {
    if (!contexto.devedoresPorId.has(devedorId)) incluirProcessos(doDevedor);
  });
  return linhas;
}

/**
 * Status, motivo, piloto e problemas de um processo. Regra única, usada na
 * planilha e no arquivo de conferência.
 */
function descreverProcesso(proc, devedor, contexto) {
  const status = proc.status || "Ativo";
  const motivo =
    status === "Suspenso"
      ? contexto.motivosPorId.get(proc.motivoSuspensaoId)?.descricao
      : "";
  // Pelo vínculo gravado, e não pela posição na lista.
  const piloto =
    proc.tipoProcesso === "apenso" && !proc.problemaDeVinculo
      ? contexto.processosPorId.get(proc.processoPilotoId)
      : null;
  const observacoes = [];
  if (!devedor) observacoes.push("devedor não encontrado");
  if (proc.problemaDeVinculo) observacoes.push(proc.problemaDeVinculo);
  if (piloto && piloto.exequenteId !== proc.exequenteId)
    observacoes.push("exequente diferente do piloto");
  if (status === "Suspenso" && !motivo)
    observacoes.push("suspenso sem motivo");
  if (proc.numeroProcesso) {
    const repetidos = contexto.porNumero
      .get(proc.numeroProcesso)
      .filter((outro) => outro.id !== proc.id)
      .map((outro) =>
        outro.devedorId === proc.devedorId
          ? "neste devedor"
          : `em ${
              contexto.devedoresPorId.get(outro.devedorId)?.razaoSocial ||
              "devedor não encontrado"
            }`
      );
    if (repetidos.length > 0)
      observacoes.push(
        `número também cadastrado ${[...new Set(repetidos)].join(" e ")}`
      );
  }
  return { status, motivo, piloto, observacoes };
}

function montarLinha(proc, devedor, contexto) {
  const { status, motivo, piloto, observacoes } = descreverProcesso(
    proc,
    devedor,
    contexto
  );
  // Só a informada: o dia da gravação do valor não é a data do cálculo.
  const dataDoCalculo = getDataDoCalculoInformada(proc.valorAtual?.data);

  return [
    devedor?.razaoSocial,
    formatCNPJForDisplay(devedor?.cnpj),
    formatProcessoForDisplay(proc.numeroProcesso),
    proc.exequente.nome,
    proc.tipoProcesso || "Não informado",
    status,
    motivo,
    // Sem ponto de milhar, para o Excel reconhecer como número.
    (Number(getValorDaDivida(proc)) || 0).toFixed(2).replace(".", ","),
    dataDoCalculo ? dataDoCalculo.toLocaleDateString("pt-BR") : "",
    formatProcessoForDisplay(piloto?.numeroProcesso),
    observacoes.join("; "),
  ];
}

export function baixarCsv(linhas, nomeDoArquivo) {
  const csv = linhas
    .map((linha) =>
      linha
        .map((valor) => `"${String(valor ?? "").replace(/"/g, '""')}"`)
        .join(";")
    )
    .join("\n");
  // Marca invisível que faz o Excel exibir os acentos.
  const bom = new Uint8Array([0xef, 0xbb, 0xbf]);
  const url = URL.createObjectURL(
    new Blob([bom, csv], { type: "text/csv;charset=utf-8;" })
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = nomeDoArquivo;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ==================================================================
// ARQUIVO DE CONFERÊNCIA DE UM DEVEDOR
// ==================================================================

export const VERSAO_DO_ARQUIVO = 1;

/** Pergunta de qual devedor será o arquivo. */
function renderEscolhaDoDevedorModal() {
  const opcoes = [...state.devedoresCache]
    .sort((a, b) => (a.razaoSocial || "").localeCompare(b.razaoSocial || ""))
    .map(
      (d) =>
        `<option value="${escaparTexto(d.id)}">${escaparTexto(
          d.razaoSocial
        )}</option>`
    )
    .join("");
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `
    <div class="modal-content">
      <h3>Exportar Arquivo de Conferência</h3>
      <div class="form-group"><label for="devedor-conferencia">Devedor</label><select id="devedor-conferencia"><option value="">Selecione...</option>${opcoes}</select></div>
      <div id="error-message"></div>
      <div class="form-buttons"><button id="gerar-arquivo-conferencia" class="btn-primary">Exportar</button></div>
    </div>`;
  exibirJanela(modalOverlay, { soLeitura: true });
  modalOverlay
    .querySelector("#gerar-arquivo-conferencia")
    .addEventListener("click", () => {
      const devedorId = modalOverlay.querySelector("#devedor-conferencia").value;
      if (!devedorId) {
        modalOverlay.querySelector("#error-message").textContent =
          "Selecione um devedor.";
        return;
      }
      modalOverlay.remove();
      exportarArquivoDeConferencia(devedorId);
    });
}

/** Monta o conteúdo do arquivo, com a situação de todos os processos do devedor. */
async function montarArquivoDeConferencia(devedorId) {
  const processosRef = db.collection("processos");
  const [devedores, exequentes, motivos, doDevedor] = await Promise.all([
    lerItens(db.collection("grandes_devedores")),
    lerItens(db.collection("exequentes")),
    lerItens(db.collection("motivos_suspensao")),
    lerItens(processosRef.where("devedorId", "==", devedorId)),
  ]);
  const devedor = devedores.find((d) => d.id === devedorId);
  if (!devedor) throw new Error("O devedor não está mais cadastrado.");

  // Números iguais em outros devedores, para o aviso de número repetido.
  const numeros = [
    ...new Set(doDevedor.map((p) => p.numeroProcesso).filter(Boolean)),
  ];
  const comMesmoNumero = await emBlocos(numeros, 10, async (bloco) =>
    lerItens(processosRef.where("numeroProcesso", "in", bloco))
  );
  const processos = [
    ...doDevedor,
    ...comMesmoNumero.flat().filter((p) => p.devedorId !== devedorId),
  ];
  const contexto = montarContexto(devedores, processos, motivos);

  const ordenados = ordenarProcessosParaExportacao(doDevedor, exequentes);
  const situacao = (
    await emBlocos(ordenados, 50, (bloco) =>
      Promise.all(
        bloco.map((proc) =>
          montarSituacao(proc, devedor, contexto, exequentes)
        )
      )
    )
  ).flat();

  const nomes = (lista, campo) =>
    lista
      .map((item) => item[campo])
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
  return {
    arquivo: {
      sistema: "SASIF",
      tipo: "conferencia",
      versao: VERSAO_DO_ARQUIVO,
      projeto: db.app.options.projectId,
      geradoEm: new Date().toISOString(),
    },
    devedor: {
      cnpj: devedor.cnpj,
      razaoSocial: devedor.razaoSocial,
      // Só para leitura: a alteração é manual.
      observacoes: devedor.observacoes || "",
    },
    opcoes: {
      exequentes: nomes(exequentes, "nome"),
      motivos: nomes(motivos, "descricao"),
    },
    situacao,
    alteracoes: [],
    novos: [],
  };
}

async function exportarArquivoDeConferencia(devedorId) {
  showLoadingOverlay("Gerando o arquivo...");
  try {
    const conteudo = await montarArquivoDeConferencia(devedorId);
    const nome = simplificarTexto(conteudo.devedor.razaoSocial)
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60);
    downloadBackupFile(
      JSON.stringify(conteudo, null, 2),
      `conferencia-sasif-${nome}-${carimboDeHora()}.json`
    );
    showToast(`Arquivo gerado com ${conteudo.situacao.length} processo(s).`, "success");
  } catch (error) {
    console.error("Erro ao gerar o arquivo de conferência:", error);
    showToast(
      `Não foi possível gerar o arquivo: ${explicarErro(error)}`,
      "error"
    );
  } finally {
    hideLoadingOverlay();
  }
}

/** Executa a ação em um bloco da lista por vez e reúne os resultados. */
export async function emBlocos(lista, tamanho, acao) {
  const resultados = [];
  for (let i = 0; i < lista.length; i += tamanho)
    resultados.push(await acao(lista.slice(i, i + tamanho)));
  return resultados;
}

/** A situação de um processo, só com números e nomes, sem identificadores. */
async function montarSituacao(proc, devedor, contexto, exequentes) {
  const { status, motivo, piloto, observacoes } = descreverProcesso(
    proc,
    devedor,
    contexto
  );
  const exequente = exequentes.find((ex) => ex.id === proc.exequenteId);
  // Do servidor. Se falhar, o arquivo não é gerado.
  const { data, origem } = await buscarDataDoCalculo(proc, {
    source: "server",
  });
  return {
    numero: formatProcessoForDisplay(proc.numeroProcesso) || null,
    exequente: exequente?.nome || null,
    tipo: proc.tipoProcesso || null,
    piloto: formatProcessoForDisplay(piloto?.numeroProcesso) || null,
    status,
    motivo: motivo || null,
    valor: Number(getValorDaDivida(proc)) || 0,
    // null: não se conhece a data. A do lançamento não a substitui.
    dataDoCalculo: data ? formatarDataLocal(data) : null,
    origemDaData: origem,
    cdasTexto: proc.cdas || "",
    avisos: exequente
      ? observacoes
      : ["exequente não encontrado", ...observacoes],
  };
}

/** AAAA-MM-DD no horário local; toISOString poderia trocar o dia. */
export function formatarDataLocal(data) {
  const p = (n) => String(n).padStart(2, "0");
  return `${data.getFullYear()}-${p(data.getMonth() + 1)}-${p(data.getDate())}`;
}
