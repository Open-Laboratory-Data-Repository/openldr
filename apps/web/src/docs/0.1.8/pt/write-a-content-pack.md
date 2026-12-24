# Escrever um pacote de conteúdo

Um pacote de conteúdo configura um OpenLDR CE sem código. Uma só instalação assinada pode acrescentar sistemas de códigos e conjuntos de valores, um registo de estabelecimentos, correspondências de testes e de resultados, conjuntos de dados, consultas guardadas, papéis, disposições da barra lateral e formulários.

Um pacote são dois ficheiros: `pack.json`, que lista os passos, e `manifest.json`, que dá nome ao pacote e ao seu editor. Assina-os com os mesmos comandos `openldr` de um plugin.

[Pacotes de perfil](/docs/profile-packs) trata em pormenor os quatro passos de perfil: `needs`, `role`, `layout` e `form`. Esta página lista cada tipo de passo e mostra como construir, testar e distribuir um pacote.

## O que precisa

- A linha de comandos `openldr`.
- Uma chave de editor. O passo 1 de [Escrever um plugin](/docs/write-a-plugin) cria uma. Use a mesma chave para cada pacote e plugin que publica.
- Uma instalação de teste do CE para experimentar o pacote.

## 1. Escrever pack.json

`pack.json` é um objeto com `"formatVersion": 1` e uma lista `steps`. Os passos correm pela ordem da lista.

```json
{
  "formatVersion": 1,
  "steps": [
    { "kind": "code-system", "resource": { "resourceType": "CodeSystem", "url": "urn:my-lab:cs:sample-quality", "name": "SampleQuality", "status": "active", "content": "complete", "concept": [] } }
  ]
}
```

Um CE que não conhece um tipo de passo recusa todo o pacote com `this pack needs a newer CE`, antes de escrever o que quer que seja.

## Os tipos de passos

### code-system e value-set

Cada um carrega um recurso FHIR no serviço de terminologia. `resource` é o CodeSystem ou o ValueSet completo, com o seu `url`.

```json
{ "kind": "code-system", "resource": {
  "resourceType": "CodeSystem", "url": "urn:my-lab:cs:sample-quality", "name": "SampleQuality",
  "title": "Sample quality", "status": "active", "content": "complete",
  "concept": [ { "code": "OK", "display": "Good" }, { "code": "HEM", "display": "Haemolysed" } ] } }
```

```json
{ "kind": "value-set", "resource": {
  "resourceType": "ValueSet", "url": "urn:my-lab:vs:sample-quality", "name": "SampleQuality",
  "title": "Sample quality", "status": "active",
  "compose": { "include": [ { "system": "urn:my-lab:cs:sample-quality" } ] },
  "expansion": { "timestamp": "2026-12-01T00:00:00Z", "contains": [
    { "system": "urn:my-lab:cs:sample-quality", "code": "OK", "display": "Good" },
    { "system": "urn:my-lab:cs:sample-quality", "code": "HEM", "display": "Haemolysed" } ] } } }
```

Indique os códigos em `expansion.contains`, além de `compose`. A tabela `terminology_codes` do armazém recebe linhas apenas de `expansion.contains`. Um ValueSet só com `compose` não lhe adiciona linhas, por isso uma consulta SQL ou um painel sobre o armazém não encontra nenhum dos seus códigos.

### facility-register

Carrega uma lista de estabelecimentos como registo. `url` dá nome ao registo, e `name` e `code` identificam-no. `csv` contém todo o ficheiro como texto.

```json
{ "kind": "facility-register", "url": "urn:my-lab:facilities", "name": "My lab's facilities", "code": "MYFAC",
  "csv": "national_code,name,region,district\nF001,Central Clinic,North,City\nF002,River Health Post,North,Riverside\n" }
```

O ficheiro precisa de uma coluna `national_code` e de uma coluna `name`. Pode ter também `level`, `ownership`, `status`, `country`, `zone`, `region`, `district`, `council`, `ward`, `village`, `address`, `phone`, `latitude` e `longitude`. Qualquer outra coluna é recusada, a menos que a liste em `extraColumns`. Os seus valores ficam então guardados com cada linha.

