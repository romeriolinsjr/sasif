// ==================================================================
// Módulo: regrasProcessos.js
// Responsabilidade: Regras e consultas para gravar um processo: validações,
// status, vínculo ao piloto, CDAs, valor e data do cálculo. Não lê a tela nem
// grava: quem chama mostra as mensagens e faz a gravação.
// ==================================================================

import { db } from "./firebase.js";
import {
  getCdasNormalizadas,
  getDataDoCalculoInformada,
  getSafeDate,
  getValorDaDivida,
} from "./utils.js";

// Textos do campo "tipo" do histórico de valores. Não alterar: a data do cálculo
// só é recuperada dos registros com o primeiro.
const TIPO_ATUALIZACAO = "Atualização Manual";
export const TIPO_EDICAO = "Atualização Manual (Edição)";
const TIPO_DESFEITA = "Gravação Desfeita";

// ==================================================================
// SEÇÃO: CONSULTAS AO BANCO
// ==================================================================

/**
 * Busca um processo no banco. Lê do servidor para decidir com a situação
 * atual, qualquer que seja o caminho de abertura da página.
 * @param {string} processoId - O ID do processo.
 * @returns {Promise<object|null>} O processo, ou null se não existir.
 */
export async function buscarProcesso(processoId) {
  const doc = await db
    .collection("processos")
    .doc(processoId)
    .get({ source: "server" });
  return doc.exists ? { id: doc.id, ...doc.data() } : null;
}

/**
 * Busca no banco os processos em que o campo tem o valor informado.
 * @param {string} campo - O nome do campo.
 * @param {string} valor - O valor procurado.
 * @returns {Promise<object[]>} Os processos encontrados.
 */
export async function buscarProcessosPor(campo, valor) {
  const snapshot = await db
    .collection("processos")
    .where(campo, "==", valor)
    .get({ source: "server" });
  return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
}

/**
 * Busca no banco os apensos de um piloto. Ignora os autônomos que guardam um
 * vínculo antigo e os processos de outro devedor.
 * @param {string} pilotoId - O ID do piloto.
 * @param {string} devedorId - O ID do devedor do piloto.
 * @returns {Promise<object[]>} Os apensos encontrados.
 */
export async function buscarApensosDoPiloto(pilotoId, devedorId) {
  const vinculados = await buscarProcessosPor("processoPilotoId", pilotoId);
  return vinculados.filter(
    (p) => p.tipoProcesso === "apenso" && p.devedorId === devedorId
  );
}

// ==================================================================
// SEÇÃO: VALIDAÇÕES
// ==================================================================

/**
 * Confere os dados do processo, sem consultar o banco.
 * @returns {string} O problema, ou texto vazio se não houver.
 */
export function getProblemaDosDados({
  numeroProcesso,
  exequenteId,
  tipoProcesso,
  status,
  motivoSuspensaoId,
}) {
  if (!numeroProcesso || numeroProcesso.length !== 20 || !exequenteId)
    return "Número do Processo (válido) e Exequente são obrigatórios.";
  // O campo fica vazio quando o tipo gravado é inválido.
  if (!tipoProcesso) return "Selecione o tipo do processo.";
  if (status === "Suspenso" && !motivoSuspensaoId)
    return "Para processos suspensos, é obrigatório informar o motivo da suspensão.";
  return "";
}

/**
 * Confere se o piloto pode receber um apenso.
 * @param {object|null} piloto - O piloto, como está no banco.
 * @param {{devedorId: string, exequenteId: string}} apenso - Os dados do apenso.
 * @returns {string} O problema, ou texto vazio se não houver.
 */
export function getProblemaDoPiloto(piloto, { devedorId, exequenteId }) {
  if (!piloto || piloto.tipoProcesso !== "piloto")
    return "O processo escolhido não é mais um piloto. Abra o formulário de novo e escolha outro.";
  if (piloto.devedorId !== devedorId)
    return "Não é permitido apensar um processo a um piloto de outro devedor.";
  if (piloto.exequenteId !== exequenteId)
    return "Não é permitido apensar um processo a um piloto com exequentes diferentes.";
  return "";
}

// ==================================================================
// SEÇÃO: STATUS E CDAS
// ==================================================================

/**
 * Status do processo que passa a apenso: baixado, salvo se extinto.
 */
export function getStatusAoApensar(statusAtual) {
  return statusAtual === "Extinto" ? "Extinto" : "Baixado";
}

/**
 * Status do processo que deixa de ser apenso: volta a tramitar, salvo se extinto.
 */
export function getStatusAoDesapensar(statusAtual) {
  return statusAtual === "Extinto" ? "Extinto" : "Ativo";
}

/** Campos do status. O motivo só é gravado no processo suspenso. */
export function montarCamposDoStatus(status, motivoSuspensaoId) {
  return {
    status,
    motivoSuspensaoId: status === "Suspenso" ? motivoSuspensaoId : null,
  };
}

