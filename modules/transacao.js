// ==================================================================
// Módulo: transacao.js
// Responsabilidade: Gravação que lê e grava numa só operação e que, sem
// internet, dá erro, em vez de ficar pendente.
// ==================================================================

import { db } from "./firebase.js";

const LIMITE_DE_ESPERA_MS = 20000;

/** Recusa explicada ao usuário: nada foi gravado. */
export class Aviso extends Error {}

/**
 * Lê e grava numa só operação. Sem internet, dá erro, em vez de deixar a
 * gravação pendente. Se outra pessoa gravar ao mesmo tempo, o Firebase chama
 * "operacao" de novo, com os dados novos.
 */
export async function executarTransacao(operacao) {
  if (!navigator.onLine)
    throw new Aviso(
      "Sem internet: nada foi gravado. Tente de novo quando a conexão voltar."
    );
  let desistiu = false;
  const gravacao = db.runTransaction(async (transacao) => {
    await operacao(transacao);
    // O Firebase só grava depois daqui.
    if (desistiu) throw new Error("Tempo de espera esgotado.");
  });
  let relogio;
  const limite = new Promise((_, reject) => {
    relogio = setTimeout(() => {
      desistiu = true;
      reject(
        Object.assign(new Error("Tempo de espera esgotado."), {
          code: "tempo-esgotado",
        })
      );
    }, LIMITE_DE_ESPERA_MS);
  });
  return Promise.race([gravacao, limite]).finally(() => clearTimeout(relogio));
}
