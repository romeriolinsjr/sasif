// ==================================================================
// Módulo: tarefas.js
// Responsabilidade: Lógica da página "Tarefas do Mês".
// ==================================================================

import { mensagemDeFalha, tratarFalhaDeLeitura } from "./acesso.js";
import { db, auth } from "./firebase.js";
import { contentArea, pageTitle, showToast, exibirJanela } from "./ui.js";
import * as state from "./state.js";
import {
  formatProcessoForDisplay,
  maskProcesso,
  getSafeDate,
  escaparTexto,
  tarefaValeNoMes,
  getChaveDoMes,
  getDataDaRecorrente,
} from "./utils.js";

/**
 * Função central para lidar com cliques na página de tarefas.
 * Usa delegação de eventos para ser mais robusto.
 * @param {Event} event - O objeto do evento de clique.
 */
function handleTarefasPageClick(event) {
  const target = event.target.closest("button, [data-action]");
  if (!target) return;

  // Ações de navegação de mês
  if (target.id === "prev-month-btn") {
    const currentDate = state.currentTasksPageDate;
    const mesAnterior = new Date(
      currentDate.getFullYear(),
      currentDate.getMonth() - 1,
      1
    );
    renderDiligenciasPage(mesAnterior);
    return;
  }

  if (target.id === "next-month-btn") {
    const currentDate = state.currentTasksPageDate;
    const mesSeguinte = new Date(
      currentDate.getFullYear(),
      currentDate.getMonth() + 1,
      1
    );
    renderDiligenciasPage(mesSeguinte);
    return;
  }

  if (target.id === "add-diligencia-btn") {
    renderDiligenciaFormModal();
    return;
  }

  // Ações da tabela de tarefas (que já usava delegação)
  const action = target.dataset.action;
  if (action && target.closest("#diligencias-list-container")) {
    event.preventDefault();
    handleDiligenciaAction(target);
  }
}

/**
 * Renderiza a estrutura principal da página de Tarefas do Mês.
 * @param {Date} date - A data (mês e ano) a ser exibida.
 */
export function renderDiligenciasPage(date = new Date()) {
  state.setCurrentTasksPageDate(date); // Atualiza a data global

  const mesAtual = date.toLocaleString("pt-BR", {
    month: "long",
    year: "numeric",
  });
  pageTitle.textContent = "Controle de Tarefas";
  document.title = `SASIF | Tarefas do Mês - ${mesAtual}`;

  const mesSeguinte = new Date(date.getFullYear(), date.getMonth() + 1, 1);
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const dataLimite = new Date(hoje.getFullYear() + 2, hoje.getMonth(), 1);
  const desabilitarProximo = mesSeguinte >= dataLimite;

  contentArea.innerHTML = `
        <div class="dashboard-actions"> <button id="add-diligencia-btn" class="btn-primary">Adicionar Tarefa</button> </div>
        <div class="tasks-month-header">
            <button id="prev-month-btn" title="Mês Anterior">◀</button>
            <div class="month-title">${
              mesAtual.charAt(0).toUpperCase() + mesAtual.slice(1)
            }</div>
            <button id="next-month-btn" title="Mês Seguinte" ${
              desabilitarProximo ? "disabled" : ""
            }>▶</button>
        </div>
        <div id="diligencias-list-container">
            <p class="empty-list-message">Carregando tarefas...</p>
        </div>
    `;

  // REMOVEMOS os addEventListeners individuais daqui

  // Anexa o listener principal e centralizado APENAS UMA VEZ
  contentArea.removeEventListener("click", handleTarefasPageClick);
  contentArea.addEventListener("click", handleTarefasPageClick);

  setupDiligenciasListener(date);
}

// ... (O restante do arquivo permanece exatamente o mesmo)
// ... (Copie e cole o resto do seu arquivo original a partir daqui)

