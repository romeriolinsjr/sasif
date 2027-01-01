// ==================================================================
// Módulo: utils.js
// Responsabilidade: Funções de utilidade "puras" (formatação, máscaras, cálculos).
// ==================================================================

/**
 * Converte de forma segura um campo de data do Firestore para um objeto Date do JavaScript.
 * Lida tanto com o tipo Timestamp (correto) quanto com o objeto Map (restaurado incorretamente).
 * @param {object} firestoreDate - O campo de data do Firestore (pode ser Timestamp ou Map).
 * @returns {Date|null} Um objeto Date ou null se a entrada for inválida.
 */
export function getSafeDate(firestoreDate) {
  // Se for um Timestamp válido (tem a função toDate), usa-a.
  if (firestoreDate && typeof firestoreDate.toDate === "function") {
    return firestoreDate.toDate();
  }
  // Se for um objeto Map (vindo de um backup restaurado) com a estrutura que conhecemos
  if (firestoreDate && typeof firestoreDate.seconds === "number") {
    return new Date(firestoreDate.seconds * 1000);
  }
  // Se não for nenhum dos dois, retorna null para evitar erros.
  return null;
}

/**
 * Prepara um texto do banco para entrar no HTML, em campos, atributos e
 * conteúdo, exatamente como foi digitado. Sem isso, as aspas duplas cortam o
 * texto do campo, e salvar grava o texto incompleto. Usar em todo texto exibido,
 * só ao montar a tela, nunca ao gravar.
 * @param {*} texto O texto como está no banco.
 * @returns {string} O texto preparado; vazio se não houver texto.
 */
export function escaparTexto(texto) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Monta o atributo "href" do link de um anexo. Só aceita endereços da internet;
 * qualquer outro fica sem o atributo, e o link não abre.
 * @param {string} endereco O endereço gravado no banco.
 * @returns {string} O atributo pronto; vazio se o endereço não servir.
 */
export function hrefDoAnexo(endereco) {
  return /^https?:\/\//i.test(endereco || "")
    ? `href="${escaparTexto(endereco)}"`
    : "";
}

/**
 * Aplica a máscara de CNPJ a um campo de input.
 * @param {HTMLInputElement} input O elemento do formulário.
 */
export function maskCNPJ(input) {
  let value = input.value.replace(/\D/g, "").substring(0, 14);
  value = value.replace(/^(\d{2})(\d)/, "$1.$2");
  value = value.replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3");
  value = value.replace(/\.(\d{3})(\d)/, ".$1/$2");
  value = value.replace(/(\d{4})(\d)/, "$1-$2");
  input.value = value;
}

/**
 * Formata um CNPJ numérico (string de 14 dígitos) para exibição.
 * @param {string} cnpj A string de 14 dígitos.
 * @returns {string} O CNPJ formatado.
 */
export function formatCNPJForDisplay(cnpj) {
  if (!cnpj || cnpj.length !== 14) return cnpj;
  return cnpj.replace(
    /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
    "$1.$2.$3/$4-$5"
  );
}

/**
 * Aplica a máscara de número de processo a um campo de input.
 * @param {HTMLInputElement} input O elemento do formulário.
 */
export function maskProcesso(input) {
  let v = input.value.replace(/\D/g, "").substring(0, 20);
  if (v.length > 16) {
    v = `${v.slice(0, 7)}-${v.slice(7, 9)}.${v.slice(9, 13)}.${v.slice(
      13,
      14
    )}.${v.slice(14, 16)}.${v.slice(16, 20)}`;
  } else if (v.length > 14) {
    v = `${v.slice(0, 7)}-${v.slice(7, 9)}.${v.slice(9, 13)}.${v.slice(
      13,
      14
    )}.${v.slice(14, 16)}`;
  } else if (v.length > 13) {
    v = `${v.slice(0, 7)}-${v.slice(7, 9)}.${v.slice(9, 13)}.${v.slice(
      13,
      14
    )}`;
  } else if (v.length > 9) {
    v = `${v.slice(0, 7)}-${v.slice(7, 9)}.${v.slice(9, 13)}`;
  } else if (v.length > 7) {
    v = `${v.slice(0, 7)}-${v.slice(7, 9)}`;
  }
  input.value = v;
}

/**
 * Formata um número de processo numérico (string de 20 dígitos) para exibição.
 * @param {string} numero A string de 20 dígitos.
 * @returns {string} O número do processo formatado.
 */
export function formatProcessoForDisplay(numero) {
  if (!numero || numero.length !== 20) return numero;
  return numero.replace(
    /^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/,
    "$1-$2.$3.$4.$5.$6"
  );
}

