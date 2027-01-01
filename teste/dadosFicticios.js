// ==================================================================
// AMBIENTE DE TESTE: dadosFicticios.js
// Responsabilidade: Apagar e recriar os dados fictícios do projeto de teste.
// Nunca é carregado no endereço publicado.
// ATENÇÃO: o repositório é público. Usar somente dados inventados.
// ==================================================================

import { EM_PRODUCAO } from "../modules/ambiente.js";
import {
  showToast,
  showLoadingOverlay,
  updateLoadingOverlay,
  hideLoadingOverlay,
} from "../modules/ui.js";
import { digitoNaoConfere, reconhecerCdas } from "../modules/cdas.js";
import { getCdasNormalizadas } from "../modules/utils.js";
import { urlDoAnexoSimulado } from "./storageSimulado.js";

const PROJETO_DE_TESTE = "sasif-teste";
const TAMANHO_DO_LOTE = 400;

/** Interrompe tudo se a conexão não for com o projeto de teste. */
function exigirBancoDeTeste(db) {
  if (EM_PRODUCAO || db.app.options.projectId !== PROJETO_DE_TESTE)
    throw new Error("Operação bloqueada: o banco em uso não é o de teste.");
}

/** Acrescenta o cartão à página "Gerenciamento de Dados". */
export function adicionarCartaoDadosFicticios(db, colecoes) {
  const grade = document
    .getElementById("limpar-sobras")
    ?.closest(".settings-grid");
  if (!grade || document.getElementById("recriar-dados-ficticios")) return;

  const cartao = document.createElement("div");
  cartao.className = "setting-card";
  cartao.id = "recriar-dados-ficticios";
  cartao.innerHTML = `
    <h3>Recriar Dados Fictícios</h3>
    <p>Apaga os dados do ambiente de teste e grava o conjunto fictício padrão.</p>`;
  cartao.addEventListener("click", () => recriarDadosFicticios(db, colecoes));
  grade.appendChild(cartao);
}

async function recriarDadosFicticios(db, colecoes) {
  if (
    !confirm(
      `Todos os dados do projeto ${db.app.options.projectId} serão apagados e substituídos pelo conjunto fictício padrão. As contas e os perfis serão mantidos.\n\nDeseja continuar?`
    )
  )
    return;

  showLoadingOverlay("Preparando os dados fictícios...");
  try {
    exigirBancoDeTeste(db);

    // Tudo é montado e lido antes de apagar qualquer coisa.
    const contas = await db.collection("usuarios").get();
    const novos = montarDadosFicticios(contas.docs.map((doc) => doc.id));
    const antigos = await listarDocumentos(db, colecoes);

    await gravarEmLotes(db, antigos, "Apagando", (lote, ref) =>
      lote.delete(ref)
    );
    await gravarEmLotes(db, novos, "Gravando", (lote, { caminho, dados }) =>
      lote.set(db.doc(caminho), dados)
    );
    showToast(`Dados fictícios recriados: ${novos.length} registros.`);
  } catch (error) {
    console.error("Erro ao recriar os dados fictícios:", error);
    showToast(
      `Os dados fictícios não foram recriados por completo: ${error.message}`,
      "error",
      null
    );
  } finally {
    hideLoadingOverlay();
  }
}

/** Lista o que será apagado: todas as coleções do sistema, menos as contas. */
async function listarDocumentos(db, colecoes) {
  const referencias = [];
  for (const nome in colecoes) {
    if (nome === "usuarios") continue;
    const { docs } = await db.collection(nome).get();
    for (const doc of docs) {
      const internas = await Promise.all(
        Object.keys(colecoes[nome]).map((sub) =>
          doc.ref.collection(sub).get()
        )
      );
      internas.forEach((snap) =>
        snap.docs.forEach((d) => referencias.push(d.ref))
      );
      referencias.push(doc.ref);
    }
  }
  return referencias;
}

async function gravarEmLotes(db, itens, acao, adicionarAoLote) {
  for (let i = 0; i < itens.length; i += TAMANHO_DO_LOTE) {
    exigirBancoDeTeste(db);
    updateLoadingOverlay(
      Math.round((i / itens.length) * 100),
      `${acao}: ${i} / ${itens.length} registros...`
    );
    const lote = db.batch();
    itens
      .slice(i, i + TAMANHO_DO_LOTE)
      .forEach((item) => adicionarAoLote(lote, item));
    await lote.commit();
  }
}

