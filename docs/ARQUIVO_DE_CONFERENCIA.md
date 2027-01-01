# Arquivos de conferência e de atualização: formato

*Versão 1 dos dois formatos. Atualizado em 01/01/2027.*

As seções 1 a 5 tratam do arquivo de conferência, de um só devedor. A seção 6 trata do arquivo de atualização, de vários devedores, que usa as mesmas regras.

Este documento serve a quem preenche o arquivo de conferência de um devedor. O arquivo sai do SASIF com a situação dos processos, recebe as propostas de mudança (`alteracoes` e `novos`) e volta ao SASIF em Configurações → Conferência com o PJe → **Atualizar Um Devedor** (só administrador). A tela compara o arquivo com o banco e grava só os itens que o administrador marcar.

Todos os exemplos são fictícios. **O arquivo real tem dados de processos e nunca entra no repositório.**

## 1. Regras gerais

- **Preencher só `alteracoes` e `novos`.** O resto fica como saiu da exportação: `situacao` é a base para saber se o SASIF mudou depois dela.
- **Campo ausente significa "não alterar".** Para não mexer em algo, não escreva o campo. Um bloco com `null` (ex.: `"status": null`) é recusado.
- **Nome de campo desconhecido é recusado**, para que um erro de digitação não passe despercebido. Os nomes são sem acento: `alteracoes`, `situacao`, `observacao`.
- **Número do processo:** os 20 dígitos, com ou sem a pontuação do CNJ (`0000101-00.2025.4.05.8400` ou `00001010020254058400`).
- **Datas:** `AAAA-MM-DD`, existentes e não futuras.
- **Valores:** número sem aspas, com ponto decimal e sem separador de milhar (`1234.56`), de zero para cima, com até duas casas.
- **Motivo e exequente:** o nome cadastrado no SASIF, que consta de `opcoes`. Não importam maiúsculas, acentos nem espaços a mais.
- **`fonte` e `observacao`:** textos opcionais, exibidos na tela e no CSV da comparação. Não vão para o banco. Convém sempre informar a fonte e, nas extinções, registrar na observação se houve trânsito em julgado.
- **Cada processo aparece uma só vez**, somando `alteracoes` e `novos`. Várias mudanças do mesmo processo vão no mesmo item.

## 2. Partes do arquivo

| Campo | Obrigatório | Conteúdo |
|---|---|---|
| `arquivo` | Sim | Identificação: `sistema`, `tipo`, `versao`, `projeto` e `geradoEm`. Não alterar |
| `devedor` | Sim | `cnpj` (localiza o devedor), `razaoSocial` e `observacoes`. As observações são só para leitura: a alteração é manual. Os arquivos exportados antes de 30/12/2026 não as trazem e são aceitos |
| `opcoes` | Não | `exequentes` e `motivos` cadastrados. Não alterar |
| `situacao` | Sim | Os processos no momento da exportação. Não alterar |
| `alteracoes` | Sim | Mudanças em processos já cadastrados. Pode ser uma lista vazia |
| `novos` | Sim | Processos a cadastrar. Pode ser uma lista vazia |

**Campos de `situacao`:** `numero`, `exequente`, `tipo`, `piloto` (número ou `null`), `status`, `motivo`, `valor`, `dataDoCalculo` (ou `null`, se desconhecida), `origemDaData`, `cdasTexto` (como está no SASIF) e `avisos`.

## 3. `alteracoes`

Cada item tem `numero` (obrigatório) e pelo menos um destes blocos: `status`, `tipo`, `valor` ou `cdas`. Em todos os blocos, `fonte` e `observacao` são opcionais.

### 3.1 `status`: status e motivo

| Campo | Obrigatório | Valores aceitos |
|---|---|---|
| `para` | Sim | `"Ativo"`, `"Suspenso"`, `"Baixado"` ou `"Extinto"` |
| `motivo` | Só se `Suspenso` | Motivo cadastrado. Nos demais status, não informar (ou `null`) |

Não pode vir junto com `tipo`: quando o tipo muda, o status vai dentro dele.

```json
{
  "numero": "0000101-00.2025.4.05.8400",
  "status": {
    "para": "Suspenso",
    "motivo": "Parcelamento",
    "fonte": "Decisão de 10/11/2026",
    "observacao": "Parcelamento informado pela exequente"
  }
}
```

