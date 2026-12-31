// ==================================================================
// Módulo: devedores.js
// Responsabilidade: Gerenciamento completo da entidade "Grandes Devedores".
// ==================================================================

import { mensagemDeFalha, tratarFalhaDeLeitura } from "./acesso.js";
import { db, auth } from "./firebase.js";
import {
  contentArea,
  pageTitle,
  showToast,
  exibirJanela,
  renderSidebar,
  showLoadingOverlay,
  hideLoadingOverlay,
} from "./ui.js";
import {
  navigateTo,
  podeSairDaPagina,
  unsubscribeAllListeners,
} from "./navigation.js";
import {
  formatCNPJForDisplay,
  getAnaliseStatus,
  PRAZOS_DE_ANALISE,
  formatProcessoForDisplay,
  maskCNPJ,
  loadImageAsBase64,
  escaparTexto,
  getProblemaDeVinculo,
  ordenarProcessos,
  getValorDaDivida,
  formatCurrency,
  somarDividas,
  getSituacaoDaCobranca,
} from "./utils.js";
import * as state from "./state.js";
import { renderProcessoForm, setupProcessosListener } from "./processos.js";
import { excluirDevedorComVinculos } from "./exclusoes.js";

// Busca os processos do devedor e os prepara para a exportação.
async function getProcessosDoDevedorParaExportacao(devedorId) {
  const processosSnapshot = await db
    .collection("processos")
    .where("devedorId", "==", devedorId)
    .get();
  const processosData = processosSnapshot.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  }));
  return ordenarProcessosParaExportacao(processosData, state.exequentesCache);
}

/**
 * Põe os processos de um devedor na ordem da tela e acrescenta a cada um o
 * "exequente" e o "problemaDeVinculo". Usada na exportação do devedor e na da
 * conferência com o PJe.
 * @param {object[]} processosData - Todos os processos do mesmo devedor.
 * @param {object[]} exequentes - Os exequentes cadastrados.
 */
export function ordenarProcessosParaExportacao(processosData, exequentes) {
  // Etapa de enriquecimento: Garante que todos os processos tenham o objeto exequente completo
  for (const proc of processosData) {
    if (proc.exequenteId) {
      const exequente = exequentes.find((ex) => ex.id === proc.exequenteId);
      proc.exequente = exequente || { nome: "Exequente Desconhecido" };
    } else {
      proc.exequente = { nome: "Exequente não informado" };
    }
  }

  const { principais, apensosPorPiloto } = ordenarProcessos(
    processosData,
    exequentes
  );

  // Monta a lista final na ordem correta
  const sortedForExport = [];
  principais.forEach((item) => {
    sortedForExport.push(item);
    if (item.tipoProcesso === "piloto" && apensosPorPiloto.has(item.id)) {
      sortedForExport.push(...apensosPorPiloto.get(item.id));
    }
  });

  // Apensos sem piloto válido e tipos desconhecidos vão ao final, com aviso
  processosData.forEach((proc) => {
    proc.problemaDeVinculo = getProblemaDeVinculo(proc, processosData);
    if (proc.problemaDeVinculo) sortedForExport.push(proc);
  });

  return sortedForExport;
}

// Todos os processos, para o painel da página "Grandes Devedores". null: o
// servidor ainda não respondeu.
let processosDoPainel = null;

/**
 * Renderiza a página principal de "Grandes Devedores".
 */
export function renderGrandesDevedoresPage() {
  pageTitle.textContent = "Grandes Devedores";
  document.title = "SASIF | Grandes Devedores";

  contentArea.innerHTML = `
        <div id="painel-devedores"></div>
        <div class="dashboard-actions">
            <button id="add-devedor-btn" class="btn-primary">Cadastrar Novo Devedor</button>
            <button id="export-devedores-btn" class="action-icon" title="Exportar Lista de Devedores">
                <svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 0 24 24" width="24px"><path d="M0 0h24v24H0V0z" fill="none"/><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
            </button>
        </div>
        <h2>Lista de Grandes Devedores</h2>
        <div id="devedores-list-container"></div>
    `;

  document
    .getElementById("add-devedor-btn")
    .addEventListener("click", () => renderDevedorForm());
  document
    .getElementById("export-devedores-btn")
    .addEventListener("click", renderExportOptionsModal);

  processosDoPainel = null;
  atualizarGrandesDevedores();
  escutarProcessosDoPainel();
}

/**
 * Redesenha o painel e a lista, se a página estiver aberta. Não usa
 * navigateTo(), que religaria a escuta e leria todos os processos de novo.
 */
export function atualizarGrandesDevedores() {
  renderPainel();
  renderDevedoresList(state.devedoresCache);
}

