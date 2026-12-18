# Interface de linha de comandos (CLI)

<!-- operator-platform -->

Faça a manutenção no anfitrião OpenLDR, na pasta Compose instalada. Os exemplos usam `~/Downloads/openldr_ce` no Linux/macOS e `C:\openldr_ce` no PowerShell. Substitua estes caminhos. O terminal já mostra o prompt azul; escreva apenas o comando. As ilustrações de ficheiros mostram texto para editar no ficheiro indicado. As imagens não provam uma operação concluída. Os dados de exemplo são opcionais.

## Usar o lançador instalado

Execute no anfitrião OpenLDR. Um navegador por Tailscale não é um terminal nesse computador. Use o terminal remoto ou SSH configurado.

### 1. Encontrar a pasta real da instalação

Substitua o caminho. Procure docker-compose.yml, data e openldr ou openldr.ps1. Não assuma um executável global.

```sh
{{operator:cli-find}}
```

![Encontrar a pasta real da instalação.](guide:operator-cli-find)

### 2. Ler a ajuda do lançador

A ajuda lista comandos sem alterar dados. O lançador executa no contentor api; esse serviço e Docker devem estar disponíveis.

```sh
{{operator:cli-help}}
```

![Ler a ajuda do lançador.](guide:operator-cli-help)

### 3. Ler opções do comando escolhido

Use --help em cada nível. Leituras costumam aceitar --json. Exemplos de alteração abaixo são alternativas, não um script em sequência. A maioria dos comandos passa pelo servidor em execução, por isso inicie sessão primeiro com ./openldr login ou uma chave de acesso. No Windows, .\openldr.ps1 inicia sessão apenas com uma chave de acesso, por isso defina OPENLDR_KEY. Isto não foi corrido no Windows. Ver [Início de sessão do CLI e chaves de acesso](/docs/cli-access).

```sh
{{operator:cli-group-help}}
```

![Ler opções do comando escolhido.](guide:operator-cli-group-help)

## Passar um ficheiro ao CLI instalado

Os ficheiros no contentor api devem usar a pasta partilhada data. Entradas e saídas ficam sob data/. Um caminho externo do anfitrião não é igual dentro do contentor.

### 1. Copiar o ficheiro aprovado para data

Substitua caminho e nome. A conta deve poder escrever na pasta. Uma instalação com sudo pode pertencer a root; use o proprietário adequado ou corrija deliberadamente, sem permissões gerais.

```sh
{{operator:cli-file}}
```

![Copiar o ficheiro aprovado para data.](guide:operator-cli-file)

### 2. Validar sem importar

Validação lê sem importar. Corrija erros antes de continuar. Não partilhe identificadores reais de pacientes em capturas.

```sh
{{operator:cli-validate}}
```

![Validar sem importar.](guide:operator-cli-validate)

### 3. Importar apenas quando pretender gravar

Grava na base configurada. Leia o resultado e os comandos pipeline em Carregar e enviar. Use data/ também para --out, mesmo como root, ou os ficheiros podem desaparecer com o contentor.

```sh
{{operator:cli-import}}
```

![Importar apenas quando pretender gravar.](guide:operator-cli-import)

## Usar o lançador de desenvolvimento

Use um repositório fonte com dependências e .env configurados. Não é a pasta Compose instalada. Veja Desenvolvimento primeiro.

### 1. Executar ajuda na raiz do repositório

A raiz contém package.json, pnpm-workspace.yaml, apps e packages. Os comandos de recuperação, como db migrate e health, usam os serviços de .env. Todos os outros comandos vão para a API em OPENLDR_URL, por predefinição http://127.0.0.1:3000, por isso inicie primeiro a API. Com AUTH_DEV_BYPASS=true, a API inicia sessão por si nestes comandos.

```sh
{{operator:cli-dev-help}}
```

![Executar ajuda na raiz do repositório.](guide:operator-cli-dev-help)

### 2. Usar um caminho normal do anfitrião

Substitua pelo caminho real do anfitrião. Desenvolvimento não se limita à pasta partilhada data instalada. Exemplos continuam opcionais.

```sh
{{operator:cli-dev-validate}}
```

![Usar um caminho normal do anfitrião.](guide:operator-cli-dev-validate)

## Recuperar de um erro da CLI instalada

Estes casos foram reproduzidos em Linux com o iniciador instalado e a CLI real numa instalação isolada. Windows e macOS não foram testados nativamente. Comece na pasta da instalação e identifique o erro.

| Erro | Recuperação verificada no teste |
| --- | --- |
| `./openldr: not found` ou `no configuration file provided: not found` | Regresse à pasta real da instalação e execute `./openldr --help`. Confirme a presença do iniciador e do ficheiro Compose. |
| `failed to connect to the docker API` com um endereço `DOCKER_HOST` incorreto | Execute `docker info`. Se esse valor forçado estiver errado, retire-o com `unset DOCKER_HOST`, depois repita `docker info` e a ajuda CLI. Em PowerShell: `$env:DOCKER_HOST = $null`. Isto não inicia o Docker. |
| `service "api" is not running` | Verifique `docker compose ps -a api`, execute `docker compose up -d api` e repita a ajuda. O teste prova a recuperação do iniciador, não o arranque HTTP completo da aplicação. |
| `ingest failed: ENOENT`, ou `Cannot find <file>.` desde que os comandos passam pela aplicação, com o ficheiro ao lado do iniciador | Mova o ficheiro para a pasta `data` da instalação. Execute `./openldr fhir validate data/my-file.json`, depois importe esse caminho se quiser. A CLI de desenvolvimento lê caminhos locais normais. |
| `workflows` | Veja `workflows --help` para opções do operador. |
| `connectors` | Veja `connectors --help` para opções do operador. |
| `import` | Veja `import --help` para opções do operador. |
| `doctor` | Veja `doctor --help` para opções do operador. |
| `auth` | Veja `auth --help` para opções do operador. |
| `roles` | Veja `roles --help` para opções do operador. |
| `data-exposure` | Veja `data-exposure --help` para opções do operador. |
| `layouts` | Veja `layouts --help` para opções do operador. |
| `report-design` | Veja `report-design --help` para opções do operador. |
| `report-def` | Veja `report-def --help` para opções do operador. |
| `export` | Veja `export --help` para opções do operador. |


## Grupos de comandos

| Grupo | O que faz |
| --- | --- |
| `health` | Indica o estado dos serviços (autenticação, armazenamento, eventos, armazém de destino). |
| `db` | `migrate`, `reset`, `seed` da base de dados; `reproject` do modelo de leitura do armazém. |
| `patients` | `list` e `show` de doentes (mascarados, exceto com `--identifiers`, que fica na auditoria); `identifier-systems list` e `set` de rótulos. |
| `settings` | Indicadores de funcionalidades `flags list` / `flags set`, `danger <action>`, `sync show` / `sync set` (configuração da sincronização laboratório⇄central), e `lab show` / `lab set` para a identidade do laboratório, com o seu país (`--country`). `update-check on` ou `off` liga ou desliga a verificação automática de atualizações desta instalação. |
| `terminology` | Importa e consulta CodeSystems, ValueSets, ConceptMaps e ontologias. `mapping add` liga um termo a um código de outro sistema. `term add`, `term set` e `term import` adicionam, alteram e importam termos. `valueset import` carrega um value set FHIR que a página Terminologia lista. |
| `fhir` | Valida recursos FHIR R4. |
| `dashboards` | `list` lista os painéis que pode ver com os seus ids, `export` escreve um num ficheiro JSON, `import` acrescenta um a partir de um ficheiro, e `share` mostra ou escolhe as funções que podem ver um painel e os seus dados. |
| `forms` | Lista definições de formulários; extrai respostas de um QuestionnaireResponse; escolhe as funções que podem abrir e submeter um formulário; submete uma entrada; importa, publica, arquiva, copia, apaga e exporta um formulário. |
| `ingest` | Carrega um ficheiro através do pipeline (opcionalmente com um plugin). |
| `facilities` | Adiciona ou altera uma unidade: `add`, `set`. Importa um registo nacional de unidades: `suggest-map`, `suggest-values`, `import` (mapeamento de colunas e valores; consulte **Unidades** na Documentação do estúdio). |
| `test-catalog` | O catálogo nacional de exames: `list` dos testes, `import` de uma lista a partir de CSV ou Excel, `export` em CSV, `enable` ou `disable` de um teste neste laboratório, e `retire` ou `restore` de um teste quando esta instalação é dona do catálogo, `set` do código do teste (`--test-code`), dos tempos de resposta, da verificação e das codificações adicionais (`--codings`) de um teste, `params` para ler ou substituir os seus parâmetros de resultado, `loinc-hints` de um código LOINC, e `result-fields` para ligar, adicionar ou criar a partir do LOINC campos de resultado. `add` adiciona um teste, e `lab` define o nome local e as amostras deste laboratório para um teste. |
| `lab` | `requisitions rebuild --force` reconstrói o índice que encontra um pedido pelo seu número de requisição. Exige **Zona de perigo**. |
| `query` | Consultas personalizadas: `export` para um ficheiro JSON, `import` a partir de um (`--force` substitui os nomes existentes e exige **Gerir consultas guardadas**; sem essa permissão, uma importação acrescenta as novas consultas sem grupo). `dataset "<nome da consulta>" --name <nome>` guarda uma consulta como tabela do armazém `dataset.q_<nome>`, como Guardar como conjunto de dados na página Query. `run "<nome da consulta>"` executa uma consulta guardada e mostra as suas linhas. |
| `pipeline` | Inspeciona lotes de ingestão: `status`, `retry`, `logs`. |
| `queue` | Inspeciona a fila de eventos. |
| `provenance` | Ferramentas de auditoria da proveniência. |
| `plugin` | Gere plugins de ingestão WASM: `install`, `list`, `test`, `run`, `remove`, `call`. |
| `report` | `list` e `run` de relatórios analíticos; `glass-export`. |
| `audit` | Lê o registo de auditoria, onde só se acrescentam entradas. |
| `user` | Gere utilizadores: `list`, `show`, `create`, `set-role`, `activate`, `deactivate`. As mudanças de estado também atualizam as contas ligadas no fornecedor. `export` é um comando de dados de nível superior. |
| `users` | Lista utilizadores; mostra ou define o limite de dados de um utilizador (`scope`). |
| `market` | Artefactos do Marketplace: `verify`, `install`, `update`, `list`, `rollback`, `enable`, `disable`, `remove`. `registry list`, `registry add` e `registry set` gerem os registos de onde vêm os pacotes. |
| `artifact` | Criação de artefactos: `keygen`, `new`, `build`, `pack`, `sign`, `test`, `publish`. |
| `sync` | Sincronização distribuída (laboratório⇄central): `status`, `now`, e, do lado central, `enroll`, `list`, `rotate`, `revoke`. |
| `errors` | Lista o catálogo de códigos de erro. |
| `update` | `check` verifica se foi publicada uma versão mais recente do OpenLDR (saída 0 = atualizado, 1 = há uma atualização disponível, 2 = a verificação falhou). |
| `storage` | `copy` copia os objetos de outro bucket S3 para o armazenamento desta instalação. |
| `target-store` | Testa a ligação ao armazém de destino. |

