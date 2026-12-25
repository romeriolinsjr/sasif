// ==================================================================
// Módulo: demandasEstruturais.js
// Responsabilidade: Lógica da página "Demandas Estruturais".
// (Versão com funcionalidade de comentários nos encaminhamentos - CORRIGIDA)
// ==================================================================

import { mensagemDeFalha, tratarFalhaDeLeitura } from "./acesso.js";
import { db, storage } from "./firebase.js";
import {
  contentArea,
  pageTitle,
  showToast,
  exibirJanela,
  travarJanela,
} from "./ui.js";
import { devedoresCache } from "./state.js";
import { navigateTo } from "./navigation.js";
import {
  formatCNPJForDisplay,
  maskProcesso,
  getSafeDate,
  escaparTexto,
  hrefDoAnexo,
  getDataLimiteInfo,
  simplificarTexto,
} from "./utils.js";
import {
  apagarArquivo,
  excluirDemandaComVinculos,
  listarQuantidades,
} from "./exclusoes.js";

let demandasCache = [];
let demandasListenerUnsubscribe = null;
let activeDemandaState = {
  demandaId: null,
  devedorId: null,
  activeTab: "visaoGeral",
  activeEixoId: null,
  isEditingAtores: false,
  isEditingEixos: false,
  isEditingEventos: false,
  isEditingEncaminhamentos: false,
  isEditingDemandas: false,
};

// ==================================================================
// PÁGINA DE LISTAGEM PRINCIPAL
// ==================================================================
export function renderDemandasEstruturaisPage() {
  pageTitle.textContent = "Demandas Estruturais";
  document.title = "SASIF | Demandas Estruturais";

  activeDemandaState = {
    demandaId: null,
    devedorId: null,
    activeTab: "visaoGeral",
    activeEixoId: null,
    isEditingAtores: false,
    isEditingEixos: false,
    isEditingEventos: false,
    isEditingEncaminhamentos: false,
    isEditingDemandas: false,
  };

  ligarDemandasEstruturais();

  contentArea.innerHTML = `
    <div class="section-header">
      <div id="demandas-page-actions" class="eixos-actions">
          <button class="action-icon" data-action="add-demanda-modal" title="Adicionar Demanda"><svg viewBox="0 0 24 24" fill="#4CAF50"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg></button>
          <button class="action-icon" data-action="toggle-edit-demandas" title="Gerenciar Demandas"><svg viewBox="0 0 24 24"><path d="M14.06 9.02l.92.92L5.92 19H5v-.92l9.06-9.06M17.66 3c-.25 0-.51.1-.7.29l-1.83 1.83 3.75 3.75 1.83-1.83c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.2-.2-.45-.29-.71-.29zm-3.6 3.19L3 17.25V21h3.75L17.81 9.94l-3.75-3.75z"/></svg></button>
      </div>
    </div>
    <div id="demandas-list-container"><p class="empty-list-message">Carregando...</p></div>`;
}

/**
 * Liga os cliques e a escuta da página, sem duplicar o que já estiver ligado.
 */
function ligarDemandasEstruturais() {
  document.body.addEventListener("click", handlePageActions);
  if (!demandasListenerUnsubscribe) setupDemandasListener();
}

/**
 * Desliga os cliques e a escuta. Chamada por navigation.js ao sair da página.
 */
export function desligarDemandasEstruturais() {
  document.body.removeEventListener("click", handlePageActions);
  if (demandasListenerUnsubscribe) {
    demandasListenerUnsubscribe();
    demandasListenerUnsubscribe = null;
  }
}

function setupDemandasListener() {
  demandasListenerUnsubscribe = db
    .collection("demandasEstruturais")
    .orderBy("criadoEm", "desc")
    .onSnapshot(
      (snapshot) => {
        demandasCache = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }));
        if (activeDemandaState.demandaId) {
          renderDemandaEstruturalDetailPage(
            activeDemandaState.demandaId,
            activeDemandaState.devedorId
          );
        } else {
          renderDemandasList();
        }
      },
      (error) => tratarFalhaDeLeitura(error, "demandas-list-container")
    );
}