/** Mantém o painel em dia enquanto a página estiver aberta. */
function escutarProcessosDoPainel() {
  if (state.painelListenerUnsubscribe) state.painelListenerUnsubscribe();

  const unsubscribe = db.collection("processos").onSnapshot(
    // Sem isto, o app não saberia quando o servidor confirma o que já tinha.
    { includeMetadataChanges: true },
    (snapshot) => {
      // Até o servidor responder, o banco informa só o que há na memória: sem
      // internet, "zero processos", sem erro.
      if (!processosDoPainel && snapshot.metadata.fromCache) {
        const container = document.getElementById("painel-processos");
        if (container)
          container.innerHTML = `<p class="empty-list-message">Aguardando os processos. Se demorar, verifique a internet.</p>`;
        return;
      }
      if (processosDoPainel && snapshot.docChanges().length === 0) return;
      processosDoPainel = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));
      renderPainel();
    },
    (error) => tratarFalhaDeLeitura(error, "painel-processos")
  );
  state.setPainelListenerUnsubscribe(unsubscribe);
}

/**
 * Monta um quadro do painel.
 * @param {string} titulo
 * @param {string|number} destaque - O número principal.
 * @param {Array<[string, string|number]>} linhas - Descrição e valor.
 * @param {string} [nota] - Texto ao final do quadro.
 */
function montarQuadro(titulo, destaque, linhas, nota = "") {
  return `<section class="painel-quadro">
            <h3>${titulo}</h3>
            <p class="painel-destaque">${destaque}</p>
            <dl>${linhas
              .map(
                ([descricao, valor]) =>
                  `<div><dt>${escaparTexto(descricao)}</dt><dd>${valor}</dd></div>`
              )
              .join("")}</dl>
            ${nota ? `<p class="painel-nota">${nota}</p>` : ""}
        </section>`;
}

/**
 * Mostra os números gerais, acima da lista, se a página estiver aberta. Os
 * processos vêm de escutarProcessosDoPainel().
 */
export function renderPainel() {
  const painel = document.getElementById("painel-devedores");
  if (!painel) return;
  const devedores = state.devedoresCache;
  if (devedores.length === 0) {
    painel.innerHTML = "";
    return;
  }

  // Sem os processos, mantém o aviso que estiver na tela.
  const quadrosDosProcessos = processosDoPainel
    ? montarQuadrosDosProcessos(processosDoPainel, devedores)
    : document.getElementById("painel-processos")?.innerHTML ||
      `<p class="empty-list-message">Carregando processos...</p>`;

  const contarPrioridade = (nivel) =>
    devedores.filter((d) => Number(d.nivelPrioridade) === nivel).length;
  const analises = devedores.map((d) => getAnaliseStatus(d).status);
  const vencidas = analises.filter((s) => s === "status-expired").length;
  const aVencer = analises.filter((s) => s === "status-warning").length;

  painel.innerHTML = `
        ${montarQuadro("Devedores", devedores.length, [
          ["Prioridade 1", contarPrioridade(1)],
          ["Prioridade 2", contarPrioridade(2)],
          ["Prioridade 3", contarPrioridade(3)],
        ])}
        ${montarQuadro("Análises pendentes", vencidas + aVencer, [
          ["Vencidas ou nunca feitas", vencidas],
          ["Vencem em até 7 dias", aVencer],
        ])}
        <div id="painel-processos">${quadrosDosProcessos}</div>`;
}

/**
 * Monta os quadros dos processos e dos valores e o aviso do que falta corrigir.
 * @param {object[]} todos - Todos os processos do banco.
 * @param {object[]} devedores - Os devedores cadastrados.
 */