Extinção:

```json
{
  "numero": "0000102-00.2025.4.05.8400",
  "status": {
    "para": "Extinto",
    "fonte": "Sentença de 05/10/2026",
    "observacao": "Trânsito em julgado certificado em 20/11/2026"
  }
}
```

### 3.2 `tipo`: tipo, piloto e status

| Campo | Obrigatório | Valores aceitos |
|---|---|---|
| `para` | Sim | `"piloto"`, `"apenso"` ou `"autônomo"` (com acento) |
| `piloto` | Só se `apenso` | Número do piloto. Nos demais tipos, não informar (ou `null`) |
| `status` | Não | Os mesmos de 3.1. Sem ele, vale a regra do SASIF: ao apensar, Baixado; ao desapensar, Ativo; o Extinto continua Extinto; nas demais mudanças, o status não muda |
| `motivo` | Só se `status` for `Suspenso` | Motivo cadastrado |

Apensar, ou trocar de piloto:

```json
{
  "numero": "0000103-00.2025.4.05.8400",
  "tipo": {
    "para": "apenso",
    "piloto": "0000101-00.2025.4.05.8400",
    "fonte": "Decisão de 12/11/2026"
  }
}
```

Desapensar, já suspenso:

```json
{
  "numero": "0000104-00.2025.4.05.8400",
  "tipo": {
    "para": "autônomo",
    "status": "Suspenso",
    "motivo": "Embargos à execução",
    "fonte": "Decisão de 12/11/2026"
  }
}
```

Autônomo que passa a piloto:

```json
{
  "numero": "0000105-00.2025.4.05.8400",
  "tipo": { "para": "piloto", "fonte": "Decisão de 12/11/2026" }
}
```

O piloto pode ser um processo de `novos` ou um autônomo que passe a piloto no mesmo arquivo. Nesse caso, desmarcar o piloto na tela bloqueia também os apensos dele.

### 3.3 `valor`: valor e data do cálculo

| Campo | Obrigatório | Valores aceitos |
|---|---|---|
| `para` | Sim | Número, conforme a seção 1 |
| `dataDoCalculo` | Sim | Data do cálculo. Para mudar só a data, repetir o valor atual |

```json
{
  "numero": "0000106-00.2025.4.05.8400",
  "valor": {
    "para": 152340.75,
    "dataDoCalculo": "2026-11-15",
    "fonte": "Petição da exequente de 18/11/2026"
  }
}
```

### 3.4 `cdas`: lista de CDAs

| Campo | Obrigatório | Valores aceitos |
|---|---|---|
| `para` | Sim | A lista **completa** de CDAs, uma por item, inclusive as que não mudam. Não pode ser vazia nem ter repetição |

A CDA que não constar da lista é tratada como retirada. Dentro de cada item, não usar vírgula, ponto e vírgula, quebra de linha nem "e" entre espaços, que separam uma CDA da outra. O espaço é aceito.

```json
{
  "numero": "0000107-00.2025.4.05.8400",
  "cdas": {
    "para": ["41 4 25 000001-19", "41 6 25 000002-61"],
    "fonte": "Certidões anexas à inicial"
  }
}
```

**Formatos reconhecidos:** `41 4 25 000001-19`, `41.4.25.000001-19` ou `4142500000119` (inscrição da Fazenda Nacional, com conferência do dígito); `35.000.001-1`; `FGRN202000001` e `CSRN202000001`; `00001/2020` e `0001/2020`; `1.041.000001/20-01`; `00001.000001/2020-01`. Outro formato é aceito e aparece com o texto original.

### 3.5 Várias mudanças no mesmo processo

```json
{
  "numero": "0000108-00.2025.4.05.8400",
  "status": { "para": "Ativo", "fonte": "Parcelamento rescindido" },
  "valor": { "para": 98000, "dataDoCalculo": "2026-11-15", "fonte": "Petição de 18/11/2026" }
}
```

## 4. `novos`