function renderDemandasList() {
  const container = document.getElementById("demandas-list-container");
  if (!container) return;

  const pageActionsContainer = document.getElementById("demandas-page-actions");
  if (pageActionsContainer) {
    const isEditing = activeDemandaState.isEditingDemandas;
    const editIconSvg = pageActionsContainer.querySelector(
      '[data-action="toggle-edit-demandas"] svg'
    );

    if (editIconSvg)
      editIconSvg.style.fill = isEditing ? "var(--cor-primaria)" : "#555";
  }

  if (demandasCache.length === 0) {
    container.innerHTML = `<p class="empty-list-message">Nenhuma demanda cadastrada.</p>`;
    return;
  }

  const sortedDemandas = [...demandasCache].sort((a, b) =>
    (
      devedoresCache.find((d) => d.id === a.devedorId)?.razaoSocial || ""
    ).localeCompare(
      devedoresCache.find((d) => d.id === b.devedorId)?.razaoSocial || ""
    )
  );

  const isEditing = activeDemandaState.isEditingDemandas;
  const headerActionsCell = isEditing
    ? `<th class="actions-cell">Ações</th>`
    : "";

  container.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>#</th>
          <th>Razão Social</th>
          ${headerActionsCell}
        </tr>
      </thead>
      <tbody>
        ${sortedDemandas
          .map((demanda, index) => {
            const devedor = devedoresCache.find(
              (d) => d.id === demanda.devedorId
            );
            const actionsCell = isEditing
              ? `
            <td class="actions-cell">
              <button class="action-icon icon-delete" title="Excluir" data-action="delete-demanda" data-id="${escaparTexto(demanda.id)}">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
              </button>
            </td>`
              : "";

            return `
            <tr class="clickable-row" data-action="view-details" data-id="${
              escaparTexto(demanda.id)
            }" data-devedor-id="${escaparTexto(demanda.devedorId)}">
              <td class="number-cell">${index + 1}</td>
              <td>${escaparTexto(devedor?.razaoSocial) || "..."}</td>
              ${actionsCell}
            </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;
}

function renderCadastroModal() {
  const devedoresJaVinculados = new Set(demandasCache.map((d) => d.devedorId));
  const devedoresElegiveis = devedoresCache
    .filter((d) => !devedoresJaVinculados.has(d.id))
    .sort((a, b) => a.razaoSocial.localeCompare(b.razaoSocial));
  if (devedoresElegiveis.length === 0) {
    showToast("Todos os Grandes Devedores já foram cadastrados.", "error");
    return;
  }
  const options = devedoresElegiveis
    .map((d) => `<option value="${escaparTexto(d.id)}">${escaparTexto(d.razaoSocial)}</option>`)
    .join("");
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content"><h3>Cadastrar Nova Demanda</h3><div class="form-group"><label for="devedor-select">Selecione o Devedor</label><select id="devedor-select"><option value="">-- Escolha --</option>${options}</select></div><div id="error-message"></div><div class="form-buttons"><button data-action="save-demanda" class="btn-primary">Salvar</button><button data-janela="fechar" class="btn-secondary">Cancelar</button></div></div>`;
  exibirJanela(modalOverlay);
}

async function handleSaveDemanda() {
  const devedorId = document.getElementById("devedor-select").value;
  if (!devedorId) {
    document.getElementById("error-message").textContent =
      "Selecione um devedor.";
    return;
  }
  try {
    await db.collection("demandasEstruturais").add({
      devedorId,
      descricaoGeral: "",
      eixos: [],
      atores: [],
      eventos: [],
      atosDeAudiencia: [],
      criadoEm: firebase.firestore.FieldValue.serverTimestamp(),
    });
    showToast("Demanda cadastrada!");
    document.body.removeChild(document.querySelector(".modal-overlay"));
  } catch (error) {
    document.getElementById("error-message").textContent = mensagemDeFalha(error, "Erro.");
  }
}

async function handleDeleteDemanda(demandaId) {
  const demanda = demandasCache.find((d) => d.id === demandaId);
  const devedor = devedoresCache.find((d) => d.id === demanda?.devedorId);
  const excluida = await excluirDemandaComVinculos(
    demandaId,
    devedor?.razaoSocial || "devedor não identificado"
  );
  if (excluida) showToast("Demanda removida.");
}

// ==================================================================
// PÁGINA DE DETALHES (LAYOUT DE ABAS)
// ==================================================================
/**
 * @param {string} [aba] - Aba a abrir, para quem vem de outra página. Sem ela,
 * continuam a aba e o modo de edição em uso.
 */
export function renderDemandaEstruturalDetailPage(demandaId, devedorId, aba) {
  activeDemandaState = { ...activeDemandaState, demandaId, devedorId };
  if (aba) {
    activeDemandaState = {
      ...activeDemandaState,
      activeTab: aba,
      activeEixoId: null,
      isEditingAtores: false,
      isEditingEixos: false,
      isEditingEventos: false,
      isEditingEncaminhamentos: false,
      isEditingDemandas: false,
    };
  }
  ligarDemandasEstruturais();
  const devedor = devedoresCache.find((d) => d.id === devedorId);
  pageTitle.textContent = "Demandas Estruturais";
  document.title = "SASIF | Demandas Estruturais";
  const tabs = [
    { id: "visaoGeral", name: "Visão Geral" },
    { id: "atores", name: "Atores Envolvidos" },
    { id: "historico", name: "Histórico" },
    { id: "encaminhamentos", name: "Encaminhamentos" },
    { id: "eixos", name: "Eixos" },
  ];
  contentArea.innerHTML = `<div class="detail-page-header"><h2>${
    escaparTexto(devedor?.razaoSocial) || "Carregando..."
  }</h2><p>CNPJ: ${escaparTexto(formatCNPJForDisplay(
    devedor?.cnpj
  ))}</p></div><div class="detail-tabs">${tabs
    .map(
      (tab) =>
        `<button class="tab-link ${
          activeDemandaState.activeTab === tab.id ? "active" : ""
        }" data-action="select-tab" data-tab-id="${tab.id}">${
          tab.name
        }</button>`
    )
    .join(
      ""
    )}</div><div id="tab-content" class="tab-content">Carregando...</div>`;
  renderActiveTabContent();
}

function renderActiveTabContent() {
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  if (!demanda) return;
  const container = document.getElementById("tab-content");
  if (!container) return;
  switch (activeDemandaState.activeTab) {
    case "visaoGeral":
      renderVisaoGeralTab(demanda);
      break;
    case "atores":
      renderAtoresTab(demanda);
      break;
    case "historico":
      renderHistoricoTab(demanda);
      break;
    case "encaminhamentos":
      renderEncaminhamentosTab(demanda);
      break;
    case "eixos":
      renderEixosTab(demanda);
      break;
    default:
      container.innerHTML = "Aba não encontrada.";
  }
}

// --- RENDERIZADORES DE CONTEÚDO DAS ABAS ---
function renderVisaoGeralTab(demanda) {
  const c = document.getElementById("tab-content");
  c.innerHTML = `<div class="description-card"><div class="description-header"><h3>Descrição Geral</h3><button class="action-icon" data-action="edit-descricao-geral" title="Editar"><svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button></div><div class="description-content ${
    demanda.descricaoGeral ? "" : "empty"
  }">${escaparTexto(demanda.descricaoGeral) || "Nenhuma descrição geral."}</div></div>`;
}

function renderAtoresTab(demanda) {
  const c = document.getElementById("tab-content");
  const fill = activeDemandaState.isEditingAtores
    ? "var(--cor-primaria)"
    : "#555";
  c.innerHTML = `<div class="atores-card ${
    activeDemandaState.isEditingAtores ? "edit-mode" : ""
  }"><div class="atores-header"><h3>Atores Envolvidos</h3><div class="eixos-actions"><button class="action-icon" data-action="add-ator" title="Adicionar"><svg viewBox="0 0 24 24" fill="#4CAF50"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg></button><button class="action-icon" data-action="toggle-edit-atores" title="Gerenciar"><svg viewBox="0 0 24 24" fill="${fill}"><path d="M14.06 9.02l.92.92L5.92 19H5v-.92l9.06-9.06M17.66 3c-.25 0-.51.1-.7.29l-1.83 1.83 3.75 3.75 1.83-1.83c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.2-.2-.45-.29-.71-.29zm-3.6 3.19L3 17.25V21h3.75L17.81 9.94l-3.75-3.75z"/></svg></button></div></div><div id="atores-list-container"></div></div>`;
  renderAtoresList(demanda.atores || []);
}

function renderHistoricoTab(demanda) {
  const c = document.getElementById("tab-content");
  const fill = activeDemandaState.isEditingEventos
    ? "var(--cor-primaria)"
    : "#555";
  const hasEvents = demanda.eventos && demanda.eventos.length > 0;
  c.innerHTML = `<div class="atores-card"><div class="atores-header"><h3>Histórico de Eventos</h3><div class="eixos-actions"><button class="action-icon" data-action="add-evento" title="Adicionar"><svg viewBox="0 0 24 24" fill="#4CAF50"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg></button><button class="action-icon" data-action="toggle-edit-eventos" title="Gerenciar"><svg viewBox="0 0 24 24" fill="${fill}"><path d="M14.06 9.02l.92.92L5.92 19H5v-.92l9.06-9.06M17.66 3c-.25 0-.51.1-.7.29l-1.83 1.83 3.75 3.75 1.83-1.83c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.2-.2-.45-.29-.71-.29zm-3.6 3.19L3 17.25V21h3.75L17.81 9.94l-3.75-3.75z"/></svg></button></div></div><div id="timeline-container" class="timeline-container ${
    activeDemandaState.isEditingEventos ? "edit-mode" : ""
  } ${hasEvents ? "" : "no-events"}"></div></div>`;
  renderTimeline(demanda.eventos || []);
}

function renderEixosTab(demanda) {
  const c = document.getElementById("tab-content");
  const eixos = demanda.eixos || [];
  const fill = activeDemandaState.isEditingEixos
    ? "var(--cor-primaria)"
    : "#555";

  let contentInsideSection;
  if (eixos.length > 0) {
    contentInsideSection = `
        <div id="eixos-buttons-list" class="eixos-list"></div>
      </div>
      <div id="eixo-content-area"></div>`;
  } else {
    contentInsideSection = `
        <p class="empty-list-message" style="margin-top: 16px;">Esta demanda estrutural não possui divisão em eixos. Adicione um para começar a organizar os encaminhamentos.</p>
      </div>`;
  }

  c.innerHTML = `
    <div class="eixos-section ${
      activeDemandaState.isEditingEixos ? "edit-mode" : ""
    }">
      <div class="eixos-header-container">
        <div class="eixos-header">
          <h3>Eixos da Demanda</h3>
          <div class="eixos-actions">
            <button class="action-icon" data-action="add-eixo" title="Adicionar"><svg viewBox="0 0 24 24" fill="#4CAF50"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg></button>
            <button class="action-icon" data-action="toggle-edit-eixos" title="Gerenciar Nomes/Descrições dos Eixos"><svg viewBox="0 0 24 24" fill="${fill}"><path d="M14.06 9.02l.92.92L5.92 19H5v-.92l9.06-9.06M17.66 3c-.25 0-.51.1-.7.29l-1.83 1.83 3.75 3.75 1.83-1.83c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.2-.2-.45-.29-.71-.29zm-3.6 3.19L3 17.25V21h3.75L17.81 9.94l-3.75-3.75z"/></svg></button>
          </div>
        </div>
        ${contentInsideSection}
      </div>
  `;

  if (eixos.length > 0) {
    renderEixosUI(demanda);
  }
}

function renderEncaminhamentosTab(demanda) {
  const container = document.getElementById("tab-content");
  const fill = activeDemandaState.isEditingEncaminhamentos
    ? "var(--cor-primaria)"
    : "#555";
  container.innerHTML = `<div class="atores-card"><div class="atores-header"><h3>Atos Processuais e Encaminhamentos</h3><div class="eixos-actions"><button class="action-icon" data-action="add-ato" title="Adicionar Ato Processual"><svg viewBox="0 0 24 24" fill="#4CAF50"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg></button><button class="action-icon" data-action="toggle-edit-encaminhamentos" title="Gerenciar"><svg viewBox="0 0 24 24" fill="${fill}"><path d="M14.06 9.02l.92.92L5.92 19H5v-.92l9.06-9.06M17.66 3c-.25 0-.51.1-.7.29l-1.83 1.83 3.75 3.75 1.83-1.83c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.2-.2-.45-.29-.71-.29zm-3.6 3.19L3 17.25V21h3.75L17.81 9.94l-3.75-3.75z"/></svg></button></div></div><div id="atos-timeline-container"></div></div>`;
  renderAtosTimeline(demanda.atosDeAudiencia || []);
}

// ==================================================================
// FUNÇÕES DE LÓGICA INTERNA
// ==================================================================
function renderAtoresList(atores) {
  const container = document.getElementById("atores-list-container");
  if (!container) return;
  if (!atores || atores.length === 0) {
    container.innerHTML = `<p class="empty-list-message">Nenhum ator cadastrado.</p>`;
    return;
  }
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const ativos = atores.filter((ator) => !ator.exclusao);
  const excluidos = atores.filter((ator) => ator.exclusao);
  const linhasExcluidos = excluidos
    .map((ator) => {
      const { data, motivo } = ator.exclusao;
      const citado = getEncaminhamentosDoAtor(demanda, ator.id).length > 0;
      return `<tr class="ator-excluido"><td class="coluna-ordem" style="width:100px;"></td><td>${
        escaparTexto(ator.nome)
      }<div class="ator-exclusao">Excluído em ${escaparTexto(data
        .split("-")
        .reverse()
        .join("/"))}${
        motivo ? `. Motivo: ${escaparTexto(motivo)}` : ""
      }</div></td><td>${
        escaparTexto(ator.representante) || "-"
      }</td><td class="actions-cell coluna-acoes"><button class="btn-secondary" data-action="reincluir-ator" data-ator-id="${
        escaparTexto(ator.id)
      }">Reincluir</button>${
        citado
          ? ""
          : `<button class="action-icon icon-delete" title="Apagar de vez" data-action="apagar-ator" data-ator-id="${escaparTexto(ator.id)}"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button>`
      }</td></tr>`;
    })
    .join("");
  const tableRows = ativos
    .map((ator, index) => {
      const isFirst = index === 0;
      const isLast = index === ativos.length - 1;
      return `<tr><td class="coluna-ordem" style="width:100px;"><div class="order-controls"><button class="order-btn" data-action="move-ator" data-ator-id="${
        escaparTexto(ator.id)
      }" data-direction="up" ${
        isFirst ? "disabled" : ""
      }><svg viewBox="0 0 24 24"><path d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z"/></svg></button><button class="order-btn" data-action="move-ator" data-ator-id="${
        escaparTexto(ator.id)
      }" data-direction="down" ${
        isLast ? "disabled" : ""
      }><svg viewBox="0 0 24 24"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6 6z"/></svg></button></div></td><td>${
        escaparTexto(ator.nome)
      }</td><td>${
        escaparTexto(ator.representante) || "-"
      }</td><td class="actions-cell coluna-acoes"><button class="action-icon icon-edit" title="Editar Ator" data-action="edit-ator" data-ator-id="${
        escaparTexto(ator.id)
      }"><svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button><button class="action-icon icon-delete" title="Excluir Ator" data-action="delete-ator" data-ator-id="${
        escaparTexto(ator.id)
      }"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button></td></tr>`;
    })
    .join("");
  container.innerHTML = `<table class="data-table"><thead><tr><th class="coluna-ordem" style="width:100px;">Ordem</th><th>Nome da Entidade</th><th>Representante</th><th class="actions-cell coluna-acoes">Ações</th></tr></thead><tbody>${tableRows}${linhasExcluidos}</tbody></table>`;
}
function renderAtorModal(ator = null) {
  const isEditing = ator !== null;
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content"><h3>${
    isEditing ? "Editar" : "Adicionar"
  } Ator</h3><div class="form-group"><label for="ator-nome">Nome da Entidade</label><input type="text" id="ator-nome" value="${
    escaparTexto(ator?.nome || "")
  }"></div><div class="form-group"><label for="ator-representante">Representante</label><input type="text" id="ator-representante" value="${
    escaparTexto(ator?.representante || "")
  }"></div><div id="error-message"></div><div class="form-buttons"><button data-action="save-ator" data-ator-id="${
    escaparTexto(ator?.id) || ""
  }" class="btn-primary">Salvar</button><button data-janela="fechar" class="btn-secondary">Cancelar</button></div></div>`;
  exibirJanela(modalOverlay);
}
async function handleSaveAtor(atorId = null) {
  const nome = document.getElementById("ator-nome").value.trim();
  const representante = document
    .getElementById("ator-representante")
    .value.trim();
  if (!nome || !representante) {
    document.getElementById("error-message").textContent =
      "Ambos os campos são obrigatórios.";
    return;
  }
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  // Cópia: se a gravação falhar, a lista em memória não pode ficar alterada.
  let atores = [...(demanda.atores || [])];
  const nomeAtual = atores.find((ator) => ator.id === atorId)?.nome;
  if (simplificarTexto(nome) !== simplificarTexto(nomeAtual)) {
    const [igual] = getAtoresDeMesmoNome(atores, nome, atorId);
    if (
      igual &&
      !confirm(
        `Já existe um ator com este nome: ${igual.nome} (representante: ${
          igual.representante || "não informado"
        }).${
          igual.exclusao
            ? " Ele está marcado como excluído e pode ser reincluído na lista de atores."
            : ""
        }\n\nDeseja salvar mesmo assim?`
      )
    )
      return;
  }
  if (atorId) {
    atores = atores.map((ator) =>
      ator.id === atorId ? { ...ator, nome, representante } : ator
    );
  } else {
    const novoAtor = {
      id: `_${Math.random().toString(36).substr(2, 9)}`,
      nome,
      representante,
    };
    atores.push(novoAtor);
  }
  try {
    await db
      .collection("demandasEstruturais")
      .doc(activeDemandaState.demandaId)
      .update({ atores });
    showToast(`Ator ${atorId ? "atualizado" : "salvo"}!`);
    document.body.removeChild(document.querySelector(".modal-overlay"));
  } catch (error) {
    document.getElementById("error-message").textContent = mensagemDeFalha(error, "Erro ao salvar.");
  }
}

