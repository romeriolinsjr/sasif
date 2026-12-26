// ==================================================================
// Módulo: configuracoes.js
// Responsabilidade: Gerenciamento de Configurações, Backup e Restauração.
// ==================================================================

import { mensagemDeFalha, tratarFalhaDeLeitura } from "./acesso.js";
import { db } from "./firebase.js";
import { EM_PRODUCAO } from "./ambiente.js";
import {
  contentArea,
  pageTitle,
  showToast,
  exibirJanela,
  renderReadOnlyTextModal,
  showLoadingOverlay,
  hideLoadingOverlay,
  updateLoadingOverlay,
} from "./ui.js";
import { navigateTo } from "./navigation.js";
import * as state from "./state.js";
import {
  formatCNPJForDisplay,
  maskCNPJ,
  formatProcessoForDisplay,
  maskProcesso,
  escaparTexto,
  getCdasNormalizadas,
  getStatusDoIncidente,
  simplificarTexto,
} from "./utils.js";
import { podeExcluirCadastro } from "./exclusoes.js";
import { renderConferenciaPjePage } from "./conferenciaPje.js";
import { limparSobras } from "./sobras.js";

/**
 * Renderiza a página principal de "Configurações" com os cards de navegação.
 */
// Apenas a função renderConfiguracoesPage precisa ser alterada.

export function renderConfiguracoesPage() {
  pageTitle.textContent = "Configurações";
  document.title = "SASIF | Configurações";

  const isAdmin =
    state.currentUserProfile &&
    state.currentUserProfile.perfil === "administrador";

  const adminCardHTML = isAdmin
    ? `
    <div class="setting-card" data-action="goto-gerenciamento-dados">
        <h3>Gerenciamento de Dados</h3>
        <p>Backup, restauração e limpeza de dados do sistema.</p>
    </div>`
    : "";

  // O bloco <style> foi REMOVIDO daqui.
  contentArea.innerHTML = `
    <div class="settings-grid" id="settings-grid-container">
        <div class="setting-card" data-action="goto-exequentes"><h3>Gerenciar Exequentes</h3><p>Adicione, edite ou remova os entes exequentes.</p></div>
        <div class="setting-card" data-action="goto-motivos"><h3>Gerenciar Motivos de Suspensão</h3><p>Customize os motivos utilizados para suspender processos.</p></div>
        <div class="setting-card" data-action="goto-incidentes"><h3>Gerenciar Incidentes Processuais</h3><p>Cadastre e acompanhe processos incidentais.</p></div>
        <div class="setting-card" data-action="goto-conferencia-pje"><h3>Conferência com o PJe</h3><p>Exporte os processos de todos os devedores para comparar com o PJe.</p></div>
        ${adminCardHTML}
    </div>`;

  const gridContainer = document.getElementById("settings-grid-container");
  if (gridContainer) {
    gridContainer.addEventListener("click", (e) => {
      const target = e.target.closest("[data-action]");
      if (!target) return;
      const action = target.dataset.action;
      switch (action) {
        case "goto-exequentes":
          navigateTo("exequentes");
          break;
        case "goto-motivos":
          navigateTo("motivos");
          break;
        case "goto-incidentes":
          navigateTo("incidentes");
          break;
        case "goto-conferencia-pje":
          renderConferenciaPjePage();
          break;
        case "goto-gerenciamento-dados":
          renderGerenciamentoDadosPage();
          break;
      }
    });
  }
}
function renderGerenciamentoDadosPage() {
  pageTitle.textContent = "Gerenciamento de Dados";
  document.title = "SASIF | Gerenciamento de Dados";
  contentArea.innerHTML = `
        <div class="dashboard-actions">
            <button id="back-to-config-btn" class="btn-secondary">← Voltar para Configurações</button>
        </div>
        <div class="settings-grid">
            <div class="setting-card" id="start-backup">
                <h3>Backup de Dados</h3>
                <p>Gere e baixe um arquivo com todos os dados do sistema.</p>
            </div>
            <div class="setting-card restore-card" id="start-restore">
                <h3>Restauração de Dados</h3>
                <p>Restaure o sistema a partir de um arquivo de backup.</p>
            </div>
            <div class="setting-card cleanup-card" id="cleanup-test-data">
                <h3>Limpar Dados de Teste</h3>
                <p>Remove as coleções temporárias criadas pelo "Modo de Teste".</p>
            </div>
            <div class="setting-card" id="completar-cdas">
                <h3>Completar CDAs para a Busca</h3>
                <p>Permite encontrar pela CDA os processos importados. Uso único.</p>
            </div>
            <div class="setting-card cleanup-card" id="limpar-sobras">
                <h3>Limpar Sobras de Exclusões</h3>
                <p>Lista e apaga registros de processos, devedores e investigações já excluídos.</p>
            </div>
        </div>
    `;

  document
    .getElementById("back-to-config-btn")
    .addEventListener("click", () => navigateTo("configuracoes"));
  document
    .getElementById("start-backup")
    .addEventListener("click", startBackupProcess);
  document
    .getElementById("start-restore")
    .addEventListener("click", startRestoreProcess);
  document
    .getElementById("cleanup-test-data")
    .addEventListener("click", cleanupTestData);
  document
    .getElementById("completar-cdas")
    .addEventListener("click", completarCdas);
  document
    .getElementById("limpar-sobras")
    .addEventListener("click", limparSobras);

  // Só no ambiente de teste: cartão "Recriar Dados Fictícios".
  if (!EM_PRODUCAO) {
    import("../teste/dadosFicticios.js")
      .then(({ adicionarCartaoDadosFicticios }) =>
        adicionarCartaoDadosFicticios(db, COLLECTIONS_SCHEMA)
      )
      .catch((error) =>
        console.error("Falha ao carregar os dados fictícios:", error)
      );
  }
}

// ==================================================================
// SEÇÃO: BACKUP E RESTAURAÇÃO
// ==================================================================

// Dentro de configuracoes.js

const COLLECTIONS_SCHEMA = {
  grandes_devedores: {},
  exequentes: {},
  motivos_suspensao: {},
  diligenciasMensais: {},
  // --- AQUI ESTÁ A ADIÇÃO ---
  investigacoesFiscais: {},
  // -------------------------
  incidentesProcessuais: {},
  demandasEstruturais: {},
  corresponsaveis: {},
  penhoras: {},
  audiencias: {},
  anexos: {},
  processos: {
    historicoValores: {},
  },
  usuarios: {}, // <-- ADICIONE ESTA LINHA
};

// Nome de cada coleção nas janelas da restauração.
const NOMES_DAS_COLECOES = {
  grandes_devedores: "Grandes devedores",
  exequentes: "Exequentes",
  motivos_suspensao: "Motivos de suspensão",
  diligenciasMensais: "Tarefas do mês",
  investigacoesFiscais: "Investigações fiscais",
  incidentesProcessuais: "Incidentes processuais",
  demandasEstruturais: "Demandas estruturais",
  corresponsaveis: "Corresponsáveis",
  penhoras: "Constrições",
  audiencias: "Audiências",
  anexos: "Anexos (só os endereços)",
  processos: "Processos",
  historicoValores: "Histórico de valores",
  usuarios: "Perfis de acesso",
};

