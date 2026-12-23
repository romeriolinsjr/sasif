# SASIF: planejamento

*Iniciado em 21/12/2026. Atualizado em 23/12/2026.*

**Nada aqui está implementado.** Os itens estão em ordem de prioridade. Cada um é alinhado com o usuário antes de qualquer alteração e feito num branch próprio (ver `CLAUDE.md`). Depois de aprovado nos testes, sai desta lista e passa a constar de `CONTEXTUALIZACAO.md`. A numeração não é reaproveitada: novos itens recebem o próximo número livre, qualquer que seja a prioridade.

- **Decidido:** a regra já foi aprovada pelo usuário.
- **A alinhar:** ponto que precisa de resposta antes da implementação.

Itens de segurança são tratados diretamente com o usuário e não constam deste arquivo, porque o repositório é público.

---

## Etapa 4: regras de negócio decididas

### P15. Status ao desapensar e ao trocar o piloto
**Decidido:**
- **desapensar:** o processo passa a autônomo e **Ativo**;
- **trocar o piloto:** o antigo passa a apenso e **Baixado**, salvo se estiver **Extinto**, caso em que continua Extinto.

**A alinhar:** se a mudança de um apenso já salvo para autônomo, feita pela edição, segue a regra de desapensar. Hoje, o status não muda.

### P16. Início da tarefa recorrente
**Decidido:** a tarefa começa no **mês da data alvo**.
**Atenção:** o início hoje é dado por `criadoEm`. As tarefas já cadastradas não podem mudar de comportamento nem perder o histórico.

### P17. Reabrir investigação arquivada
**Decidido:** permitir a reabertura.
**A alinhar:** pedir nova "Previsão da próxima conclusão", já que o arquivamento apaga a anterior.

### P18. Fase "Aguardando julgamento"
**Decidido:** passada a data da audiência cadastrada, a fase muda sozinha de "Aguardando audiência" para **"Aguardando julgamento"**.
**Atenção:** a fase é gravada ao salvar; esta mudança depende da data e deve ser calculada na exibição. Sem audiência cadastrada, a fase não muda. Havendo mais de uma, vale a última.

### P19. Prazo dos encaminhamentos
**Decidido:** data opcional, com alerta.
**Atenção:** manter os prazos já escritos em texto livre.
**A alinhar:** antecedência do alerta e se ele aparece também no Dashboard.

---

## Etapa 5: outros erros

### P22. Tarefas e datas
- Tarefa única com data em mês anterior ao exibido no cadastro não aparece em nenhum mês.
- Recorrente do dia 29, 30 ou 31, em mês mais curto, passa para o mês seguinte no Dashboard e aparece como "31/02" na lista. Sugestão: usar o último dia do mês.
- Recorrente atrasada some do Dashboard na virada do mês.
- Tarefa "Pendente de Verificação" não aparece no Dashboard.
- Editar uma recorrente zera o cumprimento do mês atual.
- "Cumprido em" mostra o dia seguinte quando o registro é feito após as 21h.

### P23. Exportações, relatórios e busca
- CSV e PDF mostram valor zero em processos com o campo antigo: `devedores.js` procura `valorDaDivida`, que não existe; o correto é `valorDivida`.
- Relatório de incidentes filtrado por exequente falha com mais de 10 processos.
- Processos importados não são encontrados pela CDA, porque falta `cdasNormalizadas`.
- Clicar, na busca, em incidente cujo processo não existe gera erro sem mensagem.
- Incidentes antigos aparecem com status diferente na página do processo.

### P24. Conferência com o PJe 2.x
**Problema a resolver:** lembrar de registrar no SASIF o que muda no PJe: processos ajuizados, apensados, desapensados, suspensos e extintos.

**Objetivo principal (fase 3):** um programa local, no computador do usuário, verifica as mudanças, de forma automática ou por um botão, e o SASIF mostra as alterações pendentes para aprovação. As fases 1 e 2 são etapas para chegar lá.

**Primeiro uso das fases 1 e 2:** pôr todos os dados em dia, antes da fase 3, porque o SASIF está há mais de seis meses sem atualização (situação em 23/12/2026).

Substitui a antiga Importação em Lote, feita para planilhas do PJe 1.x e retirada em 23/12/2026 (o código está no histórico do GitHub).

**Regras de todas as fases:**
- **Nada é gravado sem a aprovação do usuário.**
- **O que é comparado:** existência do processo, tipo, piloto e status (suspensão, extinção e volta a ativo). Valor e data do cálculo são só informativos.
- **Apenso com status Baixado no SASIF não é divergência**, qualquer que seja a situação dele no PJe, salvo extinção.
- **Processo que está no SASIF e não foi encontrado no PJe:** só é listado, para conferência manual. Nunca excluir nem alterar por esse motivo, porque ele pode estar apenas arquivado.
- Os arquivos de exportação e de divergências contêm dados reais e nunca entram no repositório.

**Fase 1: conferência fora do SASIF, com correção manual**
- O SASIF não tem conexão com o PJe nem tela de comparação. O método já foi testado e funcionou.
- **O que o SASIF precisa oferecer:** uma exportação única, com os processos de todos os devedores: devedor, número, exequente, tipo, status, valor, data do cálculo e piloto.
- A correção é feita pelo usuário, nas telas normais do SASIF.
- **Depende do P23**, na parte do CSV: processos com o campo antigo saem com valor zero. Corrigir antes ou junto.
- O piloto deve vir do vínculo gravado, e não da posição na lista; apenso sem piloto válido e tipo inválido saem com indicação.
- Processo com o campo antigo não tem data do cálculo: a coluna fica vazia. As datas anteriores a 22/12/2026 podem estar trocadas (ver P35).

**Fase 2: correção pelo SASIF, a partir de um arquivo**
- O SASIF, ainda sem conexão com o PJe, abre um arquivo de divergências, mostra a lista e grava só o que o usuário aprovar, item por item ou em grupo, inclusive o cadastro de processos novos e as mudanças de status (suspensão, extinção e volta a ativo).
- **A tela de aprovação e o formato do arquivo devem servir também à fase 3.**
- **A alinhar:**
  - o formato do arquivo;
  - o motivo da suspensão, que é obrigatório. O PJe 2.x indica o tipo do sobrestamento (parcelamento, art. 40, embargos, recuperação judicial etc.), que pode servir de sugestão, a ser confirmada ou trocada pelo usuário ao aprovar. Será preciso definir a correspondência com os motivos cadastrados no SASIF.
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

### P36. Atores com o mesmo nome
**Hoje:** a lista de responsáveis do encaminhamento mostra só um dos atores de mesmo nome. Se ambos forem responsáveis, editar o encaminhamento remove um deles.
**A alinhar:** impedir nomes repetidos no cadastro de atores ou mostrar todos na lista.
**Onde:** `demandasEstruturais.js` (`renderEncaminhamentoModal`).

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
- Processos com valor zero nas exportações (P23).
- Devedores com a faixa "Processos a corrigir" no topo da lista de processos.
- Processos com o mesmo número em mais de um devedor (P24).