function montarQuadrosDosProcessos(todos, devedores) {
  // Só os processos de devedores cadastrados, para corresponder à lista.
  const porDevedor = new Map(devedores.map((d) => [d.id, []]));
  todos.forEach((proc) => porDevedor.get(proc.devedorId)?.push(proc));
  const processos = [...porDevedor.values()].flat();

  const contarStatus = (status) =>
    processos.filter((p) => (p.status || "Ativo") === status).length;
  const contarTipo = (tipo) =>
    processos.filter((p) => p.tipoProcesso === tipo).length;

  // --- Valores ---
  const { total, extintos, porExequente } = somarDividas(processos);
  const grupos = { cobranca: [], suspensa: [], conferir: [] };
  porDevedor.forEach((doDevedor) =>
    doDevedor.forEach((proc) =>
      grupos[getSituacaoDaCobranca(proc, doDevedor)].push(proc)
    )
  );
  const linhasDoValor = [
    ["Em cobrança", somarDividas(grupos.cobranca).total],
    ["Suspenso", somarDividas(grupos.suspensa).total],
  ];
  const valorAConferir = somarDividas(grupos.conferir).total;
  if (valorAConferir)
    linhasDoValor.push(["Situação a conferir", valorAConferir]);

  const exequentes = porExequente
    .sort((a, b) => b.valor - a.valor)
    .map(({ exequenteId, valor }) => [
      state.exequentesCache.find((e) => e.id === exequenteId)?.nome ||
        "Exequente não identificado",
      valor,
    ]);
  // Com muitos exequentes, mostra os maiores e soma os demais.
  if (exequentes.length > 5) {
    const demais = exequentes.splice(4);
    exequentes.push([
      `Outros ${demais.length} exequentes`,
      demais.reduce((soma, [, valor]) => soma + valor, 0),
    ]);
  }

  // --- O que falta corrigir ---
  const listarPendencia = (texto, temPendencia) => {
    let quantidade = 0;
    const nomes = [];
    devedores.forEach((devedor) => {
      const doDevedor = porDevedor.get(devedor.id);
      const achados = doDevedor.filter((p) => temPendencia(p, doDevedor)).length;
      if (achados === 0) return;
      quantidade += achados;
      nomes.push(`${escaparTexto(devedor.razaoSocial)} (${achados})`);
    });
    if (quantidade === 0) return "";
    const visiveis = nomes.slice(0, 5).join("; ");
    const resto = nomes.length > 5 ? `; e mais ${nomes.length - 5}` : "";
    return `<p><strong>${texto}: ${quantidade}.</strong> ${visiveis}${resto}.</p>`;
  };
  const avisos =
    listarPendencia(
      "Processos sem valor cadastrado",
      (p) => p.status !== "Extinto" && !getValorDaDivida(p)
    ) +
    listarPendencia(
      "Processos a corrigir (apenso sem piloto válido ou tipo inválido)",
      (p, doDevedor) => getProblemaDeVinculo(p, doDevedor)
    ) +
    // Os que têm problema de vínculo já constam do aviso anterior.
    listarPendencia(
      "Situação a conferir (apenso de piloto extinto ou baixado, ou piloto ou autônomo baixado)",
      (p, doDevedor) =>
        p.status !== "Extinto" &&
        !getProblemaDeVinculo(p, doDevedor) &&
        getSituacaoDaCobranca(p, doDevedor) === "conferir"
    );

  const notaDosExtintos =
    extintos > 0
      ? ` ${extintos} ${
          extintos === 1 ? "extinto não somado" : "extintos não somados"
        }.`
      : "";

  return `
        ${montarQuadro(
          "Processos",
          processos.length,
          [
            ["Em tramitação", contarStatus("Ativo")],
            ["Suspensos", contarStatus("Suspenso")],
            ["Baixados", contarStatus("Baixado")],
            ["Extintos", contarStatus("Extinto")],
          ],
          `Pilotos: ${contarTipo("piloto")} · Apensos: ${contarTipo(
            "apenso"
          )} · Autônomos: ${contarTipo("autônomo")}`
        )}
        ${montarQuadro(
          "Valor total das dívidas",
          formatCurrency(total),
          linhasDoValor.map(([nome, valor]) => [nome, formatCurrency(valor)]),
          `O apenso segue a situação do piloto.${notaDosExtintos}`
        )}
        <div class="painel-exequentes">${montarQuadro(
          "Valor por exequente",
          "",
          exequentes.map(([nome, valor]) => [nome, formatCurrency(valor)])
        )}</div>
        ${avisos ? `<div class="painel-avisos">${avisos}</div>` : ""}`;
}

/**
 * Exibe a página de detalhes de um devedor específico.
 * @param {string} devedorId O ID do devedor.
 */
export function showDevedorPage(devedorId) {
  if (!podeSairDaPagina()) return;
  renderDevedorDetailPage(devedorId);
}

/**
 * Renderiza a lista de devedores em uma tabela.
 * @param {Array} devedores - A lista de devedores do cache.
 */
function renderDevedoresList(devedores) {
  const container = document.getElementById("devedores-list-container");
  if (!container) return;

  if (devedores.length === 0) {
    container.innerHTML = `<p class="empty-list-message">Nenhum grande devedor cadastrado ainda.</p>`;
    return;
  }

  let tableHTML = `
        <div class="table-responsive-container">
            <table class="data-table">
                <thead>
                    <tr>
                        <th class="number-cell">#</th>
                        <th>Razão Social</th>
                        <th>CNPJ</th>
                        <th>
                            <div class="info-tooltip-container">
                                <span>Prioridade</span>
                                <span class="info-icon">i</span>
                                <div class="info-tooltip-text">Executados com prioridade 1 devem ser analisados, no máximo, a cada ${PRAZOS_DE_ANALISE[1]} dias. Executados com prioridade 2, a cada ${PRAZOS_DE_ANALISE[2]} dias. E executados com prioridade 3, a cada ${PRAZOS_DE_ANALISE[3]} dias.</div>
                            </div>
                        </th>
                        <th>Análise</th>
                        <th class="actions-cell">Ações</th>
                    </tr>
                </thead>
                <tbody>`;

  devedores.forEach((devedor, index) => {
    const analise = getAnaliseStatus(devedor);
    let statusCellHTML = `<td class="clickable-status" data-action="registrar-analise" data-id="${escaparTexto(devedor.id)}" title="Clique para registrar a análise hoje"><span class="status-dot ${analise.status}"></span>${analise.text}</td>`;

    if (analise.status === "status-ok") {
      statusCellHTML = `<td><span class="status-dot ${analise.status}"></span>${analise.text}</td>`;
    }

    tableHTML += `<tr data-id="${escaparTexto(devedor.id)}" class="clickable-row">
            <td class="number-cell">${index + 1}</td>
            <td>${escaparTexto(devedor.razaoSocial)}</td>
            <td>${escaparTexto(formatCNPJForDisplay(devedor.cnpj))}</td>
            <td class="level-${escaparTexto(devedor.nivelPrioridade)}">Nível ${
      escaparTexto(devedor.nivelPrioridade)
    }</td>
            ${statusCellHTML}
            <td class="actions-cell">
                <button class="action-icon icon-analise" title="Registrar Análise de Hoje" data-id="${
                  escaparTexto(devedor.id)
                }" data-action="registrar-analise">
                    <svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 0 24 24" width="24px"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>
                </button>
                <button class="action-icon icon-edit" title="Editar Devedor" data-id="${
                  escaparTexto(devedor.id)
                }" data-action="edit"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button>
                <button class="action-icon icon-delete" title="Excluir Devedor" data-id="${
                  escaparTexto(devedor.id)
                }" data-action="delete"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button>
            </td>
        </tr>`;
  });

  tableHTML += `</tbody></table></div>`;
  container.innerHTML = tableHTML;
  container
    .querySelector("tbody")
    .addEventListener("click", handleDevedorAction);
}