Instalar uma versão mais recente do ficheiro assinala os estabelecimentos que este já não lista. Não os retira.

### link-matching

Liga ao registo, por código, os códigos de estabelecimento que os seus dados já usam. Coloque-o depois do passo `facility-register` que nomeia.

```json
{ "kind": "link-matching", "registerUrl": "urn:my-lab:facilities" }
```

### test-mappings e result-mappings

Fazem corresponder os códigos de testes do seu laboratório aos testes do catálogo de testes, e os seus códigos de resultados aos campos de resultado, pelo código LOINC.

```json
{ "kind": "test-mappings", "mappings": [ { "system": "urn:my-lab:tests", "code": "HB", "loinc": "718-7" } ] }
```

`result-mappings` tem a mesma forma. Um código só é associado quando um teste do catálogo, ou um campo de resultado, já está ligado a esse código LOINC. Os outros códigos são ignorados e listados, e a instalação continua.

### datasets

Cada conjunto de dados é um nome e um só `SELECT` sobre o armazém. O CE guarda o resultado numa tabela, `dataset.<name>`, e reconstrói-a depois das mudanças no armazém. Uma consulta pode então ler a tabela em vez de repetir o mesmo trabalho pesado em cada execução.

```json
{ "kind": "datasets", "tables": [ {
  "name": "my_requests_by_month",
  "sql": "select left(authored_at, 7) as month, count(*) as requests from lab_requests group by 1",
  "indexes": [ ["month"] ] } ] }
```

Um nome tem de 3 a 48 caracteres: letras minúsculas, dígitos e sublinhados, começa por uma letra, nunca dois sublinhados seguidos. `indexes` é opcional, uma lista de colunas por índice. Várias colunas de data do armazém são texto, como `authored_at`: use funções de texto, ou converta-as primeiro.

### custom-queries

Consultas guardadas para a página Query e para os relatórios. `file` é um ficheiro exportado da página Query, tal como está:

```json
{ "kind": "custom-queries", "file": {
  "format": "openldr.custom-queries", "version": 1, "exportedAt": "2026-12-04T00:00:00.000Z",
  "queries": [ { "name": "Requests by month", "sql": "select month, requests from dataset.my_requests_by_month order by month", "params": [] } ] } }
```

Cada consulta precisa de `params`, mesmo vazio. Uma consulta substitui a consulta com o mesmo nome. Uma consulta sem `group` fica num grupo da página Query com o identificador do pacote. Uma consulta que nomeia um grupo mantém-no.

### needs, role, layout e form

Os passos de perfil. `needs` lista os plugins e pacotes que têm de ser instalados antes. `role` cria um papel a partir de capacidades, `layout` define as páginas que um papel vê na barra lateral, e `form` instala um formulário e diz quem o pode abrir e submeter.

```json
{ "kind": "needs", "bundles": [ { "id": "lab-hello", "version": ">=0.1.0" } ] }
```

```json
{ "kind": "role", "slug": "report-reader", "name": "Report reader", "capabilities": ["reports.view", "reports.run"] }
```

```json
{ "kind": "layout", "key": "reports-desk", "name": "Reports desk", "startPage": "/reports", "pages": ["/reports"], "roles": ["report-reader"] }
```

Um passo `form` leva todo um Questionnaire FHIR, e as suas regras ocupam uma página própria. [Pacotes de perfil](/docs/profile-packs) mostra um passo `form` completo, e as regras dos quatro passos de perfil.

## 2. Escrever manifest.json

```json
{
  "schemaVersion": 1,
  "type": "content-pack",
  "id": "my-pack",
  "version": "0.1.0",
  "description": "What the pack sets up.",
  "license": "UNLICENSED",
  "publisher": { "id": "my-lab", "name": "My lab", "keyFingerprint": "0000000000000000000000000000000000000000000000000000000000000000" },
  "compatibility": { "ceVersion": "*" },
  "capabilities": [],
  "payload": {
    "kind": "content-pack",
    "steps": [
      { "kind": "code-system", "label": "SampleQuality", "count": 1 }
    ]
  }
}
```

Um pacote de conteúdo não declara capacidades e tem de nomear um editor. O empacotamento preenche `keyFingerprint` e o hash de `pack.json`.

