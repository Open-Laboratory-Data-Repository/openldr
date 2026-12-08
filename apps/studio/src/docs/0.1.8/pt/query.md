# Consultas

Use Consulta para explorar conectores de bases ativos, consultar conjuntos de dados de workflows e guardar instruções SELECT em Consultas personalizadas. Designer de relatórios pode associar tabelas a essas consultas.

Comece com o seu conector e os dados recebidos. Não precisa de dados de exemplo. A contagem abaixo também dá um resultado útil num armazém vazio. As imagens usam uma instalação de teste separada.

Precisa de **Usar a consola de consultas**. As consultas leem dados. São recusadas instruções que alterem dados ou tabelas. Uma nova instalação cria um conector para o motor de armazém configurado. Estas imagens usam **Target Warehouse (Postgres)**. Outras origens exigem um conector de base correspondente e ativo.

Para renomear, editar, mover ou apagar uma consulta guardada, ou gerir grupos, precisa também de **Gerir consultas guardadas**. Sem essa permissão, o Explorador não mostra menus de linha, e Guardar numa consulta guardada mantém a original e guarda uma cópia com um novo nome. Uma importação acrescenta as novas consultas sem grupo.

As consultas integradas guardadas podem alimentar relatórios. Consulte-as, mas compreenda essas dependências antes de alterar o SQL ou os identificadores de parâmetros.

## Explorar uma tabela de origem

Consulte o esquema de um conector antes de escrever SQL. Um esquema é o espaço de nomes da base que contém as tabelas.

### 1. Abrir Consulta

Selecione Consulta no menu principal.

![Abra Consulta no menu principal.](query-guide-open-page.png)

### 2. Expandir Conectores

Selecione Conectores no Explorador.

![Expanda Conectores no Explorador.](query-guide-connectors.png)

### 3. Expandir o conector

Selecione o conector de base ativo. O exemplo usa Target Warehouse (Postgres).

![Expanda o conector de base ativo.](query-guide-warehouse.png)

### 4. Expandir o esquema

Selecione o esquema, como public no armazém PostgreSQL.

![Expanda o esquema que contém os dados.](query-guide-schema.png)

### 5. Abrir a tabela

Selecione a tabela a consultar. O exemplo usa lab_requests. Uma tabela vazia pode não devolver linhas sem que exista erro.

![Selecione uma tabela para explorar as linhas atuais.](query-guide-table.png)

### 6. Consultar o SQL de exploração

Selecione o botão SQL acima dos resultados para mostrar o SELECT gerado. A exploração simples não garante a ordem das linhas.

![SQL mostra o SELECT usado nesta exploração.](query-guide-browse-sql.png)

### 7. Usar as páginas de resultados

Use o tamanho de página e as setas para resultados maiores. Acrescente um ORDER BY explícito terminado numa chave única antes de depender de páginas estáveis.

![Use o tamanho de página e as setas para tabelas maiores.](query-guide-browse-paging.png)

**Resultado esperado:** o separador lê as linhas atuais do conector escolhido. O armazém da captura não tem pedidos.

![Um armazém vazio pode não devolver linhas sem que exista erro.](query-guide-browse-result.png)

## Contar pedidos do armazém

Use uma pequena consulta apenas de leitura para confirmar o conector e o resultado. A sua contagem pode diferir da imagem.

### 1. Abrir uma nova consulta

Selecione o sinal mais com o nome new query na barra de separadores.

![O sinal mais abre um novo separador de consulta.](query-guide-new-query.png)

### 2. Escolher o conector

Abra Conector e selecione a base a consultar.

![Escolha a base ativa a consultar.](query-guide-choose-connector.png)

### 3. Introduzir o SELECT

Introduza `SELECT COUNT(*) AS requests FROM lab_requests` no editor.

![Introduza um SELECT apenas de leitura. Esta contagem também funciona sem dados.](query-guide-sql.png)

### 4. Executar a consulta

Selecione Executar. O resultado tem uma coluna requests e uma linha, mesmo quando a contagem é zero.

![Executar executa o SQL no conector escolhido.](query-guide-run-step-4.png)

**Resultado esperado:** o resultado mostra a contagem atual de pedidos do armazém.