// Sem uma destas coleções, o arquivo é recusado.
const COLECOES_ESSENCIAIS = ["grandes_devedores", "processos", "exequentes"];

// Os perfis em uso nunca são alterados pela restauração: voltar aos do arquivo
// poderia devolver acesso a quem o perdeu ou retirar o do administrador.
const COLECAO_DE_PERFIS = "usuarios";

const SUFIXO_MODO_TESTE = "_TESTE";
const TAMANHO_DO_LOTE = 400; // O limite do Firebase é 500 gravações
const LIMITE_DE_CARACTERES_DO_LOTE = 4000000; // O limite do Firebase é 10 MB
const LIMITE_DE_ESPERA_MS = 60000;

/**
 * Converte as datas do arquivo de backup em datas do Firestore, em todos os
 * níveis. Aceita o formato atual (_fsTimestamp) e o dos backups gerados até
 * dezembro de 2026, que têm só "seconds" e "nanoseconds".
 */
function deepConvertTimestamps(data) {
  if (!data || typeof data !== "object") return data;
  if (Array.isArray(data)) return data.map(deepConvertTimestamps);

  const marca = data._fsTimestamp || data;
  if (
    typeof marca.seconds === "number" &&
    typeof marca.nanoseconds === "number" &&
    Object.keys(marca).length === 2
  ) {
    return new firebase.firestore.Timestamp(marca.seconds, marca.nanoseconds);
  }

  const newObj = {};
  for (const key in data) newObj[key] = deepConvertTimestamps(data[key]);
  return newObj;
}

/**
 * Marca as datas para o arquivo de backup, em todos os níveis. Precisa ser
 * feito antes do JSON.stringify, que as converteria sem a marca.
 */
export function marcarDatas(data) {
  if (!data || typeof data !== "object") return data;
  if (typeof data.toDate === "function") {
    return {
      _fsTimestamp: { seconds: data.seconds, nanoseconds: data.nanoseconds },
    };
  }
  if (Array.isArray(data)) return data.map(marcarDatas);
  const newObj = {};
  for (const key in data) newObj[key] = marcarDatas(data[key]);
  return newObj;
}

/**
 * Lê direto do servidor. Sem isso, a falta de internet faria o Firestore
 * responder "zero itens", sem erro.
 */
export function lerDoServidor(consulta) {
  return consulta.get({ source: "server" });
}

/** Explica em português as falhas mais comuns do Firestore. */
export function explicarErro(error) {
  if (error.code === "unavailable")
    return "Não foi possível falar com o banco de dados. Verifique a internet.";
  if (error.code === "permission-denied")
    return "O banco de dados recusou a operação: a conta não tem permissão.";
  return error.message;
}

// ---- Funções de Backup ----

async function startBackupProcess() {
  if (
    !confirm(
      "Você deseja criar um backup completo do sistema? O processo pode levar alguns minutos."
    )
  )
    return;

  showLoadingOverlay("Calculando o total de itens para o backup...");
  try {
    const timestamp = new Date().toISOString().slice(0, 10);
    downloadBackupFile(await gerarBackup(), `backup-sasif-${timestamp}.json`);

    // ALTERAÇÃO: Salva o timestamp do backup bem-sucedido no localStorage
    localStorage.setItem(
      "sasif_last_backup_timestamp",
      new Date().toISOString()
    );
    // Dispara um evento customizado para que a UI possa ser atualizada em tempo real
    window.dispatchEvent(new CustomEvent("backupCompleted"));

    showToast("Backup gerado com sucesso!", "success");
  } catch (error) {
    console.error("Erro ao gerar backup:", error);
    showToast(`Erro ao gerar backup: ${explicarErro(error)}`, "error", null);
  } finally {
    hideLoadingOverlay();
  }
}

/**
 * Lê todas as coleções e monta o texto do arquivo de backup.
 * @returns {Promise<string>}
 */
async function gerarBackup() {
  const counts = await Promise.all(
    Object.keys(COLLECTIONS_SCHEMA).map((collectionName) =>
      lerDoServidor(db.collection(collectionName)).then((snap) => snap.size)
    )
  );
  const totalDocs = counts.reduce((sum, count) => sum + count, 0);
  const dados = await fetchAllDataForBackup({ current: 0, total: totalDocs });

  updateLoadingOverlay(100, "Finalizando e gerando arquivo...");
  const info = {
    sistema: "SASIF",
    projeto: db.app.options.projectId,
    geradoEm: new Date().toISOString(),
    quantidades: contarItens(dados),
  };
  return JSON.stringify({ _info: info, ...marcarDatas(dados) }, null, 2);
}

/** Conta os itens de cada coleção e subcoleção de um backup. */
function contarItens(dados) {
  const quantidades = {};
  const contar = (nome, itens, schema) => {
    quantidades[nome] = (quantidades[nome] || 0) + itens.length;
    for (const sub in schema)
      itens.forEach((item) => contar(sub, item[sub] || [], schema[sub]));
  };
  for (const nome in COLLECTIONS_SCHEMA)
    if (dados[nome]) contar(nome, dados[nome], COLLECTIONS_SCHEMA[nome]);
  return quantidades;
}

async function fetchAllDataForBackup(progressTracker) {
  const backupData = {};
  for (const collectionName in COLLECTIONS_SCHEMA) {
    const collectionRef = db.collection(collectionName);
    const schema = COLLECTIONS_SCHEMA[collectionName];

    backupData[collectionName] = await fetchCollectionDataRecursive(
      collectionRef,
      schema,
      progressTracker
    );
  }
  return backupData;
}

async function fetchCollectionDataRecursive(
  collectionRef,
  schema,
  progressTracker
) {
  const snapshot = await lerDoServidor(collectionRef);
  const data = [];

  for (const doc of snapshot.docs) {
    if (progressTracker.total > 0) {
      progressTracker.current++;
      const percentage = Math.round(
        (progressTracker.current / progressTracker.total) * 100
      );
      updateLoadingOverlay(
        percentage,
        `Fazendo backup: ${progressTracker.current} / ${progressTracker.total} itens...`
      );
    }

    const docData = { id: doc.id, ...doc.data() };
    for (const subCollName in schema) {
      const subCollSchema = schema[subCollName];
      const subCollRef = doc.ref.collection(subCollName);
      docData[subCollName] = await fetchCollectionDataRecursive(
        subCollRef,
        subCollSchema,
        { current: 0, total: 0 }
      );
    }
    data.push(docData);
  }
  return data;
}

export function downloadBackupFile(jsonString, nomeDoArquivo) {
  const blob = new Blob([jsonString], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nomeDoArquivo;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ---- Funções de Restauração ----
// Ordem que não deve mudar: conferir o arquivo, guardar o estado atual, gravar
// o conteúdo do backup e só então apagar o que não consta dele.

function startRestoreProcess() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json";

  input.onchange = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    // Só no ambiente de teste: aviso para nunca usar um backup real.
    if (!EM_PRODUCAO) {
      const { confirmarRestauracaoNoTeste } = await import(
        "../teste/ambienteTeste.js"
      );
      if (!confirmarRestauracaoNoTeste()) {
        showToast("Restauração cancelada pelo usuário.", "info");
        return;
      }
    }

    await conduzirRestauracao(file);
  };

  input.click();
}

