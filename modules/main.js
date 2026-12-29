// ==================================================================
// Módulo: main.js
// Responsabilidade: Ponto de entrada da aplicação. Orquestra a inicialização.
// ==================================================================

import { auth, db } from "./firebase.js";
import { renderLoginForm } from "./auth.js";
import { navigateTo } from "./navigation.js";
import {
  appContainer,
  loginContainer,
  userEmailSpan,
  logoutButton,
  updateLastBackupTime,
  setupSidebarListener,
  showToast,
} from "./ui.js";
import * as state from "./state.js";
import {
  ajustarTelaAoPerfil,
  foiRecusado,
  mostrarAcessoNegado,
  perfilValido,
  tratarFalhaDeLeitura,
} from "./acesso.js";
import {
  escaparTexto,
  formatCNPJForDisplay,
  formatProcessoForDisplay,
  getCdasNormalizadas,
  getSafeDate,
} from "./utils.js";
import {
  atualizarGrandesDevedores,
  renderPainel,
  showDevedorPage,
} from "./devedores.js";
import { renderAvisoDeBackup } from "./dashboard.js";

/**
 * Inicializa a aplicação principal após o login do usuário.
 * @param {object} user - O objeto do usuário do Firebase.
 */
export function initApp(user) {
  userEmailSpan.textContent = user.email;
  logoutButton.addEventListener("click", () => auth.signOut());

  setupGlobalSearch();
  setupListeners();
  setupSidebarListener();

  navigateTo("dashboard");
}
/**
 * Configura os listeners globais que alimentam os caches da aplicação.
 */
function setupListeners() {
  // Listener para Grandes Devedores
  db.collection("grandes_devedores")
    .orderBy("nivelPrioridade")
    .orderBy("razaoSocial")
    .onSnapshot((snapshot) => {
      const devedores = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));
      state.setDevedoresCache(devedores);
      // Re-renderiza a página se o usuário estiver nela
      if (document.title.includes("Grandes Devedores")) {
        atualizarGrandesDevedores();
      }
      if (document.title.includes("Dashboard")) {
        navigateTo("dashboard");
      }
    }, (error) => {
      // Sem os devedores, nada mais funciona.
      if (foiRecusado(error)) mostrarAcessoNegado();
      else tratarFalhaDeLeitura(error, "devedores-list-container");
    });

  // Listener para Exequentes
  db.collection("exequentes")
    .orderBy("nome")
    .onSnapshot((snapshot) => {
      const exequentes = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));
      state.setExequentesCache(exequentes);
      renderPainel(); // Mostra os nomes dos exequentes
      if (document.title.includes("Exequentes")) {
        navigateTo("exequentes");
      }
    }, (error) => tratarFalhaDeLeitura(error, "exequentes-list-container"));

  // Listener para Motivos de Suspensão
  db.collection("motivos_suspensao")
    .orderBy("descricao")
    .onSnapshot((snapshot) => {
      const motivos = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));
      state.setMotivosSuspensaoCache(motivos);
      if (document.title.includes("Motivos de Suspensão")) {
        navigateTo("motivos");
      }
    }, (error) => tratarFalhaDeLeitura(error, "motivos-list-container"));

  // Listener para a data do último backup, que só o administrador pode ler
  if (state.currentUserProfile?.perfil !== "administrador") return;
  const mostrarUltimoBackup = (data) => {
    state.setUltimoBackup(data);
    updateLastBackupTime();
    renderAvisoDeBackup();
  };
  db.doc("controle/ultimoBackup").onSnapshot(
    { includeMetadataChanges: true },
    (doc) => {
      if (doc.exists)
        mostrarUltimoBackup(
          getSafeDate(doc.data({ serverTimestamps: "estimate" }).data)
        );
      // Sem internet, o banco responde que o documento não existe.
      else mostrarUltimoBackup(doc.metadata.fromCache ? undefined : null);
    },
    (error) => {
      console.error("Erro ao ler a data do último backup:", error);
      mostrarUltimoBackup(undefined);
    }
  );
}

const MINIMO_PARA_TRECHO_DE_CDA = 4; // Com menos dígitos, só a CDA inteira
const MAXIMO_DE_CDAS = 10;

