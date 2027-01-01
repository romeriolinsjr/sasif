// ==================================================================
// AMBIENTE DE TESTE: falhasDaGravacao.js
// Responsabilidade: Simular falhas na próxima gravação do arquivo de um ou de
// vários devedores ou em "Desfazer Gravação". Nunca é carregado no endereço publicado.
// ==================================================================

import { EM_PRODUCAO } from "../modules/ambiente.js";
import { abrirJanela } from "../modules/configuracoes.js";
import { db } from "../modules/firebase.js";
import { showToast } from "../modules/ui.js";

/** Os processos das falhas são os do arquivo "Situações variadas". */
const PILOTO = "proc-conf-12";
const COM_VALOR = "proc-conf-1";
const COM_CDAS = "proc-conf-11";
/** Falhas que interrompem a gravação: o usuário escolhe onde ocorrem. */
const INTERROMPEM = ["semResposta", "semInternet", "semPermissao"];
/** Onde ocorrem, na ordem da gravação: num processo ou no início de um devedor. */
const LUGARES = {
  processo4: { texto: "No quarto processo", processo: 4 },
  devedor2: { texto: "No segundo devedor", devedor: 2 },
  devedor3: { texto: "No terceiro devedor", devedor: 3 },
};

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

/** Descobre de que devedor é o processo que se vai gravar, sem gravar nada. */
async function getDevedorDaGravacao(operacao) {
  let devedorId = "";
  const parar = new Error("Só consulta.");
  const anotar = (dados) => {
    devedorId = dados?.devedorId || "";
    throw parar;
  };
  try {
    await operacao({
      get: async (ref) => {
        const doc = await ref.get({ source: "server" });
        if (ref.parent.id === "processos") anotar(doc.data());
        return doc;
      },
      set: (_, dados) => anotar(dados),
      update: (_, dados) => anotar(dados),
    });
  } catch (error) {
    if (error !== parar) throw error;
  }
  return devedorId;
}

function armar(falha, lugar) {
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
  let falhou = false;
  const devedores = new Set();
  const chegouAoLugar = async (operacao) => {
    if (falhou || !lugar) return false;
    if (lugar.processo) return posicao === lugar.processo;
    devedores.add(await getDevedorDaGravacao(operacao));
    return devedores.size === lugar.devedor;
  };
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
    if (await chegouAoLugar(operacao)) {
      falhou = true;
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
        'Escolha a falha que ocorrerá na próxima gravação. Depois, use "Atualizar Um Devedor" ou "Atualizar Vários Devedores", com o arquivo "Situações variadas", ou "Desfazer Gravação", com o backup feito antes dela.',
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
    const lugar = INTERROMPEM.includes(falha)
      ? LUGARES[
          await abrirJanela({
            titulo: FALHAS[falha],
            paragrafos: [
              "Em que ponto da gravação? Com um só devedor, escolha o quarto processo.",
            ],
            botoes: Object.entries(LUGARES).map(([valor, { texto }]) => ({
              texto,
              valor,
            })),
          })
        ]
      : null;
    await desarmar();
    if (falha) armar(falha, lugar);
    const aviso = document.getElementById("falha-armada");
    if (aviso)
      aviso.textContent = falha
        ? `Escolhida: ${FALHAS[falha]}${
            lugar ? ` (${lugar.texto.toLowerCase()})` : ""
          }.`
        : "Nenhuma falha escolhida.";
    if (falha) showToast(`Falha escolhida: ${FALHAS[falha]}.`, "info");
  });
  grade.appendChild(cartao);
}
