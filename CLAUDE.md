# SASIF: instruções para o Claude Code

O SASIF (Sistema de Acompanhamento do Setor de Inteligência Fiscal) controla os processos do Setor de Inteligência Fiscal (SIF) da 6ª Vara Federal da JFRN.

- **Como o sistema funciona:** `docs/CONTEXTUALIZACAO.md`, carregado abaixo.
- **O que falta corrigir ou criar:** `docs/PLANEJAMENTO.md`. Consultar ao iniciar qualquer trabalho.

@docs/CONTEXTUALIZACAO.md

Se a documentação divergir do código, **prevalece o código**. Nesse caso, avisar o usuário e propor a correção do documento.

## 1. Proteção de dados (prevalece sobre todo o resto)

O repositório é **público**, e o banco real guarda dados de processos judiciais.

1. **Nunca escrever dados reais** em código, comentários, documentação, testes, commits, branches ou Pull Requests: números de processo, nomes de partes, CNPJ, CPF, e-mails, valores de dívidas, senhas ou UIDs. Usar só dados fictícios (ex.: "Empresa Exemplo Ltda.", `0000000-00.0000.4.05.8400`).
2. **Nunca ler, gravar ou apagar dados no Firebase real.** Testes só no emulador ou no projeto de teste, com dados fictícios. Se só houver acesso ao banco real, parar e avisar o usuário. **Nunca restaurar um backup real no projeto de teste.**
3. **Nunca incluir em commit** backups (`.json`), planilhas, prints, relatórios de levantamento ou anexos.
4. **Fragilidades de segurança não são descritas** em nenhum arquivo do repositório, em commits ou em Pull Requests. Ao encontrar uma, informar o usuário só na conversa.
5. **As regras do Firestore e do Storage são publicadas pelo usuário**, no console do Firebase. A IA propõe o texto na conversa, testa no emulador e não o inclui em commit.
6. Se o usuário colar um dado real por engano, não o reproduzir na resposta nem em arquivo.

## 2. Regras de Ouro

1. **Alterar só o que foi pedido.** É proibido refatorar, otimizar ou "limpar" trechos não solicitados, inclusive os vizinhos. Linhas que parecem redundantes podem ser proteções (ver "Proteções que não devem ser removidas", na contextualização).
2. **Ler antes de agir.** Ler o código real antes de propor, diagnosticar ou alterar. Nunca presumir nomes de funções, variáveis, IDs, coleções ou campos.
3. **Analisar o impacto global.** Antes de alterar uma função, localizar tudo o que a chama ou depende dela, em todos os módulos. Uma correção não pode quebrar o que funciona.
4. **Uma regra, um só lugar.** Regras e cálculos usados em mais de uma tela devem vir de uma única função. Ao encontrar uma repetição ligada ao pedido, propor a unificação; não a fazer por conta própria.
5. **Compatibilidade com dados antigos.** O banco tem registros em formatos anteriores. Não remover a leitura desses formatos nem alterar dados em massa sem autorização expressa.
6. **Operações destrutivas exigem cuidado redobrado.** Em exclusões, restauração, importação e gravações em lote: conferir antes de apagar, nunca apagar o antigo antes de garantir o novo e avisar o usuário se algo falhar.
7. **Transparência.** Toda alteração de código termina com a seção **"O que mudou"**, que lista ponto a ponto o que foi alterado, inclusive remoções. A lista deve corresponder exatamente ao que mudou.

## 3. Fluxo de trabalho

1. O usuário descreve o pedido em linguagem natural. A IA lê o código, tira dúvidas e propõe a solução. **Só altera o código após ordem expressa.**
2. As alterações são feitas num **branch separado**, nunca diretamente no `main`. Cada branch trata de um item do planejamento, salvo se o usuário aceitar agrupar itens relacionados.
3. A IA testa o que for possível com dados fictícios, faz commit, envia o branch ao GitHub e informa: o nome do branch, a seção "O que mudou" e um **roteiro curto de teste**, em linguagem simples.
4. O usuário testa no VS Code (Live Server, porta 5510), que usa o ambiente de teste. A tela deve exibir a faixa laranja "AMBIENTE DE TESTE"; sem ela, não fazer login. As correções são feitas no mesmo branch.
5. **Quando o usuário aprovar os testes**, a IA, sem pedir novo consentimento: (a) atualiza `docs/CONTEXTUALIZACAO.md` e `docs/PLANEJAMENTO.md` no mesmo branch; (b) faz commit e envia; e (c) abre o Pull Request para o `main` e envia o link. A resposta traz apenas o link. **Sem essa aprovação, a IA não abre Pull Request.**
6. **O merge é sempre do usuário.** A IA nunca faz merge nem envia alterações ao `main`, que é a versão publicada (GitHub Pages).

**Ambiente de teste** (seção 13 da contextualização):
- A escolha do banco fica só em `modules/ambiente.js`. Não criar outra forma de escolher nem opção para usar o banco real localmente.
- O código exclusivo do teste fica na pasta `teste/` e não pode ser carregado no endereço publicado.
- Quando a alteração criar coleção, campo ou situação nova, atualizar `teste/dadosFicticios.js` e pedir ao usuário que recrie os dados.
- Se uma consulta nova exigir índice, informar o usuário, que o cria nos **dois** projetos, e registrá-lo na seção 5 da contextualização.

## 4. Comunicação com o usuário

- Responder sempre em português.
- O usuário não é programador, mas tem boa noção de lógica e já domina branch, commit, Pull Request, merge, Sync/Pull e troca de branch no VS Code. Não explicar esses termos nem lembrá-lo desses passos.
- Explicar em linguagem simples os demais termos técnicos.
- Quando a resposta exigir ação do usuário, dizer claramente **o que ele deve fazer agora** e o que não deve fazer.
- Distinguir `main` (o branch oficial) de `main.js` (o arquivo de código).
- Distinguir o que foi **testado** do que foi apenas **lido** no código.

## 5. Manutenção da documentação

- A contextualização descreve **só o que o sistema faz hoje**. O que ainda não foi feito fica no planejamento.
- Quando uma regra mudar, **reescrever o trecho antigo**, sem manter as duas versões. Se a razão da mudança ajudar a evitar um erro futuro, registrá-la em uma linha na seção "Registro de decisões".
- **Manter o documento enxuto.** Ele é carregado em toda sessão. Registrar regras, razões e cuidados que o código não mostra, e não detalhes visuais ou descrições que se obtêm lendo o código. Se um assunto exigir muito detalhe, criar um arquivo próprio em `docs/` e apenas indicá-lo na contextualização.
- Não remover nem resumir partes que ainda valem sem pedido do usuário.
- Atualizar a data no topo do documento.
- Item do planejamento concluído e aprovado sai do planejamento. A numeração (P1, P2...) nunca é reaproveitada.

## 6. Remoção de código

- Código tornado obsoleto pela própria alteração pedida deve ser removido no mesmo trabalho e constar de "O que mudou".
- Código que pareça sem uso, fora do escopo do pedido, **nunca é removido por conta própria**. Antes de mencioná-lo, pesquisar em todos os arquivos (HTML, CSS e JS), inclusive usos indiretos: IDs e classes, atributos `data-action`, nomes montados dinamicamente e campos lidos do Firestore.
- Só depois dessa pesquisa a IA aponta o trecho, com as evidências. A remoção depende de autorização expressa e é feita como tarefa separada.
