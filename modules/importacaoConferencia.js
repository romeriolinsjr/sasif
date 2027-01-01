// ==================================================================
// Módulo: importacaoConferencia.js
// Responsabilidade: Abrir o arquivo de conferência preenchido, de um devedor, ou o
// de atualização, de vários, mostrar a comparação com o SASIF, para aprovação item
// a item, e conduzir a gravação: backup, confirmação, andamento e resultado. Quem
// grava é gravacaoConferencia.js.
// ==================================================================

import { auth } from "./firebase.js";
import {
  contentArea,
  pageTitle,
  showToast,
  exibirJanela,
  showLoadingOverlay,
  updateLoadingOverlay,
  hideLoadingOverlay,
} from "./ui.js";
import { definirPerguntaAoSair, podeSairDaPagina } from "./navigation.js";
import {
  abrirJanela,
  carimboDeHora,
  explicarErro,
} from "./configuracoes.js";
import { baixarCsv, renderConferenciaPjePage } from "./conferenciaPje.js";
import {
  compararDevedores,
  lerArquivoDeAtualizacao,
} from "./arquivoDeAtualizacao.js";
import {
  ALERTAS,
  ArquivoRecusado,
  NOMES_DOS_BLOCOS,
  calcularTotais,
  compararComBanco,
  lerArquivoDeConferencia,
  lerSituacaoNoBanco,
} from "./comparacaoConferencia.js";
import { descreverCda, digitoNaoConfere } from "./cdas.js";
import {
  conferirGravacao,
  gravarItens,
  listarPropostas,
} from "./gravacaoConferencia.js";
import { fazerBackup, montarAvisoDoBackup } from "./backupDevedor.js";
import {
  anotarComparacaoFinal,
  baixarRelatorio,
  formatarDiferenca,
  montarResultado,
  temItensAConferir,
  montarTabelaDeDiferenca,
  montarTabelaPorDevedor,
  semFormula,
  tabelarTotais,
} from "./relatorioConferencia.js";
import * as state from "./state.js";
import {
  escaparTexto,
  formatCNPJForDisplay,
  formatCurrency,
  formatProcessoForDisplay,
  getDiasDeBackupAntigo,
} from "./utils.js";

const GRUPOS = {
  impedidos: { titulo: "Impedidos", aberto: true },
  decisao: { titulo: "Precisam da sua decisão", aberto: true },
  prontos: { titulo: "Prontos", aberto: true },
  iguais: { titulo: "Já está assim", aberto: false },
  semProposta: { titulo: "Sem proposta no arquivo", aberto: false },
};

/**
 * A comparação aberta: um bloco por devedor, com o "conteudo" do arquivo e a
 * "comparacao"; as "linhas" exibidas, de todos eles; os "itens" por identificador;
 * os "marcados" pelo usuário; os que vieram marcados ("padrao") e o filtro em uso.
 * A "referencia", que é a data do backup de origem, só existe no arquivo de
 * atualização; "comparadaEm" é quando ele foi aberto, e "gravadaEm", a última
 * gravação feita nesta tela.
 */
let tela = null;
/** Enquanto grava, não se pode sair da página. */
let gravando = false;

// ==================================================================
// ABERTURA DO ARQUIVO
// ==================================================================

export const escolherArquivoDeConferencia = () =>
  escolherArquivo(compararArquivoDeConferencia);
export const escolherArquivoDeAtualizacao = () =>
  escolherArquivo(compararArquivoDeAtualizacao);

function escolherArquivo(comparar) {
  if (state.currentUserProfile?.perfil !== "administrador") return;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json";
  input.addEventListener("change", () => {
    if (input.files[0]) abrirArquivo(input.files[0], comparar);
  });
  input.click();
}

async function compararArquivoDeConferencia(texto) {
  const conteudo = lerArquivoDeConferencia(texto);
  showLoadingOverlay("Comparando com o SASIF...");
  const banco = await lerSituacaoNoBanco(conteudo);
  renderComparacao([{ conteudo, comparacao: compararComBanco(conteudo, banco) }]);
}

async function compararArquivoDeAtualizacao(texto) {
  const arquivo = lerArquivoDeAtualizacao(texto);
  showLoadingOverlay("Comparando com o SASIF...");
  const blocos = await compararDevedores(arquivo, (feitos, total) =>
    updateLoadingOverlay(
      Math.round((feitos / total) * 100),
      `Comparando: ${feitos} de ${total} devedores...`
    )
  );
  renderComparacao(blocos, { referencia: arquivo.referencia });
}

async function abrirArquivo(file, comparar) {
  showLoadingOverlay("Conferindo o arquivo...");
  try {
    await comparar(await file.text());
  } catch (error) {
    if (error instanceof ArquivoRecusado) {
      renderRecusa(file.name, error.problemas);
      return;
    }
    console.error("Erro ao abrir o arquivo:", error);
    showToast(
      `Não foi possível abrir o arquivo: ${explicarErro(error)}`,
      "error",
      null
    );
  } finally {
    hideLoadingOverlay();
  }
}

