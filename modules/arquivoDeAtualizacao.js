// ==================================================================
// Módulo: arquivoDeAtualizacao.js
// Responsabilidade: Conferir o arquivo de atualização, que traz mudanças de vários
// devedores, e comparar cada um com o banco, pelas regras de
// comparacaoConferencia.js. Só lê: não mostra nada na tela nem grava.
// O formato do arquivo está em docs/ARQUIVO_DE_CONFERENCIA.md.
// ==================================================================

import { emBlocos } from "./conferenciaPje.js";
import {
  ArquivoRecusado,
  compararComBanco,
  conferirPartes,
  criarConferidor,
  lerCadastros,
  lerIdentificacao,
  lerSituacaoNoBanco,
} from "./comparacaoConferencia.js";

const VERSAO = 1;
const MAXIMO_DE_DEVEDORES = 100;
const MAXIMO_DE_PROCESSOS = 500;
/** Devedores lidos do banco ao mesmo tempo. */
const DEVEDORES_POR_VEZ = 10;

/** A data do backup é a referência do arquivo: sem ela, não se sabe a idade dele. */
function getProblemaDaReferencia(texto) {
  const formato = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
  if (typeof texto !== "string" || !formato.test(texto))
    return 'é obrigatório e deve ser igual a "_info.geradoEm" do backup completo, como "2026-12-28T13:05:00.000Z"';
  const data = new Date(texto);
  // O navegador aceita 30 de fevereiro e avança o dia.
  if (
    Number.isNaN(data.getTime()) ||
    data.toISOString().slice(0, 19) !== texto.slice(0, 19)
  )
    return `a data "${texto}" não existe`;
  if (data > new Date()) return `a data ${data.toLocaleString("pt-BR")} é futura`;
  return "";
}

/**
 * Confere a forma do arquivo, sem consultar o banco, e reúne todos os problemas.
 * @param {string} texto - O conteúdo do arquivo.
 * @returns {{referencia: Date, devedores: object[]}} Cada devedor tem as mesmas
 * partes do arquivo de conferência.
 */
export function lerArquivoDeAtualizacao(texto) {
  const conteudo = lerIdentificacao(texto, "atualizacao", VERSAO);
  const problemas = [];
  const geral = criarConferidor(problemas, "");
  const recusarSeHouver = () => {
    if (problemas.length > 0) throw new ArquivoRecusado(problemas);
  };

  geral.conferirCampos(conteudo, ["arquivo", "devedores"], "");
  geral.conferirCampos(
    conteudo.arquivo,
    ["sistema", "tipo", "versao", "projeto", "backupGeradoEm"],
    "",
    "arquivo."
  );
  const { backupGeradoEm } = conteudo.arquivo;
  const daReferencia = getProblemaDaReferencia(backupGeradoEm);
  if (daReferencia) geral.anotar("", "arquivo.backupGeradoEm", daReferencia);

  const { devedores } = conteudo;
  if (!Array.isArray(devedores) || devedores.length === 0) {
    geral.anotar("", "devedores", "deve ser uma lista com pelo menos um devedor");
    recusarSeHouver();
  }
  const contar = (lista) => (Array.isArray(lista) ? lista.length : 0);
  const propostas = devedores.reduce(
    (total, d) => total + contar(d?.alteracoes) + contar(d?.novos),
    0
  );
  if (devedores.length > MAXIMO_DE_DEVEDORES)
    geral.anotar(
      "",
      "devedores",
      `há ${devedores.length}, e o limite é ${MAXIMO_DE_DEVEDORES}. Divida o arquivo`
    );
  if (propostas > MAXIMO_DE_PROCESSOS)
    geral.anotar(
      "",
      "alteracoes e novos",
      `há ${propostas} processos com proposta, e o limite é ${MAXIMO_DE_PROCESSOS}. Divida o arquivo`
    );

  const noArquivo = { propostas: new Map(), situacoes: new Map() };
  const cnpjs = new Set();
  const lidos = devedores.map((parte, i) => {
    const posicao = `devedores, item ${i + 1}`;
    if (parte === null || typeof parte !== "object" || Array.isArray(parte)) {
      geral.anotar("", posicao, "não está no formato esperado");
      return null;
    }
    const conferidor = criarConferidor(
      problemas,
      String(parte.devedor?.razaoSocial || parte.devedor?.cnpj || posicao)
    );
    conferidor.conferirCampos(
      parte,
      ["devedor", "situacao", "alteracoes", "novos"],
      ""
    );
    const lido = conferirPartes(parte, conferidor, noArquivo);
    const cnpj = String(parte.devedor?.cnpj ?? "").replace(/\D/g, "");
    if (cnpj && cnpjs.has(cnpj))
      conferidor.anotar("", "devedor.cnpj", "o devedor aparece mais de uma vez no arquivo");
    cnpjs.add(cnpj);
    if (
      Array.isArray(parte.alteracoes) &&
      Array.isArray(parte.novos) &&
      parte.alteracoes.length + parte.novos.length === 0
    )
      conferidor.anotar("", "alteracoes e novos", "não há proposta para este devedor");
    return lido;
  });
  recusarSeHouver();
  return {
    referencia: new Date(backupGeradoEm),
    devedores: lidos.map((lido) => lido()),
  };
}