/**
 * Formata um número para o padrão de moeda brasileira (BRL).
 * @param {number} value O valor numérico.
 * @returns {string} O valor formatado como moeda.
 */
export function formatCurrency(value) {
  if (typeof value !== "number") return "R$ 0,00";
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Prazo entre análises, em dias, de cada nível de prioridade (regra única). */
export const PRAZOS_DE_ANALISE = { 1: 30, 2: 45, 3: 60 };

/**
 * Calcula o status da análise de um devedor com base na data da última análise e nível de prioridade.
 * @param {object} devedor O objeto do devedor.
 * @returns {{status: string, text: string}} Objeto com a classe CSS e o texto do status.
 */
export function getAnaliseStatus(devedor) {
  const zerarHora = (data) => {
    if (!data) return null; // Adiciona verificação para data nula
    data.setHours(0, 0, 0, 0);
    return data;
  };

  const hoje = zerarHora(new Date());

  // Tenta obter a data de criação de forma segura
  const dataCriacaoObj = getSafeDate(devedor.criadoEm);

  // Tenta obter a data da última análise de forma segura
  const dataUltimaAnaliseObj = getSafeDate(devedor.dataUltimaAnalise);

  if (!dataUltimaAnaliseObj) {
    if (dataCriacaoObj) {
      const dataCriacao = zerarHora(dataCriacaoObj);
      const diffTime = hoje - dataCriacao;
      const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
      const plural = diffDays === 1 ? "dia" : "dias";

      if (diffDays <= 0) {
        return { status: "status-expired", text: "Pendente (hoje)" };
      }
      return {
        status: "status-expired",
        text: `Pendente há ${diffDays} ${plural}`,
      };
    }
    return { status: "status-expired", text: "Pendente" };
  }

  const prazoDias = PRAZOS_DE_ANALISE[devedor.nivelPrioridade];

  const dataUltima = zerarHora(dataUltimaAnaliseObj);
  const dataVencimento = new Date(dataUltima);
  dataVencimento.setDate(dataVencimento.getDate() + prazoDias);

  const diffTime = dataVencimento - hoje;
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    const diasVencidos = Math.abs(diffDays);
    const pluralVencido = diasVencidos === 1 ? "dia" : "dias";
    return {
      status: "status-expired",
      text: `Vencido há ${diasVencidos} ${pluralVencido}`,
    };
  }

  if (diffDays === 0) {
    return { status: "status-warning", text: `Vence hoje` };
  }

  const pluralVence = diffDays === 1 ? "dia" : "dias";
  if (diffDays <= 7) {
    return {
      status: "status-warning",
      text: `Vence em ${diffDays} ${pluralVence}`,
    };
  }

  return { status: "status-ok", text: `Vence em ${diffDays} ${pluralVence}` };
}

/**
 * Aplica máscara de CPF ou CNPJ a um campo de input, dependendo do tipo de pessoa.
 * @param {HTMLInputElement} input O elemento do formulário.
 * @param {'fisica' | 'juridica'} tipoPessoa O tipo de pessoa.
 */
export function maskDocument(input, tipoPessoa) {
  let value = input.value.replace(/\D/g, "");
  if (tipoPessoa === "juridica") {
    value = value.substring(0, 14);
    value = value.replace(/^(\d{2})(\d)/, "$1.$2");
    value = value.replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3");
    value = value.replace(/\.(\d{3})(\d)/, ".$1/$2");
    value = value.replace(/(\d{4})(\d)/, "$1-$2");
  } else {
    value = value.substring(0, 11);
    value = value.replace(/(\d{3})(\d)/, "$1.$2");
    value = value.replace(/(\d{3})(\d)/, "$1.$2");
    value = value.replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  }
  input.value = value;
}

/**
 * Formata um CPF ou CNPJ numérico para exibição.
 * @param {string} doc A string de 11 (CPF) ou 14 (CNPJ) dígitos.
 * @returns {string} O documento formatado.
 */
export function formatDocumentForDisplay(doc) {
  if (!doc) return "Não informado";
  doc = doc.replace(/\D/g, "");
  if (doc.length === 11) {
    return doc.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  }
  if (doc.length === 14) {
    return doc.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
  }
  return doc;
}

/**
 * Calcula o status de um prazo e retorna o texto e a classe CSS para exibição no padrão "bolinha + texto".
 * @param {object} firestoreDate - O campo de data do Firestore (pode ser Timestamp ou Map).
 * @returns {{text: string, statusClass: string}} Objeto com o texto para exibição e a classe CSS de status para a bolinha.
 */