/** Mostra todos os problemas de uma vez, para corrigir o arquivo numa só passada. */
function renderRecusa(nome, problemas) {
  // No arquivo de atualização, uma linha com o nome abre os problemas do devedor.
  const montarTitulo = (devedor, anterior) =>
    devedor === undefined || devedor === anterior?.devedor
      ? ""
      : `<tr class="conf-recusa-devedor"><td colspan="3">${
          escaparTexto(devedor) || "Arquivo inteiro"
        }</td></tr>`;
  // Nele, o nome do campo só quebra a linha depois do ponto.
  const montarCampo = (devedor, campo) =>
    devedor === undefined
      ? escaparTexto(campo)
      : escaparTexto(campo).replaceAll(".", ".<wbr>");
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal-content modal-large">
      <h3>Arquivo recusado</h3>
      <p>O arquivo "${escaparTexto(nome)}" tem ${
        problemas.length
      } problema(s). Corrija todos e abra-o de novo. Nada foi alterado.</p>
      <table class="data-table conf-recusa">
        <thead><tr><th>Processo</th><th>Campo</th><th>Motivo</th></tr></thead>
        <tbody>${problemas
          .map(
            ({ devedor, processo, campo, motivo }, i) => `${montarTitulo(
              devedor,
              problemas[i - 1]
            )}<tr>
              <td>${escaparTexto(processo) || (devedor ? "(devedor)" : "(arquivo)")}</td>
              <td>${montarCampo(devedor, campo)}</td>
              <td>${escaparTexto(motivo)}</td></tr>`
          )
          .join("")}</tbody>
      </table>
    </div>`;
  exibirJanela(overlay, { soLeitura: true });
}

// ==================================================================
// MARCAÇÃO
// ==================================================================

/** Se o item seria gravado: marcado e, se depender de um piloto, com ele marcado. */
function estaMarcado(item) {
  return (
    item.estado === "pendente" &&
    tela.marcados.has(item.id) &&
    !estaBloqueado(item)
  );
}

/** O apenso cujo piloto foi desmarcado fica bloqueado, mas guarda a marcação. */
function estaBloqueado(item) {
  return Boolean(item.dependeDe) && !estaMarcado(tela.itens.get(item.dependeDe));
}

function marcacaoMudou() {
  return (
    tela.marcados.size !== tela.padrao.size ||
    [...tela.marcados].some((id) => !tela.padrao.has(id))
  );
}

const telaEstaAberta = () =>
  tela !== null && document.getElementById("conf-tela") !== null;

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
 * @param {{conteudo: object, comparacao: object, impedimento?: string}[]} blocos -
 * Um por devedor.
 * @param {object} [opcoes]
 * @param {Set<string>|null} [opcoes.aprovados] - Depois de uma gravação, os itens
 * que estavam marcados: o que o usuário tinha desmarcado continua assim.
 * @param {Date|null} [opcoes.referencia] - Só no arquivo de atualização.
 * @param {Date} [opcoes.comparadaEm] - Quando o arquivo foi aberto.
 * @param {Date|null} [opcoes.gravadaEm] - Depois de uma gravação.
 */
function renderComparacao(
  blocos,
  {
    aprovados = null,
    referencia = null,
    comparadaEm = new Date(),
    gravadaEm = null,
  } = {}
) {
  // No arquivo de atualização, só interessam os processos com proposta.
  const linhas = blocos
    .flatMap(({ comparacao }) => comparacao.linhas)
    .filter((linha) => !referencia || linha.itens.length > 0);
  const itens = new Map(
    linhas.flatMap((linha) => linha.itens.map((item) => [item.id, item]))
  );
  const padrao = new Set(
    [...itens.values()]
      .filter(
        (item) =>
          item.estado === "pendente" &&
          !item.pedeDecisao &&
          (!aprovados || aprovados.has(item.id))
      )
      .map((item) => item.id)
  );
  tela = {
    blocos,
    referencia,
    comparadaEm,
    gravadaEm,
    linhas,
    itens,
    padrao,
    marcados: new Set(padrao),
    filtro: { ...SEM_FILTRO },
  };

  const titulo = referencia ? "Atualizar Vários Devedores" : "Atualizar Um Devedor";
  pageTitle.textContent = titulo;
  document.title = `SASIF | ${titulo}`;
  const tipos = [...new Set([...itens.values()].map((item) => item.bloco))];

  contentArea.innerHTML = `
    <div id="conf-tela">
      <div class="dashboard-actions">
        <button id="conf-voltar" class="btn-secondary">← Voltar</button>
      </div>
      <p id="conf-orientacao" class="conf-orientacao"></p>
      ${referencia ? montarCabecalhoDaAtualizacao() : montarCabecalhoDaConferencia()}
      <div id="conf-atencao" class="painel-avisos">${montarAtencao()}</div>
      <div class="conf-barra">
        <label>Mostrar <select id="conf-mostrar">${montarOpcoesDoFiltro()}</select></label>
        ${
          referencia
            ? `<label>Devedor <select id="conf-devedor"><option value="">Todos</option>${blocos
                .map(
                  (bloco, i) =>
                    `<option value="${i}">${escaparTexto(getNomeDoDevedor(bloco))}</option>`
                )
                .join("")}</select></label>
        `
            : ""
        }<label>Tipo de item <select id="conf-bloco"><option value="">Todos</option>${tipos
          .map((b) => `<option value="${b}">${NOMES_DOS_BLOCOS[b]}</option>`)
          .join("")}</select></label>
        <label>Número <input type="search" id="conf-numero" placeholder="Qualquer trecho"></label>
        <button id="conf-marcar" class="btn-secondary">Marcar os visíveis</button>
        <button id="conf-desmarcar" class="btn-secondary">Desmarcar os visíveis</button>
      </div>
      <div id="conf-lista">${
        referencia ? blocos.map(montarDevedor).join("") : montarGrupos(linhas)
      }</div>
      <p id="conf-vazio" class="empty-list-message" hidden>Nenhum processo corresponde ao filtro.</p>
      <div class="conf-rodape">
        <span id="conf-contagem"></span>
        <button id="conf-csv" class="btn-secondary" title="Opcional: a gravação não depende deste arquivo">Baixar comparação (CSV)</button>
        <button id="conf-resumo" class="btn-secondary">Ver resumo</button>
        <button id="conf-gravar" class="btn-primary">Gravar itens marcados</button>
      </div>
    </div>`;

  definirPerguntaAoSair(perguntarAntesDeSair);
  window.addEventListener("beforeunload", avisarAoFechar);
  ligarEventos();
  atualizarMarcacao();
  contentArea.scrollTop = 0;
}

const formatarHora = (data) =>
  data.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** O do SASIF; se o devedor não foi identificado, o do arquivo. */
const getNomeDoDevedor = ({ conteudo, comparacao }) =>
  comparacao.banco.devedor.razaoSocial ||
  conteudo.devedor.razaoSocial ||
  formatCNPJForDisplay(conteudo.devedor.cnpj);

function montarCabecalhoDaConferencia() {
  const [{ conteudo, comparacao }] = tela.blocos;
  const { devedor } = comparacao.banco;
  const geradoEm = new Date(conteudo.arquivo.geradoEm);
  return `<div class="detail-card">
        <h2>${escaparTexto(devedor.razaoSocial)}</h2>
        <p class="conf-nota">Arquivo gerado em ${
          Number.isNaN(geradoEm.getTime()) ? "data não informada" : formatarHora(geradoEm)
        }. Comparado com o SASIF em ${formatarHora(new Date())}.</p>
        ${montarObservacoes(conteudo.devedor, devedor)}
      </div>`;
}

function montarCabecalhoDaAtualizacao() {
  const { blocos, referencia, linhas, comparadaEm, gravadaEm } = tela;
  return `<div class="detail-card">
        <h2>${blocos.length} devedor(es), ${linhas.length} processo(s) com proposta</h2>
        <p class="conf-nota"><strong>Referência: backup de ${formatarHora(
          referencia
        )}.</strong> Comparado com o SASIF em ${formatarHora(comparadaEm)}${
          gravadaEm
            ? `; os devedores da última gravação, em ${formatarHora(gravadaEm)}`
            : ""
        }.</p>
      </div>
      ${montarAvisoDaReferencia("conf-referencia-antiga")}`;
}

/** Só se o backup de origem for antigo. Aparece na tela e na confirmação. */
function montarAvisoDaReferencia(id) {
  const dias = getDiasDeBackupAntigo(tela.referencia);
  return dias > 0
    ? `<p id="${id}" class="painel-avisos conf-referencia"><strong>O backup que deu origem ao arquivo foi feito há ${dias} dias.</strong> O SASIF pode ter mudado desde então, e as propostas podem estar desatualizadas. Você pode continuar: o que mudou no processo aparece como divergência.</p>`
    : "";
}

/** O bloco de um devedor, no arquivo de atualização. */
function montarDevedor(bloco, indice) {
  const { conteudo, comparacao, impedimento } = bloco;
  const linhas = comparacao.linhas.filter((linha) => linha.itens.length > 0);
  const contagem = Object.entries(GRUPOS)
    .map(([grupo, { titulo }]) => [
      titulo,
      linhas.filter((linha) => linha.grupo === grupo).length,
    ])
    .filter(([, quantidade]) => quantidade > 0)
    .map(([titulo, quantidade]) => `${titulo}: ${quantidade}`)
    .join(" · ");
  const aberto = linhas.some((linha) => linha.grupo !== "iguais");
  return `<details class="conf-devedor" data-devedor="${indice}" data-aberto="${aberto}" ${
    aberto ? "open" : ""
  }>
      <summary><strong>${escaparTexto(getNomeDoDevedor(bloco))}</strong>
        <span>${contagem}</span>
        <span class="conf-divida" data-divida="${indice}"></span></summary>
      ${
        impedimento
          ? `<p class="conf-impedimento">${escaparTexto(
              impedimento
            )} Nada deste devedor pode ser comparado, e ele está fora dos totais. Os demais não são afetados.</p>`
          : montarObservacoes(conteudo.devedor, comparacao.banco.devedor)
      }
      ${montarGrupos(linhas)}
    </details>`;
}

function montarObservacoes(doArquivo, doBanco) {
  const atual = doBanco.observacoes || "";
  const avisos = [];
  // Os arquivos exportados antes desta tela não trazem as observações.
  if (
    typeof doArquivo.observacoes === "string" &&
    doArquivo.observacoes.trim() !== atual.trim()
  )
    avisos.push("O texto do arquivo é diferente. A alteração é manual, no cadastro do devedor.");
  if (doArquivo.razaoSocial !== doBanco.razaoSocial)
    avisos.push(`No arquivo, a razão social é "${doArquivo.razaoSocial || "não informada"}".`);
  return `<details class="conf-observacoes"><summary>Observações do devedor (só leitura)</summary>
      <div class="readonly-textarea">${
        escaparTexto(atual).replace(/\n/g, "<br>") || "Nenhuma observação cadastrada."
      }</div></details>
      ${avisos.map((a) => `<p class="conf-aviso">${escaparTexto(a)}</p>`).join("")}`;
}

/** CDAs do processo com dígito que não confere: as do SASIF e as propostas. */
const getDigitos = (linha) =>
  new Set([
    ...linha.digitosNoBanco,
    ...linha.itens.flatMap((item) => item.digitos),
  ]);

const temAlerta = (item, alerta) =>
  item.estado === "pendente" && item.alertas.has(alerta);

/** Quantidade de cada situação que pede atenção, na ordem do quadro. */
function contarAlertas() {
  const { linhas } = tela;
  const itens = [...tela.itens.values()];
  const impedidos = itens.filter((i) => i.estado === "impedido").length;
  return [
    [
      "impedidos",
      impedidos,
      "Itens impedidos",
      "O SASIF não pode gravar estes itens. O motivo está em cada um. Os demais podem ser gravados.",
    ],
    ...Object.entries(ALERTAS).map(([alerta, { nome, explicacao }]) => [
      alerta,
      alerta === "digito"
        ? linhas.reduce((total, linha) => total + getDigitos(linha).size, 0)
        : itens.filter((item) => temAlerta(item, alerta)).length,
      nome,
      alerta === "divergencia" && tela.referencia
        ? "O SASIF foi alterado depois do backup que deu origem ao arquivo. Veja se a proposta ainda vale."
        : explicacao,
    ]),
  ].filter(([, quantidade]) => quantidade > 0);
}

function montarAtencao() {
  const alertas = contarAlertas();
  return alertas.length === 0
    ? "<p><strong>Atenção:</strong> nada a destacar.</p>"
    : `<p><strong>Atenção.</strong> Clique num botão para ver só aqueles itens:</p>
      <ul class="conf-alertas">${alertas
        .map(
          ([id, quantidade, nome, explicacao]) =>
            `<li><button type="button" data-mostrar="${id}">${nome} (${quantidade})</button> <span>${explicacao}</span></li>`
        )
        .join("")}</ul>`;
}

function montarOpcoesDoFiltro() {
  const opcoes = [
    ["tudo", "Tudo"],
    ["marcados", "Itens marcados"],
    ["desmarcados", "Itens desmarcados"],
    ...contarAlertas().map(([id, , nome]) => [id, nome]),
  ];
  return opcoes
    .map(([id, nome]) => `<option value="${id}">${nome}</option>`)
    .join("");
}

const montarGrupos = (linhas) =>
  Object.keys(GRUPOS)
    .map((grupo) =>
      montarGrupo(
        grupo,
        linhas.filter((linha) => linha.grupo === grupo)
      )
    )
    .join("");

function montarGrupo(grupo, linhas) {
  if (linhas.length === 0) return "";
  const { titulo, aberto } = GRUPOS[grupo];
  return `<details class="conf-grupo conf-${grupo}" data-aberto="${aberto}" ${
    aberto ? "open" : ""
  }>
      <summary>${titulo} (<span class="conf-quantidade">${linhas.length}</span>)</summary>
      ${linhas.map(montarLinha).join("")}
    </details>`;
}

function montarLinha(linha) {
  const indice = tela.linhas.indexOf(linha);
  return `<div class="conf-linha" data-linha="${indice}">
      <div class="conf-processo"><strong>${escaparTexto(
        formatProcessoForDisplay(linha.numero)
      ) || "Sem número"}</strong> <span>${escaparTexto(linha.resumo)}</span></div>
      ${linha.itens.map(montarItem).join("")}
      ${
        linha.digitosNoBanco.length > 0
          ? `<p class="conf-aviso">⚠ No SASIF, o dígito não confere. Verifique se houve erro de digitação: ${escaparTexto(
              linha.digitosNoBanco.join("; ")
            )}.</p>`
          : ""
      }
    </div>`;
}

function montarItem(item) {
  const id = escaparTexto(item.id);
  const etiquetas = [
    ...[...item.alertas]
      .filter((a) => item.estado === "pendente" && ALERTAS[a].decisao)
      .map((a) => ALERTAS[a].nome),
    item.soFormatacao && item.estado === "pendente" ? "Só formatação" : "",
    item.estado === "igual" ? "Já está assim" : "",
    item.estado === "impedido" ? "Impedido" : "",
  ].filter(Boolean);
  const campo = (rotulo, valor) =>
    valor
      ? `<div><dt>${rotulo}</dt><dd>${escaparTexto(valor)}</dd></div>`
      : "";
  const divergente = temAlerta(item, "divergencia");
  // Na lista de CDAs, o texto inteiro só interessa se a forma ou a origem mudou.
  const mostrarTextos =
    !item.cdas || item.soFormatacao || divergente || item.estado !== "pendente";

  return `<div class="conf-item conf-estado-${item.estado}" data-item="${id}">
      <label><input type="checkbox" data-marcar="${id}" ${
        item.estado === "pendente" ? "" : "disabled"
      }><span>${NOMES_DOS_BLOCOS[item.bloco]}</span></label>
      <div class="conf-dados">
        ${etiquetas
          .map((e) => `<span class="conf-etiqueta">${escaparTexto(e)}</span>`)
          .join("")}
        ${
          item.impedimento
            ? `<p class="conf-impedimento">${escaparTexto(item.impedimento)}</p>`
            : ""
        }
        ${
          mostrarTextos
            ? `<dl>
          ${divergente ? campo("No arquivo", item.arquivo) : ""}
          ${campo("No SASIF", item.banco)}
          ${campo("Proposto", item.proposto)}</dl>`
            : ""
        }
        ${item.cdas && item.estado === "pendente" ? montarCdas(item.cdas) : ""}
        ${item.avisos
          .map((a) => `<p class="conf-aviso">⚠ ${escaparTexto(a)}</p>`)
          .join("")}
        <p class="conf-bloqueio" hidden>Depende do piloto ${escaparTexto(
          formatProcessoForDisplay(item.dependeDe?.split("-")[0])
        )}, que está desmarcado.</p>
        <p class="conf-fonte">Fonte: ${escaparTexto(item.fonte) || "não informada"}${
          item.observacao ? ` · Observação: ${escaparTexto(item.observacao)}` : ""
        }</p>
      </div>
    </div>`;
}

/** As diferenças entre as listas de CDAs, cada uma no seu grupo. */
function listarDiferencas(cdas) {
  const comDigito = (cda) =>
    descreverCda(cda) + (digitoNaoConfere(cda) ? " ⚠ dígito não confere" : "");
  return [
    ...cdas.retiradas.map((c) => ["− RETIRADA", comDigito(c), "conf-retirada"]),
    ...cdas.textosPerdidos.map((c) => ["− TEXTO PERDIDO", c.original, "conf-retirada"]),
    ...cdas.alteradas.map(({ de, para }) => [
      "~ texto alterado",
      `${descreverCda(de)} → ${descreverCda(para)}`,
      "conf-alterada",
    ]),
    ...cdas.correcoesDeDigito.map(({ de, para }) => [
      "~ correção de dígito",
      `${descreverCda(de)} → ${descreverCda(para)}`,
      "conf-alterada",
    ]),
    ...cdas.acrescentadas.map((c) => ["+ acrescentada", comDigito(c), "conf-acrescentada"]),
    ...cdas.textosNovos.map((c) => ["+ texto que não é CDA", c.original, "conf-alterada"]),
    ...cdas.parecidas.map(({ de, para }) => [
      "Atenção",
      `${de.original} e ${para.original} podem ser a mesma CDA, com erro de digitação.`,
      "",
    ]),
  ];
}

function montarCdas(cdas) {
  return `<ul class="conf-cdas">${listarDiferencas(cdas)
    .map(
      ([rotulo, texto, classe]) =>
        `<li class="${classe}">${rotulo}: ${escaparTexto(texto)}</li>`
    )
    .join("")}<li>Sem mudança: ${cdas.mantidas.length}</li></ul>`;
}

// ==================================================================
// FILTRO E MARCAÇÃO EM CONJUNTO
// ==================================================================

const SEM_FILTRO = { mostrar: "tudo", bloco: "", numero: "", devedor: "" };

function itemNoFiltro(item) {
  const { mostrar, bloco } = tela.filtro;
  if (bloco && item.bloco !== bloco) return false;
  if (mostrar === "tudo") return true;
  if (mostrar === "marcados") return estaMarcado(item);
  if (mostrar === "desmarcados")
    return item.estado === "pendente" && !estaMarcado(item);
  if (mostrar === "impedidos") return item.estado === "impedido";
  if (mostrar === "digito") return item.digitos.length > 0;
  return temAlerta(item, mostrar);
}

function linhaNoFiltro(linha) {
  const { mostrar, bloco, numero, devedor } = tela.filtro;
  if (devedor && !tela.blocos[devedor].comparacao.linhas.includes(linha))
    return false;
  if (numero && !(linha.numero || "").includes(numero)) return false;
  if (linha.itens.some(itemNoFiltro)) return true;
  if (bloco) return false;
  return (
    mostrar === "tudo" ||
    (mostrar === "digito" && linha.digitosNoBanco.length > 0)
  );
}

function aplicarFiltro() {
  const { linhas } = tela;
  const semFiltro = Object.keys(SEM_FILTRO).every(
    (campo) => tela.filtro[campo] === SEM_FILTRO[campo]
  );
  let total = 0;
  document.querySelectorAll("#conf-lista .conf-grupo").forEach((grupo) => {
    let visiveis = 0;
    grupo.querySelectorAll(".conf-linha").forEach((elemento) => {
      const linha = linhas[elemento.dataset.linha];
      const visivel = linhaNoFiltro(linha);
      elemento.hidden = !visivel;
      if (visivel) visiveis++;
    });
    // O que o filtro achou não pode ficar escondido num grupo recolhido.
    grupo.open = semFiltro ? grupo.dataset.aberto === "true" : visiveis > 0;
    grupo.hidden = visiveis === 0;
    grupo.querySelector(".conf-quantidade").textContent = visiveis;
    total += visiveis;
  });
  document.querySelectorAll("#conf-lista .conf-devedor").forEach((elemento) => {
    const visivel = elemento.querySelector(".conf-grupo:not([hidden])") !== null;
    elemento.hidden = !visivel;
    elemento.open = semFiltro ? elemento.dataset.aberto === "true" : visivel;
  });
  document.querySelectorAll("#conf-lista .conf-item").forEach((elemento) => {
    elemento.classList.toggle(
      "conf-fora",
      !itemNoFiltro(tela.itens.get(elemento.dataset.item))
    );
  });
  document.getElementById("conf-vazio").hidden = total > 0;
  // Destaca no quadro Atenção o aviso que está em uso.
  document.querySelectorAll("#conf-atencao [data-mostrar]").forEach((botao) => {
    botao.setAttribute(
      "aria-pressed",
      botao.dataset.mostrar === tela.filtro.mostrar
    );
  });
}

const getItensVisiveis = () =>
  tela.linhas
    .filter(linhaNoFiltro)
    .flatMap((linha) => linha.itens)
    .filter((item) => item.estado === "pendente" && itemNoFiltro(item));

/**
 * Marca os visíveis. O que precisa de decisão só entra pelo filtro próprio, com
 * confirmação, e se não tiver outro aviso que também exija decisão.
 */
function marcarVisiveis() {
  const { mostrar } = tela.filtro;
  const visiveis = getItensVisiveis().filter(
    (item) => !tela.marcados.has(item.id)
  );
  const porDecisao = Boolean(ALERTAS[mostrar]?.decisao);
  const escolhidos = visiveis.filter((item) =>
    porDecisao
      ? [...item.alertas].every((a) => a === mostrar || !ALERTAS[a].decisao)
      : !item.pedeDecisao
  );
  const deFora = visiveis.length - escolhidos.length;
  const avisoDeFora = porDecisao
    ? `${deFora} item(ns) de fora, por ter também outro aviso que exige decisão. Marque um a um.`
    : `${deFora} item(ns) de fora, por exigir a sua decisão.`;
  if (escolhidos.length === 0) {
    showToast(
      deFora > 0 ? avisoDeFora : "Não há itens visíveis a marcar.",
      "warning"
    );
    return;
  }
  if (
    porDecisao &&
    !confirm(
      `Marcar ${escolhidos.length} item(ns) do tipo "${ALERTAS[mostrar].nome}"${dizerDevedores(
        escolhidos
      )}?${
        deFora > 0 ? `\n\n${avisoDeFora}` : ""
      }`
    )
  )
    return;
  escolhidos.forEach((item) => tela.marcados.add(item.id));
  atualizarMarcacao();
  showToast(
    `${escolhidos.length} item(ns) marcado(s)${dizerDevedores(escolhidos)}.${
      deFora > 0 && !porDecisao ? ` ${avisoDeFora}` : ""
    }`
  );
}

/** Os devedores a que os itens pertencem. */
function getBlocosDosItens(itens) {
  const escolhidos = new Set(itens);
  return tela.blocos.filter(({ comparacao }) =>
    comparacao.linhas.some((l) => l.itens.some((i) => escolhidos.has(i)))
  );
}

/** De quantos devedores são os itens. No arquivo de um só devedor, nada diz. */
const dizerDevedores = (itens) =>
  tela.referencia ? `, de ${getBlocosDosItens(itens).length} devedor(es)` : "";

function desmarcarVisiveis() {
  getItensVisiveis().forEach((item) => tela.marcados.delete(item.id));
  atualizarMarcacao();
}

/** Atualiza só as caixas e os avisos: a lista não é redesenhada. */
function atualizarMarcacao() {
  let total = 0;
  document.querySelectorAll("#conf-lista .conf-item").forEach((elemento) => {
    const item = tela.itens.get(elemento.dataset.item);
    if (item.estado !== "pendente") return;
    const marcado = estaMarcado(item);
    const bloqueado = estaBloqueado(item);
    const caixa = elemento.querySelector("input");
    caixa.checked = marcado;
    caixa.disabled = bloqueado;
    elemento.querySelector(".conf-bloqueio").hidden = !bloqueado;
    if (marcado) total++;
  });
  document.getElementById("conf-contagem").textContent =
    `${total} item(ns) marcado(s)`;
  document.getElementById("conf-gravar").disabled = total === 0;
  document.getElementById("conf-orientacao").innerHTML = montarOrientacao(total);
  if (tela.referencia) atualizarDividas();
}

/** O total de cada devedor, antes e depois do que está marcado. */
function atualizarDividas() {
  const marcados = getMarcados();
  tela.blocos.forEach(({ comparacao, impedimento }, indice) => {
    if (impedimento) return;
    const { antes, depois } = calcularTotais(comparacao, marcados);
    document.querySelector(`[data-divida="${indice}"]`).textContent =
      `Dívida: ${formatCurrency(antes.total)} → ${formatCurrency(depois.total)}`;
  });
}

const dizer = (quantidade, nenhum, um, varios) =>
  quantidade === 0 ? nenhum : quantidade === 1 ? `1 ${um}` : `${quantidade} ${varios}`;

/** Diz, numa frase, como está o arquivo e o que fazer. */
function montarOrientacao(marcados) {
  const itens = [...tela.itens.values()];
  const impedidos = itens.filter((i) => i.estado === "impedido").length;
  const pendentes = itens.filter((i) => i.estado === "pendente");
  const decisoes = pendentes.filter((i) => i.pedeDecisao).length;
  const situacao = [
    dizer(impedidos, "Nenhum item impedido", "item impedido", "itens impedidos"),
    dizer(
      decisoes,
      "Nenhum item precisa da sua decisão",
      "item precisa da sua decisão",
      "itens precisam da sua decisão"
    ),
    dizer(marcados, "Nenhum está marcado", "está marcado", "estão marcados"),
  ].join(". ");
  if (pendentes.length === 0)
    return `<strong>Não há o que gravar.</strong> ${
      impedidos > 0
        ? `${dizer(impedidos, "", "item está impedido", "itens estão impedidos")}, e o motivo está em cada um.`
        : "O SASIF já está como no arquivo."
    }`;
  return `<strong>${situacao}.</strong> ${
    decisoes > 0
      ? 'Veja os itens em "Precisam da sua decisão" e marque os que aceitar. Depois, clique'
      : "Confira e clique"
  } em "Gravar itens marcados", no fim da tela.`;
}

function ligarEventos() {
  const mudarFiltro = (campo, valor) => {
    tela.filtro[campo] = valor;
    aplicarFiltro();
  };
  const seletor = document.getElementById("conf-mostrar");
  seletor.addEventListener("change", () => mudarFiltro("mostrar", seletor.value));
  document.getElementById("conf-atencao").addEventListener("click", (e) => {
    const botao = e.target.closest("[data-mostrar]");
    if (!botao) return;
    // O quadro mostra todos os daquele tipo, sem os outros filtros.
    seletor.value = botao.dataset.mostrar;
    document.getElementById("conf-bloco").value = "";
    document.getElementById("conf-numero").value = "";
    if (tela.referencia) document.getElementById("conf-devedor").value = "";
    tela.filtro = { ...SEM_FILTRO, mostrar: seletor.value };
    aplicarFiltro();
  });
  document
    .getElementById("conf-bloco")
    .addEventListener("change", (e) => mudarFiltro("bloco", e.target.value));
  document
    .getElementById("conf-devedor")
    ?.addEventListener("change", (e) => mudarFiltro("devedor", e.target.value));
  document
    .getElementById("conf-numero")
    .addEventListener("input", (e) =>
      mudarFiltro("numero", e.target.value.replace(/\D/g, ""))
    );
  document.getElementById("conf-lista").addEventListener("change", (e) => {
    const { marcar } = e.target.dataset;
    if (!marcar) return;
    if (e.target.checked) tela.marcados.add(marcar);
    else tela.marcados.delete(marcar);
    atualizarMarcacao();
  });
  document.getElementById("conf-marcar").addEventListener("click", marcarVisiveis);
  document
    .getElementById("conf-desmarcar")
    .addEventListener("click", desmarcarVisiveis);
  document.getElementById("conf-resumo").addEventListener("click", renderResumo);
  document
    .getElementById("conf-gravar")
    .addEventListener("click", iniciarGravacao);
  document.getElementById("conf-csv").addEventListener("click", baixarComparacao);
  document.getElementById("conf-voltar").addEventListener("click", () => {
    if (podeSairDaPagina()) renderConferenciaPjePage();
  });
}

// ==================================================================
// RESUMO E COMPARAÇÃO EM CSV
// ==================================================================

const getMarcados = () => [...tela.itens.values()].filter(estaMarcado);
const getComparacoes = (blocos = tela.blocos) =>
  blocos.map(({ comparacao }) => comparacao);
/** Os cadastrados, que são os mesmos para todos os devedores. */
const getExequentes = () => tela.blocos[0].comparacao.banco.exequentes;

function renderResumo() {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal-content modal-large">
      <h3>Resumo</h3>
      ${montarResumo()}
    </div>`;
  exibirJanela(overlay, { soLeitura: true });
}

