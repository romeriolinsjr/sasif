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
- **Fase 2 (gravação em lote):** reaberta. Registrar as correções pelos formulários, processo por processo, é a parte mais lenta das conferências.
- **Dados em atualização:** a conferência é feita um devedor por vez, fora do SASIF.

**Fase 2: gravação em lote a partir de um arquivo de conferência**

São três entregas, cada uma no seu branch e com aprovação própria. As **Entregas 1** (exportação do arquivo de conferência) e **2** (separação das regras do processo em `regrasProcessos.js` e de `executarTransacao` em `transacao.js`) foram concluídas em 30/12/2026. Falta:
- **Entrega 3: importação**, dividida em duas partes:
  - **3A, comparação sem gravação:** concluída em 30/12/2026 (seção 3.7 da contextualização). O formato está em `docs/ARQUIVO_DE_CONFERENCIA.md`.
  - **3B, gravação e relatório:** em teste pelo usuário. Depois do merge, falta, fora do SASIF, ajustar a rotina de conferência: a gravação passa a ser feita por esta tela, e não pelos formulários.

**Decidido em 30/12/2026, depois do uso real do 3A:**
- **Andamento:** mostrar "X de Y processos" e avisar para não fechar a página. Se ela for fechada, vale o que já foi gravado.
- **Retomada e reunião de grupos:** abrir o mesmo arquivo de novo. O que já foi gravado aparece em "Já está assim".
- **Mudança depois de aberto o arquivo:** se mudou no SASIF o campo a gravar ou outro de que ele dependa, o processo não é gravado. Mudança em campo sem relação não impede.
- **Falha no piloto:** os apensos que dependem dele não são tentados.
- **Falta de resposta:** o resultado é "Não confirmado", e não "não gravado". A comparação final, lida do servidor, esclarece; se não for possível, o usuário reabre o arquivo.
- **CSV da comparação:** opcional. O relatório da gravação é obrigatório e baixado sozinho.
- **Correção de dígito:** par de CDAs em que só o dígito muda e o novo confere. Vem desmarcada.

**Já definido, para o 3B:**
- **Consultas fora da transação** (número repetido e apensos vinculados): consultar o servidor logo antes de cada gravação e conferir de novo ao final, com aviso no relatório.
- **Processo novo cujo identificador já foi usado e excluído:** ler o documento fora da transação e, dentro dela, só gravar. Com leitura e gravação na mesma transação, o Firebase 9.6.1 recusa (testado no emulador). O valor deve ser montado como objeto, e não com o campo pontuado `valorAtual.valor`, que criaria um campo com nome errado.
- **Nomes dos arquivos:** backup `backup-sasif-antes-da-importacao-AAAA-MM-DD-HHMMSS.json` e relatório `relatorio-importacao-AAAA-MM-DD-HHMMSS.csv`, com a mesma data e hora.

**Decidido, para toda a Entrega 3:**
- **Uso:** só o administrador importa. O backup automático vem depois da aprovação e antes da primeira gravação, com a confirmação de que foi salvo; se falhar, nada é gravado. Não altera a data do último backup.
- **Entram no lote:** status e motivo; tipo e vínculo ao piloto; valor e data do cálculo; CDAs; e processo novo, inclusive piloto. Também o autônomo que passe a piloto, se nenhum apenso apontar para ele; o status não muda sozinho, e há aviso se não for Ativo.
- **Continuam manuais:** exclusões, promoção de apenso, mudança de tipo de piloto com apensos, correção do número ou do exequente, observações do devedor e os demais cadastros.
- **Arquivo:** o mesmo da exportação, com `alteracoes` e `novos` preenchidos. Não se separam status e motivo; tipo, piloto e status; valor e data. Campo ausente significa "não alterar". Campo desconhecido, data futura, valor negativo, outra versão ou outro ambiente: recusa, com aviso. Fonte e observação não vão para o banco. O conteúdo é exibido como texto puro.
- **Gravação:** uma transação por processo, só com os campos aprovados, os que dependem deles, `uidUsuario` e `atualizadoEm`. Não usar `gravarEmLotes`: sem internet, a gravação fica pendente e ocorre depois. Ordem: pilotos, demais e apensos.
- **Status ao mudar o tipo:** o do arquivo, com aviso se for diferente do padrão; sem ele, a regra do SASIF. O motivo da suspensão só é exigido se o status ou o tipo for gravado.
- **Valor:** como no botão "Atualizar", com registro no histórico, inclusive no processo novo e quando só a data muda. O `tipo` do histórico deve ser exatamente "Atualização Manual"; com outro texto, a data deixa de ser recuperada.
- **Processo novo:** identificador interno igual ao número. Se já existir, mesmo que seja de processo com o número corrigido depois, recusar e avisar.
- **Divergência:** só se a mudança atingir o campo a gravar ou outro de que ele dependa. Vem desmarcada, mostra os três valores e pode ser marcada. A comparação "já está assim" vem antes, para que reabrir o arquivo conclua só o que faltou.
- **Falhas:** problema em um processo não impede os demais. Falta de internet, de resposta ou de permissão interrompe a gravação, e o restante consta como não tentado.
- **CDAs:** a tela separa acrescentadas, retiradas, texto alterado, texto que não é CDA e só formatação. Vem desmarcado o que retire CDA ou perca ou mude texto. O espaço não é separador, porque o número pode tê-lo (`41 4 25 000001-01`). Gravação com `; `. Lista vazia é recusada.
- **Formatos de CDA a reconhecer** (fictícios): `41 4 25 000001-01`, `41.4.25.000001-01` ou `4142500000101`; `35.000.001-1`; `FGRN202000001` e `CSRN202000001`; `00001/2020` e `0001/2020`; `1.041.000001/20-01`; `00001.000001/2020-01`. O formato desconhecido aparece com o texto original. Aspa solta no início é sobra de importação: retirá-la é só formatação.
- **Relatório em CSV:** o que foi gravado, o que não foi, com o motivo, e o que foi desmarcado, com valor anterior, novo, fonte e observação; e o total do devedor antes e depois (`somarDividas`).
- **Testes:** os dados fictícios devem ter todos os formatos de CDA acima. A simulação de falhas fica na pasta `teste/` e não funciona no endereço publicado.

**Fase 3: verificação periódica das mudanças**
- **Não iniciar:** só depois que todos os devedores estiverem em dia e o usuário retomar o assunto.
- Uma rotina fora do SASIF verifica no PJe se há processos novos ou mudanças e avisa o usuário. O registro segue o mesmo procedimento da conferência, com aprovação.
- **Regra:** só avisar quando houver mudança ou quando a consulta falhar. Não deve gerar aviso de "nada novo", porque avisos vazios acabariam ignorados.
- **A alinhar:** a frequência e o que será verificado.
- Em princípio, não exige alteração no SASIF.
