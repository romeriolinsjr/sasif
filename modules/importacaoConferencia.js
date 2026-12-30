// ==================================================================
// Módulo: importacaoConferencia.js
// Responsabilidade: Abrir o arquivo de conferência preenchido e mostrar a
// comparação com o SASIF, para aprovação item a item. NÃO GRAVA NADA: a gravação
// está prevista no P24 (entrega 3B).
// ==================================================================

import { auth } from "./firebase.js";
import {
  contentArea,
  pageTitle,
  showToast,
  exibirJanela,
  showLoadingOverlay,
  hideLoadingOverlay,
} from "./ui.js";
import { definirPerguntaAoSair, podeSairDaPagina } from "./navigation.js";
import { carimboDeHora, explicarErro } from "./configuracoes.js";
import { baixarCsv, renderConferenciaPjePage } from "./conferenciaPje.js";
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
import * as state from "./state.js";
import {
  escaparTexto,
  formatCurrency,
  formatProcessoForDisplay,
} from "./utils.js";

const GRUPOS = {
  impedidos: { titulo: "Impedidos", aberto: true },
  decisao: { titulo: "Precisam da sua decisão", aberto: true },
  prontos: { titulo: "Prontos", aberto: true },
  iguais: { titulo: "Já está assim", aberto: false },
  semProposta: { titulo: "Sem proposta no arquivo", aberto: false },
};

/**
 * A comparação aberta: "itens" por identificador, os "marcados" pelo usuário, os
 * que vieram marcados ("padrao") e o filtro em uso.
 */
let tela = null;

// ==================================================================
// ABERTURA DO ARQUIVO
// ==================================================================

export function escolherArquivoDeConferencia() {
  if (state.currentUserProfile?.perfil !== "administrador") return;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json";
  input.addEventListener("change", () => {
    if (input.files[0]) abrirArquivo(input.files[0]);
  });
  input.click();
}