![Uma linha de saída contém a contagem real de pedidos.](query-guide-count-result.png)

## Acrescentar um parâmetro obrigatório de período

Use parâmetros quando a consulta deve pedir valores em cada execução. Este exemplo conta pedidos desde uma data inicial incluída até uma data final excluída.

### 1. Usar o SQL com limites de datas

Substitua o SQL por `SELECT COUNT(*) AS requests FROM lab_requests WHERE authored_at >= {{ param.from }} AND authored_at < {{ param.to }}`.

![O SQL do período lê os valores associados from e to.](query-guide-parameter-sql.png)

### 2. Abrir Parâmetros

Selecione Parâmetros acima do editor SQL.

![Parâmetros define os valores pedidos pela consulta.](query-guide-parameters.png)

### 3. Acrescentar um parâmetro

Abra os pontos Ações dos parâmetros no painel e escolha Adicionar.

![O painel Parâmetros tem o próprio menu de ações.](query-guide-parameter-actions.png)

![Adicionar cria uma definição de parâmetro.](query-guide-parameter-add.png)

### 4. Definir ID da variável

Introduza `period` em ID da variável. Os parâmetros de período fornecem os valores especiais from e to usados pelo SQL.

![Use um identificador de variável estável.](query-guide-parameter-id.png)

### 5. Definir o nome visível

Introduza um Etiqueta claro, como Period.

![O nome aparece ao executar a consulta.](query-guide-parameter-label.png)

### 6. Escolher daterange

Defina Tipo como **daterange**.

![daterange pede duas datas e fornece from e to.](query-guide-parameter-type.png)

### 7. Exigir os limites de datas

Ative Obrigatório porque este SQL exige ambas as datas.

![Exija um valor quando o SQL precisar de ambos os limites.](query-guide-parameter-required.png)

### 8. Guardar a definição do parâmetro

Abra Ações dos parâmetros e selecione Guardar. Isto atualiza o separador atual. Guarde a própria consulta quando a quiser manter.

![Guardar aplica a definição do parâmetro a este separador.](query-guide-parameter-save.png)

## Executar com as datas escolhidas

Use datas adequadas à pergunta do relatório. O exemplo inclui 2026-01-01 e exclui 2027-01-01. Cobre todo o ano civil de 2026.

### 1. Executar a consulta com parâmetros

Selecione Executar. O painel Parâmetros de execução pede os valores configurados.

![Executar executa o SQL no conector escolhido.](query-guide-run-step-1.png)

### 2. Introduzir os limites de datas

Defina a primeira data como início incluído. Defina a segunda como fim excluído por este SQL. Outro SQL pode usar uma regra diferente.

![Introduza a primeira data incluída.](query-guide-from-date.png)

![Introduza a data final excluída usada por este SQL de exemplo.](query-guide-to-date.png)

### 3. Abrir Ações de execução

Selecione os pontos do painel Parâmetros de execução.

![Abra as ações dos parâmetros após conferir as datas.](query-guide-run-values-actions.png)

### 4. Executar com estes valores

Selecione Executar com estes valores.

![Executar com estes valores executa a consulta com parâmetros.](query-guide-run-values.png)

**Resultado esperado:** o resultado conta apenas os pedidos dentro dos limites SQL. Zero é uma contagem válida.

![A contagem filtrada é um resultado real, incluindo zero.](query-guide-parameter-result.png)

## Guardar a consulta personalizada

Guarde o SQL, o conector e os parâmetros quando outras tarefas precisarem de os reutilizar.

### 1. Escolher Guardar

Abra Ações da consulta acima do editor e selecione Guardar.

![Use Ações da consulta para guardar este SQL e os parâmetros.](query-guide-query-actions.png)

![Guardar pede um nome na primeira gravação.](query-guide-save-query.png)

### 2. Dar nome à consulta

Introduza um nome único. O exemplo usa Requests in a date range.

![Escolha um nome único para a consulta guardada.](query-guide-query-name.png)

### 3. Guardar a definição com nome

Abra Ações do nome no painel do nome e escolha Guardar.

![Guardar neste painel guarda a consulta.](query-guide-name-save.png)

