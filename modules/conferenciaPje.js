// ==================================================================
// Módulo: conferenciaPje.js
// Responsabilidade: Conferência dos processos com o PJe. Por enquanto, só a
// exportação dos processos de todos os devedores. Nada é gravado no banco.
// ==================================================================

import { db } from "./firebase.js";
import {
  contentArea,
  pageTitle,
  showToast,
  showLoadingOverlay,
  hideLoadingOverlay,
} from "./ui.js";
import { navigateTo } from "./navigation.js";
import { explicarErro, lerDoServidor } from "./configuracoes.js";
import { ordenarProcessosParaExportacao } from "./devedores.js";
import {
  formatCNPJForDisplay,
  formatProcessoForDisplay,
  getDataDoCalculoInformada,
  getValorDaDivida,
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
  contentArea.innerHTML = `
    <div class="dashboard-actions">
      <button id="back-to-config-btn" class="btn-secondary">← Voltar para Configurações</button>
    </div>
    <div class="settings-grid">
      <div class="setting-card" id="exportar-conferencia">
        <h3>Exportar Processos (CSV)</h3>
        <p>Gera um arquivo único, com os processos de todos os devedores. Nenhum dado é alterado.</p>
      </div>
    </div>`;

  document
    .getElementById("back-to-config-btn")
    .addEventListener("click", () => navigateTo("configuracoes"));
  document
    .getElementById("exportar-conferencia")
    .addEventListener("click", exportarParaConferencia);
}

async function exportarParaConferencia() {
  showLoadingOverlay("Gerando o arquivo...");
  try {
    // Do servidor: sem internet, dá erro, em vez de gerar arquivo incompleto.
    const [devedores, processos, exequentes, motivos] = await Promise.all(
      ["grandes_devedores", "processos", "exequentes", "motivos_suspensao"].map(
        async (colecao) => {
          const { docs } = await lerDoServidor(db.collection(colecao));
          return docs.map((doc) => ({ ...doc.data(), id: doc.id }));
        }
      )
    );
    if (devedores.length === 0 && processos.length === 0) {
      showToast("Não há processos para exportar.", "warning");
      return;
    }

    const linhas = montarLinhas(devedores, processos, exequentes, motivos);
    baixarCsv([COLUNAS, ...linhas]);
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

/** Uma linha por processo; o devedor sem processos também tem a sua. */
function montarLinhas(devedores, processos, exequentes, motivos) {
  const agrupar = (campo) =>
    processos.reduce((mapa, proc) => {
      const chave = proc[campo] || "";
      if (!mapa.has(chave)) mapa.set(chave, []);
      mapa.get(chave).push(proc);
      return mapa;
    }, new Map());

  const porDevedor = agrupar("devedorId");
  const contexto = {
    devedoresPorId: new Map(devedores.map((d) => [d.id, d])),
    processosPorId: new Map(processos.map((p) => [p.id, p])),
    motivosPorId: new Map(motivos.map((m) => [m.id, m])),
    porNumero: agrupar("numeroProcesso"),
  };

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

function montarLinha(proc, devedor, contexto) {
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
  // Só a informada: o dia da gravação do valor não é a data do cálculo.
  const dataDoCalculo = getDataDoCalculoInformada(proc.valorAtual?.data);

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

function baixarCsv(linhas) {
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
  a.download = `SASIF-Conferencia_PJe-${new Date()
    .toLocaleDateString("pt-BR")
    .replace(/\//g, "-")}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
