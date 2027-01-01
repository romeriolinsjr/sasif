# SASIF: contextualização do projeto

*Atualizada em 01/01/2027, com base na leitura do código do commit `887fd6d` (21/12/2025) e nas alterações posteriores (ambiente de teste, restauração segura, horário das audiências, data do cálculo, textos com aspas, consulta dos processos no banco, apensos sem piloto válido, exclusões completas, troca do anexo de evento, exibição dos textos, telas conforme o perfil, rolagem, topo e fechamento das janelas, mensagens do login, soma da dívida, status inicial do apenso, aviso de piloto suspenso ou extinto, motivo da suspensão obrigatório, retirada da importação em lote, status ao desapensar e ao trocar o piloto, início das tarefas, reabertura da investigação arquivada, fase "Aguardando julgamento", data-limite dos encaminhamentos, correções nas datas e nos atrasos das tarefas, correções nas exportações, no relatório de incidentes e na busca, exportação para a conferência com o PJe, responsáveis dos encaminhamentos, gravação das demandas por mais de uma pessoa, cadastro de demanda sem duplicação, filtro "Ativo" dos relatórios, limpeza das sobras de exclusões, retirada do botão de completar CDAs, data do último backup, versão fixa das bibliotecas de PDF, aviso de backup antigo, ícone de exportação dos Relatórios, unificação das regras repetidas, exibição da data do cálculo, edição dos encaminhamentos na aba Eixos, busca de CDAs ligadas por "e", painel dos Grandes Devedores, retirada do Modo de Teste da restauração, painel atualizado em tempo real, busca por trecho da CDA, arquivo de conferência de um devedor, separação das regras do processo, abertura do app logo depois de uma publicação, comparação do arquivo de conferência preenchido, gravação dos itens aprovados, backup de um devedor antes da gravação, "Desfazer Gravação", backup completo mais rápido, edição do devedor pela sua tela, comparação do arquivo de atualização e gravação com vários devedores).*

Este documento descreve o que o sistema faz **hoje**. A indicação "(muda no P...)" aponta uma alteração já decidida, descrita em `PLANEJAMENTO.md` e ainda não implementada.

## 1. O que é o SASIF

Aplicativo web, instalável como PWA, que substituiu uma planilha de Excel no controle dos processos do Setor de Inteligência Fiscal (SIF) da 6ª Vara Federal da JFRN, especializada em execuções fiscais e ações correlatas. Ele complementa o PJe com controles que o PJe não oferece. Os dados são digitados à mão; não há integração com o PJe.

**Uso:** desenvolvido para cerca de 5 (cinco) pessoas. O banco de processos é **comum** a todos os usuários; só as Tarefas do Mês são **pessoais**.

## 2. Como o SIF trabalha (conceitos que orientam as regras)

**Tipos de demanda**
- **Grandes devedores:** executados com as dívidas mais altas da vara. É o centro do sistema.
- **Demandas estruturais:** ações complexas sobre problemas sociais, econômicos ou institucionais persistentes.
- **Investigação fiscal:** incidentes em que a Fazenda busca responsabilizar terceiros (ocultação de patrimônio, sócios de fachada etc.). Por isso as partes se chamam suscitante e suscitado.
- **Combate à fraude:** projeto futuro, sem tela no sistema.

**Piloto, apenso e autônomo**
- **Piloto:** processo que concentra a tramitação de várias execuções fiscais contra o mesmo devedor.
- **Apenso:** processo reunido ao piloto. Depois da citação, é **baixado** no PJe, e tudo passa a tramitar no piloto.
- **Autônomo:** processo que tramita sozinho, porque não há piloto ou porque está em fase diferente da dele.

**Condições para apensar:** (a) mesmo executado; (b) mesmo exequente; (c) ambos execuções fiscais; e (d) mesma fase processual.

**Situações que o sistema precisa comportar**
- Um devedor tem um piloto **para cada exequente**.
- Pode haver **mais de um piloto** para o mesmo devedor e exequente. Exemplo: o primeiro grupo foi suspenso por parcelamento e as execuções novas, exigíveis, formaram outro grupo.
- Se a dívida do piloto for paga, ele é extinto e um dos apensos passa a ser o piloto.
- Se o parcelamento for rescindido, o piloto suspenso volta a tramitar, e os grupos podem ou não ser reunidos.

## 3. Regras de negócio

### 3.1 Processos (`processos.js` e `regrasProcessos.js`)
- Número com 20 dígitos e exequente são obrigatórios. Número repetido é recusado no cadastro, mas não na edição.
- Apenso exige um piloto do **mesmo devedor e do mesmo exequente**, conferido no banco ao salvar. O app não confere a fase nem a classe, que ficam a critério do usuário.
- **Piloto suspenso ou extinto:** ao salvar um vínculo novo pelo formulário, o app informa a situação e pergunta se deve continuar, sem impedir. Não pergunta ao editar um apenso que já está no grupo.
- **O piloto com apensos não muda de tipo.** Para trocar o piloto, promove-se um apenso; para desfazer o grupo, desapensam-se todos.
- **Apenso sem piloto válido** (inexistente, que deixou de ser piloto ou de outro devedor) e **tipo inválido:** aparecem no topo da lista, em "Processos a corrigir", e ao final do CSV e do PDF, com indicação. A correção é manual, pela edição.
- **Status:** Ativo, Suspenso, Baixado ou Extinto. Sem status gravado, o app exibe Ativo.
- **Status inicial do apenso:** Baixado. A troca ocorre no formulário, ao escolher o tipo "Apenso", salvo se o status for Extinto, e o usuário pode alterá-la. Se desistir do apenso antes de salvar, o status volta ao que era. Abrir um apenso para edição não muda o status.
- **Motivo da suspensão:** obrigatório quando o status é Suspenso; nos demais, não é gravado. Processos antigos suspensos sem motivo são exibidos normalmente, mas qualquer edição pelo formulário exige informá-lo.
- **Cadastro de motivo:** em Configurações ou pelo botão "Cadastrar novo motivo" do formulário do processo, ambos por `cadastrarMotivo` (`configuracoes.js`). Nome repetido, sem diferenciar maiúsculas, acentos nem espaços a mais (`simplificarTexto`, em `utils.js`), não gera outro cadastro. A edição de um motivo não faz essa conferência.
- **Suspender ou reativar o piloto não altera os apensos.** É intencional: eles já estão baixados.
- **Ordem da lista:** por exequente; em cada um, primeiro o piloto, com os apensos recolhidos, e depois os autônomos. É a ordem desejada, e vale também nas exportações. Os sem exequente válido vêm no início.
- **Promover a piloto** (apenso ou autônomo): o escolhido vira piloto, Ativo e sem motivo de suspensão; o antigo piloto e os demais apensos passam a apensos dele, tudo numa só gravação. O antigo piloto fica **Baixado**, sem motivo de suspensão, salvo se Extinto, caso em que continua Extinto; os demais apensos mantêm o status. Sem piloto válido, só o escolhido é alterado.
- **Promoção em grupo suspenso:** a suspensão não passa ao novo piloto. A confirmação avisa e pede que ela seja registrada nele, se ainda valer.
- **Desapensar:** o apenso vira autônomo e **Ativo**, sem motivo de suspensão, salvo se Extinto, caso em que continua Extinto.
- **Apenso que muda de tipo pela edição:** segue a regra de desapensar (`getStatusAoDesapensar`), já na tela, e o usuário pode alterar o status antes de salvar. Se ele já o tiver mudado à mão, vale a escolha dele. Se voltar a "Apenso", o status volta ao que era.
- Os processos desapensados ou trocados antes de 24/12/2026 mantiveram o status antigo. A correção é manual, pela edição.