/** Conduz a restauração, da conferência do arquivo ao resultado. */
async function conduzirRestauracao(file) {
  const avisarSaida = (e) => {
    e.preventDefault();
    e.returnValue = "";
  };
  // "andamento.etapa" diz até onde se chegou, para a mensagem de erro.
  const andamento = { etapa: "preparo" };
  let modoTeste = false;
  let backupAutomatico = "";

  try {
    showLoadingOverlay("Conferindo o arquivo...");
    const backup = lerArquivoDeBackup(await file.text());
    const atuais = await listarCaminhos(Object.keys(COLLECTIONS_SCHEMA));
    hideLoadingOverlay();

    const escolha = await mostrarResumoDaRestauracao(file, backup, atuais);
    if (!escolha) {
      showToast("Restauração cancelada pelo usuário.", "info");
      return;
    }
    modoTeste = escolha === "teste";
    // Tudo é montado e convertido antes da primeira gravação.
    const plano = montarPlanoDeRestauracao(backup.dados, modoTeste);

    if (!modoTeste) {
      showLoadingOverlay("Gerando o backup automático do estado atual...");
      const conteudo = await gerarBackup();
      backupAutomatico = `backup-sasif-antes-da-restauracao-${carimboDeHora()}.json`;
      downloadBackupFile(conteudo, backupAutomatico);
      hideLoadingOverlay();

      if (!(await confirmarRestauracaoReal(backupAutomatico))) {
        showToast(
          "Restauração cancelada pelo usuário. Nada foi alterado.",
          "info"
        );
        return;
      }
    }

    window.addEventListener("beforeunload", avisarSaida);
    showLoadingOverlay("Iniciando restauração...");
    await executarRestauracao(plano, andamento);
    window.removeEventListener("beforeunload", avisarSaida);
    hideLoadingOverlay();

    await abrirJanela({
      titulo: modoTeste
        ? "Modo de Teste concluído"
        : "Restauração concluída com sucesso",
      paragrafos: [
        `${plano.documentos.length} registros gravados e conferidos.`,
        modoTeste
          ? 'Os dados em uso não foram alterados. A cópia está nas coleções com o sufixo "_TESTE" e pode ser removida em "Limpar Dados de Teste".'
          : "A página será recarregada para exibir os dados restaurados.",
      ],
      botoes: [
        { texto: modoTeste ? "Fechar" : "Recarregar a página", valor: true },
      ],
    });
    if (!modoTeste) window.location.reload();
  } catch (error) {
    console.error("Erro na restauração:", error);
    window.removeEventListener("beforeunload", avisarSaida);
    hideLoadingOverlay();

    const gravou = andamento.etapa !== "preparo";
    await abrirJanela({
      titulo: gravou
        ? "A restauração não foi concluída"
        : "A restauração não foi iniciada",
      paragrafos: [
        explicarErro(error),
        ...descreverSituacao(andamento.etapa, modoTeste, backupAutomatico),
      ],
      botoes: [
        { texto: gravou ? "Recarregar a página" : "Fechar", valor: true },
      ],
    });
    // Recarregar descarta gravações que ainda aguardem a volta da internet.
    if (gravou) window.location.reload();
  }
}

/** Diz ao usuário como ficou o banco depois de uma falha. */
function descreverSituacao(etapa, modoTeste, backupAutomatico) {
  if (etapa === "preparo") return ["Nenhum dado foi alterado."];
  if (modoTeste)
    return [
      "Os dados em uso não foram alterados. Só a cópia do Modo de Teste ficou incompleta.",
    ];
  const situacao = {
    gravacao:
      "Parte dos registros pode já ter voltado à versão do backup, mas nada foi apagado.",
    remocao:
      "Todo o conteúdo do backup foi gravado. Só ficou incompleta a remoção dos registros que não constam dele.",
    conferencia:
      "O conteúdo foi gravado, mas a conferência final não pôde confirmar o resultado.",
  }[etapa];
  return [
    situacao,
    `Para concluir, repita a restauração com o mesmo arquivo. Para voltar ao estado anterior, restaure o backup automático "${backupAutomatico}".`,
  ];
}

/**
 * Confere se o texto é um backup íntegro do SASIF. Não acessa o banco.
 * @returns {{dados: object, info: object|null, quantidades: object, ignoradas: string[]}}
 */
function lerArquivoDeBackup(texto) {
  if (!texto.trim()) throw new Error("O arquivo está vazio.");

  let conteudo;
  try {
    conteudo = JSON.parse(texto);
  } catch (error) {
    throw new Error("O arquivo está danificado ou não é um backup do SASIF.");
  }
  if (!conteudo || typeof conteudo !== "object" || Array.isArray(conteudo))
    throw new Error("O arquivo não é um backup do SASIF.");

  // Backups gerados até dezembro de 2026 não têm "_info".
  const { _info: info = null, ...dados } = conteudo;
  if (info?.projeto && info.projeto !== db.app.options.projectId)
    throw new Error(
      `Este backup foi gerado em outro banco de dados (${info.projeto}) e não pode ser restaurado aqui (${db.app.options.projectId}).`
    );

  for (const nome of COLECOES_ESSENCIAIS) {
    if (!Array.isArray(dados[nome]) || dados[nome].length === 0)
      throw new Error(
        `O arquivo não tem dados de "${NOMES_DAS_COLECOES[nome]}" e não pode ser um backup completo do SASIF.`
      );
  }

  for (const nome in COLLECTIONS_SCHEMA)
    if (nome in dados)
      conferirItens(nome, dados[nome], COLLECTIONS_SCHEMA[nome]);

  const quantidades = contarItens(dados);
  for (const nome in info?.quantidades || {}) {
    if ((quantidades[nome] || 0) !== info.quantidades[nome])
      throw new Error(
        `O arquivo está incompleto: "${
          NOMES_DAS_COLECOES[nome] || nome
        }" deveria ter ${info.quantidades[nome]} itens e tem ${
          quantidades[nome] || 0
        }.`
      );
  }

  const ignoradas = Object.keys(dados).filter((n) => !COLLECTIONS_SCHEMA[n]);
  return { dados, info, quantidades, ignoradas };
}

/** Confere se cada item tem identificador válido e único na sua coleção. */
function conferirItens(nome, itens, schema) {
  const erro = () =>
    new Error(
      `O arquivo está danificado na parte "${NOMES_DAS_COLECOES[nome]}".`
    );
  if (!Array.isArray(itens)) throw erro();
  const ids = new Set();
  for (const item of itens) {
    const id = item?.id;
    if (typeof id !== "string" || !id || id.includes("/") || ids.has(id))
      throw erro();
    ids.add(id);
    for (const sub in schema)
      if (sub in item) conferirItens(sub, item[sub], schema[sub]);
  }
}

/**
 * Monta o que será gravado e define o que poderá ser apagado.
 * - Coleção ausente do arquivo: os dados atuais são mantidos.
 * - Perfis de acesso: os atuais são mantidos.
 * - Modo de Teste: a cópia reproduz o arquivo inteiro.
 */