/** Com vários devedores, só os primeiros números: são até 500 processos. */
function listarNumeros(numeros) {
  const limite = tela.referencia ? 10 : numeros.length;
  const restantes = numeros.length - limite;
  return `${numeros.slice(0, limite).join(", ")}${
    restantes > 0 ? ` e mais ${restantes}, que o filtro "Mostrar" exibe` : ""
  }`;
}

/**
 * O que está marcado e como ficaria a dívida.
 * @param {object[]} [blocos] - Os devedores que entram nos totais.
 */
function montarResumo(blocos = tela.blocos) {
  const marcados = getMarcados();
  const pendentes = [...tela.itens.values()].filter(
    (item) => item.estado === "pendente"
  );
  const impedidos = [...tela.itens.values()].filter(
    (item) => item.estado === "impedido"
  );
  const processos = tela.linhas.filter((linha) =>
    linha.itens.some(estaMarcado)
  );
  const { antes, depois } = calcularTotais(getComparacoes(blocos), marcados);
  const comDecisao = Object.entries(ALERTAS)
    .filter(([, { decisao }]) => decisao)
    .map(([alerta, { nome }]) => [
      nome,
      processos
        .filter((linha) =>
          linha.itens.some((i) => estaMarcado(i) && i.alertas.has(alerta))
        )
        .map((linha) => formatProcessoForDisplay(linha.numero)),
    ])
    .filter(([, numeros]) => numeros.length > 0);

  return `<div class="conf-resumo">
      <p><strong>${marcados.length} item(ns) marcado(s), em ${
        processos.length
      } processo(s)${dizerDevedores(marcados)}.</strong></p>
      <ul>${Object.entries(NOMES_DOS_BLOCOS)
        .map(([bloco, nome]) => [
          nome,
          marcados.filter((item) => item.bloco === bloco).length,
        ])
        .filter(([, quantidade]) => quantidade > 0)
        .map(([nome, quantidade]) => `<li>${nome}: ${quantidade}</li>`)
        .join("")}</ul>
      ${
        comDecisao.length > 0
          ? `<p><strong>Marcados que exigiram decisão:</strong></p><ul>${comDecisao
              .map(
                ([nome, numeros]) =>
                  `<li>${nome} (${numeros.length}): ${escaparTexto(
                    listarNumeros(numeros)
                  )}</li>`
              )
              .join("")}</ul>`
          : ""
      }
      <p>Ficam de fora: ${pendentes.length - marcados.length} item(ns) desmarcado(s) e ${
        impedidos.length
      } impedido(s).</p>
      ${tela.referencia ? montarTabelaPorDevedor(somarPorDevedor(marcados, blocos)) : ""}
      ${montarTabelaDeDiferenca(antes, depois, getExequentes())}
    </div>`;
}