### 3.2 Valor da dívida
- O valor vigente fica em `valorAtual` (`valor` e `data` do cálculo). As atualizações ficam em `historicoValores`.
- **Data do cálculo:** só a informada no botão "Atualizar", que é gravada à meia-noite em ponto. No cadastro, na edição e na antiga importação, a data gravada é o momento da gravação. Para distinguir, usar sempre `getDataDoCalculoInformada` (`utils.js`). Para obter a data do valor vigente, inclusive a recuperada do histórico, usar `buscarDataDoCalculo` (`regrasProcessos.js`), que serve à página do processo e ao arquivo de conferência.
- **Valor devolvido por "Desfazer Gravação":** gera no histórico o registro "Gravação Desfeita", com a data do cálculo que se conhecia antes (`dataDoCalculo`) e a data gravada que voltou (`dataRestaurada`). Enquanto o valor vigente for esse, vale a data do registro.
- **Exibição, na página do processo:** "cálculo de" ou "registrado em (...), sem data do cálculo". As edições anteriores a 22/12/2026 trocavam a data do cálculo pela da edição. Por isso, o app procura a data certa no histórico, pelo mesmo valor, sem alterar o banco; se esse valor também foi registrado por edição, vale "registrado em".
- **Botão "Atualizar":** o usuário informa o valor e a data do cálculo. **Edição do processo:** se o valor mudar, grava a data do dia e registra no histórico; se não mudar, não toca no valor nem na data.
- `valorDivida` é o **formato antigo**: o app lê, mas não grava mais. Para obter o valor, usar sempre `getValorDaDivida` (`utils.js`).
- **Soma do devedor** ("Valor Total (Gerencial)"): os **extintos** não entram no valor nem na quantidade; o quadro informa à parte quantos são. Exequente só com extintos não aparece no quadro. Baixados **devem** entrar, porque os apensos são baixados e a dívida continua sendo cobrada no piloto; continuam somados mesmo que o piloto esteja extinto.
- **Situação da cobrança** (`getSituacaoDaCobranca`, em `utils.js`): "Em cobrança", "Suspenso" ou "Situação a conferir". O apenso segue o piloto, porque é baixado e a dívida é cobrada lá. Ficam a conferir o apenso sem piloto válido ou de piloto extinto ou baixado e o processo baixado que não é apenso.
- **Filtro "Ativo" dos Relatórios:** inclui os processos sem `status`. Como o banco não procura campo ausente, os ativos são separados depois da leitura.
- **Total da tela Relatórios:** soma tudo o que o filtro trouxe, inclusive extintos, para corresponder às linhas listadas. Por isso, pode ser maior que o da página do devedor.

### 3.3 Análise dos devedores (`utils.js`, `getAnaliseStatus`)

| Prioridade | Prazo entre análises |
|---|---|
| 1 | 30 (trinta) dias |
| 2 | 45 (quarenta e cinco) dias |
| 3 | 60 (sessenta) dias |

O prazo conta da última análise registrada ("Visto"). Aviso amarelo nos últimos 7 (sete) dias e vermelho depois de vencido. Devedor nunca analisado fica pendente, com contagem desde o cadastro.

**Painel dos Grandes Devedores** (`devedores.js`, `renderPainel`), acima da lista:
- Mostra os devedores por prioridade, as análises pendentes, os processos por status e tipo e o valor total, por situação da cobrança e por exequente. "Em tramitação" é o status Ativo.
- Conta só os processos de devedores cadastrados, para que o total seja igual à soma das páginas dos devedores. O processo sem exequente entra na quantidade, mas não no valor, como na página do devedor.
- **Faixa amarela:** processos sem valor, processos a corrigir e situação a conferir, com os devedores. Cada processo só consta de um dos dois últimos; por isso, a quantidade a conferir pode não corresponder à linha do valor, que inclui os dois casos.
- **Tempo real:** o painel usa uma escuta de todos os processos (`escutarProcessosDoPainel`), ligada só enquanto a página está aberta. Quando um processo muda, só o painel é redesenhado. A passagem do dia não o atualiza: os prazos de análise são refeitos quando a tela é redesenhada.
- **Custo:** cada abertura da página lê todos os processos, e cada processo alterado com ela aberta custa mais uma leitura.

### 3.4 Tarefas do Mês (`tarefas.js`; coleção `diligenciasMensais`)
- São pessoais: toda consulta filtra por `userId`. As regras do banco também exigem isso.
- **Única:** aparece só no mês da data alvo. **Recorrente:** aparece todo mês, a partir do mês da data alvo. Se o mês for passado, aparece como pendente desde ele. As cadastradas antes de 24/12/2026 mantêm o início que tinham (o mês que estava na tela).
- **Dia 29, 30 ou 31:** nos meses mais curtos, a recorrente vale no último dia do mês (`getDataDaRecorrente`, em `utils.js`, usada nas Tarefas do Mês e no Dashboard).
- Navegação limitada a 24 (vinte e quatro) meses, contado o mês atual.
- Cada mês da recorrente tem cumprimento próprio, em `historicoCumprimentos` (chave `AAAA-MM`).
- **Verificação opcional** (`requerVerificacao`): Pendente → Pendente de Verificação → Cumprido. Desfazer volta uma etapa.
- **Editar uma recorrente** encerra a original e cria outra, a partir do mês exibido ou, se for posterior, do mês da nova data alvo. A original vai até o mês anterior, para não haver mês sem tarefa nem com duas. Se a versão editada já estava encerrada e a nova data passar do fim dela, vale o mês exibido. Os cumprimentos do mês da mudança e dos seguintes passam para a nova versão; se ela virar única, só o do próprio mês.
- **Dashboard:** mostra as pendentes e as "Pendente de Verificação" que estão atrasadas ou vencem em até 7 (sete) dias. A recorrente tem até duas linhas: a dos atrasos de todos os meses, com o vencimento mais antigo e a quantidade, e a do vencimento próximo. O clique abre o mês da linha.
- Excluir apaga todos os meses, com o histórico.
- `criadoEm` **não é a data real do cadastro**: é o dia 1º do mês em que a tarefa começa a aparecer. `recorrenciaTerminaEm` é o fim da recorrência. A conferência dos dois fica só em `tarefaValeNoMes` (`utils.js`), usada nas Tarefas do Mês e no Dashboard.

### 3.5 Investigação Fiscal (`investigacaoFiscal.js`)
- Três fases, cada uma marcada como Pendente, Sim (gravado como `feito`) ou Não Aplicável: **Decisão de Tutela, Designação de Audiência e Julgamento Final**.
- Atenção: `audiencia: feito` significa audiência **designada**, e não realizada. Por isso a fase gravada em seguida é "Aguardando audiência".
- A fase gravada (`faseAtual`) é calculada ao salvar, pela etapa mais avançada: Ajuizado → Decisão de tutela → Aguardando audiência → Julgado.
- **"Aguardando julgamento"** não é gravada: é exibida no lugar de "Aguardando audiência" quando a última audiência cadastrada já passou (dia e hora). Sem audiência cadastrada, a fase não muda. Para exibir a fase, usar sempre `getFaseDaInvestigacao` (`utils.js`), que também trata a suspensão.
- O app não sabe se a audiência ocorreu. Se foi cancelada ou adiada, é preciso excluí-la ou cadastrar a nova data.
- "Previsão da próxima conclusão" (`prazoRetorno`) é preenchida à mão. **Não há prazo automático** para julgar depois da audiência.
- Arquivar apaga o prazo de retorno.
- **Reabrir** (nos detalhes da arquivada): volta às ativas com fases, audiências e suspensão mantidas. A nova previsão é opcional; sem ela, a investigação não aparece no Dashboard. A arquivada como Julgada volta como Julgada, e a janela avisa: a fase não muda sozinha, porque depende do motivo da reabertura.
- Não há vínculo com `grandes_devedores`.

