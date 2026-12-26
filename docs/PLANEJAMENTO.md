# SASIF: planejamento

*Iniciado em 21/12/2026. Atualizado em 26/12/2026.*

**Nada aqui está implementado.** Os itens estão em ordem de prioridade. Cada um é alinhado com o usuário antes de qualquer alteração e feito num branch próprio (ver `CLAUDE.md`). Depois de aprovado nos testes, sai desta lista e passa a constar de `CONTEXTUALIZACAO.md`. A numeração não é reaproveitada: novos itens recebem o próximo número livre, qualquer que seja a prioridade. Último número usado: P47.

- **Decidido:** a regra já foi aprovada pelo usuário.
- **A alinhar:** ponto que precisa de resposta antes da implementação.

Itens de segurança são tratados diretamente com o usuário e não constam deste arquivo, porque o repositório é público.

---

## Etapa 5: outros erros

### P24. Conferência com o PJe 2.x
**Problema a resolver:** lembrar de registrar no SASIF o que muda no PJe: processos ajuizados, apensados, desapensados, suspensos e extintos.

**Situação em 26/12/2026:**
- **Fase 1 (exportação única):** concluída em 24/12/2026 (seção 3.7 da contextualização).
- **Fase 2 (tela de aprovação, a partir de um arquivo):** encerrada sem implementação. Ver "Registro de decisões" na contextualização.
- **Dados em atualização:** a conferência é feita um devedor por vez, fora do SASIF, sem depender de alteração no app.

**Fase 3: verificação periódica das mudanças**
- **Não iniciar:** só depois que todos os devedores estiverem em dia e o usuário retomar o assunto.
- Uma rotina fora do SASIF verifica no PJe se há processos novos ou mudanças e avisa o usuário. O registro segue o mesmo procedimento da conferência, com aprovação.
- **Regra:** só avisar quando houver mudança ou quando a consulta falhar. Não deve gerar aviso de "nada novo", porque avisos vazios acabariam ignorados.
- **A alinhar:** a frequência e o que será verificado.
- Em princípio, não exige alteração no SASIF.

### P47. Busca por CDA quando há "e" entre os números
**Hoje:** `getCdasNormalizadas` (`utils.js`) separa as CDAs só por vírgula, ponto e vírgula ou quebra de linha. Em "número 1 e número 2", as duas viram um número só, e a busca não encontra nenhuma delas.
**Decidido:** reconhecer também o "e" isolado entre as CDAs, maiúsculo ou minúsculo, sem afetar letras que façam parte do número (como em "FGRN").
**Dados já gravados:** não fazer regravação em massa. O campo da busca é refeito quando o processo é salvo, o que ocorrerá na conferência dos devedores.