/** Os devedores identificados, cada um com o seu total antes e depois. */
const somarPorDevedor = (marcados, blocos = tela.blocos) =>
  blocos
    .filter(({ impedimento }) => !impedimento)
    .map((bloco) => ({
      nome: getNomeDoDevedor(bloco),
      ...calcularTotais(bloco.comparacao, marcados),
    }));

function descreverSituacao(item) {
  if (item.estado === "impedido") return "Impedido";
  if (item.estado === "igual") return "Já está assim";
  return item.pedeDecisao ? "Precisa de decisão" : "Pronto";
}

function baixarComparacao() {
  const { blocos, referencia } = tela;
  const marcados = getMarcados();
  // Só o arquivo de atualização tem a coluna do devedor.
  const comDevedor = (nome, linhas) =>
    referencia ? linhas.map((linha) => [nome, ...linha]) : linhas;
  const montarTotais = (titulo, { antes, depois }) => [
    [titulo, "", "", "", "", "Antes", "Depois", "", "", ""],
    ...tabelarTotais([antes, depois], getExequentes()).map(
      ({ nome, valores: [a, d] }) => [
        nome, "", "", "", "", formatCurrency(a), formatCurrency(d),
        `Diferença: ${formatarDiferenca(d - a)}`, "", "",
      ]
    ),
  ];
  const cabecalho = [
    "Processo", "Item", "Situação", "Marcado", "No arquivo", "No SASIF",
    "Proposto", "Avisos", "Fonte", "Observação",
  ];
  const conteudo = [
    ...comDevedor("Devedor", [cabecalho]),
    ...blocos.flatMap((bloco) => {
      const nome = getNomeDoDevedor(bloco);
      return [
        ...(bloco.impedimento
          ? comDevedor(nome, [
              ["", "", "Devedor impedido", "", "", "", "", bloco.impedimento, "", ""],
            ])
          : []),
        ...comDevedor(
          nome,
          montarLinhasDoCsv(
            bloco.comparacao.linhas.filter((linha) => tela.linhas.includes(linha))
          )
        ),
      ];
    }),
    [],
  ];
  if (referencia)
    conteudo.push(
      ["Referência", `Backup de ${formatarHora(referencia)}`],
      ["Comparação gerada em", formatarHora(new Date())],
      [],
      ...somarPorDevedor(marcados).flatMap(({ nome, ...totais }) => [
        ...comDevedor(
          nome,
          montarTotais("Dívida do devedor, com os itens marcados", totais)
        ),
        [],
      ]),
      ...comDevedor(
        "TODOS OS DEVEDORES DO ARQUIVO",
        montarTotais(
          "Dívida, com os itens marcados",
          calcularTotais(getComparacoes(), marcados)
        )
      )
    );
  else
    conteudo.push(
      ...montarTotais(
        `Dívida de ${getNomeDoDevedor(blocos[0])}, com os itens marcados`,
        calcularTotais(getComparacoes(), marcados)
      )
    );
  baixarCsv(
    conteudo.map((linha) => linha.map(semFormula)),
    `comparacao-${referencia ? "atualizacao" : "sasif"}-${carimboDeHora()}.csv`
  );
  showToast("Comparação gerada.");
}