export function getPrazoStatus(firestoreDate) {
  if (!firestoreDate) {
    return { text: "Sem prazo", statusClass: "" };
  }

  const prazoDate = getSafeDate(firestoreDate);
  if (!prazoDate) {
    return { text: "Data inválida", statusClass: "status-expired" }; // Vermelho para erro
  }

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  prazoDate.setHours(0, 0, 0, 0);

  const diffTime = prazoDate.getTime() - hoje.getTime();
  const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    const diasAbs = Math.abs(diffDays);
    const plural = diasAbs === 1 ? "dia" : "dias";
    return {
      text: `Vencido há ${diasAbs} ${plural}`,
      statusClass: "status-expired",
    };
  }

  if (diffDays === 0) {
    return { text: "Retorno hoje", statusClass: "status-warning" };
  }

  const plural = diffDays === 1 ? "dia" : "dias";
  return {
    text: `Retorno em ${diffDays} ${plural}`,
    statusClass: "status-ok",
  };
}

// ==================================================================
// CARREGAMENTO DE IMAGEM PARA PDF
// ==================================================================

/**
 * Carrega uma imagem de uma URL e a converte para o formato Base64.
 * Essencial para embutir imagens em PDFs gerados com jsPDF.
 * Usa um cache interno para evitar downloads repetidos da mesma imagem.
 * @param {string} url - O caminho para a imagem (ex: 'images/logo.png').
 * @returns {Promise<string>} Uma Promise que resolve com a string Base64 da imagem.
 */
let imageCache = null; // Cache para a imagem da logo

export function loadImageAsBase64(url) {
  // Se a imagem já estiver em cache, retorna a versão em cache imediatamente.
  if (imageCache) {
    return Promise.resolve(imageCache);
  }

  // Se não, busca a imagem na rede.
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.onload = function () {
      const reader = new FileReader();
      reader.onloadend = function () {
        imageCache = reader.result; // Armazena o resultado no cache
        resolve(reader.result);
      };
      reader.onerror = reject;
      reader.readAsDataURL(xhr.response);
    };
    xhr.onerror = reject;
    xhr.open("GET", url);
    xhr.responseType = "blob";
    xhr.send();
  });
}

/**
 * Põe os processos de um devedor na ordem da lista: por exequente, com os
 * pilotos antes dos autônomos e os mais novos primeiro. Os que não têm
 * exequente válido vêm no início. Regra única, usada na lista e nas exportações.
 * @param {object[]} processos - Todos os processos do mesmo devedor.
 * @param {object[]} exequentes - Os exequentes cadastrados.
 * @returns {{principais: object[], apensosPorPiloto: Map<string, object[]>}}
 */
export function ordenarProcessos(processos, exequentes) {
  const getNomeDoExequente = (processo) =>
    exequentes.find((ex) => ex.id === processo.exequenteId)?.nome || "";

  const getPartesDoNumero = ({ numeroProcesso: numero }) =>
    !numero || numero.length !== 20
      ? { ano: "0", cabeca: "0" } // Retorno seguro para dados inválidos
      : { ano: numero.substring(9, 13), cabeca: numero.substring(0, 7) };

  const compararNumeros = (a, b) => {
    const partesA = getPartesDoNumero(a);
    const partesB = getPartesDoNumero(b);
    return (
      partesB.ano.localeCompare(partesA.ano) ||
      partesB.cabeca.localeCompare(partesA.cabeca)
    );
  };

  // Atenção: 'autônomo' é gravado com acento
  const ordemDoTipo = { piloto: 1, autônomo: 2 };
  const principais = processos
    .filter((p) => ordemDoTipo[p.tipoProcesso])
    .sort(
      (a, b) =>
        getNomeDoExequente(a).localeCompare(getNomeDoExequente(b)) ||
        ordemDoTipo[a.tipoProcesso] - ordemDoTipo[b.tipoProcesso] ||
        compararNumeros(a, b)
    );

  const apensosPorPiloto = new Map();
  processos
    .filter((p) => p.tipoProcesso === "apenso")
    .sort(compararNumeros)
    .forEach((apenso) => {
      const pilotoId = apenso.processoPilotoId;
      if (!apensosPorPiloto.has(pilotoId)) apensosPorPiloto.set(pilotoId, []);
      apensosPorPiloto.get(pilotoId).push(apenso);
    });

  return { principais, apensosPorPiloto };
}

/**
 * Informa por que um processo não tem lugar na lista do devedor: apenso sem
 * piloto válido ou tipo desconhecido. Regra única, usada na lista e nas
 * exportações.
 * @param {object} processo - O processo a conferir.
 * @param {object[]} processosDoDevedor - Todos os processos do mesmo devedor.
 * @returns {string} O problema, ou texto vazio se não houver.
 */
