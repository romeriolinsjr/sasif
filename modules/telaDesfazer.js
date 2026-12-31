// ==================================================================
// Módulo: telaDesfazer.js
// Responsabilidade: "Desfazer Gravação": abrir o backup de um devedor, mostrar o
// que mudou desde ele, para aprovação processo a processo, e conduzir a volta:
// novo backup, confirmação, andamento e resultado. Quem compara e grava é
// desfazerGravacao.js.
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
import {
  fazerBackupDoDevedor,
  lerBackupDoDevedor,
  montarAvisoDoBackup,
} from "./backupDevedor.js";
import { NOMES_DOS_BLOCOS } from "./comparacaoConferencia.js";
import { renderConferenciaPjePage } from "./conferenciaPje.js";
import {
  calcularTotaisAoDesfazer,
  compararComBackup,
  conferirDesfeito,
  descreverAlterados,
  desfazer,
  lerSituacaoAtual,
  listarPropostasDeDesfazer,
} from "./desfazerGravacao.js";
import {
  baixarRelatorio,
  montarResultado,
  montarTabelaDeDiferenca,
} from "./relatorioConferencia.js";
import * as state from "./state.js";
import {
  escaparTexto,
  formatProcessoForDisplay,
  somarDividas,
} from "./utils.js";

/**
 * A comparação aberta: "linhas" por identificador do processo, as "marcadas" e as
 * que vieram marcadas ("padrao").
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
    const backup = lerBackupDoDevedor(await file.text());
    renderComparacao(
      backup,
      compararComBackup(backup, await lerSituacaoAtual(backup))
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
 * @param {Set<string>|null} [aprovadas] - Depois de uma gravação, os processos que
 * estavam marcados: o que o usuário tinha desmarcado continua assim.
 */