function montarLinhasDoCsv(linhas) {
  return linhas.flatMap((linha) => {
    const numero = formatProcessoForDisplay(linha.numero);
    const doItem = linha.itens.map((item) => [
      numero,
      NOMES_DOS_BLOCOS[item.bloco],
      descreverSituacao(item),
      estaMarcado(item) ? "Sim" : "Não",
      item.arquivo,
      item.banco,
      item.proposto,
      [
        item.impedimento,
        ...(item.estado === "pendente"
          ? [
              ...[...item.alertas]
                .filter((a) => ALERTAS[a].decisao)
                .map((a) => ALERTAS[a].nome),
              item.soFormatacao ? "Só formatação" : "",
              ...(item.cdas
                ? listarDiferencas(item.cdas).map(([r, t]) => `${r}: ${t}`)
                : []),
              estaBloqueado(item) ? "Depende de piloto desmarcado" : "",
            ]
          : []),
        ...item.avisos,
      ]
        .filter(Boolean)
        .join(" | "),
      item.fonte,
      item.observacao,
    ]);
    if (linha.digitosNoBanco.length > 0)
      doItem.push([
        numero, "CDAs", "Conferir no SASIF", "", "", linha.digitosNoBanco.join("; "),
        "", "O dígito não confere. Verifique se houve erro de digitação.", "", "",
      ]);
    return doItem;
  });
}