/** Encaminhamentos que citam o ator, inclusive no formato antigo. */
function getEncaminhamentosDoAtor(demanda, atorId) {
  return (demanda?.atosDeAudiencia || [])
    .flatMap((ato) => ato.encaminhamentos || [])
    .filter((enc) =>
      Array.isArray(enc.entidadeIds)
        ? enc.entidadeIds.includes(atorId)
        : enc.entidadeId === atorId
    );
}

/** Os outros atores da demanda com o mesmo nome. */
function getAtoresDeMesmoNome(atores, nome, atorId) {
  return atores.filter(
    (outro) =>
      outro.id !== atorId &&
      simplificarTexto(outro.nome) === simplificarTexto(nome)
  );
}

/**
 * Nome do ator, com o representante, se houver outro de mesmo nome, e a
 * indicação de que foi excluído da demanda.
 */
function getNomeDoAtor(ator, atores) {
  const repetido = getAtoresDeMesmoNome(atores, ator.nome, ator.id).length > 0;
  const nome =
    repetido && ator.representante
      ? `${ator.nome} – ${ator.representante}`
      : ator.nome;
  return ator.exclusao ? `${nome} (excluído)` : nome;
}

/**
 * Nomes dos responsáveis pelo encaminhamento, na ordem da aba Atores, com a
 * pessoa, se houver. "entidadeId" é o formato antigo, de um só responsável.
 */
export function getNomesDosResponsaveis(demanda, enc) {
  const ids = (
    Array.isArray(enc.entidadeIds) ? enc.entidadeIds : [enc.entidadeId]
  ).filter(Boolean);
  const atores = demanda.atores || [];
  const nomes = atores
    .filter((ator) => ids.includes(ator.id))
    .map((ator) => getNomeDoAtor(ator, atores));
  ids
    .filter((id) => !atores.some((ator) => ator.id === id))
    .forEach(() => nomes.push("Ator não encontrado"));
  return `${nomes.join(", ") || "Ninguém designado"}${
    enc.pessoa ? ` (${enc.pessoa})` : ""
  }`;
}

/** Conteúdo da coluna "Prazo": o texto, a data-limite e o alerta. */
function montarPrazoHTML(enc) {
  const linhas = [];
  if (enc.prazo) linhas.push(escaparTexto(enc.prazo));
  const limite = getDataLimiteInfo(enc);
  if (limite) {
    linhas.push(`Até ${limite.data}`);
    if (limite.alerta)
      linhas.push(
        `<span style="font-size: 13px;"><span class="status-dot ${limite.statusClass}"></span><strong>${limite.alerta}</strong></span>`
      );
  }
  return linhas.join("<br>");
}

/**
 * Abre a janela de exclusão. O ator que saiu da demanda é marcado, para
 * preservar o histórico; só o que nenhum encaminhamento cita pode ser apagado.
 */
function handleDeleteAtor(atorId) {
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const ator = (demanda.atores || []).find((a) => a.id === atorId);
  if (!ator) return;
  const citados = getEncaminhamentosDoAtor(demanda, atorId);
  const pendentes = citados.filter((enc) => enc.status !== "cumprido").length;
  const hoje = new Date();
  const dataDeHoje = `${hoje.getFullYear()}-${String(
    hoje.getMonth() + 1
  ).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
  const explicacao =
    citados.length > 0
      ? `<p style="margin-bottom: 12px;">Este ator é citado em <strong>${citados.length}</strong> encaminhamento(s), dos quais <strong>${pendentes}</strong> pendente(s). Eles não serão alterados: confira se os pendentes devem passar a outro responsável.</p>`
      : `<p style="margin-bottom: 12px;">Nenhum encaminhamento cita este ator. Se o cadastro foi feito por engano, use "Apagar de vez".</p>`;
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content"><h3>Excluir Ator: ${escaparTexto(
    ator.nome
  )}</h3>${explicacao}<p style="margin-bottom: 12px;">"Marcar como excluído" registra que o ator saiu da demanda. Ele continua na lista e nos encaminhamentos antigos, com essa indicação.</p><div class="form-group"><label for="ator-exclusao-data">Data da exclusão</label><input type="date" id="ator-exclusao-data" value="${dataDeHoje}"></div><div class="form-group"><label for="ator-exclusao-motivo">Motivo (Opcional)</label><input type="text" id="ator-exclusao-motivo" placeholder="Ex.: Decisão judicial"></div><div id="error-message"></div><div class="form-buttons"><button data-action="marcar-ator-excluido" data-ator-id="${escaparTexto(atorId)}" class="btn-primary">Marcar como excluído</button>${
    citados.length > 0
      ? ""
      : `<button data-action="apagar-ator" data-ator-id="${escaparTexto(atorId)}" class="btn-secondary">Apagar de vez</button>`
  }<button data-janela="fechar" class="btn-secondary">Cancelar</button></div></div>`;
  exibirJanela(modalOverlay);
}

/** Grava a lista de atores e fecha a janela, se houver. */
async function salvarAtores(atores, mensagem) {
  try {
    await db
      .collection("demandasEstruturais")
      .doc(activeDemandaState.demandaId)
      .update({ atores });
    showToast(mensagem);
    document.querySelector(".modal-overlay")?.remove();
  } catch (error) {
    console.error("Erro ao salvar os atores:", error);
    showToast(mensagemDeFalha(error, "Ocorreu um erro. Nada foi alterado."), "error");
  }
}

function handleMarcarAtorExcluido(atorId) {
  const data = document.getElementById("ator-exclusao-data").value;
  const motivo = document.getElementById("ator-exclusao-motivo").value.trim();
  if (!data) {
    document.getElementById("error-message").textContent =
      "Informe a data da exclusão.";
    return;
  }
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  salvarAtores(
    (demanda.atores || []).map((ator) =>
      ator.id === atorId ? { ...ator, exclusao: { data, motivo } } : ator
    ),
    "Ator marcado como excluído."
  );
}

function handleReincluirAtor(atorId) {
  if (
    !confirm(
      "Reincluir este ator na demanda? A data e o motivo da exclusão serão removidos."
    )
  )
    return;
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  salvarAtores(
    (demanda.atores || []).map((ator) => {
      if (ator.id !== atorId) return ator;
      const { exclusao, ...semExclusao } = ator;
      return semExclusao;
    }),
    "Ator reincluído."
  );
}

function handleApagarAtor(atorId) {
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  // Outra pessoa pode ter citado o ator depois que a janela foi aberta.
  if (getEncaminhamentosDoAtor(demanda, atorId).length > 0) {
    showToast(
      "Este ator é citado em encaminhamentos e não pode ser apagado.",
      "error"
    );
    return;
  }
  if (!confirm("Apagar este ator de vez? Esta ação não pode ser desfeita."))
    return;
  salvarAtores(
    (demanda.atores || []).filter((ator) => ator.id !== atorId),
    "Ator apagado."
  );
}
async function handleMoveAtor(atorId, direction) {
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  let atores = [...(demanda.atores || [])];
  const index = atores.findIndex((ator) => ator.id === atorId);
  if (index === -1) return;
  // Pula os atores excluídos, que ficam no fim da tabela.
  const passo = direction === "up" ? -1 : 1;
  let vizinho = index + passo;
  while (atores[vizinho]?.exclusao) vizinho += passo;
  if (!atores[vizinho]) return;
  [atores[index], atores[vizinho]] = [atores[vizinho], atores[index]];
  try {
    await db
      .collection("demandasEstruturais")
      .doc(activeDemandaState.demandaId)
      .update({ atores });
  } catch (error) {
    showToast(mensagemDeFalha(error, "Erro ao reordenar."), "error");
  }
}

