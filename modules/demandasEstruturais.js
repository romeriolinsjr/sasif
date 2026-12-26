// ==================================================================
// Módulo: demandasEstruturais.js
// Responsabilidade: Lógica da página "Demandas Estruturais".
// (Versão com funcionalidade de comentários nos encaminhamentos - CORRIGIDA)
// ==================================================================

import { foiRecusado, mensagemDeFalha, tratarFalhaDeLeitura } from "./acesso.js";
import { db, storage } from "./firebase.js";
import {
  contentArea,
  pageTitle,
  showToast,
  exibirJanela,
  travarJanela,
} from "./ui.js";
import { devedoresCache } from "./state.js";
import { navigateTo } from "./navigation.js";
import {
  formatCNPJForDisplay,
  maskProcesso,
  getSafeDate,
  escaparTexto,
  hrefDoAnexo,
  getDataLimiteInfo,
  simplificarTexto,
} from "./utils.js";
import {
  apagarArquivo,
  excluirDemandaComVinculos,
  listarQuantidades,
} from "./exclusoes.js";

let demandasCache = [];
let demandasListenerUnsubscribe = null;
let activeDemandaState = {
  demandaId: null,
  devedorId: null,
  activeTab: "visaoGeral",
  activeEixoId: null,
  isEditingAtores: false,
  isEditingEixos: false,
  isEditingEventos: false,
  isEditingEncaminhamentos: false,
  isEditingDemandas: false,
};

// ==================================================================
// GRAVAÇÃO
// A demanda é um documento só, com listas dentro. Toda alteração passa por
// alterarDemanda(), que lê o documento no banco e aplica só o que mudou. Gravar
// a lista que está na memória apagaria o que outra pessoa acabou de incluir.
// ==================================================================
const LIMITE_DE_ESPERA_MS = 20000;

/** Recusa explicada ao usuário: nada foi gravado. */
class Aviso extends Error {}

/** Outra pessoa mudou os mesmos campos enquanto a janela estava aberta. */
class Conflito extends Error {
  constructor(atual, campos) {
    super("Item alterado por outra pessoa.");
    this.atual = atual;
    this.campos = campos;
  }
}

/**
 * "base" é o item como estava ao abrir a janela; "conferido", a última versão
 * que o usuário viu, para notar a alteração de outra pessoa. Os identificadores
 * do item novo não mudam enquanto a janela estiver aberta: salvar de novo depois
 * de uma falha não duplica o item.
 */
let janelaAtual = { base: {}, conferido: {}, novoId: null, novoAtoId: null };

const criarId = () => `_${Math.random().toString(36).substr(2, 9)}`;

function prepararJanela(item) {
  const base = item || {};
  janelaAtual = {
    base,
    conferido: base,
    novoId: criarId(),
    novoAtoId: criarId(),
  };
}

/**
 * Lê e grava numa só operação. Sem internet, dá erro, em vez de deixar a
 * gravação pendente. Se outra pessoa gravar ao mesmo tempo, o Firebase chama
 * "operacao" de novo, com os dados novos.
 */
async function executarTransacao(operacao) {
  if (!navigator.onLine)
    throw new Aviso(
      "Sem internet: nada foi gravado. Tente de novo quando a conexão voltar."
    );
  let desistiu = false;
  const gravacao = db.runTransaction(async (transacao) => {
    await operacao(transacao);
    // O Firebase só grava depois daqui.
    if (desistiu) throw new Error("Tempo de espera esgotado.");
  });
  let relogio;
  const limite = new Promise((_, reject) => {
    relogio = setTimeout(() => {
      desistiu = true;
      reject(
        Object.assign(new Error("Tempo de espera esgotado."), {
          code: "tempo-esgotado",
        })
      );
    }, LIMITE_DE_ESPERA_MS);
  });
  return Promise.race([gravacao, limite]).finally(() => clearTimeout(relogio));
}

/**
 * Altera a demanda a partir do que está no banco.
 * @param {(demanda: object) => object|null} alterar Recebe a demanda e devolve
 * os campos a gravar, ou null, se não houver nada a fazer.
 */
function alterarDemanda(demandaId, alterar) {
  const ref = db.collection("demandasEstruturais").doc(demandaId);
  return executarTransacao(async (transacao) => {
    const doc = await transacao.get(ref);
    if (!doc.exists)
      throw new Aviso("Esta demanda foi excluída por outra pessoa. Nada foi gravado.");
    const alteracoes = alterar(doc.data());
    if (alteracoes) transacao.update(ref, alteracoes);
  });
}

/** O mesmo que alterarDemanda(), mas pergunta o que fazer no conflito. */
async function alterarComPergunta(demandaId, alterar) {
  for (;;) {
    try {
      await alterarDemanda(demandaId, alterar);
      return true;
    } catch (error) {
      if (!(error instanceof Conflito)) throw error;
      if (
        !confirm(
          `Outra pessoa alterou este item depois que você abriu a janela. No banco, agora está assim:\n\n${error.campos.join(
            "\n"
          )}\n\nDeseja gravar a sua versão no lugar? Se cancelar, nada será gravado, e a janela continuará aberta.`
        )
      )
        return false;
      janelaAtual.conferido = error.atual;
    }
  }
}

function mensagemDaGravacao(error, mensagem) {
  if (error instanceof Aviso) return error.message;
  if (error?.code === "tempo-esgotado")
    return "O banco de dados demorou a responder, e a alteração pode ou não ter sido gravada. Verifique a internet e tente de novo.";
  if (error?.code === "unavailable")
    return "Não foi possível falar com o banco de dados. Verifique a internet e tente de novo.";
  return mensagemDeFalha(error, mensagem);
}

/**
 * Grava uma alteração da demanda aberta.
 * @param {string} mensagem Aviso de sucesso; vazio para não avisar.
 * @param {string} falha Mensagem para as falhas sem explicação própria.
 * @returns {Promise<boolean>} Se gravou.
 */
function gravar(
  alterar,
  mensagem,
  falha,
  demandaId = activeDemandaState.demandaId
) {
  return executarNaJanela(
    () => alterarComPergunta(demandaId, alterar),
    mensagem,
    falha
  );
}

/**
 * Executa uma gravação e mostra o resultado. Se houver janela, ela fica travada
 * durante a gravação e só fecha se der certo.
 * @param {() => Promise<boolean>} gravacao Devolve se gravou.
 */
async function executarNaJanela(gravacao, mensagem, falha) {
  const janela = document.querySelector(".modal-overlay");
  const botoes = janela
    ? [...janela.querySelectorAll('.form-buttons button:not([data-janela="fechar"])')]
    : [];
  if (botoes.some((botao) => botao.disabled)) return false;
  const erro = janela?.querySelector("#error-message");
  if (erro) erro.textContent = "";
  botoes.forEach((botao) => (botao.disabled = true));
  if (janela) travarJanela(janela, true);
  try {
    if (!(await gravacao())) return false;
    if (mensagem) showToast(mensagem);
    janela?.remove();
    return true;
  } catch (error) {
    if (!(error instanceof Aviso))
      console.error("Erro ao gravar a demanda:", error);
    const texto = mensagemDaGravacao(error, falha);
    if (erro) erro.textContent = texto;
    else showToast(texto, "error");
    return false;
  } finally {
    botoes.forEach((botao) => (botao.disabled = false));
    if (janela) travarJanela(janela, false);
  }
}

/** Compara valores de campos: datas pelo dia e hora, listas sem ordem. */
function mesmoValor(a, b) {
  const simplificar = (valor) =>
    Array.isArray(valor)
      ? JSON.stringify([...valor].sort())
      : getSafeDate(valor)?.getTime() ?? valor ?? "";
  return simplificar(a) === simplificar(b);
}

/**
 * Interrompe a gravação se outra pessoa mudou algum campo que a janela edita.
 * @param {object} rotulos Para cada campo, o nome dele e, se o valor não for um
 * texto, a função que o descreve.
 */
function conferirConflito(atual, novos, rotulos) {
  const { conferido } = janelaAtual;
  const campos = Object.keys(rotulos)
    .filter(
      (campo) =>
        campo in novos &&
        !mesmoValor(atual[campo], conferido[campo]) &&
        !mesmoValor(atual[campo], novos[campo])
    )
    .map((campo) => {
      const [nome, descrever] = [].concat(rotulos[campo]);
      const texto = String(
        (descrever ? descrever(atual[campo], atual) : atual[campo]) || "vazio"
      );
      return `• ${nome}: ${
        texto.length > 200 ? `${texto.slice(0, 200)}...` : texto
      }`;
    });
  if (campos.length > 0) throw new Conflito(atual, campos);
}

const descreverData = (data) =>
  getSafeDate(data)?.toLocaleDateString("pt-BR") || "";

function avisoDeExcluido(item) {
  return new Aviso(
    `${item} foi excluído por outra pessoa. Nada foi gravado. Se precisar do texto, copie-o antes de fechar a janela.`
  );
}

/** A lista com o item novo no fim ou, se já estiver nela, no lugar do atual. */
function incluirNaLista(lista, item) {
  return lista.some((outro) => outro.id === item.id)
    ? lista.map((outro) =>
        outro.id === item.id ? { ...outro, ...item } : outro
      )
    : [...lista, item];
}

/** Identificadores dos encaminhamentos do ato, como estão na tela. */
function getEncaminhamentosNaTela(atoId) {
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const ato = (demanda?.atosDeAudiencia || []).find((a) => a.id === atoId);
  return (ato?.encaminhamentos || []).map((enc) => enc.id);
}

/** Impede apagar o ato que recebeu encaminhamentos depois da confirmação. */
function exigirSemNovidades(atos, atoId, conhecidos) {
  const ato = atos.find((a) => a.id === atoId);
  if (
    (ato?.encaminhamentos || []).some((enc) => !conhecidos.includes(enc.id))
  )
    throw new Aviso(
      "Outra pessoa acabou de incluir encaminhamentos no ato que seria excluído. Nada foi excluído. Confira-os antes de tentar de novo."
    );
}

/** Altera um encaminhamento; "alterar" recebe o atual e devolve o novo. */
function trocarEncaminhamento(demanda, atoId, encId, alterar) {
  const atos = demanda.atosDeAudiencia || [];
  const atual = (
    atos.find((a) => a.id === atoId)?.encaminhamentos || []
  ).find((enc) => enc.id === encId);
  if (!atual) throw avisoDeExcluido("Este encaminhamento");
  const novo = alterar(atual);
  return {
    atosDeAudiencia: atos.map((ato) =>
      ato.id === atoId
        ? {
            ...ato,
            encaminhamentos: ato.encaminhamentos.map((enc) =>
              enc.id === encId ? novo : enc
            ),
          }
        : ato
    ),
  };
}

// ==================================================================
// PÁGINA DE LISTAGEM PRINCIPAL
// ==================================================================
export function renderDemandasEstruturaisPage() {
  pageTitle.textContent = "Demandas Estruturais";
  document.title = "SASIF | Demandas Estruturais";

  activeDemandaState = {
    demandaId: null,
    devedorId: null,
    activeTab: "visaoGeral",
    activeEixoId: null,
    isEditingAtores: false,
    isEditingEixos: false,
    isEditingEventos: false,
    isEditingEncaminhamentos: false,
    isEditingDemandas: false,
  };

  ligarDemandasEstruturais();

  contentArea.innerHTML = `
    <div class="section-header">
      <div id="demandas-page-actions" class="eixos-actions">
          <button class="action-icon" data-action="add-demanda-modal" title="Adicionar Demanda"><svg viewBox="0 0 24 24" fill="#4CAF50"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg></button>
          <button class="action-icon" data-action="toggle-edit-demandas" title="Gerenciar Demandas"><svg viewBox="0 0 24 24"><path d="M14.06 9.02l.92.92L5.92 19H5v-.92l9.06-9.06M17.66 3c-.25 0-.51.1-.7.29l-1.83 1.83 3.75 3.75 1.83-1.83c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.2-.2-.45-.29-.71-.29zm-3.6 3.19L3 17.25V21h3.75L17.81 9.94l-3.75-3.75z"/></svg></button>
      </div>
    </div>
    <div id="demandas-list-container"><p class="empty-list-message">Carregando...</p></div>`;
}