/**
 * Renderiza o modal para adicionar ou editar uma tarefa.
 * @param {object|null} diligencia - O objeto da tarefa para edição, ou null para criação.
 */
function renderDiligenciaFormModal(diligencia = null) {
  const isEditing = diligencia !== null;
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";

  let dataAlvoFormatada = "";
  if (isEditing && diligencia.dataAlvo) {
    const dataAlvoObj = getSafeDate(diligencia.dataAlvo);
    if (dataAlvoObj) {
      dataAlvoFormatada = dataAlvoObj.toISOString().split("T")[0];
    }
  }

  modalOverlay.innerHTML = `
    <div class="modal-content modal-large" data-mes-referencia="${state.currentTasksPageDate.toISOString()}">
        <h3>${isEditing ? "Editar" : "Adicionar"} Tarefa</h3>
        <div class="form-group"> <label for="diligencia-titulo">Título da Tarefa (Obrigatório)</label> <input type="text" id="diligencia-titulo" value="${
          isEditing ? escaparTexto(diligencia.titulo) : ""
        }" required> </div>
        <div class="form-group" style="display: flex; align-items: center; gap: 10px; justify-content: flex-start;"> <input type="checkbox" id="diligencia-recorrente" ${
          isEditing && diligencia.isRecorrente ? "checked" : ""
        } style="width: auto;"> <label for="diligencia-recorrente" style="margin-bottom: 0; font-weight: normal;">Tarefa Recorrente (repete todo mês)</label> </div>

        <!-- INÍCIO DO CÓDIGO ADICIONADO -->
        <div class="form-group" style="display: flex; align-items: center; gap: 10px; justify-content: flex-start;">
            <input type="checkbox" id="diligencia-verificacao" ${
              isEditing && diligencia.requerVerificacao ? "checked" : ""
            } style="width: auto;">
            <label for="diligencia-verificacao" style="margin-bottom: 0; font-weight: normal;">Requer verificação posterior</label>
        </div>
        <!-- FIM DO CÓDIGO ADICIONADO -->        
        <div class="form-group"> <label for="diligencia-data-alvo">Data Alvo (Obrigatório)</label> <input type="date" id="diligencia-data-alvo" value="${dataAlvoFormatada}" required> </div>
        <div class="form-group"> <label for="diligencia-processo">Processo Vinculado (Opcional)</label> <input type="text" id="diligencia-processo" placeholder="Formato: 0000000-00.0000.0.00.0000" value="${
          isEditing && diligencia.processoVinculado
            ? escaparTexto(formatProcessoForDisplay(diligencia.processoVinculado))
            : ""
        }"> </div>
        <div class="form-group"> <label for="diligencia-descricao">Descrição Completa (Opcional)</label> <textarea id="diligencia-descricao" rows="4">${
          isEditing ? escaparTexto(diligencia.descricao) : ""
        }</textarea> </div>
        <div id="error-message"></div>
        <div class="form-buttons"> <button id="save-diligencia-btn" class="btn-primary">Salvar</button> <button data-janela="fechar">Cancelar</button> </div>
    </div>`;

  exibirJanela(modalOverlay);
  document
    .getElementById("diligencia-processo")
    .addEventListener("input", (e) => maskProcesso(e.target));

  document
    .getElementById("save-diligencia-btn")
    .addEventListener("click", () =>
      handleSaveDiligencia(
        isEditing ? diligencia.id : null,
        isEditing ? diligencia : null
      )
    );
}

/** Primeiro dia do mês da data. */
const primeiroDiaDoMes = (data) =>
  new Date(data.getFullYear(), data.getMonth(), 1);

/** Mês e ano por extenso (ex.: "fevereiro de 2027"). */
const mesPorExtenso = (data) =>
  data.toLocaleString("pt-BR", { month: "long", year: "numeric" });

/**
 * Salva a tarefa (nova ou editada) no banco de dados.
 */