function renderEixosUI(demanda) {
  const eixos = demanda.eixos || [];
  const container = document.getElementById("eixos-buttons-list");
  if (!container) return;

  if (
    eixos.length > 0 &&
    !eixos.find((e) => e.id === activeDemandaState.activeEixoId)
  ) {
    activeDemandaState.activeEixoId = eixos[0].id;
  } else if (eixos.length === 0) {
    activeDemandaState.activeEixoId = null;
  }

  container.innerHTML = eixos
    .map(
      (eixo) =>
        `<button class="eixo-button ${
          eixo.id === activeDemandaState.activeEixoId ? "active" : ""
        }" data-action="select-eixo" data-eixo-id="${escaparTexto(eixo.id)}">${
          escaparTexto(eixo.nome)
        }<span class="eixo-delete-btn" data-action="delete-eixo" data-eixo-id="${
          escaparTexto(eixo.id)
        }" data-eixo-nome="${escaparTexto(eixo.nome)}">×</span></button>`
    )
    .join("");

  const contentContainer = document.getElementById("eixo-content-area");
  if (!contentContainer) return;
  const activeEixo = eixos.find(
    (e) => e.id === activeDemandaState.activeEixoId
  );

  if (activeEixo) {
    let finalHTML = "";
    const isEditingEixos = activeDemandaState.isEditingEixos;

    const editButtonHTML = isEditingEixos
      ? `<button class="action-icon" data-action="edit-descricao-eixo" title="Editar Descrição"><svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button>`
      : "";

    const descricaoLimpa = (activeEixo.descricao || "").trim();
    const temDescricao = descricaoLimpa.length > 0;

    // ****** A CORREÇÃO ESTÁ AQUI ******
    // O texto foi movido para a mesma linha do `<div>` para remover a quebra de linha e os espaços fantasmas.
    finalHTML += `
      <div class="description-card eixo-description-card">
        <div class="description-header">
          <h3>Descrição do Eixo "${escaparTexto(activeEixo.nome)}"</h3>
          ${editButtonHTML}
        </div>
        <div class="description-content ${temDescricao ? "" : "empty"}">${
      temDescricao
        ? escaparTexto(descricaoLimpa)
        : isEditingEixos
        ? "Clique no lápis para adicionar uma descrição."
        : "Nenhuma descrição adicionada para este eixo."
    }</div>
      </div>`;

    if (!isEditingEixos) {
      const todosEncaminhamentos = (demanda.atosDeAudiencia || []).flatMap(
        (ato) =>
          (ato.encaminhamentos || []).map((enc) => ({ ...enc, atoOrigem: ato }))
      );
      const encaminhamentosDoEixo = todosEncaminhamentos.filter(
        (enc) => enc.eixoId === activeEixo.id
      );

      if (encaminhamentosDoEixo.length === 0) {
        finalHTML += `<div class="empty-list-message">Nenhum encaminhamento vinculado a este eixo.</div>`;
      } else {
        const isEditingEncaminhamentos =
          activeDemandaState.isEditingEncaminhamentos;
        const commentHeaderHTML = isEditingEncaminhamentos
          ? `<th class="comment-cell-header"></th>`
          : "";
        const headerActionsCell = isEditingEncaminhamentos
          ? `<th class="actions-cell">Ações</th>`
          : "";

        const tableRows = encaminhamentosDoEixo
          .map((enc) => {
            const dataAtoObj = getSafeDate(enc.atoOrigem.data);
            const dataFormatada = dataAtoObj
              ? dataAtoObj.toLocaleDateString("pt-BR")
              : "Data inválida";
            const origemTexto = `${
              enc.atoOrigem.tipo || "Ato"
            } de ${dataFormatada}`;
            const responsaveisDisplay = getNomesDosResponsaveis(demanda, enc);
            const comentarioHTML = enc.comentarioCumprimento
              ? `<div class="encaminhamento-comentario">${escaparTexto(enc.comentarioCumprimento).replace(
                  /\n/g,
                  "<br>"
                )}</div>`
              : "";
            const commentCellHTML = isEditingEncaminhamentos
              ? `<td class="comment-cell"><button class="action-icon icon-comment" title="Adicionar/Editar Comentário" data-action="add-comment-encaminhamento" data-ato-id="${escaparTexto(enc.atoOrigem.id)}" data-enc-id="${escaparTexto(enc.id)}"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H6l-2 2V4h16v12z"/></svg></button></td>`
              : "";
            const actionsCell = isEditingEncaminhamentos
              ? `<td class="actions-cell"><button class="action-icon icon-edit" title="Editar" data-action="edit-encaminhamento" data-ato-id="${escaparTexto(enc.atoOrigem.id)}" data-enc-id="${escaparTexto(enc.id)}"><svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button><button class="action-icon icon-delete" title="Excluir" data-action="delete-encaminhamento" data-ato-id="${escaparTexto(enc.atoOrigem.id)}" data-enc-id="${escaparTexto(enc.id)}"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button></td>`
              : "";
            return `<tr class="${
              enc.status === "cumprido" ? "encaminhamento-cumprido" : ""
            }">
                        <td style="width: 40px;"><input type="checkbox" class="status-checkbox" data-action="toggle-encaminhamento-status" data-ato-id="${
                          escaparTexto(enc.atoOrigem.id)
                        }" data-enc-id="${escaparTexto(enc.id)}" ${
              enc.status === "cumprido" ? "checked" : ""
            }></td>
                        ${commentCellHTML}
                        <td><strong>${escaparTexto(responsaveisDisplay)}</strong><br><span style="font-size:13px; color:#555;">${
              escaparTexto(enc.descricao)
            }</span>${comentarioHTML}</td>
                        <td>${montarPrazoHTML(enc)}</td>
                        <td>${escaparTexto(origemTexto)}</td>
                        ${actionsCell}
                      </tr>`;
          })
          .join("");

        finalHTML += `
            <div class="description-card">
              <div class="description-header"><h3>Encaminhamentos do Eixo "${escaparTexto(activeEixo.nome)}"</h3></div>
              <table class="encaminhamentos-table">
                <thead>
                  <tr>
                    <th style="width:40px;">Status</th>
                    ${commentHeaderHTML}
                    <th>Descrição</th>
                    <th>Prazo</th>
                    <th>Ato de Origem</th>
                    ${headerActionsCell}
                  </tr>
                </thead>
                <tbody>${tableRows}</tbody>
              </table>
            </div>`;
      }
    }

    contentContainer.innerHTML = finalHTML;
  } else {
    contentContainer.innerHTML = `<div class="empty-list-message">Selecione ou adicione um eixo.</div>`;
  }
}