/**
 * Liga os cliques e a escuta da página, sem duplicar o que já estiver ligado.
 */
function ligarDemandasEstruturais() {
  document.body.addEventListener("click", handlePageActions);
  if (!demandasListenerUnsubscribe) setupDemandasListener();
}

/**
 * Desliga os cliques e a escuta. Chamada por navigation.js ao sair da página.
 */
export function desligarDemandasEstruturais() {
  document.body.removeEventListener("click", handlePageActions);
  if (demandasListenerUnsubscribe) {
    demandasListenerUnsubscribe();
    demandasListenerUnsubscribe = null;
  }
}

function setupDemandasListener() {
  demandasListenerUnsubscribe = db
    .collection("demandasEstruturais")
    .orderBy("criadoEm", "desc")
    .onSnapshot(
      (snapshot) => {
        demandasCache = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }));
        if (activeDemandaState.demandaId) {
          renderDemandaEstruturalDetailPage(
            activeDemandaState.demandaId,
            activeDemandaState.devedorId
          );
        } else {
          renderDemandasList();
        }
      },
      (error) => tratarFalhaDeLeitura(error, "demandas-list-container")
    );
}

function renderDemandasList() {
  const container = document.getElementById("demandas-list-container");
  if (!container) return;

  const pageActionsContainer = document.getElementById("demandas-page-actions");
  if (pageActionsContainer) {
    const isEditing = activeDemandaState.isEditingDemandas;
    const editIconSvg = pageActionsContainer.querySelector(
      '[data-action="toggle-edit-demandas"] svg'
    );

    if (editIconSvg)
      editIconSvg.style.fill = isEditing ? "var(--cor-primaria)" : "#555";
  }

  if (demandasCache.length === 0) {
    container.innerHTML = `<p class="empty-list-message">Nenhuma demanda cadastrada.</p>`;
    return;
  }

  const sortedDemandas = [...demandasCache].sort((a, b) =>
    (
      devedoresCache.find((d) => d.id === a.devedorId)?.razaoSocial || ""
    ).localeCompare(
      devedoresCache.find((d) => d.id === b.devedorId)?.razaoSocial || ""
    )
  );

  const isEditing = activeDemandaState.isEditingDemandas;
  const headerActionsCell = isEditing
    ? `<th class="actions-cell">Ações</th>`
    : "";

  container.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>#</th>
          <th>Razão Social</th>
          ${headerActionsCell}
        </tr>
      </thead>
      <tbody>
        ${sortedDemandas
          .map((demanda, index) => {
            const devedor = devedoresCache.find(
              (d) => d.id === demanda.devedorId
            );
            const actionsCell = isEditing
              ? `
            <td class="actions-cell">
              <button class="action-icon icon-delete" title="Excluir" data-action="delete-demanda" data-id="${escaparTexto(demanda.id)}">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
              </button>
            </td>`
              : "";

            return `
            <tr class="clickable-row" data-action="view-details" data-id="${
              escaparTexto(demanda.id)
            }" data-devedor-id="${escaparTexto(demanda.devedorId)}">
              <td class="number-cell">${index + 1}</td>
              <td>${escaparTexto(devedor?.razaoSocial) || "..."}</td>
              ${actionsCell}
            </tr>`;
          })
          .join("")}
      </tbody>
    </table>`;
}

function renderCadastroModal() {
  const devedoresJaVinculados = new Set(demandasCache.map((d) => d.devedorId));
  const devedoresElegiveis = devedoresCache
    .filter((d) => !devedoresJaVinculados.has(d.id))
    .sort((a, b) => a.razaoSocial.localeCompare(b.razaoSocial));
  if (devedoresElegiveis.length === 0) {
    showToast("Todos os Grandes Devedores já foram cadastrados.", "error");
    return;
  }
  const options = devedoresElegiveis
    .map((d) => `<option value="${escaparTexto(d.id)}">${escaparTexto(d.razaoSocial)}</option>`)
    .join("");
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content"><h3>Cadastrar Nova Demanda</h3><div class="form-group"><label for="devedor-select">Selecione o Devedor</label><select id="devedor-select"><option value="">-- Escolha --</option>${options}</select></div><div id="error-message"></div><div class="form-buttons"><button data-action="save-demanda" class="btn-primary">Salvar</button><button data-janela="fechar" class="btn-secondary">Cancelar</button></div></div>`;
  exibirJanela(modalOverlay);
}

async function handleSaveDemanda() {
  const devedorId = document.getElementById("devedor-select").value;
  if (!devedorId) {
    document.getElementById("error-message").textContent =
      "Selecione um devedor.";
    return;
  }
  await executarNaJanela(
    async () => {
      await criarDemanda(devedorId);
      return true;
    },
    "Demanda cadastrada!",
    "Erro."
  );
}

/**
 * Cria a demanda do devedor, com o identificador dele: assim, dois cadastros ao
 * mesmo tempo não criam duas. As anteriores a 26/12/2026 têm identificador
 * sorteado e, por isso, são procuradas pelo devedor.
 * Não ler "ref" com transacao.get: o Firebase 9.6.1 recusaria a gravação se o
 * devedor já teve uma demanda, depois excluída.
 */
function criarDemanda(devedorId) {
  const demandas = db.collection("demandasEstruturais");
  const ref = demandas.doc(devedorId);
  return executarTransacao(async (transacao) => {
    const { empty } = await demandas
      .where("devedorId", "==", devedorId)
      .get({ source: "server" });
    if (!empty)
      throw new Aviso(
        "Este devedor já tem uma demanda estrutural. Feche a janela e abra-a pela lista."
      );
    const devedor = await transacao.get(
      db.collection("grandes_devedores").doc(devedorId)
    );
    if (!devedor.exists)
      throw new Aviso("Este devedor foi excluído por outra pessoa. Nada foi gravado.");
    transacao.set(ref, {
      devedorId,
      descricaoGeral: "",
      eixos: [],
      atores: [],
      eventos: [],
      atosDeAudiencia: [],
      criadoEm: firebase.firestore.FieldValue.serverTimestamp(),
    });
  });
}

async function handleDeleteDemanda(demandaId) {
  const demanda = demandasCache.find((d) => d.id === demandaId);
  const devedor = devedoresCache.find((d) => d.id === demanda?.devedorId);
  const excluida = await excluirDemandaComVinculos(
    demandaId,
    devedor?.razaoSocial || "devedor não identificado"
  );
  if (excluida) showToast("Demanda removida.");
}

// ==================================================================
// PÁGINA DE DETALHES (LAYOUT DE ABAS)
// ==================================================================
/**
 * @param {string} [aba] - Aba a abrir, para quem vem de outra página. Sem ela,
 * continuam a aba e o modo de edição em uso.
 */
export function renderDemandaEstruturalDetailPage(demandaId, devedorId, aba) {
  activeDemandaState = { ...activeDemandaState, demandaId, devedorId };
  if (aba) {
    activeDemandaState = {
      ...activeDemandaState,
      activeTab: aba,
      activeEixoId: null,
      isEditingAtores: false,
      isEditingEixos: false,
      isEditingEventos: false,
      isEditingEncaminhamentos: false,
      isEditingDemandas: false,
    };
  }
  ligarDemandasEstruturais();
  const devedor = devedoresCache.find((d) => d.id === devedorId);
  pageTitle.textContent = "Demandas Estruturais";
  document.title = "SASIF | Demandas Estruturais";
  const tabs = [
    { id: "visaoGeral", name: "Visão Geral" },
    { id: "atores", name: "Atores Envolvidos" },
    { id: "historico", name: "Histórico" },
    { id: "encaminhamentos", name: "Encaminhamentos" },
    { id: "eixos", name: "Eixos" },
  ];
  contentArea.innerHTML = `<div class="detail-page-header"><h2>${
    escaparTexto(devedor?.razaoSocial) || "Carregando..."
  }</h2><p>CNPJ: ${escaparTexto(formatCNPJForDisplay(
    devedor?.cnpj
  ))}</p></div><div class="detail-tabs">${tabs
    .map(
      (tab) =>
        `<button class="tab-link ${
          activeDemandaState.activeTab === tab.id ? "active" : ""
        }" data-action="select-tab" data-tab-id="${tab.id}">${
          tab.name
        }</button>`
    )
    .join(
      ""
    )}</div><div id="tab-content" class="tab-content">Carregando...</div>`;
  renderActiveTabContent();
}

function renderActiveTabContent() {
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  if (!demanda) return;
  const container = document.getElementById("tab-content");
  if (!container) return;
  switch (activeDemandaState.activeTab) {
    case "visaoGeral":
      renderVisaoGeralTab(demanda);
      break;
    case "atores":
      renderAtoresTab(demanda);
      break;
    case "historico":
      renderHistoricoTab(demanda);
      break;
    case "encaminhamentos":
      renderEncaminhamentosTab(demanda);
      break;
    case "eixos":
      renderEixosTab(demanda);
      break;
    default:
      container.innerHTML = "Aba não encontrada.";
  }
}

// --- RENDERIZADORES DE CONTEÚDO DAS ABAS ---
function renderVisaoGeralTab(demanda) {
  const c = document.getElementById("tab-content");
  c.innerHTML = `<div class="description-card"><div class="description-header"><h3>Descrição Geral</h3><button class="action-icon" data-action="edit-descricao-geral" title="Editar"><svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button></div><div class="description-content ${
    demanda.descricaoGeral ? "" : "empty"
  }">${escaparTexto(demanda.descricaoGeral) || "Nenhuma descrição geral."}</div></div>`;
}

function renderAtoresTab(demanda) {
  const c = document.getElementById("tab-content");
  const fill = activeDemandaState.isEditingAtores
    ? "var(--cor-primaria)"
    : "#555";
  c.innerHTML = `<div class="atores-card ${
    activeDemandaState.isEditingAtores ? "edit-mode" : ""
  }"><div class="atores-header"><h3>Atores Envolvidos</h3><div class="eixos-actions"><button class="action-icon" data-action="add-ator" title="Adicionar"><svg viewBox="0 0 24 24" fill="#4CAF50"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg></button><button class="action-icon" data-action="toggle-edit-atores" title="Gerenciar"><svg viewBox="0 0 24 24" fill="${fill}"><path d="M14.06 9.02l.92.92L5.92 19H5v-.92l9.06-9.06M17.66 3c-.25 0-.51.1-.7.29l-1.83 1.83 3.75 3.75 1.83-1.83c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.2-.2-.45-.29-.71-.29zm-3.6 3.19L3 17.25V21h3.75L17.81 9.94l-3.75-3.75z"/></svg></button></div></div><div id="atores-list-container"></div></div>`;
  renderAtoresList(demanda.atores || []);
}

