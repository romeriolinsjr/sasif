// ==================================================================
// Módulo: relatorioConferencia.js
// Responsabilidade: Resultado da gravação do arquivo de conferência ou do de
// atualização e de "Desfazer Gravação": a janela e o relatório em CSV. Reúne também
// o que as duas telas e o CSV da comparação usam igual.
// ==================================================================

import { baixarCsv } from "./conferenciaPje.js";
import { explicarErro } from "./configuracoes.js";
import { NOMES_DOS_BLOCOS } from "./comparacaoConferencia.js";
import { RESULTADOS } from "./gravacaoPorProcesso.js";
import {
  escaparTexto,
  formatCurrency,
  formatProcessoForDisplay,
  somarDividas,
} from "./utils.js";

/** O que o Excel leria como fórmula entra como texto. */
export const semFormula = (valor) =>
  /^[=+\-@\t\r]/.test(String(valor ?? "")) ? `'${valor}` : valor;

/**
 * Põe lado a lado os totais por exequente.
 * @param {object[]} somas - Resultados de "somarDividas".
 * @returns {{nome: string, valores: number[]}[]} A última linha é o total.
 */
export function tabelarTotais(somas, exequentes) {
  const ids = [
    ...new Set(somas.flatMap((s) => s.porExequente.map((e) => e.exequenteId))),
  ];
  const linhas = ids
    .map((id) => ({
      nome: exequentes.find((e) => e.id === id)?.nome || "Exequente não encontrado",
      valores: somas.map(
        (s) => s.porExequente.find((e) => e.exequenteId === id)?.valor || 0
      ),
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome));
  return [...linhas, { nome: "TOTAL", valores: somas.map((s) => s.total) }];
}

export const formatarDiferenca = (valor) =>
  `${valor > 0.004 ? "+ " : ""}${formatCurrency(Math.abs(valor) < 0.005 ? 0 : valor)}`;

/** A dívida antes e depois do que está marcado, por exequente. */
export function montarTabelaDeDiferenca(antes, depois, exequentes) {
  return `<table class="data-table conf-totais">
        <thead><tr><th>Dívida</th><th>Antes</th><th>Depois</th><th>Diferença</th></tr></thead>
        <tbody>${tabelarTotais([antes, depois], exequentes)
          .map(
            ({ nome, valores: [a, d] }) =>
              `<tr><td>${escaparTexto(nome)}</td><td>${formatCurrency(
                a
              )}</td><td>${formatCurrency(d)}</td><td>${formatarDiferenca(
                d - a
              )}</td></tr>`
          )
          .join("")}</tbody>
      </table>
      <p class="conf-nota">Processos na soma: ${antes.quantidade} → ${
        depois.quantidade
      }. Extintos, fora da soma: ${antes.extintos} → ${depois.extintos}.</p>`;
}

/**
 * O total de cada devedor antes e depois do que está marcado.
 * @param {{nome: string, antes: object, depois: object}[]} devedores
 */
export function montarTabelaPorDevedor(devedores) {
  return `<table class="data-table conf-por-devedor">
        <thead><tr><th>Dívida por devedor</th><th>Antes</th><th>Depois</th><th>Diferença</th></tr></thead>
        <tbody>${devedores
          .map(
            ({ nome, antes, depois }) =>
              `<tr><td>${escaparTexto(nome)}</td><td>${formatCurrency(
                antes.total
              )}</td><td>${formatCurrency(depois.total)}</td><td>${formatarDiferenca(
                depois.total - antes.total
              )}</td></tr>`
          )
          .join("")}</tbody>
      </table>
      <p class="conf-nota">Total geral, só dos devedores acima:</p>`;
}

/** Quantos itens tiveram cada resultado. */
function contar({ resultados }) {
  const quantidades = {};
  resultados.forEach(({ resultado }) => {
    quantidades[resultado] = (quantidades[resultado] || 0) + 1;
  });
  return quantidades;
}

/**
 * Completa a gravação com o que se leu do banco depois dela.
 * @param {object} gravacao - Ver "montarResultado".
 * @param {{novos: Map, erro: Error|null, avisos: string[]}} final
 * @param {object[]} blocos - Os devedores da gravação, na ordem de "devedores".
 */
export function anotarComparacaoFinal(gravacao, { novos, erro, avisos }, blocos) {
  const obtidos = [];
  gravacao.avisos = avisos;
  if (erro) {
    console.error("Erro na comparação final:", erro);
    gravacao.erroFinal = explicarErro(erro);
  }
  blocos.forEach((bloco, i) => {
    const devedor = gravacao.devedores[i];
    const novo = novos.get(bloco);
    if (novo && !novo.impedimento) {
      const { processos } = novo.comparacao.banco;
      devedor.somas.push(somarDividas(processos));
      obtidos.push(...processos);
      return;
    }
    devedor.erroFinal = novo?.impedimento || gravacao.erroFinal;
    // Com um só devedor, não sobra o que mostrar.
    if (novo && !gravacao.variosDevedores) gravacao.erroFinal = novo.impedimento;
    else if (novo)
      gravacao.avisos.push(
        `${devedor.nome}: não foi possível comparar de novo com o SASIF. ${novo.impedimento}`
      );
  });
  if (gravacao.devedores.every(({ somas }) => somas.length === 3))
    gravacao.somas.push(somarDividas(obtidos));
}

/** Só com vários devedores: algum não pôde ser lido de novo, e os outros, sim. */
const temDevedorSemComparacao = ({ variosDevedores, devedores }) =>
  variosDevedores && devedores.some(({ erroFinal }) => erroFinal);

/** Se o usuário ainda precisa conferir algo. */
export const temItensAConferir = (gravacao) =>
  temDevedorSemComparacao(gravacao) ||
  [...gravacao.resultados.values()].some(
    ({ resultado }) => resultado !== "gravado"
  );

/**
 * Monta o conteúdo da janela do resultado.
 * @param {object} gravacao - "resultados", "interrupcao", "avisos", "somas"
 * (antes, esperado e, se houve comparação final, obtido), "somaDosGravados",
 * "erroFinal", "exequentes", "nomeDoRelatorio", "nomeDoBackup" e "comoRetomar",
 * a frase que diz o que ocorre ao abrir o mesmo arquivo de novo. Os "devedores" da
 * gravação têm "nome", "itens", "somas" e "erroFinal"; com "variosDevedores", o
 * resultado e os totais saem também por devedor.
 */
export function montarResultado(gravacao) {
  const { resultados, interrupcao, avisos, erroFinal } = gravacao;
  const quantidades = contar(gravacao);
  const conteudo = document.createElement("div");
  conteudo.className = "conf-resumo";
  const lista = (itens) =>
    `<ul>${itens.map((item) => `<li>${item}</li>`).join("")}</ul>`;

  // Os itens de um processo têm o mesmo resultado e o mesmo motivo.
  const porMotivo = new Map();
  resultados.forEach(({ resultado, motivo }, item) => {
    if (resultado === "gravado") return;
    const chave = `${resultado}|${motivo}`;
    if (!porMotivo.has(chave))
      porMotivo.set(chave, { resultado, motivo, numeros: new Set() });
    porMotivo.get(chave).numeros.add(formatProcessoForDisplay(item.numero));
  });
  const problemas = [...porMotivo.values()].map(({ resultado, motivo, numeros }) => {
    const exibidos = [...numeros];
    const resto = exibidos.length - 10;
    return `<strong>${RESULTADOS[resultado]}</strong> (${
      exibidos.length
    } processo${exibidos.length > 1 ? "s" : ""}): ${exibidos
      .slice(0, 10)
      .join(", ")}${resto > 0 ? ` e mais ${resto}, no relatório` : ""}.<br>Motivo: ${escaparTexto(
      motivo
    )}`;
  });

  conteudo.innerHTML = `
    <ul class="conf-resultado">${Object.entries(RESULTADOS)
      .filter(([id]) => id === "gravado" || quantidades[id])
      .map(
        ([id, nome]) =>
          `<li class="conf-res-${id}">${nome}: <strong>${
            quantidades[id] || 0
          }</strong> de ${resultados.size} item(ns)</li>`
      )
      .join("")}</ul>
    ${
      interrupcao
        ? `<p class="conf-impedimento">A gravação foi interrompida: ${escaparTexto(interrupcao)}</p>`
        : ""
    }
    ${problemas.length > 0 ? `<p><strong>O que não saiu como esperado:</strong></p>${lista(problemas)}` : ""}
    ${gravacao.variosDevedores ? montarResultadoPorDevedor(gravacao) : ""}
    ${avisos.length > 0 ? `<p><strong>Confira no cadastro:</strong></p>${lista(avisos.map(escaparTexto))}` : ""}
    ${gravacao.variosDevedores ? montarTotaisPorDevedor(gravacao.devedores) : ""}
    ${montarTabelaDeTotais(gravacao)}
    ${
      erroFinal
        ? `<p class="conf-impedimento">Não foi possível comparar de novo com o SASIF: ${escaparTexto(
            erroFinal
          )}</p>
          <p><strong>O que fazer:</strong> quando a conexão voltar, atualize a página (tecla F5) e abra de novo o mesmo arquivo. ${escaparTexto(gravacao.comoRetomar)}</p>`
        : resultados.size > (quantidades.gravado || 0)
          ? `<p><strong>O que fazer:</strong> feche esta janela. A tela mostrará o que falta, já comparado com a situação atual.</p>`
          : temDevedorSemComparacao(gravacao)
            ? `<p><strong>O que fazer:</strong> tudo foi gravado, mas confira no cadastro o devedor indicado acima, que não pôde ser comparado de novo.</p>`
            : `<p><strong>Tudo o que você aprovou foi gravado e conferido.</strong> Não é preciso fazer mais nada.</p>`
    }
    <p class="conf-nota">O relatório "${escaparTexto(
      gravacao.nomeDoRelatorio
    )}" foi enviado para a pasta de downloads. O backup feito antes da gravação é "${escaparTexto(
      gravacao.nomeDoBackup
    )}".
    <button type="button" class="btn-secondary" data-relatorio>Baixar o relatório de novo</button></p>`;
  conteudo
    .querySelector("[data-relatorio]")
    .addEventListener("click", () => baixarRelatorio(gravacao));
  return conteudo;
}

/** Quantos itens de cada devedor tiveram cada resultado. */
function montarResultadoPorDevedor({ devedores, resultados }) {
  const quantidades = contar({ resultados });
  const colunas = Object.entries(RESULTADOS).filter(
    ([id]) => id === "gravado" || quantidades[id]
  );
  return `<table class="data-table conf-por-devedor conf-resultado-por-devedor">
      <thead><tr><th>Itens por devedor</th>${colunas
        .map(([, nome]) => `<th>${nome}</th>`)
        .join("")}</tr></thead>
      <tbody>${devedores
        .map(({ nome, itens }) => {
          const doDevedor = contar({
            resultados: itens.map((item) => resultados.get(item)),
          });
          return `<tr><td>${escaparTexto(nome)}</td>${colunas
            .map(([id]) => `<td>${doDevedor[id] || 0}</td>`)
            .join("")}</tr>`;
        })
        .join("")}</tbody>
    </table>`;
}

const NOMES_DAS_SOMAS = ["Antes", "Esperado", "Obtido"];

function montarTotaisPorDevedor(devedores) {
  return `<table class="data-table conf-por-devedor">
      <thead><tr><th>Dívida por devedor</th>${NOMES_DAS_SOMAS.map(
        (nome) => `<th>${nome}</th>`
      ).join("")}</tr></thead>
      <tbody>${devedores
        .map(
          ({ nome, somas }) =>
            `<tr><td>${escaparTexto(nome)}</td>${NOMES_DAS_SOMAS.map(
              (_, i) =>
                `<td>${somas[i] ? formatCurrency(somas[i].total) : "não lido"}</td>`
            ).join("")}</tr>`
        )
        .join("")}</tbody>
    </table>
    <p class="conf-nota">Total geral, só dos devedores desta gravação:</p>`;
}

function montarTabelaDeTotais({ variosDevedores, somas, somaDosGravados, exequentes }) {
  const [, esperado, obtido] = somas;
  const iguais = (a, b) => Math.abs(a - b) < 0.005;
  const explicacao = !obtido
    ? "O total obtido não pôde ser lido."
    : iguais(esperado.total, obtido.total)
      ? "O total obtido é igual ao esperado."
      : iguais(somaDosGravados.total, obtido.total)
        ? "O total obtido é diferente do esperado só por causa dos itens que não foram gravados."
        : `O total obtido é diferente do esperado. Outra pessoa pode ter alterado processos ${
            variosDevedores
              ? "destes devedores. Confira a página daquele em que há diferença"
              : "deste devedor. Confira a página dele"
          }.`;
  const nomes = NOMES_DAS_SOMAS.slice(0, somas.length);
  return `<table class="data-table conf-totais">
      <thead><tr><th>Dívida</th>${nomes.map((n) => `<th>${n}</th>`).join("")}</tr></thead>
      <tbody>${tabelarTotais(somas, exequentes)
        .map(
          ({ nome, valores }) =>
            `<tr><td>${escaparTexto(nome)}</td>${valores
              .map((v) => `<td>${formatCurrency(v)}</td>`)
              .join("")}</tr>`
        )
        .join("")}</tbody>
    </table>
    <p class="conf-nota">${explicacao}</p>`;
}

/** O que ocorreu com cada item do arquivo, inclusive os que não foram marcados. */
export function baixarRelatorio(gravacao) {
  const { linhas, resultados, somas, exequentes, avisos, variosDevedores } = gravacao;
  // A coluna do devedor só existe quando pode haver mais de um.
  const comDevedor = (nome, celulas) =>
    variosDevedores ? [nome, ...celulas] : celulas;
  const corpo = linhas.flatMap((linha) =>
    linha.itens.map((item) => {
      const { resultado, motivo, final } = resultados.get(item) || {};
      const semGravacao = {
        impedido: ["Impedido", item.impedimento],
        igual: ["Já estava assim", ""],
        pendente: ["Desmarcado", ""],
      }[item.estado];
      return comDevedor(variosDevedores && gravacao.getDevedor(linha), [
        formatProcessoForDisplay(linha.numero),
        NOMES_DOS_BLOCOS[item.bloco],
        ...(resultado ? [RESULTADOS[resultado], motivo] : semGravacao),
        item.banco,
        item.proposto,
        final ?? "",
        item.avisos.join(" | "),
        item.fonte,
        item.observacao,
      ]);
    })
  );
  const informar = (nome, valor) => [nome, valor];
  const montarTotais = (nome, titulo, doTotal) => [
    comDevedor(nome, [titulo, ...NOMES_DAS_SOMAS.slice(0, doTotal.length)]),
    ...tabelarTotais(doTotal, exequentes).map(({ nome: exequente, valores }) =>
      comDevedor(nome, [exequente, ...valores.map((v) => formatCurrency(v))])
    ),
  ];
  baixarCsv(
    [
      comDevedor("Devedor", [
        "Processo", "Item", "Resultado", "Motivo", "Valor anterior", "Valor novo",
        "No SASIF ao final", "Avisos", "Fonte", "Observação",
      ]),
      ...corpo,
      [],
      ...(variosDevedores
        ? gravacao.informacoes.map(([nome, valor]) => informar(nome, valor))
        : [informar("Devedor", gravacao.devedores[0].nome)]),
      informar("Início da gravação", gravacao.inicio.toLocaleString("pt-BR")),
      informar("Fim da gravação", gravacao.fim.toLocaleString("pt-BR")),
      informar("Backup feito antes", gravacao.nomeDoBackup),
      informar("Interrupção", gravacao.interrupcao || "Não houve"),
      informar(
        "Comparação final",
        gravacao.erroFinal ? `Não foi possível: ${gravacao.erroFinal}` : "Feita"
      ),
      ...(variosDevedores
        ? gravacao.devedores
            .filter(({ erroFinal }) => erroFinal)
            .map(({ nome }) => informar("Sem comparação final", nome))
        : []),
      ...avisos.map((aviso) => informar("Conferir no cadastro", aviso)),
      [],
      ...(variosDevedores
        ? gravacao.devedores.flatMap((devedor) => [
            ...montarTotais(devedor.nome, "Dívida do devedor", devedor.somas),
            [],
          ])
        : []),
      ...montarTotais("TODOS OS DEVEDORES DESTA GRAVAÇÃO", "Dívida", somas),
    ].map((linha) => linha.map(semFormula)),
    gravacao.nomeDoRelatorio
  );
}