function renderComparacao(backup, comparacao, aprovadas = null) {
  const { linhas, novos, banco } = comparacao;
  const padrao = new Set(
    linhas
      .filter(
        ({ id, impedimento, alterados }) =>
          !impedimento &&
          alterados.length === 0 &&
          (!aprovadas || aprovadas.has(id))
      )
      .map(({ id }) => id)
  );
  tela = {
    backup,
    comparacao,
    linhas: new Map(linhas.map((linha) => [linha.id, linha])),
    padrao,
    marcadas: new Set(padrao),
  };

  pageTitle.textContent = "Desfazer Gravação";
  document.title = "SASIF | Desfazer Gravação";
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

  contentArea.innerHTML = `
    <div id="desfazer-tela">
      <div class="dashboard-actions">
        <button id="desfazer-voltar" class="btn-secondary">← Voltar</button>
      </div>
      <p id="desfazer-orientacao" class="conf-orientacao"></p>
      <div class="detail-card">
        <h2>${escaparTexto(banco.devedor.razaoSocial)}</h2>
        <p class="conf-nota">Backup de ${new Date(
          backup.info.geradoEm
        ).toLocaleString("pt-BR")}, com ${
          backup.processos.length
        } processo(s). Voltam só o status, o motivo, o tipo, o piloto, o valor, a data do cálculo e as CDAs. Nada é excluído.</p>
      </div>
      ${grupo(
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
      )}
      <div class="conf-rodape">
        <span id="desfazer-contagem"></span>
        <button id="desfazer-nenhum" class="btn-secondary">Desmarcar todos</button>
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
    atualizarMarcacao();
  });
  document.getElementById("desfazer-nenhum").addEventListener("click", () => {
    tela.marcadas.clear();
    atualizarMarcacao();
  });
  document
    .getElementById("desfazer-gravar")
    .addEventListener("click", iniciarGravacao);
  document.getElementById("desfazer-voltar").addEventListener("click", () => {
    if (podeSairDaPagina()) renderConferenciaPjePage();
  });
  atualizarMarcacao();
  contentArea.scrollTop = 0;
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
  const total = getMarcadas().length;
  document.getElementById("desfazer-contagem").textContent =
    `${total} processo(s) marcado(s)`;
  document.getElementById("desfazer-gravar").disabled = total === 0;
  document.getElementById("desfazer-orientacao").innerHTML =
    montarOrientacao(total);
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
    const carimbo = carimboDeHora();
    const nomeDoBackup = `backup-devedor-antes-de-desfazer-${carimbo}.json`;
    const backupFeito = await fazerBackupDoDevedor(
      tela.comparacao.banco.devedor.id,
      nomeDoBackup,
      listarPropostasDeDesfazer(marcadas)
    );
    if (!backupFeito) return;
    if (!(await confirmarGravacao(marcadas, nomeDoBackup))) {
      showToast("Operação cancelada. Nada foi alterado.", "info");
      return;
    }
    await gravarEMostrar(marcadas, carimbo, nomeDoBackup);
  } finally {
    hideLoadingOverlay();
    gravando = false;
  }
}

function confirmarGravacao(marcadas, nomeDoBackup) {
  const { antes, depois } = calcularTotaisAoDesfazer(tela.comparacao, marcadas);
  const alteradas = marcadas.filter((l) => l.alterados.length > 0);
  const itens = marcadas.flatMap((l) => l.itens);
  const conteudo = document.createElement("div");
  conteudo.innerHTML = `<div class="conf-resumo">
      <p><strong>${marcadas.length} processo(s) voltam ao que eram no backup.</strong></p>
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
      ${montarTabelaDeDiferenca(
        antes,
        depois,
        tela.comparacao.banco.exequentes
      )}
    </div>
    ${montarAvisoDoBackup(nomeDoBackup)}`;
  return abrirJanela({
    titulo: `Desfazer em ${marcadas.length} processo(s)?`,
    conteudo,
    botoes: [
      { texto: "Cancelar", valor: false, classe: "btn-secondary" },
      { texto: "O backup foi salvo. Desfazer", valor: true },
    ],
  });
}

async function gravarEMostrar(marcadas, carimbo, nomeDoBackup) {
  const { backup, comparacao } = tela;
  const { banco, linhas, novos } = comparacao;
  const { antes, depois } = calcularTotaisAoDesfazer(comparacao, marcadas);
  const gravacao = {
    linhas,
    exequentes: banco.exequentes,
    razaoSocial: banco.devedor.razaoSocial,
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
    await desfazer(comparacao, marcadas, (feitos, total) =>
      updateLoadingOverlay(
        Math.round((feitos / total) * 100),
        `Desfazendo: ${feitos} de ${total} processos. Não feche esta página.`
      )
    )
  );

  let nova = null;
  showLoadingOverlay("Conferindo o que foi gravado. Não feche esta página.");
  try {
    const final = await conferirDesfeito(backup, marcadas, gravacao.resultados);
    nova = final.comparacao;
    gravacao.avisos = final.avisos;
    gravacao.somas.push(somarDividas(nova.banco.processos));
  } catch (error) {
    console.error("Erro na comparação final:", error);
    gravacao.erroFinal = explicarErro(error);
  }
  if (novos.length > 0)
    gravacao.avisos.push(
      `Cadastrados depois do backup, continuam no SASIF, para decisão manual: ${novos
        .map(({ numero }) => formatProcessoForDisplay(numero))
        .join(", ")}.`
    );
  gravacao.somaDosGravados = calcularTotaisAoDesfazer(
    comparacao,
    marcadas.filter(
      ({ itens }) => gravacao.resultados.get(itens[0]).resultado === "gravado"
    )
  ).depois;
  gravacao.fim = new Date();
  baixarRelatorio(gravacao);
  hideLoadingOverlay();

  const tudoGravado = [...gravacao.resultados.values()].every(
    ({ resultado }) => resultado === "gravado"
  );
  await abrirJanela({
    titulo: gravacao.interrupcao
      ? "A operação foi interrompida"
      : tudoGravado
        ? "Gravação desfeita"
        : "Gravação desfeita, com itens a conferir",
    conteudo: montarResultado(gravacao),
    botoes: [{ texto: "Fechar", valor: true }],
  });

  // A comparação antiga não serve mais: mostra a nova ou volta à página anterior.
  definirPerguntaAoSair(null);
  if (nova)
    renderComparacao(backup, nova, new Set(marcadas.map(({ id }) => id)));
  else renderConferenciaPjePage();
}