function renderHistoricoTab(demanda) {
  const c = document.getElementById("tab-content");
  const fill = activeDemandaState.isEditingEventos
    ? "var(--cor-primaria)"
    : "#555";
  const hasEvents = demanda.eventos && demanda.eventos.length > 0;
  c.innerHTML = `<div class="atores-card"><div class="atores-header"><h3>Histórico de Eventos</h3><div class="eixos-actions"><button class="action-icon" data-action="add-evento" title="Adicionar"><svg viewBox="0 0 24 24" fill="#4CAF50"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg></button><button class="action-icon" data-action="toggle-edit-eventos" title="Gerenciar"><svg viewBox="0 0 24 24" fill="${fill}"><path d="M14.06 9.02l.92.92L5.92 19H5v-.92l9.06-9.06M17.66 3c-.25 0-.51.1-.7.29l-1.83 1.83 3.75 3.75 1.83-1.83c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.2-.2-.45-.29-.71-.29zm-3.6 3.19L3 17.25V21h3.75L17.81 9.94l-3.75-3.75z"/></svg></button></div></div><div id="timeline-container" class="timeline-container ${
    activeDemandaState.isEditingEventos ? "edit-mode" : ""
  } ${hasEvents ? "" : "no-events"}"></div></div>`;
  renderTimeline(demanda.eventos || []);
}

function renderEixosTab(demanda) {
  const c = document.getElementById("tab-content");
  const eixos = demanda.eixos || [];
  const fill = activeDemandaState.isEditingEixos
    ? "var(--cor-primaria)"
    : "#555";

  let contentInsideSection;
  if (eixos.length > 0) {
    contentInsideSection = `
        <div id="eixos-buttons-list" class="eixos-list"></div>
      </div>
      <div id="eixo-content-area"></div>`;
  } else {
    contentInsideSection = `
        <p class="empty-list-message" style="margin-top: 16px;">Esta demanda estrutural não possui divisão em eixos. Adicione um para começar a organizar os encaminhamentos.</p>
      </div>`;
  }

  c.innerHTML = `
    <div class="eixos-section ${
      activeDemandaState.isEditingEixos ? "edit-mode" : ""
    }">
      <div class="eixos-header-container">
        <div class="eixos-header">
          <h3>Eixos da Demanda</h3>
          <div class="eixos-actions">
            <button class="action-icon" data-action="add-eixo" title="Adicionar"><svg viewBox="0 0 24 24" fill="#4CAF50"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg></button>
            <button class="action-icon" data-action="toggle-edit-eixos" title="Gerenciar Nomes/Descrições dos Eixos"><svg viewBox="0 0 24 24" fill="${fill}"><path d="M14.06 9.02l.92.92L5.92 19H5v-.92l9.06-9.06M17.66 3c-.25 0-.51.1-.7.29l-1.83 1.83 3.75 3.75 1.83-1.83c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.2-.2-.45-.29-.71-.29zm-3.6 3.19L3 17.25V21h3.75L17.81 9.94l-3.75-3.75z"/></svg></button>
          </div>
        </div>
        ${contentInsideSection}
      </div>
  `;

  if (eixos.length > 0) {
    renderEixosUI(demanda);
  }
}

function renderEncaminhamentosTab(demanda) {
  const container = document.getElementById("tab-content");
  const fill = activeDemandaState.isEditingEncaminhamentos
    ? "var(--cor-primaria)"
    : "#555";
  container.innerHTML = `<div class="atores-card"><div class="atores-header"><h3>Atos Processuais e Encaminhamentos</h3><div class="eixos-actions"><button class="action-icon" data-action="add-ato" title="Adicionar Ato Processual"><svg viewBox="0 0 24 24" fill="#4CAF50"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg></button><button class="action-icon" data-action="toggle-edit-encaminhamentos" title="Gerenciar"><svg viewBox="0 0 24 24" fill="${fill}"><path d="M14.06 9.02l.92.92L5.92 19H5v-.92l9.06-9.06M17.66 3c-.25 0-.51.1-.7.29l-1.83 1.83 3.75 3.75 1.83-1.83c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.2-.2-.45-.29-.71-.29zm-3.6 3.19L3 17.25V21h3.75L17.81 9.94l-3.75-3.75z"/></svg></button></div></div><div id="atos-timeline-container"></div></div>`;
  renderAtosTimeline(demanda.atosDeAudiencia || []);
}

// ==================================================================
// FUNÇÕES DE LÓGICA INTERNA
// ==================================================================
function renderAtoresList(atores) {
  const container = document.getElementById("atores-list-container");
  if (!container) return;
  if (!atores || atores.length === 0) {
    container.innerHTML = `<p class="empty-list-message">Nenhum ator cadastrado.</p>`;
    return;
  }
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const ativos = atores.filter((ator) => !ator.exclusao);
  const excluidos = atores.filter((ator) => ator.exclusao);
  const linhasExcluidos = excluidos
    .map((ator) => {
      const { data, motivo } = ator.exclusao;
      const citado = getEncaminhamentosDoAtor(demanda, ator.id).length > 0;
      return `<tr class="ator-excluido"><td class="coluna-ordem" style="width:100px;"></td><td>${
        escaparTexto(ator.nome)
      }<div class="ator-exclusao">Excluído em ${escaparTexto(data
        .split("-")
        .reverse()
        .join("/"))}${
        motivo ? `. Motivo: ${escaparTexto(motivo)}` : ""
      }</div></td><td>${
        escaparTexto(ator.representante) || "-"
      }</td><td class="actions-cell coluna-acoes"><button class="btn-secondary" data-action="reincluir-ator" data-ator-id="${
        escaparTexto(ator.id)
      }">Reincluir</button>${
        citado
          ? ""
          : `<button class="action-icon icon-delete" title="Apagar de vez" data-action="apagar-ator" data-ator-id="${escaparTexto(ator.id)}"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button>`
      }</td></tr>`;
    })
    .join("");
  const tableRows = ativos
    .map((ator, index) => {
      const isFirst = index === 0;
      const isLast = index === ativos.length - 1;
      return `<tr><td class="coluna-ordem" style="width:100px;"><div class="order-controls"><button class="order-btn" data-action="move-ator" data-ator-id="${
        escaparTexto(ator.id)
      }" data-direction="up" ${
        isFirst ? "disabled" : ""
      }><svg viewBox="0 0 24 24"><path d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z"/></svg></button><button class="order-btn" data-action="move-ator" data-ator-id="${
        escaparTexto(ator.id)
      }" data-direction="down" ${
        isLast ? "disabled" : ""
      }><svg viewBox="0 0 24 24"><path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6 6z"/></svg></button></div></td><td>${
        escaparTexto(ator.nome)
      }</td><td>${
        escaparTexto(ator.representante) || "-"
      }</td><td class="actions-cell coluna-acoes"><button class="action-icon icon-edit" title="Editar Ator" data-action="edit-ator" data-ator-id="${
        escaparTexto(ator.id)
      }"><svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button><button class="action-icon icon-delete" title="Excluir Ator" data-action="delete-ator" data-ator-id="${
        escaparTexto(ator.id)
      }"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button></td></tr>`;
    })
    .join("");
  container.innerHTML = `<table class="data-table"><thead><tr><th class="coluna-ordem" style="width:100px;">Ordem</th><th>Nome da Entidade</th><th>Representante</th><th class="actions-cell coluna-acoes">Ações</th></tr></thead><tbody>${tableRows}${linhasExcluidos}</tbody></table>`;
}
function renderAtorModal(ator = null) {
  prepararJanela(ator);
  const isEditing = ator !== null;
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content"><h3>${
    isEditing ? "Editar" : "Adicionar"
  } Ator</h3><div class="form-group"><label for="ator-nome">Nome da Entidade</label><input type="text" id="ator-nome" value="${
    escaparTexto(ator?.nome || "")
  }"></div><div class="form-group"><label for="ator-representante">Representante</label><input type="text" id="ator-representante" value="${
    escaparTexto(ator?.representante || "")
  }"></div><div id="error-message"></div><div class="form-buttons"><button data-action="save-ator" data-ator-id="${
    escaparTexto(ator?.id) || ""
  }" class="btn-primary">Salvar</button><button data-janela="fechar" class="btn-secondary">Cancelar</button></div></div>`;
  exibirJanela(modalOverlay);
}
async function handleSaveAtor(atorId = null) {
  const nome = document.getElementById("ator-nome").value.trim();
  const representante = document
    .getElementById("ator-representante")
    .value.trim();
  if (!nome || !representante) {
    document.getElementById("error-message").textContent =
      "Ambos os campos são obrigatórios.";
    return;
  }
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const atoresNaTela = demanda.atores || [];
  const nomeAtual = atoresNaTela.find((ator) => ator.id === atorId)?.nome;
  if (simplificarTexto(nome) !== simplificarTexto(nomeAtual)) {
    const [igual] = getAtoresDeMesmoNome(atoresNaTela, nome, atorId);
    if (
      igual &&
      !confirm(
        `Já existe um ator com este nome: ${igual.nome} (representante: ${
          igual.representante || "não informado"
        }).${
          igual.exclusao
            ? " Ele está marcado como excluído e pode ser reincluído na lista de atores."
            : ""
        }\n\nDeseja salvar mesmo assim?`
      )
    )
      return;
  }
  const novos = { nome, representante };
  await gravar(
    (d) => {
      const atores = d.atores || [];
      if (!atorId)
        return {
          atores: incluirNaLista(atores, { id: janelaAtual.novoId, ...novos }),
        };
      const atual = atores.find((ator) => ator.id === atorId);
      if (!atual) throw avisoDeExcluido("Este ator");
      conferirConflito(atual, novos, {
        nome: "Nome",
        representante: "Representante",
      });
      return { atores: incluirNaLista(atores, { ...atual, ...novos }) };
    },
    `Ator ${atorId ? "atualizado" : "salvo"}!`,
    "Erro ao salvar."
  );
}

/** Encaminhamentos que citam o ator, inclusive no formato antigo. */
function getEncaminhamentosDoAtor(demanda, atorId) {
  return (demanda?.atosDeAudiencia || [])
    .flatMap((ato) => ato.encaminhamentos || [])
    .filter((enc) =>
      Array.isArray(enc.entidadeIds)
        ? enc.entidadeIds.includes(atorId)
        : enc.entidadeId === atorId
    );
}

/** Os outros atores da demanda com o mesmo nome. */
function getAtoresDeMesmoNome(atores, nome, atorId) {
  return atores.filter(
    (outro) =>
      outro.id !== atorId &&
      simplificarTexto(outro.nome) === simplificarTexto(nome)
  );
}

/**
 * Nome do ator, com o representante, se houver outro de mesmo nome, e a
 * indicação de que foi excluído da demanda.
 */
function getNomeDoAtor(ator, atores) {
  const repetido = getAtoresDeMesmoNome(atores, ator.nome, ator.id).length > 0;
  const nome =
    repetido && ator.representante
      ? `${ator.nome} – ${ator.representante}`
      : ator.nome;
  return ator.exclusao ? `${nome} (excluído)` : nome;
}

/** "entidadeId" é o formato antigo, de um só responsável. */
function getIdsDosResponsaveis(enc) {
  return (
    Array.isArray(enc.entidadeIds) ? enc.entidadeIds : [enc.entidadeId]
  ).filter(Boolean);
}

/** O encaminhamento com os responsáveis no formato atual. */
function comResponsaveis({ entidadeId, ...enc }) {
  return { ...enc, entidadeIds: getIdsDosResponsaveis({ ...enc, entidadeId }) };
}

/**
 * Nomes dos responsáveis pelo encaminhamento, na ordem da aba Atores, com a
 * pessoa, se houver.
 */
export function getNomesDosResponsaveis(demanda, enc) {
  const ids = getIdsDosResponsaveis(enc);
  const atores = demanda.atores || [];
  const nomes = atores
    .filter((ator) => ids.includes(ator.id))
    .map((ator) => getNomeDoAtor(ator, atores));
  ids
    .filter((id) => !atores.some((ator) => ator.id === id))
    .forEach(() => nomes.push("Ator não encontrado"));
  return `${nomes.join(", ") || "Ninguém designado"}${
    enc.pessoa ? ` (${enc.pessoa})` : ""
  }`;
}