Os comandos da CLI que alteram dados (`sync enroll/rotate/revoke`, `user create/set-role/activate/deactivate`,
`settings … set`, `settings danger …`, `db reset`, `db reproject`, `terminology import/create`, `query import`) registam um
evento de auditoria. Um comando que passa pela aplicação regista a conta com sessão iniciada, e
`--actor` é aí recusado. Um comando de recuperação, como `db reset`, regista o tipo de ator
**`cli`** com o nome do operador nessa máquina, ou a opção global `--actor <name>`. Numa
instalação Docker, esse nome é procurado dentro do contentor, por isso é muitas vezes `node` ou
`cli`. Estes eventos aparecem na página Auditoria, ao lado das ações feitas na interface.
[Início de sessão do CLI e chaves de acesso](/docs/cli-access) indica o tipo de cada comando.

## Tarefas comuns

Atualizar uma base de dados depois de obter novas migrações (não destrutivo, mantém os
dados):

### 1. Aplicar migrações pendentes

```
{{operator:cli-pt-1}}
```

![Aplicar migrações pendentes.](guide:operator-cli-pt-1)

Repor e preencher uma base de dados de desenvolvimento (`db reset` **elimina e recria** o
esquema):

### 2. Repor apenas uma base descartável pretendida

```
{{operator:cli-pt-2}}
```

![Repor apenas uma base descartável pretendida.](guide:operator-cli-pt-2)

`db seed` recusa correr quando há migrações pendentes e indica o que falta. Execute
primeiro `db migrate`.

Reconstruir o modelo de leitura do armazém a partir do armazém FHIR canónico
(`db reproject` **reescreve todas as linhas projetadas**, por isso recusa correr sem
`--force`):

### 3. Reconstruir o armazém apenas se necessário

```
{{operator:cli-pt-3}}
```

![Reconstruir o armazém apenas se necessário.](guide:operator-cli-pt-3)

Mostra duas contagens separadas: os recursos canónicos que reescreveu e as chegadas que
registou no registo de ingestão (uma por versão de um recurso clínico). São unidades
diferentes, não o mesmo número. Tal como `db seed`, recusa correr quando há migrações
pendentes, em vez de ir até ao fim sobre um esquema atrasado. Use-o para preencher dados
depois de uma atualização acrescentar uma tabela ao armazém.

O antigo comando `terminology reproject` foi removido. Executava a mesma reconstrução
completa. Use `db reproject --force` em vez dele.

Instalar e executar um plugin de ingestão, e depois carregar um ficheiro com ele:

### 4. Instalar um conversor aprovado e importar

```
{{operator:cli-pt-4}}
```

![Instalar um conversor aprovado e importar.](guide:operator-cli-pt-4)

Criar um utilizador local e atribuir funções:

### 5. Escolher a operação de utilizador pretendida

```
{{operator:cli-pt-5}}
```

![Escolher a operação de utilizador pretendida.](guide:operator-cli-pt-5)

Ligar ou desligar um indicador de funcionalidade:

### 6. Ler ou alterar uma funcionalidade escolhida

```
{{operator:cli-pt-6}}
```

![Ler ou alterar uma funcionalidade escolhida.](guide:operator-cli-pt-6)

Executar um relatório:

### 7. Executar relatório ou exportar na pasta partilhada

```
{{operator:cli-pt-7}}
```

![Executar relatório ou exportar na pasta partilhada.](guide:operator-cli-pt-7)

Para um relatório com um filtro Date range, forneça ambas as datas com `--param from=2026-01-01 --param to=2026-11-12`. O serviço de relatórios associa estes valores ao intervalo declarado pela consulta guardada. Escolha as datas do seu relatório.

`--lang` imprime as traduções guardadas no desenho, incluindo as datas. Os relatórios
incluídos trazem francês e português, por isso isto funciona com eles sem configuração. O
texto sem tradução para essa língua sai como foi escrito, e os dados nunca são traduzidos.

Inscrever um laboratório no servidor central e depois ligar o laboratório a ele:

### 8. Configurar o parceiro de sincronização

```
{{operator:cli-pt-8}}
```

![Configurar o parceiro de sincronização.](guide:operator-cli-pt-8)

> A sincronização distribuída liga laboratórios a um servidor central: os dados
> operacionais sobem para uma cópia só de leitura, e a configuração de referência e a
> terminologia descem. A inscrição cria um cliente Keycloak por laboratório e exige que a
> conta de serviço de administração do realm central tenha
> `manage-clients`/`view-clients`.

> Tudo o que está em `settings danger` é destrutivo (repor painéis, limpar a auditoria,
> repor as definições de fábrica). Esses comandos exigem `--force` e correspondem à zona de
> perigo do Studio.

## Ativar ou desativar um workflow

`openldr workflows enable <id-do-workflow>` e `openldr workflows disable <id-do-workflow>` fazem o que **Enable** e **Disable** fazem na lista de workflows do Studio. Só isso muda: os passos, o nome e a descrição do workflow ficam como estão. A ativação é recusada quando outro workflow ativo usa o mesmo caminho de webhook, e a mensagem nomeia esse workflow. Um webhook e um agendamento seguem a alteração de imediato. Reinicie o servidor para que os ouvintes, a ingestão e os gatilhos de eventos sigam. Executada localmente, a CLI regista o ator como `cli`. Com sessão iniciada, regista a sua conta.

```
openldr workflows disable wf_example
openldr workflows enable wf_example
```

## Gerir workflows

Estes comandos fazem o que fazem as ações da página Workflows, pelo mesmo código, e cada alteração é auditada como no Studio.

```text
Usage: openldr workflows list [options]
Usage: openldr workflows export [options] <workflowId>
Usage: openldr workflows import [options] <file>
Usage: openldr workflows copy [options] <workflowId>
Usage: openldr workflows delete [options] <workflowId>
Usage: openldr workflows reset [options] <workflowId>
Usage: openldr workflows run [options] <workflowId>
Usage: openldr workflows runs list [options] <workflowId>
Usage: openldr workflows runs show [options] <runId>
Usage: openldr workflows set-secret [options] <workflowId> <secretFile>
```

```
openldr workflows list
openldr workflows export wf_example --out example.workflow.json
openldr workflows import example.workflow.json
openldr workflows copy wf_example
openldr workflows delete wf_example --force
openldr workflows reset wf-ingest --force
openldr workflows run wf_example --input input.json
openldr workflows runs list wf_example --limit 25
openldr workflows runs show RUN_ID
openldr workflows set-secret wf-ingest secret.txt --force
```