| Campo | Obrigatório | Valores aceitos |
|---|---|---|
| `numero` | Sim | Número ainda não cadastrado |
| `exequente` | Sim | Exequente cadastrado |
| `tipo` | Sim | `"piloto"`, `"apenso"` ou `"autônomo"` |
| `piloto` | Só se `apenso` | Número do piloto. Nos demais tipos, não informar (ou `null`) |
| `status` | Não | Os mesmos de 3.1. Sem ele: Baixado no apenso; Ativo nos demais |
| `motivo` | Só se `status` for `Suspenso` | Motivo cadastrado |
| `valor` e `dataDoCalculo` | Não | Os dois ou nenhum |
| `cdas` | Não | Lista, como em 3.4. Se não houver, não informar o campo |
| `fonte` e `observacao` | Não | Textos |

Aqui não há blocos: os campos ficam direto no item.

```json
{
  "numero": "0000201-00.2026.4.05.8400",
  "exequente": "Fazenda Exemplo",
  "tipo": "piloto",
  "valor": 75000.5,
  "dataDoCalculo": "2026-10-30",
  "cdas": ["41 4 25 000003-80"],
  "fonte": "Petição inicial"
}
```

```json
{
  "numero": "0000202-00.2026.4.05.8400",
  "exequente": "Fazenda Exemplo",
  "tipo": "apenso",
  "piloto": "0000201-00.2026.4.05.8400",
  "fonte": "Decisão de 12/11/2026"
}
```

## 5. O que acontece ao abrir

- **Recusa do arquivo inteiro:** quando a forma está errada, o arquivo é de outro banco ou o CNPJ não corresponde a um único devedor. A tela lista de uma vez todos os problemas de forma, com o processo, o campo e o motivo. O erro de JSON, de sistema, de versão ou de banco vem sozinho, porque impede a leitura do resto.
- **Item impedido:** os demais seguem. Ocorre, por exemplo, com processo não cadastrado ou de outro devedor, número repetido, motivo ou exequente não cadastrado, piloto de outro exequente, promoção de apenso (é manual, no processo) e piloto com apensos que mudaria de tipo.
- **Item que vem desmarcado, para decisão:**
  - o SASIF mudou depois da exportação (divergência);
  - o processo passa a Extinto, deixa de ser Extinto ou é novo e já entra Extinto;
  - o valor passa a zero, ou fica dez ou mais vezes maior ou menor, salvo se o atual for zero;
  - a data do cálculo é anterior à atual;
  - alguma CDA é retirada ou tem o dígito corrigido, ou algum texto das CDAs muda, some ou não parece CDA;
  - vínculo novo a piloto suspenso ou extinto, ou que ficará assim pelo mesmo arquivo.
- **Item que vem marcado:** os demais, inclusive a mudança "só formatação" das CDAs. Dígito de CDA que não confere gera aviso, mas não desmarca.
- **"Já está assim":** o SASIF já tem o que foi proposto.

## 6. Arquivo de atualização: vários devedores

Este arquivo não sai de uma exportação: é montado fora do SASIF, a partir do **backup completo**, e aberto em Configurações → Conferência com o PJe → **Atualizar Vários Devedores** (só administrador). A tela compara o arquivo com o banco e grava, de uma só vez, os itens que o administrador marcar.

Cada devedor da lista tem `devedor`, `situacao`, `alteracoes` e `novos`. As regras das seções 1, 3, 4 e 5 valem aqui, salvo o que segue.

```json
{
  "arquivo": {
    "sistema": "SASIF",
    "tipo": "atualizacao",
    "versao": 1,
    "projeto": "sasif-teste",
    "backupGeradoEm": "2026-12-28T13:05:00.000Z"
  },
  "devedores": [
    {
      "devedor": { "cnpj": "00000000000001", "razaoSocial": "Empresa Exemplo Ltda." },
      "situacao": [
        {
          "numero": "0000101-00.2025.4.05.8400",
          "tipo": "autônomo",
          "piloto": null,
          "status": "Ativo",
          "motivo": null
        }
      ],
      "alteracoes": [
        {
          "numero": "0000101-00.2025.4.05.8400",
          "status": {
            "para": "Suspenso",
            "motivo": "Parcelamento",
            "fonte": "Decisão de 10/12/2026",
            "observacao": "Parcelamento informado pela exequente"
          }
        }
      ],
      "novos": []
    }
  ]
}
```

### 6.1 Regras próprias

