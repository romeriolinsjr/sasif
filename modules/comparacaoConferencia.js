// ==================================================================
// Módulo: comparacaoConferencia.js
// Responsabilidade: Conferir o arquivo de conferência preenchido e compará-lo com
// o banco. Só lê: não mostra nada na tela nem grava. O arquivo de atualização, com
// vários devedores, usa as mesmas funções (arquivoDeAtualizacao.js).
// O formato do arquivo está em docs/ARQUIVO_DE_CONFERENCIA.md.
// ==================================================================

import { db } from "./firebase.js";
import {
  VERSAO_DO_ARQUIVO,
  emBlocos,
  formatarDataLocal,
  lerItens,
} from "./conferenciaPje.js";
import { ordenarProcessosParaExportacao } from "./devedores.js";
import {
  buscarDataDoCalculo,
  buscarProcesso,
  getProblemaDosDados,
  getStatusAoApensar,
  getStatusAoDesapensar,
  montarCamposDasCdas,
  montarCamposDoStatus,
} from "./regrasProcessos.js";
import {
  compararCdas,
  digitoNaoConfere,
  reconhecerCdas,
} from "./cdas.js";
import {
  formatCNPJForDisplay,
  formatCurrency,
  formatProcessoForDisplay,
  getValorDaDivida,
  simplificarTexto,
  somarDividas,
} from "./utils.js";

// ==================================================================
// SEÇÃO: CONFERÊNCIA DO ARQUIVO
// ==================================================================

const TAMANHO_MAXIMO = 5 * 1024 * 1024;
const TIPOS = ["piloto", "apenso", "autônomo"];
const STATUS = ["Ativo", "Suspenso", "Baixado", "Extinto"];

/** Recusa do arquivo, com todos os problemas encontrados. */
export class ArquivoRecusado extends Error {
  constructor(problemas) {
    super("O arquivo foi recusado.");
    /**
     * O "devedor" só consta do arquivo de atualização.
     * @type {{devedor?: string, processo: string, campo: string, motivo: string}[]}
     */
    this.problemas = problemas;
  }
}

const ehObjeto = (valor) =>
  valor !== null && typeof valor === "object" && !Array.isArray(valor);
const lista = (valores) => valores.map((v) => `"${v}"`).join(", ");
const hojeEmTexto = () => formatarDataLocal(new Date());

/** AAAA-MM-DD para DD/MM/AAAA. */
export const exibirData = (data) => data.split("-").reverse().join("/");

function getProblemaDaData(data) {
  if (typeof data !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(data))
    return "deve ser uma data no formato AAAA-MM-DD";
  const [ano, mes, dia] = data.split("-").map(Number);
  const real = new Date(ano, mes - 1, dia);
  if (real.getMonth() !== mes - 1 || real.getDate() !== dia || ano < 1900)
    return `a data "${data}" não existe`;
  if (data > hojeEmTexto()) return `a data ${exibirData(data)} é futura`;
  return "";
}

function getProblemaDoValor(valor) {
  if (typeof valor !== "number" || !Number.isFinite(valor))
    return "deve ser um número, sem aspas nem separador de milhar";
  if (valor < 0) return "não pode ser negativo";
  if (Math.abs(valor * 100 - Math.round(valor * 100)) > 1e-4)
    return "não pode ter mais de duas casas decimais";
  return "";
}

/** Os 20 dígitos, ou null se o número não estiver completo. */
function lerNumero(numero) {
  if (
    typeof numero !== "string" ||
    !/^(\d{20}|\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4})$/.test(numero.trim())
  )
    return null;
  return numero.replace(/\D/g, "");
}

/**
 * Reúne os problemas de forma, em vez de parar no primeiro.
 * @param {object[]} problemas - A lista a preencher.
 * @param {string} [devedor] - O devedor a que se referem, se houver vários.
 */
export function criarConferidor(problemas, devedor) {
  const anotar = (processo, campo, motivo) =>
    problemas.push({
      ...(devedor !== undefined && { devedor }),
      processo,
      campo,
      motivo,
    });
  return {
    anotar,
    /** Confere os nomes dos campos: um erro de digitação não pode ser ignorado. */
    conferirCampos: (objeto, aceitos, processo, prefixo = "") =>
      Object.keys(objeto).forEach((campo) => {
        if (!aceitos.includes(campo))
          anotar(
            processo,
            prefixo + campo,
            `campo desconhecido. São aceitos: ${aceitos.join(", ")}`
          );
      }),
    conferirTexto: (objeto, campo, processo, prefixo = "") => {
      const valor = objeto[campo];
      if (valor !== undefined && valor !== null && typeof valor !== "string")
        anotar(processo, prefixo + campo, "deve ser um texto entre aspas");
    },
  };
}

/** O que distingue os dois arquivos que o SASIF abre. */
const ARQUIVOS = {
  conferencia: {
    nome: "um arquivo de conferência",
    refazer: "Exporte o arquivo de novo",
    card: "Abrir Arquivo Preenchido",
  },
  atualizacao: {
    nome: "um arquivo de atualização",
    refazer: "Gere o arquivo de novo",
    card: "Abrir Arquivo de Atualização",
  },
};

/**
 * Lê o texto e confere se é o arquivo esperado, deste banco. Se não for, o resto
 * não faz sentido, e o arquivo é recusado.
 * @param {"conferencia"|"atualizacao"} tipo
 * @param {number} versao - A versão do formato que se sabe ler.
 */
export function lerIdentificacao(texto, tipo, versao) {
  const problemas = [];
  const { anotar } = criarConferidor(problemas);
  const recusarSeHouver = () => {
    if (problemas.length > 0) throw new ArquivoRecusado(problemas);
  };
  const { nome, refazer } = ARQUIVOS[tipo];

  let conteudo = null;
  if (texto.length > TAMANHO_MAXIMO) {
    anotar("", "arquivo", `é grande demais para ser ${nome}`);
    recusarSeHouver();
  }
  try {
    conteudo = JSON.parse(texto);
  } catch (error) {
    anotar("", "arquivo", `está danificado ou não é JSON (detalhe técnico: ${error.message})`);
    recusarSeHouver();
  }

  const info = ehObjeto(conteudo) ? conteudo.arquivo : null;
  if (!ehObjeto(info) || info.sistema !== "SASIF" || info.tipo !== tipo) {
    const outro =
      info?.sistema === "SASIF" && Object.hasOwn(ARQUIVOS, info.tipo)
        ? ARQUIVOS[info.tipo]
        : null;
    anotar(
      "",
      "arquivo",
      outro
        ? `é ${outro.nome}. Use o card "${outro.card}"`
        : `não é ${nome} do SASIF`
    );
    recusarSeHouver();
  }
  if (info.versao !== versao)
    anotar(
      "",
      "arquivo.versao",
      `é ${JSON.stringify(info.versao) ?? "ausente"}, e esta tela só lê a versão ${versao}. ${refazer}`
    );
  const projeto = db.app.options.projectId;
  if (info.projeto !== projeto)
    anotar(
      "",
      "arquivo.projeto",
      `o arquivo é de outro banco de dados (${
        info.projeto || "não informado"
      }) e não pode ser aberto aqui (${projeto})`
    );
  recusarSeHouver();
  return conteudo;
}

