// ==================================================================
// Módulo: cdas.js
// Responsabilidade: Reconhecer os números de CDA num texto, comparar duas listas
// e conferir o dígito verificador. Serve só à conferência com o PJe: a busca e os
// formulários continuam com "getCdasNormalizadas" (utils.js).
// ==================================================================

/**
 * Formatos conhecidos. O texto é comparado em maiúsculas. O primeiro é o único
 * com dígito verificador conferido.
 */
const FORMATOS = [
  // 41 4 25 000001-19, 41.4.25.000001-19 ou 4142500000119
  { nome: "inscricao", regra: /\d{2}[ .]?\d[ .]?\d{2}[ .]?\d{6}[-. ]?\d{2}/y },
  // 00001.000001/2020-01
  { nome: "processo", regra: /\d{5}\.?\d{6}\/\d{4}-?\d{2}/y },
  // 1.041.000001/20-01
  { nome: "autarquia", regra: /\d\.?\d{3}\.?\d{6}\/\d{2}-?\d{2}/y },
  // FGRN202000001 e CSRN202000001
  { nome: "fgts", regra: /(?:FG|CS)[A-Z]{2} ?\d{9}/y },
  // 35.000.001-1
  { nome: "previdenciaria", regra: /\d{2}\.?\d{3}\.?\d{3}-?\d/y },
  // 00001/2020 e 0001/2020
  { nome: "ano", regra: /\d{1,6}\/\d{4}/y },
];