function renderDescricaoModal(title, currentText, onSave) {
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content"><h3 id="modal-title">${escaparTexto(title)}</h3><div class="form-group"><textarea id="descricao-textarea" rows="10" style="width: 100%;">${escaparTexto(currentText)}</textarea></div><div id="error-message"></div><div class="form-buttons"><button id="save-descricao-btn" class="btn-primary">Salvar</button><button data-janela="fechar" class="btn-secondary">Cancelar</button></div></div>`;
  exibirJanela(modalOverlay);
  document
    .getElementById("save-descricao-btn")
    .addEventListener("click", () => {
      onSave(document.getElementById("descricao-textarea").value);
    });
}
async function handleSaveDescricaoGeral(newText) {
  try {
    await db
      .collection("demandasEstruturais")
      .doc(activeDemandaState.demandaId)
      .update({ descricaoGeral: newText });
    showToast("Descrição salva!");
    document.body.removeChild(document.querySelector(".modal-overlay"));
  } catch (error) {
    document.getElementById("error-message").textContent = mensagemDeFalha(error, "Erro.");
  }
}
async function handleSaveDescricaoEixo(newText) {
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const eixosAtualizados = demanda.eixos.map((eixo) =>
    eixo.id === activeDemandaState.activeEixoId
      ? { ...eixo, descricao: newText }
      : eixo
  );
  try {
    await db
      .collection("demandasEstruturais")
      .doc(activeDemandaState.demandaId)
      .update({ eixos: eixosAtualizados });
    showToast("Descrição salva!");
    document.body.removeChild(document.querySelector(".modal-overlay"));
  } catch (error) {
    document.getElementById("error-message").textContent = mensagemDeFalha(error, "Erro.");
  }
}
function renderEixoModal() {
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content"><h3>Adicionar Novo Eixo</h3><div class="form-group"><label for="eixo-name">Nome</label><input type="text" id="eixo-name" required></div><div id="error-message"></div><div class="form-buttons"><button data-action="save-eixo" class="btn-primary">Salvar</button><button data-janela="fechar" class="btn-secondary">Cancelar</button></div></div>`;
  exibirJanela(modalOverlay);
  document.getElementById("eixo-name").focus();
}
async function handleSaveEixo() {
  const nomeEixo = document.getElementById("eixo-name").value.trim();
  if (!nomeEixo) {
    document.getElementById("error-message").textContent =
      "O nome é obrigatório.";
    return;
  }
  const novoEixo = {
    id: `_${Math.random().toString(36).substr(2, 9)}`,
    nome: nomeEixo,
    descricao: "",
    criadoEm: firebase.firestore.Timestamp.now(),
  };
  try {
    await db
      .collection("demandasEstruturais")
      .doc(activeDemandaState.demandaId)
      .update({ eixos: firebase.firestore.FieldValue.arrayUnion(novoEixo) });
    activeDemandaState.activeEixoId = novoEixo.id;
    showToast("Eixo adicionado!");
    document.body.removeChild(document.querySelector(".modal-overlay"));
  } catch (error) {
    document.getElementById("error-message").textContent = mensagemDeFalha(error, "Erro.");
  }
}
async function handleDeleteEixo(eixoId, eixoNome) {
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const atos = demanda.atosDeAudiencia || [];
  const citados = atos
    .flatMap((ato) => ato.encaminhamentos || [])
    .filter((enc) => enc.eixoId === eixoId).length;
  const aviso =
    citados > 0
      ? `\n\nFicarão sem eixo:\n${listarQuantidades([
          [citados, "encaminhamento", "encaminhamentos"],
        ])}\n\nEles não serão excluídos e continuarão na aba Encaminhamentos.`
      : "";
  if (!confirm(`Excluir o eixo "${eixoNome}"?${aviso}`)) return;
  const eixoParaRemover = demanda.eixos.find((e) => e.id === eixoId);
  const alteracoes = {
    eixos: firebase.firestore.FieldValue.arrayRemove(eixoParaRemover),
  };
  if (citados > 0)
    alteracoes.atosDeAudiencia = atos.map((ato) => ({
      ...ato,
      encaminhamentos: (ato.encaminhamentos || []).map((enc) =>
        enc.eixoId === eixoId ? { ...enc, eixoId: null } : enc
      ),
    }));
  try {
    await db
      .collection("demandasEstruturais")
      .doc(activeDemandaState.demandaId)
      .update(alteracoes);
    showToast("Eixo excluído!");
  } catch (error) {
    showToast(mensagemDeFalha(error, "Erro."), "error");
  }
}
function renderTimeline(eventos) {
  const container = document.getElementById("timeline-container");
  if (!container) return;

  const sortedEventos = (eventos || [])
    .map((evento) => ({ ...evento, dataObj: getSafeDate(evento.data) }))
    .sort((a, b) => (b.dataObj || 0) - (a.dataObj || 0));

  if (sortedEventos.length === 0) {
    container.innerHTML = `<p class="empty-list-message">Nenhum evento no histórico.</p>`;
    return;
  }
  container.innerHTML = sortedEventos
    .map((evento, index) => {
      const position = index % 2 === 0 ? "left" : "right";
      const dataFormatada = evento.dataObj
        ? evento.dataObj.toLocaleDateString("pt-BR", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
          })
        : "Data inválida";

      const vinculoHTML = evento.atoProcessualId
        ? `<button class="action-icon icon-link" title="Ir para o Ato Processual vinculado" data-action="navigate-to-ato" data-ato-id="${escaparTexto(evento.atoProcessualId)}"><svg viewBox="0 0 24 24"><path d="M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z"></path></svg></button>`
        : "";

      const anexoHTML = evento.anexoURL
        ? `<div class="timeline-event-footer"><a ${hrefDoAnexo(evento.anexoURL)} target="_blank" class="anexo-link" title="Abrir anexo: ${escaparTexto(evento.anexoNome)}"><svg viewBox="0 0 24 24"><path d="M16.5 6v11.5c0 2.21-1.79 4-4 4s-4-1.79-4-4V5c0-1.38 1.12-2.5 2.5-2.5s2.5 1.12 2.5 2.5v10.5c0 .55-.45 1-1 1s-1-.45-1-1V6H10v9.5c0 1.38 1.12 2.5 2.5 2.5s2.5-1.12 2.5-2.5V5c0-2.21-1.79-4-4-4S7 2.79 7 5v11.5c0 3.04 2.46 5.5 5.5 5.5s5.5-2.46 5.5-5.5V6h-1.5z"/></svg><span>${escaparTexto(evento.anexoNome)}</span></a></div>`
        : "";

      return `<div class="timeline-event timeline-${position}"><div class="timeline-event-content">
                  <div class="timeline-event-header">
                    <div class="timeline-title-container">
                      <h4>${escaparTexto(evento.titulo)}</h4>
                      ${vinculoHTML}
                    </div>
                    <span class="timeline-event-tipo">${escaparTexto(evento.tipo)}</span>
                  </div>
                  <div class="timeline-event-data">${dataFormatada}</div>
                  <p class="timeline-event-descricao">${escaparTexto(evento.descricao)}</p>
                  ${anexoHTML}
                  <div class="timeline-actions">
                    <button class="action-icon icon-edit" title="Editar Evento" data-action="edit-evento" data-evento-id="${escaparTexto(evento.id)}"><svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button>
                    <button class="action-icon icon-delete" title="Excluir Evento" data-action="delete-evento" data-evento-id="${escaparTexto(evento.id)}"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button>
                  </div>
                </div></div>`;
    })
    .join("");
}
function renderEventoModal(evento = null) {
  const isEditing = evento !== null;
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );

  const geraEncaminhamentos =
    isEditing && evento.atoProcessualId ? "checked" : "";

  const dataEventoObj = isEditing ? getSafeDate(evento.data) : null;
  const dataFormatada = dataEventoObj
    ? dataEventoObj.toISOString().split("T")[0]
    : "";

  const anexoDisplayHTML = evento?.anexoURL
    ? `<div class="current-anexo-display" id="current-anexo-display" data-conta-como-campo><span>${escaparTexto(evento.anexoNome)}</span><button class="action-icon icon-delete" data-action="remove-anexo" title="Remover anexo"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button></div>`
    : "";

  const fileUploadHTML = `
      <div class="form-group anexo-upload-container">
        <label>Anexar (Opcional)</label>
        <div class="file-upload-wrapper">
          <input type="file" id="evento-anexo-input" class="file-input-hidden">
          <label for="evento-anexo-input" class="btn-secondary btn-file-upload">Escolher arquivo</label>
          <span id="file-name-display" class="file-name-display">Nenhum arquivo selecionado</span>
        </div>
        ${anexoDisplayHTML}
      </div>`;

  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content modal-large"><h3>${
    isEditing ? "Editar" : "Adicionar"
  } Evento</h3><div class="form-group"><label for="evento-titulo">Título</label><input type="text" id="evento-titulo" class="form-input" value="${
    escaparTexto(evento?.titulo || "")
  }"></div><div style="display:flex;gap:16px;"><div class="form-group" style="flex-grow:1;"><label for="evento-data">Data</label><input type="date" id="evento-data" class="form-input" value="${dataFormatada}"></div><div class="form-group" style="flex-grow:1;"><label for="evento-tipo">Tipo</label><input type="text" class="form-input" id="evento-tipo" value="${
    escaparTexto(evento?.tipo || "")
  }" placeholder="Ex: Audiência, Decisão..."></div></div><div class="form-group"><label for="evento-descricao">Descrição</label><textarea id="evento-descricao" class="form-input" rows="5">${
    escaparTexto(evento?.descricao || "")
  }</textarea></div>
    
    <div class="form-group form-group-checkbox">
      <input type="checkbox" id="evento-gera-encaminhamentos" ${geraEncaminhamentos}>
      <label for="evento-gera-encaminhamentos">Este evento gera encaminhamentos</label>
    </div>
    
    ${fileUploadHTML}
    
    <div id="error-message"></div>
    <div class="form-buttons"><button data-action="save-evento" data-evento-id="${
      escaparTexto(evento?.id) || ""
    }" class="btn-primary">Salvar</button><button data-janela="fechar" class="btn-secondary">Cancelar</button></div></div>`;
  exibirJanela(modalOverlay);

  const fileInput = document.getElementById("evento-anexo-input");
  const fileNameDisplay = document.getElementById("file-name-display");
  if (fileInput && fileNameDisplay) {
    fileInput.addEventListener("change", () => {
      if (fileInput.files.length > 0) {
        fileNameDisplay.textContent = fileInput.files[0].name;
      } else {
        fileNameDisplay.textContent = "Nenhum arquivo selecionado";
      }
    });
  }
}
async function handleSaveEvento(eventoId = null) {
  const errorMsg = document.getElementById("error-message");
  errorMsg.textContent = "";
  const saveBtn = document.querySelector('[data-action="save-evento"]');
  saveBtn.disabled = true;
  saveBtn.textContent = "Salvando...";

  const titulo = document.getElementById("evento-titulo").value.trim();
  const dataInput = document.getElementById("evento-data").value;
  const tipo = document.getElementById("evento-tipo").value.trim();
  const descricao = document.getElementById("evento-descricao").value.trim();
  const geraEncaminhamentos = document.getElementById(
    "evento-gera-encaminhamentos"
  ).checked;

  if (!titulo || !dataInput || !tipo || !descricao) {
    errorMsg.textContent = "Título, Data, Tipo e Descrição são obrigatórios.";
    saveBtn.disabled = false;
    saveBtn.textContent = "Salvar";
    return;
  }

  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  if (!demanda) {
    errorMsg.textContent = "Demanda não encontrada. Recarregue a página.";
    saveBtn.disabled = false;
    saveBtn.textContent = "Salvar";
    return;
  }

  let eventos = [...(demanda.eventos || [])];
  let atos = [...(demanda.atosDeAudiencia || [])];
  const eventoExistente = eventoId
    ? eventos.find((e) => e.id === eventoId)
    : null;
  const tinhaAtoVinculado = eventoExistente?.atoProcessualId;

  const fileInput = document.getElementById("evento-anexo-input");
  const file = fileInput.files[0];
  const anexoDisplay = document.getElementById("current-anexo-display");
  const anexoAntigoURL = eventoExistente?.anexoURL || null;
  const anexoFoiRemovido = anexoAntigoURL && !anexoDisplay;

  // Pergunta antes de mexer em qualquer arquivo.
  if (
    !geraEncaminhamentos &&
    tinhaAtoVinculado &&
    !confirm(
      "Desmarcar esta opção excluirá o Ato Processual correspondente e todos os seus encaminhamentos na outra aba. Deseja continuar?"
    )
  ) {
    document.getElementById("evento-gera-encaminhamentos").checked = true;
    saveBtn.disabled = false;
    saveBtn.textContent = "Salvar";
    return;
  }

  // O anexo antigo só é apagado depois de o evento ser gravado sem ele.
  let anexoURL = anexoAntigoURL;
  let anexoNome = eventoExistente?.anexoNome || null;
  let caminhoDoNovoAnexo = null;

  if (file) {
    travarJanela(saveBtn, true);
    try {
      // Endereço único: com o mesmo nome, o arquivo novo substituiria o antigo.
      const caminho = `demandas/${demanda.id}/eventos/${
        eventoId || `_${Math.random().toString(36).substr(2, 9)}`
      }/${Date.now()}-${file.name}`;
      const anexoRef = storage.ref(caminho);
      await anexoRef.put(file);
      caminhoDoNovoAnexo = caminho;
      anexoURL = await anexoRef.getDownloadURL();
      anexoNome = file.name;
    } catch (error) {
      console.error("Erro ao enviar o anexo do evento:", error);
      await apagarAnexoNaoUsado(caminhoDoNovoAnexo);
      errorMsg.textContent =
        mensagemDeFalha(error, "Não foi possível enviar o arquivo. Nada foi alterado. Tente novamente.");
      saveBtn.disabled = false;
      saveBtn.textContent = "Salvar";
      return;
    } finally {
      travarJanela(saveBtn, false);
    }
  } else if (anexoFoiRemovido) {
    anexoURL = null;
    anexoNome = null;
  }

  try {
    const dataFinalEvento = {
      id: eventoId || `_${Math.random().toString(36).substr(2, 9)}`,
      titulo: titulo,
      data: firebase.firestore.Timestamp.fromDate(
        new Date(dataInput + "T00:00:00")
      ),
      tipo: tipo,
      descricao: descricao,
      anexoURL: anexoURL,
      anexoNome: anexoNome,
      atoProcessualId: eventoExistente?.atoProcessualId || null,
    };

    if (geraEncaminhamentos && !tinhaAtoVinculado) {
      const novoAto = {
        id: `_${Math.random().toString(36).substr(2, 9)}`,
        tipo: tipo,
        processoNumero: "",
        data: dataFinalEvento.data,
        hora: "",
        descricao: "",
        encaminhamentos: [],
        historicoEventId: dataFinalEvento.id,
      };
      atos.push(novoAto);
      dataFinalEvento.atoProcessualId = novoAto.id;
    } else if (!geraEncaminhamentos && tinhaAtoVinculado) {
      atos = atos.filter((a) => a.id !== tinhaAtoVinculado);
      dataFinalEvento.atoProcessualId = null;
    }

    if (eventoId) {
      eventos = eventos.map((e) => (e.id === eventoId ? dataFinalEvento : e));
    } else {
      eventos.push(dataFinalEvento);
    }

    await db.collection("demandasEstruturais").doc(demanda.id).update({
      eventos: eventos,
      atosDeAudiencia: atos,
    });

  } catch (error) {
    console.error("Erro ao salvar evento:", error);
    await apagarAnexoNaoUsado(caminhoDoNovoAnexo);
    errorMsg.textContent = mensagemDeFalha(error, "Ocorreu um erro ao salvar.");
    saveBtn.disabled = false;
    saveBtn.textContent = "Salvar";
    return;
  }

  // Daqui em diante o evento está gravado: o anexo novo não pode ser apagado.
  showToast(`Evento ${eventoId ? "atualizado" : "salvo"}!`);
  errorMsg.closest(".modal-overlay")?.remove();

  if (anexoAntigoURL && anexoURL !== anexoAntigoURL) {
    try {
      await apagarArquivo(anexoAntigoURL);
    } catch (error) {
      console.error("Erro ao apagar o anexo antigo do evento:", error);
      showToast(
        "O evento foi salvo, mas o arquivo antigo não pôde ser apagado do armazenamento.",
        "warning"
      );
    }
  }
}