- `workflows list` lista cada workflow com o seu id, se está ativo, e `system` para um workflow fornecido. Os segredos ficam ocultos. Requer `workflows.view`.
- `workflows export <id> --out <ficheiro>` escreve o workflow num ficheiro `.workflow.json`, como **Export**. Todos os segredos ficam de fora, e o comando nomeia os campos retirados. Requer `workflows.view`.
- `workflows import <ficheiro>` adiciona um workflow a partir desse ficheiro, como **Import**. Um segredo escrito no ficheiro é guardado selado. Um segredo selado vindo de outro workflow é retirado, porque só funciona lá; o workflow é então importado desativado, e o comando indica o que ficou de fora. Um webhook sem segredo recusa todos os pedidos até definir um. Requer `workflows.edit`.
- `workflows copy <id>` faz uma cópia, como **Duplicate**. A cópia começa desativada, com um novo segredo de webhook. Mude o caminho do webhook e depois execute `workflows enable`. Requer `workflows.edit`.
- `workflows delete <id>` apaga um workflow com os seus segredos e agendamentos. Sem `--force`, nada muda. Um workflow fornecido é recusado; reponha-o em vez disso. Requer `workflows.edit`.
- `workflows reset <id>` repõe um workflow fornecido no seu estado predefinido, como **Reset to default**. Sem `--force`, nada muda. Mantém o segredo do webhook quando existe um. Quando não existe, mostra um aviso: está em vigor um novo segredo, por isso defina um que possa dar aos remetentes. Requer `workflows.edit`.
- `workflows run <id>` executa já um workflow guardado, como **Run**, com os mesmos limites. `--input <ficheiro>` passa um ficheiro JSON como entrada do gatilho. Os passos fazem o que sempre fazem: um passo que guarda registos ou chama outro sistema fá-lo. Mostra o id da execução e sai com 1 quando a execução falhou. Requer `workflows.run`.
- `workflows runs list <id>` lista as execuções de um workflow, a mais recente primeiro, de 1 a 100 de cada vez com `--limit` e `--offset`. `workflows runs show <id da execução>` mostra uma execução com o resultado de cada passo. Ambos requerem `workflows.view`.
- `workflows set-secret <id> <ficheiro>` dá ao gatilho webhook um novo segredo, lido do ficheiro. Uma quebra de linha final é ignorada. Um remetente que ainda use o segredo antigo é recusado a partir do pedido seguinte, por isso requer `--force`. Quando um workflow tem mais de um gatilho webhook, indique-o com `--node`. O segredo nunca é mostrado nem escrito no registo de auditoria. Requer `workflows.edit`.

Depois de importar, copiar, apagar e repor, os webhooks e os agendamentos seguem de imediato. Reinicie o servidor para que os ouvintes, a ingestão e os gatilhos de eventos sigam. `--json` mostra o resultado em JSON.

## Gerir a biblioteca de relatórios

Estes comandos fazem o que fazem a página Relatórios e o Report Designer, pelo mesmo código. Cada alteração é auditada como no Studio.

```text
Usage: openldr report-def add [options]
Usage: openldr report-def set-status [options] <id> <status>
Usage: openldr report-def categories list [options]
Usage: openldr report-def categories add [options] <categoryId> <label>
Usage: openldr report-def categories remove [options] <categoryId>
Usage: openldr report-design copy [options] <id>
```

```
openldr report-design copy DESIGN_ID --name "Monthly TB summary"
openldr report-def categories list
openldr report-def categories add tb "TB programme"
openldr report-def add --name "Monthly TB summary" --design DESIGN_ID --query QUERY_ID --category tb
openldr report-def set-status REPORT_ID draft
openldr report-def categories remove tb --force
```

- `report-def add` adiciona um relatório à biblioteca, como **New report**. `--design`, `--query` e `--category` têm de nomear um desenho, uma consulta guardada e uma categoria desta instalação, senão nada é guardado. O relatório fica publicado de imediato, como no Studio. Acrescente `--draft` para o manter como rascunho. `--description` define o texto mostrado na página Relatórios. Requer `reports.edit_templates`.
- `report-def set-status <id> draft|published` despublica ou publica um relatório da biblioteca. Só o estado muda, por isso uma alteração guardada ao mesmo tempo por outra pessoa é mantida. Requer `reports.edit_templates`.
- `report-def categories list` lista as categorias que agrupam os relatórios na página Relatórios. Requer `reports.view`.
- `report-def categories add <id> <rótulo>` adiciona uma categoria no fim da lista. Um id já usado é recusado. Requer `reports.edit_templates`.
- `report-def categories remove <id>` remove uma categoria. Sem `--force` nada muda. É recusado enquanto um relatório usar a categoria, e a mensagem nomeia esses relatórios. Mude primeiro a categoria deles no Studio, ou apague-os. Requer `reports.edit_templates`.
- `report-design copy <id>` copia um desenho com um novo id, como **Duplicate**. A cópia é um rascunho chamado "Copy of" seguido do nome original, ou o nome dado com `--name`. Passa pelas mesmas verificações de um desenho guardado no Studio. Requer `reports.edit_templates`.

`--json` mostra o resultado em JSON.

## Agendamentos de relatórios

`openldr report schedules` faz o mesmo que o painel Agendamentos da página Relatórios. `add` e `change` verificam a hora e o fuso como o Studio. `add`, `change`, `remove` e `run` escrevem cada um uma entrada de auditoria; `list` só lê. Em local, a CLI regista o ator `cli`. Com sessão iniciada, regista a sua conta.

| Comando | O que faz |
| --- | --- |
| `list [--report <id>]` | Lista os agendamentos, com a hora, o fuso e a próxima execução nesse fuso. |
| `add <report-id> --frequency <f> --format <fmt>` | Adiciona um agendamento. A hora é 6 por omissão e o fuso é o desta máquina. |
| `change <schedule-id>` | Muda só as opções indicadas. Uma nova hora ou um novo fuso volta a calcular a próxima execução. |
| `remove <schedule-id> --force` | Remove um agendamento. As execuções anteriores continuam listadas. |
| `run <schedule-id>` | Executa o agendamento agora e espera pelo resultado. Sai com código diferente de zero se a execução falhou. |

`add` e `change` aceitam `--hour <0-23>`, `--timezone <fuso>`, `--day-of-week <0-6>` (0 é domingo), `--day-of-month <1-28>` e `--param chave=valor`. Um fuso é um nome como `Africa/Maputo`, nunca um desvio como `+03:00`. `--param` substitui os parâmetros do agendamento, por isso indique todos os que quer manter. Junte `--json` para saída em JSON.

```
openldr report schedules list --report r-monthly-tb
openldr report schedules add r-monthly-tb --frequency monthly --day-of-month 1 --format pdf --hour 7 --timezone Africa/Dar_es_Salaam
openldr report schedules change 6f1c2a9e-0000-4000-8000-000000000000 --hour 8
openldr report schedules run 6f1c2a9e-0000-4000-8000-000000000000
openldr report schedules remove 6f1c2a9e-0000-4000-8000-000000000000 --force
```

Use `list` para encontrar o id de um agendamento. `remove` recusa sem `--force`.

## Copiar ficheiros entre armazenamentos S3

`openldr storage copy` copia todos os objetos de outro bucket S3 para o armazenamento desta instalação. Use-o para sair do MinIO, como descreve o [guia de atualização](/docs/upgrading). Lê a origem e nunca a altera. Ignora uma chave que já está no destino com o mesmo tamanho, por isso pode executá-lo de novo para retomar. Um objeto com o mesmo tamanho mas conteúdo diferente não é copiado de novo. Mostra o número de objetos e de bytes dos dois lados e depois verifica se cada objeto da origem está no destino com o mesmo tamanho. Termina com código diferente de zero se faltar algum. Objetos a mais no destino são normais enquanto a api corre, porque ela continua a escrever ficheiros novos lá. Não fazem a verificação falhar. A CLI regista o ator como `cli`.

| Opção | O que faz |
| --- | --- |
| `--from-endpoint <url>` | Endpoint do armazenamento de origem, por exemplo `http://minio:9000`. |
| `--from-key <key>` | Chave de acesso do armazenamento de origem. |
| `--from-secret <secret>` | Chave secreta do armazenamento de origem. Fica visível no histórico da shell e na lista de processos, por isso apague depois essa linha do histórico. |
| `--from-bucket <bucket>` | Bucket de onde copiar. |
| `--from-region <region>` | Região do armazenamento de origem. Por omissão `us-east-1`. |
| `--json` | Mostra o relatório em JSON. |

## Novas tentativas da projeção

O worker de projeção guarda as escritas de recursos e do registo de chegadas que falharam, para as tentar de novo automaticamente.
As novas tentativas sobrevivem a um reinício e voltam a ler o recurso canónico atual, incluindo eliminações.
Cada ciclo tenta de novo no máximo 100 recursos em fila e depois trata as alterações novas.
As falhas repetidas esperam 1, 2, 4 segundos e assim por diante, até cinco minutos.
As novas tentativas continuam até terem sucesso; um recurso com falha não bloqueia as alterações válidas seguintes.
Uma nova alteração a esse recurso pode provocar uma tentativa antes de o prazo terminar.
Se guardar uma nova tentativa falhar, o worker não mexe no seu cursor.
Uma projeção bem-sucedida apaga a nova tentativa. Os erros dos hooks auxiliares de captura são registados sem agendar novas tentativas.
Não é preciso nenhuma ação do operador depois de uma falha temporária terminar.
Para uma reconstrução completa intencional, use `openldr db reproject --force`.

## Desativar ou ativar o acesso

Abra o menu **Ações** da linha da conta para a desativar ou ativar. A desativação escreve o bloqueio de acesso local antes de atualizar o fornecedor de identidade. O pedido seguinte à API com autenticação devolve `403 account disabled`, incluindo pedidos com um token já emitido. Um ecrã já carregado no navegador pode continuar visível.

As contas que nunca iniciaram sessão também recebem um bloqueio local. A ativação atualiza primeiro o fornecedor e depois levanta esse bloqueio. Se uma das escritas falhar, a ação indica um erro. Uma desativação que falhe pode deixar o fornecedor ativo enquanto o OpenLDR bloqueia o acesso. Uma ativação que falhe pode deixar o fornecedor ativo enquanto o bloqueio local se mantém. Restabeleça a ligação que falha e repita a mesma ação. Os registos de auditoria usam `user.status.failed` para as falhas e `user.status` para o sucesso.