function montarPlanoDeRestauracao(dados, modoTeste) {
  const sufixo = modoTeste ? SUFIXO_MODO_TESTE : "";
  const colecoes = Object.keys(COLLECTIONS_SCHEMA).filter(
    (nome) => modoTeste || (nome in dados && nome !== COLECAO_DE_PERFIS)
  );
  const documentos = [];
  // Subcoleções que o arquivo não informa: também são mantidas.
  const mantidas = new Set();

  const adicionar = (caminhoDaColecao, itens, schema) => {
    for (const item of itens) {
      const { id, ...campos } = item;
      const caminho = `${caminhoDaColecao}/${id}`;
      for (const sub in schema) delete campos[sub];
      documentos.push({
        caminho,
        dados: deepConvertTimestamps(campos),
        tamanho: JSON.stringify(campos).length,
      });
      for (const sub in schema) {
        if (sub in item)
          adicionar(`${caminho}/${sub}`, item[sub], schema[sub]);
        else if (!modoTeste) mantidas.add(`${caminho}/${sub}`);
      }
    }
  };
  for (const nome of colecoes)
    adicionar(nome + sufixo, dados[nome] || [], COLLECTIONS_SCHEMA[nome]);

  return { colecoes, sufixo, documentos, mantidas };
}

/** Grava, confere, apaga o excedente e confere de novo. */
async function executarRestauracao(plano, andamento) {
  const esperados = new Set(plano.documentos.map((d) => d.caminho));
  const comparar = async () => {
    const existentes = await listarCaminhos(plano.colecoes, plano.sufixo);
    const conjunto = new Set(existentes);
    return {
      faltantes: [...esperados].filter((c) => !conjunto.has(c)),
      excedentes: existentes.filter(
        (c) =>
          !esperados.has(c) &&
          !plano.mantidas.has(c.slice(0, c.lastIndexOf("/")))
      ),
    };
  };

  andamento.etapa = "gravacao";
  await gravarEmLotes(plano.documentos, "Restaurando", (lote, d) =>
    lote.set(db.doc(d.caminho), d.dados)
  );

  updateLoadingOverlay(100, "Conferindo os registros gravados...");
  const { faltantes, excedentes } = await comparar();
  if (faltantes.length > 0)
    throw new Error(
      `${faltantes.length} registros do backup não foram encontrados no banco depois da gravação.`
    );

  andamento.etapa = "remocao";
  await apagarCaminhos(excedentes, "Removendo o que não consta do backup");

  andamento.etapa = "conferencia";
  updateLoadingOverlay(100, "Conferindo o resultado...");
  const final = await comparar();
  if (final.faltantes.length > 0 || final.excedentes.length > 0)
    throw new Error(
      `As quantidades não conferem com o backup: faltam ${final.faltantes.length} e sobram ${final.excedentes.length} registros. Outra pessoa pode ter alterado dados durante a restauração.`
    );
}

/** Lista os caminhos dos documentos das coleções, com as subcoleções. */
async function listarCaminhos(colecoes, sufixo = "") {
  const caminhos = [];
  const listar = async (colecaoRef, schema) => {
    const { docs } = await lerDoServidor(colecaoRef);
    const subcolecoes = Object.keys(schema);
    docs.forEach((doc) => caminhos.push(doc.ref.path));
    if (subcolecoes.length === 0) return;
    for (let i = 0; i < docs.length; i += 50) {
      await Promise.all(
        docs
          .slice(i, i + 50)
          .flatMap((doc) =>
            subcolecoes.map((sub) =>
              listar(doc.ref.collection(sub), schema[sub])
            )
          )
      );
    }
  };
  for (const nome of colecoes)
    await listar(db.collection(nome + sufixo), COLLECTIONS_SCHEMA[nome]);
  return caminhos;
}

/** Apaga os documentos, começando pelos das subcoleções. */
export function apagarCaminhos(caminhos, acao) {
  const nivel = (caminho) => caminho.split("/").length;
  const itens = [...caminhos]
    .sort((a, b) => nivel(b) - nivel(a))
    .map((caminho) => ({ caminho, tamanho: 0 }));
  return gravarEmLotes(itens, acao, (lote, { caminho }) =>
    lote.delete(db.doc(caminho))
  );
}

/** Executa as gravações em lotes, dentro dos limites do Firebase. */
async function gravarEmLotes(itens, acao, adicionarAoLote) {
  let i = 0;
  while (i < itens.length) {
    updateLoadingOverlay(
      Math.round((i / itens.length) * 100),
      `${acao}: ${i} / ${itens.length} registros...`
    );
    const lote = db.batch();
    let quantidade = 0;
    let caracteres = 0;
    while (
      i < itens.length &&
      quantidade < TAMANHO_DO_LOTE &&
      (quantidade === 0 ||
        caracteres + itens[i].tamanho <= LIMITE_DE_CARACTERES_DO_LOTE)
    ) {
      adicionarAoLote(lote, itens[i]);
      caracteres += itens[i].tamanho;
      quantidade++;
      i++;
    }
    await comLimiteDeEspera(lote.commit());
  }
}

/** Sem internet, a gravação do Firestore espera para sempre, sem dar erro. */
function comLimiteDeEspera(promessa) {
  let relogio;
  const limite = new Promise((_, reject) => {
    relogio = setTimeout(
      () =>
        reject(
          new Error("O banco de dados parou de responder. Verifique a internet.")
        ),
      LIMITE_DE_ESPERA_MS
    );
  });
  return Promise.race([promessa, limite]).finally(() => clearTimeout(relogio));
}

/** Data e hora locais, para o nome do arquivo. */
export function carimboDeHora() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(
    d.getHours()
  )}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// ---- Janelas da Restauração ----

/**
 * Abre uma janela e espera a escolha. Os textos entram como texto puro, porque
 * podem vir do arquivo.
 * O "x" equivale ao primeiro botão, que deve ser o de cancelar ou o único.
 * @returns {Promise<*>} O valor do botão clicado.
 */
export function abrirJanela({ titulo, paragrafos = [], conteudo = null, botoes }) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay";
    overlay.innerHTML = `
      <div class="modal-content modal-large">
        <h3></h3>
        <div class="modal-body"></div>
        <div class="form-buttons" style="justify-content: flex-end; margin-top: 20px;"></div>
      </div>`;
    overlay.querySelector("h3").textContent = titulo;
    const corpo = overlay.querySelector(".modal-body");
    paragrafos.forEach((texto) => {
      const p = document.createElement("p");
      p.textContent = texto;
      p.style.marginBottom = "10px";
      corpo.appendChild(p);
    });
    if (conteudo) corpo.appendChild(conteudo);

    botoes.forEach(({ texto, valor, classe = "btn-primary", preparar }) => {
      const botao = document.createElement("button");
      botao.className = classe;
      botao.textContent = texto;
      botao.addEventListener("click", () => {
        overlay.remove();
        resolve(valor);
      });
      if (preparar) preparar(botao);
      overlay.querySelector(".form-buttons").appendChild(botao);
    });
    exibirJanela(overlay, {
      aoFechar: () => overlay.querySelector(".form-buttons button").click(),
    });
  });
}