/** Conteúdo da coluna "Prazo": o texto, a data-limite e o alerta. */
function montarPrazoHTML(enc) {
  const linhas = [];
  if (enc.prazo) linhas.push(escaparTexto(enc.prazo));
  const limite = getDataLimiteInfo(enc);
  if (limite) {
    linhas.push(`Até ${limite.data}`);
    if (limite.alerta)
      linhas.push(
        `<span style="font-size: 13px;"><span class="status-dot ${limite.statusClass}"></span><strong>${limite.alerta}</strong></span>`
      );
  }
  return linhas.join("<br>");
}

/**
 * Abre a janela de exclusão. O ator que saiu da demanda é marcado, para
 * preservar o histórico; só o que nenhum encaminhamento cita pode ser apagado.
 */
function handleDeleteAtor(atorId) {
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const ator = (demanda.atores || []).find((a) => a.id === atorId);
  if (!ator) return;
  const citados = getEncaminhamentosDoAtor(demanda, atorId);
  const pendentes = citados.filter((enc) => enc.status !== "cumprido").length;
  const hoje = new Date();
  const dataDeHoje = `${hoje.getFullYear()}-${String(
    hoje.getMonth() + 1
  ).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
  const explicacao =
    citados.length > 0
      ? `<p style="margin-bottom: 12px;">Este ator é citado em <strong>${citados.length}</strong> encaminhamento(s), dos quais <strong>${pendentes}</strong> pendente(s). Eles não serão alterados: confira se os pendentes devem passar a outro responsável.</p>`
      : `<p style="margin-bottom: 12px;">Nenhum encaminhamento cita este ator. Se o cadastro foi feito por engano, use "Apagar de vez".</p>`;
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content"><h3>Excluir Ator: ${escaparTexto(
    ator.nome
  )}</h3>${explicacao}<p style="margin-bottom: 12px;">"Marcar como excluído" registra que o ator saiu da demanda. Ele continua na lista e nos encaminhamentos antigos, com essa indicação.</p><div class="form-group"><label for="ator-exclusao-data">Data da exclusão</label><input type="date" id="ator-exclusao-data" value="${dataDeHoje}"></div><div class="form-group"><label for="ator-exclusao-motivo">Motivo (Opcional)</label><input type="text" id="ator-exclusao-motivo" placeholder="Ex.: Decisão judicial"></div><div id="error-message"></div><div class="form-buttons"><button data-action="marcar-ator-excluido" data-ator-id="${escaparTexto(atorId)}" class="btn-primary">Marcar como excluído</button>${
    citados.length > 0
      ? ""
      : `<button data-action="apagar-ator" data-ator-id="${escaparTexto(atorId)}" class="btn-secondary">Apagar de vez</button>`
  }<button data-janela="fechar" class="btn-secondary">Cancelar</button></div></div>`;
  exibirJanela(modalOverlay);
}

/** Altera um ator; "alterar" recebe o atual e devolve o novo. */
function trocarAtor(atorId, alterar, mensagem) {
  return gravar(
    (d) => {
      const atores = d.atores || [];
      if (!atores.some((ator) => ator.id === atorId))
        throw avisoDeExcluido("Este ator");
      return {
        atores: atores.map((ator) =>
          ator.id === atorId ? alterar(ator) : ator
        ),
      };
    },
    mensagem,
    "Ocorreu um erro. Nada foi alterado."
  );
}

function handleMarcarAtorExcluido(atorId) {
  const data = document.getElementById("ator-exclusao-data").value;
  const motivo = document.getElementById("ator-exclusao-motivo").value.trim();
  if (!data) {
    document.getElementById("error-message").textContent =
      "Informe a data da exclusão.";
    return;
  }
  trocarAtor(
    atorId,
    (ator) => ({ ...ator, exclusao: { data, motivo } }),
    "Ator marcado como excluído."
  );
}

function handleReincluirAtor(atorId) {
  if (
    !confirm(
      "Reincluir este ator na demanda? A data e o motivo da exclusão serão removidos."
    )
  )
    return;
  trocarAtor(
    atorId,
    ({ exclusao, ...semExclusao }) => semExclusao,
    "Ator reincluído."
  );
}

function handleApagarAtor(atorId) {
  if (!confirm("Apagar este ator de vez? Esta ação não pode ser desfeita."))
    return;
  gravar(
    (d) => {
      // Outra pessoa pode ter citado o ator depois que a janela foi aberta.
      if (getEncaminhamentosDoAtor(d, atorId).length > 0)
        throw new Aviso(
          "Este ator é citado em encaminhamentos e não pode ser apagado."
        );
      return { atores: (d.atores || []).filter((ator) => ator.id !== atorId) };
    },
    "Ator apagado.",
    "Ocorreu um erro. Nada foi alterado."
  );
}
async function handleMoveAtor(atorId, direction) {
  await gravar(
    (d) => {
      const atores = [...(d.atores || [])];
      const index = atores.findIndex((ator) => ator.id === atorId);
      if (index === -1) return null;
      // Pula os atores excluídos, que ficam no fim da tabela.
      const passo = direction === "up" ? -1 : 1;
      let vizinho = index + passo;
      while (atores[vizinho]?.exclusao) vizinho += passo;
      if (!atores[vizinho]) return null;
      [atores[index], atores[vizinho]] = [atores[vizinho], atores[index]];
      return { atores };
    },
    "",
    "Erro ao reordenar."
  );
}

function renderEixosUI(demanda) {
  const eixos = demanda.eixos || [];
  const container = document.getElementById("eixos-buttons-list");
  if (!container) return;

  if (
    eixos.length > 0 &&
    !eixos.find((e) => e.id === activeDemandaState.activeEixoId)
  ) {
    activeDemandaState.activeEixoId = eixos[0].id;
  } else if (eixos.length === 0) {
    activeDemandaState.activeEixoId = null;
  }

  container.innerHTML = eixos
    .map(
      (eixo) =>
        `<button class="eixo-button ${
          eixo.id === activeDemandaState.activeEixoId ? "active" : ""
        }" data-action="select-eixo" data-eixo-id="${escaparTexto(eixo.id)}">${
          escaparTexto(eixo.nome)
        }<span class="eixo-delete-btn" data-action="delete-eixo" data-eixo-id="${
          escaparTexto(eixo.id)
        }" data-eixo-nome="${escaparTexto(eixo.nome)}">×</span></button>`
    )
    .join("");

  const contentContainer = document.getElementById("eixo-content-area");
  if (!contentContainer) return;
  const activeEixo = eixos.find(
    (e) => e.id === activeDemandaState.activeEixoId
  );

  if (activeEixo) {
    let finalHTML = "";
    const isEditingEixos = activeDemandaState.isEditingEixos;

    const editButtonHTML = isEditingEixos
      ? `<button class="action-icon" data-action="edit-descricao-eixo" title="Editar Descrição"><svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button>`
      : "";

    const descricaoLimpa = (activeEixo.descricao || "").trim();
    const temDescricao = descricaoLimpa.length > 0;

    // ****** A CORREÇÃO ESTÁ AQUI ******
    // O texto foi movido para a mesma linha do `<div>` para remover a quebra de linha e os espaços fantasmas.
    finalHTML += `
      <div class="description-card eixo-description-card">
        <div class="description-header">
          <h3>Descrição do Eixo "${escaparTexto(activeEixo.nome)}"</h3>
          ${editButtonHTML}
        </div>
        <div class="description-content ${temDescricao ? "" : "empty"}">${
      temDescricao
        ? escaparTexto(descricaoLimpa)
        : isEditingEixos
        ? "Clique no lápis para adicionar uma descrição."
        : "Nenhuma descrição adicionada para este eixo."
    }</div>
      </div>`;

    if (!isEditingEixos) {
      const todosEncaminhamentos = (demanda.atosDeAudiencia || []).flatMap(
        (ato) =>
          (ato.encaminhamentos || []).map((enc) => ({ ...enc, atoOrigem: ato }))
      );
      const encaminhamentosDoEixo = todosEncaminhamentos.filter(
        (enc) => enc.eixoId === activeEixo.id
      );

      if (encaminhamentosDoEixo.length === 0) {
        finalHTML += `<div class="empty-list-message">Nenhum encaminhamento vinculado a este eixo.</div>`;
      } else {
        const isEditingEncaminhamentos =
          activeDemandaState.isEditingEncaminhamentos;
        const commentHeaderHTML = isEditingEncaminhamentos
          ? `<th class="comment-cell-header"></th>`
          : "";
        const headerActionsCell = isEditingEncaminhamentos
          ? `<th class="actions-cell">Ações</th>`
          : "";

        const tableRows = encaminhamentosDoEixo
          .map((enc) => {
            const dataAtoObj = getSafeDate(enc.atoOrigem.data);
            const dataFormatada = dataAtoObj
              ? dataAtoObj.toLocaleDateString("pt-BR")
              : "Data inválida";
            const origemTexto = `${
              enc.atoOrigem.tipo || "Ato"
            } de ${dataFormatada}`;
            const responsaveisDisplay = getNomesDosResponsaveis(demanda, enc);
            const comentarioHTML = enc.comentarioCumprimento
              ? `<div class="encaminhamento-comentario">${escaparTexto(enc.comentarioCumprimento).replace(
                  /\n/g,
                  "<br>"
                )}</div>`
              : "";
            const commentCellHTML = isEditingEncaminhamentos
              ? `<td class="comment-cell"><button class="action-icon icon-comment" title="Adicionar/Editar Comentário" data-action="add-comment-encaminhamento" data-ato-id="${escaparTexto(enc.atoOrigem.id)}" data-enc-id="${escaparTexto(enc.id)}"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H6l-2 2V4h16v12z"/></svg></button></td>`
              : "";
            const actionsCell = isEditingEncaminhamentos
              ? `<td class="actions-cell"><button class="action-icon icon-edit" title="Editar" data-action="edit-encaminhamento" data-ato-id="${escaparTexto(enc.atoOrigem.id)}" data-enc-id="${escaparTexto(enc.id)}"><svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button><button class="action-icon icon-delete" title="Excluir" data-action="delete-encaminhamento" data-ato-id="${escaparTexto(enc.atoOrigem.id)}" data-enc-id="${escaparTexto(enc.id)}"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button></td>`
              : "";
            return `<tr class="${
              enc.status === "cumprido" ? "encaminhamento-cumprido" : ""
            }">
                        <td style="width: 40px;"><input type="checkbox" class="status-checkbox" data-action="toggle-encaminhamento-status" data-ato-id="${
                          escaparTexto(enc.atoOrigem.id)
                        }" data-enc-id="${escaparTexto(enc.id)}" ${
              enc.status === "cumprido" ? "checked" : ""
            }></td>
                        ${commentCellHTML}
                        <td><strong>${escaparTexto(responsaveisDisplay)}</strong><br><span style="font-size:13px; color:#555;">${
              escaparTexto(enc.descricao)
            }</span>${comentarioHTML}</td>
                        <td>${montarPrazoHTML(enc)}</td>
                        <td>${escaparTexto(origemTexto)}</td>
                        ${actionsCell}
                      </tr>`;
          })
          .join("");

        finalHTML += `
            <div class="description-card">
              <div class="description-header"><h3>Encaminhamentos do Eixo "${escaparTexto(activeEixo.nome)}"</h3></div>
              <table class="encaminhamentos-table">
                <thead>
                  <tr>
                    <th style="width:40px;">Status</th>
                    ${commentHeaderHTML}
                    <th>Descrição</th>
                    <th>Prazo</th>
                    <th>Ato de Origem</th>
                    ${headerActionsCell}
                  </tr>
                </thead>
                <tbody>${tableRows}</tbody>
              </table>
            </div>`;
      }
    }

    contentContainer.innerHTML = finalHTML;
  } else {
    contentContainer.innerHTML = `<div class="empty-list-message">Selecione ou adicione um eixo.</div>`;
  }
}