export function getProblemaDeVinculo(processo, processosDoDevedor) {
  const tipo = processo.tipoProcesso;
  if (tipo === "piloto" || tipo === "autônomo") return "";
  if (tipo !== "apenso") return "tipo inválido";
  const temPiloto = processosDoDevedor.some(
    (p) => p.id === processo.processoPilotoId && p.tipoProcesso === "piloto"
  );
  return temPiloto ? "" : "sem piloto válido";
}

/**
 * Diz se uma tarefa vale no mês indicado, conforme o início ("criadoEm") e o
 * fim da recorrência. Não confere a data alvo da tarefa única.
 * @param {object} tarefa - A tarefa, como está no banco.
 * @param {Date} mes - Qualquer dia do mês a conferir.
 */
export function tarefaValeNoMes(tarefa, mes) {
  const inicioDoMes = new Date(mes.getFullYear(), mes.getMonth(), 1);
  const inicio = getSafeDate(tarefa.criadoEm);
  if (
    inicio &&
    inicioDoMes < new Date(inicio.getFullYear(), inicio.getMonth(), 1)
  )
    return false;
  const fim = getSafeDate(tarefa.recorrenciaTerminaEm);
  return !(fim && inicioDoMes > fim);
}

/**
 * Fase da investigação para exibição. "Aguardando julgamento" não é gravada:
 * depende da data da última audiência cadastrada.
 * @param {object} investigacao - A investigação, com o "id".
 * @param {Array<object>} audiencias - Audiências, desta e de outras investigações.
 */
export function getFaseDaInvestigacao(investigacao, audiencias) {
  if (investigacao.isSuspended) return "Suspenso";
  const fase = investigacao.faseAtual || "Indefinida";
  if (fase !== "Aguardando audiência") return fase;
  const datas = audiencias
    .filter((aud) => aud.investigacaoId === investigacao.id)
    .map((aud) => getSafeDate(aud.dataHora))
    .filter(Boolean);
  const agora = new Date();
  return datas.length > 0 && datas.every((data) => data < agora)
    ? "Aguardando julgamento"
    : fase;
}

/**
 * Data-limite do encaminhamento e o seu alerta, que só existe para o pendente
 * vencido ou que vence em até 7 dias.
 * @param {object} encaminhamento - "dataLimite" é um texto AAAA-MM-DD.
 * @returns {{data: string, alerta: string, statusClass: string} | null}
 */
export function getDataLimiteInfo(encaminhamento) {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(
    encaminhamento.dataLimite || ""
  );
  if (!partes) return null;
  const [, ano, mes, dia] = partes;
  const info = { data: `${dia}/${mes}/${ano}`, alerta: "", statusClass: "" };
  if (encaminhamento.status === "cumprido") return info;

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const dias = Math.round(
    (new Date(ano, mes - 1, dia) - hoje) / (1000 * 60 * 60 * 24)
  );
  const quantidade = `${Math.abs(dias)} ${
    Math.abs(dias) === 1 ? "dia" : "dias"
  }`;
  if (dias < 0) {
    info.alerta = `Vencido há ${quantidade}`;
    info.statusClass = "status-expired";
  } else if (dias <= 7) {
    info.alerta = dias === 0 ? "Vence hoje" : `Vence em ${quantidade}`;
    info.statusClass = "status-warning";
  }
  return info;
}

const LIMITE_DE_DIAS_SEM_BACKUP = 7;

/**
 * Dias de calendário desde o backup, se ele for antigo. Regra única do limite.
 * @param {Date} data
 * @returns {number} Zero, se o backup não for antigo.
 */
export function getDiasDeBackupAntigo(data) {
  const dia = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const dias = Math.round((dia(new Date()) - dia(data)) / 86400000);
  return dias > LIMITE_DE_DIAS_SEM_BACKUP ? dias : 0;
}

/**
 * Aviso de backup antigo, em dias de calendário.
 * @param {Date|null|undefined} ultimoBackup null: nunca feito; undefined: não
 *   foi possível ler, caso em que não há aviso, para não dar alarme falso.
 * @returns {string|null} O texto do aviso, ou null, se não houver.
 */
export function getAvisoDeBackup(ultimoBackup) {
  if (ultimoBackup === undefined) return null;
  if (ultimoBackup === null) return "Não há registro de backup.";
  const dias = getDiasDeBackupAntigo(ultimoBackup);
  return dias > 0 ? `O último backup foi feito há ${dias} dias.` : null;
}