### 3.6 Demandas Estruturais (`demandasEstruturais.js`)
- Uma por grande devedor, que precisa já estar cadastrado; o app confere os dois pontos no banco ao salvar. Tudo fica num único documento.
- **Identificador:** o do devedor, para que dois cadastros ao mesmo tempo não criem duas demandas. As anteriores a 26/12/2026 têm identificador sorteado. Por isso, procurar a demanda sempre pelo campo `devedorId`.
- Abas: Visão Geral, Atores, Histórico, Encaminhamentos e Eixos.
- **Gravação:** toda alteração de uma demanda já cadastrada passa por `gravar` ou, nos eventos, por `alterarComPergunta` e `alterarDemanda`, que leem a demanda no banco e aplicam só o que mudou. Nunca gravar as listas da memória. Sem internet, o app avisa e não grava.
- **Mesmo item alterado por duas pessoas:** o app mostra como ele está no banco e pergunta se deve gravar a versão de quem salva por último. Só contam os campos que a janela edita. O app não sabe quem fez a outra alteração.
- **Exclusão de ato ou evento:** recusada se ele recebeu encaminhamentos depois da confirmação.
- Um evento do Histórico pode gerar um ato vinculado em Encaminhamentos (`atoProcessualId` e `historicoEventId`).
- Cada evento aceita **um** anexo. Na troca, o antigo só é apagado depois de o novo ser enviado e gravado.
- **Ator que saiu da demanda** (ex.: decisão judicial) é marcado como excluído (`exclusao`, com data e motivo) e pode ser reincluído. Continua na lista e nos encaminhamentos antigos, mas não pode ser escolhido em novos. Só o ator que nenhum encaminhamento cita pode ser apagado.
- **Atores de mesmo nome:** permitidos, porque a mesma entidade pode ter dois representantes. Ao cadastrar ou renomear, o app avisa e pergunta se deve continuar. Onde aparecem como responsáveis, levam o nome do representante.
- **Nomes dos responsáveis:** usar sempre `getNomesDosResponsaveis`, que lê também o formato antigo. Serve às abas Encaminhamentos e Eixos e ao Dashboard, na ordem da aba Atores. Responsável sem cadastro aparece como "Ator não encontrado".
- Cada encaminhamento tem responsáveis, prazo, eixo, situação (pendente ou cumprido) e comentário.
- **Edição dos encaminhamentos:** o lápis da aba Encaminhamentos a liga e desliga, e ela vale também na aba Eixos. O lápis da aba Eixos é só para os nomes e as descrições dos eixos.
- **Prazo do encaminhamento:** texto livre (`prazo`, o que o juiz fixou), data-limite (`dataLimite`) ou ambos. Só a data gera alerta; o app não interpreta o texto.
- **Alerta** (`getDataLimiteInfo`, em `utils.js`): só para os pendentes, vermelho se vencido e amarelo se vence hoje ou em até 7 (sete) dias. Aparece nas abas Encaminhamentos e Eixos e no Dashboard, que lista só os que têm alerta.

### 3.7 Conferência com o PJe (`conferenciaPje.js`, `comparacaoConferencia.js`, `arquivoDeAtualizacao.js`, `importacaoConferencia.js` e `telaDesfazer.js`)
- **Exportação única** (Configurações → Conferência com o PJe): CSV com os processos de todos os devedores, para comparar com o PJe fora do SASIF. Não grava nada.
- **Arquivo de conferência** (mesma página): `.json` com a situação de todos os processos de **um** devedor, inclusive as CDAs, como estão no campo, e as observações do devedor, só para leitura. Também não grava nada. Usa números e nomes, e não os identificadores internos; identifica o banco de origem e a versão do formato. As partes `alteracoes` e `novos` saem vazias, para preenchimento fora do SASIF.
- **Formato dos arquivos de conferência e de atualização:** campos, obrigatoriedade, valores aceitos e exemplos ficam em `docs/ARQUIVO_DE_CONFERENCIA.md`. Ao mudar o que a tela aceita ou o que a exportação grava, atualizar esse documento, de que depende quem preenche o arquivo.
- **Atualizar Um Devedor** (mesma página, só administrador): compara o arquivo de conferência preenchido com o banco, para marcar item a item, e grava só os itens marcados. O CSV da comparação é opcional.
  - **Recusa e impedimento:** erro de forma recusa o arquivo inteiro, com a lista de todos os problemas; problema de um item impede só esse item.
  - **Vem desmarcado o que exige decisão** (`ALERTAS`, em `comparacaoConferencia.js`): divergência entre o banco e a situação exportada, entrada ou saída de Extinto, perda, correção de dígito ou mudança de texto de CDA, valor zero ou muito diferente, data do cálculo anterior e piloto suspenso ou extinto. Só pode ser marcado em conjunto pelo filtro próprio, com confirmação, e se não tiver outro aviso desse tipo.
  - **"Já está assim"** é conferido antes da divergência, para que se possa reabrir o mesmo arquivo depois de parte das correções.
  - **Apenso que depende de piloto do mesmo arquivo:** fica bloqueado enquanto o piloto estiver desmarcado.
  - **Total antes e depois:** usa `somarDividas`, como a página do devedor.
- **Gravação dos itens marcados** (`gravacaoConferencia.js`), nesta ordem, que não deve mudar: backup dos devedores com itens marcados; confirmação do usuário de que foi salvo; gravação; comparação final, lida do servidor; e relatório em CSV, baixado sozinho, mesmo se a gravação for interrompida. O backup é feito de novo a cada gravação, inclusive ao reabrir o mesmo arquivo; sem ele, nada é gravado. Não muda a data do último backup.
  - **Uma transação por processo,** só com os campos aprovados e os que dependem deles, na ordem pilotos, demais e apensos. O valor segue a regra do botão "Atualizar", com registro no histórico, inclusive no processo novo.
  - **Processo novo:** o identificador interno é o número. Se já existir, a gravação é recusada.
  - **Mudança depois de aberto o arquivo:** se atingir o campo a gravar ou outro de que ele dependa (`CAMPOS_CONFERIDOS`), o processo não é gravado. A referência é o que estava na tela, e não a situação exportada.
  - **Falhas:** o problema em um processo não impede os demais, salvo os apensos que o item vincula a ele, se for o piloto. Falta de internet, de resposta ou de permissão interrompe tudo, e o que restou fica como "Não tentado".
  - **Limite de espera:** na leitura de vários devedores (abertura, backup e comparação final), conta só o tempo sem avanço (`comLimiteSemAvanco`).
  - **"Não confirmado":** o banco não respondeu a tempo, e a gravação pode ter ocorrido. A comparação final esclarece; se não for possível, o usuário atualiza a página e reabre o arquivo.
  - **Retomada e reunião de grupos:** abrir o mesmo arquivo de novo. O que já foi gravado aparece em "Já está assim".
- **Backup antes da gravação** (`backupDevedor.js`): baixado antes de gravar e antes de desfazer, com o cadastro do devedor, os processos e o histórico de valores, lidos do servidor. Em `_info`, traz o tipo (`backup-devedor`, de um só devedor, ou `backup-parcial`, da gravação de vários), o banco de origem e as quantidades. Guarda também o que se vai gravar em seguida (`gravacao`), para que se reconheça o que foi alterado depois por outro caminho. A restauração o recusa.
- **Desfazer Gravação** (mesma página, só administrador; `telaDesfazer.js` e `desfazerGravacao.js`): abre um dos dois tipos de backup, mostra o que mudou desde ele e devolve aos valores anteriores os processos marcados. Segue a mesma ordem e os mesmos cuidados da gravação.
  - **O que volta:** status, motivo, tipo, piloto, valor, data do cálculo e CDAs, exatamente como estavam, inclusive campo ausente ou formato antigo. O histórico não é apagado.
  - **Nada é excluído:** o processo cadastrado depois do backup e o que não está mais no devedor são só listados.
  - **Alterado depois, por outro caminho:** vem desmarcado, com aviso. O app não percebe se a mesma conta salvou o processo sem mudar nenhum dado.
  - **Piloto e apensos:** quem volta a piloto é gravado antes dos apensos; quem deixa de ser, depois deles. O processo que depende de outro só volta junto com ele. O piloto com apenso cadastrado depois do backup fica impedido.
  - **Backup com vários devedores:** a tela começa desmarcada, com um bloco por devedor e filtro. "Marcar os visíveis" deixa de fora, com aviso, os alterados por outro caminho, os impedidos e os que dependem de um processo não marcado. O dependente nunca é marcado sozinho, nem depois de desfazer uma parte. Devedor não mais cadastrado impede só ele.
  - **Mais de um backup:** usar primeiro o mais novo. Na ordem inversa, o que mudou nas gravações seguintes aparece como alterado por outro caminho.
  - **Para refazer:** abrir, em "Desfazer Gravação", o backup baixado antes de desfazer.
