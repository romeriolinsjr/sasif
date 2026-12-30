// ==================================================================
// AMBIENTE DE TESTE: arquivoFicticio.js
// Responsabilidade: Gerar arquivos de conferência já preenchidos, com dados
// inventados. Nunca é carregado no endereço publicado.
// Depende do conjunto padrão de dadosFicticios.js: recriá-lo antes, se mudou.
// ==================================================================

import { EM_PRODUCAO } from "../modules/ambiente.js";
import {
  abrirJanela,
  carimboDeHora,
  downloadBackupFile,
} from "../modules/configuracoes.js";
import { showToast } from "../modules/ui.js";
import { montarCdaValida } from "./dadosFicticios.js";
import { adicionarCartaoDeFalhas } from "./falhasDaGravacao.js";

const ARQUIVOS = {
  variado: { devedorId: "dev-conferencia", preencher: preencherVariado },
  volume: { devedorId: "dev-volume", preencher: preencherVolume },
  recusado: { devedorId: "dev-conferencia", preencher: preencherRecusado },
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
    <h3>Gerar Arquivo Preenchido Fictício</h3>
    <p>Só no ambiente de teste. Gera um arquivo para usar em "Abrir Arquivo Preenchido".</p>`;
  cartao.addEventListener("click", () => gerar(exportar));
  grade.appendChild(cartao);
  adicionarCartaoDeFalhas(grade);
}

async function gerar(exportar) {
  const escolha = await abrirJanela({
    titulo: "Gerar Arquivo Preenchido Fictício",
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
  try {
    const conteudo = await exportar(devedorId);
    preencher(conteudo);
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