async function handleSaveDiligencia(
  diligenciaId = null,
  diligenciaOriginal = null
) {
  const titulo = document.getElementById("diligencia-titulo").value.trim();
  const dataAlvoInput = document.getElementById("diligencia-data-alvo").value;
  const isRecorrente = document.getElementById("diligencia-recorrente").checked;
  const requerVerificacao = document.getElementById(
    "diligencia-verificacao"
  ).checked;
  const processoVinculadoInput = document
    .getElementById("diligencia-processo")
    .value.trim();
  const descricao = document
    .getElementById("diligencia-descricao")
    .value.trim();
  const errorMessage = document.getElementById("error-message");
  errorMessage.textContent = "";

  if (!titulo || !dataAlvoInput) {
    errorMessage.textContent = "Título e Data Alvo são obrigatórios.";
    return;
  }
  const dataAlvo = new Date(dataAlvoInput + "T00:00:00");
  if (isNaN(dataAlvo.getTime())) {
    errorMessage.textContent = "Data Alvo inválida.";
    return;
  }
  const processoVinculado = processoVinculadoInput.replace(/\D/g, "");
  if (processoVinculado && processoVinculado.length !== 20) {
    errorMessage.textContent =
      "O Número do Processo, se preenchido, deve ser válido.";
    return;
  }

  const modal = document.querySelector(".modal-content");
  const mesDaTela = primeiroDiaDoMes(new Date(modal.dataset.mesReferencia));
  const mesDaDataAlvo = primeiroDiaDoMes(dataAlvo);

  // Lógica para editar tarefa recorrente (bifurcação)
  if (diligenciaId && diligenciaOriginal && diligenciaOriginal.isRecorrente) {
    // A nova versão vale a partir do mês da tela ou, se for posterior, do mês
    // da data alvo. A antiga vai até o mês anterior, para não haver mês sem
    // tarefa nem com duas.
    const fimDaOriginal = getSafeDate(diligenciaOriginal.recorrenciaTerminaEm);
    const comecaNaDataAlvo =
      isRecorrente &&
      mesDaDataAlvo > mesDaTela &&
      !(fimDaOriginal && mesDaDataAlvo > fimDaOriginal);
    const inicioDaMudanca = comecaNaDataAlvo ? mesDaDataAlvo : mesDaTela;
    const mensagem = isRecorrente
      ? `Você está editando uma tarefa recorrente. As alterações serão aplicadas a partir de ${mesPorExtenso(
          inicioDaMudanca
        )}, preservando o histórico anterior. Deseja continuar?`
      : `Você está transformando uma tarefa recorrente em única. Ela deixará de se repetir a partir de ${mesPorExtenso(
          inicioDaMudanca
        )}, preservando o histórico anterior, e a tarefa única ficará em ${mesPorExtenso(
          mesDaDataAlvo
        )}. Deseja continuar?`;
    if (confirm(mensagem)) {
      const batch = db.batch();
      const originalTaskRef = db
        .collection("diligenciasMensais")
        .doc(diligenciaId);
      const dataTermino = new Date(
        inicioDaMudanca.getFullYear(),
        inicioDaMudanca.getMonth(),
        0
      );
      batch.update(originalTaskRef, {
        recorrenciaTerminaEm:
          firebase.firestore.Timestamp.fromDate(dataTermino),
      });

      const { id, ...dadosDaTarefaOriginalSemId } = diligenciaOriginal;
      // Os cumprimentos dos meses que passam à nova versão vão com ela. A única
      // só leva o do próprio mês.
      const cumprimentosMantidos = Object.fromEntries(
        Object.entries(diligenciaOriginal.historicoCumprimentos || {}).filter(
          ([chave]) =>
            isRecorrente
              ? chave >= getChaveDoMes(inicioDaMudanca)
              : chave === getChaveDoMes(mesDaDataAlvo)
        )
      );
      const newTaskRef = db.collection("diligenciasMensais").doc();
      const novaTarefaData = {
        ...dadosDaTarefaOriginalSemId,
        titulo,
        dataAlvo: firebase.firestore.Timestamp.fromDate(dataAlvo),
        isRecorrente,
        requerVerificacao, // <-- LINHA ADICIONADA
        descricao,
        processoVinculado: processoVinculado || null,
        userId: auth.currentUser.uid,
        historicoCumprimentos: cumprimentosMantidos,
        criadoEm: firebase.firestore.Timestamp.fromDate(
          isRecorrente ? inicioDaMudanca : mesDaDataAlvo
        ),
      };
      // O fim da recorrência esconderia a tarefa única de um mês posterior.
      if (!isRecorrente) delete novaTarefaData.recorrenciaTerminaEm;
      batch.set(newTaskRef, novaTarefaData);

      try {
        await batch.commit();
        showToast("Tarefa recorrente atualizada com sucesso!");
        document.body.removeChild(document.querySelector(".modal-overlay"));
      } catch (error) {
        errorMessage.textContent = mensagemDeFalha(error, "Ocorreu um erro ao atualizar a tarefa.");
      }
    }
    return;
  }

  // Lógica para novas tarefas ou edição de tarefas únicas
  const data = {
    titulo,
    dataAlvo: firebase.firestore.Timestamp.fromDate(dataAlvo),
    isRecorrente,
    requerVerificacao, // <-- ADICIONE ESTA LINHA
    processoVinculado: processoVinculado || null,
    descricao,
    userId: auth.currentUser.uid,
    // Não é a data do cadastro: é o mês em que a tarefa começa a aparecer.
    criadoEm: firebase.firestore.Timestamp.fromDate(mesDaDataAlvo),
  };

  // Avisa quando a tarefa não aparece no mês que está na tela.
  const foraDaTela = isRecorrente
    ? mesDaDataAlvo > mesDaTela
    : mesDaDataAlvo.getTime() !== mesDaTela.getTime();
  const avisoDoMes = foraDaTela
    ? ` Ela aparecerá ${isRecorrente ? "a partir de" : "em"} ${mesPorExtenso(
        mesDaDataAlvo
      )}.`
    : "";

  if (diligenciaId) {
    // Editando
    if (diligenciaOriginal?.recorrenciaTerminaEm)
      data.recorrenciaTerminaEm = firebase.firestore.FieldValue.delete();
    data.atualizadoEm = firebase.firestore.FieldValue.serverTimestamp();
    db.collection("diligenciasMensais")
      .doc(diligenciaId)
      .update(data)
      .then(() => {
        showToast(`Tarefa atualizada com sucesso!${avisoDoMes}`);
        document.body.removeChild(document.querySelector(".modal-overlay"));
      })
      .catch(
        (error) =>
          (errorMessage.textContent = mensagemDeFalha(error, "Ocorreu um erro ao salvar a tarefa."))
      );
  } else {
    // Criando
    data.historicoCumprimentos = {};
    db.collection("diligenciasMensais")
      .add(data)
      .then(() => {
        showToast(`Tarefa salva com sucesso!${avisoDoMes}`);
        document.body.removeChild(document.querySelector(".modal-overlay"));
      })
      .catch(
        (error) =>
          (errorMessage.textContent = mensagemDeFalha(error, "Ocorreu um erro ao salvar a tarefa."))
      );
  }
}