- **Atualizar Vários Devedores** (mesma página, só administrador; `arquivoDeAtualizacao.js`): compara com o banco o arquivo de atualização, um `.json` com mudanças de **vários** devedores, montado fora do SASIF a partir do backup completo, e grava os itens marcados.
  - **Regras:** as mesmas do arquivo de conferência para comparar, avisar, desmarcar o que exige decisão e bloquear o apenso. O filtro de um aviso mostra os itens de todos os devedores juntos.
  - **Tela:** um bloco por devedor, só com os processos que têm proposta. Os totais, por devedor e geral, consideram todos os processos de cada um.
  - **Referência:** a data do backup completo (`backupGeradoEm`), exibida na tela e no CSV. Com mais de 7 (sete) dias, há aviso amarelo, sem impedir. O que mudou no processo desde então aparece como divergência.
  - **Limites:** 100 devedores e 500 processos com proposta.
  - **Recusa do arquivo inteiro:** os erros de forma, entre eles devedor ou processo repetido, processo de `alteracoes` sem a situação necessária à comparação e referência ausente, inválida ou futura. CNPJ não cadastrado ou repetido no banco impede só aquele devedor, que fica fora dos totais.
  - **Leitura:** devedores, exequentes e motivos são lidos uma só vez em cada etapa, e não a cada devedor.
  - **Gravação:** uma confirmação, um backup, um relatório e uma fila só, um devedor por vez. A confirmação mostra também as extinções, a referência e os totais por devedor.
  - **Comparação final:** só dos devedores com itens marcados. Se um deles não puder ser comparado (ex.: CNPJ alterado), só ele fica sem ela, com aviso.
  - **Tempo e leituras:** no projeto de teste, 134 processos levaram 47 (quarenta e sete) segundos para gravar. No emulador, com 100 devedores e 5.000 processos, abrir e gravar 500 custou cerca de 23.000 leituras.
- **Comparação de CDAs** (`cdas.js`): reconhece os formatos, separa o que mudou do que é só formatação e confere o dígito verificador, que só gera aviso. O espaço não separa CDAs, porque o número pode tê-lo.
- **Data do cálculo no arquivo de conferência:** a informada ou a recuperada do histórico, com a origem. Se for desconhecida, vem `null`, nunca a do lançamento. Se a leitura do histórico falhar, o arquivo não é gerado.
- As duas exportações estão disponíveis também ao perfil `usuario`.
- Inclui baixados e extintos. No CSV, o devedor sem processos tem linha própria, para que se note se há processos dele no PJe.
- As duas leem do servidor: sem internet, avisam e não geram arquivo incompleto.
- O piloto vem do vínculo gravado, e não da posição na lista.
- **Observação** (no arquivo de conferência, `avisos`) indica: apenso sem piloto válido, tipo inválido, exequente diferente do piloto, suspenso sem motivo, número repetido (com o outro devedor) e devedor não encontrado.
- **Data do cálculo no CSV:** só a informada no botão "Atualizar" (ver 3.2). Fica vazia nos demais casos, inclusive quando a página do processo a recupera do histórico, que o CSV não consulta.
- A antiga **importação em lote**, feita para planilhas do PJe 1.x, foi retirada em 23/12/2026.
- Os processos novos são cadastrados um a um. Os já importados são lidos como os demais, mas podem guardar um vínculo antigo em `processoPilotoId` (ver seção 10).
- **`cdasNormalizadas`:** servia à busca antiga por CDA. Continua sendo gravado ao salvar o processo, mas nada mais o lê: a busca usa o campo `cdas` (ver seção 4). O antigo botão "Completar CDAs para a Busca", que o preenchia, está no histórico do GitHub (P41).

### 3.8 Exclusões (`exclusoes.js`)
- A confirmação mostra as quantidades. A ordem não deve mudar: arquivos, registros vinculados e, por último, o principal. Se algo falhar, o principal continua na tela, e basta repetir.
- **Processo:** leva corresponsáveis, constrições, audiências, anexos, incidentes e histórico de valores. Se for piloto, leva também os seus apensos (só os do mesmo devedor).
- **Devedor:** impedida enquanto houver demanda estrutural. Leva os processos, com tudo o que está ligado a eles.
- **Investigação:** leva as audiências. **Demanda:** leva os arquivos dos eventos, mas não o devedor.
- **Evento de demanda:** apaga também o anexo e o ato vinculado. Se o arquivo não puder ser apagado, o evento é mantido.
- **Exequente ou motivo em uso:** impedida, com a quantidade de processos.
- **Eixo:** permitida; os encaminhamentos ficam sem eixo.
- Arquivo que já não existe no Storage não impede a exclusão.

### 3.9 Limpeza das sobras (`sobras.js`)
- As exclusões anteriores a 23/12/2026 deixaram registros sem dono. "Limpar Sobras de Exclusões" (Gerenciamento de Dados, só administrador) os lista e apaga os tipos que o usuário marcar.
- **Apaga:** corresponsáveis, constrições, audiências, anexos (com os arquivos) e histórico de valores de processos inexistentes; audiências de investigações inexistentes; e incidentes de devedores inexistentes.
- **Só lista:** incidentes cujo processo não está cadastrado no devedor, porque o cadastro aceita isso e podem estar certos; demandas e processos sem devedor; e registros sem indicação do dono.
- **Cópia:** ao clicar em "Continuar", antes da confirmação, o app baixa um `.json` com os registros marcados. Serve só para consulta, e a restauração o recusa. É necessária porque o backup não inclui o histórico de valores de processos excluídos.
- Se o arquivo de um anexo não puder ser apagado, o registro é mantido, para repetir a limpeza.
- Não procura arquivos do Storage sem registro no banco (ver "Registro de decisões").

## 4. Telas

| Menu | Conteúdo |
|---|---|
| Dashboard | Aviso de backup antigo (só administrador) e cinco quadros: Próximas Tarefas, Análises Pendentes, Investigações Fiscais, Próximas Audiências e Encaminhamentos |
| Grandes Devedores | Painel com os números gerais (ver 3.3), lista, cadastro, "Visto", exportação em CSV e PDF; detalhes com resumo financeiro e processos. A edição do devedor abre pela lista ou pelos detalhes e, ao salvar ou cancelar, volta à tela de origem |
| Investigação Fiscal | Lista das ativas, janela única para criar, ver e editar, audiências próprias e arquivadas |
| Demandas Estruturais | Lista e detalhes em cinco abas |
| Tarefas do Mês | Tarefas do usuário, mês a mês |
| Relatórios | Processos, valor da execução, constrições patrimoniais e incidentes, com PDF |
| Configurações | Exequentes, motivos de suspensão, incidentes, conferência com o PJe e, só para administrador, gerenciamento de dados. Oculta para o perfil `consulta` |

**Página do processo:** dados, valor e histórico, corresponsáveis, constrições, audiências, incidentes (consulta, edição e exclusão; o cadastro é em Configurações) e anexos.

