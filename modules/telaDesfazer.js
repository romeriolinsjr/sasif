// ==================================================================
// Módulo: telaDesfazer.js
// Responsabilidade: "Desfazer Gravação": abrir o backup de um devedor, ou o
// parcial, com vários, mostrar o que mudou desde ele, para aprovação processo a
// processo, e conduzir a volta: novo backup, confirmação, andamento e resultado.
// Quem compara e grava é desfazerGravacao.js.
// ==================================================================

import { auth } from "./firebase.js";
import {
  contentArea,
  pageTitle,
  showToast,
  showLoadingOverlay,
  updateLoadingOverlay,
  hideLoadingOverlay,
} from "./ui.js";
import { definirPerguntaAoSair, podeSairDaPagina } from "./navigation.js";
import { abrirJanela, carimboDeHora, explicarErro } from "./configuracoes.js";
import { fazerBackup, lerBackup, montarAvisoDoBackup } from "./backupDevedor.js";
import { NOMES_DOS_BLOCOS } from "./comparacaoConferencia.js";
import { renderConferenciaPjePage } from "./conferenciaPje.js";
import {
  calcularTotaisAoDesfazer,
  compararPartes,
  conferirDesfeito,
  descreverAlterados,
  desfazer,
  listarPropostasDeDesfazer,
} from "./desfazerGravacao.js";
import {
  anotarComparacaoFinal,
  baixarRelatorio,
  montarResultado,
  temItensAConferir,
  montarTabelaDeDiferenca,
  montarTabelaPorDevedor,
} from "./relatorioConferencia.js";
import * as state from "./state.js";
import {
  escaparTexto,
  formatCurrency,
  formatProcessoForDisplay,
} from "./utils.js";

/**
 * A comparação aberta: um bloco por devedor do backup, com a "parte" e a
 * "comparacao"; as "linhas" de todos, por identificador do processo; as "marcadas"
 * e as que vieram marcadas ("padrao"). Com "varios" devedores, a tela começa
 * desmarcada e tem o filtro "devedor", que é a posição do bloco.
 */
let tela = null;
/** Enquanto grava, não se pode sair da página. */
let gravando = false;

const ehAdministrador = () =>
  state.currentUserProfile?.perfil === "administrador";

// ==================================================================
// ABERTURA DO ARQUIVO
// ==================================================================

export function escolherBackupDoDevedor() {
  if (!ehAdministrador()) return;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json";
  input.addEventListener("change", () => {
    if (input.files[0]) abrirArquivo(input.files[0]);
  });
  input.click();
}

async function abrirArquivo(file) {
  showLoadingOverlay("Comparando o backup com o SASIF...");
  try {
    const backup = lerBackup(await file.text());
    const { partes } = backup;
    const blocos = [];
    await compararPartes(partes, (bloco) => {
      if (bloco) blocos.push(bloco);
      if (partes.length > 1)
        updateLoadingOverlay(
          Math.round((blocos.length / partes.length) * 100),
          `Comparando o backup: ${blocos.length} de ${partes.length} devedores...`
        );
    });
    // Sem nenhum devedor identificado, não há o que mostrar.
    if (blocos.every(({ impedimento }) => impedimento))
      throw new Error(
        partes.length > 1
          ? "Nenhum dos devedores deste backup está cadastrado."
          : blocos[0].impedimento
      );
    renderComparacao(
      backup,
      partes.map((parte) => blocos.find((bloco) => bloco.parte === parte))
    );
  } catch (error) {
    console.error("Erro ao abrir o backup do devedor:", error);
    hideLoadingOverlay();
    await abrirJanela({
      titulo: "O arquivo não foi aberto",
      paragrafos: [`Arquivo: ${file.name}`, explicarErro(error), "Nada foi alterado."],
      botoes: [{ texto: "Fechar", valor: true }],
    });
  } finally {
    hideLoadingOverlay();
  }
}

// ==================================================================
// MARCAÇÃO
// ==================================================================

const getDependenciasDesmarcadas = (linha) =>
  linha.dependencias.filter(({ id }) => !estaMarcada(tela.linhas.get(id)));

/** Se o processo voltaria: marcado e com tudo de que depende também marcado. */
function estaMarcada(linha) {
  return (
    !linha.impedimento &&
    tela.marcadas.has(linha.id) &&
    getDependenciasDesmarcadas(linha).length === 0
  );
}