// Processos com as suas CDAs, para a busca. O banco não procura parte de um
// número dentro de uma lista; por isso, a procura é feita na memória.
let processosDaBusca = null; // null: o servidor ainda não respondeu
let cargaDaBusca = null;

/**
 * Carrega os processos na primeira busca por número e os mantém em dia por uma
 * escuta, até o app ser fechado.
 * @returns {Promise<void>} Resolvida quando o servidor responder.
 */
function carregarProcessosDaBusca() {
  cargaDaBusca ??= new Promise((resolve, reject) => {
    db.collection("processos").onSnapshot(
      // Sem isto, o app não saberia quando o servidor confirma o que já tinha.
      { includeMetadataChanges: true },
      (snapshot) => {
        // Sem internet, o banco responde "zero processos", sem erro.
        if (!processosDaBusca && snapshot.metadata.fromCache) return;
        if (processosDaBusca && snapshot.docChanges().length === 0) return;
        processosDaBusca = snapshot.docs.map((doc) => {
          const processo = { ...doc.data(), id: doc.id };
          return { processo, cdas: getCdasNormalizadas(processo.cdas) };
        });
        resolve();
      },
      (error) => {
        // A escuta que falha é encerrada; a próxima busca cria outra.
        processosDaBusca = null;
        cargaDaBusca = null;
        reject(error);
      }
    );
  });
  return cargaDaBusca;
}

/**
 * Procura a CDA pelo número inteiro ou por um trecho. Vêm primeiro as iguais ao
 * que foi digitado e, depois, as que começam por ele.
 * @param {string} digitos - O que foi digitado, só com os números.
 * @returns {object[]} Os processos, com a CDA encontrada em "cdaEncontrada".
 */
function procurarPorCda(digitos) {
  const getOrdem = (cda) => {
    if (cda === digitos) return 0;
    if (digitos.length < MINIMO_PARA_TRECHO_DE_CDA) return -1;
    const posicao = cda.indexOf(digitos);
    return posicao > 0 ? 2 : posicao === 0 ? 1 : -1;
  };
  return (processosDaBusca || [])
    .map(({ processo, cdas }) => {
      const [melhor] = cdas
        .map((cda) => ({ cda, ordem: getOrdem(cda) }))
        .filter(({ ordem }) => ordem >= 0)
        .sort((a, b) => a.ordem - b.ordem);
      return melhor && { ...processo, cdaEncontrada: melhor.cda, ordem: melhor.ordem };
    })
    .filter(Boolean)
    .sort((a, b) => a.ordem - b.ordem);
}

/**
 * Configura a funcionalidade de busca global.
 */