/**
 * Confere a forma do arquivo, sem consultar o banco.
 * @param {string} texto - O conteúdo do arquivo.
 * @returns {object} O arquivo, com os números de processo e de piloto só com
 * dígitos, como no banco.
 */
export function lerArquivoDeConferencia(texto) {
  const conteudo = lerIdentificacao(texto, "conferencia", VERSAO_DO_ARQUIVO);
  const problemas = [];
  const conferidor = criarConferidor(problemas);
  conferidor.conferirCampos(
    conteudo,
    ["arquivo", "devedor", "opcoes", "situacao", "alteracoes", "novos"],
    ""
  );
  conferidor.conferirCampos(
    conteudo.arquivo,
    ["sistema", "tipo", "versao", "projeto", "geradoEm"],
    "",
    "arquivo."
  );
  const lido = conferirPartes(conteudo, conferidor);
  if (problemas.length > 0) throw new ArquivoRecusado(problemas);
  return lido();
}

/**
 * Campos da situação de que cada bloco de "alteracoes" precisa. Sem eles, a
 * comparação poderia não perceber uma divergência.
 */
const SITUACAO_NECESSARIA = {
  status: ["tipo", "piloto", "status", "motivo"],
  tipo: ["tipo", "piloto", "status", "motivo", "exequente"],
  valor: ["valor", "dataDoCalculo"],
  cdas: ["cdasTexto"],
};

/**
 * Confere as partes que tratam de um devedor: "devedor", "situacao", "alteracoes"
 * e "novos".
 * @param {object} conteudo - O objeto que tem essas partes.
 * @param {object} conferidor - O resultado de "criarConferidor".
 * @param {{propostas: Map, situacoes: Map}} [noArquivo] - Só no arquivo de
 * atualização: os números já vistos nos outros devedores. A situação dele é
 * parcial e, por isso, é conferida com mais rigor.
 * @returns {() => object} O conteúdo com os números só com dígitos. Chamar só se
 * não houver problema.
 */