const getMarcadas = () => [...tela.linhas.values()].filter(estaMarcada);

const getBlocosVisiveis = () =>
  tela.devedor === "" ? tela.blocos : [tela.blocos[tela.devedor]];

const getLinhasVisiveis = () =>
  getBlocosVisiveis().flatMap(({ comparacao }) => comparacao?.linhas || []);

/**
 * Com vários devedores: marca os processos visíveis e diz quais ficaram de fora e
 * por quê. O alterado por outro caminho e o impedido nunca entram; o que depende de
 * outro só entra se o outro já estiver marcado ou entrar junto.
 */
function marcarVisiveis() {
  const restantes = getLinhasVisiveis().filter((l) => !estaMarcada(l));
  const impedidos = restantes.filter((l) => l.impedimento).length;
  const alterados = restantes.filter(
    (l) => !l.impedimento && l.alterados.length > 0
  ).length;
  const candidatos = restantes.filter(
    (l) => !l.impedimento && l.alterados.length === 0
  );
  const escolhidos = new Set(candidatos);
  let retirou = true;
  while (retirou) {
    retirou = false;
    escolhidos.forEach((linha) => {
      const falta = linha.dependencias.some(({ id }) => {
        const outra = tela.linhas.get(id);
        return !escolhidos.has(outra) && !estaMarcada(outra);
      });
      if (falta) {
        escolhidos.delete(linha);
        retirou = true;
      }
    });
  }
  const dependentes = candidatos.length - escolhidos.size;
  escolhidos.forEach(({ id }) => tela.marcadas.add(id));
  const deFora = [
    [alterados, "alterado(s) depois do backup por outro caminho: marque um a um os que devem voltar"],
    [impedidos, "impedido(s): o motivo está em cada um"],
    [dependentes, "que só volta(m) junto com outro, que não foi marcado: marque antes o processo indicado em cada um"],
  ].filter(([quantidade]) => quantidade > 0);
  tela.resultadoDaMarcacao = `${escolhidos.size} processo(s) marcado(s) agora.${
    deFora.length > 0
      ? ` Ficaram de fora ${impedidos + alterados + dependentes}: ${deFora
          .map(([quantidade, motivo]) => `${quantidade} ${motivo}`)
          .join("; ")}.`
      : ""
  }`;
  atualizarMarcacao();
}

function desmarcarVisiveis() {
  getLinhasVisiveis().forEach(({ id }) => tela.marcadas.delete(id));
  tela.resultadoDaMarcacao = "";
  atualizarMarcacao();
}

/**
 * Com vários devedores, quem ficou sem o processo de que depende perde a marcação:
 * não pode voltar a ser marcado sozinho quando o outro for marcado.
 */
function retirarBloqueadas() {
  const validas = new Set(getMarcadas().map(({ id }) => id));
  tela.marcadas.forEach((id) => {
    if (!validas.has(id)) tela.marcadas.delete(id);
  });
}

const telaEstaAberta = () =>
  tela !== null && document.getElementById("desfazer-tela") !== null;

const marcacaoMudou = () =>
  tela.marcadas.size !== tela.padrao.size ||
  [...tela.marcadas].some((id) => !tela.padrao.has(id));

function perguntarAntesDeSair() {
  if (gravando) return false;
  return (
    !telaEstaAberta() ||
    !marcacaoMudou() ||
    confirm("As marcações feitas nesta tela serão perdidas. Deseja sair?")
  );
}

/** Ao fechar ou recarregar a aba. Quem saiu da conta não é impedido. */
function avisarAoFechar(evento) {
  if (!telaEstaAberta()) {
    window.removeEventListener("beforeunload", avisarAoFechar);
    return;
  }
  if (auth.currentUser && (gravando || marcacaoMudou())) {
    evento.preventDefault();
    evento.returnValue = "";
  }
}

// ==================================================================
// TELA
// ==================================================================

/**
 * Mostra a comparação.
 * @param {object} backup - O resultado de "lerBackup".
 * @param {{parte: object, comparacao: object|null, impedimento: string}[]} blocos
 * @param {Set<string>|null} [aprovadas] - Depois de uma gravação, os processos que
 * estavam marcados: o que o usuário tinha desmarcado continua assim.
 */
