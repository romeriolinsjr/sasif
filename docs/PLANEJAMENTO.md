# SASIF: planejamento

*Iniciado em 21/12/2026. Atualizado em 30/12/2026.*

**Nada aqui está implementado.** Os itens estão em ordem de prioridade. Cada um é alinhado com o usuário antes de qualquer alteração e feito num branch próprio (ver `CLAUDE.md`). Depois de aprovado nos testes, sai desta lista e passa a constar de `CONTEXTUALIZACAO.md`. A numeração não é reaproveitada: novos itens recebem o próximo número livre, qualquer que seja a prioridade. Último número usado: P47.

- **Decidido:** a regra já foi aprovada pelo usuário.
- **A alinhar:** ponto que precisa de resposta antes da implementação.

Itens de segurança são tratados diretamente com o usuário e não constam deste arquivo, porque o repositório é público.

---

## Etapa 5: outros erros

### P24. Conferência com o PJe 2.x
**Problema a resolver:** lembrar de registrar no SASIF o que muda no PJe: processos ajuizados, apensados, desapensados, suspensos e extintos.

**Situação em 30/12/2026:**
- **Fase 1 (exportação única):** concluída em 24/12/2026 (seção 3.7 da contextualização).
- **Fase 2 (gravação em lote):** concluída em 30/12/2026 (seção 3.7 da contextualização e `docs/ARQUIVO_DE_CONFERENCIA.md`). Falta, fora do SASIF, ajustar a rotina de conferência: a gravação passa a ser feita pela tela "Abrir Arquivo Preenchido", e não pelos formulários.
- **Dados em atualização:** a conferência é feita um devedor por vez, fora do SASIF.

**Fase 3: verificação periódica das mudanças**
- **Não iniciar:** só depois que todos os devedores estiverem em dia e o usuário retomar o assunto.
- Uma rotina fora do SASIF verifica no PJe se há processos novos ou mudanças e avisa o usuário. O registro segue o mesmo procedimento da conferência, com aprovação.
- **Regra:** só avisar quando houver mudança ou quando a consulta falhar. Não deve gerar aviso de "nada novo", porque avisos vazios acabariam ignorados.
- **A alinhar:** a frequência e o que será verificado.
- Em princípio, não exige alteração no SASIF.