export function conferirPartes(conteudo, conferidor, noArquivo = null) {
  const { anotar, conferirCampos, conferirTexto } = conferidor;
  const { devedor, opcoes } = conteudo;
  if (!ehObjeto(devedor)) anotar("", "devedor", "é obrigatório");
  else {
    conferirCampos(
      devedor,
      ["cnpj", "razaoSocial", ...(noArquivo ? [] : ["observacoes"])],
      "",
      "devedor."
    );
    if (!/^\d{14}$/.test(String(devedor.cnpj ?? "").replace(/[./-]/g, "")))
      anotar("", "devedor.cnpj", "deve ter 14 dígitos");
    conferirTexto(devedor, "razaoSocial", "", "devedor.");
    conferirTexto(devedor, "observacoes", "", "devedor.");
  }
  if (!noArquivo && opcoes !== undefined) {
    if (ehObjeto(opcoes))
      conferirCampos(opcoes, ["exequentes", "motivos"], "", "opcoes.");
    else anotar("", "opcoes", "deve ficar como na exportação");
  }

  const lerLista = (nome) => {
    if (!Array.isArray(conteudo[nome])) {
      anotar("", nome, "é obrigatório e deve ser uma lista");
      return [];
    }
    return conteudo[nome].filter((item, i) => {
      if (ehObjeto(item)) return true;
      anotar("", `${nome}, item ${i + 1}`, "não está no formato esperado");
      return false;
    });
  };
  const situacao = lerLista("situacao");
  const alteracoes = lerLista("alteracoes");
  const novos = lerLista("novos");

  // --- Situação: vem da exportação e não deve ser mudada ---
  situacao.forEach((item, i) => {
    const processo = String(item.numero || `situacao, item ${i + 1}`);
    conferirCampos(
      item,
      [
        "numero", "exequente", "tipo", "piloto", "status", "motivo", "valor",
        "dataDoCalculo", "origemDaData", "cdasTexto", "avisos",
      ],
      processo,
      "situacao."
    );
    ["numero", "exequente", "tipo", "piloto", "status", "motivo", "dataDoCalculo", "cdasTexto"].forEach(
      (campo) => conferirTexto(item, campo, processo, "situacao.")
    );
    if (!noArquivo && typeof item.valor !== "number")
      anotar(processo, "situacao.valor", "deve ficar como na exportação");
  });

  const conferirStatus = (objeto, campo, processo, prefixo) => {
    const status = objeto[campo];
    if (!STATUS.includes(status))
      anotar(processo, prefixo + campo, `deve ser um destes: ${lista(STATUS)}`);
    else if (status === "Suspenso" && !objeto.motivo)
      anotar(processo, `${prefixo}motivo`, "é obrigatório quando o status é Suspenso");
    else if (status !== "Suspenso" && objeto.motivo)
      anotar(processo, `${prefixo}motivo`, "só pode ser informado quando o status é Suspenso");
    conferirTexto(objeto, "motivo", processo, prefixo);
  };
  const conferirTipo = (objeto, campo, processo, prefixo) => {
    const tipo = objeto[campo];
    if (!TIPOS.includes(tipo)) {
      anotar(processo, prefixo + campo, `deve ser um destes: ${lista(TIPOS)}`);
      return;
    }
    if (tipo !== "apenso") {
      if (objeto.piloto)
        anotar(processo, `${prefixo}piloto`, "só pode ser informado quando o tipo é apenso");
      return;
    }
    const piloto = lerNumero(objeto.piloto);
    if (!piloto)
      anotar(processo, `${prefixo}piloto`, "é obrigatório no apenso, com os 20 dígitos do número");
    else if (piloto === lerNumero(objeto.numero ?? processo))
      anotar(processo, `${prefixo}piloto`, "o processo não pode ser piloto dele mesmo");
  };
  const conferirCdas = (cdas, processo, campo) => {
    if (!Array.isArray(cdas) || cdas.length === 0) {
      anotar(processo, campo, "deve ser uma lista com pelo menos uma CDA");
      return;
    }
    const vistas = new Set();
    cdas.forEach((cda, i) => {
      const onde = `${campo}, item ${i + 1}`;
      if (typeof cda !== "string" || !/[\p{L}\d]/u.test(cda))
        anotar(processo, onde, "deve ser um texto com o número da CDA");
      else if (/[,;\n]|\s+e\s+/i.test(cda))
        anotar(processo, onde, 'cada CDA deve ser um item, sem vírgula, ponto e vírgula, linha nem "e"');
      else if (vistas.has(cda.trim()))
        anotar(processo, onde, `a CDA "${cda.trim()}" está repetida na lista`);
      else vistas.add(cda.trim());
    });
  };
  const conferirValorEData = (objeto, campoDoValor, processo, prefixo) => {
    const problemaDoValor = getProblemaDoValor(objeto[campoDoValor]);
    if (problemaDoValor) anotar(processo, prefixo + campoDoValor, problemaDoValor);
    const problemaDaData = getProblemaDaData(objeto.dataDoCalculo);
    if (problemaDaData)
      anotar(
        processo,
        `${prefixo}dataDoCalculo`,
        objeto.dataDoCalculo === undefined || objeto.dataDoCalculo === null
          ? "é obrigatória junto com o valor"
          : problemaDaData
      );
  };

  const vistos = noArquivo?.propostas || new Map();
  const nomeDoDevedor = devedor?.razaoSocial || devedor?.cnpj || "";
  const conferirNumero = (item, nome, i) => {
    const numero = lerNumero(item.numero);
    const processo = numero
      ? formatProcessoForDisplay(numero)
      : String(item.numero || `${nome}, item ${i + 1}`);
    if (!numero) anotar(processo, "numero", "deve ter os 20 dígitos do processo");
    else if (vistos.has(numero))
      anotar(
        processo,
        "numero",
        noArquivo
          ? `aparece mais de uma vez em alteracoes e novos. A primeira é no devedor "${vistos.get(numero)}"`
          : "aparece mais de uma vez em alteracoes e novos"
      );
    else vistos.set(numero, nomeDoDevedor);
    return processo;
  };

  // --- Alterações ---
  const CAMPOS_DOS_BLOCOS = {
    status: ["para", "motivo", "fonte", "observacao"],
    tipo: ["para", "piloto", "status", "motivo", "fonte", "observacao"],
    valor: ["para", "dataDoCalculo", "fonte", "observacao"],
    cdas: ["para", "fonte", "observacao"],
  };
  alteracoes.forEach((item, i) => {
    const processo = conferirNumero(item, "alteracoes", i);
    const blocos = Object.keys(CAMPOS_DOS_BLOCOS);
    conferirCampos(item, ["numero", ...blocos], processo);
    if (!blocos.some((bloco) => bloco in item))
      anotar(processo, "alteracoes", `não há o que alterar. Informe um destes: ${blocos.join(", ")}`);
    if ("status" in item && "tipo" in item)
      anotar(processo, "status", 'quando o tipo muda, o status deve ir dentro de "tipo"');
    blocos
      .filter((bloco) => bloco in item)
      .forEach((bloco) => {
        const dados = item[bloco];
        const prefixo = `${bloco}.`;
        if (!ehObjeto(dados)) {
          anotar(processo, bloco, 'não está no formato esperado. Para não alterar, retire o campo');
          return;
        }
        conferirCampos(dados, CAMPOS_DOS_BLOCOS[bloco], processo, prefixo);
        conferirTexto(dados, "fonte", processo, prefixo);
        conferirTexto(dados, "observacao", processo, prefixo);
        if (bloco === "status") conferirStatus(dados, "para", processo, prefixo);
        if (bloco === "tipo") {
          conferirTipo(dados, "para", processo, prefixo);
          if (dados.status !== undefined && dados.status !== null)
            conferirStatus(dados, "status", processo, prefixo);
          else if (dados.motivo)
            anotar(processo, "tipo.motivo", 'só pode ser informado com "status": "Suspenso"');
        }
        if (bloco === "valor") conferirValorEData(dados, "para", processo, prefixo);
        if (bloco === "cdas") conferirCdas(dados.para, processo, "cdas.para");
      });
  });

  // --- Processos novos ---
  novos.forEach((item, i) => {
    const processo = conferirNumero(item, "novos", i);
    conferirCampos(
      item,
      [
        "numero", "exequente", "tipo", "piloto", "status", "motivo", "valor",
        "dataDoCalculo", "cdas", "fonte", "observacao",
      ],
      processo
    );
    if (typeof item.exequente !== "string" || !item.exequente.trim())
      anotar(processo, "exequente", "é obrigatório");
    conferirTipo(item, "tipo", processo, "");
    if (item.status !== undefined && item.status !== null)
      conferirStatus(item, "status", processo, "");
    else if (item.motivo)
      anotar(processo, "motivo", 'só pode ser informado com "status": "Suspenso"');
    const semValor = item.valor === undefined || item.valor === null;
    const semData = item.dataDoCalculo === undefined || item.dataDoCalculo === null;
    if (semValor && !semData)
      anotar(processo, "valor", "é obrigatório junto com a data do cálculo");
    if (!semValor) conferirValorEData(item, "valor", processo, "");
    if ("cdas" in item) conferirCdas(item.cdas, processo, "cdas");
    conferirTexto(item, "fonte", processo);
    conferirTexto(item, "observacao", processo);
  });
  if (noArquivo)
    conferirSituacaoParcial(situacao, alteracoes, conferidor, {
      situacoes: noArquivo.situacoes,
      nomeDoDevedor,
    });

  const soDigitos = (item) => ({ ...item, numero: lerNumero(item.numero) });
  return () => ({
    ...conteudo,
    devedor: { ...devedor, cnpj: String(devedor.cnpj).replace(/\D/g, "") },
    situacao: situacao.map((item) => ({
      ...soDigitos(item),
      piloto: lerNumero(item.piloto),
    })),
    alteracoes: alteracoes.map((item) => ({
      ...soDigitos(item),
      ...(item.tipo && {
        tipo: { ...item.tipo, piloto: lerNumero(item.tipo.piloto) },
      }),
    })),
    novos: novos.map((item) => ({
      ...soDigitos(item),
      piloto: lerNumero(item.piloto),
    })),
  });
}

/**
 * No arquivo de atualização, a situação só tem os processos com mudança e os
 * campos que a comparação usa. Confere se não falta nenhum.
 */
