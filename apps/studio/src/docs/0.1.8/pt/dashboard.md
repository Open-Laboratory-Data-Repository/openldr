# Painéis

Um painel reúne gráficos, tabelas e totais numa página. Cada elemento é um widget.
Crie um painel para os dados do seu laboratório. Pode configurar os widgets antes de chegarem registos.
Os exercícios com dados de exemplo abaixo são opcionais.

## Criar um painel

Crie um painel vazio para a informação que pretende acompanhar. Acrescente os widgets depois.
Precisa das permissões para criar e editar painéis.

### 1. Abrir Painel

Selecione **Painel** perto do topo do menu principal à esquerda.

![Painel perto do topo do menu principal.](dashboard-create-open.png)

### 2. Abrir o menu do painel

Selecione o **menu de três pontos** à direita da barra de ferramentas, junto ao botão de atualização.

![O menu de três pontos junto ao botão de atualização.](dashboard-create-menu.png)

### 3. Escolher Novo painel

Selecione **Novo painel**, a primeira opção do menu aberto.

![Novo painel é a primeira opção do menu aberto.](dashboard-create-new.png)

**Resultado esperado:** abre um painel vazio no modo de edição. O nome começa por **Novo painel**.
Se esse nome já existir, o OpenLDR acrescenta um número. Pode agora acrescentar widgets.

![O novo painel está selecionado e a sua grelha de edição está vazia.](dashboard-create-result.png)

Selecione uma imagem para ampliar a mesma área em destaque. Estas capturas mostram a interface em inglês.


## Adicionar um widget

Adicione um widget para mostrar um gráfico, uma tabela ou um total. Escolha os registos do laboratório, o cálculo e o tipo de gráfico.


### 1. Abrir o editor de widgets

Um painel novo já está no modo de edição. Num painel existente, abra o menu de três pontos e selecione **Editar**.

![Editar no menu do painel.](dashboard-guide-bar-step-1-new-dashboard.png)
Abra o menu de três pontos do painel e selecione **Adicionar widget**.

![Adicionar widget no menu de edição.](dashboard-guide-bar-step-2-add-widget.png)




### 2. Dar um título ao widget

Escreva um título que descreva o resultado. Por exemplo, use `Orders by test` para comparar o número de pedidos por exame.

![O título no topo do editor de widgets.](dashboard-guide-bar-step-3-title.png)


### 3. Escolher os dados e o cálculo

Em **Dados**, escolha os registos a usar. Em **Resumir**, escolha o cálculo. **Count** conta registos. Os outros cálculos dependem dos dados escolhidos.

![Este exemplo usa Test Orders e Count. Escolha os dados e o cálculo para a sua pergunta.](dashboard-guide-bar-step-4-defaults.png)


### 4. Escolher um agrupamento, se necessário

Para comparar categorias, selecione **Agrupar por** e escolha um campo. Para um total único, deixe o widget sem agrupamento.

![Agrupar por fica entre Filtro e Desagregação.](dashboard-guide-bar-step-5-group-button.png)



![Os campos dependem de Dados. Test cria um grupo por nome de exame.](dashboard-guide-bar-step-5-group-menu.png)
Para uma data, use **Granularidade** para escolher um intervalo disponível.

![Um agrupamento por Authored com Granularidade definido como week.](dashboard-guide-widget-date-grain.png)




### 5. Escolher a apresentação

Abra o menu de três pontos do editor e selecione **Gráficos**.

![Gráficos abre a escolha da visualização.](dashboard-guide-bar-step-6-chart-menu.png)
Escolha **Número** para um total, **Barras** para comparar categorias ou **Linhas** para mudanças ao longo do tempo.

![A escolha Tipo de visualização.](dashboard-guide-bar-step-6-bar-picker.png)




### 6. Guardar o widget

Abra o menu de três pontos do editor e selecione **Guardar**.

![O editor fecha depois de guardar.](dashboard-guide-bar-step-7-save.png)


### 7. Verificar o resultado

Encontre o widget pelo título. Os widgets novos aparecem no fundo do painel. Confirme que os rótulos e os valores descrevem os dados escolhidos.

![Os registos escolhidos determinam os rótulos e os valores.](dashboard-guide-bar-result.png)


### 8. Terminar a edição