/**
 * Lida com todas as ações clicáveis na lista de devedores.
 * @param {Event} event O evento de clique.
 */
function handleDevedorAction(event) {
  const target = event.target;
  const actionTarget = target.closest("[data-action]");

  if (actionTarget) {
    event.stopPropagation();
    const action = actionTarget.dataset.action;
    const devedorId = actionTarget.dataset.id;

    if (action === "registrar-analise") {
      handleRegistrarAnalise(devedorId);
    } else if (action === "edit") {
      handleEditDevedor(devedorId);
    } else if (action === "delete") {
      handleDeleteDevedor(devedorId);
    }
    return;
  }

  const row = target.closest("tr.clickable-row");
  if (row) {
    const devedorId = row.dataset.id;
    showDevedorPage(devedorId);
  }
}

/**
 * Busca os dados de um devedor e renderiza o formulário de edição.
 * @param {string} devedorId O ID do devedor a ser editado.
 * @param {() => void} [voltar] Ver renderDevedorForm.
 */
function handleEditDevedor(devedorId, voltar) {
  db.collection("grandes_devedores")
    .doc(devedorId)
    .get()
    .then((doc) => {
      if (doc.exists) {
        renderDevedorForm({ id: doc.id, ...doc.data() }, voltar);
      }
    });
}

/**
 * Deleta um devedor e todos os seus dados associados de forma atômica.
 * @param {string} devedorId O ID do devedor a ser deletado.
 */
async function handleDeleteDevedor(devedorId) {
  const devedor = state.devedoresCache.find((d) => d.id === devedorId);
  const excluido = await excluirDevedorComVinculos(
    devedorId,
    devedor?.razaoSocial || "selecionado"
  );
  if (excluido)
    showToast(
      "Devedor e todos os dados associados foram excluídos com sucesso!"
    );
}

/**
 * Atualiza a data da última análise de um devedor para a data/hora atual.
 * @param {string} devedorId O ID do devedor.
 */
function handleRegistrarAnalise(devedorId) {
  db.collection("grandes_devedores")
    .doc(devedorId)
    .update({
      dataUltimaAnalise: firebase.firestore.FieldValue.serverTimestamp(),
    })
    .then(() => {
      showToast("Data de análise registrada!");
    })
    .catch((err) => {
      console.error("Erro ao registrar análise: ", err);
      showToast(mensagemDeFalha(err, "Erro ao registrar análise."), "error");
    });
}

/**
 * Renderiza o formulário para cadastrar ou editar um Grande Devedor.
 * @param {object | null} devedor O objeto do devedor para edição, ou null para cadastro.
 * @param {() => void} [voltar] Abre a página de origem, ao salvar a edição ou cancelar.
 */
function renderDevedorForm(
  devedor = null,
  voltar = () => navigateTo("grandesDevedores")
) {
  const isEditing = devedor !== null;
  const formTitle = isEditing
    ? "Editar Grande Devedor"
    : "Cadastrar Novo Grande Devedor";
  navigateTo(null);
  pageTitle.textContent = formTitle;
  document.title = `SASIF | ${formTitle}`;

  const razaoSocial = isEditing ? devedor.razaoSocial : "";
  const cnpj = isEditing ? formatCNPJForDisplay(devedor.cnpj) : "";
  const nomeFantasia = isEditing ? devedor.nomeFantasia : "";
  const nivelPrioridade = isEditing ? devedor.nivelPrioridade : "1";
  const observacoes = isEditing ? devedor.observacoes : "";

  contentArea.innerHTML = `
        <div class="form-container" data-id="${isEditing ? escaparTexto(devedor.id) : ""}">
            <div class="form-group"><label for="razao-social">Razão Social (Obrigatório)</label><input type="text" id="razao-social" value="${escaparTexto(razaoSocial)}" required></div>
            <div class="form-group"><label for="cnpj">CNPJ (Obrigatório)</label><input type="text" id="cnpj" value="${escaparTexto(cnpj)}" required></div>
            <div class="form-group"><label for="nome-fantasia">Nome Fantasia</label><input type="text" id="nome-fantasia" value="${escaparTexto(nomeFantasia)}"></div>
            <div class="form-group"><label for="nivel-prioridade">Nível de Prioridade</label><select id="nivel-prioridade"><option value="1">Nível 1 (${PRAZOS_DE_ANALISE[1]} dias)</option><option value="2">Nível 2 (${PRAZOS_DE_ANALISE[2]} dias)</option><option value="3">Nível 3 (${PRAZOS_DE_ANALISE[3]} dias)</option></select></div>
            <div class="form-group"><label for="observacoes">Observações</label><textarea id="observacoes">${escaparTexto(observacoes)}</textarea></div>
            <div id="error-message"></div>
            <div class="form-buttons">
                <button id="save-devedor-btn" class="btn-primary">Salvar</button>
                <button id="cancel-btn" class="btn-secondary">Cancelar</button>
            </div>
        </div>`;

  document.getElementById("nivel-prioridade").value = nivelPrioridade;
  document
    .getElementById("cnpj")
    .addEventListener("input", (e) => maskCNPJ(e.target));
  document.getElementById("save-devedor-btn").addEventListener("click", () => {
    isEditing ? handleUpdateDevedor(devedor.id, voltar) : handleSaveDevedor();
  });
  document.getElementById("cancel-btn").addEventListener("click", () => voltar());
}