function conferirSituacaoParcial(
  situacao,
  alteracoes,
  { anotar },
  { situacoes, nomeDoDevedor }
) {
  const doDevedor = new Map();
  situacao.forEach((item, i) => {
    const numero = lerNumero(item.numero);
    const processo = numero
      ? formatProcessoForDisplay(numero)
      : String(item.numero || `situacao, item ${i + 1}`);
    if (!numero)
      anotar(processo, "situacao.numero", "deve ter os 20 dígitos do processo");
    else if (situacoes.has(numero))
      anotar(
        processo,
        "situacao.numero",
        `aparece mais de uma vez em situacao. A primeira é no devedor "${situacoes.get(numero)}"`
      );
    else situacoes.set(numero, nomeDoDevedor);
    if (numero) doDevedor.set(numero, item);
  });

  const problemaDoCampo = (campo, valor) => {
    if (campo === "status" && !STATUS.includes(valor))
      return `deve ser um destes: ${lista(STATUS)}`;
    if (campo === "valor" && (typeof valor !== "number" || !Number.isFinite(valor)))
      return "deve ser um número, sem aspas nem separador de milhar";
    if (valor === undefined)
      return "é necessário para comparar a mudança proposta. Se não houver conteúdo, informe null";
    if (campo === "piloto" && valor !== null && !lerNumero(valor))
      return "deve ter os 20 dígitos do processo ou ser null";
    if (campo === "dataDoCalculo" && valor !== null && !/^\d{4}-\d{2}-\d{2}$/.test(valor))
      return "deve ser uma data no formato AAAA-MM-DD ou null";
    return "";
  };
  alteracoes.forEach((alteracao) => {
    const numero = lerNumero(alteracao.numero);
    if (!numero) return;
    const processo = formatProcessoForDisplay(numero);
    const item = doDevedor.get(numero);
    if (!item) {
      anotar(processo, "situacao", "o processo consta de alteracoes, mas não de situacao");
      return;
    }
    const necessarios = new Set(
      Object.entries(SITUACAO_NECESSARIA)
        .filter(([bloco]) => bloco in alteracao)
        .flatMap(([, campos]) => campos)
    );
    necessarios.forEach((campo) => {
      const problema = problemaDoCampo(campo, item[campo]);
      if (problema) anotar(processo, `situacao.${campo}`, problema);
    });
  });
}

// ==================================================================
// SEÇÃO: LEITURA DO BANCO
// ==================================================================

/** Lê do servidor o que é comum a todos os devedores. */
export async function lerCadastros() {
  const [devedores, exequentes, motivos] = await Promise.all(
    ["grandes_devedores", "exequentes", "motivos_suspensao"].map((colecao) =>
      lerItens(db.collection(colecao))
    )
  );
  return { devedores, exequentes, motivos };
}

/**
 * Lê do servidor tudo o que a comparação usa. Sem internet, dá erro.
 * @param {object} conteudo - O arquivo já conferido.
 * @param {object} [cadastros] - O resultado de "lerCadastros", se já lido.
 */
export async function lerSituacaoNoBanco(conteudo, cadastros) {
  const processosRef = db.collection("processos");
  const { devedores, exequentes, motivos } =
    cadastros || (await lerCadastros());
  const { cnpj } = conteudo.devedor;
  const doCnpj = devedores.filter((d) => d.cnpj === cnpj);
  if (doCnpj.length !== 1)
    throw new ArquivoRecusado([
      {
        processo: "",
        campo: "devedor.cnpj",
        motivo:
          doCnpj.length === 0
            ? `não há devedor cadastrado com o CNPJ ${formatCNPJForDisplay(cnpj)}`
            : `há ${doCnpj.length} devedores cadastrados com o CNPJ ${formatCNPJForDisplay(cnpj)}`,
      },
    ]);
  const [devedor] = doCnpj;
  const processos = await lerItens(
    processosRef.where("devedorId", "==", devedor.id)
  );

  // O mesmo número pode estar em outro devedor.
  const citados = [
    ...new Set([
      ...conteudo.alteracoes.flatMap((a) => [a.numero, a.tipo?.piloto]),
      ...conteudo.novos.flatMap((n) => [n.numero, n.piloto]),
    ]),
  ].filter(Boolean);
  const comMesmoNumero = await emBlocos(citados, 100, async (parte) =>
    emBlocosParalelos(parte, 10, (bloco) =>
      lerItens(processosRef.where("numeroProcesso", "in", bloco))
    )
  );
  const deOutros = comMesmoNumero
    .flat(2)
    .filter((p) => p.devedorId !== devedor.id);

  // O número foi corrigido depois, e o identificador ficou com o antigo.
  const cadastrados = new Set(
    [...processos, ...deOutros].map((p) => p.numeroProcesso)
  );
  const semCadastro = conteudo.novos.filter((n) => !cadastrados.has(n.numero));
  const identificadores = await emBlocos(semCadastro, 50, (bloco) =>
    Promise.all(bloco.map((n) => buscarProcesso(n.numero)))
  );

  // A data só é usada na comparação do valor.
  const comValor = new Set(
    [
      ...conteudo.alteracoes.filter((a) => a.valor),
      ...conteudo.novos.filter((n) => typeof n.valor === "number"),
    ].map((item) => item.numero)
  );
  const datas = new Map();
  await emBlocos(
    processos.filter((p) => comValor.has(p.numeroProcesso)),
    50,
    (bloco) =>
      Promise.all(
        bloco.map(async (p) => {
          const { data } = await buscarDataDoCalculo(p, { source: "server" });
          datas.set(p.id, data ? formatarDataLocal(data) : null);
        })
      )
  );

  return {
    devedor,
    nomesDosDevedores: new Map(devedores.map((d) => [d.id, d.razaoSocial])),
    processos,
    deOutros,
    exequentes,
    motivos,
    datas,
    porIdentificador: new Map(
      identificadores.flat().filter(Boolean).map((p) => [p.id, p])
    ),
  };
}

function emBlocosParalelos(itens, tamanho, acao) {
  const blocos = [];
  for (let i = 0; i < itens.length; i += tamanho)
    blocos.push(itens.slice(i, i + tamanho));
  return Promise.all(blocos.map(acao));
}

// ==================================================================
// SEÇÃO: COMPARAÇÃO
// ==================================================================

/**
 * O que pede atenção, na ordem do quadro, com a explicação exibida. Os itens com "decisao" vêm desmarcados
 * e ficam fora da marcação em conjunto, salvo pelo filtro próprio.
 */