function renderComparacao(backup, blocos, aprovadas = null) {
  const varios = backup.partes.length > 1;
  const linhas = blocos.flatMap(({ comparacao }) => comparacao?.linhas || []);
  const padrao = new Set(
    linhas
      .filter(
        ({ id, impedimento, alterados }) =>
          !impedimento &&
          alterados.length === 0 &&
          // Com vários devedores, só o que o usuário já tinha marcado.
          (aprovadas ? aprovadas.has(id) : !varios)
      )
      .map(({ id }) => id)
  );
  tela = {
    backup,
    blocos,
    varios,
    devedor: "",
    resultadoDaMarcacao: "",
    linhas: new Map(linhas.map((linha) => [linha.id, linha])),
    padrao,
    marcadas: new Set(padrao),
  };
  if (varios) {
    retirarBloqueadas();
    tela.padrao = new Set(tela.marcadas);
  }

  pageTitle.textContent = "Desfazer Gravação";
  document.title = "SASIF | Desfazer Gravação";
  contentArea.innerHTML = `
    <div id="desfazer-tela">
      <div class="dashboard-actions">
        <button id="desfazer-voltar" class="btn-secondary">← Voltar</button>
      </div>
      <p id="desfazer-orientacao" class="conf-orientacao"></p>
      <div class="detail-card">
        <h2>${
          varios
            ? `${blocos.length} devedores neste backup`
            : escaparTexto(blocos[0].comparacao.banco.devedor.razaoSocial)
        }</h2>
        <p class="conf-nota">Backup de ${new Date(
          backup.info.geradoEm
        ).toLocaleString("pt-BR")}, com ${backup.partes.reduce(
          (total, { processos }) => total + processos.length,
          0
        )} processo(s). Voltam só o status, o motivo, o tipo, o piloto, o valor, a data do cálculo e as CDAs. Nada é excluído.</p>
      </div>
      ${
        varios
          ? `<div class="conf-barra">
        <label>Devedor <select id="desfazer-devedor"><option value="">Todos</option>${blocos
          .map(
            (bloco, i) =>
              `<option value="${i}">${escaparTexto(getNomeDoDevedor(bloco))}</option>`
          )
          .join("")}</select></label>
        <button id="desfazer-marcar" class="btn-secondary">Marcar os visíveis</button>
        <button id="desfazer-desmarcar" class="btn-secondary">Desmarcar os visíveis</button>
      </div>
      <p id="desfazer-de-fora" class="painel-avisos conf-referencia" role="status" hidden></p>
      ${blocos.map(montarDevedor).join("")}`
          : montarGrupos(blocos[0].comparacao)
      }
      <div class="conf-rodape">
        <span id="desfazer-contagem"></span>
        ${
          varios
            ? ""
            : '<button id="desfazer-nenhum" class="btn-secondary">Desmarcar todos</button>'
        }
        <button id="desfazer-gravar" class="btn-primary">Desfazer nos processos marcados</button>
      </div>
    </div>`;

  definirPerguntaAoSair(perguntarAntesDeSair);
  window.addEventListener("beforeunload", avisarAoFechar);
  document.getElementById("desfazer-tela").addEventListener("change", (e) => {
    const { linha } = e.target.dataset;
    if (!linha) return;
    if (e.target.checked) tela.marcadas.add(linha);
    else tela.marcadas.delete(linha);
    tela.resultadoDaMarcacao = "";
    atualizarMarcacao();
  });
  document.getElementById("desfazer-nenhum")?.addEventListener("click", () => {
    tela.marcadas.clear();
    atualizarMarcacao();
  });
  document
    .getElementById("desfazer-devedor")
    ?.addEventListener("change", (e) => {
      tela.devedor = e.target.value;
      tela.resultadoDaMarcacao = "";
      document.querySelectorAll("#desfazer-tela .conf-devedor").forEach((bloco) => {
        bloco.hidden = tela.devedor !== "" && bloco.dataset.devedor !== tela.devedor;
      });
      atualizarMarcacao();
    });
  document
    .getElementById("desfazer-marcar")
    ?.addEventListener("click", marcarVisiveis);
  document
    .getElementById("desfazer-desmarcar")
    ?.addEventListener("click", desmarcarVisiveis);
  document
    .getElementById("desfazer-gravar")
    .addEventListener("click", iniciarGravacao);
  document.getElementById("desfazer-voltar").addEventListener("click", () => {
    if (podeSairDaPagina()) renderConferenciaPjePage();
  });
  atualizarMarcacao();
  contentArea.scrollTop = 0;
}