**Resultado esperado:** a consulta aparece em Consultas personalizadas no Explorador. As gravações seguintes atualizam a mesma definição.

![A consulta guardada está disponível no Explorador.](query-guide-saved-query.png)

## Mudar o nome de uma consulta guardada

Use Renomear para manter o identificador e as ligações dos relatórios. Mudar o nome não guarda alterações pendentes no editor.

### 1. Abrir as ações da linha guardada

Expanda Consultas personalizadas e use os pontos junto da consulta guardada.

![As consultas guardadas têm as próprias ações de linha.](query-guide-saved-actions.png)

### 2. Escolher Renomear

Selecione Renomear nesse menu de linha.

![Renomear altera o nome guardado mantendo o identificador.](query-guide-rename.png)

### 3. Guardar o novo nome

Introduza o novo nome único, abra Ações do nome e escolha Guardar. O exemplo passa a Request count by period.

![Introduza o novo nome único.](query-guide-rename-value.png)

![Guardar neste painel guarda a consulta.](query-guide-name-save.png)

**Resultado esperado:** o Explorador mostra o novo nome e a consulta mantém o identificador.

![O Explorador mostra o novo nome da consulta.](query-guide-renamed.png)

## Organizar uma consulta num grupo

Os grupos organizam o Explorador desta instalação. Não alteram o SQL nem as associações dos relatórios.

### 1. Abrir Ações das consultas personalizadas

Selecione os pontos junto de Consultas personalizadas.

![Ações das consultas personalizadas contém Novo grupo.](query-guide-custom-actions.png)

### 2. Criar um grupo

Selecione Novo grupo.

![Novo grupo cria uma pasta no Explorador para consultas guardadas.](query-guide-new-group.png)

### 3. Dar nome e guardar o grupo

Introduza um nome útil e use Ações do nome e Guardar. O exemplo usa Documentation examples.

![Escolha um nome útil para o grupo.](query-guide-group-name.png)

![Guardar neste painel guarda a consulta.](query-guide-name-save.png)

### 4. Mover a consulta

Abra os pontos da consulta, aponte para Mover para o grupo e escolha o grupo de destino. Expanda o grupo para ver a consulta.

![Mover para o grupo altera a organização sem mudar o SQL.](query-guide-move-group.png)

![Escolha o grupo de destino.](query-guide-group-option.png)

**Resultado esperado:** a consulta guardada aparece no grupo.

![A consulta aparece no grupo escolhido.](query-guide-grouped.png)

## Exportar consultas selecionadas

Uma exportação transfere nomes, SQL, parâmetros e nomes de grupos entre instalações. Reveja o ficheiro antes de partilhar conteúdo específico de uma origem.

### 1. Abrir Exportar consultas

Abra Ações de transferência no cabeçalho do Explorador e selecione Exportar consultas.

![O Explorador tem ações de transferência separadas.](query-guide-transfer-actions.png)

![Exportar consultas abre um painel de seleção.](query-guide-export-open.png)

### 2. Selecionar as definições

Marque apenas as consultas a exportar.

![Selecione apenas as consultas a exportar.](query-guide-export-select.png)

### 3. Descarregar o ficheiro

Abra os pontos do painel de exportação e escolha Transferir. Feche o painel quando terminar.

![Transferir exporta nomes, SQL, parâmetros e nomes de grupos.](query-guide-export-download.png)

**Resultado esperado:** o JSON contém as definições selecionadas. Omite identificadores de consultas e associações de conectores.

## Rever e importar um ficheiro de consultas

Use uma exportação de consultas ou um pacote de conteúdo aprovado. Confira o tratamento de nomes iguais antes de aplicar.

