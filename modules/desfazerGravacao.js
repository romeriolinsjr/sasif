// ==================================================================
// Módulo: desfazerGravacao.js
// Responsabilidade: Comparar com o banco o backup de um devedor, ou o parcial, e
// devolver aos valores do backup os processos escolhidos. Não exclui nada, não lê a
// tela nem mostra mensagens.
// ==================================================================

import { auth, db } from "./firebase.js";
import {
  descreverStatus,
  descreverTipo,
  descreverValor,
} from "./comparacaoConferencia.js";
import { emBlocos, formatarDataLocal, lerItens } from "./conferenciaPje.js";
import { ordenarProcessosParaExportacao } from "./devedores.js";
import { lerDoServidor } from "./configuracoes.js";
import {
  ESPERA_DA_COMPARACAO_MS,
  comLimiteSemAvanco,
  corrigirResultado,
  gravarEmTransacao,
  gravarUmPorVez,
  listarMudancas,
  listarProblemasDoVinculo,
} from "./gravacaoPorProcesso.js";
import {
  buscarApensosDoPiloto,
  buscarDataDoCalculo,
  buscarProcesso,
  getProblemaDoPiloto,
  montarRegistroDeValorDesfeito,
  resolverDataDoCalculo,
} from "./regrasProcessos.js";
import { Aviso } from "./transacao.js";
import {
  formatCurrency,
  formatProcessoForDisplay,
  getSafeDate,
  getValorDaDivida,
  somarDividas,
} from "./utils.js";

/** O que volta ao backup. Os campos de um grupo voltam sempre juntos. */
const GRUPOS_DE_CAMPOS = {
  situacao: ["status", "motivoSuspensaoId", "tipoProcesso", "processoPilotoId"],
  valor: ["valorAtual", "valorDivida"],
  cdas: ["cdas", "cdasNormalizadas"],
};
/** Mudam em toda gravação ou decorrem de outro campo. */
const CAMPOS_IGNORADOS = [
  "id", "historicoValores", "atualizadoEm", "uidUsuario", "cdasNormalizadas",
];

const mudou = (antes, agora, campo) =>
  listarMudancas(antes, agora, [campo]).length > 0;

/** Devedores lidos do banco ao mesmo tempo. */
const DEVEDORES_POR_VEZ = 10;

/** O motivo só vale no suspenso, e o piloto, no apenso. */
const getMotivoId = (p) =>
  (p.status === "Suspenso" && p.motivoSuspensaoId) || null;
const getPilotoId = (p) =>
  (p.tipoProcesso === "apenso" && p.processoPilotoId) || null;

// ==================================================================
// LEITURA DO BANCO
// ==================================================================

/**
 * Lê do servidor a situação atual de um devedor do backup.
 * @param {object} backup - Uma das "partes" de "lerBackup".
 * @param {{exequentes: object[], motivos: object[]}} cadastros
 */
async function lerSituacaoAtual(backup, { exequentes, motivos }) {
  const devedorId = backup.devedor.id;
  const [doc, processos] = await Promise.all([
    lerDoServidor(db.collection("grandes_devedores").doc(devedorId)),
    lerItens(db.collection("processos").where("devedorId", "==", devedorId)),
  ]);
  if (!doc.exists)
    throw new Aviso("O devedor deste backup não está mais cadastrado.");
  const porId = new Map(processos.map((p) => [p.id, p]));

  const datas = new Map();
  await emBlocos(
    backup.processos.filter((antes) => {
      const atual = porId.get(antes.id);
      return (
        atual && GRUPOS_DE_CAMPOS.valor.some((c) => mudou(antes, atual, c))
      );
    }),
    50,
    (bloco) =>
      Promise.all(
        bloco.map(async ({ id }) =>
          datas.set(
            id,
            await buscarDataDoCalculo(porId.get(id), { source: "server" })
          )
        )
      )
  );
  // Excluído ou transferido para outro devedor?
  const ausentes = await emBlocos(
    backup.processos.filter((p) => !porId.has(p.id)),
    50,
    (bloco) =>
      Promise.all(
        bloco.map(async ({ id, numeroProcesso }) => ({
          numero: numeroProcesso,
          excluido: !(await buscarProcesso(id)),
        }))
      )
  );
  return {
    devedor: { ...doc.data(), id: doc.id },
    processos,
    exequentes,
    motivos,
    datas,
    ausentes: ausentes.flat(),
  };
}

// ==================================================================
// COMPARAÇÃO
// ==================================================================

