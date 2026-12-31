// ==================================================================
// AMBIENTE DE TESTE: falhasDaGravacao.js
// Responsabilidade: Simular falhas na próxima gravação do arquivo de
// conferência ou em "Desfazer Gravação". Nunca é carregado no endereço publicado.
// ==================================================================

import { EM_PRODUCAO } from "../modules/ambiente.js";
import { abrirJanela } from "../modules/configuracoes.js";
import { db } from "../modules/firebase.js";
import { showToast } from "../modules/ui.js";

/** Os processos das falhas são os do arquivo "Situações variadas". */
const PILOTO = "proc-conf-12";
const COM_VALOR = "proc-conf-1";
const COM_CDAS = "proc-conf-11";
/** Processo, na ordem da gravação, em que a falha ocorre. */
const POSICAO = 4;

const FALHAS = {
  backup: "O backup falha",
  piloto: "A gravação de um piloto falha",
  outraJanela: "Outra pessoa altera dois processos",
  semResposta: "O banco grava, mas não responde",
  semInternet: "A internet cai no meio",
  semPermissao: "Falta de permissão no meio",
};

const originais = {
  runTransaction: db.runTransaction.bind(db),
  collection: db.collection.bind(db),
};
let redeDesligada = false;

const falhar = (code, mensagem) =>
  Promise.reject(Object.assign(new Error(mensagem), { code }));

/** Volta ao normal. */
async function desarmar() {
  delete db.runTransaction;
  delete db.collection;
  if (redeDesligada) {
    redeDesligada = false;
    delete navigator.onLine;
    await db.enableNetwork();
  }
}

function armar(falha) {
  if (falha === "backup") {
    // Com a comparação aberta, só o backup lê um devedor pelo identificador.
    db.collection = (nome) => {
      const colecao = originais.collection(nome);
      return nome === "grandes_devedores" &&
        document.querySelector("#conf-tela, #desfazer-tela")
        ? {
            get: (opcoes) => colecao.get(opcoes),
            doc: () => ({
              get: () => falhar("unavailable", "Falha simulada."),
            }),
          }
        : colecao;
    };
    return;
  }
  let posicao = 0;
  db.runTransaction = async (operacao) => {
    posicao++;
    if (falha === "piloto")
      return originais.runTransaction((transacao) =>
        operacao({
          get: (ref) => transacao.get(ref),
          set: (ref, dados) => transacao.set(ref, dados),
          update: (ref, dados) => {
            if (ref.id === PILOTO)
              throw new Error("Falha simulada na gravação do piloto.");
            return transacao.update(ref, dados);
          },
        })
      );
    if (falha === "outraJanela" && posicao === 1) {
      const processos = originais.collection("processos");
      // Muda o valor de um (impede) e um campo sem relação do outro (não impede).
      await processos.doc(COM_VALOR).update({ "valorAtual.valor": 777777 });
      await processos.doc(COM_CDAS).update({ "valorAtual.valor": 888888 });
    }
    if (posicao === POSICAO) {
      if (falha === "semPermissao")
        return falhar("permission-denied", "Falha simulada.");
      if (falha === "semResposta") {
        await originais.runTransaction(operacao);
        return new Promise(() => {});
      }
      if (falha === "semInternet") {
        redeDesligada = true;
        Object.defineProperty(navigator, "onLine", {
          value: false,
          configurable: true,
        });
        await db.disableNetwork();
        return falhar("unavailable", "Falha simulada.");
      }
    }
    return originais.runTransaction(operacao);
  };
}

/** Acrescenta o cartão. Abrir a página de novo desfaz a simulação. */
export function adicionarCartaoDeFalhas(grade) {
  if (EM_PRODUCAO) return;
  desarmar();
  const cartao = document.createElement("div");
  cartao.className = "setting-card";
  cartao.id = "simular-falha";
  cartao.innerHTML = `
    <h3>Simular Falha na Gravação</h3>
    <p>Só no ambiente de teste. <strong id="falha-armada">Nenhuma falha escolhida.</strong></p>`;
  cartao.addEventListener("click", async () => {
    const escolha = abrirJanela({
      titulo: "Simular Falha na Gravação",
      paragrafos: [
        'Escolha a falha que ocorrerá na próxima gravação. Depois, use "Abrir Arquivo Preenchido", com o arquivo "Situações variadas", ou "Desfazer Gravação", com o backup feito antes dela.',
      ],
      botoes: [
        { texto: "Nenhuma", valor: null, classe: "btn-secondary" },
        ...Object.entries(FALHAS).map(([valor, texto]) => ({ texto, valor })),
      ],
    });
    // São muitos botões para uma linha só: um embaixo do outro.
    const botoes = [...document.querySelectorAll(".form-buttons")].pop();
    botoes.style.flexDirection = "column";
    const falha = await escolha;
    await desarmar();
    if (falha) armar(falha);
    const aviso = document.getElementById("falha-armada");
    if (aviso)
      aviso.textContent = falha
        ? `Escolhida: ${FALHAS[falha]}.`
        : "Nenhuma falha escolhida.";
    if (falha) showToast(`Falha escolhida: ${FALHAS[falha]}.`, "info");
  });
  grade.appendChild(cartao);
}
