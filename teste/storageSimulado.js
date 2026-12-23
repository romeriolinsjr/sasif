// ==================================================================
// AMBIENTE DE TESTE: storageSimulado.js
// Responsabilidade: Imitar o Storage do Firebase. Nenhum arquivo é enviado
// nem guardado. Imita só as funções que o app usa hoje.
// ==================================================================

const PAGINA_DO_ANEXO = new URL("anexo-simulado.html", import.meta.url).href;
const ATRASO_DO_ENVIO_MS = 600;

/** Endereço que abre a página de aviso no lugar do arquivo. */
export function urlDoAnexoSimulado(caminho) {
  return `${PAGINA_DO_ANEXO}?arquivo=${encodeURIComponent(caminho)}`;
}

function criarReferencia(caminho) {
  const referencia = {
    fullPath: caminho,
    async put(arquivo) {
      await new Promise((resolve) => setTimeout(resolve, ATRASO_DO_ENVIO_MS));
      // Um arquivo com "erro" no nome simula uma falha de envio.
      if (arquivo.name.toLowerCase().includes("erro"))
        throw new Error("Falha de envio simulada (ambiente de teste).");
      console.info("[Anexo simulado] Envio:", caminho);
      return { ref: referencia };
    },
    async getDownloadURL() {
      return urlDoAnexoSimulado(caminho);
    },
    async delete() {
      const nome = caminho.split("/").pop().toLowerCase();
      // "sumido" no nome simula um arquivo que já não existe; "preso", uma
      // falha de exclusão.
      if (nome.includes("sumido"))
        throw Object.assign(new Error("Arquivo inexistente (simulado)."), {
          code: "storage/object-not-found",
        });
      if (nome.includes("preso"))
        throw new Error("Falha de exclusão simulada (ambiente de teste).");
      console.info("[Anexo simulado] Exclusão:", caminho);
    },
  };
  return referencia;
}

export const storageSimulado = {
  ref: criarReferencia,
  refFromURL(url) {
    const endereco = new URL(url);
    const caminho = endereco.searchParams.get("arquivo");
    if (!endereco.pathname.endsWith("/anexo-simulado.html") || !caminho)
      throw new Error("Este endereço não é de um anexo simulado.");
    return criarReferencia(caminho);
  },
};