Abra o menu de três pontos do painel e selecione **Concluído**.

![Concluído guarda o painel e sai do modo de edição.](dashboard-guide-dashboard-done.png)

**Resultado esperado:** o widget mostra o título e a apresentação escolhidos. Os valores vêm dos dados selecionados. Repita a tarefa para adicionar widgets.


## Opcional: praticar com dados de exemplo

Estes exercícios opcionais usam registos fictícios e resultados conhecidos. Ignore-os se usa os seus próprios dados.


### Carregar os dados de exemplo

O ficheiro contém **60 pedidos fictícios** de setembro e outubro de 2026. Use uma instalação de teste vazia. Importar o ficheiro escreve registos nessa instalação. Se escolheu **Carregar dados de exemplo** no primeiro arranque ou em Definições → Verificações de instalação, estes 60 pedidos já estão carregados, e pode passar diretamente para o [Exemplo 1](#exemplo-1-criar-um-widget-de-pedidos-por-exame).

Para abrir um terminal e executar os comandos, consulte [Comece aqui](/docs/start-here#usar-a-linha-de-comandos) ou os [passos de desenvolvimento](/docs/start-here#exemplo-1-usar-a-cli-num-ambiente-de-desenvolvimento). Substitua a pasta de exemplo pela sua pasta real.


#### 1. Descarregar o ficheiro de exemplo

Linux / macOS:

```sh
cd ~/Downloads/openldr_ce
curl -fL https://raw.githubusercontent.com/Open-Laboratory-Data-Repository/openldr/main/apps/web/public/docs-samples/openldr-sample-lab-data.json -o data/openldr-sample-lab-data.json
```

Windows PowerShell:

```powershell
cd C:\openldr_ce
Invoke-WebRequest -Uri "https://raw.githubusercontent.com/Open-Laboratory-Data-Repository/openldr/main/apps/web/public/docs-samples/openldr-sample-lab-data.json" -OutFile data/openldr-sample-lab-data.json
```


#### 2. Importar os registos

Linux / macOS:

```sh
cd ~/Downloads/openldr_ce
./openldr ingest data/openldr-sample-lab-data.json
```

Windows PowerShell:

```powershell
cd C:\openldr_ce
.\openldr.ps1 ingest data/openldr-sample-lab-data.json
```

**Resultado esperado:** `batch <id>: done (226 resources)`. Espere alguns segundos até os registos aparecerem.


#### A partir de uma cópia do código-fonte

O ficheiro de exemplo já está incluído. Na sua cópia de teste em `~/Downloads/openldr_ce` ou `C:\openldr_ce`, execute o comando abaixo. Passa pela API em execução, por isso inicie-a e inicie sessão primeiro.

```sh
pnpm openldr ingest apps/web/public/docs-samples/openldr-sample-lab-data.json
```


### Exemplo 1: criar um widget de pedidos por exame

Depois de importar os registos, use um painel no modo de edição. Vai contar os pedidos por exame com os mesmos comandos descritos acima.


### 1. Adicionar um widget

Abra o menu de três pontos do painel e selecione **Adicionar widget**.

![Adicionar um widget](dashboard-guide-bar-step-2-add-widget.png)


### 2. Dar um nome ao widget

Escreva `Orders by test` no título no canto superior esquerdo.

![Dar um nome ao widget](dashboard-guide-bar-step-3-title.png)


### 3. Contar os pedidos

Mantenha **Test Orders** em **Dados** e **Count** em **Resumir**.

![Contar os pedidos](dashboard-guide-bar-step-4-defaults.png)


### 4. Agrupar por exame

Selecione **Agrupar por**, depois **Teste** na lista.

![Agrupar por exame](dashboard-guide-bar-step-5-group-button.png)



![Agrupar por exame](dashboard-guide-bar-step-5-group-menu.png)


### 5. Escolher barras

Abra o menu do editor e selecione **Gráficos**. Em **Tipo de visualização**, escolha **Barras**.

![Escolher barras](dashboard-guide-bar-step-6-chart-menu.png)



![Escolher barras](dashboard-guide-bar-step-6-bar-picker.png)


### 6. Guardar o widget

Abra o menu do editor e selecione **Guardar**.

![Guardar o widget](dashboard-guide-bar-step-7-save.png)


### 7. Verificar o gráfico

Encontre **Orders by test** no fundo do painel.

![Verificar o gráfico](dashboard-guide-bar-result.png)

**Resultado esperado com os dados de exemplo:** cinco barras. **Full blood count** é a mais alta, com **18 pedidos**.

![Orders by test](dashboard-new-widget.mp4)


### Exemplo 2: filtrar o painel de exemplo

Use **Lab Overview (Sample)** para contar os pedidos urgentes de carga viral VIH recebidos em outubro de 2026.

![Lab Overview (Sample)](dashboard-filters.mp4)


### 1. Abrir o painel

Selecione **Painel** no menu principal.

![Abrir o painel](dashboard-guide-filter-step-1-dashboard.png)


### 2. Escolher o painel de exemplo

Selecione **Lab Overview (Sample)** acima dos gráficos.

![Escolher o painel de exemplo](dashboard-guide-filter-step-2-selector.png)


### 3. Definir as datas de outubro

Abra **Período** e vá a outubro de 2026. Selecione **1**, depois **31**, e clique fora do calendário.

![Definir as datas de outubro](dashboard-guide-filter-step-3-calendar.png)



![Definir as datas de outubro](dashboard-guide-filter-step-3-selected.png)


### 4. Escolher o exame

Abra **Teste** e selecione **HIV viral load**.

![Escolher o exame](dashboard-guide-filter-step-4-test.png)


### 5. Escolher pedidos urgentes

Abra **Prioridade** e selecione **urgent**.

![Escolher pedidos urgentes](dashboard-guide-filter-step-5-priority.png)


### 6. Ler o resultado

Leia **Total Orders** e **Distinct Patients** por baixo dos filtros.

![Ler o resultado](dashboard-guide-filter-result.png)

**Resultado esperado com os dados de exemplo:** **Total Orders** e **Distinct Patients** mostram **1**. **Results Recorded** mostra **4**, porque ignora Priority. **Orders by Test** mantém todos os exames, porque ignora Test.


## Outras tarefas dos painéis

A referência seguinte descreve outros comandos do editor, a disposição, os filtros, SQL e a exportação.
### Quem pode fazer o quê

O que vê depende das permissões da sua função. Um administrador define-as em **Funções**. Os nomes das permissões aparecem em inglês.

| Permissão | O que permite |
| --- | --- |
| Ver painéis | Abrir **Painel**, ler widgets, usar filtros, atualizar, exportar. |
| Criar painéis | Usar **Novo painel** e **Importar**. |
| Editar painéis | Usar **Editar**, adicionar e alterar widgets e filtros, mover e redimensionar. |
| Eliminar painéis | Usar **Eliminar** no modo de edição. |

Sem **Ver painéis**, o Studio apresenta uma página de acesso negado e não carrega dados. A navegação, a documentação e a opção de terminar a sessão continuam a funcionar.

Duas definições também contam. São para administradores e estão descritas em [Limites e definições](#limites-e-definicoes):

- **SQL bruto no painel** decide se alguém pode escrever widgets SQL. Está desativada numa instalação nova.
- **Exposição de dados** decide que colunas extra o Construtor pode oferecer.

### Atualizar

Selecione **Atualizar**, o ícone com setas, para voltar a executar todos os widgets agora.

Um widget também se pode atualizar sozinho. Os widgets de exemplo atualizam-se a cada 5 minutos. Para o definir, abra o widget no editor e escreva um número de segundos em **Atualizar a cada (segundos)**, acima das opções do gráfico. O campo aparece antes de a consulta correr. Num telemóvel, está no separador **Estilo**.

Como a atualização funciona:

- O intervalo começa quando um pedido termina. Uma consulta lenta atrasa a próxima atualização. Nunca lança um segundo pedido por cima do primeiro.
- Um intervalo de 0 desativa a atualização automática.
- Mudar um filtro, ou sair da página, cancela o pedido no navegador. Uma resposta tardia nunca substitui uma mais recente.
- Cancelar no navegador nem sempre para a consulta na base de dados.

### Mudar o nome de um painel

Cada painel novo chama-se **Novo painel**, depois **Novo painel (2)**, e assim por diante. Para lhe dar um nome, abra o **Menu do painel**, escolha **Mudar o nome**, escreva o nome e escolha **Guardar** no menu **⋯** do painel lateral. **Mudar o nome** espera enquanto houver alterações por guardar. O painel de exemplo mantém o seu nome: o OpenLDR repõe-no quando o servidor reinicia.

### O editor de widgets

![O editor de widgets. 1 Título. 2 Dados. 3 Resumir. 4 Agrupar por. 5 Construtor ou SQL. 6 Menu do editor.](dashboard-builder.png)

1. **Título.** Aparece no cartão do widget.
2. **Dados.** O que contar: **Test Orders**, **Results**, **Reports**, **Specimens**, **Patients** ou **Facilities**.
3. **Resumir.** A medida. **Count** por predefinição. **Adicionar medida** junta outra, como **Distinct Patients** ou **Avg Value**. **Fórmula** divide uma medida por outra, por exemplo para mostrar uma percentagem.
4. **Agrupar por.** Divide a medida por um campo. Um campo de data pede também um **Granularidade**: dia, semana, mês, trimestre ou ano.
5. **Construtor** ou **SQL.** Passar para SQL mostra a consulta que o Builder escreveu. Só a pode editar com **SQL bruto no painel** ativada.
6. **Menu do editor.** **Tabelas** lista os campos. **Gráficos** escolhe a imagem. **Filtros** define as variáveis SQL. **Guardar** guarda. **Eliminar** remove um widget guardado.

A fila de botões por baixo de **Resumir** junta outras partes: **Filtro**, **Agrupar por**, **Desagregação**, **Ordenar**, **Juntar dados** e **Coluna personalizada**, por esta ordem. Cada parte tem um **×** para a retirar.

Em baixo à esquerda vê as linhas brutas. Em baixo à direita fica o estilo: que coluna é a categoria, qual é o valor, e a cor. Num telemóvel, estas zonas passam a quatro separadores: **Construir**, **Antevisão**, **Dados** e **Estilo**.

Para alterar um widget guardado, entre no modo de edição, abra o menu de três pontos do widget e selecione **Editar**.

### Tipos de gráfico

![A escolha do gráfico, aberta em Menu do editor, Gráficos.](dashboard-chart-types.png)

| Tipo | Para que serve | Opções de estilo |
| --- | --- | --- |
| Número | Um total | Coluna de valor, sufixo como `%` |
| Linhas | Uma mudança ao longo do tempo | Categoria, valor, cor |
| Barras | Comparar grupos | Categoria, valor, cor |
| Áreas | Volume ao longo do tempo | Categoria, valor, cor |
| Barras horizontais | Barras deitadas, para nomes longos | Categoria, valor, cor |
| Circular | Partes de um todo | Categoria, valor, raio interior. 0 desenha um gráfico circular, mais desenha um anel |
| Dispersão | Duas medidas uma contra a outra | Coluna X, coluna Y, cor |
| Funil | Passos que diminuem | Categoria, valor |
| Progresso | Progresso até uma meta | Coluna de valor, meta, cor, sufixo |
| Medidor | Um valor num mostrador | Coluna de valor, mín., máx., verde a partir de, âmbar a partir de, sufixo |
| Tabela | As próprias linhas | Nenhuma |
| Semáforo | Bom, atenção ou mau | Coluna de valor, verde a partir de, âmbar a partir de, sufixo |

**Desagregação** junta uma coluna `series`, por exemplo uma por prioridade. Os gráficos de barras, barras horizontais, linhas e áreas desenham uma série por valor, cada uma com a sua cor e uma legenda. Um gráfico circular ou um funil soma os valores e mostra um total por rótulo. **Tabela** mostra a coluna `series` tal como vem.

## Exemplo 3: pedidos por semana

Mostre quantos pedidos chegam em cada semana.

![Um gráfico de linhas dos pedidos por semana.](dashboard-trend.mp4)

1. Fique no modo de edição. Abra o menu de três pontos e selecione **Adicionar widget**.
2. Escreva o título `Orders per week`.
3. Selecione **Agrupar por** e escolha **Authored**. Authored é a data em que o pedido foi feito.
4. Em **Granularidade**, escolha **week**.
5. Abra o **Menu do editor**, selecione **Gráficos** e escolha **Linhas**.
6. Abra o **Menu do editor** e selecione **Guardar**.

**Resultado esperado:** uma linha com um ponto por semana, da semana de 30 de agosto à semana de 25 de outubro de 2026. A semana com mais pedidos é a de 4 de outubro.

O editor coloca cada widget novo no fundo da grelha. Desça a página para o encontrar.

## Exemplo 4: um número com uma condição

Conte os resultados marcados como altos.

![Um widget de número que conta os resultados altos.](dashboard-number.mp4)

1. Abra o menu de três pontos e selecione **Adicionar widget**.
2. Escreva o título `High results`.
3. Abra **Dados** e escolha **Results**.
4. Selecione **Filtro** e depois **Adicionar condição**.
5. Defina o campo como **Interpretation**. Deixe o operador em **eq**, que quer dizer igual. Escreva `H` como valor.
6. **Número** já é o tipo de gráfico. Abra o **Menu do editor** e selecione **Guardar**.

**Resultado esperado:** o widget mostra 22.

O exemplo usa os indicadores habituais: `H` alto, `L` baixo, `N` normal, `A` anormal. Para contar os altos e os baixos juntos, defina o operador como **in** e o valor como `H, L`. Isso dá 27.

Operadores de filtro: **eq** igual, **in** qualquer um de uma lista, **contains** contém um texto, **gte** maior ou igual, **lte** menor ou igual, **between** entre dois valores. **Adicionar grupo** aninha condições. **Tipo de correspondência** escolhe se todas as condições ou qualquer uma delas tem de se verificar.

## Mover e redimensionar widgets

![Arrastar um widget e alargar outro.](dashboard-layout.mp4)

No modo de edição, cada cartão mostra uma pega junto ao título.

- **Mover.** Arraste um cartão pelo título. Os outros afastam-se para dar espaço.
- **Redimensionar.** Arraste o canto inferior direito de um cartão.

As alterações ficam guardadas sozinhas cerca de um segundo e meio depois de parar. **Concluído**, no menu de três pontos, também guarda e sai do modo de edição.

![O menu do painel no modo de edição.](dashboard-menu-edit.png)

Num telemóvel, os cartões aparecem numa só coluna e não podem ser movidos nem redimensionados. Use um computador para organizar um painel.

## Filtros do painel

O painel de exemplo tem três filtros. O seu painel novo não tem nenhum. Junte um filtro de período.

![Adicionar um filtro Período.](dashboard-filter-add.mp4)

1. No modo de edição, abra o menu de três pontos e selecione **Editar filtros**. O painel **Filtros do painel** abre.
2. Abra **Ações do filtro**, os três pontos no topo do painel, e selecione **Adicionar filtro**.
3. Em **Identificador da variável**, escreva `period`.
4. Em **Rótulo**, escreva `Period`.
5. Em **Tipo**, escolha **Intervalo de datas**.
6. Abra **Ações do filtro** e selecione **Guardar**. Depois selecione **Concluído** no menu de três pontos.

![O painel de filtros. Os tokens a usar em SQL aparecem junto a cada filtro.](dashboard-filter-editor.png)

Tipos de filtro:

| Tipo | Escolhe | Tokens SQL |
| --- | --- | --- |
| Texto | Uma palavra de uma lista, ou escrita | `{{id}}` |
| Número | Um número | `{{id}}` |
| Data | Um dia | `{{id}}` |
| Intervalo de datas | Um primeiro e um último dia | `{{id_from}}` e `{{id_to}}` |

Um filtro de texto pode preencher a sua lista com **SQL das opções**. O filtro **Teste** do exemplo usa `SELECT DISTINCT panel_desc FROM lab_requests WHERE panel_desc IS NOT NULL ORDER BY panel_desc`. Qualquer filtro pode ter um **Valor predefinido**.

> **Um filtro só muda os widgets ligados a ele.** Um widget SQL fica ligado quando o seu SQL usa os tokens do filtro e as suas variáveis estão definidas em **Filtros**. Um widget do Builder liga-se no bloco **Filtros do painel** do Builder: escolha o campo que cada filtro restringe, por exemplo **Authored** para **Período**. Um filtro ligado substitui a condição do widget nesse mesmo campo. O exemplo seguinte mostra como ligar um filtro ao SQL.

## Exemplo 5: um widget escrito em SQL

Mostre os pedidos por unidade requisitante. O Construtor não consegue, porque **Test Orders** não tem campo de unidade. Escreva SQL.

### Ativar os widgets SQL

Um administrador faz isto uma vez.

![Definições, Geral, com o interruptor SQL bruto no painel.](dashboard-raw-sql-setting.png)

1. Abra **Definições** e depois **Geral**.
2. Ative **SQL bruto no painel**.

Na linha de comandos, execute `./openldr settings flags set dashboard.raw_sql true`. Os widgets SQL só leem dados. Consultam o armazém que esta instalação usa: PostgreSQL, MySQL ou SQL Server.

### Escrever o widget

![Escrever o widget SQL, executá-lo e escolher um gráfico Barras horizontais.](dashboard-sql.mp4)

1. Escolha **Novo painel** no seletor. Abra o menu de três pontos e selecione **Editar** e depois **Adicionar widget**.
2. Escreva o título `Orders by requesting site`.
3. Selecione **SQL**. Substitua o texto do editor por:

```sql
SELECT requester_display AS label, COUNT(*) AS value
FROM lab_requests
WHERE 1=1
[[AND substring(authored_at,1,10) >= {{period_from}}]]
[[AND substring(authored_at,1,10) <= {{period_to}}]]
GROUP BY requester_display
ORDER BY value DESC
```

4. Selecione **Executar consulta**, o botão de reprodução. As linhas mostram 23, 22 e 15.
5. Abra o **Menu do editor**, selecione **Gráficos** e escolha **Barras horizontais**.

Chame `label` à coluna de categoria e `value` à coluna de número. Os gráficos procuram primeiro esses nomes. O estilo pode apontá-los para outras colunas.

`{{period_from}}` é uma variável. `[[ ... ]]` torna uma linha opcional. Se a variável não tiver valor, a linha inteira desaparece. Sem os parênteses retos, uma variável vazia passa a `NULL` e a consulta não devolve nada.

### Ligar as variáveis ao filtro Período

![Abrir Filtros, definir o tipo como Intervalo de datas e ligá-lo a Período.](dashboard-sql-variables.mp4)

1. Abra o **Menu do editor** e selecione **Filtros**. O painel **Variáveis** lista `{{period_from}}` e `{{period_to}}`.
2. Defina **Tipo** como **Intervalo de datas**. As duas variáveis juntam-se numa só, chamada `period`.
3. Defina **Dashboard Filter** como **Period (period)**.
4. Feche o painel. Abra o **Menu do editor** e selecione **Guardar**. Depois selecione **Concluído** no menu de três pontos.

Só aparecem em **Dashboard Filter** os filtros do mesmo tipo. **Test Value** permite experimentar um valor no editor sem mexer no painel.

### Usar o filtro

![Escolher outubro de 2026 em Período. Só o widget SQL muda.](dashboard-filter-apply.mp4)

Selecione **Período** e escolha de 1 a 31 de outubro de 2026.

**Resultado esperado:** Orders by requesting site passa a 12, 11 e 9. Os widgets do Builder não mudam, porque nenhum está ligado a **Período**.

Uma etiqueta de variável vermelha por cima do SQL quer dizer que a variável não se resolve. Ou o seu tipo já não coincide com o filtro ligado, ou um intervalo de datas está escrito como `{{period}}` em vez de `{{period_from}}` e `{{period_to}}`. Abra **Filtros** no **Menu do editor** para ler a mensagem.

## Mostrar um conjunto de dados guardado

Coloque num painel um conjunto de dados guardado na página Consultas, sem escrever SQL. Funciona com **Dashboard raw SQL** desligado. Precisa do direito de executar consultas.

1. Abra o menu de três pontos e selecione **Editar** e depois **Adicionar widget**.
2. Escreva um título.
3. Selecione **Conjunto de dados**, ao lado de **Construtor** e **SQL** por baixo do editor.
4. Escolha o conjunto de dados em **Conjunto de dados**.
5. Escolha em **Coluna de rótulos** a coluna que dá nome a cada barra.
6. Escolha em **Coluna numérica 1** a coluna a desenhar. Para desenhar mais, selecione **Adicionar uma coluna numérica**.
7. Abra o **Menu do editor**, selecione **Gráficos** e escolha um gráfico. Depois selecione **Guardar**.

**Resultado esperado:** o widget mostra as linhas do conjunto de dados tal como estão, uma barra ou um ponto por linha.

O widget não volta a contar nem a somar as linhas, porque a maioria dos conjuntos de dados já são totais. Os filtros do painel, como **Período**, não o alteram: o conjunto de dados foi construído antes. Para mudar o que contém, reconstrua ou edite o conjunto de dados na página Consultas. **Conjunto de dados** não aparece se nenhum conjunto de dados construído tem uma coluna numérica, se não pode executar consultas, ou se o armazém não é PostgreSQL.

## Exportar, importar e copiar

O menu de três pontos tem **Exportar** e **Importar**, no modo de visualização e no de edição.

- **Exportar** transfere o painel como ficheiro JSON com o nome dele, por exemplo `Novo_painel.json`.
- **Importar** lê um ficheiro assim e junta-o como painel novo. Nunca substitui um painel. Se o nome já existir, junta um número. Um ficheiro sem `name` de texto e sem lista `widgets` é recusado. Um aviso no canto do ecrã diz que não é uma exportação de painel, para que outro ficheiro JSON nunca se torne um painel vazio.

Use-os para:

- **Copiar um painel** para outra instalação, ou guardar uma cópia de segurança.

Há exemplos para importar em [examples/dashboards](https://github.com/Open-Laboratory-Data-Repository/openldr/tree/v{{version}}/examples/dashboards).

Importar um painel com widgets SQL falha enquanto **SQL bruto no painel** estiver desativada, com a mensagem `raw SQL widgets are disabled`. Isto inclui uma cópia do painel de exemplo. Ative primeiro a definição. Depois da importação, pode desativá-la de novo. Os widgets SQL guardados continuam a executar. Só SQL novo ou alterado precisa dela ativada.

## Partilhar um painel com algumas funções

Faça isto quando só algumas funções devem ver um painel e os seus números, por exemplo o painel de um distrito.

1. Selecione o painel.
2. Abra o **menu do painel** e selecione **Partilhar**.
3. Em **Quem pode ver**, selecione **Adicionar uma função** e escolha uma função. Repita para cada função.
4. Abra o menu de pontos da linha **Funções** e selecione **Guardar**.

**Resultado esperado:** aparece **Partilha guardada**. Quem não tem nenhuma das funções listadas deixa de ver o painel. Uma lista vazia mostra **Todos com a permissão**.

Só o proprietário do painel ou um administrador vê **Partilhar**. Um painel criado antes da partilha não tem proprietário, por isso só um administrador o pode partilhar.

## O que vê um utilizador com limite de dados

Um administrador pode limitar uma pessoa a algumas unidades, distritos ou regiões em **Utilizadores**. Para essa pessoa, cada widget conta apenas pedidos enviados desses locais, ou analisados neles. Resultados e relatórios contam pelo seu pedido.

- Um widget escrito em SQL mostra **Não disponível com o seu limite de dados**. O SQL não pode ser limitado com segurança, por isso não é executado.
- Um widget de um conjunto de dados guardado mostra a mesma nota, e **Conjunto de dados** não é oferecido. Um conjunto de dados não pode ser reduzido às suas unidades.
- Em **Lab Overview (Sample)**, só **Order → Report Pipeline** e **Recent Orders** são SQL, por isso só esses dois mostram a nota.
- Um filtro cujas opções vêm do SQL não oferece opções. Escreva o valor.
- Pacientes, amostras e unidades não são oferecidos como dados, porque as suas linhas não indicam nenhuma unidade.
- Um pedido cuja unidade ainda não é conhecida não é contado. Um novo código de unidade conta depois de ser mapeado em **Unidades** e de as unidades dos relatórios mostrarem **Atual**.

## Eliminar um painel

1. Selecione o painel e entre no modo de edição.
2. Abra o menu de três pontos e selecione **Eliminar**.
3. Confirme com **Eliminar painel**.

![O pedido de confirmação.](dashboard-delete-confirm.png)

Eliminar não se pode desfazer. Exporte primeiro se o puder vir a querer de volta. Para terminar este guia, elimine **Novo painel**.

## Num telemóvel

Há quem use o Studio no telemóvel. Os painéis funcionam lá numa só coluna.

![O painel de exemplo num telemóvel.](dashboard-phone.png)

Num telemóvel pode ler widgets, usar filtros, atualizar e exportar. Mover e redimensionar precisam de um computador. O editor de widgets funciona num telemóvel, com os seus quatro separadores.

## Limites e definições

Quem só pode consultar painéis vê dados apenas através dos painéis partilhados consigo. Os seus widgets correm tal como foram guardados, com os filtros do painel. Escrever uma consulta própria exige a permissão de editar painéis.

Estas definições são para administradores. Ficam em **Definições**, **Geral**.

| Definição | Predefinição | O que faz |
| --- | --- | --- |
| SQL bruto no painel | Desativada | Permite escrever e executar widgets SQL. O SQL guardado, incluindo o do exemplo, executa mesmo com ela desativada. |
| Tempo limite de SQL do painel (ms) | 5000 | Para qualquer consulta de widget, Construtor ou SQL, que demore mais. |
| Limite de linhas de SQL do painel | 10000 | Os widgets SQL devolvem no máximo este número de linhas. Os widgets do Construtor falham se a consulta criar mais grupos. |

O limite conta os grupos da base antes de o painel agrupar datas, somar séries ou escolher os N primeiros. Pedir menos primeiros resultados não contorna o limite. Se um widget atingir o limite, mostra um erro, nunca um total parcial. Restrinja os filtros ou agrupe menos.

O PostgreSQL, o MySQL, o MariaDB e o SQL Server param todos o trabalho da base no tempo limite. O SQL Server também repõe cada ligação partilhada depois de uma consulta, para que os limites de linhas e bloqueios nunca afetem a seguinte.

**Exposição de dados**, também em Definições, decide que colunas extra do armazém o Construtor pode oferecer, por exemplo em **Juntar dados**. Veja [Exposição de dados](/docs/data-exposure).

## Resolução de problemas

**O widget mostra Sem dados ou um total zero.** Confirme que chegaram registos para os dados escolhidos. Pode guardar o widget antes de chegarem.

**Não encontro o meu widget novo.** Os widgets novos aparecem no fundo do painel. Desloque a página para baixo.

**Não encontro a ação de edição.** Confirme que a sua função permite editar painéis.

**Os meus totais são diferentes.** Os resultados pressupõem apenas os registos de exemplo. Outros dados mudam os totais.

- **Cada número é 0 e cada gráfico mostra Sem dados.** O armazém está vazio. [Carregue os dados de exemplo](#carregar-os-dados-de-exemplo), ou carregue os seus. Enquanto a instalação não tiver dados de laboratório, também pode carregar os dados de exemplo a partir do menu de três pontos em Definições → Verificações de instalação.
- **Não aparece nenhum painel.** Ainda não existe nenhum. A página vazia oferece **Novo painel** e **Importar**.
- **Editar não aparece no menu.** A sua função não tem **Editar painéis**.
- **O SQL não se pode editar, ou guardar mostra `raw SQL widgets are disabled`.** Ative **SQL bruto no painel**. Veja [Ativar os widgets SQL](#ativar-os-widgets-sql).
- **Um widget ignora a barra de filtros.** Não está ligado a esse filtro. Num widget do Builder, escolha um campo no bloco **Filtros do painel**. Um widget SQL só segue um filtro quando o seu SQL usa os tokens e as suas variáveis estão ligadas em **Filtros**.
- **Desagregação não muda nada no meu gráfico circular.** Um gráfico circular ou um funil soma os valores de Desagregação. Use um gráfico de barras para os ver lado a lado.
- **Um widget mostra um erro de tempo ou de linhas.** Atingiu o tempo limite ou o limite de linhas. Veja [Limites e definições](#limites-e-definicoes).
- **Um widget novo não está visível.** Os widgets novos vão para o fundo da grelha. Desça a página.

## Guias relacionados

- [Relatórios](/docs/reports)
- [Consultas personalizadas](/docs/query)
- [Fluxos de trabalho](/docs/workflows), que podem publicar conjuntos de dados lidos pelos painéis
- [Exposição de dados](/docs/data-exposure)
- [Definições](/docs/settings)
- A página CLI do site, para `openldr dashboards list`, `export` e `import` na linha de comandos
