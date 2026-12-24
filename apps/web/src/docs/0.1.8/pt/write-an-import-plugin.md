# Escrever um plugin de importação

Um plugin de importação lê a base de dados SQL Server de um sistema de laboratório e transforma as suas linhas em FHIR. O CE executa o SQL do plugin através de um conector, percorre as linhas página a página e guarda o que o plugin devolve. O plugin nunca vê a palavra-passe da base de dados.

Leia primeiro [Escrever um plugin](/docs/write-a-plugin). Esta página cobre apenas o que muda num plugin de importação: o manifesto, dois pontos de entrada e os comandos `openldr import`.

## O que precisa

- Tudo o que [Escrever um plugin](/docs/write-a-plugin) indica.
- Uma base de dados SQL Server para ler, e uma conta que só a possa ler.
- Permissão para gerir conectores e executar a ingestão no seu CE. [Início de sessão do CLI e chaves de acesso](/docs/cli-access) diz quem pode executar `import start`.

## Como decorre uma importação

1. O CE chama uma vez o ponto de entrada `queries` do plugin. Este devolve uma consulta de chaves e até 12 consultas de detalhe.
2. O CE executa a consulta de chaves. Esta devolve a página seguinte de chaves, uma chave por registo de origem.
3. O CE executa cada consulta de detalhe para as chaves dessa página.
4. O CE chama o ponto de entrada `map` do plugin com as chaves e as linhas. Este devolve recursos FHIR para cada chave.
5. O CE guarda os recursos de cada chave em separado. Assim, um registo com falha só falha ele próprio.
6. O CE passa à página seguinte, depois da última chave lida, até a consulta de chaves não devolver mais linhas.

O CE guarda a última chave lida. Uma importação parada ou com falha continua a partir daí com `openldr import resume`.

## 1. Criar a estrutura do plugin

```shell
openldr artifact new plugin lab-import --publisher-id my-lab --sdk-git https://github.com/Open-Laboratory-Data-Repository/openldr
```

É a mesma estrutura de um plugin conversor. Substitua a função de partida `convert` em `src/lib.rs` pelos dois pontos de entrada abaixo.

Mantenha os 64 zeros em `publisher.keyFingerprint`. `artifact pack` escreve aí a impressão digital da sua chave. Sem esse campo, `artifact build` falha com `publisher.keyFingerprint: Required`.

## 2. Declarar a importação no manifesto

Altere `capabilities` e `payload` em `manifest.json`:

```json
"capabilities": [
  { "kind": "host:import" },
  { "kind": "emit-fhir", "resourceTypes": ["Patient", "ServiceRequest", "Specimen", "DiagnosticReport", "Observation"] }
],
"payload": {
  "kind": "plugin",
  "wasmSha256": "0000000000000000000000000000000000000000000000000000000000000000",
  "entrypoints": ["queries", "map"],
  "wasi": true,
  "importSource": {
    "connectorTypes": ["microsoft-sql"],
    "entrypoints": { "queries": "queries", "map": "map" },
    "sourceSystem": "lab-system"
  }
}
```

| Campo | O que faz |
| --- | --- |
| `host:import` | Permite ao plugin conduzir uma importação. Um manifesto com `importSource` precisa dele. |
| `emit-fhir` | Os tipos de recurso que `map` pode devolver. O CE falha um registo com qualquer outro tipo. |
| `payload.entrypoints` | Todas as funções que o plugin exporta. Cada nome em `importSource.entrypoints` tem de estar nesta lista. |
| `connectorTypes` | Os tipos de conector para os quais o SQL foi escrito. Só `microsoft-sql` é aceite. |
| `importSource.entrypoints` | Que função exportada é `queries` e qual é `map`. Indique as duas. |
| `sourceSystem` | Guardado em cada registo como o seu sistema de origem. Sem ele, o CE usa o identificador do plugin. |

## 3. Escrever o ponto de entrada queries

`queries` recebe `{ "options": { ... } }` e devolve o SQL em JSON:

```json
{
  "keyQuery": { "sql": "SELECT TOP ({{limit}}) CAST(RequestID AS varchar(20)) AS k FROM dbo.Requests WHERE RequestID > CAST({{after}} AS int) ORDER BY RequestID" },
  "detailQueries": [
    { "name": "results", "sql": "SELECT CAST(RequestID AS varchar(20)) AS k, TestCode, Result, Units, ResultDate FROM dbo.Results WHERE RequestID IN ({{keys}})" }
  ]
}
```

Regras do SQL:

- Cada instrução é um único `SELECT`. O CE recusa tudo o resto antes de abrir uma ligação.
- Cada instrução tem no máximo 20 000 caracteres. O nome de uma consulta de detalhe usa letras, algarismos e `_`, até 40 caracteres.
- A consulta de chaves devolve uma chave por registo de origem na primeira coluna, pela ordem das chaves. Inclua `TOP ({{limit}})` e `> {{after}}`.
- Uma chave é ASCII imprimível e tem no máximo 200 caracteres.
- Cada consulta de detalhe lê as linhas de uma página com `IN ({{keys}})`.

O CE preenche os marcadores:

| Marcador | O que o CE lá põe |
| --- | --- |
| `{{limit}}` | O tamanho da página, um número. |
| `{{after}}` | A última chave lida, como texto entre aspas. Na primeira página é `''`. |
| `{{keys}}` | As chaves da página, cada uma como texto entre aspas, separadas por vírgulas. |

`{{after}}` é sempre texto. Se a sua chave for um número, converta-a como no exemplo. No SQL Server, `CAST('' AS int)` dá 0, por isso a primeira página começa na chave mais baixa.

Não ponha aspas à volta de um marcador, nem um marcador dentro de um comentário. O CE recusa o SQL.

