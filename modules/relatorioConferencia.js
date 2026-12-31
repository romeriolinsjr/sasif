// ==================================================================
// Módulo: relatorioConferencia.js
// Responsabilidade: Resultado da gravação do arquivo de conferência e de
// "Desfazer Gravação": a janela e o relatório em CSV. Reúne também o que as duas
// telas e o CSV da comparação usam igual.
// ==================================================================

import { baixarCsv } from "./conferenciaPje.js";
import { NOMES_DOS_BLOCOS } from "./comparacaoConferencia.js";
import { RESULTADOS } from "./gravacaoPorProcesso.js";
import {
  escaparTexto,
  formatCurrency,
  formatProcessoForDisplay,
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

/** Quantos itens tiveram cada resultado. */
function contar({ resultados }) {
  const quantidades = {};
  resultados.forEach(({ resultado }) => {
    quantidades[resultado] = (quantidades[resultado] || 0) + 1;
  });
  return quantidades;
}

/**
 * Monta o conteúdo da janela do resultado.
 * @param {object} gravacao - "resultados", "interrupcao", "avisos", "somas"
 * (antes, esperado e, se houve comparação final, obtido), "somaDosGravados",
 * "erroFinal", "exequentes", "nomeDoRelatorio", "nomeDoBackup" e "comoRetomar",
 * a frase que diz o que ocorre ao abrir o mesmo arquivo de novo.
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
    ${avisos.length > 0 ? `<p><strong>Confira no cadastro:</strong></p>${lista(avisos.map(escaparTexto))}` : ""}
    ${montarTabelaDeTotais(gravacao)}
    ${
      erroFinal
        ? `<p class="conf-impedimento">Não foi possível comparar de novo com o SASIF: ${escaparTexto(
            erroFinal
          )}</p>
          <p><strong>O que fazer:</strong> quando a conexão voltar, atualize a página (tecla F5) e abra de novo o mesmo arquivo. ${escaparTexto(gravacao.comoRetomar)}</p>`
        : resultados.size > (quantidades.gravado || 0)
          ? `<p><strong>O que fazer:</strong> feche esta janela. A tela mostrará o que falta, já comparado com a situação atual.</p>`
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

function montarTabelaDeTotais({ somas, somaDosGravados, exequentes }) {
  const [, esperado, obtido] = somas;
  const iguais = (a, b) => Math.abs(a - b) < 0.005;
  const explicacao = !obtido
    ? "O total obtido não pôde ser lido."
    : iguais(esperado.total, obtido.total)
      ? "O total obtido é igual ao esperado."
      : iguais(somaDosGravados.total, obtido.total)
        ? "O total obtido é diferente do esperado só por causa dos itens que não foram gravados."
        : "O total obtido é diferente do esperado. Outra pessoa pode ter alterado processos deste devedor. Confira a página dele.";
  const nomes = ["Antes", "Esperado", "Obtido"].slice(0, somas.length);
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
  const { linhas, resultados, somas, exequentes, avisos } = gravacao;
  const corpo = linhas.flatMap((linha) =>
    linha.itens.map((item) => {
      const { resultado, motivo, final } = resultados.get(item) || {};
      const semGravacao = {
        impedido: ["Impedido", item.impedimento],
        igual: ["Já estava assim", ""],
        pendente: ["Desmarcado", ""],
      }[item.estado];
      return [
        formatProcessoForDisplay(linha.numero),
        NOMES_DOS_BLOCOS[item.bloco],
        ...(resultado ? [RESULTADOS[resultado], motivo] : semGravacao),
        item.banco,
        item.proposto,
        final ?? "",
        item.avisos.join(" | "),
        item.fonte,
        item.observacao,
      ];
    })
  );
  const informar = (nome, valor) => [nome, valor];
  const nomes = ["Antes", "Esperado", "Obtido"].slice(0, somas.length);
  baixarCsv(
    [
      [
        "Processo", "Item", "Resultado", "Motivo", "Valor anterior", "Valor novo",
        "No SASIF ao final", "Avisos", "Fonte", "Observação",
      ],
      ...corpo,
      [],
      informar("Devedor", gravacao.razaoSocial),
      informar("Início da gravação", gravacao.inicio.toLocaleString("pt-BR")),
      informar("Fim da gravação", gravacao.fim.toLocaleString("pt-BR")),
      informar("Backup feito antes", gravacao.nomeDoBackup),
      informar("Interrupção", gravacao.interrupcao || "Não houve"),
      informar(
        "Comparação final",
        gravacao.erroFinal ? `Não foi possível: ${gravacao.erroFinal}` : "Feita"
      ),
      ...avisos.map((aviso) => informar("Conferir no cadastro", aviso)),
      [],
      ["Dívida", ...nomes],
      ...tabelarTotais(somas, exequentes).map(({ nome, valores }) => [
        nome,
        ...valores.map((v) => formatCurrency(v)),
      ]),
    ].map((linha) => linha.map(semFormula)),
    gravacao.nomeDoRelatorio
  );
}