/**
 * Mostra o que há no arquivo e no banco.
 * @returns {Promise<"real"|"teste"|null>}
 */
function mostrarResumoDaRestauracao(file, backup, caminhosAtuais) {
  const { dados, info, quantidades, ignoradas } = backup;
  const atuais = {};
  caminhosAtuais.forEach((caminho) => {
    const partes = caminho.split("/");
    const nome = partes[partes.length - 2];
    atuais[nome] = (atuais[nome] || 0) + 1;
  });

  const tabela = document.createElement("table");
  tabela.className = "data-table";
  tabela.innerHTML =
    "<thead><tr><th>Dados</th><th>Hoje</th><th>No arquivo</th><th>Se restaurar</th></tr></thead><tbody></tbody>";
  for (const nome in NOMES_DAS_COLECOES) {
    const noArquivo = nome in quantidades;
    let efeito = "Substitui";
    if (nome === COLECAO_DE_PERFIS) efeito = "Mantém os atuais";
    else if (COLLECTIONS_SCHEMA[nome] && !(nome in dados))
      efeito = "Mantém os atuais (ausente no arquivo)";
    const linha = tabela.tBodies[0].insertRow();
    [
      NOMES_DAS_COLECOES[nome],
      atuais[nome] || 0,
      noArquivo ? quantidades[nome] : "—",
      efeito,
    ].forEach((valor) => {
      const celula = linha.insertCell();
      celula.textContent = valor;
      celula.style.padding = "6px 16px";
    });
  }

  const dataDoBackup = info?.geradoEm
    ? new Date(info.geradoEm).toLocaleString("pt-BR")
    : `não registrada (arquivo salvo em ${new Date(
        file.lastModified
      ).toLocaleString("pt-BR")})`;
  const paragrafos = [
    `Arquivo: ${file.name}`,
    `Data do backup: ${dataDoBackup}`,
    '"Restaurar" troca os dados em uso pelos do arquivo. Antes, o app gera um backup do estado atual e pede nova confirmação.',
    '"Modo de Teste" grava o arquivo em uma cópia separada, sem alterar os dados em uso.',
  ];
  if (ignoradas.length > 0)
    paragrafos.push(
      `Atenção: o arquivo tem partes que esta versão do SASIF não reconhece e que serão ignoradas: ${ignoradas.join(
        ", "
      )}.`
    );

  return abrirJanela({
    titulo: "Restauração de Dados",
    paragrafos,
    conteudo: tabela,
    botoes: [
      { texto: "Cancelar", valor: null, classe: "btn-secondary" },
      { texto: "Modo de Teste", valor: "teste", classe: "btn-secondary" },
      { texto: "Restaurar", valor: "real" },
    ],
  });
}

/** Última confirmação: exige o backup automático salvo e a palavra digitada. */
function confirmarRestauracaoReal(nomeDoArquivo) {
  const palavra = "RESTAURAR";
  const conteudo = document.createElement("div");
  conteudo.innerHTML = `
    <p style="margin-bottom: 10px;"><label><input type="checkbox" id="restauracao-backup-salvo"> Conferi que o arquivo acima foi salvo neste computador.</label></p>
    <p><label for="restauracao-palavra">Para confirmar, digite "${palavra}":</label></p>
    <input type="text" id="restauracao-palavra" autocomplete="off" style="width: 100%; padding: 10px; font-size: 16px;">`;
  const caixa = conteudo.querySelector("#restauracao-backup-salvo");
  const campo = conteudo.querySelector("#restauracao-palavra");

  return abrirJanela({
    titulo: "Confirmar a restauração",
    paragrafos: [
      `O estado atual foi guardado no arquivo "${nomeDoArquivo}". Confira se ele está na pasta de downloads: é ele que permite voltar atrás.`,
      "Antes de continuar, peça a todos que fechem o SASIF. O que for alterado durante a restauração pode se perder.",
      "Não feche esta página até o fim.",
    ],
    conteudo,
    botoes: [
      { texto: "Cancelar", valor: false, classe: "btn-secondary" },
      {
        texto: "Restaurar agora",
        valor: true,
        preparar: (botao) => {
          const atualizar = () => {
            botao.disabled = !(caixa.checked && campo.value === palavra);
            botao.style.opacity = botao.disabled ? "0.5" : "";
          };
          caixa.addEventListener("change", atualizar);
          campo.addEventListener("input", atualizar);
          atualizar();
        },
      },
    ],
  });
}

async function cleanupTestData() {
  if (
    !confirm(
      "ATENÇÃO: Esta ação removerá TODAS as coleções com o sufixo '_TESTE'. Deseja continuar?"
    )
  )
    return;

  showLoadingOverlay("Limpando dados de teste...");
  try {
    await apagarCaminhos(
      await listarCaminhos(Object.keys(COLLECTIONS_SCHEMA), SUFIXO_MODO_TESTE),
      "Limpando"
    );
    showToast("Dados de teste removidos com sucesso!", "success");
  } catch (error) {
    console.error("Erro ao limpar dados de teste:", error);
    showToast(
      `Erro ao limpar dados de teste: ${explicarErro(error)}`,
      "error",
      null
    );
  } finally {
    hideLoadingOverlay();
  }
}

// ---- Completar CDAs (temporário: remover depois do uso no banco real) ----

/** Processos com CDA no texto, mas sem o campo que a busca procura. */
async function listarProcessosSemCdasNormalizadas() {
  const { docs } = await lerDoServidor(db.collection("processos"));
  return docs
    .filter((doc) => !doc.data().cdasNormalizadas?.length)
    .map((doc) => ({
      ref: doc.ref,
      cdasNormalizadas: getCdasNormalizadas(doc.data().cdas),
      tamanho: 0,
    }))
    .filter((item) => item.cdasNormalizadas.length > 0);
}

async function completarCdas() {
  showLoadingOverlay("Procurando os processos...");
  try {
    const quantidade = (await listarProcessosSemCdasNormalizadas()).length;
    hideLoadingOverlay();
    if (quantidade === 0) {
      showToast("Nenhum processo a completar.", "success");
      return;
    }
    if (
      !confirm(
        `${quantidade} processo(s) com CDA ainda não são encontrados pela busca. O campo usado por ela será preenchido a partir do texto das CDAs, que não será alterado.\n\nFaça antes um backup. Deseja continuar?`
      )
    )
      return;
    showLoadingOverlay("Completando as CDAs...");
    // Lê de novo: alguém pode ter alterado um processo durante a confirmação.
    const itens = await listarProcessosSemCdasNormalizadas();
    await gravarEmLotes(itens, "Completando", (lote, item) =>
      lote.update(item.ref, { cdasNormalizadas: item.cdasNormalizadas })
    );
    showToast(`${itens.length} processo(s) completado(s).`, "success");
  } catch (error) {
    console.error("Erro ao completar as CDAs:", error);
    showToast(
      `Não foi possível completar as CDAs: ${explicarErro(
        error
      )} Basta tentar de novo.`,
      "error",
      null
    );
  } finally {
    hideLoadingOverlay();
  }
}

// ==================================================================
// SEÇÕES DE GERENCIAMENTO (CÓDIGO INALTERADO)
// ==================================================================

