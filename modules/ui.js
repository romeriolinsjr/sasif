// = a================================================================
// Módulo: ui.js
// Responsabilidade: Funções que manipulam a interface do usuário de forma genérica.
// ==================================================================

import { navigateTo } from "./navigation.js";
import * as state from "./state.js";
import { escaparTexto, getAvisoDeBackup } from "./utils.js";

// --- Referências aos Elementos DOM Principais ---
export const appContainer = document.getElementById("app-container");
export const loginContainer = document.getElementById("login-container");
export const userEmailSpan = document.getElementById("user-email");
export const logoutButton = document.getElementById("logout-button");
export const contentArea = document.getElementById("content-area");
export const pageTitle = document.getElementById("page-title");
export const mainNav = document.getElementById("main-nav");

/**
 * Exibe uma notificação "toast" na tela.
 * @param {string} message A mensagem a ser exibida.
 * @param {'success' | 'error' | 'info' | 'warning'} type O tipo de notificação.
 * @param {number|null} duration Duração em ms. Se for null, o toast fica fixo.
 */
export function showToast(message, type = "success", duration = 4000) {
  const container = document.getElementById("toast-container");
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;

  // Adiciona um botão de fechar para toasts persistentes
  if (duration === null) {
    const closeButton = document.createElement("button");
    closeButton.innerHTML = "×";
    closeButton.className = "toast-close-btn";
    closeButton.onclick = () => toast.remove();
    toast.appendChild(closeButton);
  }

  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add("show");
  }, 10);

  if (duration !== null) {
    setTimeout(() => {
      toast.classList.remove("show");
      // Remove por tempo, após o efeito de 0,3s do CSS. O fim do efeito
      // ("transitionend") nem sempre é avisado pelo navegador.
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }
}

/**
 * Renderiza a barra de navegação lateral (sidebar) e marca a página ativa.
 * @param {string} activePage O ID da página atualmente ativa.
 */
export function renderSidebar(activePage) {
  const pages = [
    {
      id: "dashboard",
      name: "Dashboard",
      icon: "M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z",
    },
    {
      id: "grandesDevedores",
      name: "Grandes Devedores",
      icon: "M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z",
    },
    // AQUI ESTÁ A ADIÇÃO:
    {
      id: "investigacaoFiscal",
      name: "Investigação Fiscal",
      icon: "M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z",
    },
    {
      id: "demandasEstruturais",
      name: "Demandas Estruturais",
      icon: "M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z",
    },
    {
      id: "diligencias",
      name: "Tarefas do Mês",
      icon: "M19 3h-1V1h-2v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H5V8h14v11zM7 10h5v5H7v-5z",
    },
    {
      id: "relatorios",
      name: "Relatórios",
      icon: "M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-5 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z",
    },
    {
      id: "configuracoes",
      name: "Configurações",
      icon: "M19.43 12.98c.04-.32.07-.64.07-.98s-.03-.66-.07-.98l2.11-1.65c.19-.15.24-.42.12-.64l-2-3.46c-.12-.22-.39-.3-.61-.22l-2.49 1c-.52-.4-1.08-.73-1.69-.98l-.38-2.65C14.46 2.18 14.25 2 14 2h-4c-.25 0-.46.18-.49.42l-.38 2.65c-.61-.25-1.17-.59-1.69-.98l-2.49-1c-.23-.09-.49 0-.61.22l-2 3.46c-.13.22-.07.49.12.64l2.11 1.65c-.04.32-.07.65-.07.98s.03.66.07.98l-2.11 1.65c-.19-.15-.24-.42.12.64l2 3.46c.12.22.39.3.61-.22l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.03.24.24.42.49.42h4c.25 0 .46-.18.49-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.23.09.49 0 .61.22l2 3.46c.12-.22.07-.49-.12-.64l-2.11-1.65zM12 15.5c-1.93 0-3.5-1.57-3.5-3.5s1.57-3.5 3.5-3.5 3.5 1.57 3.5 3.5-1.57 3.5-3.5 3.5z",
    },
  ];

  const menuHTML = pages
    .map(
      (page) =>
        `<li>
          <a href="#" class="nav-link ${
            page.id === activePage ? "active" : ""
          }" data-page="${page.id}">
            <svg class="sidebar-icon" viewBox="0 0 24 24"><path d="${
              page.icon
            }"/></svg>
            <span class="sidebar-text">${page.name}</span>
          </a>
        </li>`
    )
    .join("");

  // Só o administrador faz backup e tem acesso à data.
  const ehAdministrador =
    state.currentUserProfile?.perfil === "administrador";
  const backupInfoHTML = !ehAdministrador
    ? ""
    : `
    <div class="sidebar-info-container">
        <div class="sidebar-info-item">
            <span class="sidebar-info-label">Último Backup:</span>
            <span id="last-backup-status"></span>
        </div>
    </div>
  `;

  mainNav.innerHTML = `<ul>${menuHTML}</ul>${backupInfoHTML}`;

  updateLastBackupTime();
}
// ==================================================================
// JANELAS
// ==================================================================

/** Dados de cada janela aberta: como fechar e o conteúdo inicial dos campos. */
const janelas = new WeakMap();

function lerCampos(overlay) {
  const campos = overlay.querySelectorAll(
    "input, select, textarea, [data-conta-como-campo]"
  );
  return JSON.stringify(
    [...campos].map((campo) => {
      if (campo.type === "checkbox" || campo.type === "radio")
        return campo.checked;
      if (campo.multiple && campo.selectedOptions)
        return [...campo.selectedOptions].map((opcao) => opcao.value);
      // badInput: data ou número digitado pela metade, que o navegador lê como vazio.
      return [campo.value ?? null, Boolean(campo.validity?.badInput)];
    })
  );
}

/** Pergunta antes de descartar, se algum campo mudou desde a abertura. */
export function podeDescartar(overlay) {
  const inicial = janelas.get(overlay)?.inicial;
  return (
    inicial === undefined ||
    inicial === lerCampos(overlay) ||
    confirm("Há alterações não salvas. Deseja descartá-las?")
  );
}

/** Impede que a janela seja fechada durante um envio de arquivo. */
export function travarJanela(elemento, travada) {
  const overlay = elemento.closest(".modal-overlay");
  if (!overlay) return;
  overlay
    .querySelectorAll('[data-janela="fechar"]')
    .forEach((botao) => (botao.disabled = travada));
  janelas.get(overlay).travada = travada;
}

function fecharJanela(overlay) {
  const { travada, aoFechar } = janelas.get(overlay);
  if (travada) return;
  if (aoFechar) aoFechar();
  else if (podeDescartar(overlay)) overlay.remove();
}

/**
 * Abre uma janela, com o topo fixo e o "x". Toda janela deve ser aberta por aqui.
 * Um botão "Cancelar" só precisa do atributo data-janela="fechar".
 * @param {HTMLElement} overlay O elemento .modal-overlay, já com o conteúdo.
 * @param {object} [opcoes]
 * @param {boolean} [opcoes.soLeitura] Sem dados a preencher: o clique fora também fecha.
 * @param {Function} [opcoes.aoFechar] Substitui o fechamento comum, sem perguntar.
 */
export function exibirJanela(overlay, { soLeitura = false, aoFechar } = {}) {
  const conteudo = overlay.querySelector(".modal-content");
  let topo = conteudo.querySelector(".modal-header-actions");
  if (!topo) {
    topo = document.createElement("div");
    topo.className = "modal-header-actions";
    topo.appendChild(conteudo.querySelector("h3"));
    conteudo.prepend(topo);
  }
  const botao = document.createElement("button");
  botao.type = "button";
  botao.className = "action-icon modal-fechar";
  botao.dataset.janela = "fechar";
  botao.title = "Fechar";
  botao.setAttribute("aria-label", "Fechar");
  botao.innerHTML = `<svg viewBox="0 0 24 24"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>`;
  topo.appendChild(botao);

  const dados = { aoFechar, travada: false };
  janelas.set(overlay, dados);
  // Espera a função que abriu a janela terminar de preencher os campos.
  if (!soLeitura) queueMicrotask(() => (dados.inicial = lerCampos(overlay)));

  // Quem seleciona um texto e solta o botão do mouse fora não quer fechar.
  let apertouFora = false;
  overlay.addEventListener("mousedown", (e) => {
    apertouFora = e.target === overlay;
  });
  overlay.addEventListener("click", (e) => {
    const clicouFora = soLeitura && apertouFora && e.target === overlay;
    if (clicouFora || e.target.closest('[data-janela="fechar"]'))
      fecharJanela(overlay);
  });
  document.body.appendChild(overlay);
}

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.repeat || e.isComposing || e.defaultPrevented)
    return;
  if (document.getElementById("loading-overlay")) return;
  // A última aberta é a que está por cima.
  const overlay = [...document.querySelectorAll(".modal-overlay")].pop();
  if (janelas.has(overlay)) fecharJanela(overlay);
});

