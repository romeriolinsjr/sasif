// ==================================================================
// Módulo: sobras.js
// Responsabilidade: Listar e apagar os registros que ficaram sem dono depois
// das exclusões feitas antes de 23/12/2026.
// ==================================================================

import { db } from "./firebase.js";
import {
  showToast,
  showLoadingOverlay,
  hideLoadingOverlay,
  updateLoadingOverlay,
} from "./ui.js";
import {
  formatCurrency,
  formatProcessoForDisplay,
  getSafeDate,
} from "./utils.js";
import { apagarArquivo } from "./exclusoes.js";
import {
  abrirJanela,
  apagarCaminhos,
  downloadBackupFile,
  carimboDeHora,
  explicarErro,
  lerDoServidor,
  marcarDatas,
} from "./configuracoes.js";

const comData = (data, opcoes) =>
  getSafeDate(data)?.toLocaleString("pt-BR", opcoes) || "sem data";
const SO_O_DIA = { dateStyle: "short" };
const DIA_E_HORA = { dateStyle: "short", timeStyle: "short" };

// Os tipos que podem ser apagados: nome e texto de cada registro.
const TIPOS = {
  corresponsaveis: ["Corresponsáveis", (d) => [d.nome]],
  penhoras: ["Constrições", (d) => [d.descricao, formatCurrency(d.valor || 0)]],
  audiencias: [
    "Audiências",
    (d) => [
      comData(d.dataHora, DIA_E_HORA),
      formatProcessoForDisplay(d.numeroProcesso),
      d.razaoSocialDevedor,
    ],
  ],
  anexos: [
    "Anexos, com os arquivos",
    (d) => [d.nomeArquivo || d.nomeOriginal, comData(d.criadoEm, SO_O_DIA)],
  ],
  incidentesProcessuais: [
    "Incidentes de devedores excluídos",
    (d) => [formatProcessoForDisplay(d.numeroIncidente), d.descricao],
  ],
  historicoValores: [
    "Histórico de valores",
    (d) => [formatCurrency(d.valor || 0), comData(d.data, SO_O_DIA)],
  ],
};

/**
 * Procura os registros sem dono. Só lê.
 * @returns {Promise<{sobras: object, aConferir: object[], historicoRecusado: boolean}>}
 *   'sobras' tem os documentos de cada tipo; 'aConferir', os que só são listados.
 */