/**
 * Configura o listener do Firebase para buscar as tarefas do usuário.
 */
function setupDiligenciasListener(date) {
  if (state.diligenciasListenerUnsubscribe)
    state.diligenciasListenerUnsubscribe();

  const userId = auth.currentUser.uid;
  const unsubscribe = db
    .collection("diligenciasMensais")
    .where("userId", "==", userId)
    .orderBy("dataAlvo")
    .onSnapshot(
      (snapshot) => {
        const diligencias = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }));
        state.setDiligenciasCache(diligencias);
        renderDiligenciasList(diligencias, date);
      },
      (error) => tratarFalhaDeLeitura(error, "diligencias-list-container")
    );
  state.setDiligenciasListenerUnsubscribe(unsubscribe);
}

/**
 * Renderiza a lista de tarefas para o mês selecionado.
 */
function renderDiligenciasList(diligencias, date) {
  const container = document.getElementById("diligencias-list-container");
  if (!container) return;

  const anoMesSelecionado = getChaveDoMes(date);

  const tarefasDoMes = diligencias.filter((item) => {
    // ... (o código de filtragem original permanece o mesmo) ...
    const dataAlvoObj = getSafeDate(item.dataAlvo);
    if (!dataAlvoObj) return false;
    if (!tarefaValeNoMes(item, date)) return false;
    if (item.isRecorrente) return true;
    return (
      dataAlvoObj.getFullYear() === date.getFullYear() &&
      dataAlvoObj.getMonth() === date.getMonth()
    );
  });

  tarefasDoMes.sort((a, b) => {
    // ... (o código de ordenação original permanece o mesmo) ...
    const dataAObj = getSafeDate(a.dataAlvo);
    const dataBObj = getSafeDate(b.dataAlvo);
    if (!dataAObj || !dataBObj) return 0;
    const dataA = a.isRecorrente
      ? getDataDaRecorrente(a, date)
      : dataAObj;
    const dataB = b.isRecorrente
      ? getDataDaRecorrente(b, date)
      : dataBObj;
    return dataA - dataB;
  });

  if (tarefasDoMes.length === 0) {
    container.innerHTML = `<p class="empty-list-message">Nenhuma tarefa para este mês.</p>`;
    return;
  }

  let tableHTML = `<table id="monthly-tasks-table" class="data-table"><thead><tr><th>Data Alvo</th><th>Título da Tarefa</th><th>Tipo</th><th>Status</th><th class="actions-cell">Ações</th></tr></thead><tbody>`;

  tarefasDoMes.forEach((item) => {
    const historico = item.historicoCumprimentos || {};
    let statusNoMes = null;
    if (item.isRecorrente) {
      statusNoMes = historico[anoMesSelecionado];
    } else if (Object.keys(historico).length > 0) {
      statusNoMes = Object.values(historico)[0];
    }

    const dataAlvoObj = getSafeDate(item.dataAlvo);
    if (!dataAlvoObj) return;

    const dataAlvoFormatada = item.isRecorrente
      ? getDataDaRecorrente(item, date).toLocaleDateString("pt-BR")
      : dataAlvoObj.toLocaleDateString("pt-BR", { timeZone: "UTC" });
    const tipoTarefa = item.isRecorrente
      ? '<span class="status-badge status-suspenso" style="background-color: #6a1b9a;">Recorrente</span>'
      : '<span class="status-badge status-ativo" style="background-color: #1565c0;">Única</span>';

    let statusBadge = "";
    let acoesBtnDesfazer = "";
    let linhaClass = "";

    if (statusNoMes === "verificacao_pendente") {
      statusBadge = `<span class="status-badge status-verificacao clickable-status" data-action="cumprir" data-id="${escaparTexto(item.id)}" data-mes-chave="${anoMesSelecionado}" title="Clique para marcar como verificado">Pendente de Verificação</span>`;
      acoesBtnDesfazer = `<button class="action-icon" title="Desfazer" data-action="desfazer" data-id="${escaparTexto(item.id)}" data-mes-chave="${anoMesSelecionado}"><svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 0 24 24" width="24px" fill="#5a6268"><path d="M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z"/></svg></button>`;
      linhaClass = 'class="tarefa-verificacao"';
    } else if (statusNoMes) {
      // Cumprido (é um timestamp)
      const dataCumprimentoObj = getSafeDate(statusNoMes);
      const dataFormatada = dataCumprimentoObj
        ? dataCumprimentoObj.toLocaleDateString("pt-BR")
        : "Data Inválida";
      statusBadge = `<span class="status-badge status-ativo">Cumprido em ${dataFormatada}</span>`;
      acoesBtnDesfazer = `<button class="action-icon" title="Desfazer" data-action="desfazer" data-id="${escaparTexto(item.id)}" data-mes-chave="${anoMesSelecionado}"><svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 0 24 24" width="24px" fill="#5a6268"><path d="M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z"/></svg></button>`;
      linhaClass = 'style="background-color: #e8f5e9;"';
    } else {
      // Pendente
      statusBadge = `<span class="status-badge status-suspenso clickable-status" data-action="cumprir" data-id="${escaparTexto(item.id)}" data-mes-chave="${anoMesSelecionado}" title="Clique para cumprir">Pendente</span>`;
      acoesBtnDesfazer = `<button class="action-icon" disabled style="opacity: 0.3; cursor: not-allowed;"><svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 0 24 24" width="24px" fill="#5a6268"><path d="M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z"/></svg></button>`;
    }

    tableHTML += `<tr ${linhaClass}><td>${dataAlvoFormatada}</td><td><a href="#" class="view-processo-link" data-action="view-desc" data-id="${escaparTexto(item.id)}">${escaparTexto(item.titulo)}</a></td><td>${tipoTarefa}</td><td class="tasks-status-cell">${statusBadge}</td><td class="actions-cell tasks-actions-cell"><div style="display: flex; justify-content: center; align-items: center; gap: 8px;">${acoesBtnDesfazer}<button class="action-icon icon-edit" title="Editar" data-action="edit" data-id="${escaparTexto(item.id)}"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button><button class="action-icon icon-delete" title="Excluir" data-action="delete" data-id="${escaparTexto(item.id)}"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button></div></td></tr>`;
  });

  tableHTML += `</tbody></table>`;
  container.innerHTML = tableHTML;
  // --- INÍCIO DA CORREÇÃO ---
  // Reanexa o listener principal para garantir que os botões de navegação do mês
  // e o botão de "Adicionar Tarefa" continuem funcionando após a atualização da lista.
  contentArea.removeEventListener("click", handleTarefasPageClick);
  contentArea.addEventListener("click", handleTarefasPageClick);
  // --- FIM DA CORREÇÃO ---
}