`payload.steps` repete cada passo numa linha, pela mesma ordem de `pack.json`. O ecrã de instalação mostra esta lista. O CE volta a calculá-la a partir de `pack.json`, e recusa o pacote com `step list does not match pack.json` quando as duas diferem.

| Passo | `label` | `count` |
| --- | --- | --- |
| `code-system`, `value-set` | O `name` do recurso, senão o seu `url` | 1 |
| `facility-register` | O `name` do registo | As linhas de `csv`, sem o cabeçalho nem linhas vazias |
| `link-matching` | O `registerUrl` | 1 |
| `test-mappings` | `Test mappings` | O número de correspondências |
| `result-mappings` | `Result mappings` | O número de correspondências |
| `datasets` | Os nomes dos conjuntos de dados, unidos por `, ` | O número de conjuntos de dados |
| `custom-queries` | Os nomes das consultas, unidos por `, ` | O número de consultas |
| `needs` | Os identificadores dos pacotes, unidos por `, ` | O número de pacotes |
| `role` | O `name` do papel | O número de capacidades |
| `layout` | O `name` da disposição | O número de páginas |
| `form` | O `title` do Questionnaire, senão a `key` do formulário | 1 |

## 3. Empacotá-lo e assiná-lo

Coloque `pack.json` e `manifest.json` numa pasta e depois:

```shell
openldr artifact pack my-pack --key keys/publisher.priv --out dist
```

`dist` contém o pacote assinado: `manifest.json`, `pack.json` e `publisher.pub`.

## 4. Experimentá-lo numa instalação de teste

Inicie sessão com `openldr login`, com uma conta que possa gerir o marketplace. Verifique primeiro o pacote:

```shell
openldr market install dist --dry-run
```

`--dry-run` não escreve nada. Lista cada passo com a sua contagem, e diz que correspondências seriam ignoradas e porquê. Depois instale-o:

```shell
openldr market install dist
```

Veja o que criou: as consultas na página Query, os conjuntos de dados, o registo na página de estabelecimentos, os papéis e as disposições.

## Quando um passo falha

Os passos anteriores ficam instalados, e o pacote fica marcado como falhado com o número do passo e o motivo, por exemplo `failed at step 8: dataset my_requests_by_month: ...`. `openldr market list` mostra-o. Corrija o pacote, empacote-o de novo e instale de novo a mesma versão.

Cada passo pode correr duas vezes sem risco. Uma consulta substitui a consulta com o mesmo nome, um conjunto de dados só é reconstruído se a sua definição mudou, e um papel, uma disposição ou um formulário é encontrado de novo pela sua chave.

## Atualizar e remover

Uma versão já instalada só se reinstala com `--force`. Para uma versão mais recente, aumente `version` em `manifest.json`, empacote de novo e execute:

```shell
openldr market update dist
```

`openldr market remove my-pack` lista o que removeria e não altera nada. Acrescente `--force` para o remover. Remover um pacote remove os seus papéis e disposições. Os seus formulários, consultas, conjuntos de dados, sistemas de códigos e registo ficam.

## Publicá-lo

Copie o pacote para uma pasta de registo, como para um plugin:

```shell
openldr artifact publish dist --to registry
```

Os laboratórios que acrescentam esse registo em **Definições** podem instalar o pacote a partir do **Marketplace**, ou com `openldr market add my-pack`.

## Resolução de problemas

**`step list does not match pack.json`.** Falta uma linha em `payload.steps`, está fora de ordem, ou tem outra etiqueta ou outra contagem. Siga a tabela do passo 2.

**`invalid custom query file: queries.0.params: Required`.** Acrescente `"params": []` à consulta.

**`the form ... could never be saved`.** Um formulário tem de estar ligado a um pedido, ou marcar um campo como resultado. [Pacotes de perfil](/docs/profile-packs) mostra um formulário ligado a um pedido.

**`... is already installed; use --force to install again`.** Acrescente `--force`, ou aumente a versão e use `market update`.

**`this pack needs a newer CE`.** O pacote usa um tipo de passo que este CE não conhece. Atualize primeiro o CE.