export const ALERTAS = {
  divergencia: {
    nome: "Divergência",
    explicacao:
      "O SASIF foi alterado depois que o arquivo foi exportado. Veja se a proposta ainda vale.",
    decisao: true,
  },
  extincao: {
    nome: "De ou para Extinto",
    explicacao:
      "O processo entra ou sai de Extinto. O extinto não entra no total da dívida.",
    decisao: true,
  },
  cdaRetirada: {
    nome: "CDA retirada",
    explicacao: "Uma CDA que está no SASIF não consta da lista proposta e será apagada.",
    decisao: true,
  },
  cdaDigito: {
    nome: "Correção de dígito",
    explicacao:
      "Só os dois últimos números da CDA mudam. Os novos conferem; os atuais, não.",
    decisao: true,
  },
  cdaTexto: {
    nome: "Texto das CDAs alterado",
    explicacao:
      "Muda ou some uma anotação ou outro texto que está junto das CDAs.",
    decisao: true,
  },
  valorZero: {
    nome: "Valor passa a zero",
    explicacao: "O processo tem valor no SASIF e ficará com zero.",
    decisao: true,
  },
  valorDistante: {
    nome: "Valor muito diferente",
    explicacao:
      "O novo valor é 10 (dez) ou mais vezes maior ou menor que o atual. Pode haver erro de digitação.",
    decisao: true,
  },
  dataAnterior: {
    nome: "Data do cálculo anterior à atual",
    explicacao: "O SASIF já tem um cálculo mais novo que o proposto.",
    decisao: true,
  },
  pilotoParado: {
    nome: "Piloto suspenso ou extinto",
    explicacao:
      "O processo será vinculado a um piloto que não está tramitando ou que deixará de tramitar.",
    decisao: true,
  },
  digito: {
    nome: "Dígito de CDA não confere",
    explicacao:
      "Os dois últimos números da CDA não seguem o cálculo oficial. Pode ser erro de digitação. É só um aviso e não impede a gravação.",
    decisao: false,
  },
};

export const NOMES_DOS_BLOCOS = {
  novo: "Processo novo",
  tipo: "Tipo e piloto",
  status: "Status e motivo",
  valor: "Valor e data",
  cdas: "CDAs",
};

export const descreverStatus = (status, motivo) =>
  status === "Suspenso" ? `Suspenso (${motivo || "sem motivo"})` : status;
export const descreverTipo = (tipo, piloto) =>
  tipo === "apenso"
    ? `apenso do piloto ${formatProcessoForDisplay(piloto) || "não encontrado"}`
    : tipo || "tipo não informado";
export const descreverValor = (valor, data) =>
  `${formatCurrency(valor)} (${
    data ? `cálculo de ${exibirData(data)}` : "sem data do cálculo"
  })`;
const emCentavos = (valor) => Math.round((Number(valor) || 0) * 100);
/** O valor de um campo da situação, sem diferenciar null de texto vazio. */
const igual = (a, b) => (a || "") === (b || "");

/** Procura pelo nome, sem diferenciar maiúsculas nem acentos. */
function acharPeloNome(itens, campo, nome, descricao) {
  const achados = itens.filter(
    (item) => simplificarTexto(item[campo]) === simplificarTexto(nome)
  );
  if (achados.length === 1) return { id: achados[0].id };
  return {
    problema:
      achados.length === 0
        ? `${descricao} "${nome}" não está cadastrado.`
        : `${descricao} "${nome}" está cadastrado mais de uma vez.`,
  };
}

/**
 * Compara o arquivo com o banco.
 * @param {object} conteudo - O arquivo já conferido.
 * @param {object} banco - O resultado de "lerSituacaoNoBanco".
 * @returns {object} "linhas", uma por processo, com os seus "itens". Cada item é
 * uma caixa de marcar: o "estado" é "impedido", "pendente" ou "igual".
 */