/**
 * Lida com todas as ações na lista de tarefas (cumprir, desfazer, editar, etc.).
 */
function handleDiligenciaAction(target) {
  // Alterado para receber o target diretamente
  const action = target.dataset.action;
  const diligenciaId = target.dataset.id;
  const mesChave = target.dataset.mesChave;

  if (action === "cumprir") handleCumprirDiligencia(diligenciaId, mesChave);
  else if (action === "desfazer")
    handleDesfazerDiligencia(diligenciaId, mesChave);
  else if (action === "edit") {
    const tarefa = state.diligenciasCache.find((d) => d.id === diligenciaId);
    if (tarefa) renderDiligenciaFormModal(tarefa);
  } else if (action === "delete") {
    handleDeleteDiligencia(diligenciaId);
  } else if (action === "view-desc") {
    const tarefa = state.diligenciasCache.find((d) => d.id === diligenciaId);
    if (tarefa) renderTaskDetailsModal(tarefa);
  }
}

function handleCumprirDiligencia(diligenciaId, anoMesChave) {
  const tarefa = state.diligenciasCache.find((d) => d.id === diligenciaId);
  if (!tarefa) return showToast("Tarefa não encontrada.", "error");

  const historico = tarefa.historicoCumprimentos || {};
  const chaveDoMes = tarefa.isRecorrente
    ? anoMesChave
    : Object.keys(historico)[0] || anoMesChave;
  const statusAtual = historico[chaveDoMes];

  let novoStatus;
  let toastMessage = "Tarefa atualizada!";

  if (tarefa.requerVerificacao) {
    if (!statusAtual) {
      // Estava 'Pendente'
      novoStatus = "verificacao_pendente";
      toastMessage = "Tarefa aguardando verificação!";
    } else {
      // Estava 'Pendente de Verificação'
      novoStatus = firebase.firestore.FieldValue.serverTimestamp();
      toastMessage = "Tarefa marcada como cumprida!";
    }
  } else {
    // Fluxo normal
    novoStatus = firebase.firestore.FieldValue.serverTimestamp();
    toastMessage = "Tarefa marcada como cumprida!";
  }

  const updateData = {};
  updateData[`historicoCumprimentos.${chaveDoMes}`] = novoStatus;

  db.collection("diligenciasMensais")
    .doc(diligenciaId)
    .update(updateData)
    .then(() => showToast(toastMessage))
    .catch((error) => showToast(mensagemDeFalha(error, "Ocorreu um erro."), "error"));
}