/**
 * Renderiza um modal genérico para exibir um texto somente leitura.
 * @param {string} title O título do modal.
 * @param {string} content O conteúdo de texto a ser exibido.
 */
export function renderReadOnlyTextModal(title, content) {
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";

  modalOverlay.innerHTML = `
        <div class="modal-content">
            <h3>${escaparTexto(title)}</h3>
            <div class="readonly-textarea">${
              content
                ? escaparTexto(content).replace(/\n/g, "<br>")
                : "Nenhuma informação cadastrada."
            }</div>
        </div>
    `;

  exibirJanela(modalOverlay, { soLeitura: true });
}

/**
 * Exibe a sobreposição de carregamento com uma mensagem inicial e uma barra de progresso.
 * @param {string} initialMessage - A mensagem a ser exibida inicialmente.
 */
export function showLoadingOverlay(initialMessage = "Carregando...") {
  // Se já existir, apenas atualiza a mensagem
  let overlay = document.getElementById("loading-overlay");
  if (overlay) {
    const messageSpan = overlay.querySelector(".loading-message");
    if (messageSpan) messageSpan.textContent = initialMessage;
    return;
  }

  overlay = document.createElement("div");
  overlay.id = "loading-overlay";
  overlay.innerHTML = `
        <div class="loading-box">
            <div class="spinner"></div>
            <span class="loading-message">${initialMessage}</span>
            <div class="progress-bar-container">
                <div class="progress-bar-fill"></div>
            </div>
        </div>
    `;
  document.body.appendChild(overlay);
}