/** Campos das CDAs, a partir do texto. */
export function montarCamposDasCdas(cdas) {
  return { cdas, cdasNormalizadas: getCdasNormalizadas(cdas) };
}

// ==================================================================
// SEÇÃO: VALOR E DATA DO CÁLCULO
// ==================================================================

/**
 * Atualização do valor com a data do cálculo informada.
 * @param {number} valor - O novo valor.
 * @param {string} dataDoCalculo - A data, em AAAA-MM-DD. É gravada à meia-noite,
 * o que a distingue da data de um lançamento.
 * @returns {{campos: object, registro: object}} Os campos do processo e o
 * registro do histórico, que devem ser gravados juntos.
 */
export function montarAtualizacaoDeValor(valor, dataDoCalculo) {
  const data = firebase.firestore.Timestamp.fromDate(
    new Date(dataDoCalculo + "T00:00:00")
  );
  return {
    campos: { "valorAtual.valor": valor, "valorAtual.data": data },
    registro: { valor, data, tipo: TIPO_ATUALIZACAO },
  };
}

/**
 * Volta do valor ao que era num backup. O registro guarda a data do cálculo que
 * se conhecia, porque o histórico conserva os registros posteriores, que dariam
 * outra data ao mesmo valor.
 * @param {object} anterior - O processo no backup, com "historicoValores".
 * @returns {object} O registro do histórico.
 */
export function montarRegistroDeValorDesfeito(anterior) {
  const { data } = resolverDataDoCalculo(anterior, anterior.historicoValores);
  return {
    valor: getValorDaDivida(anterior),
    data: firebase.firestore.FieldValue.serverTimestamp(),
    tipo: TIPO_DESFEITA,
    dataRestaurada: anterior.valorAtual?.data ?? null,
    dataDoCalculo: data ? firebase.firestore.Timestamp.fromDate(data) : null,
  };
}

/** Se a data do cálculo depende do histórico, por não ter sido informada. */
function dependeDoHistorico(processo) {
  const { valor, data } = processo.valorAtual || {};
  return (
    !getDataDoCalculoInformada(data) &&
    Boolean(getSafeDate(data)) &&
    valor !== undefined
  );
}

/**
 * Data do cálculo do valor vigente. Regra única, usada na página do processo e
 * no arquivo de conferência: vale a informada em "Atualizar" e, sem ela, a
 * recuperada do histórico. Se a leitura do histórico falhar, dá erro, para que
 * a data não pareça desconhecida.
 * @param {object} processo - O processo, com o "id".
 * @param {object} [opcoes] - Opções de leitura do Firestore.
 * @returns {Promise<{data: Date|null, origem: "informada"|"historico"|"desconhecida"}>}
 */
export async function buscarDataDoCalculo(processo, opcoes) {
  if (!dependeDoHistorico(processo)) return resolverDataDoCalculo(processo, []);
  const snapshot = await db
    .collection("processos")
    .doc(processo.id)
    .collection("historicoValores")
    .where("valor", "==", processo.valorAtual.valor)
    .get(opcoes);
  return resolverDataDoCalculo(
    processo,
    snapshot.docs.map((doc) => doc.data())
  );
}

/** A mesma regra, com o histórico já lido. */
export function resolverDataDoCalculo(processo, historico) {
  const informada = getDataDoCalculoInformada(processo.valorAtual?.data);
  if (informada) return { data: informada, origem: "informada" };
  const doHistorico = dependeDoHistorico(processo)
    ? getDataDoCalculoNoHistorico(processo.valorAtual, historico)
    : null;
  return doHistorico
    ? { data: doHistorico, origem: "historico" }
    : { data: null, origem: "desconhecida" };
}

/**
 * As edições anteriores a 22/12/2026 trocavam a data do cálculo pela da edição.
 * Procura a data certa no histórico, pelo mesmo valor. Se esse valor também foi
 * registrado por edição, não dá para saber a data, e retorna null. Se o valor
 * vigente voltou por "Desfazer Gravação", vale a data que se conhecia antes.
 */
function getDataDoCalculoNoHistorico({ valor, data }, historico) {
  const doValor = historico.filter((registro) => registro.valor === valor);
  const vigente = getSafeDate(data).getTime();
  const desfeito = doValor.find(
    (registro) =>
      registro.tipo === TIPO_DESFEITA &&
      getSafeDate(registro.dataRestaurada)?.getTime() === vigente
  );
  if (desfeito) return getSafeDate(desfeito.dataDoCalculo);
  const datas = doValor.map((registro) =>
    registro.tipo === TIPO_ATUALIZACAO
      ? getDataDoCalculoInformada(registro.data)
      : null
  );
  if (datas.length === 0 || datas.includes(null)) return null;
  return new Date(Math.max(...datas));
}