/**
 * O que foi alterado sem ser pela gravação que se seguiu ao backup.
 * @returns {string[]} Os nomes dos campos; vazia, se foi só a gravação.
 */
function listarAlteradosPorOutroCaminho(antes, atual, proposta, uidDaGravacao) {
  const gravado = { ...antes, ...proposta?.campos };
  // Só a gravação que ocorreu serve de referência.
  const foiGravado = Object.values(GRUPOS_DE_CAMPOS)
    .flat()
    .some((c) => mudou(antes, gravado, c) && !mudou(gravado, atual, c));
  const referencia = foiGravado ? gravado : antes;
  const campos = [
    ...new Set([...Object.keys(referencia), ...Object.keys(atual)]),
  ].filter((campo) => !CAMPOS_IGNORADOS.includes(campo));
  const alterados = listarMudancas(referencia, atual, campos);
  if (
    alterados.length === 0 &&
    foiGravado &&
    atual.uidUsuario !== uidDaGravacao
  )
    return ["salvo por outra conta"];
  return alterados;
}

/**
 * Compara com o banco todos os devedores do backup, com os exequentes e os motivos
 * lidos uma só vez. O problema em um devedor não impede os demais.
 * @param {object[]} partes - As de "lerBackup".
 * @param {(bloco?: {parte: object, comparacao: object|null, impedimento: string})
 * => void} aoLer - Chamada depois dos cadastros e a cada devedor comparado. Se der
 * erro, a leitura para.
 */
export async function compararPartes(partes, aoLer) {
  const [exequentes, motivos] = await Promise.all([
    lerItens(db.collection("exequentes")),
    lerItens(db.collection("motivos_suspensao")),
  ]);
  aoLer();
  await emBlocos(partes, DEVEDORES_POR_VEZ, (bloco) =>
    Promise.all(
      bloco.map(async (parte) => {
        let lido;
        try {
          const banco = await lerSituacaoAtual(parte, { exequentes, motivos });
          lido = {
            parte,
            comparacao: compararComBackup(parte, banco),
            impedimento: "",
          };
        } catch (error) {
          if (!(error instanceof Aviso)) throw error;
          lido = { parte, comparacao: null, impedimento: error.message };
        }
        aoLer(lido);
      })
    )
  );
}

/**
 * Compara um devedor do backup com o banco.
 * @param {object} backup - Uma das "partes" de "lerBackup".
 * @param {object} banco - O resultado de "lerSituacaoAtual".
 * @returns {object} "linhas", uma por processo que mudou, com um item para cada
 * dado que volta; "novos", os cadastrados depois; e "banco".
 */