export function renderExequentesPage() {
  pageTitle.textContent = "Exequentes";
  document.title = "SASIF | Exequentes";
  contentArea.innerHTML = `<div class="dashboard-actions"><button id="add-exequente-btn" class="btn-primary">Cadastrar Novo Exequente</button><button id="back-to-config-btn" class="btn-secondary" style="margin-left: 16px;">← Voltar para Configurações</button></div><h2>Lista de Exequentes</h2><div id="exequentes-list-container"></div>`;
  document
    .getElementById("add-exequente-btn")
    .addEventListener("click", () => renderExequenteForm());
  document
    .getElementById("back-to-config-btn")
    .addEventListener("click", () => navigateTo("configuracoes"));
  renderExequentesList(state.exequentesCache);
}
function renderExequentesList(exequentes) {
  const container = document.getElementById("exequentes-list-container");
  if (!container) return;
  if (exequentes.length === 0) {
    container.innerHTML = `<p class="empty-list-message">Nenhum exequente cadastrado.</p>`;
    return;
  }
  let tableHTML = `<table class="data-table"><thead><tr><th class="number-cell">#</th><th>Nome</th><th>CNPJ</th><th class="actions-cell">Ações</th></tr></thead><tbody>`;
  exequentes.forEach((exequente, index) => {
    tableHTML += `<tr data-id="${escaparTexto(exequente.id)}"><td class="number-cell">${
      index + 1
    }</td><td>${escaparTexto(exequente.nome)}</td><td>${escaparTexto(formatCNPJForDisplay(
      exequente.cnpj
    ))}</td><td class="actions-cell"><button class="action-icon icon-edit" title="Editar" data-id="${
      escaparTexto(exequente.id)
    }"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button><button class="action-icon icon-delete" title="Excluir" data-id="${
      escaparTexto(exequente.id)
    }"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button></td></tr>`;
  });
  tableHTML += `</tbody></table>`;
  container.innerHTML = tableHTML;
  container
    .querySelector("tbody")
    .addEventListener("click", handleExequenteAction);
}
function renderExequenteForm(exequente = null) {
  const isEditing = exequente !== null;
  navigateTo(null);
  pageTitle.textContent = isEditing
    ? "Editar Exequente"
    : "Cadastrar Novo Exequente";
  document.title = `SASIF | ${pageTitle.textContent}`;
  contentArea.innerHTML = `<div class="form-container"><div class="form-group"><label for="nome">Nome (Obrigatório)</label><input type="text" id="nome" value="${
    isEditing ? escaparTexto(exequente.nome) : ""
  }" required></div><div class="form-group"><label for="cnpj">CNPJ</label><input type="text" id="cnpj" value="${
    isEditing ? escaparTexto(formatCNPJForDisplay(exequente.cnpj)) : ""
  }" ></div><div id="error-message"></div><div class="form-buttons"><button id="save-exequente-btn" class="btn-primary">Salvar</button><button id="cancel-btn">Cancelar</button></div></div>`;
  document
    .getElementById("cnpj")
    .addEventListener("input", (e) => maskCNPJ(e.target));
  document
    .getElementById("save-exequente-btn")
    .addEventListener("click", () =>
      isEditing ? handleUpdateExequente(exequente.id) : handleSaveExequente()
    );
  document
    .getElementById("cancel-btn")
    .addEventListener("click", () => navigateTo("exequentes"));
}
function handleExequenteAction(event) {
  const button = event.target.closest(".action-icon");
  if (!button) return;
  const exequenteId = button.dataset.id;
  if (button.classList.contains("icon-delete"))
    handleDeleteExequente(exequenteId);
  else if (button.classList.contains("icon-edit")) {
    const exequente = state.exequentesCache.find((e) => e.id === exequenteId);
    if (exequente) renderExequenteForm(exequente);
  }
}
function handleSaveExequente() {
  const nome = document.getElementById("nome").value;
  if (!nome) {
    document.getElementById("error-message").textContent =
      "O nome do exequente é obrigatório.";
    return;
  }
  db.collection("exequentes")
    .add({
      nome,
      cnpj: document.getElementById("cnpj").value.replace(/\D/g, ""),
      criadoEm: firebase.firestore.FieldValue.serverTimestamp(),
    })
    .then(() => {
      navigateTo("exequentes");
      setTimeout(() => showToast("Exequente salvo com sucesso!"), 100);
    })
    .catch((error) => {
      console.error("Erro ao salvar:", error);
      document.getElementById("error-message").textContent = mensagemDeFalha(
        error,
        "Não foi possível salvar. Verifique a internet e tente de novo."
      );
    });
}
function handleUpdateExequente(exequenteId) {
  const nome = document.getElementById("nome").value;
  if (!nome) {
    document.getElementById("error-message").textContent =
      "O nome do exequente é obrigatório.";
    return;
  }
  db.collection("exequentes")
    .doc(exequenteId)
    .update({
      nome,
      cnpj: document.getElementById("cnpj").value.replace(/\D/g, ""),
      atualizadoEm: firebase.firestore.FieldValue.serverTimestamp(),
    })
    .then(() => {
      navigateTo("exequentes");
      setTimeout(() => showToast("Exequente atualizado com sucesso!"), 100);
    })
    .catch((error) => {
      console.error("Erro ao salvar:", error);
      document.getElementById("error-message").textContent = mensagemDeFalha(
        error,
        "Não foi possível salvar. Verifique a internet e tente de novo."
      );
    });
}
async function handleDeleteExequente(exequenteId) {
  if (!(await podeExcluirCadastro("exequenteId", exequenteId, "exequente")))
    return;
  if (confirm("Tem certeza que deseja excluir este Exequente?")) {
    db.collection("exequentes")
      .doc(exequenteId)
      .delete()
      .then(() => showToast("Exequente excluído com sucesso."))
      .catch((error) => showToast(mensagemDeFalha(error, "Ocorreu um erro ao excluir."), "error"));
  }
}
export function renderMotivosPage() {
  pageTitle.textContent = "Motivos de Suspensão";
  document.title = "SASIF | Motivos de Suspensão";
  contentArea.innerHTML = `<div class="dashboard-actions"><button id="add-motivo-btn" class="btn-primary">Cadastrar Novo Motivo</button><button id="back-to-config-btn" class="btn-secondary" style="margin-left: 16px;">← Voltar para Configurações</button></div><h2>Lista de Motivos</h2><div id="motivos-list-container"></div>`;
  document
    .getElementById("add-motivo-btn")
    .addEventListener("click", () => renderMotivoForm());
  document
    .getElementById("back-to-config-btn")
    .addEventListener("click", () => navigateTo("configuracoes"));
  renderMotivosList(state.motivosSuspensaoCache);
}
function renderMotivosList(motivos) {
  const container = document.getElementById("motivos-list-container");
  if (!container) return;
  if (motivos.length === 0) {
    container.innerHTML = `<p class="empty-list-message">Nenhum motivo cadastrado.</p>`;
    return;
  }
  let tableHTML = `<table class="data-table"><thead><tr><th>Descrição do Motivo</th><th class="actions-cell">Ações</th></tr></thead><tbody>`;
  motivos.forEach((motivo) => {
    tableHTML += `<tr data-id="${escaparTexto(motivo.id)}"><td>${escaparTexto(motivo.descricao)}</td><td class="actions-cell"><button class="action-icon icon-edit" title="Editar" data-id="${escaparTexto(motivo.id)}"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button><button class="action-icon icon-delete" title="Excluir" data-id="${escaparTexto(motivo.id)}"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button></td></tr>`;
  });
  tableHTML += `</tbody></table>`;
  container.innerHTML = tableHTML;
  container
    .querySelector("tbody")
    .addEventListener("click", handleMotivoAction);
}
function renderMotivoForm(motivo = null) {
  const isEditing = motivo !== null;
  navigateTo(null);
  pageTitle.textContent = isEditing ? "Editar Motivo" : "Cadastrar Novo Motivo";
  document.title = `SASIF | ${pageTitle.textContent}`;
  contentArea.innerHTML = `<div class="form-container"><div class="form-group"><label for="descricao">Descrição (Obrigatório)</label><input type="text" id="descricao" value="${
    isEditing ? escaparTexto(motivo.descricao) : ""
  }" required></div><div id="error-message"></div><div class="form-buttons"><button id="save-motivo-btn" class="btn-primary">Salvar</button><button id="cancel-btn">Cancelar</button></div></div>`;
  document
    .getElementById("save-motivo-btn")
    .addEventListener("click", () =>
      isEditing ? handleUpdateMotivo(motivo.id) : handleSaveMotivo()
    );
  document
    .getElementById("cancel-btn")
    .addEventListener("click", () => navigateTo("motivos"));
}
function handleMotivoAction(event) {
  const button = event.target.closest(".action-icon");
  if (!button) return;
  const motivoId = button.dataset.id;
  if (button.classList.contains("icon-delete")) handleDeleteMotivo(motivoId);
  else if (button.classList.contains("icon-edit")) {
    const motivo = state.motivosSuspensaoCache.find((m) => m.id === motivoId);
    if (motivo) renderMotivoForm(motivo);
  }
}
/**
 * Cadastra um motivo de suspensão, salvo se já houver outro com o mesmo nome,
 * sem diferenciar maiúsculas, acentos nem espaços a mais.
 * @param {string} descricao - O nome do motivo.
 * @returns {Promise<{id: string, descricao: string, jaExistia: boolean}>}
 */