Há exemplos para importar em [examples/queries](https://github.com/Open-Laboratory-Data-Repository/openldr/tree/v{{version}}/examples/queries).

### 1. Abrir Importar consultas

Abra Ações de transferência e selecione Importar consultas.

![Importar consultas abre a revisão do ficheiro.](query-guide-import-open.png)

### 2. Escolher o ficheiro JSON

Abra os pontos do painel de importação, escolha Escolher ficheiro e selecione a exportação.

![Escolher ficheiro abre o seletor de ficheiros.](query-guide-import-choose.png)

### 3. Ler a pré-visualização

Confira se cada nome será criado, ignorado ou substituído. O exemplo já existe e será ignorado com a substituição desligada.

![Confira se cada nome será criado, ignorado ou substituído.](query-guide-import-preview.png)

### 4. Verificar o conector e a substituição

Escolha o conector para novos nomes importados. Mantenha Replace existing queries desligado para preservar definições existentes. Ative-o apenas para uma substituição pretendida.

![Escolha o conector para novos nomes importados.](query-guide-import-connector.png)

![Mantenha Replace existing queries desligado para preservar definições com o mesmo nome.](query-guide-import-replace.png)

### 5. Aplicar a importação revista

Abra os pontos do painel e selecione Importar. Uma definição inválida impede a importação do ficheiro.

![Importar aplica o plano revisto. Este exemplo com nome igual é ignorado.](query-guide-import-apply.png)

**Resultado esperado:** a operação cria, ignora ou substitui os nomes como indicado. A substituição mantém o identificador e o conector existentes.

## Abrir um conjunto de dados de workflow

Use esta tarefa quando um workflow já preparou as linhas necessárias. As outras tarefas deste guia não exigem conjuntos de dados de workflow.

Para criar um conjunto de dados a partir de uma consulta guardada, veja **Guardar uma consulta como conjunto de dados** abaixo. Um workflow também pode guardar o seu resultado como conjunto de dados: adicione **Materializar conjunto de dados** depois de um passo **Consulta SQL**, como mostra "Guardar o resultado como conjunto de dados" em [Relatórios agendados com workflows](/docs/report-pipeline).

### 1. Expandir Conjuntos de dados

Selecione Conjuntos de dados no Explorador.

![Conjuntos de dados lista os dados guardados pelos workflows.](query-guide-datasets.png)

### 2. Abrir um conjunto de dados guardado

Selecione o nome. O exemplo abre request_summary, criado em Relatórios agendados com workflows. Contém um valor requests igual a zero.

![O resumo guardado do workflow abre sem uma nova consulta à origem.](query-guide-dataset-result.png)

**Resultado esperado:** o separador mostra as linhas guardadas pelo workflow.

## Usar um conjunto de dados instalado por um pacote

Use esta tarefa quando um pacote de conteúdo tiver instalado conjuntos de dados. Um conjunto de dados de pacote é uma tabela que o pacote constrói a partir do armazém. Assim, os seus relatórios leem uma só tabela e não repetem um passo lento em cada execução. Não os cria aqui. A instalação do pacote cria-os.

Precisa de **Usar a consola de consultas** para os ver. Reconstruir e Eliminar também exigem **Gerir consultas guardadas**.

### 1. Expandir Conjuntos de dados

Selecione **Conjuntos de dados** no Explorador. Os conjuntos de dados de pacote aparecem depois dos de workflow, cada um com o seu número de linhas. Um ícone vermelho assinala aquele cuja última construção falhou.

### 2. Abrir um conjunto de dados

Selecione o nome. Abre como qualquer tabela do armazém, com `dataset.` seguido do nome. Uma consulta guardada pode lê-lo da mesma forma.

### 3. Ler os detalhes

Selecione os pontos ao lado do nome e depois **Detalhes**. O painel mostra o pacote que o possui, o estado, as linhas, a última construção, o tempo que demorou e o último erro, se uma construção falhou.

### 4. Reconstruir

Selecione os pontos e depois **Reconstruir**. Uma mensagem indica quando termina. Num armazém grande pode demorar um minuto.

**Resultado esperado:** o número de linhas e a data da última construção são atualizados.

Um conjunto de dados começa num grupo com o nome do pacote que o instalou. A secção **Organizar conectores e conjuntos de dados em grupos** abaixo explica como o mover.

O OpenLDR também reconstrói os conjuntos de dados sozinho, quando o armazém fica atualizado. Durante uma importação grande, nada é reconstruído até a importação terminar. Por isso, um relatório que lê um conjunto de dados pode estar uma reconstrução atrás do armazém. A linha **Armazém** em [Atividade](/docs/activity) mostra «a reconstruir conjuntos de dados» enquanto isso decorre.

Num terminal, `openldr db datasets list` mostra a mesma lista e `openldr db datasets rebuild` reconstrói-os.

## Guardar uma consulta como conjunto de dados

Use esta tarefa quando uma consulta guardada é lenta e relatórios ou outras consultas a leem muitas vezes. Guardá-la como conjunto de dados corre-a uma vez e mantém as suas linhas na tabela do armazém `dataset.q_` seguida do nome que escolher. O OpenLDR reconstrói-a quando o armazém ou a consulta muda. Precisa de **Gerir consultas guardadas**.

### 1. Abrir o menu da consulta

Em **Consultas personalizadas**, selecione os pontos ao lado da consulta guardada.

### 2. Escolher Guardar como conjunto de dados

Selecione **Guardar como conjunto de dados**. Quando a consulta não pode ser um conjunto de dados, a entrada fica cinzenta e diz porquê: tem parâmetros, não lê o armazém, vem incluída no OpenLDR, ou veio de um pacote de conteúdo ou do central.

### 3. Dar nome ao conjunto de dados

O **Nome** proposto vem do nome da consulta. Mude-o se quiser: letras minúsculas, algarismos e sublinhados simples, a começar por uma letra. Abra os pontos e selecione **Guardar**.

**Resultado esperado:** Uma mensagem dá o nome do conjunto de dados e o número de linhas. Aparece em **Conjuntos de dados**, e os seus **Detalhes** indicam a consulta de origem.

Uma consulta com parâmetros não pode ser um conjunto de dados. Retire o filtro de datas da consulta, guarde todo o resultado como conjunto de dados, e filtre o conjunto de dados nas consultas e relatórios que o leem.

Editar a consulta reconstrói o seu conjunto de dados. Uma edição que acrescenta um parâmetro, ou que muda a consulta para outro conector, é recusada enquanto a consulta tiver um conjunto de dados. Apagar a consulta apaga também o seu conjunto de dados. Se uma vista da base de dados ainda lê a tabela do conjunto de dados, a eliminação é recusada e ambos ficam até a vista desaparecer.

Num terminal, `openldr query dataset "<nome da consulta>" --name <nome>` faz o mesmo.

## Organizar conectores e conjuntos de dados em grupos

Use grupos quando a lista Conectores ou Conjuntos de dados ficar longa. Funcionam como os grupos de Consultas personalizadas, exceto que os itens se movem pelo menu e não por arrastar. Precisa de **Gerir consultas guardadas**.

### 1. Criar um grupo

Selecione os pontos ao lado de **Conectores** ou de **Conjuntos de dados** e depois **Novo grupo**. Introduza um nome e guarde. O grupo aparece nessa lista, vazio.

### 2. Mover um item para o grupo

Selecione os pontos ao lado de um conector ou de um conjunto de dados e depois **Mover para o grupo**. Escolha o grupo. **Novo grupo** cria um e move o item num só passo. **Sem grupo** tira o item do seu grupo.

### 3. Mudar o nome ou remover um grupo

Selecione os pontos ao lado do grupo. **Renomear grupo** mantém o que contém. **Eliminar grupo** remove o grupo e mantém o que continha, sem grupo.

**Resultado esperado:** a lista mostra cada grupo com um número e, abaixo, os itens sem grupo.

Um grupo só organiza a lista. Um conector ou um conjunto de dados funciona da mesma forma em qualquer grupo. Num terminal, `openldr query groups` faz o mesmo com `--kind connector` ou `--kind dataset`.

## Executar uma consulta guardada num telemóvel

O Explorador começa recolhido para dar mais espaço à área de trabalho. Um ecrã grande facilita a escrita de SQL.

### 1. Expandir o Explorador

Selecione Expandir explorador no topo da barra estreita.

![O Explorador começa recolhido num telemóvel.](query-guide-phone-expand.png)

### 2. Abrir a consulta guardada

Expanda Consultas personalizadas e o grupo e selecione o nome da consulta.

![Abra uma consulta guardada no grupo.](query-guide-phone-query.png)

### 3. Recolher o Explorador

Selecione Recolher explorador para alargar o editor.

![Recolha o Explorador para dar mais espaço ao editor.](query-guide-phone-collapse.png)

### 4. Introduzir os valores de execução

Selecione Executar e preencha o painel dos parâmetros. Use Ações de execução e Executar com estes valores como no computador.

![Executar abre a introdução dos parâmetros da consulta guardada.](query-guide-phone-run.png)

![Introduza os limites de datas no painel do telemóvel.](query-guide-phone-values.png)

## Remover um grupo e manter as consultas

Use esta tarefa quando a pasta deixar de ser útil. Remover um grupo mantém todas as consultas.

### 1. Abrir as ações do grupo

Use os pontos junto do nome do grupo.

![Abra as ações do grupo sem alterar a consulta.](query-guide-group-actions.png)

### 2. Escolher Eliminar grupo

Selecione Eliminar grupo.

![Eliminar grupo remove a pasta e mantém as consultas.](query-guide-group-delete.png)

### 3. Confirmar a remoção da pasta

Leia a confirmação de que as consultas ficam e selecione Eliminar grupo.

![A confirmação mantém explicitamente as consultas.](query-guide-group-delete-confirm.png)

**Resultado esperado:** a pasta desaparece e as consultas aparecem fora dela.

![A consulta fica fora do grupo removido.](query-guide-ungrouped.png)

## Remover uma consulta guardada sem uso

Confira as dependências dos relatórios antes de eliminar. Este exemplo remove uma definição descartável e mantém a consulta revista.

### 1. Abrir as ações da consulta

Use os pontos junto da consulta guardada sem uso.

![Abra as ações de uma consulta personalizada sem uso.](query-guide-delete-query-actions.png)

### 2. Escolher Eliminar consulta

Selecione Eliminar consulta. Isto remove a definição guardada, não as linhas do armazém.

![Eliminar consulta remove definitivamente esta definição guardada.](query-guide-delete-query.png)

### 3. Confirmar a remoção

Leia a confirmação e escolha Eliminar consulta apenas para a definição que pretende remover.

![Confirme apenas a consulta guardada que pretende remover.](query-guide-delete-query-confirm.png)

**Resultado esperado:** a definição guardada desaparece do Explorador.

## O que a página Consulta recusa

Uma consulta que não cumpra uma destas regras é recusada antes de chegar à base de dados.

- Num conector SQL Server, uma consulta que contenha uma palavra de instrução como `EXEC` é recusada. Uma palavra dentro de uma cadeia de texto, de um comentário ou de um nome entre parênteses retos não conta. A mensagem, em inglês, é `only read-only SELECT queries are allowed on SQL Server (statement words such as EXEC are refused; put a name that is such a word in [brackets])`. Quer dizer que no SQL Server só são permitidas consultas SELECT só de leitura, que as palavras de instrução como EXEC são recusadas, e que um nome que seja uma dessas palavras tem de ficar entre parênteses retos.
- No SQL Server, escreva entre parênteses retos uma coluna ou tabela cujo nome seja uma dessas palavras, como `[open]`.
- Escreva um parâmetro como `{{ param.from }}` sem aspas à volta. O OpenLDR põe o valor entre aspas. Um parâmetro entre aspas é recusado quando a consulta é executada, e a mensagem diz para retirar as aspas.
- Num conector MySQL ou MariaDB, um comentário com um número de versão, como `/*!50000 ... */`, é recusado.

## Escolher os tipos de parâmetros

`text` aceita um valor lido com `{{ param.variableId }}`. `select` pede um valor do SQL das opções. A primeira coluna devolvida fornece as escolhas. `daterange` fornece `{{ param.from }}` e `{{ param.to }}`.

Escolha um ID da variável único e não vazio por parâmetro. Os pontos da linha permitem subi-lo, descê-lo ou removê-lo. Remover um parâmetro ainda referido pelo SQL causa um erro de parâmetro não associado.

Um valor opcional vazio torna-se uma cadeia vazia. O SQL tem de a tratar explicitamente quando significa ausência de filtro. Obrigatório não cria uma predefinição. Um relatório usa parâmetros do modelo. Faça corresponder a chave à definição da consulta.

Uma consulta guardada com um parâmetro `daterange`, como `period`, também pode ser executada em Relatórios. Acrescente um parâmetro de modelo Intervalo de datas em Designer de relatórios. Relatórios fornece as datas escolhidas à consulta. As consultas existentes com parâmetros `text` chamados `from` e `to` continuam compatíveis.

## Remover ou reagrupar definições

A linha de uma consulta oferece Renomear, Mover para o grupo e Eliminar consulta. Sem grupo devolve a consulta à lista principal. Eliminar uma consulta exige confirmação e pode afetar relatórios que a referenciem.

Cada grupo tem Renomear grupo e Eliminar grupo. Eliminar um grupo mantém e retira as consultas. Arrastar uma consulta para um grupo também a move. No telemóvel, use Mover para o grupo para uma ação direta no menu.

Atualizar em Ações de transferência recarrega entradas do Explorador alteradas noutros locais, incluindo pela CLI ou importações de pacotes. A organização dos grupos pertence a esta instalação e não é enviada pela sincronização do central para o laboratório.

## Manter páginas de resultados consistentes

PostgreSQL e MySQL mostram um total contado. SQL Server pode mostrar total unknown e só ativa Próximo quando encontra outra linha. Alterar Linhas por página regressa à primeira página.

Para páginas estáveis, termine ORDER BY numa chave única. Por exemplo, `ORDER BY authored_at, id` desempata horas iguais quando id é único. As linhas podem mudar durante a navegação porque a ferramenta não mantém um instantâneo da base.

Um conector SQL Server sem Database pode mostrar bases acessíveis antes dos esquemas. Use nomes completos de base, esquema e tabela para SQL entre bases no mesmo servidor. Cada conector PostgreSQL lê uma base.

## Exportar ou importar pela CLI

Use `./openldr` na pasta instalada em Linux ou macOS, `.\openldr.ps1` em Windows, ou `pnpm openldr` numa cópia de desenvolvimento. Execute o comando na sua pasta `openldr_ce`. [Start here](/docs/start-here) explica o lançador e os caminhos.

```shell
./openldr query export --out data/queries.json --name "Request count by period"
./openldr query import data/queries.json
```

A exportação substitui um ficheiro de saída existente. A importação ignora nomes existentes por predefinição. Acrescente `--force` apenas para os substituir. `--force` exige **Gerir consultas guardadas**. O conteúdo específico de um sistema laboratorial pertence a ficheiros de pacotes geridos pelo operador.

## Ficheiro opcional de consulta para praticar

[Descarregar a exportação da consulta revista](https://openldr.online/docs-samples/user-guide/query/request-count-queries.json). Pede datas e conta pedidos do armazém. Não contém linhas de pacientes nem precisa de um lote de exemplo. Importe-o apenas se quiser uma referência após escrever a sua consulta.

Para um conjunto de dados de prática, siga o workflow opcional de contagem em [Relatórios agendados com workflows](/docs/report-pipeline). Uma instalação nova pode não ter conjuntos de dados.

## Resolução de problemas

**Não existem origens disponíveis.** Peça a um responsável para configurar um conector de base ativo ou criar o conjunto de dados necessário.

**Uma consulta falha.** Leia o erro que substitui o resultado. Corrija o SQL ou os valores e execute novamente. Resultados antigos não comprovam uma nova resposta com sucesso.

**É indicado um parâmetro não associado.** Faça corresponder cada parâmetro SQL a uma definição configurada. Os períodos usam from e to.

**Uma lista `select` está vazia.** Execute o SQL das opções num separador separado. Pode legitimamente não devolver linhas.

**Um nome já existe.** Escolha outro nome. O painel mantém o rascunho após recusar um nome duplicado.

**Uma alteração importada desaparece após reiniciar.** As definições integradas podem voltar a ser carregadas. Crie um nome personalizado separado para manter uma variante duradoura.

## Guias relacionados

[Editor de relatórios](/docs/report-designer) associa resultados de consultas a uma página. [Relatórios](/docs/reports) executa entradas da biblioteca. [Conectores](/docs/connectors) configura as origens de dados. Uma consulta guardada também pode ser executada na linha de comandos com `openldr query run`. A página CLI do site descreve-o.