/**
 * Coleta e valida os dados do formulário de devedor.
 * @returns {object | null} O objeto com os dados do devedor ou null se houver erro.
 */
function getDevedorDataFromForm() {
  const razaoSocial = document.getElementById("razao-social").value.trim();
  const cnpj = document.getElementById("cnpj").value;
  const errorMessage = document.getElementById("error-message");
  errorMessage.textContent = "";

  if (!razaoSocial || !cnpj) {
    errorMessage.textContent = "Razão Social e CNPJ são obrigatórios.";
    return null;
  }
  if (cnpj.replace(/\D/g, "").length !== 14) {
    errorMessage.textContent =
      "Por favor, preencha um CNPJ válido com 14 dígitos.";
    return null;
  }
  return {
    razaoSocial,
    cnpj: cnpj.replace(/\D/g, ""),
    nomeFantasia: document.getElementById("nome-fantasia").value.trim(),
    nivelPrioridade: parseInt(
      document.getElementById("nivel-prioridade").value
    ),
    observacoes: document.getElementById("observacoes").value.trim(),
  };
}

/**
 * Salva um novo devedor no banco de dados.
 */
function handleSaveDevedor() {
  const devedorData = getDevedorDataFromForm();
  if (!devedorData) return;
  devedorData.criadoEm = firebase.firestore.FieldValue.serverTimestamp();
  devedorData.uidUsuario = auth.currentUser.uid;

  db.collection("grandes_devedores")
    .add(devedorData)
    .then(() => {
      navigateTo("grandesDevedores");
      setTimeout(() => showToast("Grande Devedor salvo com sucesso!"), 100);
    })
    .catch((error) => {
      console.error("Erro ao salvar:", error);
      document.getElementById("error-message").textContent = mensagemDeFalha(
        error,
        "Não foi possível salvar. Verifique a internet e tente de novo."
      );
    });
}

/**
 * Atualiza um devedor existente no banco de dados.
 * @param {string} devedorId O ID do devedor a ser atualizado.
 * @param {() => void} voltar Abre a página de origem.
 */
function handleUpdateDevedor(devedorId, voltar) {
  const devedorData = getDevedorDataFromForm();
  if (!devedorData) return;
  devedorData.atualizadoEm = firebase.firestore.FieldValue.serverTimestamp();

  db.collection("grandes_devedores")
    .doc(devedorId)
    .update(devedorData)
    .then(() => {
      voltar();
      setTimeout(() => showToast("Devedor atualizado com sucesso!"), 100);
    })
    .catch((error) => {
      console.error("Erro ao salvar:", error);
      document.getElementById("error-message").textContent = mensagemDeFalha(
        error,
        "Não foi possível salvar. Verifique a internet e tente de novo."
      );
    });
}

/**
 * Renderiza a página de detalhes completa de um devedor, incluindo seus processos.
 * @param {string} devedorId O ID do devedor.
 */