/** Apaga o arquivo enviado que nenhum evento chegou a usar. */
async function apagarAnexoNaoUsado(caminho) {
  if (!caminho) return;
  try {
    await apagarArquivo(caminho);
  } catch (error) {
    console.error("Erro ao apagar o anexo não usado:", error);
  }
}
async function handleDeleteEvento(eventoId) {
  if (
    !confirm(
      "Excluir este evento? Se ele tiver encaminhamentos vinculados, eles também serão excluídos."
    )
  )
    return;

  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const eventoParaExcluir = (demanda.eventos || []).find(
    (e) => e.id === eventoId
  );

  if (!eventoParaExcluir) {
    showToast("Evento não encontrado.", "error");
    return;
  }

  if (eventoParaExcluir.anexoURL) {
    try {
      await apagarArquivo(eventoParaExcluir.anexoURL);
    } catch (error) {
      console.error("Erro ao excluir o anexo do evento:", error);
      showToast(
        mensagemDeFalha(error, "Não foi possível excluir o anexo. O evento não foi excluído. Verifique a internet e tente de novo."),
        "error"
      );
      return;
    }
  }

  const eventosAtualizados = (demanda.eventos || []).filter(
    (e) => e.id !== eventoId
  );
  let atosAtualizados = [...(demanda.atosDeAudiencia || [])];

  if (eventoParaExcluir.atoProcessualId) {
    atosAtualizados = atosAtualizados.filter(
      (a) => a.id !== eventoParaExcluir.atoProcessualId
    );
  }

  db.collection("demandasEstruturais")
    .doc(demanda.id)
    .update({
      eventos: eventosAtualizados,
      atosDeAudiencia: atosAtualizados,
    })
    .then(() => showToast("Evento excluído com sucesso."))
    .catch((error) => showToast(mensagemDeFalha(error, "Erro ao excluir o evento."), "error"));
}

function renderAtosTimeline(atos) {
  const container = document.getElementById("atos-timeline-container");
  if (!container) return;

  const sortedAtos = (atos || [])
    .map((ato) => ({ ...ato, dataObj: getSafeDate(ato.data) }))
    .sort((a, b) => (b.dataObj || 0) - (a.dataObj || 0));

  if (sortedAtos.length === 0) {
    container.innerHTML = `<p class="empty-list-message">Nenhum ato processual cadastrado.</p>`;
    return;
  }
  const isEditing = activeDemandaState.isEditingEncaminhamentos;
  container.innerHTML = sortedAtos
    .map((ato, index) => {
      const position = index % 2 === 0 ? "left" : "right";
      const dataFormatada = ato.dataObj
        ? ato.dataObj.toLocaleDateString("pt-BR")
        : "Data inválida";

      return `<div class="timeline-event timeline-${position}"><div id="${
        escaparTexto(ato.id)
      }" class="timeline-event-content ${
        isEditing ? "edit-mode" : ""
      }"><div class="audiencia-card-header"><h4>${
        escaparTexto(ato.tipo) || "Ato Processual"
      }</h4><div class="timeline-actions"><button class="action-icon icon-edit" title="Editar Ato" data-action="edit-ato" data-ato-id="${
        escaparTexto(ato.id)
      }"><svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button><button class="action-icon icon-delete" title="Excluir Ato" data-action="delete-ato" data-ato-id="${
        escaparTexto(ato.id)
      }"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button></div></div><div class="audiencia-card-info"><span><strong>Processo:</strong> ${
        escaparTexto(ato.processoNumero)
      }</span><span><strong>Data:</strong> ${dataFormatada}</span><span><strong>Hora:</strong> ${
        escaparTexto(ato.hora)
      }</span></div><div class="encaminhamentos-header"><h5>Encaminhamentos</h5><button class="action-icon" data-action="add-encaminhamento" data-ato-id="${
        escaparTexto(ato.id)
      }" title="Adicionar Encaminhamento"><svg viewBox="0 0 24 24" fill="#4CAF50"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg></button></div><div id="encaminhamentos-list-${
        escaparTexto(ato.id)
      }"></div></div></div>`;
    })
    .join("");
  sortedAtos.forEach((ato) =>
    renderEncaminhamentosList(ato.id, ato.encaminhamentos || [])
  );
}

function renderEncaminhamentosList(atoId, encaminhamentos) {
  const container = document.getElementById(`encaminhamentos-list-${atoId}`);
  if (!container) return;
  if (encaminhamentos.length === 0) {
    container.innerHTML = `<p style="font-size:14px; text-align:center; padding:10px;">Nenhum encaminhamento.</p>`;
    return;
  }
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const isEditing = activeDemandaState.isEditingEncaminhamentos;

  // CORREÇÃO: Cria as colunas de cabeçalho condicionalmente
  const commentHeaderHTML = isEditing
    ? `<th class="comment-cell-header"></th>`
    : "";
  const headerActionsCell = isEditing
    ? `<th class="actions-cell">Ações</th>`
    : "";

  const tableRows = encaminhamentos
    .map((enc) => {
      const responsaveisDisplay = getNomesDosResponsaveis(demanda, enc);

      // CORREÇÃO: Cria a célula de comentário condicionalmente
      const commentCellHTML = isEditing
        ? `<td class="comment-cell">
                <button class="action-icon icon-comment" title="Adicionar/Editar Comentário" data-action="add-comment-encaminhamento" data-ato-id="${escaparTexto(atoId)}" data-enc-id="${escaparTexto(enc.id)}">
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H6l-2 2V4h16v12z"/></svg>
                </button>
            </td>`
        : "";

      const actionsCell = isEditing
        ? `<td class="actions-cell">
                    <button class="action-icon icon-edit" title="Editar" data-action="edit-encaminhamento" data-ato-id="${escaparTexto(atoId)}" data-enc-id="${escaparTexto(enc.id)}"><svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button>
                    <button class="action-icon icon-delete" title="Excluir" data-action="delete-encaminhamento" data-ato-id="${escaparTexto(atoId)}" data-enc-id="${escaparTexto(enc.id)}"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button>
                  </td>`
        : "";

      const comentarioHTML = enc.comentarioCumprimento
        ? `<div class="encaminhamento-comentario">${escaparTexto(enc.comentarioCumprimento).replace(
            /\n/g,
            "<br>"
          )}</div>`
        : "";

      return `<tr class="${
        enc.status === "cumprido" ? "encaminhamento-cumprido" : ""
      }">
                      <td style="width: 40px;"><input type="checkbox" class="status-checkbox" data-action="toggle-encaminhamento-status" data-ato-id="${escaparTexto(atoId)}" data-enc-id="${
        escaparTexto(enc.id)
      }" ${enc.status === "cumprido" ? "checked" : ""}></td>
                      ${commentCellHTML}
                      <td><strong>${escaparTexto(responsaveisDisplay)}</strong><br><span style="font-size:13px; color:#555;">${
        escaparTexto(enc.descricao)
      }</span>${comentarioHTML}</td>
                      <td>${montarPrazoHTML(enc)}</td>
                      ${actionsCell}
                    </tr>`;
    })
    .join("");

  container.innerHTML = `<table class="encaminhamentos-table">
                            <thead>
                              <tr>
                                <th style="width:40px;">Status</th>
                                ${commentHeaderHTML}
                                <th>Descrição</th>
                                <th>Prazo</th>
                                ${headerActionsCell}
                              </tr>
                            </thead>
                            <tbody>${tableRows}</tbody>
                          </table>`;
}

