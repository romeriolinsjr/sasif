# SASIF: planejamento

*Iniciado em 21/12/2026. Atualizado em 22/12/2026.*

**Nada aqui está implementado.** Os itens estão em ordem de prioridade. Cada um é alinhado com o usuário antes de qualquer alteração e feito num branch próprio (ver `CLAUDE.md`). Depois de aprovado nos testes, sai desta lista e passa a constar de `CONTEXTUALIZACAO.md`. A numeração não é reaproveitada: novos itens recebem o próximo número livre, qualquer que seja a prioridade.

- **Decidido:** a regra já foi aprovada pelo usuário.
- **A alinhar:** ponto que precisa de resposta antes da implementação.

Itens de segurança são tratados diretamente com o usuário e não constam deste arquivo, porque o repositório é público.

---

## Etapa 2: erros que perdem ou alteram dados

### P2. Restauração segura
**Hoje:** apaga o banco antes de gravar e só confere se o arquivo é um JSON válido. Uma falha no meio deixa o banco incompleto.
**Objetivo:**
- antes de apagar, conferir se o arquivo é um backup do SASIF e mostrar o resumo (data e quantidade de itens por coleção) para confirmação;
- recusar arquivo vazio ou sem as coleções essenciais;
- gerar um backup automático do estado atual antes de começar;
- parar tudo se a leitura inicial falhar;
- não apagar antes de garantir a gravação do novo conteúdo;
- em caso de erro, liberar a tela e informar claramente o que aconteceu;
- só anunciar sucesso depois de conferir as quantidades;
- trocar a pergunta "Modo de Teste?", em que Cancelar segue para a restauração real, por botões explícitos.

**Onde:** `configuracoes.js` (`startRestoreProcess`, `deleteAllData`, `restoreDataFromBackup`, `cleanupTestData`).

### P3. Horário das audiências
**Hoje:** cada edição de audiência de processo soma 3 (três) horas ao horário.
**Onde:** `processos.js` (`renderAudienciaFormModal`).
**Depois da correção:** o usuário confere as audiências já editadas.

### P4. Data do cálculo da dívida
**Hoje:** salvar a edição de um processo troca a data do cálculo pela data atual, mesmo sem mudar o valor.
**Objetivo:** só alterar a data se o valor for alterado.
**Onde:** `processos.js` (`handleSaveProcesso`).

### P5. Texto cortado nas constrições
**Hoje:** ao editar uma constrição, o texto com aspas duplas é cortado, e salvar grava o texto incompleto.
**Onde:** `processos.js` (`renderPenhorasList`). Verificar o mesmo problema em outros formulários.

### P6. Processo aberto fora da lista do devedor
**Hoje:** aberto pela busca, pelo Dashboard ou por um relatório, o processo funciona pela metade: agendar audiência, promover e desapensar falham, a mudança de valor não entra no histórico e a lista de pilotos pode trazer os de **outro devedor**.
**Causa:** uso de `processosCache`, que pode estar vazio ou com dados do último devedor visitado.
**Objetivo:** mesmo comportamento, qualquer que seja o caminho, e recusa de piloto de outro devedor ao salvar.

### P7. Apenso sem piloto válido
**Hoje:** some da lista e das exportações, mas entra no total. Ocorre ao mudar o tipo de um piloto que tem apensos ou ao substituir um processo na importação.
**Objetivo:** (a) impedir a mudança de tipo do piloto enquanto houver apensos, com orientação ao usuário; e (b) exibir, com aviso, os apensos que já estiverem sem piloto.

### P8. Exclusões completas
**Decidido:**
- **excluir processo** leva junto corresponsáveis, constrições, audiências, anexos (inclusive os arquivos), histórico de valores e incidentes;
- **excluir devedor** com demanda estrutural é **impedido** até a demanda ser tratada. Sem demanda, a exclusão alcança também os arquivos anexos.

**Também corrigir:** (a) excluir devedor com mais de 500 registros vinculados falha; e (b) audiências de investigação excluída continuam no Dashboard.
**A alinhar:** exequente ou motivo em uso (sugestão: impedir a exclusão e informar quantos processos o usam); ator ou eixo citado em encaminhamentos; arquivos dos eventos ao excluir uma demanda.

### P20. Troca do anexo de um evento
**Hoje:** o anexo antigo é apagado antes de o novo estar garantido.
**Objetivo:** só apagar o antigo depois de o novo ser enviado e gravado.
**Teste:** no ambiente de teste, um arquivo com "erro" no nome simula a falha de envio.
**Onde:** `demandasEstruturais.js` (`handleSaveEvento`).

---

## Etapa 3: erros que atrapalham o uso

### P9. Avisos, cliques e escutas
**Hoje:**
- os avisos verdes e vermelhos somem da vista, mas continuam na página, invisíveis, e bloqueiam cliques no centro inferior da tela até o app ser recarregado. É a causa provável dos botões que "não funcionam no primeiro clique". Os avisos de erro feitos para permanecer também somem;
- pelo mesmo motivo, ao sair e tentar entrar com outra conta sem recarregar, o botão **"Entrar" pode não aceitar cliques**: os avisos invisíveis se acumulam e o cobrem (com 3 avisos, numa janela de 650 pixels de altura, já ocorre). O botão não é desativado. Reproduzido em 22/12/2026; é anterior ao ambiente de teste;
- depois de visitar Demandas Estruturais, cliques em outras telas podem abrir uma demanda vazia, e a tela pode voltar sozinha para Demandas;
- sair e entrar sem recarregar duplica escutas e cliques do menu.