/** O do SASIF; se o devedor não está mais cadastrado, o do backup. */
const getNomeDoDevedor = ({ parte, comparacao }) =>
  comparacao?.banco.devedor.razaoSocial || parte.devedor.razaoSocial || "";

/** O bloco de um devedor, no backup com vários. */
function montarDevedor(bloco, indice) {
  const { comparacao, impedimento } = bloco;
  const linhas = comparacao?.linhas || [];
  const semMudanca =
    comparacao &&
    linhas.length + comparacao.novos.length + comparacao.banco.ausentes.length === 0;
  return `<details class="conf-devedor" data-devedor="${indice}" ${
    semMudanca ? "" : "open"
  }>
      <summary><strong>${escaparTexto(getNomeDoDevedor(bloco))}</strong>
        <span data-contagem="${indice}"></span>
        <span class="conf-divida" data-divida="${indice}"></span></summary>
      ${
        impedimento
          ? `<p class="conf-impedimento">${escaparTexto(
              impedimento
            )} Nada dele pode voltar. Os demais não são afetados.</p>`
          : linhas.length === 0
            ? '<p class="conf-nota">Não há o que desfazer neste devedor.</p>'
            : ""
      }
      ${comparacao ? montarGrupos(comparacao) : ""}
    </details>`;
}

/** Os processos de um devedor, separados pelo que se pode fazer com cada um. */
function montarGrupos({ linhas, novos, banco }) {
  const grupo = (titulo, classe, itens, montar) =>
    itens.length === 0
      ? ""
      : `<details class="conf-grupo ${classe}" open><summary>${titulo} (${
          itens.length
        })</summary>${itens.map(montar).join("")}</details>`;
  const soLista = ({ numero, resumo }) =>
    `<div class="conf-linha"><div class="conf-processo"><strong>${escaparTexto(
      formatProcessoForDisplay(numero)
    )}</strong> <span>${escaparTexto(resumo)}</span></div></div>`;
  return `${grupo(
        "Impedidos",
        "conf-impedidos",
        linhas.filter((l) => l.impedimento),
        montarLinha
      )}
      ${grupo(
        "Alterados depois do backup, por outro caminho",
        "conf-decisao",
        linhas.filter((l) => !l.impedimento && l.alterados.length > 0),
        montarLinha
      )}
      ${grupo(
        "Alterados pela gravação",
        "conf-prontos",
        linhas.filter((l) => !l.impedimento && l.alterados.length === 0),
        montarLinha
      )}
      ${grupo(
        "Cadastrados depois do backup: só lista, para decisão manual",
        "",
        novos.map((novo) => ({
          ...novo,
          resumo: `${novo.resumo} · ${
            novo.pelaGravacao
              ? "consta desta gravação"
              : "cadastrado por outro caminho"
          }`,
        })),
        soLista
      )}
      ${grupo(
        "Constam do backup, mas não estão mais neste devedor: só lista",
        "",
        banco.ausentes.map(({ numero, excluido }) => ({
          numero,
          resumo: excluido ? "Excluído" : "Está hoje em outro devedor",
        })),
        soLista
      )}`;
}

function montarLinha(linha) {
  const id = escaparTexto(linha.id);
  const aviso = (texto) => `<p class="conf-aviso">⚠ ${escaparTexto(texto)}</p>`;
  return `<div class="conf-linha">
      <label class="conf-processo"><input type="checkbox" data-linha="${id}" ${
        linha.impedimento ? "disabled" : ""
      }> <strong>${escaparTexto(
        formatProcessoForDisplay(linha.numero)
      )}</strong> <span>${escaparTexto(linha.resumo)}</span></label>
      ${
        linha.impedimento
          ? `<p class="conf-impedimento">${escaparTexto(linha.impedimento)}</p>`
          : ""
      }
      ${linha.alterados.length > 0 ? aviso(descreverAlterados(linha)) : ""}
      ${linha.avisos.map(aviso).join("")}
      <p class="conf-bloqueio" data-bloqueio="${id}" hidden></p>
      ${linha.itens
        .map(
          (item) => `<div class="conf-item">
        <strong>${NOMES_DOS_BLOCOS[item.bloco]}</strong>
        <div class="conf-dados"><dl>
          <div><dt>No SASIF</dt><dd>${escaparTexto(item.banco)}</dd></div>
          <div><dt>Volta a</dt><dd>${escaparTexto(item.proposto)}</dd></div>
        </dl></div>
      </div>`
        )
        .join("")}
    </div>`;
}