**Janelas:** toda janela é aberta por `exibirJanela` (`ui.js`), que cria o topo fixo com o "x". A que não cabe na tela rola por dentro, com os botões no fim, sem serem fixos.
- **Só de leitura ou de exportação** (`soLeitura`): fecha no "x", no Esc e no clique fora; não tem botão "Fechar".
- **De preenchimento:** o clique fora não fecha. "x", Esc e "Cancelar" (`data-janela="fechar"`) perguntam antes de descartar, só se algum campo mudou.
- **Edição da investigação:** "Cancelar" volta aos detalhes; o "x" fecha.
- **Restauração:** o "x" aciona o primeiro botão da janela, que deve ser o de cancelar ou o único.
- Os formulários de página inteira (devedor, processo, exequente e motivo) não são janelas e não avisam ao sair. As comparações dos arquivos de conferência e de atualização e "Desfazer Gravação" avisam, se alguma marcação mudou (`definirPerguntaAoSair`, em `navigation.js`).

**Busca global** (a partir de três caracteres): razão social e nome fantasia (qualquer trecho), número de processo e de incidente (pelo início) e CDA. Não procura CNPJ, corresponsável nem Investigação Fiscal.
- **CDA** (`procurarPorCda`, em `main.js`): qualquer trecho, a partir de quatro dígitos; com três, só o número inteiro. Mostra até dez processos, com a CDA encontrada e o aviso de quantos faltam. O processo achado também pelo próprio número aparece uma só vez, sem a indicação da CDA.
- **Procura na memória:** o banco não procura parte de um número dentro de uma lista. Por isso, a primeira busca com três ou mais dígitos lê todos os processos, e uma escuta os mantém em dia até o app ser fechado (`carregarProcessosDaBusca`).
- **Separação das CDAs** (`getCdasNormalizadas`, em `utils.js`): vírgula, ponto e vírgula, linha ou "e" com espaço dos dois lados; sem os espaços, o "e" pode ser letra do número.

## 5. Dados

Firebase: Firestore (dados), Storage (anexos) e Authentication (contas). Os vínculos entre documentos são textos com o identificador do outro; o banco não os confere.

| Coleção | Conteúdo e campos principais |
|---|---|
| `grandes_devedores` | `razaoSocial`, `cnpj` (só dígitos), `nomeFantasia`, `nivelPrioridade` (1 a 3), `observacoes`, `dataUltimaAnalise`, `uidUsuario` |
| `processos` | `devedorId`, `exequenteId`, `numeroProcesso` (20 dígitos), `tipoProcesso` (`piloto`, `apenso`, `autônomo`, com acento), `processoPilotoId`, `status`, `motivoSuspensaoId`, `cdas`, `cdasNormalizadas`, `valorAtual` |
| `processos/{id}/historicoValores` | `valor`, `data`, `tipo`; no registro "Gravação Desfeita", também `dataRestaurada` e `dataDoCalculo` |
| `corresponsaveis` | `processoId`, `nome`, `cpfCnpj` |
| `penhoras` (constrições) | `processoId`, `descricao`, `valor`, `data` (**texto** AAAA-MM-DD) |
| `anexos` | `processoId`, `nomeOriginal`, `storagePath`, `downloadURL`, entre outros |
| `audiencias` | Compartilhada: ligada a processo (`processoId`, `devedorId`) ou a investigação (`investigacaoId`, `tipo: investigacaoFiscal`). `numeroProcesso` e `razaoSocialDevedor` são **cópias** do cadastro |
| `incidentesProcessuais` | `devedorId`, `numeroIncidente`, `numeroProcessoPrincipal`, `descricao`, `status`. O vínculo com o processo é pelo **número** |
| `exequentes` | `nome`, `cnpj` |
| `motivos_suspensao` | `descricao` |
| `diligenciasMensais` | Ver 3.4 |
| `investigacoesFiscais` | `numeroProcesso`, `suscitante`, `suscitado`, `descricao`, `dataAjuizamento`, `prazoRetorno`, `fasesStatus`, `faseAtual`, `isSuspended`, `status` |
| `demandasEstruturais` | `devedorId`, `descricaoGeral`, `eixos[]`, `atores[]` (com `exclusao`, se houver: `data` em **texto** AAAA-MM-DD e `motivo`), `eventos[]`, `atosDeAudiencia[].encaminhamentos[]` (com `dataLimite`, se houver, em **texto** AAAA-MM-DD) |
| `usuarios` | O documento tem como nome o UID da conta; campo `perfil` |
| `controle` | Só o documento `ultimoBackup`, com o campo `data`. Só o administrador tem acesso |

**Formatos antigos ainda lidos:** datas como objeto com `seconds` e `nanoseconds` (backups anteriores a 22/12/2026 e dados restaurados deles), `valorDivida` (processos), `entidadeId` (encaminhamentos; hoje `entidadeIds[]`), incidentes com status "Em Andamento" ou "Concluído" (hoje Ativo ou Inativo; usar `getStatusDoIncidente`, em `utils.js`) e processos sem `status`.

**Storage:** `anexos/{processoId}/...` e `demandas/{demandaId}/eventos/...`.

**Índices compostos do Firestore** (necessários no projeto real e no de teste; escopo "Coleção"). Sem um deles, a lista correspondente não carrega:

| Coleção | Campos, nesta ordem |
|---|---|
| `grandes_devedores` | `nivelPrioridade` crescente, `razaoSocial` crescente |
| `diligenciasMensais` | `userId` crescente, `dataAlvo` crescente |
| `corresponsaveis` | `processoId` crescente, `criadoEm` decrescente |
| `penhoras` | `processoId` crescente, `criadoEm` decrescente |
| `anexos` | `processoId` crescente, `criadoEm` decrescente |
| `audiencias` | `processoId` crescente, `dataHora` decrescente |
| `audiencias` | `investigacaoId` crescente, `dataHora` decrescente |
| `investigacoesFiscais` | `status` crescente, `criadoEm` decrescente |
| `investigacoesFiscais` | `status` crescente, `prazoRetorno` crescente |

## 6. Acesso

- Login por e-mail e senha. As contas são criadas **pelo usuário**, no console do Firebase; o cadastro pelo público está desativado.
- Toda pessoa precisa de um documento em `usuarios`, com um destes perfis, em minúsculas:

| Perfil | Permissão |
|---|---|
| `administrador` | Tudo, inclusive backup e restauração. A conta também precisa constar da lista de administradores nas regras do Firebase |
| `usuario` | Lê e edita os dados comuns e as próprias tarefas |
| `consulta` | Só lê. Não vê botões de alteração, Tarefas do Mês, o quadro Próximas Tarefas nem Configurações |

- Conta sem perfil, ou com perfil escrito de outra forma, não acessa dado algum e vê a tela de **acesso negado**. Sem internet, essa tela não aparece.
- **O que o perfil `consulta` não vê** fica numa lista única, em `acesso.js`. Ao criar um botão que altere dados, conferir se ela já o cobre.
- **Mensagens do login e de "Esqueci minha senha"** (`auth.js`): nunca indicam se o e-mail está cadastrado. Senha errada, e-mail desconhecido e conta desativada recebem a mesma mensagem, porque o Firebase informa a conta desativada mesmo com a senha errada. Falta de conexão, excesso de tentativas e e-mail mal escrito têm mensagem própria; as outras falhas mostram o código do erro.
- **Link de redefinição de senha:** abre uma página do Firebase (`sasif-app.firebaseapp.com`), que usa a chave web do projeto. Esse endereço precisa constar da lista de sites da chave, no Google Cloud (APIs e serviços → Credenciais). Sem ele, a página informa que o link expirou, mesmo recém-enviado (ocorreu até 23/12/2026).
- **Mensagens de falha:** ao gravar, usar `mensagemDeFalha`; ao carregar listas, `tratarFalhaDeLeitura` (`acesso.js`). Elas distinguem a falta de permissão das outras falhas.
- **As regras do Firestore e do Storage são a proteção efetiva.** Esconder um botão melhora o uso, mas não protege.

## 7. Arquitetura

Site estático, sem etapa de compilação: HTML, CSS e JavaScript em módulos, publicado no GitHub Pages. Firebase 9.6.1; jsPDF 4.2.1 e jsPDF-AutoTable 5.0.9 para os PDFs.