const ASPAS_NAS_PONTAS = /^["'“”‘’`\s]+|["'“”‘’`\s.]+$/g;
const PALAVRA_CDA = /^CDAS?(?:\s*(?:N[º°.]*|:))?\s+(?=\S*\d)/i;
/** Um número em formato desconhecido: pode ter poucas letras no início. */
const NUMERO_DESCONHECIDO = /^[A-Z]{0,6}\d[\d ./-]*$/;

/** O número não pode ser parte de outro maior. */
function estaSolto(texto, inicio, fim) {
  return (
    !/[\dA-Z./-]/.test(texto[inicio - 1] || " ") &&
    !/^(?:[\dA-Z/]|[.-]\d)/.test(texto.slice(fim))
  );
}

/** Procura, em qualquer posição do trecho, os números de formato conhecido. */
function acharConhecidas(trecho) {
  const texto = trecho.toUpperCase();
  const achadas = [];
  let i = 0;
  while (i < texto.length) {
    const achada = FORMATOS.map(({ nome, regra }) => {
      regra.lastIndex = i;
      const [numero] = regra.exec(texto) || [];
      return { formato: nome, numero, inicio: i, fim: i + (numero?.length || 0) };
    }).find((a) => a.numero && estaSolto(texto, a.inicio, a.fim));
    if (achada) achadas.push(achada);
    i = achada ? achada.fim : i + 1;
  }
  return achadas;
}

/** Só espaço, ponto e hífen são formatação; a barra e as letras são do número. */
const montarChave = (numero) => numero.toUpperCase().replace(/[ .-]/g, "");

/**
 * Separa o texto em CDAs e anotações. O que não for reconhecido nunca é
 * descartado: aparece com o texto original.
 * @param {string|string[]} cdas - O texto do campo ou a lista do arquivo.
 * @returns {{original: string, chave: string, formato: string, anotacao: string}[]}
 * "formato" é o da CDA, "desconhecido" ou, se não for CDA, "texto".
 */
export function reconhecerCdas(cdas) {
  // O espaço não separa: o número pode tê-lo.
  const trechos = Array.isArray(cdas)
    ? cdas
    : String(cdas || "").split(/[,;\n]|\s+e\s+/i);
  return trechos.flatMap((bruto) => {
    const original = bruto
      .replace(/\s+/g, " ")
      .replace(ASPAS_NAS_PONTAS, "")
      .replace(PALAVRA_CDA, "");
    if (!original) return [];

    const achadas = acharConhecidas(original);
    if (achadas.length === 0) {
      const texto = original.toUpperCase();
      return NUMERO_DESCONHECIDO.test(texto)
        ? [{ original, chave: montarChave(texto), formato: "desconhecido", anotacao: "" }]
        : [{ original, chave: texto, formato: "texto", anotacao: "" }];
    }

    let resto = original;
    [...achadas].reverse().forEach(({ inicio, fim }) => {
      resto = `${resto.slice(0, inicio)} ${resto.slice(fim)}`;
    });
    // Sem letra nem número, o que sobra é só pontuação.
    const anotacao = /[\p{L}\d]/u.test(resto)
      ? resto.replace(/\s+/g, " ").trim()
      : "";
    const reconhecidas = achadas.map(({ formato, numero, inicio, fim }) => ({
      original: original.slice(inicio, fim),
      chave: montarChave(numero),
      formato,
      anotacao: achadas.length === 1 ? anotacao : "",
    }));
    // Entre várias CDAs, não dá para saber de qual é a anotação.
    return anotacao && achadas.length > 1
      ? [
          ...reconhecidas,
          {
            original: anotacao,
            chave: anotacao.toUpperCase(),
            formato: "texto",
            anotacao: "",
          },
        ]
      : reconhecidas;
  });
}

/** O texto da CDA, com a anotação, se houver. */
export const descreverCda = ({ original, anotacao }) =>
  anotacao ? `${original} (anotação: ${anotacao})` : original;

/** Módulo 11, com pesos de 2 a 9 da direita para a esquerda. */
function calcularDigito(numero) {
  const soma = [...numero]
    .reverse()
    .reduce((total, digito, i) => total + Number(digito) * (2 + (i % 8)), 0);
  const resto = soma % 11;
  return String(resto < 2 ? 0 : 11 - resto);
}

/**
 * Se os dois últimos dígitos da CDA de 13 dígitos não seguem a regra. É só um
 * indício de erro de digitação: há exceções. Nos demais formatos, é sempre false.
 */
export function digitoNaoConfere({ formato, chave }) {
  if (formato !== "inscricao") return false;
  const base = chave.slice(0, 11);
  const primeiro = calcularDigito(base);
  return chave.slice(11) !== primeiro + calcularDigito(base + primeiro);
}

/**
 * Se a CDA proposta é a atual com o dígito corrigido: só ele muda, e o novo
 * confere. Só o formato de 13 dígitos tem dígito verificador.
 */
function ehCorrecaoDeDigito(de, para) {
  return (
    de.formato === "inscricao" &&
    para.formato === "inscricao" &&
    de.chave.slice(0, 11) === para.chave.slice(0, 11) &&
    de.anotacao.toUpperCase() === para.anotacao.toUpperCase() &&
    !digitoNaoConfere(para)
  );
}

const soDigitos = (texto) => texto.replace(/\D/g, "");

/** Se os números têm o mesmo tamanho e diferem em até dois dígitos. */
function saoParecidas(a, b) {
  if (a.formato !== b.formato || a.chave.length !== b.chave.length) return false;
  return [...a.chave].filter((letra, i) => letra !== b.chave[i]).length <= 2;
}

/**
 * Compara as CDAs do banco com as propostas.
 * @param {string} atuais - O texto do campo.
 * @param {string[]} propostas - A lista do arquivo.
 * @returns {object} As CDAs "acrescentadas", "retiradas" e "mantidas"; as
 * "alteradas", com o mesmo número e outro texto; os "textosPerdidos" e os
 * "textosNovos", que não são CDA; as "correcoesDeDigito", pares em que só o
 * dígito verificador muda e o novo confere; e as "parecidas", pares de retirada
 * e acrescentada que podem ser correção de digitação.
 */
export function compararCdas(atuais, propostas) {
  const porChave = (lista) =>
    new Map(lista.map((cda) => [`${cda.formato === "texto"}${cda.chave}`, cda]));
  const antes = porChave(reconhecerCdas(atuais));
  const depois = porChave(reconhecerCdas(propostas));
  const ehTexto = (cda) => cda.formato === "texto";

  const soAntes = [...antes].filter(([chave]) => !depois.has(chave)).map(([, c]) => c);
  const soDepois = [...depois].filter(([chave]) => !antes.has(chave)).map(([, c]) => c);
  const mantidas = [];
  const alteradas = [];
  antes.forEach((de, chave) => {
    const para = depois.get(chave);
    if (!para || ehTexto(de)) return;
    if (de.anotacao.toUpperCase() === para.anotacao.toUpperCase())
      mantidas.push(para);
    else alteradas.push({ de, para });
  });

  let retiradas = soAntes.filter((cda) => !ehTexto(cda));
  let acrescentadas = soDepois.filter((cda) => !ehTexto(cda));
  // Mesmos dígitos, com outras letras: é o texto que muda.
  retiradas = retiradas.filter((de) => {
    const para = acrescentadas.find(
      (cda) => soDigitos(cda.chave) === soDigitos(de.chave)
    );
    if (!para) return true;
    acrescentadas = acrescentadas.filter((cda) => cda !== para);
    alteradas.push({ de, para });
    return false;
  });

  const correcoesDeDigito = [];
  retiradas = retiradas.filter((de) => {
    const para = acrescentadas.find((cda) => ehCorrecaoDeDigito(de, cda));
    if (!para) return true;
    acrescentadas = acrescentadas.filter((cda) => cda !== para);
    correcoesDeDigito.push({ de, para });
    return false;
  });

  const parecidas = [];
  retiradas.forEach((de) => {
    const para = acrescentadas.find(
      (cda) => saoParecidas(de, cda) && !parecidas.some((p) => p.para === cda)
    );
    if (para) parecidas.push({ de, para });
  });
  return {
    acrescentadas,
    retiradas,
    mantidas,
    alteradas,
    correcoesDeDigito,
    textosPerdidos: soAntes.filter(ehTexto),
    textosNovos: soDepois.filter(ehTexto),
    parecidas,
  };
}