function compararComBackup(backup, banco) {
  const { processos, exequentes, motivos, datas } = banco;
  const atuais = new Map(processos.map((p) => [p.id, p]));
  const anteriores = new Map(backup.processos.map((p) => [p.id, p]));
  const propostas = new Map(backup.gravacao.processos.map((p) => [p.id, p]));

  const nomeDoMotivo = (p) =>
    motivos.find((m) => m.id === getMotivoId(p))?.descricao;
  const descreverSituacao = (p) =>
    descreverStatus(p.status || "Ativo", nomeDoMotivo(p));
  const descreverVinculo = (p, conjunto) =>
    descreverTipo(
      p.tipoProcesso,
      (conjunto.get(getPilotoId(p)) || atuais.get(getPilotoId(p)))
        ?.numeroProcesso
    );
  const descreverDivida = (p, { data }) => {
    const valor = getValorDaDivida(p);
    const registro = getSafeDate(p.valorAtual?.data);
    return data || !registro
      ? descreverValor(valor, data && formatarDataLocal(data))
      : `${formatCurrency(valor)} (registrado em ${registro.toLocaleString(
          "pt-BR"
        )}, sem data do cálculo)`;
  };
  const resumir = (p) =>
    [
      exequentes.find((ex) => ex.id === p.exequenteId)?.nome ||
        "exequente não encontrado",
      descreverVinculo(p, atuais),
      descreverSituacao(p),
    ].join(" · ");

  // Cópias, porque a ordenação acrescenta campos aos processos.
  const ordenados = ordenarProcessosParaExportacao(
    processos.map((p) => ({ ...p })),
    exequentes
  );
  const linhas = ordenados
    .filter(({ id }) => anteriores.has(id))
    .map(({ id }) => atuais.get(id))
    .map((atual) => {
      const antes = anteriores.get(atual.id);
      const itens = [];
      const incluir = (bloco, noBanco, proposto) =>
        itens.push({
          id: `${atual.id}-${bloco}`,
          numero: atual.numeroProcesso,
          bloco,
          estado: "pendente",
          impedimento: "",
          banco: noBanco,
          proposto,
          avisos: [],
          fonte: "Backup do devedor",
          observacao: "",
        });
      const mudaVinculo =
        antes.tipoProcesso !== atual.tipoProcesso ||
        getPilotoId(antes) !== getPilotoId(atual);
      const mudaStatus =
        mudou(antes, atual, "status") ||
        getMotivoId(antes) !== getMotivoId(atual);
      const grupos = [];
      if (mudaVinculo)
        incluir(
          "tipo",
          descreverVinculo(atual, atuais),
          descreverVinculo(antes, anteriores)
        );
      if (mudaStatus)
        incluir("status", descreverSituacao(atual), descreverSituacao(antes));
      if (mudaVinculo || mudaStatus) grupos.push("situacao");
      if (GRUPOS_DE_CAMPOS.valor.some((c) => mudou(antes, atual, c))) {
        grupos.push("valor");
        incluir(
          "valor",
          descreverDivida(atual, datas.get(atual.id)),
          descreverDivida(
            antes,
            resolverDataDoCalculo(antes, antes.historicoValores)
          )
        );
      }
      if (mudou(antes, atual, "cdas")) {
        grupos.push("cdas");
        incluir("cdas", atual.cdas || "nenhuma CDA", antes.cdas || "nenhuma CDA");
      }
      return {
        id: atual.id,
        numero: atual.numeroProcesso,
        processo: atual,
        antes,
        resumo: resumir(atual),
        itens,
        grupos,
        mudaVinculo,
        mudaMotivo: getMotivoId(antes) !== getMotivoId(atual),
        impedimento: "",
        avisos: [],
        /** Processos que precisam voltar antes deste. */
        dependencias: [],
        /** O piloto a conferir na gravação. */
        pilotoId: null,
        alterados: listarAlteradosPorOutroCaminho(
          antes,
          atual,
          propostas.get(atual.id),
          backup.gravacao.uidUsuario
        ),
      };
    })
    .filter(({ itens }) => itens.length > 0);

  conferirVinculos(linhas, { atuais, anteriores, motivos });
  linhas.forEach((linha) =>
    linha.itens.forEach((item) => {
      item.avisos = [
        ...linha.avisos,
        ...(linha.alterados.length > 0 ? [descreverAlterados(linha)] : []),
      ];
      if (!linha.impedimento) return;
      item.estado = "impedido";
      item.impedimento = linha.impedimento;
    })
  );
  return {
    linhas,
    banco,
    novos: processos
      .filter((p) => !anteriores.has(p.id))
      .map((p) => ({
        numero: p.numeroProcesso,
        resumo: resumir(p),
        pelaGravacao: Boolean(propostas.get(p.id)?.novo),
      })),
  };
}

export const descreverAlterados = ({ alterados }) =>
  `Alterado depois do backup, sem ser por esta gravação: ${alterados.join(
    ", "
  )}. Se você marcar, só os dados abaixo voltam ao que eram no backup.`;