function handleDesfazerDiligencia(diligenciaId, anoMesChave) {
  const tarefa = state.diligenciasCache.find((d) => d.id === diligenciaId);
  if (!tarefa) return showToast("Tarefa não encontrada.", "error");

  const historico = tarefa.historicoCumprimentos || {};
  const chaveDoMes = tarefa.isRecorrente
    ? anoMesChave
    : Object.keys(historico)[0];
  if (!chaveDoMes) return showToast("Erro ao identificar a tarefa.", "error");

  const statusAtual = historico[chaveDoMes];

  let updateData = {};

  // Se a tarefa exige verificação e estava totalmente cumprida, volta para "verificação pendente"
  if (tarefa.requerVerificacao && statusAtual !== "verificacao_pendente") {
    updateData[`historicoCumprimentos.${chaveDoMes}`] = "verificacao_pendente";
  } else {
    // Caso contrário, apaga o registro, voltando para "Pendente"
    updateData[`historicoCumprimentos.${chaveDoMes}`] =
      firebase.firestore.FieldValue.delete();
  }

  db.collection("diligenciasMensais")
    .doc(diligenciaId)
    .update(updateData)
    .then(() => showToast("Ação desfeita."))
    .catch((error) => showToast(mensagemDeFalha(error, "Ocorreu um erro."), "error"));
}