**Versão das bibliotecas de PDF** (`index.html`): é fixa, e o navegador recusa o arquivo se o conteúdo não corresponder ao `integrity`. Ao trocar a versão, trocar também esse código e testar os PDFs de todas as telas.

**Na raiz:** `index.html`, `style.css`, `manifest.json`, `service-worker.js` (busca na rede primeiro e confere se cada arquivo do SASIF mudou; a cópia guardada só é usada sem internet; registrado só no endereço publicado), `cors.json` (referência; só vale se aplicado manualmente ao Storage) e `.gitignore`.

**`.gitignore`:** impede o commit de `.json`, `.csv`, `.pdf`, planilhas e da pasta `dados-locais/`, que podem ter dados reais. Um `.json` novo do próprio sistema precisa de exceção nele. Em `teste/`, só passam os arquivos com nome iniciado por `ficticio-`.

**Em `modules/`:**

| Módulo | Responsabilidade |
|---|---|
| `ambiente.js` | Decide entre o banco real e o de teste (única regra) |
| `firebase.js` | Conexão: `auth`, `db`, `storage` |
| `acesso.js` | O que a tela mostra conforme o perfil e mensagens de falta de permissão |
| `state.js` | Memória compartilhada: listas carregadas, perfil e escutas |
| `utils.js` | Formatação, máscaras, datas (`getSafeDate`), textos (`escaparTexto`) e prazos |
| `ui.js` | Janelas (`exibirJanela`), avisos (`showToast`), menu lateral e tela de carregamento |
| `navigation.js` | Troca de páginas (`navigateTo`), pergunta antes de sair e desligamento das escutas |
| `main.js` | Abertura do app, escutas gerais e busca global |
| `auth.js` | Login e redefinição de senha |
| `dashboard.js` | Página inicial |
| `devedores.js` | Grandes devedores e exportações |
| `processos.js` | Processos e acessórios (o módulo mais complexo) |
| `regrasProcessos.js` | Regras e consultas para gravar um processo. Não lê a tela nem grava: quem chama mostra as mensagens e grava |
| `transacao.js` | Gravação que lê o banco antes (`executarTransacao`), com limite de espera, e a classe `Aviso` |
| `tarefas.js` | Tarefas do Mês |
| `relatorios.js` | Relatórios e PDFs |
| `configuracoes.js` | Exequentes, motivos, incidentes, backup e restauração |
| `conferenciaPje.js` | Exportações para a conferência com o PJe: CSV de todos os devedores e arquivo de conferência de um devedor |
| `cdas.js` | Reconhecimento e comparação de CDAs e conferência do dígito |
| `comparacaoConferencia.js` | Confere o arquivo preenchido e o compara com o banco. Só lê |
| `arquivoDeAtualizacao.js` | Confere o arquivo de atualização e compara cada devedor, com as regras de `comparacaoConferencia.js`. Só lê |
| `importacaoConferencia.js` | Tela da comparação dos dois arquivos (filtros, marcação, resumo e CSV) e condução da gravação |
| `gravacaoConferencia.js` | Grava os itens marcados e faz a comparação final. Não lê a tela |
| `gravacaoPorProcesso.js` | O que a gravação da conferência e "Desfazer Gravação" fazem igual: uma transação por processo, falhas e interrupção |
| `backupDevedor.js` | Backup feito antes da gravação, de um ou de vários devedores: gera, confere e lê |
| `desfazerGravacao.js` | Compara com o banco o backup de um ou de vários devedores e devolve os valores. Não lê a tela |
| `telaDesfazer.js` | Tela de "Desfazer Gravação" e condução da gravação |
| `relatorioConferencia.js` | Resultado da gravação e de "Desfazer Gravação": janela e relatório em CSV |
| `exclusoes.js` | Exclusão de um registro com tudo o que está ligado a ele |
| `sobras.js` | Limpeza dos registros sem dono, deixados por exclusões antigas |
| `investigacaoFiscal.js` | Investigação Fiscal |
| `demandasEstruturais.js` | Demandas Estruturais |

**Em `teste/`:** código exclusivo do ambiente de teste (ver seção 13).

**Abertura:** login → leitura do perfil em `usuarios` → escutas gerais (devedores, exequentes e motivos) → Dashboard. *Escuta* é o aviso automático do banco quando um dado muda.

## 8. Backup e restauração (`configuracoes.js`)

- **Backup:** gera `backup-sasif-AAAA-MM-DD.json` com todas as coleções de `COLLECTIONS_SCHEMA` e, em `_info`, a data, o banco de origem e as quantidades. Lê cada coleção uma só vez e o histórico de valores em blocos paralelos. Sem internet, dá erro. **Não inclui** os arquivos anexos (só os endereços), as contas nem as regras do Firebase.
- **Data do último backup:** gravada em `controle/ultimoBackup` e exibida no menu lateral só para o administrador. Fica fora do backup e da restauração, para que restaurar um arquivo antigo não mostre a data errada. O backup automático da restauração e os feitos antes de uma gravação não a alteram.
- **Aviso de backup antigo:** no topo do Dashboard, só para o administrador, quando o último backup tem mais de 7 (sete) dias ou não há registro dele. O limite fica só em `getDiasDeBackupAntigo` (`utils.js`), usada também no aviso do arquivo de atualização. O texto vem de `getAvisoDeBackup`, usada também na cor da data no menu. Se a data não puder ser lida, não há aviso, para não dar alarme falso.
- **Restauração:** substitui o conteúdo do banco pelo do arquivo, nesta ordem, que não deve mudar: conferir o arquivo; mostrar o resumo; gerar um backup automático do estado atual; gravar; conferir; apagar o que não consta do arquivo; conferir de novo. Se falhar, basta repetir com o mesmo arquivo ou restaurar o backup automático.
- **O que a restauração mantém:** os perfis de acesso (`usuarios`), as coleções ausentes do arquivo e o histórico de valores que ele não informar.
- **Arquivo recusado:** backup de um só devedor ou parcial, vazio, danificado, com quantidades divergentes de `_info`, sem devedores, processos ou exequentes, ou gerado em outro banco. Os backups anteriores a 22/12/2026 não têm `_info`; neles, a origem e as quantidades não são conferidas.
- **Limitação:** nada impede que outra pessoa edite dados durante a restauração. A janela pede que todos fechem o SASIF.
- **No ambiente de teste**, antes de restaurar, o app avisa para nunca usar um backup real.

## 9. Ao criar uma coleção nova

São **quatro** providências. Se uma faltar, a falha pode passar despercebida:

1. incluí-la em `COLLECTIONS_SCHEMA`, para entrar no backup (salvo `controle`, que fica fora de propósito), e em `NOMES_DAS_COLECOES`, para aparecer no resumo da restauração (`configuracoes.js`);
2. pedir ao usuário que a inclua nas **regras do Firestore** dos dois projetos, sem o que só o administrador terá acesso;
3. registrá-la na seção 5 deste documento, com os índices que exigir;
4. incluir exemplos em `teste/dadosFicticios.js`.

Se a coleção for ligada a processo, devedor ou investigação, incluí-la também em `exclusoes.js` e em `sobras.js`. Um módulo novo precisa constar da lista de `service-worker.js`. Uma pasta nova no Storage também precisa constar das regras do Storage.

## 10. Proteções que não devem ser removidas