// ==================================================================
// GRAVAÇÃO
// ==================================================================

/**
 * Backup, confirmação, gravação, comparação final e relatório, nesta ordem, que
 * não deve mudar. Sem o backup, nada é gravado.
 */
async function iniciarGravacao() {
  if (gravando || state.currentUserProfile?.perfil !== "administrador") return;
  const marcados = getMarcados();
  if (marcados.length === 0) return;
  gravando = true;
  try {
    const varios = Boolean(tela.referencia);
    const blocos = getBlocosDosItens(marcados);
    const carimbo = carimboDeHora();
    const nomeDoBackup = varios
      ? `backup-parcial-antes-da-atualizacao-${carimbo}.json`
      : `backup-devedor-antes-da-importacao-${carimbo}.json`;
    const backupFeito = await fazerBackup({
      devedores: blocos.map(({ comparacao }) => comparacao.banco.devedor),
      parcial: varios,
      nomeDoArquivo: nomeDoBackup,
      propostas: listarPropostas(getComparacoes(blocos), marcados),
    });
    if (!backupFeito) return;
    if (!(await confirmarGravacao(marcados, blocos, nomeDoBackup))) {
      showToast("Gravação cancelada. Nada foi alterado.", "info");
      return;
    }
    await gravarEMostrar(marcados, blocos, carimbo, nomeDoBackup);
  } finally {
    hideLoadingOverlay();
    gravando = false;
  }
}