Na CLI, use `openldr user deactivate <local-id>` ou `openldr user activate <local-id>`. Encontre o ID local com `openldr users list`. As contas ligadas atualizam os dois sistemas através do seu identificador no fornecedor. As contas criadas só no armazenamento local mudam apenas localmente. Os registos de auditoria nomeiam a conta com sessão iniciada.

Se outra mudança de estado estiver em curso para esta conta, a API devolve `409`. Espere que essa ação termine e depois tente de novo. Isto também se aplica quando o Studio e a CLI alteram a mesma conta.

## Contas do início de sessão local

Estes comandos servem uma instalação com `AUTH_ADAPTER=local`. Veja [Fornecedores de autenticação](/docs/auth-providers). As linhas de utilização abaixo foram copiadas do `--help` de cada comando:

```text
Usage: openldr auth setup-code [options]
Usage: openldr user create [options]
Usage: openldr user assign-role [options] <subject> <slug>
Usage: openldr user reset-password [options] <username>
Usage: openldr user end-sessions [options] <username>
```

- `openldr auth setup-code` mostra um código de uso único para criar o primeiro administrador no Studio. É válido durante 30 minutos, e um código novo substitui o anterior. Assim que existe um administrador, o comando recusa com `an administrator already exists`. O código nunca é escrito no registo de auditoria.
- `openldr user create --username <u>` cria uma conta que pode iniciar sessão. O comando mostra o ID do novo utilizador e uma palavra-passe temporária, uma só vez. A pessoa tem de alterar essa palavra-passe no primeiro início de sessão. `--role` recebe o identificador de uma função, como `lab_technician`. Uma função que não existe faz o comando recusar com `no role named <slug>`, e nada é criado. Passa pela aplicação, por isso inicie sessão primeiro com uma conta que tenha `users.manage`. Crie o primeiro administrador no Studio com um código de configuração. `--no-password` cria uma conta que não consegue iniciar sessão, para uma chave de acesso.
- `openldr user assign-role <subject> <slug>` junta uma função. Com início de sessão local, o sujeito é o ID do utilizador que `user create` mostra. Com um nome que não corresponde a nenhuma conta, o comando recusa e não concede nada. Uma nova função fica depois das outras funções da conta, por isso a ficha Utilizadores do Studio continua a mostrar a função que escolheu.
- `openldr user reset-password <username> --force` define uma nova palavra-passe temporária, mostra-a uma só vez e termina as sessões do utilizador. O utilizador tem de escolher uma nova palavra-passe no próximo início de sessão. Sem `--force`, recusa e não altera nada. É assim que se recupera a palavra-passe esquecida de um administrador.
- `openldr user end-sessions <username>` termina a sessão do utilizador em todo o lado. A palavra-passe não muda.

`reset-password` e `end-sessions` comparam o nome de utilizador exatamente, incluindo maiúsculas. Com Keycloak ou OIDC, recusam com `local sign-in is not enabled`. `reset-password` escreve um evento de auditoria com o tipo de ator `cli`. `user create` e `end-sessions` passam pela aplicação, e os seus eventos de auditoria nomeiam a conta com sessão iniciada. Uma palavra-passe temporária nunca aparece no registo de auditoria.

```
./openldr user create --username amina --name "Amina Hassan" --role lab_technician
./openldr user reset-password amina --force
./openldr user end-sessions amina
```

`user create` mostra três linhas: `created amina (<id>)`, `temporary password: <password>` e `amina must change it at first sign-in.` Entregue a palavra-passe diretamente à pessoa.

## Contas Keycloak e funções

Com Keycloak, `openldr user create --username <u>` cria a conta no Keycloak, como a página Utilizadores do Studio. O comando mostra o ID Keycloak da conta e uma palavra-passe temporária, uma só vez. Cada `--role` fica registada no OpenLDR com esse ID. A conta é criada desativada e só é ativada quando as funções estão definidas. Se um passo seguinte falhar depois de o Keycloak criar a conta, o comando mostra o ID e diz se a conta continua desativada. Se o Keycloak falhar, ou a resposta se perder, pode não haver ID para mostrar. Verifique a página Utilizadores do Studio antes de tentar outra vez. Verifique então a conta e as funções na página Utilizadores do Studio.

Se o OpenLDR não tiver acesso de administração ao fornecedor de identidade (OIDC, ou Keycloak sem cliente de administração), `user create` cria só a linha de utilizador do OpenLDR. Essa linha liga-se à conta com o mesmo nome de utilizador no primeiro início de sessão. O comando recusa então `--role`, porque essas funções perder-se-iam no primeiro início de sessão.

- `openldr user show <id>` e `openldr users list` mostram as funções que dão permissões. `<id>` é o ID de utilizador do OpenLDR ou o ID Keycloak. Uma conta aparece depois do primeiro início de sessão, ou quando o Studio lhe cria uma chave de acesso. `set-role` continua a esperar pelo primeiro início de sessão.
- `openldr user set-role <id> <slug>... --force` substitui todas as funções do utilizador. Sem `--force`, o comando recusa. Também recusa uma conta que ainda não iniciou sessão, porque o primeiro início de sessão pode juntar funções. Recusa uma alteração que deixaria ninguém capaz de gerir funções.

## Paginação do diretório de utilizadores

Utilizadores começa com as contas ativas. A pesquisa procura nomes de utilizador do fornecedor, nomes e endereços de email em todo o diretório. Selecione Todos os estados para incluir as contas desativadas. Mudar a pesquisa, o estado ou o tamanho da página volta à primeira página.

Use Próximo para chegar às contas além das primeiras 100. Cada pedido devolve no máximo 100 contas. O rodapé mostra o intervalo visível sem indicar um total. As colunas continuam configuráveis. Não há filtros arbitrários por coluna nem ordenação, porque o fornecedor não os suporta. O fornecedor controla a ordem. Contas acrescentadas ou removidas entre pedidos podem deslocar as páginas.

Para acesso sem interface gráfica, execute:

### 9. Escolher a operação de utilizador pretendida

```sh
{{operator:cli-pt-9}}
```

![Escolher a operação de utilizador pretendida.](guide:operator-cli-pt-9)

O JSON contém `rows`, `offset`, `limit`, `total: null` e `hasMore`. Some `limit` a `offset` enquanto `hasMore` for verdadeiro. Omita `--enabled` para incluir os dois estados. `openldr user list` continua a listar as contas locais.

Quando a administração do fornecedor não está configurada, a listagem do diretório usa as contas locais. A pesquisa local procura o nome de utilizador, o nome de apresentação e o email como partes do texto. Os resultados locais ficam ordenados por nome de utilizador e ID. A pesquisa no fornecedor segue as regras de pesquisa do fornecedor de identidade.

## Catálogo de exames

O catálogo de exames é a lista nacional de testes. É um sistema de códigos na página Terminologia, **Catálogo de exames**. As suas categorias são um segundo sistema de códigos, **Test categories**, que começa com cinco: Chemistry, Haematology, Microbiology, Serology e Molecular. Edite as categorias na página Terminologia.

O servidor central mantém o catálogo. Um laboratório recebe-o através da sincronização de terminologia e não pode alterar os seus testes. Cada laboratório regista as suas próprias definições para um teste: se o executa, uma lista de amostras mais curta e um nome local. A sincronização nunca envia essas definições.

Listar o catálogo a partir da linha de comandos:

### 10. Usar o catálogo com os seus códigos

```sh
{{operator:cli-pt-10}}
```

![Usar o catálogo com os seus códigos.](guide:operator-cli-pt-10)

Os testes retirados ficam ocultos, a menos que use `--status retired` ou `--status all`. `--loinc none` lista os testes sem código LOINC. `--limit` é 25 por omissão e 200 no máximo. Pagine com `--offset`. O JSON contém `rows`, `total` e `ownedHere`. `ownedHere` é falso quando esta instalação recebeu o catálogo do servidor central.

Ligar ou desligar um teste neste laboratório, ou retirá-lo e repô-lo, pelo código:

### 11. Usar o catálogo com os seus códigos

```sh
{{operator:cli-pt-11}}
```

![Usar o catálogo com os seus códigos.](guide:operator-cli-pt-11)

`enable` e `disable` funcionam em qualquer instalação. `retire` e `restore` só funcionam onde esta instalação é dona do catálogo. Retirar é reversível, por isso nenhum destes comandos aceita `--force`. Cada um fica no registo de auditoria com a conta com sessão iniciada.

Importar uma lista de testes de um ficheiro CSV ou Excel (.xlsx):

### 12. Usar o catálogo com os seus códigos

```sh
{{operator:cli-pt-12}}
```

![Usar o catálogo com os seus códigos.](guide:operator-cli-pt-12)

Sem `--apply`, nada é escrito. O comando mostra o número de linhas novas, alteradas, sem alteração e recusadas, cada recusa com o número da linha, e qualquer texto de categoria ou de amostra que não correspondeu a nada. As colunas são associadas pelo cabeçalho. Para as indicar à mão, use `--column-map` com um ficheiro JSON como `{"code": "Test code", "name": "Test name"}`. Responda ao texto sem correspondência com `--value-map`:

### 13. Guardar o mapeamento no ficheiro JSON

```json
{{operator:cli-pt-13}}
```

![Guardar o mapeamento no ficheiro JSON.](guide:operator-cli-pt-13)

Uma resposta de categoria é `"kind": "existing"` com um `code`, ou `"kind": "new"` com um `code` e um `display`. Só uma instalação que seja dona do catálogo pode importar. Uma importação aplicada fica no registo de auditoria com a conta com sessão iniciada. Exporte os testes ativos em CSV, para a saída padrão ou para um ficheiro:

### 14. Usar o catálogo com os seus códigos

```sh
{{operator:cli-pt-14}}
```

![Usar o catálogo com os seus códigos.](guide:operator-cli-pt-14)

A coluna `id` tem o identificador interno de cada teste, que nunca muda. A coluna `code` tem o código do teste, que pode mudar. Uma importação associa uma linha pelo `id` quando o ficheiro o tem, senão pelo código do teste. Um código do teste anterior fica reservado para o seu teste.

Associar códigos de testes do laboratório a testes do catálogo. Consulte **Associar códigos de teste do laboratório** no guia Catálogo de exames da aplicação. O sistema é um URN, tal como aparece na coluna System do separador Observados. Para dados DISA é `urn:openldr:disa`:

### 15. Usar o catálogo com os seus códigos

```sh
{{operator:cli-pt-15}}
```

![Usar o catálogo com os seus códigos.](guide:operator-cli-pt-15)

- `map list` lista os códigos de testes do laboratório no armazém, com o mapeamento para o catálogo. Um teste do catálogo aparece pelo código do teste. `--status` aceita `unmapped`, `mapped`, `ambiguous` ou `all`. `--search`, `--limit` (1 a 200, 25 por omissão) e `--offset` filtram e paginam a lista.
- `map set <system> <code> <catalog-code>` associa um código a um teste do catálogo.
- `map clear <system> <code>` remove um mapeamento. Recusa correr sem `--force`.
- `map export` escreve em CSV todos os códigos observados e o seu mapeamento, no formato que `map import` lê. `--out` indica um ficheiro. Sem ele, o CSV vai para a saída padrão.
- `map import <file>` mostra o que mudaria e não escreve nada. `--apply --force` escreve. Recusa correr sem as duas opções.
- `map rebuild` mostra o que a cópia do armazém `test_map` iria conter. `--apply` escreve-a.

Os códigos de resultado usam os mesmos comandos com `--level result`. O destino é um código de campo de resultado:

### 16. Usar o catálogo com os seus códigos

```sh
{{operator:cli-pt-16}}
```

![Usar o catálogo com os seus códigos.](guide:operator-cli-pt-16)

- `--level result` em `map list`, `set`, `clear`, `export` e `import` trabalha sobre os códigos de resultado. O CSV de resultados tem as colunas `system, code, description, results, parameter_code, loinc`.
- `map match <system>` lista todos os códigos de resultado sem mapeamento desse sistema de laboratório que sejam iguais a um código de campo de resultado. `--apply --force` associa-os. Recusa `--apply` sem `--force`.

Ligar campos de resultado ao LOINC:

### 17. Usar o catálogo com os seus códigos

```sh
{{operator:cli-pt-17}}
```

![Usar o catálogo com os seus códigos.](guide:operator-cli-pt-17)

- `result-fields list` lista os campos com a sua função, unidades e ligação LOINC. `--loinc` aceita `linked`, `none` ou `all`, e `--role` aceita `result`, `specimen`, `metadata` ou `admin`.
- `result-fields unlink` recusa correr sem `--force`. `result-fields import` só pré-visualiza, a menos que receba `--apply --force`. Um laboratório que recebe o dicionário do servidor central não pode alterar as ligações.
- `openldr terminology import resource <file>` carrega um CodeSystem FHIR. Quando o seu `url` é `urn:openldr:default_result`, é o dicionário de resultados: cada conceito tem uma propriedade `result_role`, e pode ter `parm_units`. O comando reconstrói então `test_map`.

Cada alteração fica no registo de auditoria com a conta com sessão iniciada.

Definir os tempos de resposta e a verificação de um teste:

### 18. Definir o tempo de resposta e a verificação de um teste

```sh
{{operator:cli-pt-19}}
```

![Definir o tempo de resposta e a verificação de um teste.](guide:operator-cli-pt-19)

- `--expected-tat` são as horas da receção à libertação que o laboratório pretende. `--critical-tat` são as horas após as quais o teste está atrasado. Cada um aceita um número acima de 0, ou `none` para o limpar.
- `--requires-verification` aceita `true` ou `false`. Um teste sem valor lê `true`.
- `set` só altera as opções dadas. Só funciona quando esta instalação é dona do catálogo. O CE guarda estes valores. O plugin de laboratório ainda não os usa.
- `export` e `import` levam os mesmos valores nas colunas `expected_tat_hours`, `critical_tat_hours` e `requires_verification`. A verificação escreve-se `yes` ou `no`. Uma importação lê yes, no, true ou false.
- `--codings <ficheiro.json>` substitui as codificações adicionais do teste pela lista JSON do ficheiro. Cada entrada tem um `system`, um `code`, um `purpose` e uma `note` opcional. A finalidade é `ADDITIONAL`, `INDICATION`, `PROCEDURE` ou `CATEGORY`, e `ADDITIONAL` quando falta. O sistema tem de estar carregado nesta instalação e ter o código. `[]` limpa-as. `export` e `import` levam-nas na coluna `codings`, com a mesma lista JSON.

As sugestões LOINC e os campos de resultado criados a partir do LOINC precisam do LOINC carregado, com a sua ontologia construída. Carregue-o a partir de uma pasta com a versão LOINC descompactada:

### 19. Carregar o LOINC e construir a sua ontologia

```sh
{{operator:cli-pt-20}}
```

![Carregar o LOINC e construir a sua ontologia.](guide:operator-cli-pt-20)

Uma instalação que carregou o LOINC antes de existirem as sugestões LOINC tem de o importar de novo. Até lá, as sugestões não dão nenhuma unidade.

Ler as sugestões de um código LOINC, e criar campos de resultado a partir do LOINC:

### 20. Ler as sugestões LOINC e criar campos de resultado

```sh
{{operator:cli-pt-21}}
```

![Ler as sugestões LOINC e criar campos de resultado.](guide:operator-cli-pt-21)

- `loinc-hints <code>` mostra o nome LOINC, o seu nome curto e o seu componente, a classe e a categoria que lhe corresponde, o tipo de resultado e a unidade, as amostras, as respostas e, para um painel, os seus testes membros. `--json` mostra o mesmo em JSON. Sem o LOINC e a sua ontologia, o comando diz que não há sugestões. Uma instalação que carregou o LOINC antes de existirem os nomes curtos não mostra nome curto até executar de novo `terminology import loinc`.
- `result-fields from-loinc <code...>` cria um campo de resultado para cada código. Com `--panel`, cria um para cada teste membro de cada painel. Um campo ou conjunto de respostas que já existe é reutilizado, por isso repetir não cria nada de novo.
- `result-fields add --display <texto>` adiciona um campo ao dicionário de resultados. `--code` define o código. Sem ele, o código é feito a partir do nome, por exemplo `HAEMOGLOBIN_A1C`. `--unit` define a unidade UCUM. Um código que já existe é recusado.
- Nenhum dos comandos marca o campo num teste. Marque-o no painel do exame, ou com `test-catalog params --set`. Um laboratório que recebe o dicionário do central não pode adicionar campos.

`test-catalog params <code>` mostra os parâmetros de resultado de um teste com o tipo, se cada um é obrigatório, e as suas definições. `--set <ficheiro>` substitui-os a partir de uma lista JSON. Cada entrada pode levar:

- `resultType`: `numeric`, `coded`, `text`, `boolean` (sim/não), `date` ou `multicoded` (várias respostas). `coded` e `multicoded` precisam de um `valueSetUrl`.
- `required`: `false` para um campo que pode ficar vazio. Quando falta, o campo é obrigatório.
- Os limites de entrada do tipo: `min`, `max` e `decimals` para `numeric`, `minLength` e `maxLength` para `text`, e `dateLimit` (`any`, `past` ou `future`) para `date`. Os limites de outro tipo são recusados.
- Em cada intervalo de `bands`: `pregnancy` (`pregnant` ou `not-pregnant`), `country` (um código alfa-3 da lista de países, como `TZA`), `validFrom` e `validTo` (`AAAA-MM-DD`), `source` (`WHO`, `CLSI`, `EUCAST`, `national` ou `facility`) e `scope` (`global`, `national` ou `facility`).

Um intervalo com país só serve quando o país do laboratório corresponde. Defina-o com `openldr settings lab set --country TZA`, com o seu próprio código. Um texto vazio limpa-o.

## Adicionar um teste e definir as escolhas deste laboratório

```text
Usage: openldr test-catalog add [options]
Usage: openldr test-catalog lab [options] <code>
```

```
./openldr test-catalog add --test-code <code> --display "<name>" --category <category code> --specimens <specimen code>,<specimen code>
./openldr test-catalog lab <code> --local-display "<local name>" --specimens <specimen code>
```

