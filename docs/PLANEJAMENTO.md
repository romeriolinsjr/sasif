# SASIF: planejamento

*Iniciado em 21/12/2026. Atualizado em 01/01/2027.*

**Nada aqui está implementado, salvo o que o próprio item indicar.** Os itens estão em ordem de prioridade. Cada um é alinhado com o usuário antes de qualquer alteração e feito num branch próprio (ver `CLAUDE.md`). Depois de aprovado nos testes, sai desta lista e passa a constar de `CONTEXTUALIZACAO.md`. A numeração não é reaproveitada: novos itens recebem o próximo número livre, qualquer que seja a prioridade. Último número usado: P47.

- **Decidido:** a regra já foi aprovada pelo usuário.
- **A alinhar:** ponto que precisa de resposta antes da implementação.

Itens de segurança são tratados diretamente com o usuário e não constam deste arquivo, porque o repositório é público.

---

## Etapa 5: outros erros

### P24. Conferência com o PJe 2.x
**Problema a resolver:** lembrar de registrar no SASIF o que muda no PJe: processos ajuizados, apensados, desapensados, suspensos e extintos.

**Situação em 01/01/2027:**
- **Fase 1 (exportação única):** concluída em 24/12/2026 (seção 3.7 da contextualização).
- **Fase 2 (gravação em lote):** concluída em 30/12/2026 (seção 3.7 da contextualização e `docs/ARQUIVO_DE_CONFERENCIA.md`). Falta, fora do SASIF, ajustar a rotina de conferência: a gravação passa a ser feita pela tela "Atualizar Um Devedor", e não pelos formulários.
- **Dados em dia:** a conferência de todos os devedores foi concluída.
- **Fase 3 (arquivo de atualização):** retomada pelo usuário em 01/01/2027. A Entrega 1 está concluída e testada; a Entrega 2 foi implementada em 01/01/2027 e aguarda os testes do usuário. Ver abaixo.

**Fase 3: verificação periódica das mudanças**

Uma rotina fora do SASIF verifica, a pedido do usuário e sem agendamento, o que mudou nos processos. Ela gera um único arquivo, com mudanças de vários devedores, montado a partir do backup completo. O SASIF o compara com o banco, e o usuário aprova item a item. O formato está na seção 6 de `docs/ARQUIVO_DE_CONFERENCIA.md`.

| Entrega | O que faz | Situação |
|---|---|---|
| 1. Abrir e comparar | Card "Atualizar Vários Devedores" (antes, "Abrir Arquivo de Atualização"), com todos os devedores numa só tela: grupos, filtros, marcação, totais e CSV. Não grava nada | Concluída e testada pelo usuário em 01/01/2027 |
| 2. Gravar e desfazer | Uma confirmação e uma gravação para todos os devedores, backup parcial, relatório único e "Desfazer Gravação" com vários devedores | Implementada em 01/01/2027. Aguarda os testes do usuário |

**Decidido para a Entrega 2:**
- **Gravação:** uma fila única, um devedor por vez. Em cada um, pilotos, demais e apensos. O problema em um processo só impede os que dependem dele; falta de internet, de resposta ou de permissão interrompe tudo.
- **Backup:** um só, `backup-parcial-antes-da-atualizacao-(data e hora).json`, apenas com os devedores que terão itens gravados. Identifica-se como parcial em `_info` (`tipo: "backup-parcial"` e `parcial: true`), e a restauração o recusa.
- **Relatório:** um só, com a coluna do devedor, os totais de cada um e o geral.
- **Se falhar no meio:** mostrar o que foi e o que não foi gravado. O que faltou aparece na própria tela ou ao reabrir o arquivo. Não guardar andamento no navegador.
- **Desfazer:** aceita os dois tipos de backup e permite escolher os processos. Não exclui nada. Se houver mais de um backup, usar do mais novo para o mais antigo; a tela deve explicar isso.
- O arquivo e os backups de um só devedor continuam como hoje.