function renderDescricaoModal(title, currentText, onSave) {
  prepararJanela({ descricao: currentText });
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content"><h3 id="modal-title">${escaparTexto(title)}</h3><div class="form-group"><textarea id="descricao-textarea" rows="10" style="width: 100%;">${escaparTexto(currentText)}</textarea></div><div id="error-message"></div><div class="form-buttons"><button id="save-descricao-btn" class="btn-primary">Salvar</button><button data-janela="fechar" class="btn-secondary">Cancelar</button></div></div>`;
  exibirJanela(modalOverlay);
  document
    .getElementById("save-descricao-btn")
    .addEventListener("click", () => {
      onSave(document.getElementById("descricao-textarea").value);
    });
}
async function handleSaveDescricaoGeral(newText) {
  await gravar(
    (d) => {
      conferirConflito(
        { descricao: d.descricaoGeral },
        { descricao: newText },
        { descricao: "Descrição" }
      );
      return { descricaoGeral: newText };
    },
    "Descrição salva!",
    "Erro."
  );
}
async function handleSaveDescricaoEixo(newText) {
  const eixoId = activeDemandaState.activeEixoId;
  await gravar(
    (d) => {
      const eixos = d.eixos || [];
      const atual = eixos.find((eixo) => eixo.id === eixoId);
      if (!atual) throw avisoDeExcluido("Este eixo");
      const novos = { descricao: newText };
      conferirConflito(atual, novos, { descricao: "Descrição" });
      return { eixos: incluirNaLista(eixos, { ...atual, ...novos }) };
    },
    "Descrição salva!",
    "Erro."
  );
}
function renderEixoModal() {
  prepararJanela();
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content"><h3>Adicionar Novo Eixo</h3><div class="form-group"><label for="eixo-name">Nome</label><input type="text" id="eixo-name" required></div><div id="error-message"></div><div class="form-buttons"><button data-action="save-eixo" class="btn-primary">Salvar</button><button data-janela="fechar" class="btn-secondary">Cancelar</button></div></div>`;
  exibirJanela(modalOverlay);
  document.getElementById("eixo-name").focus();
}
async function handleSaveEixo() {
  const nomeEixo = document.getElementById("eixo-name").value.trim();
  if (!nomeEixo) {
    document.getElementById("error-message").textContent =
      "O nome é obrigatório.";
    return;
  }
  const novoEixo = {
    id: janelaAtual.novoId,
    nome: nomeEixo,
    descricao: "",
    criadoEm: firebase.firestore.Timestamp.now(),
  };
  const gravou = await gravar(
    (d) => ({ eixos: incluirNaLista(d.eixos || [], novoEixo) }),
    "Eixo adicionado!",
    "Erro."
  );
  if (!gravou) return;
  activeDemandaState.activeEixoId = novoEixo.id;
  // Se a lista ainda não chegou com o eixo novo, a tela o abre quando ela chegar.
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  if (demanda?.eixos?.some((eixo) => eixo.id === novoEixo.id))
    renderActiveTabContent();
}
async function handleDeleteEixo(eixoId, eixoNome) {
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const atos = demanda.atosDeAudiencia || [];
  const citados = atos
    .flatMap((ato) => ato.encaminhamentos || [])
    .filter((enc) => enc.eixoId === eixoId).length;
  const aviso =
    citados > 0
      ? `\n\nFicarão sem eixo:\n${listarQuantidades([
          [citados, "encaminhamento", "encaminhamentos"],
        ])}\n\nEles não serão excluídos e continuarão na aba Encaminhamentos.`
      : "";
  if (!confirm(`Excluir o eixo "${eixoNome}"?${aviso}`)) return;
  await gravar(
    (d) => ({
      eixos: (d.eixos || []).filter((eixo) => eixo.id !== eixoId),
      atosDeAudiencia: (d.atosDeAudiencia || []).map((ato) => ({
        ...ato,
        encaminhamentos: (ato.encaminhamentos || []).map((enc) =>
          enc.eixoId === eixoId ? { ...enc, eixoId: null } : enc
        ),
      })),
    }),
    "Eixo excluído!",
    "Erro."
  );
}
function renderTimeline(eventos) {
  const container = document.getElementById("timeline-container");
  if (!container) return;

  const sortedEventos = (eventos || [])
    .map((evento) => ({ ...evento, dataObj: getSafeDate(evento.data) }))
    .sort((a, b) => (b.dataObj || 0) - (a.dataObj || 0));

  if (sortedEventos.length === 0) {
    container.innerHTML = `<p class="empty-list-message">Nenhum evento no histórico.</p>`;
    return;
  }
  container.innerHTML = sortedEventos
    .map((evento, index) => {
      const position = index % 2 === 0 ? "left" : "right";
      const dataFormatada = evento.dataObj
        ? evento.dataObj.toLocaleDateString("pt-BR", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
          })
        : "Data inválida";

      const vinculoHTML = evento.atoProcessualId
        ? `<button class="action-icon icon-link" title="Ir para o Ato Processual vinculado" data-action="navigate-to-ato" data-ato-id="${escaparTexto(evento.atoProcessualId)}"><svg viewBox="0 0 24 24"><path d="M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z"></path></svg></button>`
        : "";

      const anexoHTML = evento.anexoURL
        ? `<div class="timeline-event-footer"><a ${hrefDoAnexo(evento.anexoURL)} target="_blank" class="anexo-link" title="Abrir anexo: ${escaparTexto(evento.anexoNome)}"><svg viewBox="0 0 24 24"><path d="M16.5 6v11.5c0 2.21-1.79 4-4 4s-4-1.79-4-4V5c0-1.38 1.12-2.5 2.5-2.5s2.5 1.12 2.5 2.5v10.5c0 .55-.45 1-1 1s-1-.45-1-1V6H10v9.5c0 1.38 1.12 2.5 2.5 2.5s2.5-1.12 2.5-2.5V5c0-2.21-1.79-4-4-4S7 2.79 7 5v11.5c0 3.04 2.46 5.5 5.5 5.5s5.5-2.46 5.5-5.5V6h-1.5z"/></svg><span>${escaparTexto(evento.anexoNome)}</span></a></div>`
        : "";

      return `<div class="timeline-event timeline-${position}"><div class="timeline-event-content">
                  <div class="timeline-event-header">
                    <div class="timeline-title-container">
                      <h4>${escaparTexto(evento.titulo)}</h4>
                      ${vinculoHTML}
                    </div>
                    <span class="timeline-event-tipo">${escaparTexto(evento.tipo)}</span>
                  </div>
                  <div class="timeline-event-data">${dataFormatada}</div>
                  <p class="timeline-event-descricao">${escaparTexto(evento.descricao)}</p>
                  ${anexoHTML}
                  <div class="timeline-actions">
                    <button class="action-icon icon-edit" title="Editar Evento" data-action="edit-evento" data-evento-id="${escaparTexto(evento.id)}"><svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button>
                    <button class="action-icon icon-delete" title="Excluir Evento" data-action="delete-evento" data-evento-id="${escaparTexto(evento.id)}"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button>
                  </div>
                </div></div>`;
    })
    .join("");
}
function renderEventoModal(evento = null) {
  prepararJanela(evento);
  const isEditing = evento !== null;
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );

  const geraEncaminhamentos =
    isEditing && evento.atoProcessualId ? "checked" : "";

  const dataEventoObj = isEditing ? getSafeDate(evento.data) : null;
  const dataFormatada = dataEventoObj
    ? dataEventoObj.toISOString().split("T")[0]
    : "";

  const anexoDisplayHTML = evento?.anexoURL
    ? `<div class="current-anexo-display" id="current-anexo-display" data-conta-como-campo><span>${escaparTexto(evento.anexoNome)}</span><button class="action-icon icon-delete" data-action="remove-anexo" title="Remover anexo"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button></div>`
    : "";

  const fileUploadHTML = `
      <div class="form-group anexo-upload-container">
        <label>Anexar (Opcional)</label>
        <div class="file-upload-wrapper">
          <input type="file" id="evento-anexo-input" class="file-input-hidden">
          <label for="evento-anexo-input" class="btn-secondary btn-file-upload">Escolher arquivo</label>
          <span id="file-name-display" class="file-name-display">Nenhum arquivo selecionado</span>
        </div>
        ${anexoDisplayHTML}
      </div>`;

  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content modal-large"><h3>${
    isEditing ? "Editar" : "Adicionar"
  } Evento</h3><div class="form-group"><label for="evento-titulo">Título</label><input type="text" id="evento-titulo" class="form-input" value="${
    escaparTexto(evento?.titulo || "")
  }"></div><div style="display:flex;gap:16px;"><div class="form-group" style="flex-grow:1;"><label for="evento-data">Data</label><input type="date" id="evento-data" class="form-input" value="${dataFormatada}"></div><div class="form-group" style="flex-grow:1;"><label for="evento-tipo">Tipo</label><input type="text" class="form-input" id="evento-tipo" value="${
    escaparTexto(evento?.tipo || "")
  }" placeholder="Ex: Audiência, Decisão..."></div></div><div class="form-group"><label for="evento-descricao">Descrição</label><textarea id="evento-descricao" class="form-input" rows="5">${
    escaparTexto(evento?.descricao || "")
  }</textarea></div>
    
    <div class="form-group form-group-checkbox">
      <input type="checkbox" id="evento-gera-encaminhamentos" ${geraEncaminhamentos}>
      <label for="evento-gera-encaminhamentos">Este evento gera encaminhamentos</label>
    </div>
    
    ${fileUploadHTML}
    
    <div id="error-message"></div>
    <div class="form-buttons"><button data-action="save-evento" data-evento-id="${
      escaparTexto(evento?.id) || ""
    }" class="btn-primary">Salvar</button><button data-janela="fechar" class="btn-secondary">Cancelar</button></div></div>`;
  exibirJanela(modalOverlay);

  const fileInput = document.getElementById("evento-anexo-input");
  const fileNameDisplay = document.getElementById("file-name-display");
  if (fileInput && fileNameDisplay) {
    fileInput.addEventListener("change", () => {
      if (fileInput.files.length > 0) {
        fileNameDisplay.textContent = fileInput.files[0].name;
      } else {
        fileNameDisplay.textContent = "Nenhum arquivo selecionado";
      }
    });
  }
}
async function handleSaveEvento(eventoId = null) {
  const errorMsg = document.getElementById("error-message");
  errorMsg.textContent = "";
  const saveBtn = document.querySelector('[data-action="save-evento"]');
  saveBtn.disabled = true;
  saveBtn.textContent = "Salvando...";

  const titulo = document.getElementById("evento-titulo").value.trim();
  const dataInput = document.getElementById("evento-data").value;
  const tipo = document.getElementById("evento-tipo").value.trim();
  const descricao = document.getElementById("evento-descricao").value.trim();
  const geraEncaminhamentos = document.getElementById(
    "evento-gera-encaminhamentos"
  ).checked;

  if (!titulo || !dataInput || !tipo || !descricao) {
    errorMsg.textContent = "Título, Data, Tipo e Descrição são obrigatórios.";
    saveBtn.disabled = false;
    saveBtn.textContent = "Salvar";
    return;
  }

  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  if (!demanda) {
    errorMsg.textContent = "Demanda não encontrada. Recarregue a página.";
    saveBtn.disabled = false;
    saveBtn.textContent = "Salvar";
    return;
  }

  // O evento como estava ao abrir a janela; vazio, se for novo.
  const { base, novoId, novoAtoId } = janelaAtual;
  const idDoEvento = eventoId || novoId;
  const tinhaAtoVinculado = base.atoProcessualId;
  const encaminhamentosNaTela = getEncaminhamentosNaTela(tinhaAtoVinculado);

  const fileInput = document.getElementById("evento-anexo-input");
  const file = fileInput.files[0];
  const anexoDisplay = document.getElementById("current-anexo-display");
  const anexoFoiRemovido = base.anexoURL && !anexoDisplay;

  // Pergunta antes de mexer em qualquer arquivo.
  if (
    !geraEncaminhamentos &&
    tinhaAtoVinculado &&
    !confirm(
      "Desmarcar esta opção excluirá o Ato Processual correspondente e todos os seus encaminhamentos na outra aba. Deseja continuar?"
    )
  ) {
    document.getElementById("evento-gera-encaminhamentos").checked = true;
    saveBtn.disabled = false;
    saveBtn.textContent = "Salvar";
    return;
  }

  // O anexo antigo só é apagado depois de o evento ser gravado sem ele.
  let anexoURL = null;
  let anexoNome = null;
  let caminhoDoNovoAnexo = null;

  travarJanela(saveBtn, true);
  if (file) {
    try {
      // Endereço único: com o mesmo nome, o arquivo novo substituiria o antigo.
      const caminho = `demandas/${demanda.id}/eventos/${
        idDoEvento
      }/${Date.now()}-${file.name}`;
      const anexoRef = storage.ref(caminho);
      await anexoRef.put(file);
      caminhoDoNovoAnexo = caminho;
      anexoURL = await anexoRef.getDownloadURL();
      anexoNome = file.name;
    } catch (error) {
      console.error("Erro ao enviar o anexo do evento:", error);
      await apagarAnexoNaoUsado(caminhoDoNovoAnexo);
      errorMsg.textContent =
        mensagemDeFalha(error, "Não foi possível enviar o arquivo. Nada foi alterado. Tente novamente.");
      saveBtn.disabled = false;
      saveBtn.textContent = "Salvar";
      travarJanela(saveBtn, false);
      return;
    }
  }

  const novos = {
    titulo,
    data: firebase.firestore.Timestamp.fromDate(
      new Date(dataInput + "T00:00:00")
    ),
    tipo,
    descricao,
    // Só se o anexo foi mexido: outra pessoa pode tê-lo trocado.
    ...(file || anexoFoiRemovido ? { anexoURL, anexoNome } : {}),
  };
  let anexoSubstituido = null;

  const alterar = (d) => {
    const eventos = d.eventos || [];
    let atos = d.atosDeAudiencia || [];
    const atual = eventos.find((e) => e.id === idDoEvento);
    if (eventoId) {
      if (!atual) throw avisoDeExcluido("Este evento");
      conferirConflito(atual, novos, {
        titulo: "Título",
        data: ["Data", descreverData],
        tipo: "Tipo",
        descricao: "Descrição",
        anexoURL: ["Anexo", (_, evento) => evento.anexoNome],
      });
    }
    anexoSubstituido =
      "anexoURL" in novos && atual?.anexoURL !== anexoURL
        ? atual?.anexoURL || null
        : null;

    const evento = {
      anexoURL: null,
      anexoNome: null,
      atoProcessualId: null,
      ...atual,
      ...novos,
      id: idDoEvento,
    };
    // O vínculo só muda se a opção foi mudada nesta janela.
    if (geraEncaminhamentos && !tinhaAtoVinculado && !evento.atoProcessualId) {
      atos = [
        ...atos,
        {
          id: novoAtoId,
          tipo,
          processoNumero: "",
          data: novos.data,
          hora: "",
          descricao: "",
          encaminhamentos: [],
          historicoEventId: idDoEvento,
        },
      ];
      evento.atoProcessualId = novoAtoId;
    } else if (
      !geraEncaminhamentos &&
      tinhaAtoVinculado &&
      evento.atoProcessualId
    ) {
      exigirSemNovidades(atos, evento.atoProcessualId, encaminhamentosNaTela);
      atos = atos.filter((a) => a.id !== evento.atoProcessualId);
      evento.atoProcessualId = null;
    }
    return {
      eventos: incluirNaLista(eventos, evento),
      atosDeAudiencia: atos,
    };
  };

  let gravou = false;
  try {
    gravou = await alterarComPergunta(demanda.id, alterar);
    if (!gravou) await apagarAnexoNaoUsado(caminhoDoNovoAnexo);
  } catch (error) {
    // Sem resposta do banco, o evento pode ter sido gravado: o arquivo novo só
    // é apagado quando é certo que não foi.
    if (error instanceof Aviso || foiRecusado(error))
      await apagarAnexoNaoUsado(caminhoDoNovoAnexo);
    if (!(error instanceof Aviso))
      console.error("Erro ao salvar evento:", error);
    errorMsg.textContent = mensagemDaGravacao(
      error,
      "Ocorreu um erro ao salvar."
    );
  } finally {
    travarJanela(saveBtn, false);
    saveBtn.disabled = false;
    saveBtn.textContent = "Salvar";
  }
  if (!gravou) return;

  // Daqui em diante o evento está gravado: o anexo novo não pode ser apagado.
  showToast(`Evento ${eventoId ? "atualizado" : "salvo"}!`);
  errorMsg.closest(".modal-overlay")?.remove();

  if (anexoSubstituido) {
    try {
      await apagarArquivo(anexoSubstituido);
    } catch (error) {
      console.error("Erro ao apagar o anexo antigo do evento:", error);
      showToast(
        "O evento foi salvo, mas o arquivo antigo não pôde ser apagado do armazenamento.",
        "warning"
      );
    }
  }
}