- `test-catalog add` precisa de `--test-code` e `--display`. Mostra o id do novo teste, o seu Test code e o seu nome. Só funciona onde esta instalação é dona do catálogo. Recusa um Test code já em uso, uma categoria fora da lista de categorias e uma amostra fora da lista de tipos de amostra, com as mesmas palavras da ficha do teste.
- `--specimens` aceita códigos de amostra separados por vírgulas. Quando dois sistemas têm o mesmo código, escreva `sistema|código`. `--short-name`, `--loinc`, `--expected-tat`, `--critical-tat` e `--requires-verification` definem os outros campos. Defina depois os parâmetros de resultado com `test-catalog params --set`, e as codificações adicionais com `test-catalog set --codings`.
- `test-catalog lab <code>` só muda as opções que der. `--local-display` define o nome que este laboratório mostra, e `none` apaga-o. `--specimens` aceita códigos da lista do catálogo para o teste. Um laboratório pode reduzir essa lista, mas não acrescentar. `catalog` volta a seguir toda a lista do catálogo. `none` guarda uma lista vazia, e o laboratório não aceita nenhuma.
- `lab` funciona em qualquer instalação, incluindo um laboratório que recebe o catálogo do central. Ligue ou desligue o teste com `test-catalog enable` ou `disable`.
- Cada comando fica no registo de auditoria com a conta com sessão iniciada, com a mesma entrada que a mesma alteração no Studio.

## Adicionar ou alterar uma unidade

```text
Usage: openldr facilities add [options]
Usage: openldr facilities set [options] <id>
```

```
./openldr facilities add --set facilitySystem=<register url> --set facilityCode=<code> --set name="<name>" --set district=<district>
./openldr facilities set <facility id> --set name="<new name>" --clear council --force
```

- Os dois comandos leem o único formulário publicado que tem como alvo a página Unidades, tal como os painéis Adicionar e Editar. Se nenhum formulário tiver a página como alvo, ou se houver mais de um, recusam e indicam os formulários.
- `--set <campo>=<valor>` indica um campo pelo id no formulário ou pelo `apiProperty` (por exemplo `name`, `facilityCode` ou `district`). Repita-o para cada campo. Uma chave que corresponda a dois campos é recusada: use o id do campo. Um campo numérico aceita um número, um campo sim/não aceita `true` ou `false`, e um campo de escolha múltipla aceita valores separados por vírgulas. Uma latitude ou longitude que não seja um número é recusada. Um campo de seleção, como o país, o estado ou o nível, aceita um código da sua lista. Se a lista tiver esse código em mais de um sistema, indique `<sistema>|<código>`. Um campo que aponta para outro registo não pode ser preenchido a partir da CLI: preencha-o na página Unidades. As verificações do formulário (opções permitidas, limites dos números, comprimento do texto) aplicam-se aos campos indicados, tal como no painel. Duas opções que alteram o mesmo campo guardado são recusadas.
- `facilities add` exige todos os campos obrigatórios do formulário. Uma unidade com um registo e um código recebe o mesmo id que uma importação lhe daria. Nunca substitui uma unidade que já existe: se o registo já tiver esse código, recusa.
- `facilities set` altera apenas os campos indicados. `--clear <campo>` esvazia um campo. Os outros campos, e as alterações feitas entretanto por outra pessoa, ficam como estão. O nome, o código da unidade e os campos obrigatórios não podem ser esvaziados. Altera uma unidade guardada, por isso recusa sem `--force`.
- Cada comando fica registado no registo de auditoria com a conta com sessão iniciada, com a mesma entrada que a mesma alteração no estúdio.

## Executar uma consulta guardada

```text
Usage: openldr query run [options] <query>
```

```
./openldr query run "<nome da consulta>" --param "<id>=<valor>"
./openldr query run "<nome da consulta>" --param when=2026-01-01..2026-06-30 --limit 100 --offset 100 --csv > page.csv
```

- `<query>` é o nome ou o id de uma consulta guardada na página Query. Corre no conector da própria consulta, como Executar na página Query. Só corre um SELECT, e voltam no máximo 1000 linhas de cada vez.
- `--param <id>=<valor>` preenche um parâmetro. Repita-o para cada um. Um intervalo de datas recebe `<id>=<início>..<fim>`, e qualquer dos lados pode ficar vazio. Um id que a consulta não declara é recusado, e a mensagem lista os ids que ela tem. Um parâmetro obrigatório em falta é recusado.
- `--limit` define o tamanho da página, de 1 a 1000. O valor por omissão é 1000. `--offset` salta esse número de linhas.
- A paginação com `--offset` só é estável quando a consulta guardada tem um `ORDER BY` que termina numa coluna única, como um id. Sem isso, a base de dados pode devolver as linhas por outra ordem em cada execução, e uma página pode repetir ou saltar linhas.
- A tabela termina com uma linha que diz quantas linhas voltaram. Quando existem mais, diz isso e dá o `--offset` da página seguinte. No SQL Server o total não é contado, por isso a linha diz apenas que há mais linhas.
- `--json` mostra as colunas, as linhas e as contagens. `--csv` mostra as linhas em CSV. Indique um, não os dois.
- Exige a permissão `query.run`, como a página Query. Só lê, por isso não escreve nada no registo de auditoria.

## Termos e value sets

```text
Usage: openldr terminology term add [options] <system> <code>
Usage: openldr terminology term set [options] <system> <code>
Usage: openldr terminology term import [options] <system> <file>
Usage: openldr terminology valueset import [options] <file>
```

```
./openldr terminology term add <system> <code> --display "<name>"
./openldr terminology term set <system> <code> --status DEPRECATED --unit none --force
./openldr terminology term import <system> <file.csv> --force
./openldr terminology valueset import <valueset.json> --publisher <publisher id> --force
```

- `<system>` é o id do sistema de códigos, como a página Terminologia o lista, ou o seu URL canónico.
- `term add` só adiciona um termo quando o sistema ainda não tem o código. Nunca altera um termo que já existe, e di-lo. `--status` é `ACTIVE` quando omitido. `--short-name`, `--class`, `--unit` e `--replaced-by` são opcionais.
- `term set` só muda as opções que der. `none` apaga `--short-name`, `--class`, `--unit` ou `--replaced-by`. Os outros campos, e as alterações feitas entretanto por outra pessoa, ficam como estão. Altera um termo guardado, por isso recusa sem `--force`.
- `term import` lê os ficheiros que a página Terminologia importa: um CSV com as colunas `code` e `display`, ou um ficheiro LOINC, SNOMED ou RxNorm. Uma linha adiciona um termo ou substitui o termo com o mesmo código, por isso recusa sem `--force`. Mostra quantos termos importou.
- `valueset import` lê um ficheiro FHIR ValueSet, ou um catálogo com uma lista `valueSets`. O value set aparece depois na página Terminologia. `--publisher` coloca-o sob esse editor. Um catálogo salta os value sets que já existem. Um value set isolado substitui o que tem o mesmo URL, se existir, por isso recusa sem `--force`.
- Cada comando fica no registo de auditoria com a conta com sessão iniciada, com a mesma entrada que a mesma alteração no Studio.

## Ligar um termo a outro código

```text
Usage: openldr terminology mapping add [options] <system> <code>
```

```
./openldr terminology mapping add <source system url> <source code> --to-system <target system url> --to-code <target code>
```

- `<system>` e `<code>` indicam o termo de origem. `--to-system` e `--to-code` indicam o destino. `--to-display`, `--relationship` e `--owner` são opcionais.
- `--map-type` é `SAME-AS` quando omitido. Também aceita `NARROWER-THAN`, `BROADER-THAN`, `RELATED-TO` e `UNMAPPED-FROM`. `--inactive` guarda o mapeamento desligado.
- Um mapeamento de unidade liga um código de unidade recebido nos dados de laboratório a uma unidade de um registo. O seu `--to-system` é sempre `urn:openldr:cs:facility-registry`, seja qual for o registo que contém a unidade. Use-o em vez do URL do registo.
- `--to-code` é o código da unidade, tal como `facilities list` o mostra. Se outra unidade da instalação tiver o mesmo código, em qualquer registo, use antes o `id` da unidade indicado por `facilities list --json`. O termo de origem é o código recebido e o sistema com que chegou, tal como o separador Observadas da página Unidades os lista.
- Um mapeamento de unidade tem de ser `SAME-AS`, porque o reconhecimento de unidades só lê `SAME-AS`. Qualquer outro tipo é recusado com `FAC0010`. Um mapeamento de unidade substitui ou altera o mapeamento de unidade ativo do código, se existir, por isso o comando recusa qualquer mapeamento de unidade sem `--force`. Depois indica qual substituiu.
- Um `--to-system` que seja o URL de um registo de unidades, como os que `facilities import-sources` lista, é recusado com `FAC0011`. A mensagem indica `urn:openldr:cs:facility-registry` como destino a usar. A página Terminologia recusa-o da mesma forma. Um mapeamento guardado para o URL de um registo antes desta verificação continua a corresponder à sua unidade.
- Para verificar um mapeamento de unidade, abra o separador Observadas. A linha do código indica a unidade a que agora corresponde. `facilities link-matching --register <url do registo> --json` lista o código como `already-linked` quando corresponde à unidade com o mesmo código nesse registo. Lista-o como `kept` quando tem outro mapeamento ativo, incluindo um que não corresponde a nenhuma unidade, por isso `kept` sozinho não prova que o mapeamento funciona.
- Guarda o mapeamento como a página Terminologia, e regista a mesma entrada de auditoria com a conta com sessão iniciada.

Por exemplo, os dados de laboratório de exemplo enviam o código `SAMPLE-LAB` com `urn:openldr:sample:facility`. Para o ligar a `EXAMPLE-LAB` no registo Example facility register:

```
./openldr terminology mapping add urn:openldr:sample:facility SAMPLE-LAB --to-system urn:openldr:cs:facility-registry --to-code EXAMPLE-LAB --force
```

## Registos do Marketplace

```text
Usage: openldr market registry list [options]
Usage: openldr market registry add [options]
Usage: openldr market registry set [options] <id>
```