function handleDeleteDiligencia(diligenciaId) {
  if (
    confirm(
      "Tem certeza que deseja excluir este modelo de tarefa? Esta ação é permanente."
    )
  ) {
    db.collection("diligenciasMensais")
      .doc(diligenciaId)
      .delete()
      .then(() => showToast("Tarefa excluída com sucesso."))
      .catch((error) => showToast(mensagemDeFalha(error, "Ocorreu um erro ao excluir."), "error"));
  }
}

/**
 * Renderiza um modal específico para exibir os detalhes de uma tarefa.
 * @param {object} tarefa - O objeto da tarefa.
 */
function renderTaskDetailsModal(tarefa) {
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";

  let processoHTML = `<div class="detail-item"><span class="detail-label">Processo Vinculado:</span><span class="detail-value">Nenhum</span></div>`;
  if (tarefa.processoVinculado) {
    processoHTML = `<div class="detail-item"><span class="detail-label">Processo Vinculado:</span><span class="detail-value">${escaparTexto(formatProcessoForDisplay(
      tarefa.processoVinculado
    ))}</span></div>`;
  }
  const descricaoFormatada = escaparTexto(
    tarefa.descricao || "Nenhuma descrição cadastrada."
  ).replace(/\n/g, "<br>");

  modalOverlay.innerHTML = `
        <div class="modal-content">
            <h3>Detalhes da Tarefa</h3>
            <div class="task-details-container">
                ${processoHTML}
                <div class="detail-item-full">
                    <span class="detail-label">Descrição:</span>
                    <div class="detail-description-box">${descricaoFormatada}</div>
                </div>
            </div>
        </div>
    `;

  exibirJanela(modalOverlay, { soLeitura: true });
}