async function abrirArquivo(file) {
  showLoadingOverlay("Conferindo o arquivo...");
  try {
    const conteudo = lerArquivoDeConferencia(await file.text());
    showLoadingOverlay("Comparando com o SASIF...");
    const banco = await lerSituacaoNoBanco(conteudo);
    renderComparacao(conteudo, compararComBanco(conteudo, banco));
  } catch (error) {
    if (error instanceof ArquivoRecusado) {
      renderRecusa(file.name, error.problemas);
      return;
    }
    console.error("Erro ao abrir o arquivo de conferência:", error);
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
            ({ processo, campo, motivo }) => `<tr>
              <td>${escaparTexto(processo) || "(arquivo)"}</td>
              <td>${escaparTexto(campo)}</td>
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
  if (auth.currentUser && marcacaoMudou()) {
    evento.preventDefault();
    evento.returnValue = "";
  }
}

// ==================================================================
// TELA
// ==================================================================

function renderComparacao(conteudo, comparacao) {
  const itens = new Map(
    comparacao.linhas.flatMap((linha) =>
      linha.itens.map((item) => [item.id, item])
    )
  );
  const padrao = new Set(
    [...itens.values()]
      .filter((item) => item.estado === "pendente" && !item.pedeDecisao)
      .map((item) => item.id)
  );
  tela = {
    conteudo,
    comparacao,
    itens,
    padrao,
    marcados: new Set(padrao),
    filtro: { mostrar: "tudo", bloco: "", numero: "" },
  };

  const { devedor } = comparacao.banco;
  pageTitle.textContent = "Arquivo de Conferência";
  document.title = "SASIF | Arquivo de Conferência";
  const geradoEm = new Date(conteudo.arquivo.geradoEm);
  const formatarHora = (data) =>
    data.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const blocos = [...new Set([...itens.values()].map((item) => item.bloco))];

  contentArea.innerHTML = `
    <div id="conf-tela">
      <div class="dashboard-actions">
        <button id="conf-voltar" class="btn-secondary">← Voltar</button>
      </div>
      <div class="detail-card">
        <h2>${escaparTexto(devedor.razaoSocial)}</h2>
        <p class="conf-nota">Arquivo gerado em ${
          Number.isNaN(geradoEm.getTime()) ? "data não informada" : formatarHora(geradoEm)
        }. Comparado com o SASIF em ${formatarHora(new Date())}.</p>
        <p class="conf-nota"><strong>Esta versão só compara: nada é gravado.</strong> As correções são registradas nos formulários.</p>
        ${montarObservacoes(conteudo.devedor, devedor)}
      </div>
      <div id="conf-atencao" class="painel-avisos">${montarAtencao()}</div>
      <div class="conf-barra">
        <label>Mostrar <select id="conf-mostrar">${montarOpcoesDoFiltro()}</select></label>
        <label>Tipo de item <select id="conf-bloco"><option value="">Todos</option>${blocos
          .map((b) => `<option value="${b}">${NOMES_DOS_BLOCOS[b]}</option>`)
          .join("")}</select></label>
        <label>Número <input type="search" id="conf-numero" placeholder="Qualquer trecho"></label>
        <button id="conf-marcar" class="btn-secondary">Marcar os visíveis</button>
        <button id="conf-desmarcar" class="btn-secondary">Desmarcar os visíveis</button>
      </div>
      <div id="conf-lista">${Object.keys(GRUPOS).map(montarGrupo).join("")}</div>
      <p id="conf-vazio" class="empty-list-message" hidden>Nenhum processo corresponde ao filtro.</p>
      <div class="conf-rodape">
        <span id="conf-contagem"></span>
        <button id="conf-csv" class="btn-secondary">Baixar comparação (CSV)</button>
        <button id="conf-resumo" class="btn-primary">Ver resumo</button>
      </div>
    </div>`;

  definirPerguntaAoSair(perguntarAntesDeSair);
  window.addEventListener("beforeunload", avisarAoFechar);
  ligarEventos();
  atualizarMarcacao();
  contentArea.scrollTop = 0;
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
  const { linhas } = tela.comparacao;
  const itens = [...tela.itens.values()];
  const impedidos = itens.filter((i) => i.estado === "impedido").length;
  return [
    ["impedidos", impedidos, "Itens impedidos"],
    ...Object.entries(ALERTAS).map(([alerta, { nome }]) => [
      alerta,
      alerta === "digito"
        ? linhas.reduce((total, linha) => total + getDigitos(linha).size, 0)
        : itens.filter((item) => temAlerta(item, alerta)).length,
      nome,
    ]),
  ].filter(([, quantidade]) => quantidade > 0);
}

function montarAtencao() {
  const alertas = contarAlertas();
  return alertas.length === 0
    ? "<p><strong>Atenção:</strong> nada a destacar.</p>"
    : `<p><strong>Atenção.</strong> Clique para ver só estes:</p>
      <div class="conf-alertas">${alertas
        .map(
          ([id, quantidade, nome]) =>
            `<button type="button" data-mostrar="${id}">${nome} (${quantidade})</button>`
        )
        .join("")}</div>`;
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

function montarGrupo(grupo) {
  const linhas = tela.comparacao.linhas.filter((l) => l.grupo === grupo);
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
  const indice = tela.comparacao.linhas.indexOf(linha);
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
  const { mostrar, bloco, numero } = tela.filtro;
  if (numero && !(linha.numero || "").includes(numero)) return false;
  if (linha.itens.some(itemNoFiltro)) return true;
  if (bloco) return false;
  return (
    mostrar === "tudo" ||
    (mostrar === "digito" && linha.digitosNoBanco.length > 0)
  );
}

function aplicarFiltro() {
  const { linhas } = tela.comparacao;
  const semFiltro =
    tela.filtro.mostrar === "tudo" && !tela.filtro.bloco && !tela.filtro.numero;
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
  document.querySelectorAll("#conf-lista .conf-item").forEach((elemento) => {
    elemento.classList.toggle(
      "conf-fora",
      !itemNoFiltro(tela.itens.get(elemento.dataset.item))
    );
  });
  document.getElementById("conf-vazio").hidden = total > 0;
}

const getItensVisiveis = () =>
  tela.comparacao.linhas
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
      `Marcar ${escolhidos.length} item(ns) do tipo "${ALERTAS[mostrar].nome}"?${
        deFora > 0 ? `\n\n${avisoDeFora}` : ""
      }`
    )
  )
    return;
  escolhidos.forEach((item) => tela.marcados.add(item.id));
  atualizarMarcacao();
  showToast(
    `${escolhidos.length} item(ns) marcado(s).${
      deFora > 0 && !porDecisao ? ` ${avisoDeFora}` : ""
    }`
  );
}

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
    tela.filtro = { mostrar: seletor.value, bloco: "", numero: "" };
    aplicarFiltro();
  });
  document
    .getElementById("conf-bloco")
    .addEventListener("change", (e) => mudarFiltro("bloco", e.target.value));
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
  document.getElementById("conf-csv").addEventListener("click", baixarComparacao);
  document.getElementById("conf-voltar").addEventListener("click", () => {
    if (podeSairDaPagina()) renderConferenciaPjePage();
  });
}

// ==================================================================
// RESUMO E COMPARAÇÃO EM CSV
// ==================================================================

const getMarcados = () => [...tela.itens.values()].filter(estaMarcado);

/** Total de cada exequente e do devedor, antes e depois dos itens marcados. */
function montarTotais() {
  const { antes, depois } = calcularTotais(tela.comparacao, getMarcados());
  const { exequentes } = tela.comparacao.banco;
  const valorDe = ({ porExequente }, id) =>
    porExequente.find((e) => e.exequenteId === id)?.valor || 0;
  const ids = [
    ...new Set(
      [...antes.porExequente, ...depois.porExequente].map((e) => e.exequenteId)
    ),
  ];
  const linhas = ids
    .map((id) => ({
      nome: exequentes.find((e) => e.id === id)?.nome || "Exequente não encontrado",
      antes: valorDe(antes, id),
      depois: valorDe(depois, id),
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome));
  linhas.push({ nome: "TOTAL", antes: antes.total, depois: depois.total });
  return { linhas, antes, depois };
}

const formatarDiferenca = (valor) =>
  `${valor > 0.004 ? "+ " : ""}${formatCurrency(Math.abs(valor) < 0.005 ? 0 : valor)}`;

function renderResumo() {
  const marcados = getMarcados();
  const pendentes = [...tela.itens.values()].filter(
    (item) => item.estado === "pendente"
  );
  const impedidos = [...tela.itens.values()].filter(
    (item) => item.estado === "impedido"
  );
  const processos = tela.comparacao.linhas.filter((linha) =>
    linha.itens.some(estaMarcado)
  );
  const { linhas, antes, depois } = montarTotais();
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

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal-content modal-large conf-resumo">
      <h3>Resumo</h3>
      <p><strong>${marcados.length} item(ns) marcado(s), em ${
        processos.length
      } processo(s).</strong></p>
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
                  `<li>${nome} (${numeros.length}): ${escaparTexto(numeros.join(", "))}</li>`
              )
              .join("")}</ul>`
          : ""
      }
      <p>Ficam de fora: ${pendentes.length - marcados.length} item(ns) desmarcado(s) e ${
        impedidos.length
      } impedido(s).</p>
      <table class="data-table conf-totais">
        <thead><tr><th>Dívida</th><th>Antes</th><th>Depois</th><th>Diferença</th></tr></thead>
        <tbody>${linhas
          .map(
            (l) => `<tr><td>${escaparTexto(l.nome)}</td><td>${formatCurrency(
              l.antes
            )}</td><td>${formatCurrency(l.depois)}</td><td>${formatarDiferenca(
              l.depois - l.antes
            )}</td></tr>`
          )
          .join("")}</tbody>
      </table>
      <p class="conf-nota">Processos na soma: ${antes.quantidade} → ${
        depois.quantidade
      }. Extintos, fora da soma: ${antes.extintos} → ${depois.extintos}.</p>
      <p><strong>Esta versão não grava.</strong> O "depois" mostra como ficaria o total com os itens marcados.</p>
    </div>`;
  exibirJanela(overlay, { soLeitura: true });
}

/** O que o Excel leria como fórmula entra como texto. */
const semFormula = (valor) =>
  /^[=+\-@\t\r]/.test(String(valor ?? "")) ? `'${valor}` : valor;

function descreverSituacao(item) {
  if (item.estado === "impedido") return "Impedido";
  if (item.estado === "igual") return "Já está assim";
  return item.pedeDecisao ? "Precisa de decisão" : "Pronto";
}

function baixarComparacao() {
  const { linhas, banco } = tela.comparacao;
  const corpo = linhas.flatMap((linha) => {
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
  const totais = montarTotais().linhas.map((l) => [
    l.nome, "", "", "", "", formatCurrency(l.antes), formatCurrency(l.depois),
    `Diferença: ${formatarDiferenca(l.depois - l.antes)}`, "", "",
  ]);
  baixarCsv(
    [
      ["Processo", "Item", "Situação", "Marcado", "No arquivo", "No SASIF", "Proposto", "Avisos", "Fonte", "Observação"],
      ...corpo,
      [],
      [`Dívida de ${banco.devedor.razaoSocial}, com os itens marcados`, "", "", "", "", "Antes", "Depois", "", "", ""],
      ...totais,
    ].map((linha) => linha.map(semFormula)),
    `comparacao-sasif-${carimboDeHora()}.csv`
  );
  showToast("Comparação gerada. Nada foi gravado no SASIF.");
}