/** Apaga o arquivo enviado que nenhum evento chegou a usar. */
async function apagarAnexoNaoUsado(caminho) {
  if (!caminho) return;
  try {
    await apagarArquivo(caminho);
  } catch (error) {
    console.error("Erro ao apagar o anexo não usado:", error);
  }
}
async function handleDeleteEvento(eventoId) {
  if (
    !confirm(
      "Excluir este evento? Se ele tiver encaminhamentos vinculados, eles também serão excluídos."
    )
  )
    return;

  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const eventoParaExcluir = (demanda.eventos || []).find(
    (e) => e.id === eventoId
  );

  if (!eventoParaExcluir) {
    showToast("Evento não encontrado.", "error");
    return;
  }

  const { demandaId } = activeDemandaState;
  const { anexoURL, atoProcessualId } = eventoParaExcluir;
  const encaminhamentosNaTela = getEncaminhamentosNaTela(atoProcessualId);
  const conferir = (d) => {
    const atual = (d.eventos || []).find((e) => e.id === eventoId);
    if (!atual) return null;
    if (
      (atual.anexoURL || null) !== (anexoURL || null) ||
      (atual.atoProcessualId || null) !== (atoProcessualId || null)
    )
      throw new Aviso(
        "Outra pessoa acabou de alterar este evento. Ele não foi excluído. Confira-o antes de tentar de novo."
      );
    exigirSemNovidades(
      d.atosDeAudiencia || [],
      atoProcessualId,
      encaminhamentosNaTela
    );
    return atual;
  };

  try {
    // Confere no banco antes de apagar o arquivo, que não tem volta.
    await alterarDemanda(demandaId, (d) => {
      conferir(d);
      return null;
    });
  } catch (error) {
    console.error("Erro ao conferir o evento:", error);
    showToast(mensagemDaGravacao(error, "Erro ao excluir o evento."), "error");
    return;
  }

  if (anexoURL) {
    try {
      await apagarArquivo(anexoURL);
    } catch (error) {
      console.error("Erro ao excluir o anexo do evento:", error);
      showToast(
        mensagemDeFalha(error, "Não foi possível excluir o anexo. O evento não foi excluído. Verifique a internet e tente de novo."),
        "error"
      );
      return;
    }
  }

  await gravar(
    (d) =>
      conferir(d) && {
        eventos: d.eventos.filter((e) => e.id !== eventoId),
        atosDeAudiencia: (d.atosDeAudiencia || []).filter(
          (a) => !atoProcessualId || a.id !== atoProcessualId
        ),
      },
    "Evento excluído com sucesso.",
    "Erro ao excluir o evento.",
    demandaId
  );
}

function renderAtosTimeline(atos) {
  const container = document.getElementById("atos-timeline-container");
  if (!container) return;

  const sortedAtos = (atos || [])
    .map((ato) => ({ ...ato, dataObj: getSafeDate(ato.data) }))
    .sort((a, b) => (b.dataObj || 0) - (a.dataObj || 0));

  if (sortedAtos.length === 0) {
    container.innerHTML = `<p class="empty-list-message">Nenhum ato processual cadastrado.</p>`;
    return;
  }
  const isEditing = activeDemandaState.isEditingEncaminhamentos;
  container.innerHTML = sortedAtos
    .map((ato, index) => {
      const position = index % 2 === 0 ? "left" : "right";
      const dataFormatada = ato.dataObj
        ? ato.dataObj.toLocaleDateString("pt-BR")
        : "Data inválida";

      return `<div class="timeline-event timeline-${position}"><div id="${
        escaparTexto(ato.id)
      }" class="timeline-event-content ${
        isEditing ? "edit-mode" : ""
      }"><div class="audiencia-card-header"><h4>${
        escaparTexto(ato.tipo) || "Ato Processual"
      }</h4><div class="timeline-actions"><button class="action-icon icon-edit" title="Editar Ato" data-action="edit-ato" data-ato-id="${
        escaparTexto(ato.id)
      }"><svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button><button class="action-icon icon-delete" title="Excluir Ato" data-action="delete-ato" data-ato-id="${
        escaparTexto(ato.id)
      }"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button></div></div><div class="audiencia-card-info"><span><strong>Processo:</strong> ${
        escaparTexto(ato.processoNumero)
      }</span><span><strong>Data:</strong> ${dataFormatada}</span><span><strong>Hora:</strong> ${
        escaparTexto(ato.hora)
      }</span></div><div class="encaminhamentos-header"><h5>Encaminhamentos</h5><button class="action-icon" data-action="add-encaminhamento" data-ato-id="${
        escaparTexto(ato.id)
      }" title="Adicionar Encaminhamento"><svg viewBox="0 0 24 24" fill="#4CAF50"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg></button></div><div id="encaminhamentos-list-${
        escaparTexto(ato.id)
      }"></div></div></div>`;
    })
    .join("");
  sortedAtos.forEach((ato) =>
    renderEncaminhamentosList(ato.id, ato.encaminhamentos || [])
  );
}