/** CDA inventada, no formato mais comum, com o dígito verificador certo. */
export function montarCdaValida(sequencia, ano = 25) {
  const base = `41 4 ${ano} ${String(sequencia).padStart(6, "0")}-`;
  for (let digito = 0; digito < 100; digito++) {
    const cda = base + String(digito).padStart(2, "0");
    if (!digitoNaoConfere(reconhecerCdas(cda)[0])) return cda;
  }
  return base;
}

// ==================================================================
// CONJUNTO FICTÍCIO
// ==================================================================

/**
 * Monta a lista de documentos. As datas são relativas ao dia da recriação,
 * para que os prazos e alertas apareçam sempre nas mesmas situações.
 * @param {string[]} uids Contas de teste: cada uma recebe suas tarefas.
 */
function montarDadosFicticios(uids) {
  const lista = [];
  const agora = new Date();
  const ts = (data) => firebase.firestore.Timestamp.fromDate(data);
  /** Data a tantos dias de hoje (negativo = passado). */
  const emDias = (dias, hora = 0, minuto = 0) =>
    ts(
      new Date(
        agora.getFullYear(),
        agora.getMonth(),
        agora.getDate() + dias,
        hora,
        minuto
      )
    );
  /** Dia fixo, a tantos meses do mês atual. */
  const emMeses = (meses, dia) =>
    ts(new Date(agora.getFullYear(), agora.getMonth() + meses, dia));
  const chaveDoMes = (meses) => {
    const d = new Date(agora.getFullYear(), agora.getMonth() + meses, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  };
  const textoData = (dias) => {
    const d = emDias(dias).toDate();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
      2,
      "0"
    )}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const numero = (sequencia, ano) =>
    `${String(sequencia).padStart(7, "0")}00${ano}4058400`;
  const cnpj = (n) => String(n).padStart(14, "0");
  const add = (caminho, dados) => lista.push({ caminho, dados });

  // --- Exequentes e motivos ---
  add("exequentes/exeq-a", {
    nome: "Fazenda Exemplo",
    cnpj: cnpj(101),
    criadoEm: emDias(-400),
  });
  add("exequentes/exeq-b", {
    nome: "Autarquia Exemplo",
    cnpj: cnpj(102),
    criadoEm: emDias(-400),
  });
  add("exequentes/exeq-c", {
    nome: "Conselho Exemplo",
    cnpj: cnpj(103),
    criadoEm: emDias(-400),
  });
  add("motivos_suspensao/motivo-parcelamento", {
    descricao: "Parcelamento",
    criadoEm: emDias(-400),
  });
  add("motivos_suspensao/motivo-embargos", {
    descricao: "Embargos à execução",
    criadoEm: emDias(-400),
  });

  // --- Grandes devedores ---
  const devedor = (id, n, razaoSocial, nivelPrioridade, extras = {}) =>
    add(`grandes_devedores/${id}`, {
      razaoSocial,
      cnpj: cnpj(n),
      nomeFantasia: "",
      nivelPrioridade,
      observacoes: "",
      criadoEm: emDias(-200),
      uidUsuario: uids[0] || "conta-ficticia",
      ...extras,
    });
  devedor("dev-exemplo", 1, "Empresa Exemplo Ltda.", 1, {
    nomeFantasia: "Exemplo",
    observacoes:
      "Um piloto por exequente e dois pilotos para a Fazenda Exemplo.",
    dataUltimaAnalise: emDias(-40), // Vencida há 10 dias
  });
  devedor("dev-industria", 2, "Indústria Fictícia S.A.", 1, {
    observacoes: "Mais de dez processos do mesmo exequente.",
    dataUltimaAnalise: emDias(-27), // Vence em 3 dias
  });
  devedor("dev-comercio", 3, "Comércio Modelo Ltda.", 2, {
    observacoes: "Registros em formatos antigos.",
    dataUltimaAnalise: emDias(-5), // Em dia
  });
  devedor("dev-transportes", 4, "Transportes Imaginários Ltda.", 3, {
    observacoes: "Nunca analisado e sem processos.",
    criadoEm: emDias(-20),
  });
  devedor("dev-construtora", 5, "Construtora Hipotética S.A.", 3, {
    nomeFantasia: "Hipotética",
    observacoes: "Tem demanda estrutural e piloto extinto.",
    dataUltimaAnalise: emDias(-60), // Vence hoje
  });

  // Os dois seguintes servem ao arquivo de conferência (arquivoFicticio.js)
  devedor("dev-conferencia", 6, "Conferência Modelo Ltda.", 2, {
    observacoes:
      "Devedor fictício para comparar o arquivo de conferência.\nTem CDAs em todos os formatos.",
    dataUltimaAnalise: emDias(-3),
  });
  devedor("dev-volume", 7, "Volume Fictício S.A.", 3, {
    observacoes: "Duzentos processos, para testar listas longas.",
    dataUltimaAnalise: emDias(-3),
  });

  // Mesmo CNPJ: no arquivo de atualização, este devedor deve ficar impedido
  [1, 2].forEach((n) =>
    devedor(`dev-repetido-${n}`, 8, `CNPJ Repetido Fictício ${n} Ltda.`, 3, {
      observacoes: "Cadastrado duas vezes de propósito, com o mesmo CNPJ.",
      dataUltimaAnalise: emDias(-3),
    })
  );

  // --- Processos ---
  const processo = (id, devedorId, exequenteId, num, tipo, valor, extras) => {
    const cda = num.slice(0, 7);
    add(`processos/${id}`, {
      devedorId,
      exequenteId,
      numeroProcesso: num,
      tipoProcesso: tipo,
      processoPilotoId: null,
      status: "Ativo",
      motivoSuspensaoId: null,
      cdas: `CDA ${cda}-01, CDA ${cda}-02`,
      cdasNormalizadas: [`${cda}01`, `${cda}02`],
      valorAtual: { valor, data: emDias(-30) },
      criadoEm: emDias(-180),
      uidUsuario: uids[0] || "conta-ficticia",
      ...extras,
    });
  };
  const apensoDe = (processoPilotoId) => ({
    processoPilotoId,
    status: "Baixado",
  });

  const N = {
    pilotoSuspenso: numero(1, 2015),
    pilotoAtivo: numero(4, 2020),
    pilotoB: numero(6, 2018),
    autonomo: numero(8, 2023),
    pilotoExtinto: numero(41, 2012),
  };
  // Primeiro grupo da Fazenda: suspenso por parcelamento
  processo(
    "proc-1", "dev-exemplo", "exeq-a", N.pilotoSuspenso, "piloto", 1500000,
    { status: "Suspenso", motivoSuspensaoId: "motivo-parcelamento" }
  );
  processo(
    "proc-2", "dev-exemplo", "exeq-a", numero(2, 2016), "apenso", 250000.5,
    apensoDe("proc-1")
  );
  processo(
    "proc-3", "dev-exemplo", "exeq-a", numero(3, 2017), "apenso", 90000,
    apensoDe("proc-1")
  );
  // Segundo grupo da Fazenda: execuções novas, exigíveis
  processo(
    "proc-4", "dev-exemplo", "exeq-a", N.pilotoAtivo, "piloto", 800000,
    // Data do cálculo trocada por uma edição antiga; a certa está no histórico
    { valorAtual: { valor: 800000, data: emDias(-3, 14, 20) } }
  );
  processo(
    "proc-5", "dev-exemplo", "exeq-a", numero(5, 2021), "apenso", 120000,
    apensoDe("proc-4")
  );
  // Piloto de outro exequente
  processo("proc-6", "dev-exemplo", "exeq-b", N.pilotoB, "piloto", 45000);
  processo(
    "proc-7", "dev-exemplo", "exeq-b", numero(7, 2019), "apenso", 15000,
    apensoDe("proc-6")
  );
  // Autônomos
  processo(
    "proc-8", "dev-exemplo", "exeq-a", N.autonomo, "autônomo", 300000,
    {
      // Valor registrado sem data do cálculo
      valorAtual: { valor: 300000, data: emDias(-3, 10, 15) },
      // CDAs ligadas por "e", gravadas antes de a busca as separar
      cdas: "CDA 0000008-01 e CDA 0000008-02",
      cdasNormalizadas: ["000000801000000802"],
    }
  );
  processo(
    "proc-9", "dev-exemplo", "exeq-c", numero(9, 2014), "autônomo", 5000,
    { status: "Extinto" }
  );

  // Indústria: doze autônomos do mesmo exequente
  for (let i = 1; i <= 12; i++)
    processo(
      `proc-ind-${i}`, "dev-industria", "exeq-a", numero(20 + i, 2010 + i),
      "autônomo", 10000 * i,
      i === 12
        ? { status: "Suspenso", motivoSuspensaoId: "motivo-embargos" }
        : i === 11
          ? { status: "Suspenso" } // Registro antigo, sem motivo
          : {}
    );

  // Comércio: formato antigo ('valorDivida', sem status e sem CDA normalizada)
  add("processos/proc-antigo-1", {
    devedorId: "dev-comercio",
    exequenteId: "exeq-a",
    numeroProcesso: numero(51, 2009),
    tipoProcesso: "piloto",
    processoPilotoId: null,
    cdas: "CDA 0000051-01",
    valorDivida: 70000,
    criadoEm: emDias(-700),
  });
  add("processos/proc-antigo-2", {
    devedorId: "dev-comercio",
    exequenteId: "exeq-a",
    numeroProcesso: numero(52, 2010),
    tipoProcesso: "apenso",
    processoPilotoId: "proc-antigo-1",
    status: "Baixado",
    cdas: "CDA 0000052-01",
    valorDivida: 30000,
    criadoEm: emDias(-700),
  });

  // Apenso sem piloto válido: ligado ao piloto de outro devedor
  processo(
    "proc-53", "dev-comercio", "exeq-a", numero(53, 2011), "apenso", 20000,
    apensoDe("proc-1")
  );

  // Mesmo número em dois devedores (também está na Indústria)
  processo(
    "proc-54", "dev-comercio", "exeq-a", numero(21, 2011), "autônomo", 10000
  );

  // Apenso e piloto de exequentes diferentes
  processo(
    "proc-55", "dev-comercio", "exeq-b", numero(55, 2012), "apenso", 12000,
    apensoDe("proc-antigo-1")
  );

  // Sem valor cadastrado
  processo(
    "proc-56", "dev-comercio", "exeq-b", numero(56, 2022), "autônomo", 0
  );

  // Construtora: piloto extinto, com apenso que pode ser promovido
  processo(
    "proc-41", "dev-construtora", "exeq-a", N.pilotoExtinto, "piloto", 60000,
    { status: "Extinto" }
  );
  processo(
    "proc-42", "dev-construtora", "exeq-a", numero(42, 2013), "apenso", 85000,
    apensoDe("proc-41")
  );

  // Conferência: um processo para cada situação do arquivo
  const comCdas = (cdas, extras = {}) => ({
    cdas,
    cdasNormalizadas: getCdasNormalizadas(cdas),
    ...extras,
  });
  const conferir = (n, tipo, valor, cdas, extras) =>
    processo(
      `proc-conf-${n}`, "dev-conferencia", "exeq-a", numero(100 + n, 2025), tipo,
      valor, comCdas(cdas, extras)
    );
  conferir(1, "piloto", 500000, "41 4 25 000001-19");
  conferir(2, "apenso", 40000, "41 6 25 000002-61", apensoDe("proc-conf-1"));
  conferir(3, "piloto", 300000, "41 4 25 000003-80", {
    status: "Suspenso",
    motivoSuspensaoId: "motivo-parcelamento",
  });
  conferir(4, "apenso", 20000, "35.000.001-1", apensoDe("proc-conf-3"));
  conferir(5, "autônomo", 100000, "FGRN202000001, CSRN202000001", {
    valorAtual: { valor: 100000, data: emDias(-3, 10, 15) }, // Sem data do cálculo
  });
  conferir(6, "autônomo", 90000, "41 4 25 000001-01"); // Dígito inválido
  // Todos os formatos, com separadores diferentes
  conferir(
    7, "autônomo", 80000,
    "41 4 25 000001-19, 41.6.25.000002-61; 4142500000380 e 35.000.001-1\nFGRN202000001; CSRN202000001; 00001/2020; 0001/2020; 1.041.000001/20-01; 00001.000001/2020-01"
  );
  conferir(8, "autônomo", 70000, "41 4 25 000001-19 a conferir; ver fls. 30");
  conferir(9, "autônomo", 60000, "00001/2020", { status: "Extinto" });
  conferir(10, "autônomo", 0, "0001/2020");
  conferir(11, "autônomo", 50000, '"41 4 25 000003-80'); // Aspa solta
  conferir(12, "autônomo", 45000, "1.041.000001/20-01");
  conferir(13, "autônomo", 44000, "00001.000001/2020-01");
  conferir(14, "autônomo", 43000, "4142500000119");
  conferir(15, "piloto", 42000, "41.4.25.000001-19");
  conferir(16, "apenso", 41000, "35.000.001-1", apensoDe("proc-conf-15"));
  conferir(17, "autônomo", 30000, "41 6 25 000002-61");
  conferir(18, "autônomo", 25000, "41 4 25 000003-80");
  conferir(19, "autônomo", 24000, "FGRN202000001");
  // Sem proposta no arquivo e com dígito inválido
  conferir(20, "autônomo", 23000, "41 4 25 000002-02");

  // Volume: duzentos processos, em dez grupos de piloto e nove apensos
  for (let i = 0; i < 200; i++) {
    const noGrupo = i < 100;
    const piloto = i - (i % 10);
    const cdas = Array.from({ length: 1 + (i % 12) }, (_, k) =>
      montarCdaValida(1000 + i * 20 + k)
    ).join(", ");
    processo(
      `proc-vol-${i}`, "dev-volume", i % 20 < 10 ? "exeq-a" : "exeq-b",
      numero(1000 + i, 2005 + (i % 20)),
      !noGrupo ? "autônomo" : i === piloto ? "piloto" : "apenso",
      10000 + i * 137.55,
      comCdas(
        cdas,
        noGrupo && i !== piloto ? apensoDe(`proc-vol-${piloto}`) : {}
      )
    );
  }

  // --- Acessórios do processo piloto ativo ---
  [
    ["hist-1", 700000, -365],
    ["hist-2", 750000, -180],
    ["hist-3", 800000, -30],
  ].forEach(([id, valor, dias]) =>
    add(`processos/proc-4/historicoValores/${id}`, {
      valor,
      data: emDias(dias),
      tipo: "Atualização Manual",
    })
  );
  add("corresponsaveis/resp-1", {
    processoId: "proc-4",
    nome: "Pessoa Fictícia da Silva",
    cpfCnpj: "00000000001",
    criadoEm: emDias(-90),
  });
  add("corresponsaveis/resp-2", {
    processoId: "proc-4",
    nome: "Holding Fictícia Ltda.",
    cpfCnpj: cnpj(201),
    criadoEm: emDias(-80),
  });
  add("penhoras/penhora-1", {
    processoId: "proc-4",
    descricao: 'Imóvel fictício denominado "Sítio Modelo", com 10 hectares',
    valor: 350000,
    data: textoData(-60),
    criadoEm: emDias(-60),
  });
  add("penhoras/penhora-2", {
    processoId: "proc-4",
    descricao: "Veículo fictício, placa AAA-0000",
    valor: 40000,
    data: null,
    criadoEm: emDias(-50),
  });
  add("penhoras/penhora-3", {
    processoId: "proc-6",
    descricao: "Bloqueio de valores fictício",
    valor: 12500.75,
    data: textoData(-15),
    criadoEm: emDias(-15),
  });
  const caminhoAnexo = "anexos/proc-4/peticao-ficticia.pdf";
  add("anexos/anexo-1", {
    processoId: "proc-4",
    nomeArquivo: "Petição fictícia",
    nomeOriginal: "peticao-ficticia.pdf",
    storagePath: caminhoAnexo,
    downloadURL: urlDoAnexoSimulado(caminhoAnexo),
    tipoArquivo: "application/pdf",
    tamanhoArquivo: 1024,
    criadoEm: emDias(-10),
    userId: uids[0] || "conta-ficticia",
  });

  // Anexos com nome especial, para testar a exclusão (ver storageSimulado.js)
  [
    ["anexo-2", "proc-ind-1", "arquivo-sumido.pdf"],
    ["anexo-3", "proc-ind-2", "arquivo-preso.pdf"],
  ].forEach(([id, processoId, nome]) => {
    const caminho = `anexos/${processoId}/${nome}`;
    add(`anexos/${id}`, {
      processoId,
      nomeArquivo: `Teste de exclusão: ${nome}`,
      nomeOriginal: nome,
      storagePath: caminho,
      downloadURL: urlDoAnexoSimulado(caminho),
      tipoArquivo: "application/pdf",
      tamanhoArquivo: 1024,
      criadoEm: emDias(-10),
      userId: uids[0] || "conta-ficticia",
    });
  });

  // --- Incidentes (inclusive com status no formato antigo) ---
  [
    ["inc-1", "dev-exemplo", 901, N.pilotoAtivo, "Ativo"],
    ["inc-2", "dev-exemplo", 902, N.pilotoAtivo, "Inativo"],
    ["inc-3", "dev-exemplo", 903, N.pilotoB, "Ativo"],
    ["inc-4", "dev-industria", 904, numero(21, 2011), "Ativo"],
    ["inc-5", "dev-comercio", 905, numero(51, 2009), "Em Andamento"],
    ["inc-6", "dev-comercio", 906, numero(51, 2009), "Concluído"],
    // Processo principal que não está cadastrado
    ["inc-7", "dev-exemplo", 907, numero(99, 2014), "Ativo"],
  ].forEach(([id, devedorId, seq, numeroProcessoPrincipal, status], i) =>
    add(`incidentesProcessuais/${id}`, {
      devedorId,
      numeroIncidente: numero(seq, 2024),
      numeroProcessoPrincipal,
      descricao: `Incidente fictício ${i + 1}: embargos de terceiro.`,
      status,
      criadoEm: emDias(-40 - i),
    })
  );

  // --- Investigações fiscais ---
  const investigacao = (id, seq, suscitado, fases, faseAtual, prazo, extras) =>
    add(`investigacoesFiscais/${id}`, {
      numeroProcesso: numero(seq, 2025),
      suscitante: "Fazenda Exemplo",
      suscitado,
      descricao: "Investigação fictícia para teste.",
      dataAjuizamento: emDias(-120),
      fasesStatus: {
        tutela: fases[0],
        audiencia: fases[1],
        julgamento: fases[2],
      },
      faseAtual,
      prazoRetorno: prazo === null ? null : emDias(prazo),
      isSuspended: false,
      status: "ativo",
      criadoEm: emDias(-100 - lista.length),
      ...extras,
    });
  investigacao(
    "inv-ajuizada", 801, "Grupo Fictício Um",
    ["pendente", "pendente", "pendente"], "Ajuizado", -4
  );
  investigacao(
    "inv-tutela", 802, "Grupo Fictício Dois",
    ["feito", "pendente", "pendente"], "Decisão de tutela", 5
  );
  investigacao(
    "inv-audiencia", 803, "Grupo Fictício Três",
    ["feito", "feito", "pendente"], "Aguardando audiência", 20
  );
  investigacao(
    "inv-audiencia-passada", 804, "Grupo Fictício Quatro",
    ["nao_aplicavel", "feito", "pendente"], "Aguardando audiência", 0
  );
  investigacao(
    "inv-julgada", 805, "Grupo Fictício Cinco",
    ["feito", "feito", "feito"], "Julgado", 30
  );
  investigacao(
    "inv-suspensa", 806, "Grupo Fictício Seis",
    ["pendente", "pendente", "pendente"], "Ajuizado", null,
    { isSuspended: true }
  );
  investigacao(
    "inv-arquivada", 807, "Grupo Fictício Sete",
    ["feito", "nao_aplicavel", "feito"], "Julgado", null,
    { status: "arquivado" }
  );

  // --- Audiências (de processos e de investigações) ---
  const audienciaDeProcesso = (id, dias, hora, observacoes) =>
    add(`audiencias/${id}`, {
      processoId: "proc-4",
      dataHora: emDias(dias, hora, 30),
      local: "Sala de audiências (exemplo)",
      observacoes,
      numeroProcesso: N.pilotoAtivo,
      razaoSocialDevedor: "Empresa Exemplo Ltda.",
      devedorId: "dev-exemplo",
      criadoEm: emDias(-20),
    });
  audienciaDeProcesso("aud-1", 3, 9, "Audiência fictícia de conciliação.");
  audienciaDeProcesso("aud-2", -30, 14, "Audiência fictícia já realizada.");
  const audienciaDeInvestigacao = (id, invId, seq, suscitado, dias) =>
    add(`audiencias/${id}`, {
      dataHora: emDias(dias, 10),
      local: "Videoconferência (exemplo)",
      investigacaoId: invId,
      numeroProcesso: numero(seq, 2025),
      razaoSocialDevedor: `IF: ${suscitado}`,
      tipo: "investigacaoFiscal",
    });
  audienciaDeInvestigacao(
    "aud-3", "inv-audiencia", 803, "Grupo Fictício Três", 12
  );
  audienciaDeInvestigacao(
    "aud-4", "inv-audiencia-passada", 804, "Grupo Fictício Quatro", -7
  );

  // --- Demanda estrutural ---
  const caminhoEvento = "demandas/demanda-1/eventos/_evt1/ata-ficticia.pdf";
  add("demandasEstruturais/demanda-1", {
    devedorId: "dev-construtora",
    descricaoGeral: "Demanda estrutural fictícia sobre obras inacabadas.",
    criadoEm: emDias(-150),
    eixos: [
      {
        id: "_eixo1",
        nome: "Conclusão das obras",
        descricao: "Eixo fictício 1.",
        criadoEm: emDias(-140),
      },
      {
        id: "_eixo2",
        nome: "Atendimento às famílias",
        descricao: "",
        criadoEm: emDias(-139),
      },
    ],
    atores: [
      {
        id: "_ator1",
        nome: "Município Exemplo",
        representante: "Procuradora Fictícia",
      },
      {
        id: "_ator2",
        nome: "Associação Exemplo",
        representante: "Presidente Fictício",
      },
      {
        id: "_ator3",
        nome: "Construtora Fictícia",
        representante: "Diretora Fictícia",
        exclusao: { data: textoData(-5), motivo: "Decisão judicial fictícia" },
      },
      {
        id: "_ator4",
        nome: "Entidade Cadastrada por Engano",
        representante: "Representante Fictício",
      },
      {
        // Mesmo nome de "_ator2"
        id: "_ator5",
        nome: "Associação Exemplo",
        representante: "Tesoureira Fictícia",
      },
    ],
    eventos: [
      {
        id: "_evt1",
        titulo: "Audiência inicial",
        data: emDias(-60),
        tipo: "Audiência",
        descricao: "Evento fictício com anexo e ato vinculado.",
        anexoURL: urlDoAnexoSimulado(caminhoEvento),
        anexoNome: "ata-ficticia.pdf",
        atoProcessualId: "_ato1",
      },
      {
        id: "_evt2",
        titulo: "Visita ao local",
        data: emDias(-20),
        tipo: "Inspeção",
        descricao: "Evento fictício sem anexo.",
        anexoURL: null,
        anexoNome: null,
        atoProcessualId: null,
      },
    ],
    atosDeAudiencia: [
      {
        id: "_ato1",
        tipo: "Audiência",
        processoNumero: "0000041-00.2012.4.05.8400",
        data: emDias(-60),
        hora: "09:00",
        descricao: "Ato fictício.",
        historicoEventId: "_evt1",
        encaminhamentos: [
          {
            id: "_enc1",
            entidadeIds: ["_ator1", "_ator2"],
            pessoa: "Secretário Fictício",
            prazo: "30 dias após a intimação",
            descricao: "Apresentar cronograma das obras.",
            status: "pendente",
            eixoId: "_eixo1",
            comentarioCumprimento: "",
          },
          {
            id: "_enc2",
            entidadeIds: ["_ator2", "_ator3"],
            pessoa: "",
            prazo: "",
            dataLimite: textoData(-10),
            descricao: "Entregar a lista de famílias.",
            status: "cumprido",
            eixoId: "_eixo2",
            comentarioCumprimento: "Lista fictícia entregue.",
          },
          {
            // Formato antigo: um só responsável, em 'entidadeId'
            id: "_enc3",
            entidadeId: "_ator1",
            pessoa: "",
            prazo: "próxima audiência",
            descricao: "Informar o orçamento previsto.",
            status: "pendente",
            eixoId: null,
            comentarioCumprimento: "",
          },
          {
            id: "_enc4",
            entidadeIds: ["_ator1"],
            pessoa: "",
            prazo: "15 dias",
            dataLimite: textoData(-3),
            descricao: "Encaminhamento vencido.",
            status: "pendente",
            eixoId: "_eixo1",
            comentarioCumprimento: "",
          },
          {
            id: "_enc5",
            entidadeIds: ["_ator2"],
            pessoa: "",
            prazo: "",
            dataLimite: textoData(5),
            descricao: "Encaminhamento perto de vencer.",
            status: "pendente",
            eixoId: "_eixo2",
            comentarioCumprimento: "",
          },
          {
            id: "_enc6",
            entidadeIds: ["_ator2"],
            pessoa: "",
            prazo: "",
            dataLimite: textoData(30),
            descricao: "Encaminhamento com data distante.",
            status: "pendente",
            eixoId: "_eixo1",
            comentarioCumprimento: "",
          },
          {
            // Dois responsáveis de mesmo nome
            id: "_enc7",
            entidadeIds: ["_ator2", "_ator5"],
            pessoa: "",
            prazo: "",
            dataLimite: textoData(3),
            descricao: "Encaminhamento com responsáveis de mesmo nome.",
            status: "pendente",
            eixoId: "_eixo1",
            comentarioCumprimento: "",
          },
          {
            // Formato antigo, dentro de um eixo
            id: "_enc8",
            entidadeId: "_ator1",
            pessoa: "Pessoa Fictícia",
            prazo: "60 dias",
            descricao: "Encaminhamento em formato antigo, com eixo.",
            status: "pendente",
            eixoId: "_eixo1",
            comentarioCumprimento: "",
          },
        ],
      },
    ],
  });

  // --- Sobras de exclusões antigas: os donos não existem ---
  const semDono = { processoId: "proc-excluido", criadoEm: emDias(-200) };
  add("corresponsaveis/sobra-resp", {
    ...semDono,
    nome: "Sobra: Pessoa Fictícia",
    cpfCnpj: "00000000002",
  });
  add("penhoras/sobra-penhora", {
    ...semDono,
    descricao: "Sobra: imóvel fictício",
    valor: 1000,
    data: textoData(-200),
  });
  add("audiencias/sobra-aud-processo", {
    ...semDono,
    dataHora: emDias(4, 11),
    local: "Sala de audiências (exemplo)",
    numeroProcesso: numero(950, 2010),
    razaoSocialDevedor: "Sobra: processo excluído",
    devedorId: "dev-exemplo",
  });
  add("audiencias/sobra-aud-investigacao", {
    dataHora: emDias(5, 11),
    local: "Videoconferência (exemplo)",
    investigacaoId: "inv-excluida",
    numeroProcesso: numero(951, 2025),
    razaoSocialDevedor: "Sobra: investigação excluída",
    tipo: "investigacaoFiscal",
  });
  ["sobra-ficticia.pdf", "sobra-arquivo-preso.pdf"].forEach((nome, i) => {
    const caminho = `anexos/proc-excluido/${nome}`;
    add(`anexos/sobra-anexo-${i + 1}`, {
      ...semDono,
      nomeArquivo: `Sobra: ${nome}`,
      nomeOriginal: nome,
      storagePath: caminho,
      downloadURL: urlDoAnexoSimulado(caminho),
      tipoArquivo: "application/pdf",
      tamanhoArquivo: 1024,
      userId: uids[0] || "conta-ficticia",
    });
  });
  add("incidentesProcessuais/sobra-inc", {
    devedorId: "dev-excluido",
    numeroIncidente: numero(952, 2024),
    numeroProcessoPrincipal: numero(950, 2010),
    descricao: "Sobra: incidente de devedor excluído.",
    status: "Ativo",
    criadoEm: emDias(-200),
  });
  add("processos/proc-excluido/historicoValores/sobra-hist", {
    valor: 5000,
    data: emDias(-200),
    tipo: "Atualização Manual",
  });
  // Só listada pela limpeza
  add("demandasEstruturais/sobra-demanda", {
    devedorId: "dev-excluido",
    descricaoGeral: "Sobra: demanda de devedor excluído.",
    eixos: [],
    atores: [],
    eventos: [],
    atosDeAudiencia: [],
    criadoEm: emDias(-200),
  });

  // --- Último backup, antigo, para mostrar o aviso no Dashboard ---
  add("controle/ultimoBackup", { data: emDias(-12, 9) });

  // --- Tarefas do mês: um conjunto para cada conta de teste ---
  uids.forEach((userId) => {
    const tarefa = (id, titulo, dataAlvo, extras = {}) =>
      add(`diligenciasMensais/${id}-${userId}`, {
        titulo,
        dataAlvo,
        isRecorrente: false,
        requerVerificacao: false,
        processoVinculado: null,
        descricao: "Tarefa fictícia.",
        userId,
        historicoCumprimentos: {},
        criadoEm: emMeses(0, 1),
        ...extras,
      });
    tarefa("unica-hoje", "Tarefa única para hoje", emDias(0));
    tarefa("unica-cumprida", "Tarefa única cumprida", emMeses(0, 2), {
      processoVinculado: N.pilotoAtivo,
      historicoCumprimentos: { [chaveDoMes(0)]: emMeses(0, 2) },
    });
    tarefa("unica-verificar", "Tarefa única a verificar", emMeses(0, 10), {
      requerVerificacao: true,
      historicoCumprimentos: { [chaveDoMes(0)]: "verificacao_pendente" },
    });
    tarefa("unica-futura", "Tarefa única do próximo mês", emMeses(1, 12));
    tarefa("recorrente", "Tarefa recorrente mensal", emMeses(-3, 15), {
      isRecorrente: true,
      criadoEm: emMeses(-3, 1),
      historicoCumprimentos: {
        [chaveDoMes(-3)]: emMeses(-3, 15),
        [chaveDoMes(-2)]: emMeses(-2, 16),
      },
    });
    tarefa(
      "recorrente-verificar",
      "Tarefa recorrente com verificação",
      emMeses(-1, 20),
      {
        isRecorrente: true,
        requerVerificacao: true,
        criadoEm: emMeses(-1, 1),
        historicoCumprimentos: { [chaveDoMes(-1)]: "verificacao_pendente" },
      }
    );
    tarefa(
      "recorrente-dia-31",
      "Tarefa recorrente do dia 31",
      ts(new Date(agora.getFullYear(), 0, 31)),
      { isRecorrente: true, criadoEm: emMeses(0, 1) }
    );
    tarefa("recorrente-encerrada", "Tarefa recorrente encerrada", emMeses(-4, 5), {
      isRecorrente: true,
      criadoEm: emMeses(-4, 1),
      recorrenciaTerminaEm: ts(
        new Date(agora.getFullYear(), agora.getMonth() - 1, 0)
      ),
    });
  });

  return lista;
}
