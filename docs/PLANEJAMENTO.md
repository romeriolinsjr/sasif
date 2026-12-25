# SASIF: planejamento

*Iniciado em 21/12/2026. Atualizado em 25/12/2026.*

**Nada aqui está implementado.** Os itens estão em ordem de prioridade. Cada um é alinhado com o usuário antes de qualquer alteração e feito num branch próprio (ver `CLAUDE.md`). Depois de aprovado nos testes, sai desta lista e passa a constar de `CONTEXTUALIZACAO.md`. A numeração não é reaproveitada: novos itens recebem o próximo número livre, qualquer que seja a prioridade.

- **Decidido:** a regra já foi aprovada pelo usuário.
- **A alinhar:** ponto que precisa de resposta antes da implementação.

Itens de segurança são tratados diretamente com o usuário e não constam deste arquivo, porque o repositório é público.

---

## Etapa 5: outros erros

### P24. Conferência com o PJe 2.x
**Problema a resolver:** lembrar de registrar no SASIF o que muda no PJe: processos ajuizados, apensados, desapensados, suspensos e extintos.

**Objetivo principal (fase 3):** um programa local, no computador do usuário, verifica as mudanças, de forma automática ou por um botão, e o SASIF mostra as alterações pendentes para aprovação. A fase 1, já concluída, e a fase 2 são etapas para chegar lá.

**Primeiro uso das fases 1 e 2:** pôr todos os dados em dia, antes da fase 3, porque o SASIF está há mais de seis meses sem atualização (situação em 23/12/2026).

Substitui a antiga Importação em Lote, feita para planilhas do PJe 1.x e retirada em 23/12/2026 (o código está no histórico do GitHub). A tela da fase 2 ficará em Configurações → Conferência com o PJe.

**Regras de todas as fases:**
- **Nada é gravado sem a aprovação do usuário.**
- **O que é comparado:** existência do processo, tipo, piloto e status (suspensão, extinção e volta a ativo). Valor e data do cálculo são só informativos.
- **Apenso com status Baixado no SASIF não é divergência**, qualquer que seja a situação dele no PJe, salvo extinção.
- **Processo que está no SASIF e não foi encontrado no PJe:** só é listado, para conferência manual. Nunca excluir nem alterar por esse motivo, porque ele pode estar apenas arquivado.
- Os arquivos de exportação e de divergências contêm dados reais e nunca entram no repositório.

**Fase 1 (concluída em 24/12/2026):** exportação única dos processos, para conferência fora do SASIF e correção manual (seção 3.7 da contextualização).

**Fase 2: correção pelo SASIF, a partir de um arquivo**
- **Em pausa** até o fim do recesso.
- O SASIF, ainda sem conexão com o PJe, abre um arquivo de divergências, mostra a lista e grava só o que o usuário aprovar, item por item ou em grupo, inclusive o cadastro de processos novos e as mudanças de status (suspensão, extinção e volta a ativo).
- **A tela de aprovação e o formato do arquivo devem servir também à fase 3.**
- **A alinhar:**
  - o formato do arquivo;
  - o motivo da suspensão, que é obrigatório. O PJe 2.x indica o tipo do sobrestamento (parcelamento, art. 40, embargos, recuperação judicial etc.), que pode servir de sugestão, a ser confirmada ou trocada pelo usuário ao aprovar. Será preciso definir a correspondência com os motivos cadastrados no SASIF;
  - a prevenção confirmada: no PJe, alguns processos com apensamento certificado aparecem assim, e não como dependência. Falta confirmar com a Secretaria qual é o registro correto;
  - o apenso no SASIF sem associação no PJe: não é divergência do SASIF, porque a associação pode não ter sido feita lá. Listar à parte;
  - a dependência do piloto: considerar só as execuções fiscais, porque há também embargos de terceiro e petições;
  - o status no SASIF do processo suspenso pelo art. 40 e depois arquivado sem baixa.
- **Requisitos de gravação** (defeitos da versão antiga a evitar e proteções a manter):
  - ler corretamente valor com ponto decimal (`1234.56` era lido como `123456`);
  - aceitar mais de 500 processos de uma vez;
  - aceitar "autonomo" sem acento, mas gravar "autônomo";
  - só mudar o valor e a data do cálculo se o valor mudar, com registro no histórico, como na edição do processo;
  - detectar número já cadastrado em outro devedor, não o cadastrar de novo e listá-lo com o devedor em que está;
  - gravar `cdasNormalizadas`, para que o processo seja encontrado pela CDA;
  - conferir se o apenso e o piloto têm o mesmo exequente;
  - não deixar apensos sem piloto nem mudar o tipo de piloto que tenha apensos;
  - conferir cada processo no banco antes de gravar, porque ele pode ter mudado depois que o arquivo foi gerado.