function setupGlobalSearch() {
  const searchInput = document.getElementById("global-search-input");
  const resultsContainer = document.getElementById("search-results-container");
  let searchTimeout;

  if (!searchInput || !resultsContainer) return;

  searchInput.addEventListener("input", (e) => {
    clearTimeout(searchTimeout);
    const searchTerm = e.target.value.trim();
    if (searchTerm.length < 3) {
      resultsContainer.style.display = "none";
      return;
    }

    searchTimeout = setTimeout(async () => {
      const searchTermLower = searchTerm.toLowerCase();
      const searchTermNumerico = searchTerm.replace(/\D/g, "");
      const promises = [];

      const devedoresFound = state.devedoresCache.filter(
        (devedor) =>
          devedor.razaoSocial.toLowerCase().includes(searchTermLower) ||
          (devedor.nomeFantasia &&
            devedor.nomeFantasia.toLowerCase().includes(searchTermLower))
      );

      if (searchTermNumerico.length > 0) {
        promises.push(
          db
            .collection("processos")
            .where("numeroProcesso", ">=", searchTermNumerico)
            .where("numeroProcesso", "<=", searchTermNumerico + "\uf8ff")
            .get()
        );
        promises.push(
          db
            .collection("incidentesProcessuais")
            .where("numeroIncidente", ">=", searchTermNumerico)
            .where("numeroIncidente", "<=", searchTermNumerico + "\uf8ff")
            .get()
        );
      }

      const [processosResult, incidentesResult] = await Promise.all(
        promises
      );
      let processosFound = processosResult
        ? processosResult.docs.map((doc) => ({ ...doc.data(), id: doc.id }))
        : [];
      let incidentesFound = incidentesResult
        ? incidentesResult.docs.map((doc) => ({ ...doc.data(), id: doc.id }))
        : [];

      // Se o usuário já digitou outra coisa, estes resultados não servem mais.
      const aindaVale = () => searchInput.value.trim() === searchTerm;
      if (!aindaVale()) return;

      const mostrar = (avisoDasCdas = "") => {
        // Os já achados pelo número do processo não contam no limite.
        const cdasFound = procurarPorCda(searchTermNumerico).filter(
          ({ id }) => !processosFound.some((p) => p.id === id)
        );
        const excedentes = cdasFound.length - MAXIMO_DE_CDAS;
        renderSearchResults(
          devedoresFound,
          processosFound,
          cdasFound.slice(0, MAXIMO_DE_CDAS),
          incidentesFound,
          excedentes > 0
            ? `Há mais ${excedentes} com esse trecho na CDA. Continue digitando.`
            : avisoDasCdas
        );
      };

      if (searchTermNumerico.length < 3 || processosDaBusca) {
        mostrar();
        return;
      }

      // Primeira busca por número: mostra o que já achou e completa depois, se
      // o usuário não tiver fechado os resultados.
      const completar = (aviso) => {
        if (aindaVale() && resultsContainer.style.display === "block")
          mostrar(aviso);
      };
      mostrar("Procurando nas CDAs. Se demorar, verifique a internet.");
      try {
        await carregarProcessosDaBusca();
        completar();
      } catch (error) {
        console.error("Erro ao carregar as CDAs para a busca:", error);
        completar("Não foi possível procurar nas CDAs.");
      }
    }, 300);
  });

  document.addEventListener("click", (e) => {
    if (!searchInput.contains(e.target)) {
      resultsContainer.style.display = "none";
    }
  });
}

/**
 * Renderiza os resultados da busca global.
 * @param {string} [aviso] - Texto ao final, sobre a procura nas CDAs.
 */
function renderSearchResults(devedores, processos, cdas, incidentes, aviso = "") {
  const resultsContainer = document.getElementById("search-results-container");
  const searchInput = document.getElementById("global-search-input");
  resultsContainer.innerHTML = "";

  if (
    devedores.length === 0 &&
    processos.length === 0 &&
    cdas.length === 0 &&
    incidentes.length === 0
  ) {
    resultsContainer.innerHTML = `<div class="search-result-item"><span class="search-result-subtitle">${
      aviso || "Nenhum resultado encontrado."
    }</span></div>`;
    resultsContainer.style.display = "block";
    return;
  }

  if (devedores.length > 0) {
    resultsContainer.innerHTML += `<div class="search-results-header">Grandes Devedores</div>`;
    devedores.forEach((devedor) => {
      const item = document.createElement("div");
      item.className = "search-result-item";
      item.innerHTML = `<span class="search-result-title">${
        escaparTexto(devedor.razaoSocial)
      }</span><span class="search-result-subtitle">${escaparTexto(formatCNPJForDisplay(
        devedor.cnpj
      ))}</span>`;
      item.addEventListener("click", () => {
        showDevedorPage(devedor.id);
        searchInput.value = "";
        resultsContainer.style.display = "none";
      });
      resultsContainer.appendChild(item);
    });
  }

  const allProcessos = [
    ...processos,
    ...cdas,
    ...incidentes.map((inc) => ({
      ...inc,
      numeroProcesso: inc.numeroIncidente,
      isIncidente: true,
    })),
  ];
  const uniqueProcessos = allProcessos.filter(
    (p, index, self) => index === self.findIndex((t) => t.id === p.id)
  );

  if (uniqueProcessos.length > 0) {
    resultsContainer.innerHTML += `<div class="search-results-header">Processos e Incidentes</div>`;
    uniqueProcessos.forEach((processo) => {
      const devedor = state.devedoresCache.find(
        (d) => d.id === processo.devedorId
      );
      const item = document.createElement("div");
      item.className = "search-result-item";
      item.innerHTML = `<span class="search-result-title">${escaparTexto(formatProcessoForDisplay(
        processo.numeroProcesso || processo.numeroIncidente
      ))} ${
        processo.isIncidente
          ? '<span class="status-badge" style="background-color:#6a1b9a; font-size:10px;">Incidente</span>'
          : ""
      }</span><span class="search-result-subtitle">Devedor: ${
        devedor ? escaparTexto(devedor.razaoSocial) : "N/A"
      }</span>${
        processo.cdaEncontrada
          ? `<span class="search-result-subtitle">Encontrado pela CDA ${escaparTexto(
              processo.cdaEncontrada
            )}</span>`
          : ""
      }`;
      item.addEventListener("click", async () => {
        searchInput.value = "";
        resultsContainer.style.display = "none";
        if (processo.isIncidente) {
          let snapshot;
          try {
            snapshot = await db
              .collection("processos")
              .where(
                "numeroProcesso",
                "==",
                processo.numeroProcessoPrincipal || ""
              )
              .limit(1)
              .get();
          } catch (error) {
            console.error("Erro ao buscar o processo principal:", error);
            showToast(
              "Não foi possível abrir o processo principal do incidente. Verifique a internet.",
              "error"
            );
            return;
          }
          if (!snapshot.empty) {
            navigateTo("processoDetail", { id: snapshot.docs[0].id });
          } else {
            showToast(
              "Processo principal do incidente não encontrado.",
              "error"
            );
          }
        } else {
          navigateTo("processoDetail", { id: processo.id });
        }
      });
      resultsContainer.appendChild(item);
    });
  }

  if (aviso) {
    const item = document.createElement("div");
    item.className = "search-result-item";
    item.innerHTML = `<span class="search-result-subtitle">${aviso}</span>`;
    resultsContainer.appendChild(item);
  }

  resultsContainer.style.display = "block";
}

