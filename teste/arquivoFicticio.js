// ==================================================================
// AMBIENTE DE TESTE: arquivoFicticio.js
// Responsabilidade: Gerar arquivos de conferência já preenchidos e arquivos de
// atualização, com dados inventados. Nunca é carregado no endereço publicado.
// Depende do conjunto padrão de dadosFicticios.js: recriá-lo antes, se mudou.
// ==================================================================

import { EM_PRODUCAO } from "../modules/ambiente.js";
import {
  abrirJanela,
  carimboDeHora,
  downloadBackupFile,
} from "../modules/configuracoes.js";
import { db } from "../modules/firebase.js";
import { showToast } from "../modules/ui.js";
import { montarCdaValida } from "./dadosFicticios.js";
import { adicionarCartaoDeFalhas } from "./falhasDaGravacao.js";

const ARQUIVOS = {
  variado: { devedorId: "dev-conferencia", preencher: preencherVariado },
  volume: { devedorId: "dev-volume", preencher: preencherVolume },
  recusado: { devedorId: "dev-conferencia", preencher: preencherRecusado },
};
/** Arquivos de atualização. A referência fica tantos dias antes de hoje. */
const ATUALIZACOES = {
  "atualizacao-variada": { dias: 0, montar: montarVariada },
  "atualizacao-volume": { dias: 10, montar: montarVolume },
  "atualizacao-recusada": { dias: -2, montar: montarRecusada },
};

/**
 * Acrescenta o cartão à página "Conferência com o PJe".
 * @param {(devedorId: string) => Promise<object>} exportar - Monta o arquivo como
 * na exportação, sem alterações.
 */
export function adicionarCartaoArquivoFicticio(exportar) {
  const grade = document
    .getElementById("importar-arquivo-conferencia")
    ?.closest(".settings-grid");
  if (EM_PRODUCAO || !grade || document.getElementById("gerar-arquivo-ficticio"))
    return;
  const cartao = document.createElement("div");
  cartao.className = "setting-card";
  cartao.id = "gerar-arquivo-ficticio";
  cartao.innerHTML = `
    <h3>Gerar Arquivo Fictício de Um Devedor</h3>
    <p>Só no ambiente de teste. Gera um arquivo para usar em "Atualizar Um Devedor".</p>`;
  cartao.addEventListener("click", () => gerar(exportar));
  grade.appendChild(cartao);

  const deAtualizacao = document.createElement("div");
  deAtualizacao.className = "setting-card";
  deAtualizacao.id = "gerar-atualizacao-ficticia";
  deAtualizacao.innerHTML = `
    <h3>Gerar Arquivo Fictício de Vários Devedores</h3>
    <p>Só no ambiente de teste. Gera um arquivo para usar em "Atualizar Vários Devedores".</p>`;
  deAtualizacao.addEventListener("click", () => gerarAtualizacao(exportar));
  grade.appendChild(deAtualizacao);
  adicionarCartaoDeFalhas(grade);
}

async function gerar(exportar) {
  const escolha = await abrirJanela({
    titulo: "Gerar Arquivo Fictício de Um Devedor",
    paragrafos: ["Qual arquivo deseja gerar?"],
    botoes: [
      { texto: "Cancelar", valor: null, classe: "btn-secondary" },
      { texto: "Situações variadas", valor: "variado" },
      { texto: "200 processos", valor: "volume" },
      { texto: "Que deve ser recusado", valor: "recusado" },
    ],
  });
  if (!escolha) return;
  const { devedorId, preencher } = ARQUIVOS[escolha];
  await baixar(escolha, async () => {
    const conteudo = await exportar(devedorId);
    preencher(conteudo);
    return conteudo;
  });
}

async function gerarAtualizacao(exportar) {
  const escolha = await abrirJanela({
    titulo: "Gerar Arquivo Fictício de Vários Devedores",
    paragrafos: ["Qual arquivo deseja gerar?"],
    botoes: [
      { texto: "Cancelar", valor: null, classe: "btn-secondary" },
      { texto: "Situações variadas", valor: "atualizacao-variada" },
      { texto: "Volume, com backup antigo", valor: "atualizacao-volume" },
      { texto: "Que deve ser recusado", valor: "atualizacao-recusada" },
    ],
  });
  if (!escolha) return;
  const { dias, montar } = ATUALIZACOES[escolha];
  await baixar(escolha, async () => {
    const devedores = await montar(async (devedorId) => {
      const { devedor, situacao } = await exportar(devedorId);
      const { cnpj, razaoSocial } = devedor;
      return { devedor: { cnpj, razaoSocial }, situacao, alteracoes: [], novos: [] };
    });
    return {
      arquivo: {
        sistema: "SASIF",
        tipo: "atualizacao",
        versao: 1,
        projeto: db.app.options.projectId,
        backupGeradoEm: new Date(Date.now() - dias * 86400000).toISOString(),
      },
      devedores,
    };
  });
}