function renderEncaminhamentosList(atoId, encaminhamentos) {
  const container = document.getElementById(`encaminhamentos-list-${atoId}`);
  if (!container) return;
  if (encaminhamentos.length === 0) {
    container.innerHTML = `<p style="font-size:14px; text-align:center; padding:10px;">Nenhum encaminhamento.</p>`;
    return;
  }
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const isEditing = activeDemandaState.isEditingEncaminhamentos;

  // CORREÇÃO: Cria as colunas de cabeçalho condicionalmente
  const commentHeaderHTML = isEditing
    ? `<th class="comment-cell-header"></th>`
    : "";
  const headerActionsCell = isEditing
    ? `<th class="actions-cell">Ações</th>`
    : "";

  const tableRows = encaminhamentos
    .map((enc) => {
      const responsaveisDisplay = getNomesDosResponsaveis(demanda, enc);

      // CORREÇÃO: Cria a célula de comentário condicionalmente
      const commentCellHTML = isEditing
        ? `<td class="comment-cell">
                <button class="action-icon icon-comment" title="Adicionar/Editar Comentário" data-action="add-comment-encaminhamento" data-ato-id="${escaparTexto(atoId)}" data-enc-id="${escaparTexto(enc.id)}">
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H6l-2 2V4h16v12z"/></svg>
                </button>
            </td>`
        : "";

      const actionsCell = isEditing
        ? `<td class="actions-cell">
                    <button class="action-icon icon-edit" title="Editar" data-action="edit-encaminhamento" data-ato-id="${escaparTexto(atoId)}" data-enc-id="${escaparTexto(enc.id)}"><svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button>
                    <button class="action-icon icon-delete" title="Excluir" data-action="delete-encaminhamento" data-ato-id="${escaparTexto(atoId)}" data-enc-id="${escaparTexto(enc.id)}"><svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button>
                  </td>`
        : "";

      const comentarioHTML = enc.comentarioCumprimento
        ? `<div class="encaminhamento-comentario">${escaparTexto(enc.comentarioCumprimento).replace(
            /\n/g,
            "<br>"
          )}</div>`
        : "";

      return `<tr class="${
        enc.status === "cumprido" ? "encaminhamento-cumprido" : ""
      }">
                      <td style="width: 40px;"><input type="checkbox" class="status-checkbox" data-action="toggle-encaminhamento-status" data-ato-id="${escaparTexto(atoId)}" data-enc-id="${
        escaparTexto(enc.id)
      }" ${enc.status === "cumprido" ? "checked" : ""}></td>
                      ${commentCellHTML}
                      <td><strong>${escaparTexto(responsaveisDisplay)}</strong><br><span style="font-size:13px; color:#555;">${
        escaparTexto(enc.descricao)
      }</span>${comentarioHTML}</td>
                      <td>${montarPrazoHTML(enc)}</td>
                      ${actionsCell}
                    </tr>`;
    })
    .join("");

  container.innerHTML = `<table class="encaminhamentos-table">
                            <thead>
                              <tr>
                                <th style="width:40px;">Status</th>
                                ${commentHeaderHTML}
                                <th>Descrição</th>
                                <th>Prazo</th>
                                ${headerActionsCell}
                              </tr>
                            </thead>
                            <tbody>${tableRows}</tbody>
                          </table>`;
}