/** O devedor não identificado no banco: todos os itens ficam impedidos. */
function impedirDevedor(conteudo, { exequentes, motivos }, motivo) {
  const comparacao = compararComBanco(conteudo, {
    devedor: {},
    nomesDosDevedores: new Map(),
    processos: [],
    deOutros: [],
    exequentes,
    motivos,
    datas: new Map(),
    porIdentificador: new Map(),
  });
  comparacao.linhas.forEach((linha) => {
    linha.grupo = "impedidos";
    linha.resumo = linha.itens[0].bloco === "novo" ? linha.resumo : "";
    linha.itens.forEach((item) =>
      Object.assign(item, {
        estado: "impedido",
        pedeDecisao: false,
        impedimento: "O devedor está impedido. O motivo está no início do bloco dele.",
        alertas: new Set(),
        avisos: [],
        digitos: [],
        banco: "",
        arquivo: "",
      })
    );
  });
  return { conteudo, comparacao, impedimento: motivo };
}

/**
 * Lê o banco e compara os devedores, com os cadastros lidos uma só vez. Sem
 * internet, dá erro. O problema em um devedor não impede os demais.
 * @param {object[]} conteudos - As partes do arquivo, uma por devedor.
 * @param {(bloco?: {conteudo: object, comparacao: object, impedimento: string}) =>
 * void} aoLer - Chamada depois dos cadastros e a cada devedor comparado. Se der
 * erro, a leitura para.
 */
export async function compararCada(conteudos, aoLer) {
  const cadastros = await lerCadastros();
  aoLer();
  await emBlocos(conteudos, DEVEDORES_POR_VEZ, (parte) =>
    Promise.all(
      parte.map(async (conteudo) => {
        let bloco;
        try {
          const banco = await lerSituacaoNoBanco(conteudo, cadastros);
          bloco = {
            conteudo,
            comparacao: compararComBanco(conteudo, banco),
            impedimento: "",
          };
        } catch (error) {
          if (!(error instanceof ArquivoRecusado)) throw error;
          const motivo = error.problemas.map((p) => p.motivo).join("; ");
          bloco = impedirDevedor(
            conteudo,
            cadastros,
            `${motivo.charAt(0).toUpperCase()}${motivo.slice(1)}.`
          );
        }
        aoLer(bloco);
      })
    )
  );
}

/**
 * Compara todos os devedores do arquivo.
 * @param {object} arquivo - O resultado de "lerArquivoDeAtualizacao".
 * @param {(feitos: number, total: number) => void} aoAvancar
 * @returns {Promise<{conteudo: object, comparacao: object, impedimento: string}[]>}
 * Primeiro os impedidos; depois, na ordem da lista de Grandes Devedores.
 */
export async function compararDevedores({ devedores }, aoAvancar) {
  const blocos = [];
  await compararCada(devedores, (bloco) => {
    if (bloco) blocos.push(bloco);
    aoAvancar(blocos.length, devedores.length);
  });
  const prioridade = ({ comparacao, impedimento }) =>
    impedimento ? -1 : comparacao.banco.devedor.nivelPrioridade || 0;
  const nome = ({ conteudo, comparacao }) =>
    comparacao.banco.devedor.razaoSocial || conteudo.devedor.razaoSocial || "";
  const posicao = ({ conteudo }) => devedores.indexOf(conteudo);
  return blocos.sort(
    (a, b) =>
      prioridade(a) - prioridade(b) ||
      nome(a).localeCompare(nome(b)) ||
      posicao(a) - posicao(b)
  );
}