function renderAtoModal(ato = null) {
  const isEditing = ato !== null;
  const dataAtoObj = isEditing ? getSafeDate(ato.data) : null;
  const dataFormatada = dataAtoObj
    ? dataAtoObj.toISOString().split("T")[0]
    : "";

  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content modal-large"><h3>${
    isEditing ? "Editar" : "Adicionar"
  } Ato Processual</h3>
      <div style="display:flex;gap:16px;">
          <div class="form-group" style="flex:2;">
              <label for="ato-tipo">Tipo de Ato</label>
              <input type="text" id="ato-tipo" value="${
                escaparTexto(ato?.tipo || "")
              }" placeholder="Ex: Audiência, Reunião, Decisão">
          </div>
          <div class="form-group" style="flex:3;">
              <label for="ato-processo">Nº do Processo</label>
              <input type="text" id="ato-processo" value="${
                escaparTexto(ato?.processoNumero || "")
              }">
          </div>
      </div>
      <div style="display:flex;gap:16px;">
          <div class="form-group" style="flex:1;">
              <label for="ato-data">Data</label>
              <input type="date" id="ato-data" value="${dataFormatada}">
          </div>
          <div class="form-group" style="flex:1;">
              <label for="ato-hora">Hora</label>
              <input type="time" id="ato-hora" value="${escaparTexto(ato?.hora) || ""}">
          </div>
      </div>
      <div class="form-group">
          <label for="ato-descricao">Descrição (Opcional)</label>
          <textarea id="ato-descricao" rows="3">${
            escaparTexto(ato?.descricao || "")
          }</textarea>
      </div>
      <div id="error-message"></div>
      <div class="form-buttons">
          <button data-action="save-ato" data-ato-id="${
            escaparTexto(ato?.id) || ""
          }" class="btn-primary">Salvar</button>
          <button data-janela="fechar" class="btn-secondary">Cancelar</button>
      </div>
    </div>`;
  exibirJanela(modalOverlay);

  const processoInput = document.getElementById("ato-processo");
  if (processoInput) {
    processoInput.addEventListener("input", (e) => {
      maskProcesso(e.target);
    });
  }
}

async function handleSaveAto(atoId = null) {
  const tipo = document.getElementById("ato-tipo").value.trim();
  const processoNumero = document.getElementById("ato-processo").value.trim();
  const dataInput = document.getElementById("ato-data").value;
  const hora = document.getElementById("ato-hora").value.trim();
  const descricao = document.getElementById("ato-descricao").value.trim();
  if (!tipo || !processoNumero || !dataInput || !hora) {
    document.getElementById("error-message").textContent =
      "Tipo, Processo, Data e Hora são obrigatórios.";
    return;
  }
  const data = firebase.firestore.Timestamp.fromDate(
    new Date(dataInput + "T00:00:00")
  );
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  let atos = demanda.atosDeAudiencia || [];
  if (atoId) {
    atos = atos.map((a) =>
      a.id === atoId ? { ...a, tipo, processoNumero, data, hora, descricao } : a
    );
  } else {
    const novoAto = {
      id: `_${Math.random().toString(36).substr(2, 9)}`,
      tipo,
      processoNumero,
      data,
      hora,
      descricao,
      encaminhamentos: [],
    };
    atos.push(novoAto);
  }
  try {
    await db
      .collection("demandasEstruturais")
      .doc(demanda.id)
      .update({ atosDeAudiencia: atos });
    showToast(`Ato ${atoId ? "atualizado" : "salvo"}!`);
    document.body.removeChild(document.querySelector(".modal-overlay"));
  } catch (e) {
    document.getElementById("error-message").textContent = mensagemDeFalha(e, "Erro ao salvar.");
  }
}

async function handleDeleteAto(atoId) {
  if (!confirm("Excluir este ato e todos os seus encaminhamentos?")) return;
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const atosAtualizados = (demanda.atosDeAudiencia || []).filter(
    (a) => a.id !== atoId
  );
  try {
    await db
      .collection("demandasEstruturais")
      .doc(demanda.id)
      .update({ atosDeAudiencia: atosAtualizados });
    showToast("Ato excluído!");
  } catch (e) {
    showToast(mensagemDeFalha(e, "Erro."), "error");
  }
}

function renderEncaminhamentoModal(atoId, encaminhamento = null) {
  const isEditing = encaminhamento !== null;
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );

  let selectedIds = [];
  if (isEditing) {
    if (Array.isArray(encaminhamento.entidadeIds)) {
      selectedIds = encaminhamento.entidadeIds;
    } else if (encaminhamento.entidadeId) {
      selectedIds = [encaminhamento.entidadeId];
    }
  }
  // O ator excluído só aparece se já for responsável por este encaminhamento.
  const todosAtores = demanda.atores || [];
  const atoresOptions = todosAtores
    .filter((ator) => !ator.exclusao || selectedIds.includes(ator.id))
    .map((ator) => {
      const isSelected = selectedIds.includes(ator.id);
      return `<option value="${escaparTexto(ator.id)}" ${isSelected ? "selected" : ""}>${
        escaparTexto(getNomeDoAtor(ator, todosAtores))
      }</option>`;
    })
    .join("");

  let eixosDropdownHTML = "";
  const eixosDaDemanda = demanda.eixos || [];
  if (eixosDaDemanda.length > 0) {
    const eixosOptions = eixosDaDemanda
      .map((eixo) => {
        const isSelected = isEditing && encaminhamento.eixoId === eixo.id;
        return `<option value="${escaparTexto(eixo.id)}" ${isSelected ? "selected" : ""}>${
          escaparTexto(eixo.nome)
        }</option>`;
      })
      .join("");

    eixosDropdownHTML = `
        <div class="form-group">
          <label for="enc-eixo">Eixo (Opcional)</label>
          <select id="enc-eixo" class="form-input">
            <option value="">-- Nenhum --</option>
            ${eixosOptions}
          </select>
        </div>`;
  }

  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content"><h3>${
    isEditing ? "Editar" : "Adicionar"
  } Encaminhamento</h3>
    <div class="form-group"><label for="enc-entidade">Entidade(s) Responsável(is) (segure Ctrl/Cmd para selecionar várias)</label><select id="enc-entidade" multiple class="form-input">
    ${atoresOptions}
    </select></div>
    <div class="form-group"><label for="enc-pessoa">Pessoa (Opcional)</label><input type="text" id="enc-pessoa" class="form-input" value="${
      escaparTexto(encaminhamento?.pessoa || "")
    }"></div>
    <div class="form-group"><label for="enc-prazo">Prazo</label><input type="text" id="enc-prazo" class="form-input" value="${
      escaparTexto(encaminhamento?.prazo || "")
    }" placeholder="Ex.: 30 dias após a intimação"></div>
    <div class="form-group"><label for="enc-data-limite">Data-limite</label><input type="date" id="enc-data-limite" class="form-input" value="${
      escaparTexto(encaminhamento?.dataLimite || "")
    }"></div>
    <p style="margin-bottom: 16px; font-size: 14px; color: #555;">Preencha o prazo, a data-limite ou ambos. Só a data-limite gera alerta de vencimento.</p>
    <div class="form-group"><label for="enc-descricao">Descrição</label><textarea id="enc-descricao" class="form-input" rows="4">${
      escaparTexto(encaminhamento?.descricao || "")
    }</textarea></div>
    
    ${eixosDropdownHTML}
  
    <div id="error-message"></div>
    <div class="form-buttons">
      <button data-action="save-encaminhamento" data-ato-id="${escaparTexto(atoId)}" data-enc-id="${
    escaparTexto(encaminhamento?.id) || ""
  }" class="btn-primary">Salvar</button>
      <button data-janela="fechar" class="btn-secondary">Cancelar</button>
    </div></div>`;
  exibirJanela(modalOverlay);
}

async function handleSaveEncaminhamento(atoId, encId = null) {
  const selectedOptions =
    document.getElementById("enc-entidade").selectedOptions;
  const entidadeIds = Array.from(selectedOptions).map((option) => option.value);
  const pessoa = document.getElementById("enc-pessoa").value.trim();
  const prazo = document.getElementById("enc-prazo").value.trim();
  const campoDataLimite = document.getElementById("enc-data-limite");
  const dataLimite = campoDataLimite.value || null;
  const descricao = document.getElementById("enc-descricao").value.trim();

  const eixoSelect = document.getElementById("enc-eixo");
  const eixoId = eixoSelect ? eixoSelect.value : null;

  // Data digitada pela metade, que o navegador lê como vazia.
  if (campoDataLimite.validity.badInput) {
    document.getElementById("error-message").textContent =
      "Data-limite inválida.";
    return;
  }
  if (entidadeIds.length === 0 || (!prazo && !dataLimite) || !descricao) {
    document.getElementById("error-message").textContent =
      "Selecione ao menos uma Entidade, e preencha a Descrição e o Prazo ou a Data-limite.";
    return;
  }

  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const atos = demanda.atosDeAudiencia || [];
  const atoIndex = atos.findIndex((a) => a.id === atoId);
  if (atoIndex === -1) return;

  let encaminhamentos = atos[atoIndex].encaminhamentos || [];
  if (encId) {
    encaminhamentos = encaminhamentos.map((enc) => {
      if (enc.id === encId) {
        const updatedEnc = {
          ...enc,
          entidadeIds,
          pessoa,
          prazo,
          dataLimite,
          descricao,
          eixoId: eixoId || null,
        };
        delete updatedEnc.entidadeId;
        return updatedEnc;
      }
      return enc;
    });
  } else {
    const novoEnc = {
      id: `_${Math.random().toString(36).substr(2, 9)}`,
      entidadeIds,
      pessoa,
      prazo,
      dataLimite,
      descricao,
      status: "pendente",
      eixoId: eixoId || null,
      comentarioCumprimento: "",
    };
    encaminhamentos.push(novoEnc);
  }

  atos[atoIndex].encaminhamentos = encaminhamentos;
  try {
    await db
      .collection("demandasEstruturais")
      .doc(demanda.id)
      .update({ atosDeAudiencia: atos });
    showToast(`Encaminhamento ${encId ? "atualizado" : "salvo"}!`);
    document.body.removeChild(document.querySelector(".modal-overlay"));
  } catch (e) {
    document.getElementById("error-message").textContent = mensagemDeFalha(e, "Erro ao salvar.");
  }
}

async function handleDeleteEncaminhamento(atoId, encId) {
  if (!confirm("Excluir este encaminhamento?")) return;
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const atos = demanda.atosDeAudiencia || [];
  const atoIndex = atos.findIndex((a) => a.id === atoId);
  if (atoIndex === -1) return;
  atos[atoIndex].encaminhamentos = (
    atos[atoIndex].encaminhamentos || []
  ).filter((enc) => enc.id !== encId);
  try {
    await db
      .collection("demandasEstruturais")
      .doc(demanda.id)
      .update({ atosDeAudiencia: atos });
    showToast("Encaminhamento excluído!");
  } catch (e) {
    showToast(mensagemDeFalha(e, "Erro."), "error");
  }
}