/**
 * Atualiza a mensagem e a barra de progresso na sobreposição de carregamento.
 * @param {number} progress - O progresso atual (0 a 100).
 * @param {string} message - A mensagem a ser exibida.
 */
export function updateLoadingOverlay(progress, message) {
  const overlay = document.getElementById("loading-overlay");
  if (!overlay) return;

  const messageSpan = overlay.querySelector(".loading-message");
  const progressBarFill = overlay.querySelector(".progress-bar-fill");
  const progressBarContainer = overlay.querySelector(".progress-bar-container");

  if (message) {
    messageSpan.textContent = message;
  }

  // Mostra a barra de progresso apenas se um progresso válido for fornecido
  if (progress >= 0 && progress <= 100) {
    progressBarContainer.style.display = "block";
    progressBarFill.style.width = `${progress}%`;
  } else {
    progressBarContainer.style.display = "none";
  }
}

/**
 * Oculta a sobreposição de carregamento.
 */
export function hideLoadingOverlay() {
  const overlay = document.getElementById("loading-overlay");
  if (overlay) {
    overlay.remove();
  }
}

/**
 * Mostra a data do último backup na barra lateral.
 */
export function updateLastBackupTime() {
  const statusElement = document.getElementById("last-backup-status");
  if (!statusElement) return;

  const backupDate = state.ultimoBackup;

  if (backupDate) {
    const formattedDate = backupDate.toLocaleDateString("pt-BR");
    const formattedTime = backupDate.toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
    });
    statusElement.textContent = `${formattedDate}, ${formattedTime}`;
    // Verde, se estiver em dia; amarelo, se estiver antigo
    statusElement.style.color = getAvisoDeBackup(backupDate)
      ? "#FFD54F"
      : "#81C784";
  } else {
    statusElement.textContent =
      backupDate === null ? "Nunca realizado" : "Não disponível";
    // CORREÇÃO: Usando uma cor amarela brilhante para bom contraste
    statusElement.style.color = "#FFD54F";
  }
}

/**
 * Configura o listener de navegação da sidebar usando delegação de eventos.
 * Deve ser chamada APENAS UMA VEZ na inicialização do app.
 */
export function setupSidebarListener() {
  mainNav.addEventListener("click", (e) => {
    const link = e.target.closest(".nav-link");
    if (link && link.dataset.page) {
      e.preventDefault();
      navigateTo(link.dataset.page);
    }
  });
}