- **Limites:** 100 devedores e 500 processos com proposta (`alteracoes` e `novos` somados), além de 5 MB. Acima disso, dividir o arquivo.
- **`backupGeradoEm`:** obrigatório. É o `_info.geradoEm` do backup completo, copiado sem alteração, e não o dia em que o arquivo foi montado. Ausente, inválido ou futuro, o arquivo é recusado. Se o backup tiver mais de 7 (sete) dias, a tela avisa, sem impedir.
- **`devedor`:** só `cnpj` e `razaoSocial`. Não há `opcoes`.
- **Cada devedor e cada processo aparecem uma só vez** no arquivo inteiro. O devedor sem nenhuma proposta não entra na lista.
- **CNPJ não cadastrado ou repetido no SASIF** impede só aquele devedor.
- **A tela lista só os processos com proposta.** Os totais consideram todos os processos dos devedores, lidos do banco.

### 6.2 `situacao`

Basta o processo que consta de `alteracoes`, só com `numero` e os campos de que a comparação precisa. O processo novo não entra. A falta do processo ou de um dos campos recusa o arquivo, porque uma divergência poderia passar despercebida.

| Bloco proposto | Campos obrigatórios em `situacao` |
|---|---|
| `status` | `tipo`, `piloto`, `status` e `motivo` |
| `tipo` | `tipo`, `piloto`, `status`, `motivo` e `exequente` |
| `valor` | `valor` e `dataDoCalculo` |
| `cdas` | `cdasTexto` |

Campo sem conteúdo vai como `null`, salvo `status` e `valor`, que sempre têm conteúdo.

### 6.3 De onde sai cada dado do backup completo

O backup completo tem o nome iniciado por `backup-sasif-` e **não** tem `_info.tipo`. Não usar o `backup-sasif-antes-da-restauracao-`, que guarda o estado anterior a uma restauração.

| Campo | Origem |
|---|---|
| `projeto` e `backupGeradoEm` | `_info.projeto` e `_info.geradoEm` |
| `cnpj` e `razaoSocial` | `grandes_devedores`, pelo `devedorId` do processo |
| `numero` e `tipo` | `numeroProcesso` e `tipoProcesso` |
| `status` | `status`; se ausente, `"Ativo"` |
| `motivo` | Só no Suspenso: `descricao` em `motivos_suspensao`, pelo `motivoSuspensaoId`. Nos demais, `null`, ainda que o campo esteja preenchido |
| `piloto` | Só no apenso: número do processo indicado em `processoPilotoId`, se ele for piloto do mesmo devedor. Nos demais casos, `null`, porque há autônomos que guardam um vínculo antigo |
| `exequente` | `nome` em `exequentes`, pelo `exequenteId` |
| `valor` | `valorAtual.valor`; se não houver `valorAtual`, `valorDivida`; se não houver nenhum, `0` |
| `dataDoCalculo` | `valorAtual.data`, em AAAA-MM-DD, só se for meia-noite em ponto no horário local (UTC-3). Senão, a recuperada do histórico, pela regra abaixo, ou `null` |
| `cdasTexto` | `cdas`, sem nenhum ajuste no texto |

Os textos vão exatamente como estão no backup.

**Datas no backup:** valem para `valorAtual.data` e para as datas do histórico (`data`, `dataRestaurada` e `dataDoCalculo`), que podem vir em dois formatos:

| Formato | Como ler |
|---|---|
| `{"_fsTimestamp": {"seconds": ..., "nanoseconds": ...}}` | Segundos e nanossegundos |
| `{"seconds": ..., "nanoseconds": ...}`, direto, nos registros antigos | Só os segundos, como faz o SASIF. Os nanossegundos são desprezados, inclusive para saber se é meia-noite em ponto |

Os dois podem aparecer no mesmo backup. Os segundos são contados desde 01/01/1970, na hora universal (UTC).

**Data recuperada do histórico:** considerar, em `historicoValores` do processo, todos os registros com o mesmo valor do vigente.
1. Se houver um do tipo "Gravação Desfeita" com `dataRestaurada` igual a `valorAtual.data`, vale a `dataDoCalculo` dele, ainda que `null`.
2. Senão, se todos forem do tipo "Atualização Manual", com data à meia-noite em ponto, vale a mais recente.
3. Nos demais casos, `null`.

O erro nessa data, em geral, só gera uma falsa divergência. Para mudar valores, prefira o arquivo de um só devedor, em que o SASIF calcula a data.