/** Regras do vínculo: o que impede a volta e o que precisa voltar antes. */
function conferirVinculos(linhas, { atuais, anteriores, motivos }) {
  const porId = new Map(linhas.map((linha) => [linha.id, linha]));
  const depender = (linha, outra) =>
    linha.dependencias.push({
      id: outra.id,
      nome: `processo ${formatProcessoForDisplay(outra.numero)}`,
    });

  linhas.forEach((linha) => {
    const { processo, antes } = linha;
    const impedir = (motivo) => {
      linha.impedimento ||= motivo;
    };
    const motivoId = getMotivoId(antes);
    if (linha.mudaMotivo && motivoId && !motivos.some((m) => m.id === motivoId))
      impedir(
        "O motivo de suspensão que constava do backup foi excluído. A correção é manual."
      );
    if (!linha.mudaVinculo) return;

    // Volta a ser apenso: o piloto precisa continuar válido ou voltar antes.
    if (antes.tipoProcesso === "apenso") {
      const pilotoId = getPilotoId(antes);
      if (getProblemaDoPiloto(anteriores.get(pilotoId), antes))
        linha.avisos.push("No backup, este apenso já estava sem piloto válido.");
      else {
        linha.pilotoId = pilotoId;
        const piloto = atuais.get(pilotoId);
        const voltaAPiloto = porId.get(pilotoId);
        const exibido = formatProcessoForDisplay(
          anteriores.get(pilotoId).numeroProcesso
        );
        if (!piloto)
          impedir(`O piloto do backup, ${exibido}, não está mais neste devedor.`);
        else if (piloto.exequenteId !== processo.exequenteId)
          impedir(`O piloto do backup, ${exibido}, tem hoje outro exequente.`);
        else if (piloto.tipoProcesso !== "piloto") depender(linha, voltaAPiloto);
      }
    }

    // Deixa de ser piloto: os apensos atuais precisam sair antes.
    if (
      processo.tipoProcesso === "piloto" &&
      antes.tipoProcesso !== "piloto"
    )
      atuais.forEach((apenso) => {
        if (getPilotoId(apenso) !== processo.id) return;
        const volta = porId.get(apenso.id);
        if (volta?.mudaVinculo && getPilotoId(volta.antes) !== processo.id)
          depender(linha, volta);
        else
          impedir(
            `Tem hoje o apenso ${formatProcessoForDisplay(
              apenso.numeroProcesso
            )}, que ${
              anteriores.has(apenso.id)
                ? "continuaria vinculado a ele"
                : "foi cadastrado depois do backup"
            }. Resolva antes esse vínculo, à mão.`
          );
      });
  });

  // Quem depende de um impedido também não pode voltar.
  let mudouAlgo = true;
  while (mudouAlgo) {
    mudouAlgo = false;
    linhas.forEach((linha) => {
      const impedida = linha.dependencias.find(
        ({ id }) => porId.get(id).impedimento
      );
      if (linha.impedimento || !impedida) return;
      linha.impedimento = `Depende do ${impedida.nome}, que está impedido.`;
      mudouAlgo = true;
    });
  }
}

/** Como ficam os campos do processo: exatamente os do backup, ou ausentes. */
const getCamposFinais = ({ grupos, antes }) =>
  Object.fromEntries(
    grupos
      .flatMap((grupo) => GRUPOS_DE_CAMPOS[grupo])
      .map((campo) => [campo, antes[campo]])
  );

/** O que se vai gravar, para o novo backup, que permite voltar atrás. */
export const listarPropostasDeDesfazer = (linhas) =>
  linhas.map((linha) => ({
    id: linha.id,
    novo: false,
    // O texto do arquivo não guarda campo ausente.
    campos: Object.fromEntries(
      Object.entries(getCamposFinais(linha)).map(([c, v]) => [c, v ?? null])
    ),
  }));

/** Total de um ou de vários devedores antes e depois de voltar as linhas. */
export function calcularTotaisAoDesfazer(comparacoes, linhas) {
  const processos = [comparacoes].flat().flatMap(({ banco }) => banco.processos);
  const finais = new Map(linhas.map((l) => [l.id, getCamposFinais(l)]));
  return {
    antes: somarDividas(processos),
    depois: somarDividas(
      processos.map((p) => ({ ...p, ...finais.get(p.id) }))
    ),
  };
}

// ==================================================================
// GRAVAÇÃO
// ==================================================================

/** Quem volta a piloto vem antes dos apensos; quem deixa de ser, depois deles. */
function getOrdem({ processo, antes, mudaVinculo }) {
  if (!mudaVinculo) return 1;
  if (antes.tipoProcesso === "piloto") return 0;
  return processo.tipoProcesso === "piloto" ? 2 : 1;
}

/**
 * Devolve os processos aos valores do backup, um por vez.
 * @param {object[]} comparacoes - Uma por devedor. Eles são gravados nessa ordem,
 * um por vez.
 * @param {object[]} marcadas - As linhas aprovadas.
 * @param {(feitos: number, total: number) => void} aoAvancar
 * @returns {Promise<{resultados: Map, interrupcao: string}>}
 */
export function desfazer(comparacoes, marcadas, aoAvancar) {
  const escolhidas = new Set(marcadas);
  const tarefas = comparacoes.flatMap(({ banco, linhas }) => {
    const esperados = new Map(banco.processos.map((p) => [p.id, p]));
    return linhas
      .filter((linha) => escolhidas.has(linha))
      .sort((a, b) => getOrdem(a) - getOrdem(b))
      .map((linha) => ({ ...linha, banco, esperados }));
  });
  return gravarUmPorVez(tarefas, {
    conferir: async (linha) => {
      if (getOrdem(linha) !== 2) return;
      const apensos = await buscarApensosDoPiloto(
        linha.id,
        linha.processo.devedorId
      );
      if (apensos.length > 0)
        throw new Aviso(
          `Há ${apensos.length} apenso(s) vinculado(s) a este processo, e o tipo não pode ser alterado.`
        );
    },
    gravar: async (linha) => {
      await gravarLinha(linha);
      linha.esperados.set(linha.id, { ...linha.processo, ...getCamposFinais(linha) });
    },
    aoAvancar,
  });
}