```
./openldr market registry list
./openldr market registry add --name "<name>" --kind http --location <address>
./openldr market registry set <id> --enabled false
```

- `list` mostra o id, o nome, o tipo, a localização de cada registo e se está ligado. Precisa de **View marketplace**. `add` e `set` precisam de **Manage marketplace**.
- `--kind` é `http` ou `local`. Para `local`, `--location` é uma pasta no servidor, não no computador que corre o comando. Quando `MARKETPLACE_LOCAL_REGISTRY_ROOT` está definido, a pasta tem de estar dentro dela.
- `add --disabled` adiciona o registo desligado. `set` só muda as opções que der: `--name`, `--kind`, `--location` e `--enabled true` ou `false`.
- Adicionar um registo não instala nada. Cada alteração fica no registo de auditoria com a conta com sessão iniciada.

## Verificação automática de atualizações

```
./openldr settings update-check off
./openldr settings update-check on
```

- É o interruptor **Auto update check** do Studio, em Settings, About. `on` deixa este servidor procurar novas versões. Nunca instala nenhuma.
- Quando a verificação está desligada, `openldr update` di-lo e indica este comando. A alteração fica no registo de auditoria com a conta com sessão iniciada.

## Instalar um pacote de conteúdo

### 21. Pré-visualizar um pacote aprovado antes de instalar

```sh
{{operator:cli-pt-18}}
```

![Pré-visualizar um pacote aprovado antes de instalar.](guide:operator-cli-pt-18)

`--dry-run` executa as verificações e mostra os passos. Para cada passo de associação de ligações, mostra quantos códigos ligaria. Para cada passo de mapeamentos de testes ou de resultados, lista os mapeamentos que criaria, manteria e ignoraria. Não escreve nada. Um pacote de conteúdo tem de estar assinado por um editor. Instalar um pacote que já está instalado exige `--force`. Um pacote cuja última instalação falhou volta a instalar-se sem essa opção. `openldr market update` aceita as mesmas opções. Instala uma versão mais recente de um pacote instalado sem `--force`. Recusa a mesma versão ou uma mais antiga, e um pacote que não está instalado, a menos que use `--force`. `--json` mostra uma saída legível por máquinas. `openldr market list` mostra os pacotes com o seu estado. O registo de auditoria nomeia a conta com sessão iniciada.

## Preferências pessoais

O guia **As suas preferências** do Studio encontra-se em **Preferências pessoais**. Mostra as escolhas de idioma, tema, página inicial e barra lateral, com uma captura para cada passo. As preferências ficam guardadas na conta de cada utilizador. Uma página inicial pessoal tem prioridade sobre a página da disposição. O painel é a última opção predefinida.

Para operadores, `user preferences show <user-id>` lê os valores guardados e `user preferences set <user-id> startPage none` limpa a escolha pessoal da página inicial. Use a forma do comando instalado ou de desenvolvimento descrita acima. Limpar a escolha permite voltar a usar a página inicial da disposição, quando está configurada.

## Até onde chegou uma cópia

`openldr import copy status <plugin> [copy]` mostra uma linha por cópia. Enquanto uma cópia não termina, a linha dá a parte das chaves da origem já lida, em percentagem, por exemplo `45.2% of 2342719 keys`. Enquanto corre, acrescenta o tempo restante, por exemplo `about 31 min left`. Cada conjunto mostra `total=` ao lado das suas próprias contagens. `--json` dá os mesmos números em `estimate`: `done`, `total`, `percent` e `secondsLeft`.

O CE conta as chaves de cada conjunto na origem quando uma cópia começa ou continua. O tempo restante é o número de chaves ainda por ler, à velocidade média desde esse momento. É uma estimativa. Só aparece depois de um minuto de leitura. Muda quando a origem fica mais ocupada, quando os pedidos antigos e recentes têm números de linhas diferentes, e depois de um reinício, que recomeça a média. Quando a origem não conseguiu contar um conjunto em 30 segundos, a linha não dá percentagem e a cópia continua.

## Tarefas interrompidas

Uma tarefa longa cortada por um reinício regista-o. A maioria continua sozinha; estes comandos mostram o registo e continuam uma tarefa que espera.

- `openldr terminology job <system>` mostra a última importação de distribuição e as suas interrupções. `openldr terminology job-continue <id>` continua a que espera depois de três cortes.
- `openldr workflows receipts list <workflowId>` mostra as interrupções de cada execução. `openldr workflows run-continue <workflowId> <requestId>` inicia uma nova execução a partir de uma interrompida; uma execução de workflow nunca recomeça sozinha.
- `openldr facilities jobs --retry <id>` continua uma reconstrução do mapa de estabelecimentos interrompida.
- `openldr facilities import-run-continue <runId>` retoma uma importação de registo em espera a partir do ficheiro guardado. Acrescente `--json` para obter JSON. Uma aplicação já confirmada retoma sem outra confirmação. Uma verificação do ficheiro para na confirmação habitual.
- `openldr import status`, `import copy status`, `import check status`, `facilities import-run <id>` e `pipeline status` listam as interrupções de cada execução.

## Corrigir pedidos retidos

Uma verificação de fonte retém um pedido quando as suas regras encontram um erro. Uma pessoa com a permissão **Corrigir pedidos retidos** pode corrigir os campos do pedido e verificá-lo de novo. As linhas da fonte não mudam; a correção fica guardada ao lado, com quem, quando e porquê.

- `openldr import check correct <plugin> <copy> <key> --set campo=valor --reason "porquê"` corrige um ou mais campos. Repita `--set` para cada campo. Um valor vazio limpa o campo. O plugin decide que campos podem ser corrigidos.
- `openldr import check choices <plugin> <copy> [--field specimen]` lista os valores possíveis de um campo, por exemplo os códigos de amostra da fonte. Use um desses códigos em `--set`.
- `openldr import check recheck <plugin> <copy> <key>` verifica o pedido de novo na execução que o reteve. Se passar, é gravado e sai da lista de pedidos retidos. Execute `import check held` para ver o resultado.
- `openldr import check codes <plugin> <copy>` lista os códigos de constatação dos pedidos retidos, cada um com o número de pedidos que o têm. `openldr import check held <plugin> <copy> --finding <code>` lista apenas os pedidos com um deles.

## Quem pode abrir e submeter um formulário

`openldr forms access <form-id>` mostra as funções que podem abrir e submeter um formulário. É o lado CLI do painel **Acesso** do construtor de formulários. Uma lista vazia significa todas as funções com a permissão. Para submeter, a pessoa também tem de poder abrir o formulário. Quem gere funções abre sempre todos os formulários. Precisa da permissão `forms.edit`.

| Opção | O que faz |
| --- | --- |
| `--open <roles>` | Funções que podem abrir o formulário, como slugs ou identificadores separados por vírgulas. Substitui a lista de abertura. |
| `--submit <roles>` | Funções que podem submeter o formulário, como slugs ou identificadores separados por vírgulas. Substitui a lista de submissão. |
| `--clear` | Esvazia as duas listas: todas as funções com a permissão voltam a poder abrir e submeter. |
| `--json` | Mostra as listas em JSON, com os identificadores das funções. |

Uma lista que não indica fica como está. Uma função ou formulário desconhecido é recusado e nada muda. Cada alteração é auditada como `form.access.set`. Em modo local, a CLI regista o ator como `cli`.

```
openldr forms access form-sample-order
openldr forms access form-sample-order --open lab_technician,lab_manager --submit lab_manager
openldr forms access form-sample-order --clear
```

## Adicionar, publicar e remover formulários

Estes comandos fazem o que fazem as ações da página Formulários, com o mesmo código, e cada alteração é auditada como no Studio.

```text
Usage: openldr forms import [options] <file>
Usage: openldr forms publish [options] <id>
Usage: openldr forms set-status [options] <id> <state>
Usage: openldr forms copy [options] <id>
Usage: openldr forms delete [options] <id>
Usage: openldr forms export [options] <id>
Usage: openldr forms export-bundle [options] <id>
```

```
openldr forms import lab-order.form.json
openldr forms publish form-sample-order --label v2
openldr forms set-status form-sample-order archived --force
openldr forms copy form-sample-order
openldr forms delete FORM_ID --force
openldr forms export form-sample-order --out lab-order.questionnaire.json
openldr forms export-bundle form-sample-order --out lab-order.zip
```