/** Chave do mês em "historicoCumprimentos" (AAAA-MM). */
export function getChaveDoMes(data) {
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(
    2,
    "0"
  )}`;
}

/**
 * Data da tarefa recorrente no mês indicado. Se o mês não tiver o dia da
 * tarefa (29, 30 ou 31), vale o último dia dele.
 */
export function getDataDaRecorrente(tarefa, mes) {
  const ano = mes.getFullYear();
  const ultimoDia = new Date(ano, mes.getMonth() + 1, 0).getDate();
  const dia = getSafeDate(tarefa.dataAlvo).getUTCDate();
  return new Date(ano, mes.getMonth(), Math.min(dia, ultimoDia));
}

/**
 * Data do cálculo informada em "Atualizar", que é gravada à meia-noite em ponto.
 * Nas demais gravações do valor (cadastro, edição e antiga importação), a data
 * é o momento da gravação, e não a do cálculo.
 * @param {*} data - A data gravada com o valor.
 * @returns {Date|null} A data, ou null, se não tiver sido informada.
 */
export function getDataDoCalculoInformada(data) {
  const dataObj = getSafeDate(data);
  if (!dataObj) return null;
  const meiaNoite = new Date(dataObj);
  meiaNoite.setHours(0, 0, 0, 0);
  return dataObj.getTime() === meiaNoite.getTime() ? dataObj : null;
}

/** Valor da dívida do processo. "valorDivida" é o formato antigo. */
export function getValorDaDivida(processo) {
  return (
    (processo.valorAtual ? processo.valorAtual.valor : processo.valorDivida) ||
    0
  );
}

/**
 * Soma as dívidas e conta os processos. Os extintos ficam fora do valor e da
 * quantidade. Os baixados entram: são os apensos, cuja dívida continua sendo
 * cobrada no piloto. Regra única, usada na página do devedor e no painel dos
 * Grandes Devedores.
 * @param {object[]} processos - Os processos a somar.
 * @returns {{total: number, quantidade: number, extintos: number,
 *   porExequente: {exequenteId: string, valor: number, quantidade: number}[]}}
 */
export function somarDividas(processos) {
  const somados = processos.filter((p) => p.status !== "Extinto");
  const porExequente = new Map();
  somados.forEach((processo) => {
    const { exequenteId } = processo;
    if (!exequenteId) return;
    if (!porExequente.has(exequenteId))
      porExequente.set(exequenteId, { exequenteId, valor: 0, quantidade: 0 });
    const soma = porExequente.get(exequenteId);
    soma.valor += getValorDaDivida(processo);
    soma.quantidade += 1;
  });
  const lista = [...porExequente.values()];
  return {
    total: lista.reduce((total, { valor }) => total + valor, 0),
    quantidade: somados.length,
    extintos: processos.length - somados.length,
    porExequente: lista,
  };
}

/**
 * Situação da cobrança da dívida. O apenso segue o piloto, porque é baixado e a
 * dívida dele é cobrada lá. Fica em "conferir" o que não se enquadra: apenso sem
 * piloto válido ou de piloto extinto ou baixado e processo baixado que não é
 * apenso.
 * @param {object} processo - O processo, que não deve estar extinto.
 * @param {object[]} processosDoDevedor - Todos os processos do mesmo devedor.
 * @returns {"cobranca"|"suspensa"|"conferir"}
 */
export function getSituacaoDaCobranca(processo, processosDoDevedor) {
  const referencia =
    processo.tipoProcesso === "apenso"
      ? processosDoDevedor.find(
          (p) => p.id === processo.processoPilotoId && p.tipoProcesso === "piloto"
        )
      : processo;
  if (!referencia) return "conferir";
  const status = referencia.status || "Ativo";
  if (status === "Ativo") return "cobranca";
  return status === "Suspenso" ? "suspensa" : "conferir";
}

/** Texto para comparar nomes: sem maiúsculas, acentos nem espaços a mais. */
export function simplificarTexto(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Números das CDAs, sem pontuação, como a busca os procura. O "e" só separa se
 * tiver espaço dos dois lados; sem isso, pode ser letra do próprio número.
 */
export function getCdasNormalizadas(cdas) {
  return String(cdas || "")
    .split(/[,;\n]|\s+e\s+/i)
    .map((cda) => cda.replace(/\D/g, ""))
    .filter((cda) => cda.length > 0);
}

/**
 * Situação do incidente e a cor dela. "Em Andamento" e "Concluído" são o
 * formato antigo de "Ativo" e "Inativo".
 */
export function getStatusDoIncidente(incidente) {
  return incidente.status === "Ativo" || incidente.status === "Em Andamento"
    ? { texto: "Ativo", classe: "status-ativo" }
    : { texto: "Inativo", classe: "status-baixado" };
}