async function levantarSobras() {
  const ler = async (colecao) => (await lerDoServidor(db.collection(colecao))).docs;

  // Os vinculados são lidos antes dos donos. Na ordem inversa, o acessório de
  // um processo cadastrado durante a leitura pareceria sem dono.
  const [corresponsaveis, penhoras, audiencias, anexos, incidentes, demandas] =
    await Promise.all(
      [
        "corresponsaveis",
        "penhoras",
        "audiencias",
        "anexos",
        "incidentesProcessuais",
        "demandasEstruturais",
      ].map(ler)
    );
  let historico = [];
  let historicoRecusado = false;
  try {
    // O histórico de um processo excluído só é encontrado por esta consulta,
    // que alcança também cópias do antigo Modo de Teste ("processos_TESTE").
    historico = (
      await lerDoServidor(db.collectionGroup("historicoValores"))
    ).docs.filter((doc) => doc.ref.path.startsWith("processos/"));
  } catch (error) {
    if (error.code !== "permission-denied") throw error;
    historicoRecusado = true;
  }
  const processos = await ler("processos");
  const [devedores, investigacoes] = await Promise.all(
    ["grandes_devedores", "investigacoesFiscais"].map(ler)
  );
  if (processos.length === 0 || devedores.length === 0)
    throw new Error("O banco não devolveu processos ou devedores.");

  const idsDe = (docs) => new Set(docs.map((doc) => doc.id));
  const temProcesso = idsDe(processos);
  const temDevedor = idsDe(devedores);
  const temInvestigacao = idsDe(investigacoes);
  const numeros = new Set(
    processos.map((doc) => `${doc.data().devedorId}/${doc.data().numeroProcesso}`)
  );

  const semVinculo = [];
  // Sem o identificador do dono, não há como saber se é sobra.
  const semDono = (docs, donos) =>
    docs.filter((doc) => {
      const vinculos = donos
        .map(([campo, existentes]) => [doc.data()[campo], existentes])
        .filter(([id]) => id);
      if (vinculos.length === 0) semVinculo.push(doc);
      return (
        vinculos.length > 0 &&
        !vinculos.some(([id, existentes]) => existentes.has(id))
      );
    });
  const doProcesso = [["processoId", temProcesso]];

  const sobras = {
    corresponsaveis: semDono(corresponsaveis, doProcesso),
    penhoras: semDono(penhoras, doProcesso),
    audiencias: semDono(audiencias, [
      ...doProcesso,
      ["investigacaoId", temInvestigacao],
    ]),
    anexos: semDono(anexos, doProcesso),
    incidentesProcessuais: semDono(incidentes, [["devedorId", temDevedor]]),
    historicoValores: historico.filter(
      (doc) => !temProcesso.has(doc.ref.parent.parent.id)
    ),
  };

  const aConferir = [
    {
      // O cadastro aceita um processo que não está no SASIF.
      titulo: "Incidentes cujo processo não está cadastrado no devedor",
      orientacao:
        "Podem estar certos. Confira em Configurações → Gerenciar Incidentes Processuais.",
      itens: incidentes
        .map((doc) => doc.data())
        .filter(
          (d) =>
            temDevedor.has(d.devedorId) &&
            !numeros.has(`${d.devedorId}/${d.numeroProcessoPrincipal}`)
        )
        .map((d) => [
          formatProcessoForDisplay(d.numeroIncidente),
          `processo ${formatProcessoForDisplay(d.numeroProcessoPrincipal)}`,
          devedores.find((doc) => doc.id === d.devedorId).data().razaoSocial,
        ]),
    },
    {
      titulo: "Demandas estruturais sem devedor",
      orientacao:
        'Aparecem com "..." no lugar do devedor, em Demandas Estruturais. Confira o conteúdo antes de decidir.',
      itens: demandas
        .map((doc) => doc.data())
        .filter((d) => !temDevedor.has(d.devedorId))
        .map((d) => [
          d.descricaoGeral || "Sem descrição geral",
          `cadastrada em ${comData(d.criadoEm, SO_O_DIA)}`,
          `${(d.eventos || []).length} evento(s)`,
          `${(d.atosDeAudiencia || []).length} ato(s)`,
        ]),
    },
    {
      titulo: "Processos sem devedor",
      orientacao: "Localize-os pelo número, na busca do topo da página.",
      itens: processos
        .map((doc) => doc.data())
        .filter((d) => !temDevedor.has(d.devedorId))
        .map((d) => [formatProcessoForDisplay(d.numeroProcesso), d.tipoProcesso]),
    },
    {
      titulo: "Registros sem indicação do dono",
      orientacao: "Não é possível saber se são sobras.",
      itens: semVinculo.map((doc) => [
        TIPOS[doc.ref.parent.id][0],
        ...TIPOS[doc.ref.parent.id][1](doc.data()),
      ]),
    },
  ].filter(({ itens }) => itens.length > 0);

  return { sobras, aConferir, historicoRecusado };
}

/** Quadro que abre e fecha, com um registro por linha. Usa só texto puro. */
function criarQuadro(titulo, linhas, orientacao) {
  const quadro = document.createElement("details");
  quadro.style.margin = "4px 0 10px 24px";
  quadro.appendChild(document.createElement("summary")).textContent = titulo;
  if (orientacao)
    quadro.appendChild(document.createElement("p")).textContent = orientacao;
  const lista = quadro.appendChild(document.createElement("ul"));
  lista.style.paddingLeft = "20px";
  linhas.forEach((partes) => {
    lista.appendChild(document.createElement("li")).textContent = partes
      .filter(Boolean)
      .join(" | ");
  });
  return quadro;
}