export async function renderDevedorDetailPage(devedorId) {
  // Esta página não passa por navigateTo(): desliga aqui a página anterior.
  unsubscribeAllListeners();
  pageTitle.textContent = "Carregando...";
  document.title = "SASIF | Carregando...";
  renderSidebar(null);

  try {
    const devedorDoc = await db
      .collection("grandes_devedores")
      .doc(devedorId)
      .get();
    if (!devedorDoc.exists) {
      showToast("Devedor não encontrado.", "error");
      navigateTo("dashboard");
      return;
    }
    const devedor = { id: devedorDoc.id, ...devedorDoc.data() };

    const incidentesSnapshot = await db
      .collection("incidentesProcessuais")
      .where("devedorId", "==", devedorId)
      .limit(1)
      .get();
    const temIncidentes = !incidentesSnapshot.empty;
    const alertaIncidenteHTML = temIncidentes
      ? `
            <p style="margin-top: 8px; font-weight: 500; cursor: pointer; color: var(--cor-primaria);" id="ver-incidentes-devedor">
                Este executado possui incidentes vinculados. Clique para ver a lista.
            </p>`
      : "";

    pageTitle.textContent = devedor.razaoSocial;
    document.title = `SASIF | ${devedor.razaoSocial}`;

    contentArea.innerHTML = `
            <div class="detail-header-card">
                <button id="edit-devedor-btn" class="action-icon icon-edit" title="Editar Devedor"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button>
                <p><strong>CNPJ:</strong> ${escaparTexto(formatCNPJForDisplay(
                  devedor.cnpj
                ))}</p>
                ${
                  devedor.nomeFantasia
                    ? `<p><strong>Nome Fantasia:</strong> ${escaparTexto(devedor.nomeFantasia)}</p>`
                    : ""
                }
                ${alertaIncidenteHTML}
            </div>
            <div id="resumo-financeiro-container"></div>
            ${
              devedor.observacoes
                ? `<div class="detail-card"><h3>Observações sobre o Devedor</h3><div class="detail-full-width"><p>${escaparTexto(devedor.observacoes).replace(
                    /\n/g,
                    "<br>"
                  )}</p></div></div>`
                : ""
            }
            
            <div class="dashboard-actions">
                 <button id="add-processo-btn" class="btn-primary">Cadastrar Novo Processo</button>
                 <button id="export-processos-btn" class="action-icon" title="Exportar Lista de Processos">
                    <svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 0 24 24" width="24px"><path d="M0 0h24v24H0V0z" fill="none"/><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                 </button>
            </div>
            <h2>Lista de Processos</h2>
            <div id="processos-list-container">
                <p class="empty-list-message">Carregando processos...</p>
            </div>
        `;

    if (temIncidentes) {
      document
        .getElementById("ver-incidentes-devedor")
        .addEventListener("click", () =>
          renderDevedorIncidentesModal(devedorId)
        );
    }

    document
      .getElementById("edit-devedor-btn")
      .addEventListener("click", () =>
        handleEditDevedor(devedorId, () => renderDevedorDetailPage(devedorId))
      );

    document
      .getElementById("add-processo-btn")
      .addEventListener("click", () => renderProcessoForm(devedorId, null));

    document
      .getElementById("export-processos-btn")
      .addEventListener("click", () => renderProcessosExportModal(devedor));

    setupProcessosListener(devedorId);
  } catch (error) {
    tratarFalhaDeLeitura(error);
    showToast("Ocorreu um erro ao carregar os dados.", "error");
  }
}

/**
 * Renderiza um modal com a lista de incidentes de um devedor.
 * @param {string} devedorId O ID do devedor.
 */
async function renderDevedorIncidentesModal(devedorId) {
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `
        <div class="modal-content modal-large">
            <h3>Incidentes Vinculados ao Devedor</h3>
            <div id="devedor-incidentes-content"><p>Carregando incidentes...</p></div>
        </div>
    `;
  exibirJanela(modalOverlay, { soLeitura: true });

  try {
    const snapshot = await db
      .collection("incidentesProcessuais")
      .where("devedorId", "==", devedorId)
      .get();
    const incidentes = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));
    const contentContainer = document.getElementById(
      "devedor-incidentes-content"
    );

    if (incidentes.length === 0) {
      contentContainer.innerHTML =
        '<p class="empty-list-message">Nenhum incidente encontrado para este devedor.</p>';
      return;
    }

    const incidentesAgrupados = incidentes.reduce((acc, incidente) => {
      const chave = incidente.numeroProcessoPrincipal;
      if (!acc[chave]) acc[chave] = [];
      acc[chave].push(incidente);
      return acc;
    }, {});

    let contentHTML = "";
    for (const processoPrincipal in incidentesAgrupados) {
      contentHTML += `<h4 style="margin-top: 20px; padding-bottom: 5px; border-bottom: 1px solid #eee;">Processo Principal: ${escaparTexto(formatProcessoForDisplay(
        processoPrincipal
      ))}</h4>`;
      incidentesAgrupados[processoPrincipal].forEach((item) => {
        contentHTML += `
                    <div style="padding: 10px 0; border-bottom: 1px solid #f5f5f5;">
                        <p style="margin:0; font-weight: 500;"><strong>Incidente:</strong> ${escaparTexto(formatProcessoForDisplay(
                          item.numeroIncidente
                        ))}</p>
                        <p style="margin:5px 0 0 0; white-space: pre-wrap;">${
                          escaparTexto(item.descricao)
                        }</p>
                    </div>`;
      });
    }
    contentContainer.innerHTML = contentHTML;
  } catch (error) {
    console.error("Erro ao buscar incidentes do devedor:", error);
    document.getElementById(
      "devedor-incidentes-content"
    ).innerHTML = `<p class="empty-list-message">Ocorreu um erro ao carregar os incidentes.</p>`;
  }
}

/**
 * Renderiza um modal para o usuário escolher o formato de exportação dos devedores.
 */