/** Atualiza só as caixas e os avisos: a lista não é redesenhada. */
function atualizarMarcacao() {
  if (tela.varios) retirarBloqueadas();
  document.querySelectorAll("#desfazer-tela [data-linha]").forEach((caixa) => {
    const linha = tela.linhas.get(caixa.dataset.linha);
    if (linha.impedimento) return;
    const desmarcadas = getDependenciasDesmarcadas(linha);
    caixa.checked = estaMarcada(linha);
    caixa.disabled = desmarcadas.length > 0;
    const bloqueio = caixa
      .closest(".conf-linha")
      .querySelector("[data-bloqueio]");
    bloqueio.hidden = desmarcadas.length === 0;
    bloqueio.textContent = `Só pode voltar junto com: ${desmarcadas
      .map(({ nome }) => nome)
      .join(", ")}.`;
  });
  const marcadas = getMarcadas();
  const total = marcadas.length;
  document.getElementById("desfazer-contagem").textContent =
    `${total} processo(s) marcado(s)${
      tela.varios ? `, de ${getBlocosDasLinhas(marcadas).length} devedor(es)` : ""
    }`;
  document.getElementById("desfazer-gravar").disabled = total === 0;
  document.getElementById("desfazer-orientacao").innerHTML =
    montarOrientacao(total);
  if (tela.varios) atualizarDevedores(marcadas);
}

/** Os devedores a que as linhas pertencem. */
function getBlocosDasLinhas(linhas) {
  const escolhidas = new Set(linhas);
  return tela.blocos.filter(({ comparacao }) =>
    comparacao?.linhas.some((linha) => escolhidas.has(linha))
  );
}

/** A contagem e a dívida de cada devedor e o que ficou de fora da marcação. */
function atualizarDevedores(marcadas) {
  const escolhidas = new Set(marcadas);
  tela.blocos.forEach(({ comparacao }, i) => {
    if (!comparacao) return;
    const { linhas } = comparacao;
    const doDevedor = linhas.filter((linha) => escolhidas.has(linha));
    const { antes, depois } = calcularTotaisAoDesfazer(comparacao, doDevedor);
    document.querySelector(`[data-contagem="${i}"]`).textContent =
      `Com mudança: ${linhas.length} · Marcados: ${doDevedor.length}`;
    document.querySelector(`[data-divida="${i}"]`).textContent =
      `Dívida: ${formatCurrency(antes.total)} → ${formatCurrency(depois.total)}`;
  });
  const deFora = document.getElementById("desfazer-de-fora");
  deFora.hidden = tela.resultadoDaMarcacao === "";
  deFora.textContent = tela.resultadoDaMarcacao;
}

/** Diz, numa frase, como está a comparação e o que fazer. */
function montarOrientacao(total) {
  const linhas = [...tela.linhas.values()];
  if (linhas.length === 0)
    return "<strong>Não há o que desfazer.</strong> Os processos deste backup estão no SASIF como estavam nele.";
  const depois = linhas.filter(
    (l) => !l.impedimento && l.alterados.length > 0
  ).length;
  const impedidos = linhas.filter((l) => l.impedimento).length;
  if (tela.varios)
    return `<strong>Este backup tem vários devedores; por isso, nada vem marcado.</strong> Marque os processos que devem voltar, um a um ou pelo botão "Marcar os visíveis", que vale para o devedor escolhido no filtro, ou para todos. Depois, clique em "Desfazer nos processos marcados", no fim da tela.<br>Se houver mais de um backup, use primeiro o mais novo e, depois, o anterior.<br>${linhas.length} processo(s) com mudança desde o backup. ${total} marcado(s). ${depois} com outra alteração, feita por outro caminho. ${impedidos} impedido(s).`;
  return `<strong>${linhas.length} processo(s) com mudança desde o backup. ${total} marcado(s).${
    impedidos > 0 ? ` ${impedidos} impedido(s).` : ""
  }</strong> ${
    depois > 0
      ? `Em ${depois}, houve também outra alteração; eles vêm desmarcados. Marque só os que devem voltar. `
      : ""
  }Confira e clique em "Desfazer nos processos marcados", no fim da tela.`;
}