export async function cadastrarMotivo(descricao) {
  const existente = state.motivosSuspensaoCache.find(
    (m) => simplificarTexto(m.descricao) === simplificarTexto(descricao)
  );
  if (existente)
    return {
      id: existente.id,
      descricao: existente.descricao,
      jaExistia: true,
    };
  const ref = await db.collection("motivos_suspensao").add({
    descricao,
    criadoEm: firebase.firestore.FieldValue.serverTimestamp(),
  });
  return { id: ref.id, descricao, jaExistia: false };
}
function handleSaveMotivo() {
  const descricao = document.getElementById("descricao").value.trim();
  if (!descricao) {
    document.getElementById("error-message").textContent =
      "A descrição é obrigatória.";
    return;
  }
  cadastrarMotivo(descricao)
    .then((motivo) => {
      if (motivo.jaExistia) {
        document.getElementById(
          "error-message"
        ).textContent = `O motivo "${motivo.descricao}" já está cadastrado.`;
        return;
      }
      navigateTo("motivos");
      setTimeout(() => showToast("Motivo salvo com sucesso!"), 100);
    })
    .catch((error) => {
      console.error("Erro ao salvar:", error);
      document.getElementById("error-message").textContent = mensagemDeFalha(
        error,
        "Não foi possível salvar. Verifique a internet e tente de novo."
      );
    });
}
function handleUpdateMotivo(motivoId) {
  const descricao = document.getElementById("descricao").value;
  if (!descricao) {
    document.getElementById("error-message").textContent =
      "A descrição é obrigatória.";
    return;
  }
  db.collection("motivos_suspensao")
    .doc(motivoId)
    .update({
      descricao,
      atualizadoEm: firebase.firestore.FieldValue.serverTimestamp(),
    })
    .then(() => {
      navigateTo("motivos");
      setTimeout(() => showToast("Motivo atualizado com sucesso!"), 100);
    })
    .catch((error) => {
      console.error("Erro ao salvar:", error);
      document.getElementById("error-message").textContent = mensagemDeFalha(
        error,
        "Não foi possível salvar. Verifique a internet e tente de novo."
      );
    });
}
async function handleDeleteMotivo(motivoId) {
  if (!(await podeExcluirCadastro("motivoSuspensaoId", motivoId, "motivo")))
    return;
  if (confirm("Tem certeza que deseja excluir este Motivo?")) {
    db.collection("motivos_suspensao")
      .doc(motivoId)
      .delete()
      .then(() => showToast("Motivo excluído com sucesso."))
      .catch((error) => showToast(mensagemDeFalha(error, "Ocorreu um erro ao excluir."), "error"));
  }
}
export function renderIncidentesPage() {
  pageTitle.textContent = "Incidentes Processuais";
  document.title = "SASIF | Incidentes Processuais";
  contentArea.innerHTML = `<div class="dashboard-actions"><button id="add-incidente-btn" class="btn-primary">Cadastrar Novo Incidente</button><button id="back-to-config-btn" class="btn-secondary" style="margin-left: 16px;">← Voltar para Configurações</button></div><h2>Lista de Todos os Incidentes</h2><div id="todos-incidentes-list-container"><p class="empty-list-message">Nenhum incidente cadastrado.</p></div>`;
  document
    .getElementById("add-incidente-btn")
    .addEventListener("click", () => renderIncidenteFormModal());
  document
    .getElementById("back-to-config-btn")
    .addEventListener("click", () => navigateTo("configuracoes"));
  setupTodosIncidentesListener();
}
export function renderIncidenteFormModal(incidente = null) {
  const isEditing = incidente !== null;
  const devedorOptions = [...state.devedoresCache]
    .sort((a, b) => a.razaoSocial.localeCompare(b.razaoSocial))
    .map(
      (d) =>
        `<option value="${escaparTexto(d.id)}" ${
          isEditing && incidente.devedorId === d.id ? "selected" : ""
        }>${escaparTexto(d.razaoSocial)}</option>`
    )
    .join("");
  const modalOverlay = document.createElement("div");
  modalOverlay.className = "modal-overlay";
  modalOverlay.innerHTML = `
        <div class="modal-content modal-large">
            <h3>${isEditing ? "Editar" : "Cadastrar"} Incidente</h3>
            <div class="form-group"><label for="incidente-devedor">Devedor Vinculado (Obrigatório)</label><select id="incidente-devedor" class="import-devedor-select" ${
              isEditing ? "disabled" : ""
            }><option value="">Selecione...</option>${devedorOptions}</select></div>
            <div class="form-group"><label for="incidente-numero">Nº do Incidente (Obrigatório)</label><input type="text" id="incidente-numero" placeholder="Formato: 0000000-00.0000.0.00.0000" value="${
              isEditing
                ? escaparTexto(formatProcessoForDisplay(incidente.numeroIncidente))
                : ""
            }" required></div>
            <div class="form-group"><label for="incidente-processo-principal">Nº do Processo Principal (Obrigatório)</label><input type="text" id="incidente-processo-principal" placeholder="Formato: 0000000-00.0000.0.00.0000" value="${
              isEditing
                ? escaparTexto(formatProcessoForDisplay(incidente.numeroProcessoPrincipal))
                : ""
            }" required></div>
            <div class="form-group"><label for="incidente-descricao">Descrição (Obrigatório)</label><textarea id="incidente-descricao" rows="4" required>${
              isEditing ? escaparTexto(incidente.descricao) : ""
            }</textarea></div>
            <div class="form-group"><label for="incidente-status">Status</label><select id="incidente-status" class="import-devedor-select">
                <option value="Ativo" ${
                  isEditing && getStatusDoIncidente(incidente).texto === "Ativo"
                    ? "selected"
                    : ""
                }>Ativo</option>
                <option value="Inativo" ${
                  isEditing &&
                  getStatusDoIncidente(incidente).texto === "Inativo"
                    ? "selected"
                    : ""
                }>Inativo</option>
            </select></div>
            <div id="error-message"></div>
            <div class="form-buttons">
                <button id="save-incidente-btn" class="btn-primary">Salvar</button>
                <button data-janela="fechar">Cancelar</button>
            </div>
        </div>
    `;
  exibirJanela(modalOverlay);
  document
    .getElementById("incidente-numero")
    .addEventListener("input", (e) => maskProcesso(e.target));
  document
    .getElementById("incidente-processo-principal")
    .addEventListener("input", (e) => maskProcesso(e.target));
  document
    .getElementById("save-incidente-btn")
    .addEventListener("click", () =>
      handleSaveIncidente(isEditing ? incidente.id : null)
    );
}
export function handleSaveIncidente(incidenteId = null) {
  const devedorId = document.getElementById("incidente-devedor").value;
  const numeroIncidente = document
    .getElementById("incidente-numero")
    .value.replace(/\D/g, "");
  const numeroProcessoPrincipal = document
    .getElementById("incidente-processo-principal")
    .value.replace(/\D/g, "");
  const descricao = document.getElementById("incidente-descricao").value.trim();
  const status = document.getElementById("incidente-status").value;
  const errorMessage = document.getElementById("error-message");
  if (
    !devedorId ||
    !numeroIncidente ||
    !numeroProcessoPrincipal ||
    !descricao
  ) {
    errorMessage.textContent =
      "Todos os campos obrigatórios devem ser preenchidos.";
    return;
  }
  if (numeroIncidente.length !== 20 || numeroProcessoPrincipal.length !== 20) {
    errorMessage.textContent = "Os números de processo devem ser válidos.";
    return;
  }
  const data = {
    devedorId,
    numeroIncidente,
    numeroProcessoPrincipal,
    descricao,
    status,
  };
  const promise = incidenteId
    ? db
        .collection("incidentesProcessuais")
        .doc(incidenteId)
        .update({
          ...data,
          atualizadoEm: firebase.firestore.FieldValue.serverTimestamp(),
        })
    : db.collection("incidentesProcessuais").add({
        ...data,
        criadoEm: firebase.firestore.FieldValue.serverTimestamp(),
      });
  promise
    .then(() => {
      showToast(
        `Incidente ${incidenteId ? "atualizado" : "salvo"} com sucesso!`
      );
      document.body.removeChild(document.querySelector(".modal-overlay"));
    })
    .catch(
      (error) =>
        (errorMessage.textContent = mensagemDeFalha(error, "Ocorreu um erro ao salvar o incidente."))
    );
}
function setupTodosIncidentesListener() {
  if (state.incidentesListenerUnsubscribe)
    state.incidentesListenerUnsubscribe();
  const unsubscribe = db
    .collection("incidentesProcessuais")
    .orderBy("criadoEm", "desc")
    .onSnapshot((snapshot) => {
      const incidentes = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));
      renderTodosIncidentesList(incidentes);
    }, (error) => tratarFalhaDeLeitura(error, "todos-incidentes-list-container"));
  state.setIncidentesListenerUnsubscribe(unsubscribe);
}
function renderTodosIncidentesList(incidentes) {
  const container = document.getElementById("todos-incidentes-list-container");
  if (!container) return;
  if (incidentes.length === 0) {
    container.innerHTML = `<p class="empty-list-message">Nenhum incidente cadastrado.</p>`;
    return;
  }
  let tableHTML = `<table class="data-table"><thead><tr><th>Nº do Incidente</th><th>Processo Principal</th><th>Devedor</th><th>Status</th><th class="actions-cell">Ações</th></tr></thead><tbody>`;
  incidentes.forEach((item) => {
    const devedor = state.devedoresCache.find((d) => d.id === item.devedorId);

    const status = getStatusDoIncidente(item);

    tableHTML += `<tr data-id="${escaparTexto(item.id)}" data-descricao="${escaparTexto(
      item.descricao
    )}"><td><a href="#" class="view-processo-link" data-action="view-details">${escaparTexto(formatProcessoForDisplay(
      item.numeroIncidente
    ))}</a></td><td>${escaparTexto(formatProcessoForDisplay(
      item.numeroProcessoPrincipal
    ))}</td><td>${
      devedor ? escaparTexto(devedor.razaoSocial) : "N/I"
    }</td><td><span class="status-badge ${status.classe}">${status.texto}</span></td><td class="actions-cell"><button class="action-icon icon-edit" title="Editar"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button><button class="action-icon icon-delete" title="Excluir" data-id="${
      escaparTexto(item.id)
    }"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button></td></tr>`;
  });
  tableHTML += `</tbody></table>`;
  container.innerHTML = tableHTML;
  container
    .querySelector(".data-table")
    ?.addEventListener("click", handleIncidenteAction);
}
export function handleIncidenteAction(event) {
  const target = event.target.closest("[data-action], .action-icon");
  if (!target) return;
  event.preventDefault();
  const row = target.closest("tr");
  if (!row) return;
  const incidenteId = row.dataset.id;
  const action =
    target.dataset.action ||
    (target.classList.contains("icon-edit") ? "edit" : "delete");
  if (action === "view-details")
    renderReadOnlyTextModal("Descrição do Incidente", row.dataset.descricao);
  else if (action === "edit") {
    db.collection("incidentesProcessuais")
      .doc(incidenteId)
      .get()
      .then((doc) => {
        if (doc.exists) renderIncidenteFormModal({ id: doc.id, ...doc.data() });
        else
          showToast("Não foi possível encontrar dados para edição.", "error");
      });
  } else if (action === "delete") handleDeleteIncidente(incidenteId);
}
function handleDeleteIncidente(incidenteId) {
  if (
    confirm(
      "Tem certeza que deseja excluir este incidente? Esta ação não pode ser desfeita."
    )
  ) {
    db.collection("incidentesProcessuais")
      .doc(incidenteId)
      .delete()
      .then(() => showToast("Incidente excluído com sucesso."))
      .catch((error) =>
        showToast(mensagemDeFalha(error, "Ocorreu um erro ao excluir o incidente."), "error")
      );
  }
}