function renderExportOptionsModal() {
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `
    <div class="modal-content export-options-modal">
        <h3>Exportar Lista de Devedores</h3>
        <p>Selecione o formato desejado para o arquivo.</p>
        <div class="form-buttons">
            <button data-action="export-csv" class="btn-primary">Exportar para CSV</button>
            <button data-action="export-pdf" class="btn-primary">Exportar para PDF</button>
        </div>
    </div>
  `;
  exibirJanela(modalOverlay, { soLeitura: true });

  modalOverlay.addEventListener("click", (e) => {
    const action = e.target.dataset.action;
    if (action === "export-csv") {
      exportDevedoresToCSV();
      modalOverlay.remove();
    } else if (action === "export-pdf") {
      exportDevedoresToPDF();
      modalOverlay.remove();
    }
  });
}

/**
 * Exporta a lista de devedores (razão social e CNPJ) para um arquivo CSV.
 */
function exportDevedoresToCSV() {
  if (state.devedoresCache.length === 0) {
    showToast("Não há devedores para exportar.", "warning");
    return;
  }

  let csvContent = "Razão Social;CNPJ\n";

  state.devedoresCache.forEach((devedor) => {
    const razaoSocialLimpa = devedor.razaoSocial
      .replace(/(\r\n|\n|\r)/gm, " ")
      .replace(/"/g, '""');
    const razaoSocial = `"${razaoSocialLimpa}"`;
    const cnpj = formatCNPJForDisplay(devedor.cnpj);

    csvContent += `${razaoSocial};${cnpj}\n`;
  });

  const bom = new Uint8Array([0xef, 0xbb, 0xbf]);
  const blob = new Blob([bom, csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `SASIF-Grandes_Devedores-${new Date()
    .toLocaleDateString("pt-BR")
    .replace(/\//g, "-")}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast("Arquivo CSV gerado com sucesso!", "success");
}

/**
 * Exporta a lista de devedores (razão social e CNPJ) para um arquivo PDF.
 */
async function exportDevedoresToPDF() {
  if (state.devedoresCache.length === 0) {
    showToast("Não há devedores para exportar.", "warning");
    return;
  }

  showLoadingOverlay("Gerando PDF...");
  try {
    const logoBase64 = await loadImageAsBase64("images/logo.png");
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF("p", "mm", "a4");
    const page_width = doc.internal.pageSize.getWidth();

    // 1. Adiciona a logo centralizada no topo
    doc.addImage(logoBase64, "PNG", page_width / 2 - 20, 15, 40, 0);

    // 2. Adiciona o título centralizado abaixo da logo
    doc.setFontSize(18);
    doc.text("Lista de Grandes Devedores", page_width / 2, 45, {
      align: "center",
    });

    const tableRows = state.devedoresCache.map((devedor, index) => {
      return [
        index + 1,
        devedor.razaoSocial,
        formatCNPJForDisplay(devedor.cnpj),
      ];
    });

    // 3. Inicia a tabela mais abaixo
    doc.autoTable({
      head: [["#", "Razão Social", "CNPJ"]],
      body: tableRows,
      startY: 55, // Y aumentado de 50 para 55
      theme: "grid",
      headStyles: { fillColor: [13, 71, 161] },
    });

    doc.save(
      `SASIF-Grandes_Devedores-${new Date()
        .toLocaleDateString("pt-BR")
        .replace(/\//g, "-")}.pdf`
    );
    showToast("Arquivo PDF gerado com sucesso!", "success");
  } catch (error) {
    console.error("Erro ao gerar PDF de devedores:", error);
    showToast("Ocorreu um erro ao gerar o PDF.", "error");
  } finally {
    hideLoadingOverlay();
  }
}

/**
 * Renderiza um modal para o usuário escolher o formato de exportação da lista de processos.
 * @param {object} devedor - O objeto completo do devedor.
 */
function renderProcessosExportModal(devedor) {
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `
    <div class="modal-content export-options-modal">
        <h3>Exportar Lista de Processos</h3>
        <p>Selecione o formato desejado para o arquivo.</p>
        <div class="form-buttons">
            <button data-action="export-csv" class="btn-primary">Exportar para CSV</button>
            <button data-action="export-pdf" class="btn-primary">Exportar para PDF</button>
        </div>
    </div>
  `;
  exibirJanela(modalOverlay, { soLeitura: true });

  modalOverlay.addEventListener("click", (e) => {
    const action = e.target.dataset.action;
    if (action === "export-csv") {
      exportProcessosToCSV(devedor);
      modalOverlay.remove();
    } else if (action === "export-pdf") {
      exportProcessosToPDF(devedor);
      modalOverlay.remove();
    }
  });
}

/**
 * Texto do tipo do processo nas exportações, com o aviso, se houver.
 */
function getTipoParaExportacao(proc) {
  const tipo = proc.tipoProcesso || "Não informado";
  return proc.problemaDeVinculo ? `${tipo} (${proc.problemaDeVinculo})` : tipo;
}

/**
 * Exporta a lista de processos de um devedor para um arquivo CSV.
 * @param {object} devedor - O objeto do devedor.
 */
async function exportProcessosToCSV(devedor) {
  showLoadingOverlay("Gerando CSV...");
  try {
    const processos = await getProcessosDoDevedorParaExportacao(devedor.id);
    if (processos.length === 0) {
      showToast("Não há processos para exportar.", "warning");
      return;
    }

    let csvContent =
      "Número do Processo;Exequente;Tipo;Status;Valor;Processo Piloto\n";
    let currentPiloto = "";

    processos.forEach((proc) => {
      if (proc.tipoProcesso === "piloto") {
        currentPiloto = proc.numeroProcesso;
      } else if (proc.tipoProcesso === "autonomo") {
        currentPiloto = "";
      }

      const numero = formatProcessoForDisplay(proc.numeroProcesso || "");
      const exequenteNome = proc.exequente?.nome || "Não informado";
      const exequente = `"${exequenteNome.replace(/"/g, '""')}"`;
      const tipo = getTipoParaExportacao(proc);
      const status = proc.status || "Ativo";
      const valor = getValorDaDivida(proc).toLocaleString("pt-BR");
      const pilotoVinculado =
        proc.tipoProcesso === "apenso" &&
        !proc.problemaDeVinculo &&
        currentPiloto
          ? formatProcessoForDisplay(currentPiloto)
          : "";

      csvContent += `${numero};${exequente};${tipo};${status};"${valor}";${pilotoVinculado}\n`;
    });

    const bom = new Uint8Array([0xef, 0xbb, 0xbf]);
    const blob = new Blob([bom, csvContent], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const nomeArquivo = `SASIF-Processos_${devedor.razaoSocial.substring(
      0,
      20
    )}-${new Date().toLocaleDateString("pt-BR").replace(/\//g, "-")}.csv`;
    a.download = nomeArquivo;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast("Arquivo CSV gerado com sucesso!", "success");
  } catch (error) {
    console.error("Erro ao gerar CSV:", error);
    showToast("Ocorreu um erro ao gerar o arquivo CSV.", "error");
  } finally {
    hideLoadingOverlay();
  }
}

/**
 * Exporta a lista de processos de um devedor para um arquivo PDF.
 * @param {object} devedor - O objeto do devedor.
 */
async function exportProcessosToPDF(devedor) {
  showLoadingOverlay("Gerando PDF...");
  try {
    const processos = await getProcessosDoDevedorParaExportacao(devedor.id);
    if (processos.length === 0) {
      showToast("Não há processos para exportar.", "warning");
      return;
    }

    const logoBase64 = await loadImageAsBase64("images/logo.png");
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF("p", "mm", "a4");
    const page_width = doc.internal.pageSize.getWidth();
    const margin_left = 14; // Margem esquerda padrão

    // 1. Adiciona a logo centralizada no topo
    doc.addImage(logoBase64, "PNG", page_width / 2 - 20, 15, 40, 0);

    // 2. Adiciona o cabeçalho alinhado à esquerda, abaixo da logo
    // Nome do devedor (destacado)
    doc.setFontSize(16);
    doc.setTextColor(40);
    doc.text(devedor.razaoSocial, margin_left, 45);

    // CNPJ (abaixo do nome)
    doc.setFontSize(12);
    doc.setTextColor(100);
    doc.text(`CNPJ: ${formatCNPJForDisplay(devedor.cnpj)}`, margin_left, 51);

    const tableBody = [];
    const processosAgrupados = processos.reduce((acc, proc) => {
      const key = proc.exequente?.nome || "Não informado";
      if (!acc[key]) acc[key] = [];
      acc[key].push(proc);
      return acc;
    }, {});

    for (const exequente in processosAgrupados) {
      tableBody.push([
        {
          content: exequente,
          colSpan: 4,
          styles: { fontStyle: "bold", fillColor: "#f0f0f0", textColor: 20 },
        },
      ]);

      processosAgrupados[exequente].forEach((proc) => {
        tableBody.push([
          {
            content: formatProcessoForDisplay(proc.numeroProcesso || ""),
            styles: {
              cellPadding: { left: proc.tipoProcesso === "apenso" ? 9 : 4 },
            },
          },
          getTipoParaExportacao(proc),
          proc.status || "Ativo",
          getValorDaDivida(proc).toLocaleString("pt-BR", {
            style: "currency",
            currency: "BRL",
          }),
        ]);
      });
    }

    // 3. Inicia a tabela abaixo do cabeçalho
    doc.autoTable({
      startY: 60,
      head: [["Número do Processo", "Tipo", "Status", "Valor"]],
      body: tableBody,
      theme: "grid",
      headStyles: { fillColor: [13, 71, 161] },
    });

    const nomeArquivo = `SASIF-Processos_${devedor.razaoSocial.substring(
      0,
      20
    )}-${new Date().toLocaleDateString("pt-BR").replace(/\//g, "-")}.pdf`;
    doc.save(nomeArquivo);
    showToast("Arquivo PDF gerado com sucesso!", "success");
  } catch (error) {
    console.error("Erro ao gerar PDF:", error);
    showToast("Ocorreu um erro ao gerar o arquivo PDF.", "error");
  } finally {
    hideLoadingOverlay();
  }
}