// ==================================================================
// GRAVAÇÃO
// ==================================================================

/**
 * Novo backup, confirmação, gravação, comparação final e relatório, nesta ordem,
 * que não deve mudar. Sem o backup, nada é gravado.
 */
async function iniciarGravacao() {
  if (gravando || !ehAdministrador()) return;
  const marcadas = getMarcadas();
  if (marcadas.length === 0) return;
  gravando = true;
  try {
    // O novo backup é do mesmo tipo do que foi aberto.
    const { parcial } = tela.backup;
    const blocos = getBlocosDasLinhas(marcadas);
    const carimbo = carimboDeHora();
    const nomeDoBackup = `backup-${
      parcial ? "parcial" : "devedor"
    }-antes-de-desfazer-${carimbo}.json`;
    const backupFeito = await fazerBackup({
      devedores: blocos.map(({ comparacao }) => comparacao.banco.devedor),
      parcial,
      nomeDoArquivo: nomeDoBackup,
      propostas: listarPropostasDeDesfazer(marcadas),
    });
    if (!backupFeito) return;
    if (!(await confirmarGravacao(marcadas, blocos, nomeDoBackup))) {
      showToast("Operação cancelada. Nada foi alterado.", "info");
      return;
    }
    await gravarEMostrar(marcadas, blocos, carimbo, nomeDoBackup);
  } finally {
    hideLoadingOverlay();
    gravando = false;
  }
}

/** Os exequentes cadastrados, que são os mesmos para todos os devedores. */
const getExequentes = (blocos) => blocos[0].comparacao.banco.exequentes;

const getComparacoes = (blocos) => blocos.map(({ comparacao }) => comparacao);

function confirmarGravacao(marcadas, blocos, nomeDoBackup) {
  const { antes, depois } = calcularTotaisAoDesfazer(
    getComparacoes(blocos),
    marcadas
  );
  const alteradas = marcadas.filter((l) => l.alterados.length > 0);
  const itens = marcadas.flatMap((l) => l.itens);
  const conteudo = document.createElement("div");
  conteudo.innerHTML = `<div class="conf-resumo">
      <p><strong>${marcadas.length} processo(s)${
        tela.varios ? `, de ${blocos.length} devedor(es),` : ""
      } voltam ao que eram no backup.</strong></p>
      <ul>${Object.entries(NOMES_DOS_BLOCOS)
        .map(([bloco, nome]) => [
          nome,
          itens.filter((item) => item.bloco === bloco).length,
        ])
        .filter(([, quantidade]) => quantidade > 0)
        .map(([nome, quantidade]) => `<li>${nome}: ${quantidade}</li>`)
        .join("")}</ul>
      ${
        alteradas.length > 0
          ? `<p class="conf-aviso">⚠ Marcados com alteração feita por outro caminho (${
              alteradas.length
            }): ${escaparTexto(
              alteradas.map((l) => formatProcessoForDisplay(l.numero)).join(", ")
            )}.</p>`
          : ""
      }
      ${tela.varios ? montarTotaisPorDevedor(marcadas, blocos) : ""}
      ${montarTabelaDeDiferenca(antes, depois, getExequentes(blocos))}
    </div>
    ${montarAvisoDoBackup(nomeDoBackup, tela.backup.parcial)}`;
  return abrirJanela({
    titulo: `Desfazer em ${marcadas.length} processo(s)?`,
    conteudo,
    botoes: [
      { texto: "Cancelar", valor: false, classe: "btn-secondary" },
      { texto: "O backup foi salvo. Desfazer", valor: true },
    ],
  });
}

