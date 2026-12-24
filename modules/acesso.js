// ==================================================================
// Módulo: acesso.js
// Responsabilidade: O que a tela mostra conforme o perfil da conta. A proteção
// dos dados é das regras do Firebase; aqui só se ajusta a tela.
// ==================================================================

import { auth, db } from "./firebase.js";
import * as state from "./state.js";

const PERFIS = ["administrador", "usuario", "consulta"];

// O que o perfil "consulta" não vê. Ao criar um botão que altere dados,
// conferir se ele já está coberto; se não estiver, incluí-lo aqui.
const OCULTAR_NA_CONSULTA = [
  // Botões de criar, editar e excluir, e as colunas que só têm esses botões
  '#content-area [id^="add-"]',
  "#edit-processo-btn",
  "#delete-processo-btn",
  "#promote-piloto-btn",
  "#unattach-processo-btn",
  "#update-valor-btn",
  ".icon-edit",
  ".icon-delete",
  ".icon-analise",
  ".icon-comment",
  ".actions-cell",
  ".detail-actions-cell",
  '[data-action^="add-"]',
  '[data-action^="edit-"]',
  '[data-action^="delete-"]',
  '[data-action^="toggle-edit"]',
  '[data-action^="reabrir-"]',
  // Telas sem uso para quem só lê
  '#main-nav li:has([data-page="configuracoes"])',
  '#main-nav li:has([data-page="diligencias"])',
  "#diligencias-widget-container",
];

// O que ele vê, mas não pode acionar.
const TRAVAR_NA_CONSULTA = [
  '[data-action="registrar-analise"]',
  '[data-action="toggle-encaminhamento-status"]',
];

/** Se o perfil é um dos aceitos. Conta sem perfil não acessa dado algum. */
export function perfilValido(perfil) {
  return PERFIS.includes(perfil);
}

/** Oculta e trava o que altera dados, se a conta for do perfil "consulta". */
export function ajustarTelaAoPerfil() {
  if (state.currentUserProfile?.perfil !== "consulta") return;

  const estilo = document.createElement("style");
  estilo.textContent = `
    ${OCULTAR_NA_CONSULTA.join(",\n")} { display: none !important; }
    ${TRAVAR_NA_CONSULTA.join(",\n")} { pointer-events: none; }`;
  document.head.appendChild(estilo);

  // Cobre também o teclado, que o estilo não impede.
  const proibidos = [...OCULTAR_NA_CONSULTA, ...TRAVAR_NA_CONSULTA].join(",");
  document.addEventListener(
    "click",
    (event) => {
      if (!event.target.closest?.(proibidos)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true
  );
}

/** Troca o app pela tela de acesso negado. */
export function mostrarAcessoNegado() {
  document.querySelectorAll(".modal-overlay").forEach((el) => el.remove());
  document.getElementById("app-container").classList.add("hidden");
  document.getElementById("content-area").innerHTML = "";

  const container = document.getElementById("login-container");
  container.innerHTML = `
    <h1>Acesso negado</h1>
    <p>A conta <strong></strong> não tem permissão para acessar o SASIF. Procure o administrador do sistema.</p>
    <div class="form-buttons">
      <button id="sair-acesso-negado" class="btn-primary">Sair</button>
    </div>`;
  container.querySelector("strong").textContent = auth.currentUser?.email || "";
  container
    .querySelector("#sair-acesso-negado")
    .addEventListener("click", () => auth.signOut());
  container.classList.remove("hidden");
}

/**
 * Trata a falha ao carregar uma lista: avisa no lugar dela e, se o banco
 * recusou a leitura, confere se a conta ainda tem acesso ao app.
 * @param {Error} error O erro do Firebase.
 * @param {string} [containerId] O elemento em que a lista apareceria.
 */
export function tratarFalhaDeLeitura(error, containerId) {
  console.error("Erro ao carregar os dados:", error);
  const container = containerId && document.getElementById(containerId);
  if (container)
    container.innerHTML = `<p class="empty-list-message">${mensagemDeFalha(
      error,
      error?.code === "failed-precondition"
        ? "Não foi possível carregar os dados: falta criar um índice no banco. Avise o administrador."
        : "Não foi possível carregar os dados. Verifique a internet e recarregue a página.",
      "Sua conta não tem permissão para ver estes dados."
    )}</p>`;
  if (foiRecusado(error)) conferirAcesso();
}

/** A recusa pode ser só daquela lista: o app só fecha se o perfil não valer. */
async function conferirAcesso() {
  try {
    const doc = await db
      .collection("usuarios")
      .doc(auth.currentUser.uid)
      .get({ source: "server" });
    if (!perfilValido(doc.data()?.perfil)) mostrarAcessoNegado();
  } catch (error) {
    if (foiRecusado(error)) mostrarAcessoNegado();
  }
}

/** Se o Firebase recusou a operação por falta de permissão. */
export function foiRecusado(error) {
  return (
    error?.code === "permission-denied" || error?.code === "storage/unauthorized"
  );
}

/**
 * Escolhe a mensagem de uma falha.
 * @param {Error} error O erro do Firebase.
 * @param {string} mensagem A mensagem para as falhas que não são recusa.
 * @param {string} [recusa] A mensagem para a falta de permissão.
 */
export function mensagemDeFalha(
  error,
  mensagem,
  recusa = "Sua conta não tem permissão para alterar os dados."
) {
  return foiRecusado(error) ? recusa : mensagem;
}