export function compararComBanco(conteudo, banco) {
  const { processos, deOutros, exequentes, motivos, datas } = banco;
  const porId = new Map(processos.map((p) => [p.id, p]));
  const porNumero = new Map();
  processos.forEach((p) => {
    if (!porNumero.has(p.numeroProcesso)) porNumero.set(p.numeroProcesso, []);
    porNumero.get(p.numeroProcesso).push(p);
  });
  const noArquivo = new Map(conteudo.situacao.map((s) => [s.numero, s]));
  const alteracoes = new Map(conteudo.alteracoes.map((a) => [a.numero, a]));
  const novos = new Map(conteudo.novos.map((n) => [n.numero, n]));

  const nomeDoMotivo = (id) => motivos.find((m) => m.id === id)?.descricao || "";
  const nomeDoExequente = (id) =>
    exequentes.find((ex) => ex.id === id)?.nome || "";
  const nomeDoDevedor = (id) =>
    banco.nomesDosDevedores.get(id) || "não encontrado";
  const acharMotivo = (nome) =>
    acharPeloNome(motivos, "descricao", nome, "O motivo");
  const getApensos = (piloto) =>
    processos.filter(
      (p) => p.tipoProcesso === "apenso" && p.processoPilotoId === piloto.id
    );
  /** A situação atual, nos termos do arquivo. */
  const descreverAtual = (p) => {
    const status = p.status || "Ativo";
    const piloto = porId.get(p.processoPilotoId);
    return {
      status,
      motivo: status === "Suspenso" ? nomeDoMotivo(p.motivoSuspensaoId) : "",
      tipo: p.tipoProcesso || "",
      piloto:
        p.tipoProcesso === "apenso" && piloto?.tipoProcesso === "piloto"
          ? piloto.numeroProcesso
          : null,
      exequente: nomeDoExequente(p.exequenteId),
      valor: getValorDaDivida(p),
      data: datas.get(p.id) ?? null,
      cdas: p.cdas || "",
    };
  };

  const criarItem = (bloco, numero, dados, extras) => ({
    id: `${numero}-${bloco}`,
    numero,
    bloco,
    estado: "pendente",
    impedimento: "",
    alertas: new Set(),
    avisos: [],
    /** CDAs propostas com dígito que não confere. */
    digitos: [],
    dependeDe: null,
    banco: "",
    arquivo: "",
    proposto: "",
    fonte: dados.fonte || "",
    observacao: dados.observacao || "",
    /** O que muda no processo, para o resumo e para a gravação. */
    campos: {},
    ...extras,
  });
  const impedir = (item, motivo) => {
    item.estado = "impedido";
    item.impedimento = motivo;
    return item;
  };
  const alertarExtincao = (item, antes, depois) => {
    if ((antes === "Extinto") === (depois === "Extinto")) return;
    item.alertas.add("extincao");
    item.avisos.push(
      depois === "Extinto"
        ? "Sai do total da dívida. Confira se já houve trânsito em julgado."
        : "Volta a entrar no total da dívida."
    );
  };
  const alertarDigitos = (item, propostas) => {
    const erradas = reconhecerCdas(propostas).filter(digitoNaoConfere);
    if (erradas.length === 0) return;
    item.digitos = erradas.map((cda) => cda.original);
    item.alertas.add("digito");
    item.avisos.push(
      `O dígito não confere. Verifique se houve erro de digitação: ${item.digitos.join(
        "; "
      )}.`
    );
  };

  /** Regras do piloto do apenso, inclusive o que passa a piloto neste arquivo. */
  const conferirPiloto = (item, numeroDoPiloto, exequenteId, ehVinculoNovo) => {
    const exibido = formatProcessoForDisplay(numeroDoPiloto);
    const status = new Set();
    let motivo = "";
    const anotarStatus = (situacao, nome) => {
      status.add(situacao);
      if (situacao === "Suspenso") motivo = nome;
    };
    const novo = novos.get(numeroDoPiloto);
    const cadastrados = porNumero.get(numeroDoPiloto) || [];
    if (cadastrados.length > 1)
      return impedir(item, `O número do piloto ${exibido} está repetido neste devedor.`);
    const [piloto] = cadastrados;
    if (piloto) {
      const alteracao = alteracoes.get(numeroDoPiloto);
      const tipoProposto = alteracao?.tipo?.para;
      if (piloto.exequenteId !== exequenteId)
        return impedir(item, `O piloto ${exibido} é de outro exequente.`);
      if (piloto.tipoProcesso !== "piloto") {
        if (tipoProposto !== "piloto")
          return impedir(item, `O processo ${exibido} não é piloto.`);
        item.dependeDe = `${numeroDoPiloto}-tipo`;
      } else if (tipoProposto && tipoProposto !== "piloto")
        return impedir(item, `O piloto ${exibido} muda de tipo neste mesmo arquivo.`);
      const atual = descreverAtual(piloto);
      anotarStatus(atual.status, atual.motivo);
      const mudanca = alteracao?.status || alteracao?.tipo;
      const statusProposto = alteracao?.status?.para || alteracao?.tipo?.status;
      if (statusProposto) anotarStatus(statusProposto, mudanca.motivo);
      item.pilotoId = piloto.id;
    } else if (novo) {
      if (novo.tipo !== "piloto")
        return impedir(item, `O processo novo ${exibido} não é piloto.`);
      // Se o exequente do piloto não for encontrado, o próprio piloto é impedido.
      const exequente = acharPeloNome(exequentes, "nome", novo.exequente);
      if (exequente.id && exequente.id !== exequenteId)
        return impedir(item, `O piloto ${exibido} é de outro exequente.`);
      item.dependeDe = `${numeroDoPiloto}-novo`;
      item.pilotoId = numeroDoPiloto;
      anotarStatus(novo.status || "Ativo", novo.motivo);
    } else {
      return impedir(
        item,
        deOutros.some((p) => p.numeroProcesso === numeroDoPiloto)
          ? `O piloto ${exibido} é de outro devedor.`
          : `O piloto ${exibido} não está cadastrado.`
      );
    }
    const parado = ["Extinto", "Suspenso"].find((s) => status.has(s));
    if (ehVinculoNovo && parado) {
      item.alertas.add("pilotoParado");
      item.avisos.push(
        `O piloto ${exibido} está ou ficará ${descreverStatus(parado, motivo)}.`
      );
    }
    return item;
  };

  const compararStatus = (processo, atual, arquivo, dados) => {
    const item = criarItem("status", processo.numeroProcesso, dados, {
      banco: descreverStatus(atual.status, atual.motivo),
      arquivo: descreverStatus(arquivo.status, arquivo.motivo),
      proposto: descreverStatus(dados.para, dados.motivo),
    });
    const motivo = dados.motivo ? acharMotivo(dados.motivo) : {};
    if (motivo.problema) return impedir(item, motivo.problema);
    item.campos = montarCamposDoStatus(dados.para, motivo.id);
    if (
      atual.status === dados.para &&
      (dados.para !== "Suspenso" || processo.motivoSuspensaoId === motivo.id)
    )
      return { ...item, estado: "igual" };
    alertarExtincao(item, atual.status, dados.para);
    const apensos = atual.tipo === "piloto" ? getApensos(processo).length : 0;
    if (dados.para === "Extinto" && apensos > 0)
      item.avisos.push(
        `É piloto de ${apensos} apenso(s), que continuarão vinculados a ele. Se for o caso, promova um deles.`
      );
    if (
      !["status", "motivo", "tipo", "piloto"].every((c) =>
        igual(atual[c], arquivo[c])
      )
    )
      item.alertas.add("divergencia");
    return item;
  };

  const compararTipo = (processo, atual, arquivo, dados) => {
    const { para, piloto } = dados;
    // Sem status no arquivo, vale a regra do SASIF.
    const eraApenso = atual.tipo === "apenso";
    let padrao = atual.status;
    if (para === "apenso" && !eraApenso) padrao = getStatusAoApensar(atual.status);
    if (para !== "apenso" && eraApenso) padrao = getStatusAoDesapensar(atual.status);
    const status = dados.status || padrao;
    const nomeMotivo = dados.status ? dados.motivo : atual.motivo;
    const descrever = (tipo, numero, s, m) =>
      `${descreverTipo(tipo, numero)}, ${descreverStatus(s, m)}`;
    const item = criarItem("tipo", processo.numeroProcesso, dados, {
      banco: descrever(atual.tipo, atual.piloto, atual.status, atual.motivo),
      arquivo: descrever(
        arquivo.tipo, arquivo.piloto, arquivo.status, arquivo.motivo
      ),
      proposto: descrever(para, piloto, status, nomeMotivo),
    });
    const motivo = dados.motivo
      ? acharMotivo(dados.motivo)
      : { id: processo.motivoSuspensaoId };
    if (motivo.problema) return impedir(item, motivo.problema);
    if (
      atual.tipo === para &&
      igual(atual.piloto, piloto) &&
      (!dados.status ||
        (atual.status === status &&
          (status !== "Suspenso" || processo.motivoSuspensaoId === motivo.id)))
    )
      return { ...item, estado: "igual" };

    if (para === "piloto" && eraApenso)
      return impedir(
        item,
        'Promover um apenso é manual: abra o processo e clique em "Promover a Piloto".'
      );
    const apensos = atual.tipo === para ? [] : getApensos(processo);
    if (apensos.length > 0) {
      const numeros = apensos
        .map((p) => formatProcessoForDisplay(p.numeroProcesso))
        .join(", ");
      return impedir(
        item,
        atual.tipo === "piloto"
          ? `É piloto de ${apensos.length} apenso(s), e o tipo não pode ser alterado: ${numeros}. Se eles mudam de piloto neste arquivo, registre-os antes e abra o arquivo de novo.`
          : `Há ${apensos.length} apenso(s) vinculado(s) a este processo, que não é piloto: ${numeros}. A correção é manual.`
      );
    }
    const problema = getProblemaDosDados({
      numeroProcesso: processo.numeroProcesso,
      exequenteId: processo.exequenteId,
      tipoProcesso: para,
      status,
      motivoSuspensaoId: motivo.id,
    });
    if (problema) return impedir(item, problema);

    item.campos = {
      tipoProcesso: para,
      processoPilotoId: null,
      ...montarCamposDoStatus(status, motivo.id),
    };
    if (para === "apenso") {
      conferirPiloto(
        item, piloto, processo.exequenteId, !igual(atual.piloto, piloto)
      );
      if (item.estado === "impedido") return item;
      item.campos.processoPilotoId = item.pilotoId;
    }
    if (status !== padrao)
      item.avisos.push(
        `O status do arquivo é diferente do padrão do SASIF nesta mudança, que é ${padrao}.`
      );
    if (para === "piloto" && status !== "Ativo")
      item.avisos.push(`Passa a piloto, mas o status ficará ${status}.`);
    alertarExtincao(item, atual.status, status);
    if (
      !["status", "motivo", "tipo", "piloto", "exequente"].every((c) =>
        igual(atual[c], arquivo[c])
      )
    )
      item.alertas.add("divergencia");
    return item;
  };

  const compararValor = (processo, atual, arquivo, dados) => {
    const { para, dataDoCalculo } = dados;
    const item = criarItem("valor", processo.numeroProcesso, dados, {
      banco: descreverValor(atual.valor, atual.data),
      arquivo: descreverValor(arquivo.valor, arquivo.dataDoCalculo),
      proposto: descreverValor(para, dataDoCalculo),
      // A data vai como texto; a gravação a converte.
      campos: { valorAtual: { valor: para, data: dataDoCalculo } },
    });
    const [antes, depois] = [emCentavos(atual.valor), emCentavos(para)];
    if (antes === depois && atual.data === dataDoCalculo)
      return { ...item, estado: "igual" };
    if (antes > 0 && depois === 0) {
      item.alertas.add("valorZero");
      item.avisos.push("O valor passa a zero.");
    } else if (antes > 0 && (depois >= antes * 10 || depois * 10 <= antes)) {
      item.alertas.add("valorDistante");
      item.avisos.push(
        `O valor é pelo menos 10 (dez) vezes ${
          depois > antes ? "maior" : "menor"
        } que o atual.`
      );
    }
    if (atual.data && dataDoCalculo < atual.data) {
      item.alertas.add("dataAnterior");
      item.avisos.push("A data do cálculo é anterior à atual.");
    }
    if (
      antes !== emCentavos(arquivo.valor) ||
      !igual(atual.data, arquivo.dataDoCalculo)
    )
      item.alertas.add("divergencia");
    return item;
  };

  const compararListaDeCdas = (processo, atual, arquivo, dados) => {
    const texto = dados.para.map((cda) => cda.trim()).join("; ");
    const cdas = compararCdas(atual.cdas, dados.para);
    const item = criarItem("cdas", processo.numeroProcesso, dados, {
      banco: atual.cdas || "nenhuma CDA",
      arquivo: arquivo.cdasTexto || "nenhuma CDA",
      proposto: texto,
      campos: montarCamposDasCdas(texto),
      cdas,
    });
    if (atual.cdas === texto) {
      alertarDigitos(item, dados.para);
      return { ...item, estado: "igual" };
    }
    if (cdas.retiradas.length > 0) item.alertas.add("cdaRetirada");
    if (cdas.correcoesDeDigito.length > 0) item.alertas.add("cdaDigito");
    if (
      cdas.alteradas.length + cdas.textosPerdidos.length + cdas.textosNovos.length > 0
    )
      item.alertas.add("cdaTexto");
    item.soFormatacao =
      cdas.acrescentadas.length === 0 &&
      !item.alertas.has("cdaRetirada") &&
      !item.alertas.has("cdaDigito") &&
      !item.alertas.has("cdaTexto");
    alertarDigitos(item, dados.para);
    if (!igual(atual.cdas, arquivo.cdasTexto)) item.alertas.add("divergencia");
    return item;
  };

  const compararNovo = (dados) => {
    const { numero, tipo } = dados;
    const status =
      dados.status || (tipo === "apenso" ? getStatusAoApensar() : "Ativo");
    const temValor = typeof dados.valor === "number";
    const partes = [
      dados.exequente,
      descreverTipo(tipo, dados.piloto),
      descreverStatus(status, dados.motivo),
      temValor ? descreverValor(dados.valor, dados.dataDoCalculo) : "sem valor",
      dados.cdas ? `CDAs: ${dados.cdas.join("; ")}` : "sem CDAs",
    ];
    const item = criarItem("novo", numero, dados, {
      banco: "não cadastrado",
      arquivo: "não cadastrado",
      proposto: partes.join(" · "),
      partes,
    });
    const exequente = acharPeloNome(exequentes, "nome", dados.exequente, "O exequente");
    const motivo = dados.motivo ? acharMotivo(dados.motivo) : {};

    const cadastrados = porNumero.get(numero) || [];
    if (cadastrados.length > 1)
      return impedir(item, "O número está cadastrado mais de uma vez neste devedor.");
    const [existente] = cadastrados;
    if (existente) {
      const atual = descreverAtual(existente);
      item.banco = [
        atual.exequente || "exequente não encontrado",
        descreverTipo(atual.tipo, atual.piloto),
        descreverStatus(atual.status, atual.motivo),
        descreverValor(atual.valor, atual.data),
        atual.cdas ? `CDAs: ${atual.cdas}` : "sem CDAs",
      ].join(" · ");
      const cdas = compararCdas(atual.cdas, dados.cdas || []);
      const diferencas = [
        [existente.exequenteId !== exequente.id, "exequente"],
        [atual.tipo !== tipo || !igual(atual.piloto, dados.piloto), "tipo ou piloto"],
        [
          atual.status !== status ||
            (status === "Suspenso" && existente.motivoSuspensaoId !== motivo.id),
          "status ou motivo",
        ],
        [temValor && emCentavos(atual.valor) !== emCentavos(dados.valor), "valor"],
        [temValor && atual.data !== dados.dataDoCalculo, "data do cálculo"],
        [
          dados.cdas &&
            cdas.retiradas.length + cdas.acrescentadas.length +
              cdas.alteradas.length + cdas.correcoesDeDigito.length +
              cdas.textosPerdidos.length + cdas.textosNovos.length > 0,
          "CDAs",
        ],
      ]
        .filter(([diferente]) => diferente)
        .map(([, nome]) => nome);
      return diferencas.length === 0
        ? { ...item, estado: "igual" }
        : impedir(
            item,
            `Já está cadastrado neste devedor, com diferença em: ${diferencas.join(", ")}.`
          );
    }
    const outro = deOutros.find((p) => p.numeroProcesso === numero);
    if (outro)
      return impedir(
        item,
        `Já está cadastrado em outro devedor (${nomeDoDevedor(outro.devedorId)}).`
      );
    const corrigido = banco.porIdentificador.get(numero);
    if (corrigido)
      return impedir(
        item,
        `O processo ${formatProcessoForDisplay(
          corrigido.numeroProcesso
        )} foi cadastrado com este número, corrigido depois. Cadastre este pelo formulário.`
      );
    if (exequente.problema) return impedir(item, exequente.problema);
    if (motivo.problema) return impedir(item, motivo.problema);
    const problema = getProblemaDosDados({
      numeroProcesso: numero,
      exequenteId: exequente.id,
      tipoProcesso: tipo,
      status,
      motivoSuspensaoId: motivo.id,
    });
    if (problema) return impedir(item, problema);
    if (tipo === "apenso") {
      conferirPiloto(item, dados.piloto, exequente.id, true);
      if (item.estado === "impedido") return item;
      if (status !== getStatusAoApensar(status))
        item.avisos.push("O status do arquivo é diferente do padrão do SASIF para apenso, que é Baixado.");
    }
    if (status === "Extinto") {
      item.alertas.add("extincao");
      item.avisos.push(
        "Já entra como Extinto, fora do total da dívida. Confira se já houve trânsito em julgado."
      );
    }
    if (dados.cdas) alertarDigitos(item, dados.cdas);
    item.campos = {
      devedorId: banco.devedor.id,
      numeroProcesso: numero,
      exequenteId: exequente.id,
      tipoProcesso: tipo,
      processoPilotoId: tipo === "apenso" ? item.pilotoId : null,
      ...montarCamposDoStatus(status, motivo.id),
      ...montarCamposDasCdas((dados.cdas || []).map((c) => c.trim()).join("; ")),
      valorAtual: {
        valor: temValor ? dados.valor : 0,
        data: temValor ? dados.dataDoCalculo : null,
      },
    };
    return item;
  };

  const COMPARAR = {
    tipo: compararTipo,
    status: compararStatus,
    valor: compararValor,
    cdas: compararListaDeCdas,
  };

  // --- Uma linha por processo, na ordem da lista do devedor ---
  const linhas = conteudo.novos.map((dados) => ({
    numero: dados.numero,
    processo: null,
    resumo: "Processo novo",
    itens: [compararNovo(dados)],
    digitosNoBanco: [],
  }));
  ordenarProcessosParaExportacao(processos, exequentes).forEach((processo) => {
    const numero = processo.numeroProcesso;
    // O que consta de "novos" e já foi cadastrado aparece uma vez só.
    if (novos.has(numero)) return;
    const atual = descreverAtual(processo);
    const dados = alteracoes.get(numero);
    const arquivo = noArquivo.get(numero);
    const repetido =
      porNumero.get(numero).length > 1
        ? "neste mesmo devedor"
        : deOutros
            .filter((p) => p.numeroProcesso === numero)
            .map((p) => `em outro devedor (${nomeDoDevedor(p.devedorId)})`)
            .join(" e ");
    const itens = dados
      ? Object.keys(COMPARAR)
          .filter((bloco) => dados[bloco])
          .map((bloco) => {
            const problema = repetido
              ? `O número também está cadastrado ${repetido}. Corrija antes o cadastro.`
              : arquivo
                ? ""
                : "O processo não consta da situação exportada. Exporte o arquivo de novo.";
            const item = problema
              ? impedir(criarItem(bloco, numero, dados[bloco]), problema)
              : COMPARAR[bloco](processo, atual, arquivo, dados[bloco]);
            // Dois processos com o mesmo número não podem ter a mesma caixa.
            return repetido ? { ...item, id: `${processo.id}-${bloco}` } : item;
          })
      : [];
    linhas.push({
      numero,
      processo,
      resumo: [
        atual.exequente || "exequente não encontrado",
        descreverTipo(atual.tipo, atual.piloto),
        descreverStatus(atual.status, atual.motivo),
      ].join(" · "),
      itens,
      digitosNoBanco: reconhecerCdas(atual.cdas)
        .filter(digitoNaoConfere)
        .map((cda) => cda.original),
    });
  });
  conteudo.alteracoes
    .filter((a) => !porNumero.has(a.numero))
    .forEach((dados) => {
      const outro = deOutros.find((p) => p.numeroProcesso === dados.numero);
      const motivo = outro
        ? `O processo está cadastrado em outro devedor (${nomeDoDevedor(
            outro.devedorId
          )}).`
        : "O processo não está cadastrado no SASIF.";
      linhas.push({
        numero: dados.numero,
        processo: null,
        resumo: "Não encontrado neste devedor",
        itens: Object.keys(COMPARAR)
          .filter((bloco) => dados[bloco])
          .map((bloco) =>
            impedir(criarItem(bloco, dados.numero, dados[bloco]), motivo)
          ),
        digitosNoBanco: [],
      });
    });

  bloquearDependentes(linhas);
  linhas.forEach((linha) => {
    linha.grupo = getGrupo(linha.itens);
    linha.itens.forEach((item) => {
      item.pedeDecisao = [...item.alertas].some((a) => ALERTAS[a].decisao);
    });
  });
  return { linhas, banco };
}