// --- Ponto de Partida da Aplicação ---
// Este listener é acionado quando o HTML está totalmente carregado.
document.addEventListener("DOMContentLoaded", () => {
  let appIniciado = false;

  // O Firebase verifica se o usuário já está logado (sessão persistente).
  auth.onAuthStateChanged(async (user) => {
    // Saída ou troca de conta: recarrega a página, o que desliga todas as
    // escutas e cliques e limpa da memória os dados da conta anterior.
    if (appIniciado) {
      window.location.reload();
      return;
    }
    if (user) {
      appIniciado = true;
      // --- INÍCIO DA LÓGICA DE PERFIL ---
      try {
        const userDocRef = db.collection("usuarios").doc(user.uid);
        const userDoc = await userDocRef.get();

        if (userDoc.exists) {
          // Se o perfil existe no Firestore, armazena no estado global.
          state.setCurrentUserProfile({ uid: user.uid, ...userDoc.data() });
        }
        if (!perfilValido(state.currentUserProfile?.perfil)) {
          mostrarAcessoNegado();
          return;
        }
      } catch (error) {
        console.error("Erro ao buscar perfil do usuário:", error);
        if (foiRecusado(error)) {
          mostrarAcessoNegado();
          return;
        }
        // Em outros erros (ex.: falta de internet), atribui um perfil de usuário padrão para não quebrar a aplicação.
        state.setCurrentUserProfile({
          uid: user.uid,
          email: user.email,
          perfil: "usuario",
        });
      }
      // --- FIM DA LÓGICA DE PERFIL ---

      ajustarTelaAoPerfil();

      // Mostra o app e inicializa o restante.
      appContainer.classList.remove("hidden");
      loginContainer.classList.add("hidden");
      // Esvazia o login: seu campo "error-message" receberia as mensagens de
      // erro das janelas. Ao sair, a página é recarregada.
      loginContainer.innerHTML = "";
      initApp(user);
    } else {
      // Se não estiver logado, limpa o perfil e mostra a tela de login.
      state.setCurrentUserProfile(null);
      appContainer.classList.add("hidden");
      loginContainer.classList.remove("hidden");
      renderLoginForm();
    }
  });
});
