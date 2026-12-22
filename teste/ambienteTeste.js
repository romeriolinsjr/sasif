// ==================================================================
// AMBIENTE DE TESTE: ambienteTeste.js
// Responsabilidade: Faixa de aviso, limpeza do service worker do SASIF e
// aviso da restauração. Nunca é carregado no endereço publicado.
// ==================================================================

import { storageSimulado } from "./storageSimulado.js";

const RAIZ_DO_APP = new URL("../", import.meta.url).href;

/**
 * Prepara o ambiente de teste.
 * @returns {object} O substituto do Storage, que simula os anexos.
 */
export function iniciarAmbienteTeste() {
  mostrarFaixa();
  removerServiceWorkerDoSasif().catch((error) =>
    console.warn("Não foi possível remover o service worker:", error)
  );
  return storageSimulado;
}

function mostrarFaixa() {
  const estilo = document.createElement("link");
  estilo.rel = "stylesheet";
  estilo.href = new URL("teste.css", import.meta.url).href;
  document.head.appendChild(estilo);

  // O nome do projeto vem da conexão em uso, e não de um texto fixo.
  const faixa = document.createElement("div");
  faixa.id = "faixa-ambiente-teste";
  faixa.textContent = `AMBIENTE DE TESTE: dados fictícios (${
    firebase.app().options.projectId
  })`;
  document.body.appendChild(faixa);
  document.body.classList.add("ambiente-teste");
}

/**
 * Remove só o service worker e as cópias guardadas do próprio SASIF. Outros
 * apps abertos no mesmo endereço local não são afetados.
 */
async function removerServiceWorkerDoSasif() {
  let removido = false;
  if ("serviceWorker" in navigator) {
    const registros = await navigator.serviceWorker.getRegistrations();
    for (const registro of registros) {
      const worker =
        registro.active || registro.waiting || registro.installing;
      if (
        registro.scope === RAIZ_DO_APP &&
        worker?.scriptURL === `${RAIZ_DO_APP}service-worker.js`
      )
        removido = (await registro.unregister()) || removido;
    }
  }
  if ("caches" in window) {
    const nomes = await caches.keys();
    for (const nome of nomes) {
      if (nome.startsWith("sasif-cache-")) await caches.delete(nome);
    }
  }
  // Enquanto controla a página, o service worker removido ainda guarda cópias.
  // Não há repetição: ao recarregar, já não existe registro a remover.
  if (removido && navigator.serviceWorker.controller) window.location.reload();
}

/**
 * Aviso exibido antes de qualquer restauração no ambiente de teste.
 * @returns {boolean} true se o usuário confirmar que o arquivo é fictício.
 */
export function confirmarRestauracaoNoTeste() {
  return confirm(
    "AMBIENTE DE TESTE\n\nNUNCA use aqui um backup do sistema real: ele contém dados de processos judiciais, que não podem sair do banco real.\n\nClique em \"OK\" somente se este arquivo foi gerado no próprio ambiente de teste, com dados fictícios. Na dúvida, clique em \"Cancelar\"."
  );
}