function gravarLinha(linha) {
  const { id, processo, antes, grupos, mudaVinculo, mudaMotivo, pilotoId } = linha;
  const { banco, esperados } = linha;
  const { FieldValue } = firebase.firestore;
  const finais = getCamposFinais(linha);
  const motivoId = getMotivoId(antes);
  return gravarEmTransacao({
    processoRef: db.collection("processos").doc(id),
    processo,
    finais,
    campos: {
      ...Object.fromEntries(
        Object.entries(finais).map(([campo, valor]) => [
          campo,
          valor === undefined ? FieldValue.delete() : valor,
        ])
      ),
      uidUsuario: auth.currentUser.uid,
      atualizadoEm: FieldValue.serverTimestamp(),
    },
    registro: grupos.includes("valor")
      ? montarRegistroDeValorDesfeito(antes)
      : null,
    conferidos: [
      ...grupos.flatMap((grupo) => GRUPOS_DE_CAMPOS[grupo]),
      ...(mudaVinculo ? ["exequenteId"] : []),
    ].filter((campo) => campo !== "cdasNormalizadas"),
    piloto: pilotoId && esperados.get(pilotoId),
    cadastros:
      mudaMotivo && motivoId
        ? [
            {
              ref: db.collection("motivos_suspensao").doc(motivoId),
              campo: "descricao",
              nome: "O motivo da suspensão",
              antes: banco.motivos,
            },
          ]
        : [],
  });
}

/**
 * Lê o banco de novo, do servidor, e corrige os resultados pelo que encontrou. Se
 * a leitura parar no meio, vale o que já foi lido.
 * @param {{parte: object, comparacao: object}[]} blocos - Os devedores que tinham
 * processos marcados.
 * @param {object[]} marcadas
 * @param {Map} resultados - O de "desfazer", que é atualizado.
 * @param {(feitos: number, total: number) => void} aoAvancar
 * @returns {Promise<{novos: Map<object, {comparacao: object, impedimento: string}>,
 * erro: Error|null, avisos: string[]}>} A nova comparação de cada bloco lido, a
 * falha que parou a leitura e os problemas de cadastro nos processos gravados.
 */
export async function conferirDesfeito(blocos, marcadas, resultados, aoAvancar) {
  const lidos = new Map();
  let erro = null;
  try {
    await comLimiteSemAvanco(
      (avancar) =>
        compararPartes(
          blocos.map(({ parte }) => parte),
          (novo) => {
            avancar();
            if (novo) lidos.set(novo.parte, novo);
            aoAvancar(lidos.size, blocos.length);
          }
        ),
      ESPERA_DA_COMPARACAO_MS
    );
  } catch (error) {
    erro = error;
  }

  const escolhidas = new Set(marcadas);
  const novos = new Map();
  const avisos = new Set();
  blocos.forEach((bloco) => {
    const novo = lidos.get(bloco.parte);
    if (!novo) return;
    novos.set(bloco, novo);
    if (novo.impedimento) return;
    const { linhas, banco } = novo.comparacao;
    const atuais = new Map(banco.processos.map((p) => [p.id, p]));
    const pendentes = new Map(
      linhas.flatMap(({ itens }) => itens.map((i) => [i.id, i]))
    );
    bloco.comparacao.linhas
      .filter((linha) => escolhidas.has(linha))
      .forEach(({ id, itens }) => {
        const atual = atuais.get(id);
        itens.forEach((item) => {
          const registro = resultados.get(item);
          const pendente = pendentes.get(item.id);
          registro.final = !atual ? "" : pendente ? pendente.banco : item.proposto;
          corrigirResultado(
            registro,
            Boolean(atual) && !pendente,
            atual ? "" : "O processo não está mais cadastrado neste devedor."
          );
          if (atual && ["gravado", "alterado"].includes(registro.resultado))
            listarProblemasDoVinculo(atual, banco.processos).forEach((a) =>
              avisos.add(a)
            );
        });
      });
  });
  return { novos, erro, avisos: [...avisos] };
}