function renderAtoModal(ato = null) {
  prepararJanela(ato);
  const isEditing = ato !== null;
  const dataAtoObj = isEditing ? getSafeDate(ato.data) : null;
  const dataFormatada = dataAtoObj
    ? dataAtoObj.toISOString().split("T")[0]
    : "";

  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content modal-large"><h3>${
    isEditing ? "Editar" : "Adicionar"
  } Ato Processual</h3>
      <div style="display:flex;gap:16px;">
          <div class="form-group" style="flex:2;">
              <label for="ato-tipo">Tipo de Ato</label>
              <input type="text" id="ato-tipo" value="${
                escaparTexto(ato?.tipo || "")
              }" placeholder="Ex: Audiência, Reunião, Decisão">
          </div>
          <div class="form-group" style="flex:3;">
              <label for="ato-processo">Nº do Processo</label>
              <input type="text" id="ato-processo" value="${
                escaparTexto(ato?.processoNumero || "")
              }">
          </div>
      </div>
      <div style="display:flex;gap:16px;">
          <div class="form-group" style="flex:1;">
              <label for="ato-data">Data</label>
              <input type="date" id="ato-data" value="${dataFormatada}">
          </div>
          <div class="form-group" style="flex:1;">
              <label for="ato-hora">Hora</label>
              <input type="time" id="ato-hora" value="${escaparTexto(ato?.hora) || ""}">
          </div>
      </div>
      <div class="form-group">
          <label for="ato-descricao">Descrição (Opcional)</label>
          <textarea id="ato-descricao" rows="3">${
            escaparTexto(ato?.descricao || "")
          }</textarea>
      </div>
      <div id="error-message"></div>
      <div class="form-buttons">
          <button data-action="save-ato" data-ato-id="${
            escaparTexto(ato?.id) || ""
          }" class="btn-primary">Salvar</button>
          <button data-janela="fechar" class="btn-secondary">Cancelar</button>
      </div>
    </div>`;
  exibirJanela(modalOverlay);

  const processoInput = document.getElementById("ato-processo");
  if (processoInput) {
    processoInput.addEventListener("input", (e) => {
      maskProcesso(e.target);
    });
  }
}

async function handleSaveAto(atoId = null) {
  const tipo = document.getElementById("ato-tipo").value.trim();
  const processoNumero = document.getElementById("ato-processo").value.trim();
  const dataInput = document.getElementById("ato-data").value;
  const hora = document.getElementById("ato-hora").value.trim();
  const descricao = document.getElementById("ato-descricao").value.trim();
  if (!tipo || !processoNumero || !dataInput || !hora) {
    document.getElementById("error-message").textContent =
      "Tipo, Processo, Data e Hora são obrigatórios.";
    return;
  }
  const data = firebase.firestore.Timestamp.fromDate(
    new Date(dataInput + "T00:00:00")
  );
  const novos = { tipo, processoNumero, data, hora, descricao };
  await gravar(
    (d) => {
      const atos = d.atosDeAudiencia || [];
      if (!atoId)
        return {
          atosDeAudiencia: incluirNaLista(atos, {
            id: janelaAtual.novoId,
            ...novos,
            encaminhamentos: [],
          }),
        };
      const atual = atos.find((a) => a.id === atoId);
      if (!atual) throw avisoDeExcluido("Este ato");
      conferirConflito(atual, novos, {
        tipo: "Tipo",
        processoNumero: "Processo",
        data: ["Data", descreverData],
        hora: "Hora",
        descricao: "Descrição",
      });
      return { atosDeAudiencia: incluirNaLista(atos, { ...atual, ...novos }) };
    },
    `Ato ${atoId ? "atualizado" : "salvo"}!`,
    "Erro ao salvar."
  );
}

async function handleDeleteAto(atoId) {
  const encaminhamentosNaTela = getEncaminhamentosNaTela(atoId);
  if (!confirm("Excluir este ato e todos os seus encaminhamentos?")) return;
  await gravar(
    (d) => {
      const atos = d.atosDeAudiencia || [];
      exigirSemNovidades(atos, atoId, encaminhamentosNaTela);
      return { atosDeAudiencia: atos.filter((a) => a.id !== atoId) };
    },
    "Ato excluído!",
    "Erro."
  );
}

function renderEncaminhamentoModal(atoId, encaminhamento = null) {
  const isEditing = encaminhamento !== null;
  prepararJanela(isEditing ? comResponsaveis(encaminhamento) : null);
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );

  const selectedIds = isEditing ? getIdsDosResponsaveis(encaminhamento) : [];
  // O ator excluído só aparece se já for responsável por este encaminhamento.
  const todosAtores = demanda.atores || [];
  const atoresOptions = todosAtores
    .filter((ator) => !ator.exclusao || selectedIds.includes(ator.id))
    .map((ator) => {
      const isSelected = selectedIds.includes(ator.id);
      return `<option value="${escaparTexto(ator.id)}" ${isSelected ? "selected" : ""}>${
        escaparTexto(getNomeDoAtor(ator, todosAtores))
      }</option>`;
    })
    .join("");

  let eixosDropdownHTML = "";
  const eixosDaDemanda = demanda.eixos || [];
  if (eixosDaDemanda.length > 0) {
    const eixosOptions = eixosDaDemanda
      .map((eixo) => {
        const isSelected = isEditing && encaminhamento.eixoId === eixo.id;
        return `<option value="${escaparTexto(eixo.id)}" ${isSelected ? "selected" : ""}>${
          escaparTexto(eixo.nome)
        }</option>`;
      })
      .join("");

    eixosDropdownHTML = `
        <div class="form-group">
          <label for="enc-eixo">Eixo (Opcional)</label>
          <select id="enc-eixo" class="form-input">
            <option value="">-- Nenhum --</option>
            ${eixosOptions}
          </select>
        </div>`;
  }

  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `<div class="modal-content"><h3>${
    isEditing ? "Editar" : "Adicionar"
  } Encaminhamento</h3>
    <div class="form-group"><label for="enc-entidade">Entidade(s) Responsável(is) (segure Ctrl/Cmd para selecionar várias)</label><select id="enc-entidade" multiple class="form-input">
    ${atoresOptions}
    </select></div>
    <div class="form-group"><label for="enc-pessoa">Pessoa (Opcional)</label><input type="text" id="enc-pessoa" class="form-input" value="${
      escaparTexto(encaminhamento?.pessoa || "")
    }"></div>
    <div class="form-group"><label for="enc-prazo">Prazo</label><input type="text" id="enc-prazo" class="form-input" value="${
      escaparTexto(encaminhamento?.prazo || "")
    }" placeholder="Ex.: 30 dias após a intimação"></div>
    <div class="form-group"><label for="enc-data-limite">Data-limite</label><input type="date" id="enc-data-limite" class="form-input" value="${
      escaparTexto(encaminhamento?.dataLimite || "")
    }"></div>
    <p style="margin-bottom: 16px; font-size: 14px; color: #555;">Preencha o prazo, a data-limite ou ambos. Só a data-limite gera alerta de vencimento.</p>
    <div class="form-group"><label for="enc-descricao">Descrição</label><textarea id="enc-descricao" class="form-input" rows="4">${
      escaparTexto(encaminhamento?.descricao || "")
    }</textarea></div>
    
    ${eixosDropdownHTML}
  
    <div id="error-message"></div>
    <div class="form-buttons">
      <button data-action="save-encaminhamento" data-ato-id="${escaparTexto(atoId)}" data-enc-id="${
    escaparTexto(encaminhamento?.id) || ""
  }" class="btn-primary">Salvar</button>
      <button data-janela="fechar" class="btn-secondary">Cancelar</button>
    </div></div>`;
  exibirJanela(modalOverlay);
}

async function handleSaveEncaminhamento(atoId, encId = null) {
  const selectedOptions =
    document.getElementById("enc-entidade").selectedOptions;
  const entidadeIds = Array.from(selectedOptions).map((option) => option.value);
  const pessoa = document.getElementById("enc-pessoa").value.trim();
  const prazo = document.getElementById("enc-prazo").value.trim();
  const campoDataLimite = document.getElementById("enc-data-limite");
  const dataLimite = campoDataLimite.value || null;
  const descricao = document.getElementById("enc-descricao").value.trim();

  const eixoSelect = document.getElementById("enc-eixo");
  const eixoId = eixoSelect ? eixoSelect.value : null;

  // Data digitada pela metade, que o navegador lê como vazia.
  if (campoDataLimite.validity.badInput) {
    document.getElementById("error-message").textContent =
      "Data-limite inválida.";
    return;
  }
  if (entidadeIds.length === 0 || (!prazo && !dataLimite) || !descricao) {
    document.getElementById("error-message").textContent =
      "Selecione ao menos uma Entidade, e preencha a Descrição e o Prazo ou a Data-limite.";
    return;
  }

  const novos = {
    entidadeIds,
    pessoa,
    prazo,
    dataLimite,
    descricao,
    eixoId: eixoId || null,
  };
  await gravar(
    (d) => {
      const atos = d.atosDeAudiencia || [];
      const ato = atos.find((a) => a.id === atoId);
      if (!ato) throw avisoDeExcluido("O ato deste encaminhamento");
      const { base } = janelaAtual;
      const responsaveisValidos = entidadeIds.every((id) => {
        const ator = (d.atores || []).find((outro) => outro.id === id);
        return ator && (!ator.exclusao || base.entidadeIds?.includes(id));
      });
      if (!responsaveisValidos)
        throw new Aviso(
          "Um dos responsáveis escolhidos foi excluído da demanda por outra pessoa. Nada foi gravado. Escolha outro."
        );
      if (eixoId && !(d.eixos || []).some((eixo) => eixo.id === eixoId))
        throw new Aviso(
          "O eixo escolhido foi excluído por outra pessoa. Nada foi gravado. Escolha outro."
        );
      if (encId)
        return trocarEncaminhamento(d, atoId, encId, (enc) => {
          const atual = comResponsaveis(enc);
          conferirConflito(atual, novos, {
            entidadeIds: [
              "Responsáveis",
              (ids) => getNomesDosResponsaveis(d, { entidadeIds: ids }),
            ],
            pessoa: "Pessoa",
            prazo: "Prazo",
            dataLimite: [
              "Data-limite",
              (data) => data?.split("-").reverse().join("/"),
            ],
            descricao: "Descrição",
            eixoId: [
              "Eixo",
              (id) => (d.eixos || []).find((eixo) => eixo.id === id)?.nome,
            ],
          });
          return { ...atual, ...novos };
        });
      const encaminhamentos = incluirNaLista(ato.encaminhamentos || [], {
        id: janelaAtual.novoId,
        ...novos,
        status: "pendente",
        comentarioCumprimento: "",
      });
      return {
        atosDeAudiencia: atos.map((outro) =>
          outro.id === atoId ? { ...outro, encaminhamentos } : outro
        ),
      };
    },
    `Encaminhamento ${encId ? "atualizado" : "salvo"}!`,
    "Erro ao salvar."
  );
}

async function handleDeleteEncaminhamento(atoId, encId) {
  if (!confirm("Excluir este encaminhamento?")) return;
  await gravar(
    (d) => ({
      atosDeAudiencia: (d.atosDeAudiencia || []).map((ato) =>
        ato.id === atoId
          ? {
              ...ato,
              encaminhamentos: (ato.encaminhamentos || []).filter(
                (enc) => enc.id !== encId
              ),
            }
          : ato
      ),
    }),
    "Encaminhamento excluído!",
    "Erro."
  );
}

async function handleToggleEncaminhamentoStatus(atoId, encId) {
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const naTela = (demanda.atosDeAudiencia || [])
    .find((a) => a.id === atoId)
    ?.encaminhamentos?.find((enc) => enc.id === encId);
  if (!naTela) return;
  // A situação escolhida, e não o inverso da que estiver no banco: dois cliques
  // ao mesmo tempo se anulariam.
  const status = naTela.status === "pendente" ? "cumprido" : "pendente";
  await gravar(
    (d) => trocarEncaminhamento(d, atoId, encId, (enc) => ({ ...enc, status })),
    "",
    "Erro ao atualizar status."
  );
}

// ==================================================================
// NOVAS FUNÇÕES PARA COMENTÁRIOS
// ==================================================================
function renderComentarioModal(atoId, encId) {
  const demanda = demandasCache.find(
    (d) => d.id === activeDemandaState.demandaId
  );
  const ato = demanda.atosDeAudiencia.find((a) => a.id === atoId);
  const encaminhamento = ato.encaminhamentos.find((e) => e.id === encId);
  const currentComment = encaminhamento.comentarioCumprimento || "";
  prepararJanela(encaminhamento);

  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `
        <div class="modal-content">
          <h3>Comentário sobre o Cumprimento</h3>
          <div class="form-group">
            <label for="comentario-textarea">Adicione informações sobre o cumprimento desta diligência:</label>
            <textarea id="comentario-textarea" class="form-input" rows="6">${escaparTexto(currentComment)}</textarea>
          </div>
          <div id="error-message"></div>
          <div class="form-buttons">
            <button data-action="save-comment-encaminhamento" data-ato-id="${escaparTexto(atoId)}" data-enc-id="${escaparTexto(encId)}" class="btn-primary">Salvar</button>
            <button data-janela="fechar" class="btn-secondary">Cancelar</button>
          </div>
        </div>
      `;
  exibirJanela(modalOverlay);
  document.getElementById("comentario-textarea").focus();
}

async function handleSaveComentario(atoId, encId) {
  const comentario = document
    .getElementById("comentario-textarea")
    .value.trim();
  const novos = { comentarioCumprimento: comentario };
  await gravar(
    (d) =>
      trocarEncaminhamento(d, atoId, encId, (enc) => {
        conferirConflito(enc, novos, { comentarioCumprimento: "Comentário" });
        return { ...enc, ...novos };
      }),
    "Comentário salvo com sucesso!",
    "Erro ao salvar o comentário."
  );
}

// ==================================================================
// HANDLER DE AÇÕES GERAL (ATUALIZADO)
// ==================================================================
function handlePageActions(event) {
  const target = event.target.closest("[data-action]");
  if (!target) return;

  const action = target.dataset.action;

  if (
    action !== "view-details" &&
    action !== "navigate-to-ato"
  ) {
    event.preventDefault();
  }

  const stopPropagationActions = [
    "delete-demanda",
    "delete-eixo",
    "delete-ator",
    "move-ator",
    "edit-ator",
    "save-ator",
    "delete-ator",
    "marcar-ator-excluido",
    "reincluir-ator",
    "apagar-ator",
    "edit-evento",
    "save-evento",
    "delete-evento",
    "remove-anexo",
    "edit-ato",
    "save-ato",
    "delete-ato",
    "add-encaminhamento",
    "edit-encaminhamento",
    "save-encaminhamento",
    "delete-encaminhamento",
    "toggle-encaminhamento-status",
    "add-comment-encaminhamento",
    "save-comment-encaminhamento",
  ];

  if (stopPropagationActions.includes(action)) {
    event.stopPropagation();
  }

  switch (action) {
    case "select-tab":
      activeDemandaState.activeTab = target.dataset.tabId;
      renderDemandaEstruturalDetailPage(
        activeDemandaState.demandaId,
        activeDemandaState.devedorId
      );
      break;
    case "add-demanda-modal":
      renderCadastroModal();
      break;
    case "save-demanda":
      handleSaveDemanda();
      break;
    case "delete-demanda":
      handleDeleteDemanda(target.dataset.id);
      break;
    case "toggle-edit-demandas":
      activeDemandaState.isEditingDemandas =
        !activeDemandaState.isEditingDemandas;
      renderDemandasList();
      break;
    case "view-details":
      navigateTo("demandaEstruturalDetail", {
        id: target.dataset.id,
        devedorId: target.dataset.devedorId,
      });
      break;
    case "add-eixo":
      renderEixoModal();
      break;
    case "save-eixo":
      handleSaveEixo();
      break;
    case "toggle-edit-eixos":
      activeDemandaState.isEditingEixos = !activeDemandaState.isEditingEixos;
      renderActiveTabContent();
      break;
    case "select-eixo":
      if (activeDemandaState.isEditingEixos) return;
      activeDemandaState.activeEixoId = target.dataset.eixoId;
      renderActiveTabContent();
      break;
    case "delete-eixo":
      handleDeleteEixo(target.dataset.eixoId, target.dataset.eixoNome);
      break;
    case "edit-descricao-geral": {
      const d = demandasCache.find(
        (d) => d.id === activeDemandaState.demandaId
      );
      renderDescricaoModal(
        "Editar Descrição Geral",
        d.descricaoGeral || "",
        handleSaveDescricaoGeral
      );
      break;
    }
    case "edit-descricao-eixo": {
      const d = demandasCache.find(
        (d) => d.id === activeDemandaState.demandaId
      );
      const e = d.eixos.find((e) => e.id === activeDemandaState.activeEixoId);
      renderDescricaoModal(
        "Editar Descrição do Eixo",
        e.descricao || "",
        handleSaveDescricaoEixo
      );
      break;
    }
    case "add-ator":
      renderAtorModal();
      break;
    case "edit-ator": {
      const d = demandasCache.find(
        (d) => d.id === activeDemandaState.demandaId
      );
      const a = d.atores.find((a) => a.id === target.dataset.atorId);
      renderAtorModal(a);
      break;
    }
    case "save-ator":
      handleSaveAtor(target.dataset.atorId);
      break;
    case "delete-ator":
      handleDeleteAtor(target.dataset.atorId);
      break;
    case "marcar-ator-excluido":
      handleMarcarAtorExcluido(target.dataset.atorId);
      break;
    case "reincluir-ator":
      handleReincluirAtor(target.dataset.atorId);
      break;
    case "apagar-ator":
      handleApagarAtor(target.dataset.atorId);
      break;
    case "move-ator":
      handleMoveAtor(target.dataset.atorId, target.dataset.direction);
      break;
    case "toggle-edit-atores":
      activeDemandaState.isEditingAtores = !activeDemandaState.isEditingAtores;
      renderActiveTabContent();
      break;
    case "add-evento":
      renderEventoModal();
      break;
    case "edit-evento": {
      const d = demandasCache.find(
        (d) => d.id === activeDemandaState.demandaId
      );
      const e = d.eventos.find((e) => e.id === target.dataset.eventoId);
      renderEventoModal(e);
      break;
    }
    case "save-evento":
      handleSaveEvento(target.dataset.eventoId);
      break;
    case "delete-evento":
      handleDeleteEvento(target.dataset.eventoId);
      break;
    case "toggle-edit-eventos":
      activeDemandaState.isEditingEventos =
        !activeDemandaState.isEditingEventos;
      renderActiveTabContent();
      break;
    case "remove-anexo": {
      const anexoDisplay = document.getElementById("current-anexo-display");
      if (anexoDisplay) anexoDisplay.remove();
      break;
    }
    case "toggle-edit-encaminhamentos":
      activeDemandaState.isEditingEncaminhamentos =
        !activeDemandaState.isEditingEncaminhamentos;
      renderActiveTabContent();
      break;
    case "navigate-to-ato": {
      const atoId = target.dataset.atoId;
      activeDemandaState.activeTab = "encaminhamentos";
      renderDemandaEstruturalDetailPage(
        activeDemandaState.demandaId,
        activeDemandaState.devedorId
      );

      setTimeout(() => {
        const card = document.getElementById(atoId);
        if (card) {
          card.scrollIntoView({ behavior: "smooth", block: "center" });
          card.classList.add("highlight");
          setTimeout(() => card.classList.remove("highlight"), 2000);
        }
      }, 100);
      break;
    }
    case "add-ato":
      renderAtoModal();
      break;
    case "save-ato":
      handleSaveAto(target.dataset.atoId);
      break;
    case "edit-ato": {
      const d = demandasCache.find(
        (d) => d.id === activeDemandaState.demandaId
      );
      const a = d.atosDeAudiencia.find((a) => a.id === target.dataset.atoId);
      renderAtoModal(a);
      break;
    }
    case "delete-ato":
      handleDeleteAto(target.dataset.atoId);
      break;
    case "add-encaminhamento":
      renderEncaminhamentoModal(target.dataset.atoId);
      break;
    case "edit-encaminhamento": {
      const d = demandasCache.find(
        (d) => d.id === activeDemandaState.demandaId
      );
      const a = d.atosDeAudiencia.find((a) => a.id === target.dataset.atoId);
      const e = a.encaminhamentos.find(
        (enc) => enc.id === target.dataset.encId
      );
      renderEncaminhamentoModal(target.dataset.atoId, e);
      break;
    }
    case "save-encaminhamento":
      handleSaveEncaminhamento(target.dataset.atoId, target.dataset.encId);
      break;
    case "delete-encaminhamento":
      handleDeleteEncaminhamento(target.dataset.atoId, target.dataset.encId);
      break;
    case "toggle-encaminhamento-status":
      handleToggleEncaminhamentoStatus(
        target.dataset.atoId,
        target.dataset.encId
      );
      break;

    case "add-comment-encaminhamento": {
      renderComentarioModal(target.dataset.atoId, target.dataset.encId);
      break;
    }
    case "save-comment-encaminhamento": {
      handleSaveComentario(target.dataset.atoId, target.dataset.encId);
      break;
    }
  }
}