**Fase 3 (objetivo principal): verificação das mudanças por um programa local**
- O programa verifica no PJe os processos ajuizados, apensados, desapensados, suspensos e extintos, e o SASIF mostra as alterações pendentes na tela da fase 2.
- **Não iniciar:** depende de autorização.
- **Regras:** a verificação só avisa quando houver mudança ou quando a consulta falhar. Não deve gerar aviso de "nada novo": processos novos do setor são raros, e avisos vazios acabariam ignorados.
- **A alinhar, depois da autorização:**
  - a solução técnica;
  - se a verificação é automática ou por botão;
  - como as alterações pendentes chegam ao SASIF.

### P25. Duas pessoas na mesma demanda
Quem salva por último apaga a alteração da outra pessoa, porque as listas são regravadas inteiras. Tratar antes de abrir o acesso a mais usuários.

### P42. Encaminhamento duplicado depois de falha na gravação
**Hoje:** se a gravação de um encaminhamento novo falhar, ele continua na memória do app, e tentar de novo grava dois iguais. A mesma falha foi corrigida no cadastro de atores.
**Onde:** `demandasEstruturais.js` (`handleSaveEncaminhamento`).

### P40. Filtro de status "Ativo" nos Relatórios
**Hoje:** o filtro "Ativo" não traz os processos antigos sem `status`, embora o app os exiba como Ativos nas outras telas.
**Onde:** `relatorios.js` (`gerarRelatorioProcessos`). O banco não consulta campo ausente; é preciso filtrar depois da leitura.

### P41. Retirar o botão "Completar CDAs para a Busca"
**Quando:** depois que o usuário o usar no banco real.
**Onde:** `configuracoes.js` (o cartão, `completarCdas` e `listarProcessosSemCdasNormalizadas`). Manter `getCdasNormalizadas`, que o cadastro de processos usa.

### P37. Limpeza das sobras de exclusões antigas
**Hoje:** as exclusões feitas antes de 23/12/2026 deixaram no banco registros sem dono, que não aparecem nas telas, salvo as audiências, que continuam no Dashboard. Também podem ter ficado arquivos no Storage.
**Objetivo:** ferramenta em Configurações, só para administrador, que liste as sobras (corresponsáveis, constrições, audiências, anexos com os arquivos, incidentes e histórico de valores de processos inexistentes; audiências de investigações inexistentes; e demandas de devedores inexistentes) e as apague depois da conferência do usuário.
**A alinhar:** apagar tudo de uma vez ou por tipo; e o que fazer com arquivos do Storage sem registro no banco, que exigem outra forma de busca.
**Cuidado:** recomendar um backup antes e nunca apagar se a leitura do banco falhar.

---

## Etapa 6: melhorias

- **P26. Data do último backup:** gravar no Firestore, e não no navegador, para valer em qualquer computador.
- **P27. Backup mais completo:** avaliar os backups programados do Firebase e uma forma de copiar os anexos.
- **P28. Versão fixa das bibliotecas de PDF:** hoje usam `@latest` e podem parar de funcionar sem que nada mude no SASIF.
- **P29. Ícone de exportação** da página de Relatórios igual ao das demais telas.
- **P30. Unificação das regras repetidas** (seção 11 da contextualização), uma de cada vez, começando pelo valor da dívida.
- **P31. Código sem uso:** importações nunca usadas em `auth.js` e `processos.js` e comentários de edição esquecidos. Seguir a seção "Remoção de código" do `CLAUDE.md`.
- **P35. Exibir a data do cálculo** ao lado do valor da dívida, na página do processo. **A alinhar:** o que fazer com as datas trocadas por edições anteriores a 22/12/2026. Quando a última atualização foi feita pelo botão "Atualizar", a data certa está em `historicoValores`.

---

## Conferências do usuário nos dados reais

- Audiências de processo editadas antes da correção de 22/12/2026: o horário pode estar adiantado em 3, 6 ou 9 horas e, por isso, cair no dia seguinte.
- Processos que continuam com valor zero nas exportações: são os que estão sem valor informado.
- Completar as CDAs no banco real, depois de um backup: Configurações → Gerenciamento de Dados → "Completar CDAs para a Busca". Ao terminar, avisar, para o P41.
- Devedores com a faixa "Processos a corrigir" no topo da lista de processos.
- Processos com o mesmo número em mais de um devedor: a exportação da conferência com o PJe os indica na coluna Observação.