| Proteção | Razão |
|---|---|
| `getSafeDate` antes de usar datas (`utils.js`) | As datas podem vir em formatos diferentes, sobretudo após uma restauração. Sem ela, a tela quebra (erro que já ocorreu) |
| Conversão para a hora local ao editar audiência (`renderAudienciaFormModal`) | `toISOString` sozinho dá a hora universal, e cada edição somava 3 horas ao horário |
| `escaparTexto` em todo texto do banco ou de planilha exibido na tela, inclusive números e identificadores (`utils.js`) | Sem ela, o texto pode aparecer cortado ou alterado, e, nos formulários, salvar grava o texto incompleto. Usar em todo campo novo, uma única vez, só ao montar a tela, nunca ao gravar nem no CSV e no PDF |
| `hrefDoAnexo` nos links dos anexos (`utils.js`) | Só aceita endereços da internet. Usar em todo link cujo endereço venha do banco |
| Leitura do processo no servidor antes de promover, desapensar, apensar ou salvar audiência (`buscarProcesso`, em `regrasProcessos.js`) | O processo pode ser aberto por qualquer caminho e alterado por outra pessoa. Uma lista em memória já causou falhas e pilotos de outro devedor |
| Conferência do tipo e do devedor ao buscar os apensos de um piloto (`buscarApensosDoPiloto`, em `regrasProcessos.js`) | Há autônomos que guardam um vínculo antigo em `processoPilotoId`, gravado pela antiga importação em lote; sem ela, seriam excluídos com o piloto |
| Exclusão do registro principal por último e consultas no servidor (`exclusoes.js`) | Na ordem inversa, uma falha deixaria sobras que nenhuma tela mostra |
| Leitura dos vinculados antes dos donos e nova conferência antes de apagar (`sobras.js`) | Na ordem inversa, o acessório de um processo cadastrado durante a leitura pareceria sem dono e seria apagado |
| Conferência do caminho `processos/` no histórico de valores (`sobras.js`) | A consulta alcança também cópias do antigo Modo de Teste (`processos_TESTE`), se houver |
| Leitura da demanda no banco ao gravar (`alterarDemanda`, em `demandasEstruturais.js`) | Tudo fica num só documento, com listas. Regravar a lista da memória apagaria o que outra pessoa incluiu, e, sem internet, a gravação ficaria pendente e faria isso depois |
| Classe `Aviso` definida só em `transacao.js` | As telas reconhecem por ela (`instanceof Aviso`) a mensagem que deve ser mostrada. Com uma segunda classe, apareceria a mensagem genérica |
| Identificador do item novo criado ao abrir a janela (`prepararJanela`) | Se fosse criado ao salvar, tentar de novo depois de uma falha duplicaria o item |
| Anexo novo do evento mantido quando o banco não responde (`handleSaveEvento`) | O evento pode ter sido gravado; apagar o arquivo deixaria um link sem arquivo |
| Demanda nova gravada sem ler antes o documento com `transacao.get` (`criarDemanda`) | O Firebase 9.6.1 recusaria a gravação se o devedor já teve uma demanda, depois excluída |
| Hora do envio no endereço do anexo do evento (`handleSaveEvento`) | Com o mesmo nome, o arquivo novo substituiria o antigo, e a exclusão do antigo apagaria o novo |
| `if (!container) return` no início das funções de tela | O banco pode responder depois que o usuário trocou de página |
| Desligar as escutas em `navigation.js` (`unsubscribeAllListeners`) e de novo antes de criar outra | Evita escutas duplicadas. Em Demandas e Investigação, desliga também os cliques, que ficam na página inteira e usam nomes de ação iguais |
| Mesmo desligamento ao abrir a página do devedor (`devedores.js`) | Ela não passa por `navigateTo`; sem isso, a tela podia voltar sozinha para Demandas e apagar o que se digitava |
| Atualização da página aberta dos Grandes Devedores sem `navigateTo` (`atualizarGrandesDevedores`, em `devedores.js`) | `navigateTo` religaria a escuta do painel, e cada "Visto" leria todos os processos de novo |
| Primeira resposta que não vem do servidor ignorada no painel (`escutarProcessosDoPainel`, em `devedores.js`) e na busca (`carregarProcessosDaBusca`, em `main.js`) | Sem internet, o Firestore responde "zero processos", sem erro |
| Recarregar a página quando a conta sai ou é trocada (`main.js`) | Desliga todas as escutas e cliques e limpa da memória os dados da conta anterior |
| Ouvinte único de cliques com `closest("[data-action]")` | Funciona mesmo depois de a tela ser redesenhada e quando o clique cai no ícone dentro do botão |
| `stopPropagationActions` (`demandasEstruturais.js`) | Evita que o clique no botão acione também a linha |
| Remover e recolocar o ouvinte (`tarefas.js`) | Evita executar a ação duas vezes |
| Conversão de datas em todos os níveis no backup e na restauração | As demandas têm datas dentro de listas |
| Datas marcadas antes do `JSON.stringify` (`marcarDatas`) | O Firebase as converte antes, sem a marca, e elas deixariam de ser datas ao restaurar |
| Leitura com `source: "server"` no backup e na restauração | Sem internet, o Firestore responde "zero itens", sem erro |
| Recusa do backup de um devedor e do parcial antes de qualquer outra conferência (`lerArquivoDeBackup`, em `configuracoes.js`) | A restauração apaga o que não consta do arquivo: apagaria os outros devedores |
| Limite de espera nas gravações da restauração | Sem internet, a gravação espera para sempre, sem erro |
| Conferência com `COLLECTIONS_SCHEMA`, backup automático e digitação de "RESTAURAR" | Protegem uma operação irreversível |
| Divisão de consultas em blocos de 10 e de gravações em lotes de 500 | Limites do Firebase nessa versão |
| Leitura dos formatos antigos (seção 5) | Pode haver registros antigos no banco |
| Perfil "usuario" quando a leitura do perfil falha sem ser por recusa, como na falta de internet (`main.js`) | O app não libera funções de administrador na dúvida. O acesso aos dados é decidido pelas regras |
| Botão desativado durante o envio de anexo | Evita anexo duplicado |
| "x" e "Cancelar" desativados durante o envio de anexo (`travarJanela`) | Fechar a janela não cancela o envio, e o usuário poderia supor que sim |
| `data-conta-como-campo` no anexo atual do evento | Sem ele, remover o anexo não contaria como alteração, e a janela fecharia sem perguntar |
| Aviso retirado da página por tempo e sem receber cliques, salvo no "×" (`showToast` e `style.css`) | Avisos invisíveis se acumulavam e cobriam botões, inclusive o "Entrar" |
| Tela de login esvaziada ao abrir o app (`main.js`) | O login e as janelas usam o mesmo identificador `error-message`; sem isso, os erros das janelas não aparecem |
| Conferência do projeto conectado antes de cada lote (`teste/dadosFicticios.js`) | Impede que a recriação dos dados fictícios apague outro banco |
| Remoção só do service worker e das cópias do SASIF (`teste/ambienteTeste.js`) | Outro app do usuário pode usar o mesmo endereço local |
| Conferência de cada arquivo com o servidor e cópia fora da memória da aba (`CONFERIR_NO_SERVIDOR` e `semCopiaNaMemoria`, em `service-worker.js`) | O navegador reaproveita os arquivos por alguns minutos. Logo depois de uma publicação, misturava novos e antigos, e o app não abria (ocorreu em 30/12/2026). As duas são necessárias |
| `podeSairDaPagina` também ao abrir a página do devedor (`devedores.js`) | Pela busca, ela não passa por `navigateTo`; sem isso, as marcações da comparação seriam perdidas sem aviso |
| Campos em ordem alfabética ao comparar o processo com o que estava na tela (`normalizar`, em `gravacaoPorProcesso.js`) | O Firebase pode devolver valor e data em ordem trocada, e o processo parecia alterado sem ter sido (ocorreu nos testes de 30/12/2026). O emulador não mostra isso |
| Conferência da resposta perdida (`enviada` e `jaTemOProposto`, em `gravacaoPorProcesso.js`) | O Firebase repete a transação quando a resposta se perde; sem ela, a própria gravação pareceria mudança de outra pessoa |
| Registro "Gravação Desfeita" com a data que se conhecia (`montarRegistroDeValorDesfeito`, em `regrasProcessos.js`) | O histórico não é apagado; se a gravação mudou só a data, e não o valor, a data desfeita reapareceria |
| Processo novo lido fora da transação e gravado só com `set` (`gravacaoConferencia.js`) | Com leitura e gravação juntas, o Firebase 9.6.1 recusa o identificador que já foi usado e excluído |
| Apóstrofo no início do texto que pareça fórmula, nos CSV da comparação e da gravação (`semFormula`) | O Excel trataria o texto como fórmula, e não como texto |
| Marca invisível no início do CSV | Faz o Excel exibir os acentos |