/** O navegador não informa se o arquivo foi salvo; por isso, o usuário confirma. */
function confirmarGravacao(marcados, blocos, nomeDoBackup) {
  const varios = Boolean(tela.referencia);
  const conteudo = document.createElement("div");
  conteudo.innerHTML = `${varios ? montarAlertasDaConfirmacao(marcados) : ""}
    ${montarResumo(blocos)}
    ${montarAvisoDoBackup(nomeDoBackup, varios)}`;
  return abrirJanela({
    titulo: `Gravar ${marcados.length} item(ns)${dizerDevedores(marcados)}?`,
    conteudo,
    botoes: [
      { texto: "Cancelar", valor: false, classe: "btn-secondary" },
      { texto: "O backup foi salvo. Gravar", valor: true },
    ],
  });
}

/** A referência do arquivo e quantos processos entram ou saem de Extinto. */
function montarAlertasDaConfirmacao(marcados) {
  const escolhidos = new Set(marcados);
  let passam = 0;
  let deixam = 0;
  tela.linhas.forEach(({ processo, itens }) => {
    const novo = itens
      .filter((item) => escolhidos.has(item))
      .map((item) => item.campos.status)
      .filter(Boolean)
      .pop();
    if (!novo) return;
    const eraExtinto = processo?.status === "Extinto";
    if (novo === "Extinto" && !eraExtinto) passam++;
    if (novo !== "Extinto" && eraExtinto) deixam++;
  });
  return `${montarAvisoDaReferencia("conf-confirmacao-antiga")}
    <p><strong>Referência:</strong> backup de ${formatarHora(tela.referencia)}.</p>
    <p id="conf-extincoes"><strong>Extinções: ${passam} processo(s) passa(m) a Extinto.</strong>${
      deixam > 0 ? ` ${deixam} processo(s) deixa(m) de ser extinto(s).` : ""
    }</p>`;
}