## 4. Escrever o ponto de entrada map

`map` recebe uma página:

```json
{
  "keys": ["1001", "1002"],
  "rows": { "results": [ { "k": "1001", "TestCode": "HB", "Result": "12.1", "Units": "g/dL", "ResultDate": "2026-11-03T14:05:30.250" } ] },
  "options": {}
}
```

`rows` contém as linhas de cada consulta de detalhe, com o nome dela. Todas as linhas da página chegam juntas. Por isso, ponha a chave na primeira coluna de cada consulta de detalhe e agrupe as linhas por ela.

Devolve um grupo por chave:

```json
{
  "groups": [
    { "key": "1001", "resources": [ { "resourceType": "Patient", "id": "..." } ] },
    { "key": "1002", "error": "MISSING_RESULT_DATE" }
  ]
}
```

- Um grupo com `resources` é guardado. Um grupo com `error` fica registado como falha.
- Escreva `error` como um código em maiúsculas, algarismos e `_`, por exemplo `MISSING_RESULT_DATE`. O CE regista qualquer outro texto como `MAPPING_FAILED`. Assim, um erro nunca copia dados de doentes para o registo.
- Uma chave sem grupo falha com `NO_GROUP`.
- As datas chegam tal como estão na origem, sem fuso horário. Acrescente o desvio do servidor do laboratório antes de escrever uma data e hora FHIR.

### Opções

Uma importação pode passar opções aos dois pontos de entrada, por exemplo o fuso horário do laboratório. `queries` e `map` recebem-nas em `options`. Uma importação aceita até 20 opções. Um nome usa letras, algarismos e `_`, até 40 caracteres. Um valor tem no máximo 500 caracteres.

## 5. Compilar, empacotar e instalar

Compile, empacote e publique como nos passos 3, 5 e 6 de [Escrever um plugin](/docs/write-a-plugin). `artifact test` chama uma função `convert`, por isso não se aplica a um plugin de importação. Faça antes um ensaio, abaixo.

## 6. Ligar a base de dados

Acrescente a base de dados no Studio, em **Definições**, **Conectores**, com o tipo **Microsoft SQL**. O CE guarda a palavra-passe. [Diagnosticar ligações](/docs/connector-diagnose) ajuda quando a ligação falha.

Depois deixe o plugin lê-la. Use o identificador do conector dado por `openldr connectors list`:

```shell
openldr import allow lab-import <connector-id>
```

`openldr import allowed lab-import` lista os conectores que o plugin pode ler. `openldr import revoke` retira o acesso.

## 7. Executar uma importação

Experimente primeiro alguns registos, sem guardar nada:

```shell
openldr import start --plugin lab-import --connector <connector-id> --limit 50 --dry-run
```

Um ensaio lê e transforma os registos e conta-os. Não guarda nada. Quando as contagens parecerem certas, execute a importação a sério:

```shell
openldr import start --plugin lab-import --connector <connector-id> --option tz=+02:00
```

| Opção | O que faz |
| --- | --- |
| `--option name=value` | Passa uma opção ao plugin. Repita-a para passar mais. |
| `--limit <n>` | Para depois deste número de registos de origem. |
| `--page-size <n>` | Registos de origem por página, de 1 a 2000. Por omissão, 500. |
| `--dry-run` | Lê e transforma, não guarda nada. |
| `--json` | Mostra JSON. |

O comando espera pela importação e mostra o progresso: o identificador da importação, o estado, e depois `keys`, `imported`, `failed` e `resources`. Só sai com o código 0 quando a importação termina sem nenhum registo com falha.

Ctrl+C para a importação na página seguinte. Continue mais tarde com:

```shell
openldr import resume lab-import <run-id>
```

`openldr import status lab-import` lista todas as importações do plugin. `openldr import stop lab-import <run-id>` para uma importação a partir de outro terminal.

## 8. Ler as falhas

```shell
openldr import failures lab-import <run-id>
```

O comando lista cada chave de origem com falha e o seu código de erro. A chave pode ser um número de laboratório, por isso trate a lista como dados de doentes.

| Código | Significado |
| --- | --- |
| `NO_GROUP` | `map` não devolveu nenhum grupo para a chave. |
| `MAPPING_FAILED` | `map` devolveu um erro que não era um código simples. |
| `RESOURCE_TYPE_NOT_ALLOWED` | `map` devolveu um tipo que a capacidade `emit-fhir` não lista. |
| `SAVE_FAILED` | O CE não conseguiu guardar os recursos. |
| `SOURCE_TIMEOUT` | A origem esgotou o tempo três vezes nesta chave, mesmo lida sozinha. O CE passou-a à frente. |
| O seu próprio código | O `error` que o seu `map` devolveu. |

## 9. Verificar o armazém de dados

Os relatórios e painéis leem o armazém de dados analítico, que se atualiza depois de uma importação. Veja quanto está atrasado:

```shell
openldr db warehouse-status
```

Uma importação grande pode deixá-lo atrasado durante algum tempo.

## Resolução de problemas

**`payload.importSource requires the host:import capability`.** Acrescente `{ "kind": "host:import" }` a `capabilities`.

**`import entrypoint 'map' is not in payload.entrypoints`.** Liste também em `payload.entrypoints` cada função indicada em `importSource.entrypoints`.

**`publisher.keyFingerprint: Required`.** Volte a pôr os 64 zeros que a estrutura escreveu. O pack preenche o valor real.

**`import SQL has a token inside quotes, a comment or a quoted name`.** Retire as aspas à volta do marcador. O CE acrescenta as suas.

**Todos os registos falham com `NO_GROUP`.** Verifique que a `key` de cada grupo é exatamente igual à chave enviada pelo CE, como texto.