async function handleToggleEncaminhamentoStatus(atoId, encId) {
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const atos = demanda.atosDeAudiencia || [];
  const atoIndex = atos.findIndex((a) => a.id === atoId);
  if (atoIndex === -1) return;
  atos[atoIndex].encaminhamentos = (atos[atoIndex].encaminhamentos || []).map(
    (enc) => {
      if (enc.id === encId) {
        return {
          ...enc,
          status: enc.status === "pendente" ? "cumprido" : "pendente",
        };
      }
      return enc;
    }
  );
  try {
    await db
      .collection("demandasEstruturais")
      .doc(demanda.id)
      .update({ atosDeAudiencia: atos });
  } catch (e) {
    showToast(mensagemDeFalha(e, "Erro ao atualizar status."), "error");
  }
}

// ==================================================================
// NOVAS FUNÇÕES PARA COMENTÁRIOS
// ==================================================================
function renderComentarioModal(atoId, encId) {
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const ato = demanda.atosDeAudiencia.find((a) => a.id === atoId);
  const encaminhamento = ato.encaminhamentos.find((e) => e.id === encId);
  const currentComment = encaminhamento.comentarioCumprimento || "";

  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `
        <div class="modal-content">
          <h3>Comentário sobre o Cumprimento</h3>
          <div class="form-group">
            <label for="comentario-textarea">Adicione informações sobre o cumprimento desta diligência:</label>
            <textarea id="comentario-textarea" class="form-input" rows="6">${escaparTexto(currentComment)}</textarea>
          </div>
          <div id="error-message"></div>
          <div class="form-buttons">
            <button data-action="save-comment-encaminhamento" data-ato-id="${escaparTexto(atoId)}" data-enc-id="${escaparTexto(encId)}" class="btn-primary">Salvar</button>
            <button data-janela="fechar" class="btn-secondary">Cancelar</button>
          </div>
        </div>
      `;
  exibirJanela(modalOverlay);
  document.getElementById("comentario-textarea").focus();
}

async function handleSaveComentario(atoId, encId) {
  const comentario = document
    .getElementById("comentario-textarea")
    .value.trim();
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const atos = [...demanda.atosDeAudiencia];
  const atoIndex = atos.findIndex((a) => a.id === atoId);
  if (atoIndex === -1) return showToast("Erro: Ato não encontrado.", "error");

  const encIndex = atos[atoIndex].encaminhamentos.findIndex(
    (e) => e.id === encId
  );
  if (encIndex === -1)
    return showToast("Erro: Encaminhamento não encontrado.", "error");

  atos[atoIndex].encaminhamentos[encIndex].comentarioCumprimento = comentario;

  try {
    await db
      .collection("demandasEstruturais")
      .doc(demanda.id)
      .update({ atosDeAudiencia: atos });
    showToast("Comentário salvo com sucesso!");
    document.body.removeChild(document.querySelector(".modal-overlay"));
  } catch (e) {
    document.getElementById("error-message").textContent =
      mensagemDeFalha(e, "Erro ao salvar o comentário.");
    console.error("Erro ao salvar comentário:", e);
  }
}

// ==================================================================
// HANDLER DE AÇÕES GERAL (ATUALIZADO)
// ==================================================================
function handlePageActions(event) {
  const target = event.target.closest("[data-action]");
  if (!target) return;

  const action = target.dataset.action;

  if (
    action !== "view-details" &&
    action !== "navigate-to-ato"
  ) {
    event.preventDefault();
  }

  const stopPropagationActions = [
    "delete-demanda",
    "delete-eixo",
    "delete-ator",
    "move-ator",
    "edit-ator",
    "save-ator",
    "delete-ator",
    "marcar-ator-excluido",
    "reincluir-ator",
    "apagar-ator",
    "edit-evento",
    "save-evento",
    "delete-evento",
    "remove-anexo",
    "edit-ato",
    "save-ato",
    "delete-ato",
    "add-encaminhamento",
    "edit-encaminhamento",
    "save-encaminhamento",
    "delete-encaminhamento",
    "toggle-encaminhamento-status",
    "add-comment-encaminhamento",
    "save-comment-encaminhamento",
  ];

  if (stopPropagationActions.includes(action)) {
    event.stopPropagation();
  }

  switch (action) {
    case "select-tab":
      activeDemandaState.activeTab = target.dataset.tabId;
      renderDemandaEstruturalDetailPage(
        activeDemandaState.demandaId,
        activeDemandaState.devedorId
      );
      break;
    case "add-demanda-modal":
      renderCadastroModal();
      break;
    case "save-demanda":
      handleSaveDemanda();
      break;
    case "delete-demanda":
      handleDeleteDemanda(target.dataset.id);
      break;
    case "toggle-edit-demandas":
      activeDemandaState.isEditingDemandas =
        !activeDemandaState.isEditingDemandas;
      renderDemandasList();
      break;
    case "view-details":
      navigateTo("demandaEstruturalDetail", {
        id: target.dataset.id,
        devedorId: target.dataset.devedorId,
      });
      break;
    case "add-eixo":
      renderEixoModal();
      break;
    case "save-eixo":
      handleSaveEixo();
      break;
    case "toggle-edit-eixos":
      activeDemandaState.isEditingEixos = !activeDemandaState.isEditingEixos;
      renderActiveTabContent();
      break;
    case "select-eixo":
      if (activeDemandaState.isEditingEixos) return;
      activeDemandaState.activeEixoId = target.dataset.eixoId;
      renderActiveTabContent();
      break;
    case "delete-eixo":
      handleDeleteEixo(target.dataset.eixoId, target.dataset.eixoNome);
      break;
    case "edit-descricao-geral": {
      const d = demandasCache.find(
        (d) => d.id === activeDemandaState.demandaId
      );
      renderDescricaoModal(
        "Editar Descrição Geral",
        d.descricaoGeral || "",
        handleSaveDescricaoGeral
      );
      break;
    }
    case "edit-descricao-eixo": {
      const d = demandasCache.find(
        (d) => d.id === activeDemandaState.demandaId
      );
      const e = d.eixos.find((e) => e.id === activeDemandaState.activeEixoId);
      renderDescricaoModal(
        "Editar Descrição do Eixo",
        e.descricao || "",
        handleSaveDescricaoEixo
      );
      break;
    }
    case "add-ator":
      renderAtorModal();
      break;
    case "edit-ator": {
      const d = demandasCache.find(
        (d) => d.id === activeDemandaState.demandaId
      );
      const a = d.atores.find((a) => a.id === target.dataset.atorId);
      renderAtorModal(a);
      break;
    }
    case "save-ator":
      handleSaveAtor(target.dataset.atorId);
      break;
    case "delete-ator":
      handleDeleteAtor(target.dataset.atorId);
      break;
    case "marcar-ator-excluido":
      handleMarcarAtorExcluido(target.dataset.atorId);
      break;
    case "reincluir-ator":
      handleReincluirAtor(target.dataset.atorId);
      break;
    case "apagar-ator":
      handleApagarAtor(target.dataset.atorId);
      break;
    case "move-ator":
      handleMoveAtor(target.dataset.atorId, target.dataset.direction);
      break;
    case "toggle-edit-atores":
      activeDemandaState.isEditingAtores = !activeDemandaState.isEditingAtores;
      renderActiveTabContent();
      break;
    case "add-evento":
      renderEventoModal();
      break;
    case "edit-evento": {
      const d = demandasCache.find(
        (d) => d.id === activeDemandaState.demandaId
      );
      const e = d.eventos.find((e) => e.id === target.dataset.eventoId);
      renderEventoModal(e);
      break;
    }
    case "save-evento":
      handleSaveEvento(target.dataset.eventoId);
      break;
    case "delete-evento":
      handleDeleteEvento(target.dataset.eventoId);
      break;
    case "toggle-edit-eventos":
      activeDemandaState.isEditingEventos =
        !activeDemandaState.isEditingEventos;
      renderActiveTabContent();
      break;
    case "remove-anexo": {
      const anexoDisplay = document.getElementById("current-anexo-display");
      if (anexoDisplay) anexoDisplay.remove();
      break;
    }
    case "toggle-edit-encaminhamentos":
      activeDemandaState.isEditingEncaminhamentos =
        !activeDemandaState.isEditingEncaminhamentos;
      renderActiveTabContent();
      break;
    case "navigate-to-ato": {
      const atoId = target.dataset.atoId;
      activeDemandaState.activeTab = "encaminhamentos";
      renderDemandaEstruturalDetailPage(
        activeDemandaState.demandaId,
        activeDemandaState.devedorId
      );

      setTimeout(() => {
        const card = document.getElementById(atoId);
        if (card) {
          card.scrollIntoView({ behavior: "smooth", block: "center" });
          card.classList.add("highlight");
          setTimeout(() => card.classList.remove("highlight"), 2000);
        }
      }, 100);
      break;
    }
    case "add-ato":
      renderAtoModal();
      break;
    case "save-ato":
      handleSaveAto(target.dataset.atoId);
      break;
    case "edit-ato": {
      const d = demandasCache.find(
        (d) => d.id === activeDemandaState.demandaId
      );
      const a = d.atosDeAudiencia.find((a) => a.id === target.dataset.atoId);
      renderAtoModal(a);
      break;
    }
    case "delete-ato":
      handleDeleteAto(target.dataset.atoId);
      break;
    case "add-encaminhamento":
      renderEncaminhamentoModal(target.dataset.atoId);
      break;
    case "edit-encaminhamento": {
      const d = demandasCache.find(
        (d) => d.id === activeDemandaState.demandaId
      );
      const a = d.atosDeAudiencia.find((a) => a.id === target.dataset.atoId);
      const e = a.encaminhamentos.find(
        (enc) => enc.id === target.dataset.encId
      );
      renderEncaminhamentoModal(target.dataset.atoId, e);
      break;
    }
    case "save-encaminhamento":
      handleSaveEncaminhamento(target.dataset.atoId, target.dataset.encId);
      break;
    case "delete-encaminhamento":
      handleDeleteEncaminhamento(target.dataset.atoId, target.dataset.encId);
      break;
    case "toggle-encaminhamento-status":
      handleToggleEncaminhamentoStatus(
        target.dataset.atoId,
        target.dataset.encId
      );
      break;

    case "add-comment-encaminhamento": {
      renderComentarioModal(target.dataset.atoId, target.dataset.encId);
      break;
    }
    case "save-comment-encaminhamento": {
      handleSaveComentario(target.dataset.atoId, target.dataset.encId);
      break;
    }
  }
}
