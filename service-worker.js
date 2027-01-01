const CACHE_NAME = "sasif-cache-v18"; // Versão alterada porque os módulos da conferência mudaram.
const URLS_TO_CACHE = [
  "./",
  "index.html",
  "style.css",
  "manifest.json",
  "favicon.ico",
  "fonts/KFOlCnqEu92Fr1MmSU5fBBc4.woff2",
  "fonts/KFOmCnqEu92Fr1Mu4mxK.woff2",
  "fonts/KFOlCnqEu92Fr1MmEU9fBBc4.woff2",
  "fonts/KFOlCnqEu92Fr1MmWUlfBBc4.woff2",
  "images/logo.png",
  "images/logo-192x192.png",
  "images/logo-512x512.png",
  "modules/ambiente.js",
  "modules/arquivoDeAtualizacao.js",
  "modules/auth.js",
  "modules/backupDevedor.js",
  "modules/cdas.js",
  "modules/comparacaoConferencia.js",
  "modules/conferenciaPje.js",
  "modules/configuracoes.js",
  "modules/dashboard.js",
  "modules/demandasEstruturais.js",
  "modules/desfazerGravacao.js",
  "modules/devedores.js",
  "modules/acesso.js",
  "modules/exclusoes.js",
  "modules/firebase.js",
  "modules/gravacaoConferencia.js",
  "modules/gravacaoPorProcesso.js",
  "modules/importacaoConferencia.js",
  "modules/investigacaoFiscal.js",
  "modules/main.js",
  "modules/navigation.js",
  "modules/processos.js",
  "modules/regrasProcessos.js",
  "modules/relatorioConferencia.js",
  "modules/relatorios.js",
  "modules/sobras.js",
  "modules/state.js",
  "modules/tarefas.js",
  "modules/telaDesfazer.js",
  "modules/transacao.js",
  "modules/ui.js",
  "modules/utils.js",
];

/**
 * Pergunta ao servidor se o arquivo mudou antes de usar a cópia do navegador.
 * Sem isso, nos minutos seguintes a uma publicação, arquivos novos e antigos se
 * misturam, e o app pode não abrir.
 */
const CONFERIR_NO_SERVIDOR = { cache: "no-cache" };

/**
 * Impede que a aba guarde o arquivo na memória: ao reabrir o app na mesma aba,
 * a cópia da memória seria usada sem passar por aqui.
 */
function semCopiaNaMemoria(resposta) {
  if (resposta.status !== 200) return resposta;
  const headers = new Headers(resposta.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(resposta.body, {
    status: resposta.status,
    statusText: resposta.statusText,
    headers,
  });
}

// Evento de Instalação
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log(
        "Service Worker: Cache aberto, tentando adicionar arquivos estáticos."
      );
      const arquivos = URLS_TO_CACHE.map(
        (url) => new Request(url, CONFERIR_NO_SERVIDOR)
      );
      return cache.addAll(arquivos).catch((error) => {
        console.error(
          "Service Worker: Falha ao cachear um ou mais arquivos durante a instalação.",
          error
        );
      });
    })
  );
});

// Evento de Fetch
self.addEventListener("fetch", (event) => {
  const { url } = event.request;
  // Pedidos de extensões do navegador não são do app nem podem ser guardados.
  if (!url.startsWith("http")) return;
  const doSasif = url.startsWith(self.registration.scope);

  event.respondWith(
    fetch(event.request, doSasif ? CONFERIR_NO_SERVIDOR : undefined)
      .then((resposta) => {
        const networkResponse = doSasif
          ? semCopiaNaMemoria(resposta)
          : resposta;
        return caches.open(CACHE_NAME).then((cache) => {
          // SÓ ARMAZENA EM CACHE SE A REQUISIÇÃO FOR DO TIPO GET
          if (event.request.method === "GET") {
            cache.put(event.request, networkResponse.clone());
          }

          return networkResponse;
        });
      })
      .catch(() => {
        return caches.match(event.request);
      })
  );
});

// Evento de Ativação
self.addEventListener("activate", (event) => {
  const cacheWhitelist = [CACHE_NAME];
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheWhitelist.indexOf(cacheName) === -1) {
            console.log("Service Worker: Limpando cache antigo:", cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
});
