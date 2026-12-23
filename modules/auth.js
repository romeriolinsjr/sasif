// ==================================================================
// Módulo: auth.js
// Responsabilidade: Lógica de autenticação e gerenciamento da sessão do usuário.
// ==================================================================

import { auth } from "./firebase.js"; // Importa a instância de autenticação do Firebase
import { appContainer, loginContainer } from "./ui.js";
import { initApp } from "./main.js";

/**
 * Renderiza o formulário de login na tela.
 */
export function renderLoginForm() {
  document.title = "SASIF | Login";
  loginContainer.innerHTML = `
        <h1>SASIF</h1>
        <p>Acesso ao Sistema de Acompanhamento</p>
        <div class="form-group">
            <label for="email">E-mail</label>
            <input type="email" id="email" required>
        </div>
        <div class="form-group">
            <label for="password">Senha</label>
            <input type="password" id="password" required>
        </div>
        <a href="#" id="forgot-password-link" class="forgot-password-link">Esqueci minha senha</a>
        <div id="error-message"></div>
        <div class="form-buttons">
            <button id="login-btn">Entrar</button>
        </div>`;

  document.getElementById("login-btn").addEventListener("click", handleLogin);
  document
    .getElementById("forgot-password-link")
    .addEventListener("click", handlePasswordResetRequest);
}

/** Mensagem das falhas que não dependem de o e-mail estar cadastrado. */
function explicarFalha(error, mensagemGeral, sugestao = "") {
  switch (error.code) {
    case "auth/invalid-email":
      return "Digite um e-mail válido.";
    case "auth/network-request-failed":
      return "Sem conexão com a internet. Verifique a rede e tente novamente.";
    case "auth/too-many-requests":
      return `Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente${sugestao}.`;
    default:
      return `${mensagemGeral} (Código: ${error.code || "desconhecido"})`;
  }
}

function mostrarMensagem(texto, cor = "var(--cor-erro)") {
  // Só na tela de login: as janelas do app usam o mesmo identificador.
  const errorMessage = loginContainer.querySelector("#error-message");
  if (!errorMessage) return;
  errorMessage.textContent = texto;
  errorMessage.style.color = cor;
}

/**
 * Realiza o processo de login do usuário.
 */
export async function handleLogin() {
  const email = document.getElementById("email").value;
  const password = document.getElementById("password").value;
  const loginButton = document.getElementById("login-btn");
  if (!email || !password) {
    mostrarMensagem("Por favor, preencha e-mail e senha.");
    return;
  }
  mostrarMensagem("");
  loginButton.disabled = true;
  loginButton.textContent = "Entrando...";
  try {
    await auth.signInWithEmailAndPassword(email, password);
  } catch (error) {
    // Uma só mensagem: o Firebase informa a conta desativada mesmo com a senha
    // errada, e distinguir os casos revelaria que o e-mail está cadastrado.
    const naoRevelar = [
      "auth/wrong-password",
      "auth/user-not-found",
      "auth/invalid-login-credentials",
      "auth/invalid-credential",
      "auth/user-disabled",
    ].includes(error.code);
    if (!naoRevelar) console.error("Erro no login:", error);
    mostrarMensagem(
      naoRevelar
        ? "E-mail ou senha incorretos. Se estiverem certos, a conta pode estar desativada: procure o administrador."
        : explicarFalha(
            error,
            "Não foi possível entrar. Tente novamente.",
            ", ou redefina a senha"
          )
    );
    loginButton.disabled = false;
    loginButton.textContent = "Entrar";
  }
}

/**
 * Lida com o pedido de redefinição de senha.
 */
export async function handlePasswordResetRequest(event) {
  event.preventDefault();
  const email = document.getElementById("email").value;
  if (!email) {
    mostrarMensagem(
      "Por favor, digite seu e-mail no campo acima para redefinir a senha."
    );
    return;
  }
  // O Firebase pode tratar o e-mail mal escrito como não cadastrado.
  if (!document.getElementById("email").checkValidity()) {
    mostrarMensagem("Digite um e-mail válido.");
    return;
  }

  mostrarMensagem("");
  try {
    await auth.sendPasswordResetEmail(email);
  } catch (error) {
    // Conta inexistente ou desativada recebe a mesma resposta das demais.
    if (!["auth/user-not-found", "auth/user-disabled"].includes(error.code)) {
      console.error("Erro ao enviar e-mail de redefinição:", error);
      mostrarMensagem(
        explicarFalha(error, "Não foi possível enviar o e-mail. Tente novamente.")
      );
      return;
    }
  }
  mostrarMensagem(
    "Se este e-mail estiver cadastrado, você receberá um link para redefinir a senha.",
    "var(--cor-sucesso)"
  );
}