- `forms import <file>` adiciona um formulário a partir de um ficheiro de definição, como **Importar**. O ficheiro precisa de um `name` em texto e das listas `fields` e `sections`, como em [examples/forms](https://github.com/Open-Laboratory-Data-Repository/openldr/tree/v{{version}}/examples/forms). O formulário fica como rascunho. Precisa de `forms.edit`.
- `forms publish <id>` publica o rascunho atual como nova versão. `--label` define o rótulo da versão. Precisa de `forms.publish`.
- `forms set-status <id> <state>` volta a pôr um formulário em `draft`, ou passa-o a `archived`. Arquivar retira o formulário de todos os laboratórios que sincronizam formulários deste servidor, por isso precisa de `--force`; sem ele, nada muda. Use `forms publish` para publicar. Precisa de `forms.publish`.
- `forms copy <id>` copia um formulário para um novo rascunho. Precisa de `forms.edit`.
- `forms delete <id>` apaga um formulário. Sem `--force`, nada muda. Precisa de `forms.edit`.
- `forms export <id> --out <file>` escreve o formulário como Questionnaire FHIR. Os códigos permitidos de cada campo de lista estão no ficheiro: o `answerValueSet` do item vale, por exemplo, `#vs-1`, e o ValueSet `contained` com esse id lista os códigos em `expansion.contains`. A importação lê o ficheiro com as mesmas listas. Um formulário que não pode abrir é recusado como inexistente. Precisa de `forms.view`.
- `forms export-bundle <id> --out <file>` escreve a última versão publicada como zip de modelo de formulário, como **Exportar como pacote do marketplace**. Um formulário nunca publicado é recusado. Precisa de `forms.edit`.

`--json` mostra o formulário em JSON. Nas duas exportações, mostra onde o ficheiro foi escrito.

## Submeter uma entrada de formulário

```text
Usage: openldr forms submit [options] <id> <answersFile>
```

```
openldr forms submit form-sample-order answers.json
```

- `forms submit` guarda uma entrada num formulário, como a página do formulário faz quando o submete. `<id>` é o identificador do formulário que `forms list` mostra. `<answersFile>` é um ficheiro JSON com um objeto de respostas indexado pelo identificador do campo, por exemplo `{"fld-ord-priority": "routine", "fld-ord-notes": "Repeat sample"}` para parte do formulário Lab order fornecido, `form-sample-order`. Os identificadores dos campos são os `id` da lista `fields` da definição do formulário. Os formulários fornecidos estão em [packages/forms/src/samples/forms.ts](https://github.com/Open-Laboratory-Data-Repository/openldr/blob/v{{version}}/packages/forms/src/samples/forms.ts). Um teste num pedido responde-se com o identificador do catálogo, não com o código curto do teste: `{"system": "urn:openldr:codesystem:test-catalog", "code": "tst-..."}`. `openldr test-catalog list --json` mostra-o em `code`, ao lado do código curto em `testCode`. Num servidor instalado, copie primeiro o ficheiro para a pasta data, como descrito acima para passar um ficheiro à CLI instalada.
- As respostas são verificadas como no Studio: campos obrigatórios, opções, códigos e intervalos de referência. Uma resposta recusada mostra cada campo e o motivo, e nada é guardado. Uma chave que não é identificador de um campo do formulário também é recusada, para que um erro de escrita não seja ignorado em silêncio.
- Um número de requisição já introduzido é recusado. A mensagem diz quem o introduziu e quando.
- Se a gravação falhar a meio, a mensagem diz quantos registos foram guardados e dá o identificador da execução. Quando disser para não submeter de novo, não o faça: uma segunda submissão guarda uma segunda cópia.
- Precisa da permissão `forms.submit`, e o formulário tem de aceitar uma das suas funções (veja a secção sobre quem pode abrir e submeter um formulário). Com sessão iniciada, a entrada é sua e o seu limite de dados aplica-se. Em modo local no servidor, a entrada é registada como `<utilizador do SO> (CLI)` e todos os formulários a aceitam. Cada entrada guardada é auditada como `form.response.submit`. `--json` mostra o resultado em JSON.

## Listar, exportar e importar painéis

```text
Usage: openldr dashboards list [options]
Usage: openldr dashboards export [options] <id>
Usage: openldr dashboards import [options] <file>
```

```
openldr dashboards list
openldr dashboards export "<id do painel>" --out general.json
openldr dashboards import general.json
```

- `dashboards list` mostra os painéis que pode ver: o id, o nome e o número de widgets. O painel predefinido aparece marcado. O id é o que `dashboards share` e `dashboards export` recebem. Executado localmente no servidor, lista todos os painéis.
- `dashboards export <id> --out <ficheiro>` escreve um painel num ficheiro JSON, o mesmo ficheiro que **Exportar** escreve na página do painel. O ficheiro tem o nome, a disposição, os widgets, os filtros e o tempo de atualização. Não tem o id, o dono nem quem o pode ver. Um painel que não pode ver é recusado como inexistente.
- `dashboards import <ficheiro>` acrescenta um painel a partir desse ficheiro, como **Importar** na página do painel. Recebe um id novo. Se já vê um painel com esse nome, recebe " (2)" ou o número livre seguinte. Nunca substitui um painel. Um ficheiro exportado do Corlix também é lido. Um ficheiro sem `name` de texto e sem lista `widgets` é recusado, para que outro ficheiro JSON nunca se torne um painel vazio.
- Com sessão iniciada, é o dono do painel que importa. Executado localmente no servidor, o painel não tem dono. A importação exige a permissão `dashboards.create`. Enquanto o sinalizador `dashboard.raw_sql` estiver desligado, um ficheiro com widgets SQL ou SQL de opções de filtro é recusado, como no Studio. Cada importação é auditada como `dashboard.create`.

## Quem pode ver um painel

`openldr dashboards share <dashboard-id>` mostra as funções que podem ver um painel e os seus dados. É o lado CLI do painel **Partilhar** do painel. Uma lista vazia significa todas as funções com a permissão. O proprietário e os administradores veem-no sempre.

| Opção | O que faz |
| --- | --- |
| `--roles <roles>` | Funções que o podem ver, como slugs ou identificadores separados por vírgulas. Substitui a lista. |
| `--clear` | Esvazia a lista: todas as funções com a permissão voltam a poder vê-lo. |
| `--json` | Mostra a lista em JSON, com os identificadores das funções. |

Com sessão iniciada, só vê os painéis que pode ver, e só o proprietário ou um administrador pode alterar a lista. Em modo local no servidor, a CLI age como administrador e regista o ator como `cli`. Uma função ou painel desconhecido é recusado e nada muda. Cada alteração é auditada como `dashboard.share.set`.

Quem só pode consultar painéis vê dados apenas através dos painéis partilhados consigo. Os seus widgets correm tal como foram guardados. Escrever uma consulta própria exige `dashboards.edit`.

```
openldr dashboards share default
openldr dashboards share default --roles lab_manager,data_analyst
openldr dashboards share default --clear
```

## O limite de dados de um utilizador

`openldr users scope <subject>` mostra o limite de dados de um utilizador. É o lado CLI da linha **Dados** da folha Users. O sujeito é o sujeito de entrada do utilizador, ou o seu id numa conta que não o tem. Com um limite, os painéis contam apenas pedidos enviados dos locais listados, ou analisados neles.

| Opção | O que faz |
| --- | --- |
| `--facility <ids>` | Ids de unidades do registo, separados por vírgulas. |
| `--district <pairs>` | Distritos como `Region/District`, separados por vírgulas, porque regiões diferentes têm distritos com o mesmo nome. |
| `--region <regions>` | Regiões, separadas por vírgulas. |
| `--none` | Limitado sem nenhum local: o utilizador não vê números nos painéis. Precisa de `--force`. |
| `--force` | Necessário para definir um limite, porque tira permissões. |
| `--all` | Tira o limite: o utilizador vê tudo. |
| `--json` | Mostra o limite em JSON. |

Precisa de `roles.manage`. Um limite lista no máximo 300 locais. Cada local tem de estar no registo de unidades, senão o comando é recusado e nada muda. Executado localmente no servidor, o ator fica registado como `cli`. Cada mudança é auditada como `user.data_scope.set`.

Um utilizador limitado perde relatórios, pacientes, consultas, exportações, fluxos de trabalho, conectores, auditoria, atividade, correções retidas, o registo de unidades e a sincronização, e não pode criar nem editar painéis. Nunca executa widgets SQL. Mantém os formulários, incluindo a pesquisa de pacientes dentro de um formulário, que o limite não cobre. Um novo código de unidade só conta depois de a tabela de unidades ser reconstruída.

```
openldr users scope 3f2a9c1e
openldr users scope 3f2a9c1e --region Dodoma --district Arusha/Arumeru --force
openldr users scope 3f2a9c1e --all
```

## Reconstruir o índice dos números de requisição

O OpenLDR mantém um índice que encontra um pedido pelo seu número de requisição. Mantém-no atualizado à medida que os pedidos chegam, de formulários ou de outros sistemas. Reconstrua-o só se um erro deixou um pedido fora do índice, ou depois de pedidos serem apagados do armazenamento. Está previsto um plugin de laboratório que vai usar este índice na receção.

```
openldr lab requisitions rebuild --force
```

O comando esvazia o índice e indexa de novo cada pedido atual. Mostra `Indexed <n> orders by requisition number.`, e `--json` mostra `{"indexed":<n>}`. Recusa sem `--force`, com `Refusing to rebuild the requisition index without --force.`, porque reescreve o índice inteiro. Com sessão iniciada, a conta precisa de **Zona de perigo**. Cada reconstrução fica registada na auditoria como `lab.requisitions.rebuild`.

## Chamar uma ação de um plugin

`openldr plugin call <plugin> <action> --input '<json>'` executa uma ação de um plugin instalado, como faz a página do plugin. Use-a para as definições de um plugin num laboratório que funciona sem navegador. Por exemplo, `openldr plugin call lab lab_settings_get` mostra as definições do plugin de laboratório.

- Aplica-se a permissão própria da ação. Nesta máquina, a CLI tem todas as permissões. Através do servidor, tem só as permissões e o limite de dados da conta com sessão iniciada, e a conta precisa também de **View marketplace**.
- `--input` é a entrada da ação em JSON. Sem ela, a ação recebe `{}`.
- O comando mostra a resposta do plugin. Termina com o código 1 quando o plugin ou o CE recusa, e diz porquê. `--json` mostra a resposta em JSON.