async function gravarEMostrar(marcados, blocos, carimbo, nomeDoBackup) {
  const { linhas, referencia, comparadaEm } = tela;
  const varios = Boolean(referencia);
  const comparacoes = getComparacoes(blocos);
  const { antes, depois: esperado } = calcularTotais(comparacoes, marcados);
  const nomes = new Map(
    tela.blocos.flatMap((bloco) =>
      bloco.comparacao.linhas.map((linha) => [linha, getNomeDoDevedor(bloco)])
    )
  );
  const escolhidos = new Set(marcados);
  const gravacao = {
    linhas,
    exequentes: getExequentes(),
    variosDevedores: varios,
    getDevedor: (linha) => nomes.get(linha),
    devedores: blocos.map((bloco) => {
      const totais = calcularTotais(bloco.comparacao, marcados);
      return {
        nome: getNomeDoDevedor(bloco),
        itens: bloco.comparacao.linhas
          .flatMap((linha) => linha.itens)
          .filter((item) => escolhidos.has(item)),
        somas: [totais.antes, totais.depois],
        erroFinal: "",
      };
    }),
    informacoes: varios
      ? [["Referência", `Backup de ${formatarHora(referencia)}`]]
      : [],
    nomeDoBackup,
    nomeDoRelatorio: `relatorio-${varios ? "atualizacao" : "importacao"}-${carimbo}.csv`,
    inicio: new Date(),
    avisos: [],
    somas: [antes, esperado],
    erroFinal: "",
    comoRetomar:
      'O que foi gravado aparecerá em "Já está assim". O que não foi aparecerá para gravar.',
  };

  showLoadingOverlay("Iniciando a gravação...");
  Object.assign(
    gravacao,
    await gravarItens(comparacoes, marcados, (feitos, total) =>
      updateLoadingOverlay(
        Math.round((feitos / total) * 100),
        `Gravando: ${feitos} de ${total} processos. Não feche esta página.`
      )
    )
  );

  showLoadingOverlay("Conferindo o que foi gravado. Não feche esta página.");
  const final = await conferirGravacao(
    blocos,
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
  if (!varios && gravacao.erroFinal && !final.erro)
    gravacao.erroFinal = "o cadastro do devedor mudou.";
  gravacao.somaDosGravados = calcularTotais(
    comparacoes,
    marcados.filter(
      (item) => gravacao.resultados.get(item).resultado === "gravado"
    )
  ).depois;
  gravacao.fim = new Date();
  baixarRelatorio(gravacao);
  hideLoadingOverlay();

  await abrirJanela({
    titulo: gravacao.interrupcao
      ? "A gravação foi interrompida"
      : temItensAConferir(gravacao)
        ? "Gravação concluída, com itens a conferir"
        : "Gravação concluída",
    conteudo: montarResultado(gravacao),
    botoes: [{ texto: "Fechar", valor: true }],
  });

  // A comparação antiga não serve mais: mostra a nova ou volta à página anterior.
  definirPerguntaAoSair(null);
  if (gravacao.erroFinal) renderConferenciaPjePage();
  else
    renderComparacao(
      // Os devedores sem itens marcados não foram lidos de novo.
      tela.blocos.map((bloco) => final.novos.get(bloco) || bloco),
      {
        aprovados: new Set(marcados.map((item) => item.id)),
        referencia,
        comparadaEm,
        gravadaEm: gravacao.fim,
      }
    );
}