function montarTotaisPorDevedor(marcadas, blocos) {
  return montarTabelaPorDevedor(
    blocos.map((bloco) => ({
      nome: getNomeDoDevedor(bloco),
      ...calcularTotaisAoDesfazer(
        bloco.comparacao,
        marcadas.filter((linha) => bloco.comparacao.linhas.includes(linha))
      ),
    }))
  );
}

async function gravarEMostrar(marcadas, blocos, carimbo, nomeDoBackup) {
  const { backup, varios } = tela;
  const comparacoes = getComparacoes(blocos);
  const { antes, depois } = calcularTotaisAoDesfazer(comparacoes, marcadas);
  const nomes = new Map(
    tela.blocos.flatMap((bloco) =>
      (bloco.comparacao?.linhas || []).map((linha) => [
        linha,
        getNomeDoDevedor(bloco),
      ])
    )
  );
  const gravacao = {
    linhas: [...tela.linhas.values()],
    exequentes: getExequentes(blocos),
    variosDevedores: varios,
    getDevedor: (linha) => nomes.get(linha),
    devedores: blocos.map((bloco) => {
      const doDevedor = marcadas.filter((linha) =>
        bloco.comparacao.linhas.includes(linha)
      );
      const totais = calcularTotaisAoDesfazer(bloco.comparacao, doDevedor);
      return {
        nome: getNomeDoDevedor(bloco),
        itens: doDevedor.flatMap(({ itens }) => itens),
        somas: [totais.antes, totais.depois],
        erroFinal: "",
      };
    }),
    informacoes: [
      [
        "Backup desfeito",
        `De ${new Date(backup.info.geradoEm).toLocaleString("pt-BR")}`,
      ],
    ],
    nomeDoBackup,
    nomeDoRelatorio: `relatorio-desfazer-${carimbo}.csv`,
    inicio: new Date(),
    avisos: [],
    somas: [antes, depois],
    erroFinal: "",
    comoRetomar:
      "O que já voltou não aparecerá mais. O que falta aparecerá para marcar.",
  };

  showLoadingOverlay("Iniciando a gravação...");
  Object.assign(
    gravacao,
    await desfazer(comparacoes, marcadas, (feitos, total) =>
      updateLoadingOverlay(
        Math.round((feitos / total) * 100),
        `Desfazendo: ${feitos} de ${total} processos. Não feche esta página.`
      )
    )
  );

  showLoadingOverlay("Conferindo o que foi gravado. Não feche esta página.");
  const final = await conferirDesfeito(
    blocos,
    marcadas,
    gravacao.resultados,
    (feitos, total) => {
      if (varios)
        updateLoadingOverlay(
          Math.round((feitos / total) * 100),
          `Conferindo o que foi gravado: ${feitos} de ${total} devedores. Não feche esta página.`
        );
    }
  );
  anotarComparacaoFinal(gravacao, final, blocos);
  const novos = comparacoes.flatMap((comparacao) => comparacao.novos);
  if (novos.length > 0)
    gravacao.avisos.push(
      `Cadastrados depois do backup, continuam no SASIF, para decisão manual: ${novos
        .map(({ numero }) => formatProcessoForDisplay(numero))
        .join(", ")}.`
    );
  gravacao.somaDosGravados = calcularTotaisAoDesfazer(
    comparacoes,
    marcadas.filter(
      ({ itens }) => gravacao.resultados.get(itens[0]).resultado === "gravado"
    )
  ).depois;
  gravacao.fim = new Date();
  baixarRelatorio(gravacao);
  hideLoadingOverlay();

  await abrirJanela({
    titulo: gravacao.interrupcao
      ? "A operação foi interrompida"
      : temItensAConferir(gravacao)
        ? "Gravação desfeita, com itens a conferir"
        : "Gravação desfeita",
    conteudo: montarResultado(gravacao),
    botoes: [{ texto: "Fechar", valor: true }],
  });

  // A comparação antiga não serve mais: mostra a nova ou volta à página anterior.
  definirPerguntaAoSair(null);
  if (gravacao.erroFinal) renderConferenciaPjePage();
  else
    renderComparacao(
      backup,
      // Os devedores sem processos marcados não foram lidos de novo.
      tela.blocos.map((bloco) => final.novos.get(bloco) || bloco),
      new Set(marcadas.map(({ id }) => id))
    );
}