/** Deixa o botão disponível só quando a condição é atendida. */
function habilitarQuando(botao, conteudo, condicao) {
  const atualizar = () => {
    botao.disabled = !condicao();
    botao.style.opacity = botao.disabled ? "0.5" : "";
  };
  conteudo.addEventListener("change", atualizar);
  atualizar();
}

/** Mostra o que foi achado. @returns {Promise<string[]|null>} Os tipos marcados. */
async function escolherTipos({ sobras, aConferir, historicoRecusado }) {
  const conteudo = document.createElement("div");
  const tipos = Object.keys(TIPOS).filter((tipo) => sobras[tipo].length > 0);
  const marcados = () =>
    [...conteudo.querySelectorAll("input:checked")].map((caixa) => caixa.value);

  tipos.forEach((tipo) => {
    const [nome, descrever] = TIPOS[tipo];
    const rotulo = conteudo.appendChild(document.createElement("label"));
    const caixa = rotulo.appendChild(document.createElement("input"));
    caixa.type = "checkbox";
    caixa.value = tipo;
    rotulo.append(` ${nome}: ${sobras[tipo].length}`);
    conteudo.appendChild(
      criarQuadro(
        "Ver os registros",
        sobras[tipo].map((doc) => descrever(doc.data()))
      )
    );
  });
  if (aConferir.length > 0) {
    const subtitulo = conteudo.appendChild(document.createElement("h4"));
    subtitulo.textContent = "Só para conferência (não são apagados aqui)";
    subtitulo.style.margin = "16px 0 8px";
    aConferir.forEach(({ titulo, orientacao, itens }) =>
      conteudo.appendChild(
        criarQuadro(`${titulo}: ${itens.length}`, itens, orientacao)
      )
    );
  }

  const paragrafos = [
    tipos.length > 0
      ? "Estes registros pertencem a processos, investigações ou devedores que já foram excluídos. Confira e marque os tipos que deseja apagar."
      : "Não há sobras a apagar.",
  ];
  if (historicoRecusado)
    paragrafos.push(
      "Atenção: o histórico de valores não foi conferido, porque as regras do banco recusaram a consulta."
    );
  const escolheu = await abrirJanela({
    titulo: "Limpar Sobras de Exclusões",
    paragrafos,
    conteudo,
    botoes:
      tipos.length > 0
        ? [
            { texto: "Cancelar", valor: false, classe: "btn-secondary" },
            {
              texto: "Continuar",
              valor: true,
              preparar: (botao) =>
                habilitarQuando(botao, conteudo, () => marcados().length > 0),
            },
          ]
        : [{ texto: "Fechar", valor: false, classe: "btn-secondary" }],
  });
  return escolheu ? marcados() : null;
}

/** Baixa a cópia dos registros. @returns {string} O nome do arquivo. */
function baixarCopia(sobras, tipos) {
  const nome = `sobras-sasif-${carimboDeHora()}.json`;
  const conteudo = {
    _info: {
      sistema: "SASIF",
      tipo: "sobras de exclusões (só para consulta)",
      projeto: db.app.options.projectId,
      geradoEm: new Date().toISOString(),
    },
    sobras: Object.fromEntries(
      tipos.map((tipo) => [
        tipo,
        sobras[tipo].map((doc) => ({
          caminho: doc.ref.path,
          ...marcarDatas(doc.data()),
        })),
      ])
    ),
  };
  downloadBackupFile(JSON.stringify(conteudo, null, 2), nome);
  return nome;
}