async function baixar(escolha, montar) {
  try {
    const conteudo = await montar();
    downloadBackupFile(
      JSON.stringify(conteudo, null, 2),
      `ficticio-${escolha}-${carimboDeHora()}.json`
    );
    showToast("Arquivo fictício gerado.");
  } catch (error) {
    console.error("Erro ao gerar o arquivo fictício:", error);
    showToast(
      `Não foi possível gerar o arquivo: ${error.message} Recrie os dados fictícios e tente de novo.`,
      "error",
      null
    );
  }
}

const numero = (sequencia, ano = 2025) =>
  `${String(sequencia).padStart(7, "0")}-00.${ano}.4.05.8400`;

/** AAAA-MM-DD, a tantos dias de hoje. */
function emDias(dias) {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Uma alteração para cada situação da tela. */
function preencherVariado(conteudo) {
  const recente = emDias(-2);
  const alterar = (n, blocos) =>
    conteudo.alteracoes.push({ numero: numero(100 + n), ...blocos });
  const situacaoDe = (n) =>
    conteudo.situacao.find((s) => s.numero === numero(100 + n));

  // Prontos
  alterar(1, {
    valor: {
      para: 515000, dataDoCalculo: recente,
      fonte: "Petição fictícia", observacao: "Cálculo atualizado",
    },
  });
  alterar(5, { valor: { para: 100000, dataDoCalculo: recente, fonte: "Só a data muda" } });
  alterar(7, {
    cdas: {
      para: [
        "41 4 25 000001-19", "41 6 25 000002-61", "41 4 25 000003-80",
        "35.000.001-1", "FGRN202000001", "CSRN202000001", "00001/2020",
        "0001/2020", "1.041.000001/20-01", "00001.000001/2020-01",
      ],
      fonte: "Só formatação",
    },
  });
  alterar(10, { valor: { para: 12000, dataDoCalculo: recente, fonte: "Tinha valor zero" } });
  alterar(11, { cdas: { para: ["41 4 25 000003-80", "41 4 25 000001-19"], fonte: "Certidão fictícia" } });
  alterar(12, { tipo: { para: "piloto", fonte: "Decisão fictícia", observacao: "Recebe apensos neste arquivo" } });
  alterar(13, { tipo: { para: "apenso", piloto: numero(112), fonte: "Depende do piloto acima" } });
  alterar(2, { tipo: { para: "autônomo", fonte: "Desapensamento fictício" } });

  // Precisam de decisão
  alterar(3, { status: { para: "Extinto", fonte: "Sentença fictícia", observacao: "Trânsito em julgado não localizado" } });
  alterar(14, { status: { para: "Extinto", fonte: "Sentença fictícia", observacao: "Transitada em julgado" } });
  alterar(9, { status: { para: "Ativo", fonte: "Sentença anulada, fictícia" } });
  alterar(6, { cdas: { para: ["41 4 25 000001-19"], fonte: "Só o dígito é corrigido" } });
  alterar(8, { cdas: { para: ["41 4 25 000001-19", "41 4 25 000001-02"], fonte: "Certidão fictícia" } });
  alterar(4, { tipo: { para: "apenso", piloto: numero(101), fonte: "Decisão fictícia" } });
  alterar(16, {
    valor: { para: 0, dataDoCalculo: recente, fonte: "Pagamento fictício" },
    cdas: { para: ["35.000.002-1"], fonte: "Certidão fictícia" },
  });
  alterar(17, {
    valor: { para: 3000000, dataDoCalculo: recente, fonte: "Valor com zeros a mais" },
    tipo: { para: "apenso", piloto: numero(103), fonte: "Piloto suspenso" },
  });
  alterar(18, {
    valor: { para: 26000, dataDoCalculo: recente, fonte: "Mudou no SASIF depois da exportação" },
    cdas: { para: ["41 4 25 000003-80"], fonte: "Já está assim" },
  });
  // Simula um arquivo exportado antes de uma mudança no SASIF.
  situacaoDe(18).valor = 21000;

  // Impedidos
  alterar(15, { tipo: { para: "autônomo", fonte: "Ainda tem apenso" } });
  alterar(19, {
    status: { para: "Suspenso", motivo: "Motivo não cadastrado", fonte: "Decisão fictícia" },
    valor: { para: 23000, dataDoCalculo: emDias(-90), fonte: "Data anterior à atual" },
  });
  alterar(99, { valor: { para: 1000, dataDoCalculo: recente, fonte: "Não está no SASIF" } });

  const novo = (n, dados) =>
    conteudo.novos.push({
      numero: numero(n, 2026), exequente: "Fazenda Exemplo", tipo: "autônomo",
      valor: 10000, dataDoCalculo: recente, cdas: ["41 6 25 000002-61"],
      fonte: "Petição inicial fictícia", ...dados,
    });
  novo(151, { tipo: "piloto" });
  novo(152, { tipo: "apenso", piloto: numero(151, 2026) });
  novo(153, { status: "Suspenso", motivo: "Embargos à execução" });
  novo(154, { status: "Extinto", observacao: "Extinto antes do cadastro" });
  novo(155, { exequente: "Exequente Não Cadastrado" });
}

/** Quase todos os processos com alteração, para testar a rapidez da tela. */
function preencherVolume(conteudo) {
  const recente = emDias(-2);
  conteudo.alteracoes = conteudo.situacao.map((processo, i) => {
    const cdas = processo.cdasTexto.split(", ");
    if (i % 3 === 0) cdas.push(montarCdaValida(9000 + i));
    if (i % 20 === 1 && cdas.length > 1) cdas.shift();
    return {
      numero: processo.numero,
      valor: {
        para: Math.round(processo.valor * 1.02 * 100) / 100,
        dataDoCalculo: recente, fonte: "Cálculo fictício",
      },
      cdas: { para: cdas, fonte: "Certidões fictícias" },
      ...(i % 25 === 5 && {
        status: { para: "Extinto", fonte: "Sentença fictícia", observacao: "Conferir o trânsito em julgado" },
      }),
    };
  });
  for (let i = 0; i < 10; i++)
    conteudo.novos.push({
      numero: numero(1300 + i, 2026), exequente: "Fazenda Exemplo",
      tipo: "autônomo", valor: 5000 + i, dataDoCalculo: recente,
      cdas: [montarCdaValida(9500 + i)], fonte: "Petição inicial fictícia",
    });
}

/** Vários erros ao mesmo tempo: a recusa deve listar todos. */
function preencherRecusado(conteudo) {
  conteudo.alteracoes = [
    { numero: numero(101), valor: { para: -10, dataDoCalculo: emDias(5) } },
    { numero: numero(102), valor: { para: "1.000,00" } },
    { numero: numero(103), status: { para: "Suspenso" }, situação: "campo a mais" },
    { numero: numero(104), status: { para: "Arquivado" }, tipo: { para: "apenso" } },
    { numero: numero(105), cdas: { para: [] } },
    { numero: numero(105), cdas: { para: ["41 4 25 000001-19, 41 6 25 000002-61"] } },
    { numero: "123", valor: { para: 1, dataDoCalculo: "2026-02-30" } },
    { numero: numero(106) },
  ];
  conteudo.novos = [
    { numero: numero(160, 2026), tipo: "autonomo", valor: 10, motivo: "Parcelamento" },
  ];
}

// ---- Arquivos de atualização ----

/** Deixa em "situacao" só os processos com mudança, como faz a rotina externa. */
function reduzirSituacao(parte) {
  const alterados = new Set(parte.alteracoes.map((a) => a.numero));
  parte.situacao = parte.situacao
    .filter((s) => alterados.has(s.numero))
    .map(({ numero, exequente, tipo, piloto, status, motivo, valor, dataDoCalculo, cdasTexto }) => ({
      numero, exequente, tipo, piloto, status, motivo, valor, dataDoCalculo, cdasTexto,
    }));
  return parte;
}

const mudarStatus = (numero, para, extras = {}) => ({
  numero,
  status: {
    para,
    fonte: "Decisão fictícia",
    observacao: para === "Extinto" ? "Trânsito em julgado não localizado" : "Texto fictício",
    ...extras,
  },
});

const novoProcesso = (sequencia, extras = {}) => ({
  numero: numero(sequencia, 2026), exequente: "Fazenda Exemplo", tipo: "autônomo",
  fonte: "Petição inicial fictícia", observacao: "Distribuído depois do backup",
  ...extras,
});

/** Devedores em todas as situações da tela. */
async function montarVariada(lerDevedor) {
  const [exemplo, industria, construtora, transportes, conferencia, repetido] =
    await Promise.all(
      [
        "dev-exemplo", "dev-industria", "dev-construtora", "dev-transportes",
        "dev-conferencia", "dev-repetido-1",
      ].map(lerDevedor)
    );

  // Extinção de piloto com apensos, desapensamento, suspensão e processo novo
  const apenso = exemplo.situacao.find((s) => s.tipo === "apenso");
  const autonomo = exemplo.situacao.find((s) => s.tipo === "autônomo" && s.status === "Ativo");
  exemplo.alteracoes.push(
    mudarStatus(apenso.piloto, "Extinto"),
    { numero: apenso.numero, tipo: { para: "autônomo", fonte: "Decisão fictícia", observacao: "Desapensado para prosseguir" } },
    mudarStatus(autonomo.numero, "Suspenso", { motivo: "Parcelamento" })
  );
  exemplo.novos.push(novoProcesso(171));

  // Extinções, e uma delas com mudança no SASIF depois do backup
  const ativos = industria.situacao.filter((s) => s.status === "Ativo").slice(0, 3);
  industria.alteracoes.push(...ativos.map((s) => mudarStatus(s.numero, "Extinto")));
  Object.assign(ativos[0], { status: "Suspenso", motivo: "Parcelamento" });

  // Tudo já está assim: o bloco abre recolhido
  const [primeiro] = construtora.situacao;
  construtora.alteracoes.push(
    mudarStatus(primeiro.numero, primeiro.status, { motivo: primeiro.motivo })
  );

  // Devedor sem processos cadastrados
  transportes.novos.push(
    novoProcesso(172, { tipo: "piloto", valor: 12000, dataDoCalculo: emDias(-2) }),
    novoProcesso(173, { tipo: "apenso", piloto: numero(172, 2026) })
  );

  // As mesmas situações do arquivo de conferência. Um dos processos não está mais
  // no SASIF, como se tivesse sido excluído depois do backup.
  preencherVariado(conferencia);
  conferencia.situacao.push({ numero: numero(199), valor: 900, dataDoCalculo: null });

  // Impedidos
  repetido.novos.push(novoProcesso(174));
  const semCadastro = {
    devedor: { cnpj: "99999999999999", razaoSocial: "Não Cadastrada Fictícia Ltda." },
    situacao: [], alteracoes: [], novos: [novoProcesso(175)],
  };
  return [
    exemplo, industria, construtora, transportes, conferencia, repetido, semCadastro,
  ].map(reduzirSituacao);
}

/** Mais de cem processos, com extinção ou suspensão. */
async function montarVolume(lerDevedor) {
  const partes = await Promise.all(
    ["dev-volume", "dev-industria", "dev-conferencia"].map(lerDevedor)
  );
  partes.forEach((parte) => {
    parte.alteracoes = parte.situacao
      .filter((s) => s.status === "Ativo")
      .map((s, i) =>
        i % 2 === 0
          ? mudarStatus(s.numero, "Extinto")
          : mudarStatus(s.numero, "Suspenso", { motivo: "Embargos à execução" })
      );
  });
  return partes.map(reduzirSituacao);
}

/** Erros de forma em devedores diferentes. A referência também é futura. */
async function montarRecusada(lerDevedor) {
  const [exemplo, industria, comercio] = await Promise.all(
    ["dev-exemplo", "dev-industria", "dev-comercio"].map(lerDevedor)
  );
  const [a, b] = exemplo.situacao;
  exemplo.alteracoes.push(mudarStatus(a.numero, "Extinto"), mudarStatus(b.numero, "Extinto"));
  reduzirSituacao(exemplo);
  delete exemplo.situacao[0].motivo; // Falta um campo da situação
  exemplo.situacao.pop(); // Falta o processo inteiro
  // O mesmo processo em outro devedor
  const [c] = industria.situacao;
  industria.alteracoes.push(mudarStatus(c.numero, "Extinto"), mudarStatus(a.numero, "Ativo"));
  industria.situacao.push(exemplo.situacao[0]);
  return [
    exemplo,
    industria,
    { ...comercio, situacao: [] }, // Sem nenhuma proposta
    { ...exemplo, situacao: [], alteracoes: [], novos: [novoProcesso(176)] }, // Devedor repetido
  ];
}