**Causa dos avisos:** a animação `fadeinout` (`style.css`) deixa o aviso transparente em 3 segundos. Depois, `showToast` espera o fim de uma transição de opacidade que não ocorre, porque o aviso já está transparente, e nunca o remove da página.

**Onde:** `ui.js` (`showToast`) e a animação em `style.css`; `demandasEstruturais.js` (ouvinte de cliques e `setupDemandasListener`); `investigacaoFiscal.js`; `navigation.js`; `main.js`; `relatorios.js` (`handleReportSort`).
**Sugestão:** começar pelos avisos, em branch próprio: é a correção mais simples e afeta todas as telas.

### P10. Telas conforme o perfil
**Objetivo:**
- conta sem perfil ou sem permissão vê um aviso de **acesso negado**, e não "Nenhum grande devedor cadastrado ainda";
- o perfil `consulta` não vê botões de criar, editar ou excluir;
- toda gravação recusada mostra mensagem. Hoje, ao salvar devedor, exequente ou motivo, nada aparece.

### P32. Mensagens de erro das janelas após o login
**Hoje:** depois do login e até a página ser recarregada, as mensagens de erro das **janelas** não aparecem: a janela fica aberta, sem explicação. Ocorre em tarefas, incidentes, valor da dívida, corresponsáveis, constrições, audiências de processo, anexos e demandas estruturais. Os formulários de página inteira (devedor, processo, exequente e motivo) e a Investigação Fiscal não são afetados. Reproduzido em 22/12/2026; é anterior ao ambiente de teste.
**Causa:** o formulário de login continua na página, escondido, e tem um campo com o mesmo identificador (`error-message`). O app escreve no primeiro que encontra, que é o do login. É diferente do P9, que trata dos avisos verdes e vermelhos.
**Sugestão:** esvaziar a tela de login depois da entrada.
**Onde:** `main.js` (`onAuthStateChanged`) e `auth.js` (`renderLoginForm`).

### P21. Redefinição de senha
**Hoje:** o link recebido por e-mail informa que expirou, mesmo aberto logo após o envio (constatado em 21/12/2026).
**A verificar com o usuário:** configuração da chave web e dos domínios autorizados no console.

---

## Etapa 4: regras de negócio decididas

### P11. Soma da dívida do devedor
**Decidido:** excluir da soma os processos **extintos** e manter ativos, suspensos, baixados e apensos.
**A alinhar:** se os extintos saem também da quantidade exibida ao lado do valor.

### P12. Status inicial do apenso
**Decidido:** ao escolher o tipo "Apenso" no formulário, o status muda sozinho para **Baixado**, com possibilidade de alteração.

### P13. Apensar a piloto suspenso
**Decidido:** avisar que o piloto está suspenso e perguntar se o usuário deseja continuar. Não impedir.

### P14. Motivo da suspensão
**Decidido:** preenchimento obrigatório quando o status for Suspenso, com atalho **"Cadastrar novo motivo"** no próprio formulário.
**Atenção:** processos antigos sem motivo continuam sendo exibidos; a exigência vale ao salvar.

### P15. Status ao desapensar e ao trocar o piloto
**Decidido:**
- **desapensar:** o processo passa a autônomo e **Ativo**;
- **trocar o piloto:** o antigo passa a apenso e **Baixado**, salvo se estiver **Extinto**, caso em que continua Extinto.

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

### P24. Importação em lote
- Valor com ponto decimal (`1234.56`) é lido como `123456`.
- Mais de 500 processos de uma vez falha.
- Aceitar "autonomo" sem acento.
- Número já cadastrado em outro devedor não é detectado, e a importação cria uma duplicata, o que o cadastro manual recusa. Objetivo: não importar esses processos e listá-los ao final, com o devedor em que já estão cadastrados.

### P25. Duas pessoas na mesma demanda
Quem salva por último apaga a alteração da outra pessoa, porque as listas são regravadas inteiras. Tratar antes de abrir o acesso a mais usuários.

---

## Etapa 6: melhorias

- **P26. Data do último backup:** gravar no Firestore, e não no navegador, para valer em qualquer computador.
- **P27. Backup mais completo:** avaliar os backups programados do Firebase e uma forma de copiar os anexos.
- **P28. Versão fixa das bibliotecas de PDF:** hoje usam `@latest` e podem parar de funcionar sem que nada mude no SASIF.
- **P29. Ícone de exportação** da página de Relatórios igual ao das demais telas.
- **P30. Unificação das regras repetidas** (seção 11 da contextualização), uma de cada vez, começando pelo valor da dívida.
- **P31. Código sem uso:** importações nunca usadas em `auth.js` e `processos.js` e comentários de edição esquecidos. Seguir a seção "Remoção de código" do `CLAUDE.md`.

---

## Conferências do usuário nos dados reais

- Audiências com horário deslocado em 3, 6 ou 9 horas (P3).
- Processos com valor zero nas exportações (P23).
- Devedores em que a quantidade de processos no resumo é maior que a de linhas na lista (P7).
- Processos com o mesmo número em mais de um devedor (P24).