/** O apenso cujo piloto não pode ser gravado também não pode. */
function bloquearDependentes(linhas) {
  const itens = new Map(
    linhas.flatMap((linha) => linha.itens.map((item) => [item.id, item]))
  );
  itens.forEach((item) => {
    const piloto = itens.get(item.dependeDe);
    if (item.estado !== "pendente" || !piloto) return;
    if (piloto.estado === "igual") item.dependeDe = null;
    if (piloto.estado !== "impedido") return;
    item.estado = "impedido";
    item.impedimento = `Depende do piloto ${formatProcessoForDisplay(
      item.dependeDe.split("-")[0]
    )}, que está impedido.`;
  });
}

/** O processo aparece uma só vez, no grupo do item mais grave. */
function getGrupo(itens) {
  if (itens.length === 0) return "semProposta";
  if (itens.some((item) => item.estado === "impedido")) return "impedidos";
  const pendentes = itens.filter((item) => item.estado === "pendente");
  if (pendentes.length === 0) return "iguais";
  return pendentes.some((item) =>
    [...item.alertas].some((alerta) => ALERTAS[alerta].decisao)
  )
    ? "decisao"
    : "prontos";
}

/**
 * Total antes e depois dos itens marcados, pela mesma soma da página do devedor.
 * @param {object|object[]} comparacoes - O resultado de "compararComBanco", de um
 * ou de vários devedores.
 * @param {object[]} marcados - Os itens a considerar.
 */
export function calcularTotais(comparacoes, marcados) {
  const todas = [comparacoes].flat();
  const linhas = todas.flatMap((c) => c.linhas);
  const escolhidos = new Set(marcados);
  const antes = todas.flatMap((c) => c.banco.processos);
  const comMudancas = new Map(antes.map((p) => [p.id, p]));
  linhas.forEach(({ numero, processo, itens }) => {
    const campos = itens
      .filter((item) => escolhidos.has(item))
      .map((item) => item.campos);
    if (campos.length === 0) return;
    const id = processo?.id || numero;
    comMudancas.set(id, Object.assign({ id }, processo, ...campos));
  });
  return { antes: somarDividas(antes), depois: somarDividas([...comMudancas.values()]) };
}