function confirmarLimpeza(sobras, tipos, nomeDaCopia) {
  const conteudo = document.createElement("label");
  conteudo.innerHTML = `<input type="checkbox"> Conferi que o arquivo acima foi salvo neste computador.`;
  const paragrafos = [
    `Serão apagados PERMANENTEMENTE: ${tipos
      .map((tipo) => `${TIPOS[tipo][0]} (${sobras[tipo].length})`)
      .join("; ")}.`,
    `Uma cópia dos registros foi guardada no arquivo "${nomeDaCopia}", só para consulta: ele não pode ser usado na restauração.`,
  ];
  if (tipos.includes("anexos"))
    paragrafos.push("Os arquivos anexos não estão na cópia e não poderão ser recuperados.");
  return abrirJanela({
    titulo: "Confirmar a limpeza",
    paragrafos,
    conteudo,
    botoes: [
      { texto: "Cancelar", valor: false, classe: "btn-secondary" },
      {
        texto: "Apagar agora",
        valor: true,
        preparar: (botao) =>
          habilitarQuando(
            botao,
            conteudo,
            () => conteudo.querySelector("input").checked
          ),
      },
    ],
  });
}

/**
 * Apaga os arquivos dos anexos. O que falhar mantém o registro, para que a
 * limpeza possa ser repetida.
 * @returns {Promise<object[]>} Os anexos cujo registro já pode ser apagado.
 */
async function apagarArquivosDosAnexos(anexos) {
  const liberados = [];
  for (const [i, doc] of anexos.entries()) {
    updateLoadingOverlay(
      Math.round((i / anexos.length) * 100),
      `Apagando os arquivos: ${i} / ${anexos.length}...`
    );
    if (!navigator.onLine) break;
    try {
      const { storagePath } = doc.data();
      if (storagePath) await apagarArquivo(storagePath);
      liberados.push(doc);
    } catch (error) {
      console.error("Erro ao apagar o arquivo de um anexo:", error);
    }
  }
  return liberados;
}

export async function limparSobras() {
  let apagando = false;
  try {
    showLoadingOverlay("Procurando as sobras...");
    const levantado = await levantarSobras();
    hideLoadingOverlay();
    const tipos = await escolherTipos(levantado);
    if (!tipos) return;
    const nomeDaCopia = baixarCopia(levantado.sobras, tipos);
    if (!(await confirmarLimpeza(levantado.sobras, tipos, nomeDaCopia))) return;

    // Só apaga o que consta da cópia e continua sem dono.
    showLoadingOverlay("Conferindo de novo...");
    const { sobras } = await levantarSobras();
    const aApagar = (tipo) => {
      const naCopia = new Set(levantado.sobras[tipo].map((doc) => doc.ref.path));
      return sobras[tipo].filter((doc) => naCopia.has(doc.ref.path));
    };
    apagando = true;
    const documentos = tipos.filter((tipo) => tipo !== "anexos").flatMap(aApagar);
    await apagarCaminhos(documentos.map((doc) => doc.ref.path), "Apagando");
    let arquivosMantidos = 0;
    if (tipos.includes("anexos")) {
      const anexos = aApagar("anexos");
      const liberados = await apagarArquivosDosAnexos(anexos);
      await apagarCaminhos(liberados.map((doc) => doc.ref.path), "Apagando");
      documentos.push(...liberados);
      arquivosMantidos = anexos.length - liberados.length;
    }
    if (arquivosMantidos > 0)
      showToast(
        `${documentos.length} registro(s) apagado(s). ${arquivosMantidos} anexo(s) foram mantidos, porque o arquivo não pôde ser apagado. Repita a limpeza mais tarde.`,
        "error",
        null
      );
    else showToast(`${documentos.length} registro(s) apagado(s).`, "success");
  } catch (error) {
    console.error("Erro na limpeza das sobras:", error);
    showToast(
      `${
        apagando
          ? "A limpeza não foi concluída. Parte das sobras pode já ter sido apagada."
          : "Não foi possível conferir as sobras. Nada foi apagado."
      } ${explicarErro(error)} Basta tentar de novo.`,
      "error",
      null
    );
  } finally {
    hideLoadingOverlay();
  }
}