## 11. Regras reunidas em um só lugar

Usar sempre estas funções, sem repetir a regra em outra tela. Não há, hoje, repetição conhecida.

| Regra | Onde fica | Quem usa |
|---|---|---|
| Prazos de análise | `PRAZOS_DE_ANALISE` (`utils.js`) | Cálculo, texto de ajuda e formulário do devedor |
| Ordem dos processos | `ordenarProcessos` (`utils.js`) | Tela do devedor, exportações e conferência com o PJe |
| Soma das dívidas | `somarDividas` (`utils.js`) | Página do devedor, painel dos Grandes Devedores, comparação dos arquivos de conferência e de atualização e "Desfazer Gravação" |
| Data do cálculo do valor vigente | `buscarDataDoCalculo` e, com o histórico já lido, `resolverDataDoCalculo` (`regrasProcessos.js`) | Página do processo, arquivo de conferência, a sua comparação e "Desfazer Gravação" |
| Validações, status, motivo, CDAs e atualização do valor do processo | `regrasProcessos.js` | Formulário, promoção, desapensamento, botão "Atualizar", comparação e gravação do arquivo de conferência |
| Prazo da investigação | `getPrazoStatus` (`utils.js`) | Investigação Fiscal e Dashboard |
| Tabela de encaminhamentos | `montarTabelaDeEncaminhamentos` (`demandasEstruturais.js`) | Abas Encaminhamentos e Eixos |

## 12. Registro de decisões

- **Service worker "rede primeiro":** mantido em novembro de 2025. A alternativa exigiria mudar a versão do cache a cada publicação.
- **Encaminhamento cumprido:** só com fundo verde, sem texto riscado, para facilitar a leitura.
- **Plano Blaze do Firebase:** necessário para o Storage. O plano gratuito bloqueou o acesso aos anexos em novembro de 2025.
- **Lista de administradores nas regras do Firebase (21/12/2026):** fica fora do banco para que o acesso total não dependa da coleção `usuarios`, que pode ser perdida ou alterada.
- **Restauração não altera os perfis (22/12/2026):** voltar aos do arquivo poderia devolver acesso a quem o perdeu ou retirar o do administrador.
- **Motivo "Outro" descartado (21/12/2026):** em vez dele, há um atalho para cadastrar novo motivo, que fica disponível nos demais processos e nos relatórios.
- **Ator excluído é marcado, e não apagado (23/12/2026):** impedir a exclusão não atenderia à saída por decisão judicial, e apagar o ator tiraria o nome dos encaminhamentos antigos.
- **Importação em lote retirada, e não adaptada (23/12/2026):** o objetivo passou a ser saber o que mudou no PJe, com aprovação do usuário antes de gravar. O código antigo está no histórico do GitHub.
- **Backup programado do Google descartado (26/12/2026):** é cobrado à parte, e o usuário não quer custo adicional. Pela mesma razão, a recuperação de arquivos apagados do Storage foi desativada: o anexo excluído não pode ser recuperado. Não propor de novo recursos pagos sem informar o custo.
- **Gravação em lote da conferência com o PJe (fase 2 do P24) reaberta (30/12/2026):** foi encerrada em 26/12/2026, porque repetiria as regras dos formulários em outro lugar. Foi reaberta porque registrar as correções uma a uma é a parte mais lenta, e as regras foram antes separadas em `regrasProcessos.js`, para uso comum. Regras mantidas na conferência: nada é gravado sem aprovação; apenso com status Baixado não é divergência, salvo extinção; processo não encontrado no PJe só é listado, nunca excluído nem alterado por esse motivo; arquivos com dados reais nunca entram no repositório.
- **Backup só do devedor antes da gravação (31/12/2026):** substituiu o completo, que era lento e lia dados que a gravação não altera. Como a restauração não serve para um só devedor, foi criado "Desfazer Gravação".
- **"Desfazer Gravação" com vários devedores começa desmarcado (01/01/2027):** decisão do usuário. Se viesse tudo marcado, seria fácil desfazer por engano o que estava certo em outros devedores.
- **Arquivos do Storage sem registro no banco (26/12/2026):** as exclusões anteriores a 23/12/2026 podem ter deixado alguns. O usuário decidiu não os procurar: não atrapalham o uso, e um programa para apagá-los não poderia ser testado antes nos dados fictícios. Se for preciso, conferir à mão, no console do Firebase: é sobra a pasta de `anexos/` ou `demandas/` cujo nome não aparece num backup novo.
- **Modo de Teste da restauração retirado (28/12/2026):** gravava o backup em coleções com o sufixo `_TESTE`, no banco em uso, que nenhuma tela mostrava. A conferência do arquivo, o resumo e o backup automático já protegem a restauração. O card "Limpar Dados de Teste", que apagava essas cópias, saiu junto, depois de usado no banco real.
- **Porta 5510 (22/12/2026):** exclusiva do SASIF, porque o navegador separa os dados por endereço e porta, e outro projeto do usuário usa a 5500.
- **Storage não ativado no projeto de teste (22/12/2026):** exigiria o plano pago. Por isso, os anexos são simulados.

## 13. Ambiente de teste

Projeto próprio no Firebase (`sasif-teste`), só com dados fictícios e três contas, uma de cada perfil.

- **Escolha do banco (`modules/ambiente.js`):** o real só é usado em `https://romeriolinsjr.github.io/sasif/`. Qualquer outro endereço, inclusive um desconhecido, usa o de teste. Se o endereço publicado mudar, essa regra precisa mudar.
- **No VS Code:** Live Server na porta **5510** (`.vscode/settings.json`).
- **Faixa laranja "AMBIENTE DE TESTE"** em todas as telas, com o nome do projeto conectado. No endereço publicado, ela não existe.
- **Recriar Dados Fictícios** (Configurações → Gerenciamento de Dados, só administrador): apaga tudo, menos `usuarios`, e grava o conjunto padrão, com datas relativas ao dia da recriação e tarefas para cada conta.
- **Simular Falha na Gravação** (Conferência com o PJe, só administrador; `teste/falhasDaGravacao.js`): escolhe a falha da próxima gravação e, se ela interromper, onde ocorre (quarto processo, segundo ou terceiro devedor), para usar com os arquivos de situações variadas ou com "Desfazer Gravação". Abrir a página de novo a desfaz.
- **Gerar Arquivo Fictício de Um Devedor** (Conferência com o PJe, só administrador; `teste/arquivoFicticio.js`): gera arquivos com situações variadas, com 200 processos ou com erros. Depende dos devedores "Conferência Modelo Ltda." e "Volume Fictício S.A." do conjunto padrão.
- **Gerar Arquivo Fictício de Vários Devedores** (mesma página e mesmo módulo): gera arquivos com situações variadas, com volume e backup antigo ou que devem ser recusados. Depende do conjunto padrão, que tem dois devedores com o mesmo CNPJ para este teste.
- **Anexos simulados:** nenhum arquivo é enviado nem guardado; o link abre uma página de aviso. Arquivo com "erro" no nome simula falha de envio; com "preso", falha de exclusão; e com "sumido", arquivo que já não existe. O envio verdadeiro e as regras do Storage **não** são testados aqui. O simulador imita só as funções do Storage que o app usa; se outra for usada, incluí-la em `teste/storageSimulado.js`.
- **Service worker:** não é registrado; se houver um do SASIF no endereço local, é removido com as cópias.
- **É proibido restaurar um backup real neste ambiente.** As regras do Firestore são as mesmas do projeto real, salvo o identificador do administrador.
