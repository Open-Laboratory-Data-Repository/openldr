# Catálogo de testes

Mantenha uma lista partilhada de testes, escolha os oferecidos neste laboratório e ligue os códigos recebidos das origens. Um teste do catálogo e um campo de resultado são diferentes. Um teste pode produzir vários campos de resultado.

**Esta configuração é opcional.** O OpenLDR pode receber e processar dados laboratoriais antes de a configurar. Recomendamos configurá-la durante o uso. O formulário Lab order oferece os testes ativados neste laboratório.

Use os seus códigos de testes, nomes, amostras e ficheiros. As capturas usam exemplos fictícios. Não precisa de dados de exemplo da documentação. Os [ficheiros opcionais de prática](#pratica-opcional-com-dados-ficticios) estão no fim.

A leitura exige **Consultar a terminologia**. As alterações exigem **Gerir a terminologia**. Se o catálogo vier do central, este laboratório pode alterar a disponibilidade, as amostras e os nomes locais. Não pode alterar as definições partilhadas.

As capturas usam uma instalação que detém o catálogo. Os exemplos de campos também usam um pequeno dicionário fictício de resultados. Os números dos intervalos de referência servem apenas para documentação. Use intervalos e significados de códigos aprovados para os testes reais.

## Adicionar um teste ao catálogo

Use para um teste novo quando esta instalação detém o catálogo. Pesquise um teste existente antes de adicionar outro código.

### 1. Abrir Catálogo de exames

Selecione **Catálogo de exames** no menu principal à esquerda.

![Catálogo de exames está no menu principal à esquerda.](test-catalog-guide-open-page.png)

### 2. Abrir as ações de Testes

Selecione **Testes** e abra os pontos junto à pesquisa e aos controlos da tabela.

![Testes contém o catálogo disponível nesta instalação.](test-catalog-guide-tests-tab.png)

![Abra o menu de pontos da página Testes.](test-catalog-guide-page-actions-step-2.png)

### 3. Escolher Adicionar exame

Selecione **Adicionar exame**. Abre o painel do teste.

![Escolha Adicionar exame para introduzir um teste à mão.](test-catalog-guide-add-menu.png)

O painel lê-se de cima para baixo nesta ordem: **LOINC**, **Codificações adicionais**, **Informações básicas**, **Tipos de amostra**, **Parâmetros de resultado**, **Valores de referência** e **Este laboratório**. Informações básicas tem o código do teste, o nome, o nome curto, a categoria, os dois tempos de resposta e a verificação. Quando LOINC está carregado, escolha primeiro o código LOINC. Ele preenche os campos vazios abaixo. [Preencher um exame a partir do LOINC](#preencher-um-exame-a-partir-do-loinc) explica o que preenche. Os passos abaixo preenchem os mesmos campos à mão.

Use **Ir para uma secção** para abrir os valores de referência ou as definições do laboratório.

### 4. Introduzir o código do teste

Introduza o código da sua lista nacional de testes em **Código do teste**. É obrigatório. Guardar fica inativo enquanto estiver vazio. O exemplo fictício usa `EXAMPLE-ALPHA`.

O código do teste pode mudar mais tarde. Cada teste tem também um identificador interno que nunca muda. LOINC é um campo à parte. Liga o teste à norma internacional, e a sua pesquisa ajuda a preencher um teste novo.

![Introduza o código do teste da sua lista nacional. O exemplo usa EXAMPLE-ALPHA.](test-catalog-guide-test-code.png)

### 5. Introduzir o nome

Introduza o nome a apresentar. Um nome curto é opcional. O exemplo usa `Example panel Alpha` e `Example Alpha`.

![Introduza o nome do teste a apresentar.](test-catalog-guide-test-name.png)

![Um nome curto é opcional.](test-catalog-guide-test-short-name.png)

### 6. Escolher a categoria

Selecione a categoria adequada na lista configurada. As categorias vêm de Terminologia.

![Escolha uma categoria na lista configurada.](test-catalog-guide-category-option.png)

### 7. Escolher as amostras aceites

Marque os tipos de amostra aceites pelo teste. Use as escolhas configuradas para o teste real.

![Marque os tipos de amostra aceites pelo teste.](test-catalog-guide-specimen.png)

## Terminar e guardar o teste

Continue no painel aberto. Pode configurar este laboratório e os campos de resultado depois de guardar a definição partilhada.

### 1. Verificar o campo LOINC

O campo LOINC está no topo do painel. Introduza um código LOINC confirmado se o tiver, ou deixe vazio. Quando LOINC estiver carregado, pesquise e selecione um termo. Aqui não está carregado, pelo que apenas verifica o formato dos códigos introduzidos. Quando LOINC está carregado, escolher um código também preenche alguns campos vazios. [Preencher um exame a partir do LOINC](#preencher-um-exame-a-partir-do-loinc) explica o que preenche.

![LOINC é opcional. Sem o dicionário, a instalação verifica apenas o formato dos códigos introduzidos.](test-catalog-guide-loinc.png)

### 2. Abrir as ações do painel

Selecione os pontos no painel do teste, abaixo do título.

![O painel do teste tem o seu próprio menu de pontos.](test-catalog-guide-sheet-actions.png)

### 3. Escolher Guardar

Selecione **Guardar**. Os testes novos também usam Guardar.

![Guardar cria o teste. Pode configurar este laboratório depois.](test-catalog-guide-save-menu.png)

**Resultado esperado:** o painel fecha e o teste aparece em Testes. Começa Desativado neste laboratório, salvo se o ativou no painel.

![O teste aparece em Testes. Começa Desativado neste laboratório.](test-catalog-guide-created.png)

## Disponibilizar um teste neste laboratório

Ative os testes que este laboratório realiza. Isto altera a disponibilidade local usada pelo formulário Lab order.

### 1. Abrir as ações da linha do teste

Selecione os pontos à direita da linha do teste.

![Use os pontos da linha do teste para a disponibilidade local.](test-catalog-guide-row-actions.png)

### 2. Escolher Ativar neste laboratório

Selecione **Ativar neste laboratório**. A mesma ação passa a Desativar neste laboratório num teste ativado.

![Ativar neste laboratório disponibiliza o teste aqui.](test-catalog-guide-enable-menu.png)

**Resultado esperado:** Ativado aqui mostra On. Os testes importados não ficam ativados automaticamente.

![A coluna de disponibilidade local mostra agora On.](test-catalog-guide-enabled.png)

## Definir o nome e as amostras deste laboratório

Use definições locais quando este laboratório apresenta outro nome ou aceita menos amostras. Um laboratório que recebe o catálogo do central também pode alterar estas definições.

### 1. Escolher Editar

Abra os pontos da linha e selecione **Editar**. Também pode alterar aqui o código do teste. [Alterar o código de um teste](#alterar-o-codigo-de-um-teste) explica como.

![Editar abre o catálogo e as definições locais.](test-catalog-guide-edit-menu.png)

![Um teste guardado mantém o identificador interno. O código do teste e os outros campos podem ser corrigidos.](test-catalog-guide-fixed-code.png)

### 2. Verificar a disponibilidade local

Em **Este laboratório**, use **Ativado aqui** para escolher se este laboratório oferece o teste.

![As definições Este laboratório controlam se a instalação oferece o teste.](test-catalog-guide-local-enabled.png)

### 3. Verificar as amostras locais

Mantenha os tipos aceites neste laboratório. As escolhas locais podem restringir a lista do catálogo. Manter todas as amostras segue a lista do catálogo.

![Este laboratório pode restringir as amostras do catálogo.](test-catalog-guide-local-specimen.png)

### 4. Introduzir um nome local se necessário

Introduza o nome local no campo correspondente, ou deixe vazio para usar o nome do catálogo. O exemplo usa `Alpha at this lab`.

![Um nome local altera a apresentação do teste neste laboratório.](test-catalog-guide-local-name.png)

### 5. Guardar as definições locais

Abra os pontos do painel e selecione **Guardar**.

![Guardar guarda as definições locais com o teste existente.](test-catalog-guide-local-save.png)

**Resultado esperado:** as definições do laboratório ficam guardadas sem alterar o código do teste.

## Alterar o código de um teste

Faça-o quando a sua lista nacional der um código novo a um teste. O teste mantém o identificador interno, por isso os pedidos, as definições locais e as associações ficam com ele.

1. Abra os pontos da linha e selecione **Editar**.
2. Em **Informações básicas**, substitua o valor de **Código do teste**. O exemplo usa `EXAMPLE-ALPHA-2`.
3. Leia a linha por baixo. **Identificador interno** mostra o identificador, que não muda.
4. Abra os pontos do painel e selecione **Guardar**.

**Resultado esperado:** a tabela mostra o novo código do teste. O código anterior fica reservado para este teste. Os pedidos que chegaram com ele continuam a contar para este teste, e nenhum outro teste o pode usar.

Na CLI, execute `openldr test-catalog set EXAMPLE-ALPHA --test-code EXAMPLE-ALPHA-2`. O comando encontra um teste pelo código do teste ou pelo identificador interno.

## Encontrar e exportar testes

Pesquise antes de criar outro teste. Também pode exportar testes ativos do catálogo para revisão ou importação posterior.

### 1. Pesquisar por código ou nome

Use **Pesquisar código ou nome**. A pesquisa também encontra nomes curtos e locais. O exemplo encontra o teste pelo nome local.

![A pesquisa encontra um teste pelo nome do catálogo ou local.](test-catalog-guide-search.png)

### 2. Ler a linha correspondente

Verifique o código e o nome do catálogo antes de editar. O teste mantém o nome do catálogo mesmo quando o nome local corresponde à pesquisa.

![O teste correspondente continua visível pelo nome do catálogo.](test-catalog-guide-search-result.png)

### 3. Escolher Exportar CSV quando precisa de ficheiro

Limpe a pesquisa se já não precisar dela. Abra os pontos de Testes e selecione **Exportar CSV** para descarregar testes ativos. Um laboratório gerido pelo central também pode exportar.

![Exportar CSV descarrega testes ativos do catálogo num formato importável.](test-catalog-guide-export.png)

**Resultado esperado:** o navegador descarrega um CSV com as colunas aceites pelo assistente. A exportação contém testes ativos do catálogo, não apenas uma linha visível.

A coluna `id` tem o identificador interno de cada teste. A coluna `code` tem o código do teste. Mantenha a coluna `id` quando editar o ficheiro, para que uma importação possa alterar um código do teste e ainda encontrar o teste.

O ficheiro tem três colunas para o tempo de resposta e a verificação: `expected_tat_hours`, `critical_tat_hours` e `requires_verification`. A verificação escreve-se `yes` ou `no`. No assistente de importação, estas colunas são **Tempo de resposta esperado (horas)**, **Tempo de resposta crítico (horas)** e **Requer verificação (yes/no)**. Uma importação lê yes, no, true ou false. Uma célula de tempo que não seja um número faz recusar a sua linha.

## Escolher e associar o ficheiro de testes

Importe quando tiver uma lista CSV ou Excel .xlsx. Uma linha corresponde a um teste pelo identificador interno quando o ficheiro tem uma coluna **Identificador interno**, senão pelo código do teste. Uma linha com um código do teste novo e sem identificador acrescenta um teste. Um identificador que este catálogo não tem, por exemplo num ficheiro de outra instalação, dá lugar ao código do teste: a linha atualiza o teste com esse código, ou acrescenta um teste novo com identificador próprio. A revisão mostra uma nota para cada uma dessas linhas. A importação não retira testes ausentes do ficheiro nem altera definições locais.

### 1. Escolher Importar

Em Testes, abra os pontos da página e selecione **Importar**.

![Abra o menu de pontos da página Testes.](test-catalog-guide-page-actions-step-1.png)

![Importar abre o assistente de revisão do ficheiro.](test-catalog-guide-import-menu.png)

Há exemplos para importar em [examples/test-catalog](https://github.com/Open-Laboratory-Data-Repository/openldr/tree/v{{version}}/examples/test-catalog).

### 2. Escolher o ficheiro

Selecione a área de ficheiro e escolha o seu CSV ou XLSX. O assistente lê o ficheiro e abre **Passo 2 de 4: Colunas**.

![Escolha o seu CSV ou XLSX. Nada é escrito antes de Aplicar.](test-catalog-guide-import-file.png)

### 3. Verificar a coluna Nome

Verifique cada coluna sugerida. Nome é obrigatório. Corrija um campo pelo seletor junto ao nome.

![Verifique as associações sugeridas de colunas. Nome é obrigatório.](test-catalog-guide-import-columns.png)

### 4. Verificar colunas ausentes e vazias

**Não está no ficheiro** mantém um campo existente. Uma célula vazia numa coluna selecionada limpa esse campo. Associe uma coluna vazia apenas se for essa a intenção.

![Não está no ficheiro mantém o campo existente. Uma célula vazia numa coluna associada limpa-o.](test-catalog-guide-import-missing-column.png)

### 5. Continuar para Values

Abra os pontos do painel de importação e selecione **Seguinte**.

![Seguinte está nos pontos do painel de importação.](test-catalog-guide-import-next-actions.png)

![Seguinte verifica os valores de categoria e amostra.](test-catalog-guide-import-next.png)

## Resolver valores e rever a importação

Values lista textos de categoria ou amostra sem correspondência numa escolha configurada. Decida o significado de cada texto antes de aplicar o ficheiro.

### 1. Encontrar valores desconhecidos

Leia o texto e a contagem de linhas afetadas. Um valor deixado **Sem escolha** provoca a recusa da linha. Este exemplo tem uma categoria desconhecida.

![Um texto de categoria desconhecido exige uma decisão antes de importar a linha.](test-catalog-guide-import-unknown.png)

### 2. Escolher a categoria certa

Selecione uma categoria existente com o mesmo significado. Escolha **Adicionar como nova categoria** apenas se pretender uma nova categoria.

![Escolha uma categoria existente, ou Adicionar como nova categoria quando o significado é novo.](test-catalog-guide-import-new-category.png)

### 3. Verificar o código de uma nova categoria

Ao adicionar uma categoria, verifique ou altere o código gerado. Este exemplo adiciona uma categoria fictícia. Resolva também as amostras desconhecidas pelas respetivas escolhas.

![Verifique o código sugerido antes de adicionar a categoria.](test-catalog-guide-import-category-code.png)

### 4. Continuar para Review

Abra os pontos do painel e selecione **Seguinte**.

![Seguinte calcula as contagens de revisão com as suas decisões de valores.](test-catalog-guide-import-values-next.png)

### 5. Ler as contagens e os avisos

Verifique Novos, Alterados, Sem alteração e Recusados, as razões de recusa e Categorias a adicionar. Use Voltar nos pontos para corrigir as decisões do ficheiro.

![Leia as contagens de linhas novas, alteradas, inalteradas e recusadas e as categorias a adicionar.](test-catalog-guide-import-review.png)

### 6. Escolher Aplicar

Quando a revisão corresponde à intenção, abra os pontos do painel e selecione **Aplicar**. Nada é escrito antes desta ação.

![Aplicar escreve apenas depois de rever a importação.](test-catalog-guide-import-apply.png)

**Resultado esperado:** o painel fecha e os testes importados aparecem. Começam Desativado neste laboratório. Importar novamente o mesmo ficheiro indica linhas inalteradas, sem duplicados.

![Os testes importados aparecem em Testes e começam Desativado neste laboratório.](test-catalog-guide-import-result.png)

![O ficheiro igual é reconhecido como inalterado, sem criar testes duplicados.](test-catalog-guide-repeat-review.png)

## Escolher os campos de resultado de um teste

Faça esta tarefa quando as pessoas vão introduzir resultados por este teste. As escolhas vêm do dicionário instalado. Se faltarem, importe primeiro o dicionário do sistema. [Terminologia](/docs/terminology) explica as listas de códigos e [Começar aqui](/docs/start-here) explica a CLI. A prática opcional inclui um dicionário fictício.

### 1. Abrir o teste e escolher os campos de resultado

Escolha Editar no menu da linha do teste. Marque os campos produzidos pelo teste nos seus parâmetros de resultado.

![Editar abre o catálogo e as definições locais.](test-catalog-guide-edit-menu.png)

![Marque os campos produzidos pelo teste. As escolhas vêm do dicionário de resultados.](test-catalog-guide-parameter-choice.png)

### 2. Escolher cada tipo de resultado

Escolha o tipo de cada campo selecionado: **numérico**, **codificado**, **texto**, **sim/não**, **data** ou **várias respostas**. Um campo codificado e um campo de várias respostas também precisam do conjunto de valores configurado. O exemplo usa numérico.

Nos relatórios, um resultado sim/não lê-se `true` ou `false`, e um resultado de data lê-se como a data. Um resultado de várias respostas dá uma linha de resultado por cada resposta escolhida.

![Escolha Numeric, Coded ou Text para o campo de resultado.](test-catalog-guide-parameter-type.png)

### 3. Abrir as ações do campo numérico

Vá a **Valores de referência**, abaixo dos parâmetros de resultado. Cada campo numérico marcado tem aí o seu próprio título, com o seu próprio menu de pontos. Selecione os pontos junto ao campo que precisa de intervalo de referência. Sem nenhum campo numérico marcado, a secção di-lo.

![Os campos numéricos têm as suas próprias ações de intervalo.](test-catalog-guide-parameter-actions.png)

### 4. Escolher Adicionar intervalo

Selecione **Adicionar intervalo**. Aparece um formulário de intervalo de referência abaixo do título do campo.

![Adicionar intervalo cria um intervalo de referência para este campo.](test-catalog-guide-add-range.png)

## Definir o intervalo de referência e guardar

Use os limites aprovados para o teste, método e população. O intervalo e os números fictícios do exemplo não devem ser usados como intervalos clínicos.

### 1. Dar nome ao intervalo

Introduza um nome que identifique o intervalo. O exemplo usa `Example band only`.

![Dê nome ao intervalo. Este intervalo fictício serve apenas para documentação.](test-catalog-guide-range-name.png)

### 2. Introduzir os limites aprovados

Introduza os limites inferior e superior do teste real. Limites vazios ficam abertos. Os valores 1 e 10 da captura servem apenas para documentação.

![Use os limites aprovados para o método real. Estes números são fictícios.](test-catalog-guide-range-bounds.png)

### 3. Introduzir a unidade

Defina a unidade usada pelo intervalo. Use o mesmo significado e escala do resultado real. Um novo intervalo começa com a unidade do campo de resultado.

Escreva parte da unidade, por exemplo `mmol`, e escolha-a na lista UCUM. UCUM é a lista padrão de unidades. Se a sua unidade não estiver na lista, selecione **Usar "mmol/litre"** (a linha mostra o que escreveu) para a manter. O intervalo mostra então **Não é uma unidade UCUM**. A unidade fica guardada na mesma. Uma unidade guardada antes abre como estava e não é verificada de novo.

![Defina a unidade deste intervalo de referência.](test-catalog-guide-range-unit.png)

### 4. Verificar restrições de sexo e idade

Defina os limites de sexo ou idade aplicáveis. Um intervalo sem restrições não deve tê-los.

Preencha **Idade de** e **Idade até**, depois escolha **Idade em**: **Dias**, **Meses** ou **Anos**. Um intervalo sem unidade escolhida conta em anos. As duas idades estão dentro do intervalo. Um intervalo de 0 a 28 dias serve a um bebé no dia 28, não no dia 29. Um bebé nascido hoje tem 0 dias. A idade conta da data de nascimento até à data de hoje neste laboratório. Essa data vem de **Fuso horário** em [Laboratório](/docs/laboratory). Sem fuso horário, a data é em UTC.

Um intervalo sem nome mostra uma etiqueta feita dos seus limites. **Idade até** `28` em dias sozinha dá `até 28 dias`. **Idade de** `18` em anos sozinha dá `18 anos ou mais`.

![Os limites de sexo e idade restringem a aplicação do intervalo. Deixe abertos apenas num intervalo sem restrições.](test-catalog-guide-range-context.png)

### 5. Introduzir os limites críticos se o laboratório os usar

Escreva os limites aprovados em **Limite crítico inferior** e **Limite crítico superior**, abaixo de **Idade até**. Deixe-os vazios quando o exame não os tem. **Limite crítico inferior** tem de ser menor ou igual a **Limite inferior**, **Limite crítico superior** tem de ser maior ou igual a **Limite superior**, e **Limite crítico inferior** tem de ser menor que **Limite crítico superior**. Cada regra só é verificada quando os seus dois valores estão preenchidos.

### 6. Guardar o teste

Abra os pontos do painel do teste e selecione **Guardar**.

![Guardar guarda os campos de resultado e os intervalos selecionados.](test-catalog-guide-parameter-save.png)

**Resultado esperado:** os campos, os tipos de resultado e os intervalos selecionados ficam guardados com o teste.

## Definir os limites e a ordem de um campo

Use isto quando um campo pode ficar vazio, quando um valor tem de ficar dentro de limites, ou para mudar a ordem dos campos.

1. Abra o menu de pontos da linha do teste e selecione **Editar**.
2. Abra os pontos ao lado do tipo de um campo marcado, em **Parâmetros de resultado**.
3. Selecione **Obrigatório** para o desligar quando o campo pode ficar vazio. Um campo marcado é obrigatório até o desligar.
4. Selecione **Definições**. Abre o painel **Definições do campo**. Só os campos numérico, texto e data o têm.
5. Preencha os limites. Um campo numérico tem **Mínimo**, **Máximo** e **Casas decimais**. Um campo de texto tem **Comprimento mínimo** e **Comprimento máximo**. Um campo de data tem **Datas permitidas**: **Qualquer data**, **Só datas passadas** ou **Só datas futuras**.
6. Abra os pontos de **Definições do campo** e selecione **Aplicar**.
7. Selecione **Subir** ou **Descer** nos pontos de um campo para mudar o seu lugar.
8. Abra os pontos do painel do exame e selecione **Guardar**.

**Resultado esperado:** o painel mostra os campos marcados na ordem guardada, e depois os não marcados. **Valores de referência** segue a mesma ordem. Na bancada, um campo que não é obrigatório aparece como opcional, e os seus limites aparecem por baixo. A bancada mostra os limites e não recusa um valor fora deles. O plugin de laboratório recusa-o quando o resultado é introduzido.

## Limitar um intervalo por país, datas ou gravidez

Use isto quando um intervalo só vale num país, só durante um período, ou só na gravidez. Cada intervalo em **Valores de referência** tem estes campos abaixo de **Limite crítico superior**.

1. Abra o menu de pontos da linha do teste e selecione **Editar**.
2. Escolha o **País** do intervalo na lista de países, ou deixe **nenhum**.
3. Escolha as datas **Válido de** e **Válido até**, ou deixe-as vazias.
4. Escolha **Gravidez**: **grávida** ou **não grávida**. Deixe **qualquer** para um intervalo que não depende disso.
5. Escolha **Fonte** e **Âmbito** para registar de onde vem o intervalo.
6. Abra os pontos do painel do exame e selecione **Guardar**.

**Resultado esperado:** a bancada usa estes campos para escolher um intervalo.

- Um intervalo com país só serve quando corresponde ao país do laboratório. Defina-o em [Laboratório](/docs/laboratory). Quando o laboratório não tem país, o intervalo não é escolhido sozinho. Escolha-o na bancada.
- Um intervalo não serve antes da data **Válido de** nem depois da data **Válido até**. A bancada compara-as com a data do resultado, ou com hoje.
- Um intervalo de gravidez nunca é escolhido sozinho, porque o CE não regista se uma doente está grávida. Escolha-o na bancada.
- **Fonte** e **Âmbito** são só etiquetas. Não mudam o intervalo que serve.

## Definir o tempo de resposta e a verificação

Registe em quanto tempo os resultados deste exame devem voltar, e se uma segunda pessoa os verifica. O CE guarda-os com o exame. O plugin de laboratório ainda não os usa.

1. Abra os pontos da linha e selecione **Editar**.
2. Escreva em **Tempo de resposta esperado (horas)**, em **Informações básicas** depois da categoria, as horas da receção à libertação que o laboratório pretende. O exemplo usa `4`.
3. Escreva em **Tempo de resposta crítico (horas)** as horas após as quais o exame está atrasado, ou deixe vazio.
4. Deixe **Requer verificação** ligado quando uma segunda pessoa tem de verificar cada resultado. Desligue-o quando não for preciso.
5. Abra os pontos do painel do exame e selecione **Guardar**.

**Resultado esperado:** o exame guarda os dois tempos e o interruptor. Cada tempo tem de ser um número acima de 0. Um tempo vazio não tem meta. Um laboratório que recebe o catálogo do central vê estes valores como texto e não os pode alterar.

## Preencher um exame a partir do LOINC

Quando LOINC está carregado, escolher um código LOINC no painel do exame preenche parte do exame. Preenche apenas os campos ainda vazios. Nunca altera um campo que preencheu nem um parâmetro de resultado que marcou. Nada é escrito antes de guardar.

1. Abra o painel do exame com **Adicionar exame** ou **Editar**.
2. Escreva parte do nome ou do código em **LOINC**. Cada resultado mostra uma segunda linha com o nome curto, a classe e a unidade do LOINC. Escolha o termo.
3. Verifique **Nome** e **Nome curto**. Um nome vazio recebe o nome longo do LOINC. Um nome curto vazio recebe o nome curto do LOINC.
4. Leia abaixo de **Categoria**. Quando a categoria estava vazia e a classe LOINC corresponde a uma categoria aqui, é escolhida. Quando a categoria tem outro valor, um botão diz `Chemistry, sugerida`. Selecione-o para usar a categoria do LOINC. Quando a classe não corresponde a nenhuma categoria aqui, uma linha di-lo.
5. Leia **Tipos de amostra**. Quando a lista estava vazia e um só tipo de amostra corresponde claramente, fica marcado. Os outros tipos que correspondem mostram **sugerido** ao lado. Marque-os se o exame os aceitar.
6. Leia **Parâmetros de resultado**. Quando o exame ainda não tem campos de resultado, o campo de resultado do LOINC é adicionado e marcado. Um campo que ainda não está no dicionário de resultados mostra **Novo, guardado com o teste**.
7. Verifique cada parâmetro de resultado, depois abra os pontos do painel do exame e selecione **Guardar**.

**Resultado esperado:** Guardar cria primeiro cada campo novo marcado no dicionário de resultados, e depois guarda o exame. Um campo novo que desmarque antes de guardar nunca é criado. O campo recebe o nome do componente LOINC, por exemplo `Cholesterol` para 2093-3. Um código de quantidade torna-se um campo numérico com a unidade do LOINC. Um código ordinal com lista de respostas torna-se um campo codificado, com essa lista como conjunto de valores. Qualquer outro código torna-se um campo de texto. Um novo intervalo começa com a unidade do campo.

Escolha outro código, ou limpe o código, e o painel retira os campos de resultado que a última escolha e **Preencher a partir do painel** adicionaram. Os campos que marcou à mão ficam. Um nome, nome curto, categoria ou amostra que uma escolha preencheu fica até o alterar.

### Adicionar os campos do LOINC a um exame que já tem campos

Uma escolha não adiciona campo de resultado quando o exame já tem um. Use antes os pontos de **Parâmetros de resultado**.

1. Selecione **Usar o campo de resultado do LOINC** para marcar o campo do LOINC ao lado dos que já existem.
2. Para um código de painel, selecione **Preencher a partir do painel**. Marca um campo para cada exame do painel, pela ordem do LOINC.
3. Quando o exame já tem campos de resultado, Preencher a partir do painel pergunta primeiro. Escolha **Substituir** para os trocar pelos do painel, ou **Adicionar** para adicionar só os que faltam.
4. Abra os pontos do painel do exame e selecione **Guardar**.

**Resultado esperado:** ambos esperam por Guardar, como uma escolha. Um campo que já está no dicionário é reutilizado, por isso repetir qualquer um deles não adiciona nada de novo. Um exame do painel para o qual o LOINC não dá campo de resultado não é adicionado, e uma mensagem indica-o.

### Procurar no LOINC

Use isto quando sabe o tipo de exame mas não o nome nem o código.

1. Selecione os pontos ao lado de **LOINC** e escolha **Procurar no LOINC**.
2. Abra os ramos da árvore LOINC e escolha o código.

**Resultado esperado:** a árvore fecha. O código preenche o exame da mesma forma que uma escolha na pesquisa.

### Tipos de amostra e SNOMED

Uma instalação nova tem 16 tipos de amostra: Blood, Urine, CSF, Sputum, Plasma, Serum, Serum or plasma, Stool, Pleural fluid, Ascitic fluid, Saliva, Wound specimen, Throat swab, Nasal swab, Synovial fluid e Bone marrow. Cada um está ligado ao seu código SNOMED na tabela de correspondência local.

O LOINC liga muitos códigos a uma ou mais amostras SNOMED. Uma escolha LOINC sugere só um tipo de amostra ligado a esse mesmo código SNOMED. Um código mais largo ou mais estreito não conta. Por exemplo, o LOINC liga 2093-3 (Colesterol) à amostra de soro ou plasma, por isso a escolha sugere **Serum or plasma**. Não sugere **Serum** nem **Plasma**. Marque-os à mão se o seu laboratório os regista em separado.

Um código SNOMED a que nenhum tipo de amostra daqui está ligado aparece numa linha em **Tipos de amostra**. Por vezes o LOINC indica aí uma substância, como `Plasma (substance)`, e não uma amostra. Não precisa de associar um tipo a um código de substância.

Quando o LOINC não liga nenhuma amostra ao código, a escolha compara o sistema LOINC, como `Ser/Plas`, com os nomes dos tipos de amostra. Sugere cada tipo cujo nome corresponde, como Serum, Plasma e Serum or plasma.

Uma instalação atualizada a partir de uma versão anterior recebe os tipos e ligações em falta na atualização. A atualização só adiciona o que falta. Um tipo que retirou da lista continua retirado. Uma ligação SNOMED que alterou ou desligou fica como a deixou.

Abrir um exame guardado mostra as linhas LOINC mas não preenche nada. Só um código escolhido no painel preenche campos. Para que outro tipo de amostra seja encontrado, associe-o ao seu código SNOMED em [Terminologia](/docs/terminology).

Para adicionar o seu próprio tipo de amostra, trabalhe em [Terminologia](/docs/terminology), em **Sistema**. Primeiro adicione um termo no sistema de códigos **LOCAL**. Depois abra **Conjuntos de valores**, abra **Specimen Type**, adicione o mesmo código e guarde. O painel do exame só lista os tipos desse conjunto de valores. Por fim, associe o termo ao seu código SNOMED.

## Adicionar um campo de resultado a partir do exame

Use isto quando o exame precisa de um campo de resultado que ainda não está no dicionário de resultados. Um laboratório que recebe o dicionário do central não pode adicionar campos.

1. Abra o painel do exame com **Adicionar exame** ou **Editar**.
2. Abra os pontos ao lado de **Parâmetros de resultado** e selecione **Adicionar campo**.
3. Escreva o nome do campo em **Nome**. O exemplo usa `Haemoglobin A1c`.
4. Deixe **Código** vazio para criar um a partir do nome, por exemplo `HAEMOGLOBIN_A1C`, ou escreva o seu próprio código.
5. Escolha o **Tipo**. Para um número, escolha a **Unidade** no UCUM. Para um campo codificado, escolha o **Conjunto de valores**.
6. Abra os pontos de **Adicionar campo de resultado** e selecione **Guardar**.
7. Abra os pontos do painel do exame e selecione **Guardar**.

**Resultado esperado:** o novo campo fica marcado no exame com o tipo escolhido e aparece em **Campos de resultado**. Um código que já está no dicionário é recusado. Dê outro código, ou marque o campo que já existe.

## Adicionar outro código para o exame

Use isto quando outro sistema de códigos nomeia o mesmo exame, como um código nacional de procedimento. Só uma instalação que é dona do seu catálogo pode adicionar um.

1. Abra o painel do exame com **Adicionar exame** ou **Editar**.
2. Abra os pontos ao lado de **Codificações adicionais**, abaixo de **LOINC**, e selecione **Adicionar codificação**.
3. Escolha o **Sistema**. A lista mostra os sistemas de códigos carregados nesta instalação, exceto o LOINC. O exame tem o seu próprio campo LOINC.
4. Escreva parte do código ou do nome em **Código** e escolha-o.
5. Escolha a **Finalidade**: **Adicional**, **Indicação**, **Procedimento** ou **Categoria**.
6. Escreva uma **Nota** se precisar.
7. Abra os pontos de **Adicionar codificação** e selecione **Guardar**.
8. Abra os pontos do painel do exame e selecione **Guardar**.

**Resultado esperado:** a codificação aparece em **Codificações adicionais**, com o sistema, o código e a finalidade. Os seus pontos têm **Editar** e **Remover**. Um pedido deste exame leva primeiro o código LOINC, depois o código do teste, depois cada codificação adicional. A exportação CSV guarda-as na coluna `codings` como uma lista JSON, e a importação lê essa coluna de volta. O mesmo sistema e código duas vezes no mesmo exame é recusado.

## Ligar um código de teste recebido ao catálogo

Faça esta tarefa depois de chegarem os dados laboratoriais habituais. Se Observados estiver vazio, crie o catálogo e volte mais tarde. Ativar um teste localmente e associar um código recebido são ações separadas.

### 1. Abrir Observados

Selecione **Observados** no topo. Testes lista os códigos recebidos com pedidos.

![Observados lista códigos de testes e resultados recebidos das origens.](test-catalog-guide-observed-tab.png)

![Cada código da origem mostra a associação atual ao catálogo.](test-catalog-guide-observed-test-row.png)

### 2. Escolher Associar a um teste do catálogo

Abra os pontos da linha do código recebido e selecione **Associar a um teste do catálogo**.

![Abra os pontos da linha do código da origem.](test-catalog-guide-observed-row-actions.png)

![Associar a um teste do catálogo abre o seletor de destino.](test-catalog-guide-map-test-menu.png)

### 3. Abrir o seletor de destino

Selecione **Escolher um teste do catálogo**.

![Escolher um teste do catálogo é o seletor de destino.](test-catalog-guide-map-picker.png)

### 4. Pesquisar no catálogo

Em **Pesquisar no catálogo**, pesquise o teste que este código da origem realmente representa.

![Pesquise o teste do catálogo com o significado real deste código da origem.](test-catalog-guide-map-search.png)

### 5. Selecionar o teste certo

Escolha o teste correspondente. Verifique o código e o nome.

![Selecione o teste correspondente do catálogo.](test-catalog-guide-map-target.png)

### 6. Guardar a associação

Abra os pontos do painel de associação e selecione **Guardar**.

![O painel de associação tem o seu próprio menu de pontos.](test-catalog-guide-map-actions.png)

![Guardar guarda a associação usada pelos relatórios.](test-catalog-guide-map-save.png)

**Resultado esperado:** o código recebido mostra o seu Teste do catálogo. Os relatórios podem contar o código da origem através desta identidade do catálogo.

![O código da origem mostra agora o teste do catálogo.](test-catalog-guide-mapped-test.png)

## Fazer corresponder códigos de resultados ao dicionário

Os códigos de resultado identificam resultados individuais. São diferentes dos códigos de teste. A correspondência exata é útil quando a origem e o dicionário usam os mesmos códigos. As associações existentes e os códigos ambíguos ficam iguais.

### 1. Escolher Resultados em Observados

Selecione **Resultados** para ver códigos de resultado recebidos.

![Resultados muda Observados de códigos de teste para códigos de resultado.](test-catalog-guide-results-toggle.png)

![Os códigos de resultado são separados dos códigos de teste.](test-catalog-guide-result-code-row.png)

### 2. Escolher Associar códigos iguais

Abra os pontos de Observados e selecione **Associar códigos iguais**.

![Abra os pontos de Observados para associar códigos de resultado.](test-catalog-guide-observed-actions.png)

![Associar códigos iguais verifica correspondências exatas com o dicionário de resultados.](test-catalog-guide-match-menu.png)

### 3. Escolher o sistema laboratorial

Escolha o sistema de origem cujos códigos pretende comparar. Se só existir um, fica selecionado automaticamente.

![Escolha o sistema laboratorial cujos códigos de resultado pretende comparar.](test-catalog-guide-match-system.png)

### 4. Ler as correspondências propostas

Verifique cada código, nome de destino e contagem de resultados. Nomes iguais não substituem a verificação do significado real dos códigos.

![Leia as correspondências exatas propostas antes de aplicar.](test-catalog-guide-match-preview.png)

### 5. Abrir Ações dos códigos iguais

Selecione os pontos no painel de correspondências.

![Abra Ações dos códigos iguais depois de verificar a lista.](test-catalog-guide-match-actions.png)

### 6. Aplicar as correspondências

Selecione **Associar estes códigos**. Para códigos diferentes, use Associar a um campo de resultado na linha do código recebido.

![Associar estes códigos aplica as correspondências propostas.](test-catalog-guide-match-apply.png)

**Resultado esperado:** o código associado indica o seu Campo de resultado. Se a página indicar uma cópia do armazém desatualizada, os pontos oferecem Reconstruir a cópia do armazém.

![O código de resultado recebido indica agora o campo de resultado.](test-catalog-guide-matched-result.png)

![Reconstruir a cópia do armazém repete a publicação das associações quando a página indica uma cópia desatualizada.](test-catalog-guide-rebuild-menu.png)

## Ligar um campo de resultado a LOINC

Use um código confirmado para o significado do campo real. O exemplo fictício apenas demonstra o editor. A entrada LOINC ilustrativa não recomenda um código para o seu campo. Um laboratório que recebe o dicionário do central não pode alterar estas ligações.

### 1. Abrir Campos de resultado

Selecione **Campos de resultado**. Encontre o código do dicionário e verifique o papel e as unidades.

![Campos de resultado lista campos do dicionário de resultados instalado.](test-catalog-guide-result-fields-tab.png)

![Campos de resultado mostra o código, o papel, as unidades e a ligação LOINC do dicionário.](test-catalog-guide-result-field-row.png)

### 2. Escolher Ligar LOINC

Abra os pontos da linha do campo e selecione **Ligar LOINC**.

![Abra os pontos da linha do campo de resultado.](test-catalog-guide-result-field-actions.png)

![Ligar LOINC abre o editor da ligação do campo.](test-catalog-guide-loinc-link-menu.png)

### 3. Introduzir ou selecionar o LOINC confirmado

Com LOINC carregado, pesquise e selecione. Caso contrário, introduza o código confirmado. Esta instalação verifica apenas o formato do código introduzido. Não prova o significado clínico.

![Introduza o LOINC confirmado do campo real. Sem LOINC carregado, apenas verifica o formato do código introduzido.](test-catalog-guide-loinc-input.png)

### 4. Guardar a ligação

Abra os pontos da ligação LOINC e selecione **Guardar**.

![Use os pontos da ligação LOINC para guardar.](test-catalog-guide-loinc-actions.png)

![Guardar guarda a ligação. Verifique o significado na sua terminologia antes de usar.](test-catalog-guide-loinc-save.png)

**Resultado esperado:** a linha do campo mostra o código LOINC. Exportar CSV no menu Campos de resultado descarrega as ligações.

![A linha do campo mostra agora o código LOINC guardado.](test-catalog-guide-loinc-result.png)

![Exportar CSV descarrega as ligações do dicionário para revisão ou edição.](test-catalog-guide-result-export.png)

## Usar Catálogo de exames num telemóvel

Os mesmos separadores e ações continuam disponíveis no telemóvel. As tabelas largas podem deslocar-se horizontalmente.

### 1. Escolher o separador

Use Testes, Campos de resultado ou Observados no topo da página.

![Testes, Campos de resultado e Observados continuam no topo no telemóvel.](test-catalog-guide-phone-tests.png)

### 2. Abrir as ações relevantes

Em Testes, os pontos da página ficam junto à pesquisa e aos controlos da tabela. Cada linha mantém o seu menu.

![Os pontos de Testes ficam junto à pesquisa e aos controlos da tabela.](test-catalog-guide-phone-actions.png)

### 3. Escolher códigos de resultado recebidos

Em Observados, escolha Resultados para códigos de resultado recebidos em vez de códigos de teste.

![Use Resultados para trabalhar com códigos de resultado recebidos no telemóvel.](test-catalog-guide-phone-results.png)

## Prática opcional com dados fictícios

Cada tarefa anterior pode usar os seus dados. Use estes ficheiros apenas numa instalação de teste. Um teste pode ser retirado, mas não eliminado. Não importe testes fictícios para um catálogo em uso real.

- [Descarregar um CSV com dois testes](https://openldr.online/docs-samples/user-guide/test-catalog/example-tests.csv) para a tarefa de importação.
- [Descarregar um dicionário de resultados com um campo](https://openldr.online/docs-samples/user-guide/test-catalog/example-result-fields.json) para as tarefas de campos de resultado.
- [Descarregar quatro recursos laboratoriais fictícios](https://openldr.online/docs-samples/user-guide/test-catalog/example-lab-data.json) para preencher Observados.

Para seguir as imagens exatamente, adicione primeiro EXAMPLE-ALPHA à mão. O CSV sozinho cria Beta e Gamma. Use os seus nomes correspondentes se não usar os ficheiros de prática.

Para o dicionário e o lote opcionais, siga primeiro [Começar aqui](/docs/start-here). Coloque os ficheiros descarregados na pasta `data` da instalação. Exemplo numa cópia de desenvolvimento:

```shell
cd ~/Downloads/openldr_ce
pnpm openldr terminology import resource data/example-result-fields.json
pnpm openldr ingest data/example-lab-data.json
```

Numa instalação Linux ou macOS, use `./openldr` em vez de `pnpm openldr`. No Windows, use `.\openldr.ps1` na pasta da instalação, como `C:\openldr_ce`. Substitua a pasta de exemplo pela real. Começar aqui mostra os passos de cada plataforma.

## Antes de usar as sugestões LOINC

As sugestões LOINC, **Procurar no LOINC**, **Usar o campo de resultado do LOINC** e **Preencher a partir do painel** precisam do LOINC carregado nesta instalação, com a sua ontologia construída. Sem eles, o painel do exame não mostra linhas LOINC nem ações LOINC. **Adicionar campo** continua a funcionar. Um administrador carrega o LOINC a partir do CLI, de uma pasta com a versão LOINC descompactada:

```shell
./openldr terminology import loinc data/loinc --accept-license
./openldr terminology ontology build cs-url-LOINC data/loinc
```

No Windows, use `.\openldr.ps1` em vez de `./openldr`. Uma instalação que carregou o LOINC antes de existirem as sugestões LOINC tem de importar o LOINC de novo. Até lá, o LOINC não sugere nenhuma unidade. Uma instalação que carregou o LOINC antes de existirem os nomes curtos também tem de o importar de novo para os obter. Execute o mesmo comando `terminology import loinc`. Até lá, uma escolha deixa **Nome curto** vazio e a pesquisa não mostra nome curto. A página CLI do site lista os comandos das sugestões LOINC e dos campos de resultado.

## Antes de alterar dados partilhados do catálogo

Um catálogo recebido do central tem definições partilhadas de leitura. A disponibilidade, as escolhas de amostras e os nomes locais continuam a ser definições deste laboratório.

A importação aceita até 5 000 linhas e 5 MB. A importação Excel lê a primeira folha. Os testes correspondem pelo identificador interno, senão pelo código do teste. Um identificador de outra instalação dá lugar ao código do teste. Um ficheiro não retira testes ausentes nem altera definições locais.

Retirar um teste oculta-o da lista ativa predefinida. Pode ser restaurado. Os testes do catálogo não podem ser eliminados. Use o filtro Estado para encontrar testes retirados.

## Resolução de problemas

**Adicionar exame ou Importar não aparece.** Verifique se o catálogo vem do central e se a conta pode gerir terminologia. Leia a mensagem de propriedade acima da tabela.

**Falta um teste novo em Lab order.** Verifique Ativado aqui. Criar ou importar um teste não o ativa automaticamente.

**A importação recusa linhas.** Leia a razão de cada linha em Review. Volte a Values para categorias ou amostras sem escolha. Verifique Nome e o código do teste. Cada linha precisa de um código do teste.

**Guardar diz que um código do teste já está em uso.** Outro teste tem esse código, ou já o teve. Um código do teste anterior fica reservado para o seu teste, para que os pedidos que o trazem continuem a contar. Escolha outro código.

**Não aparecem parâmetros de resultado.** A instalação não tem campos utilizáveis no dicionário. Carregue primeiro o dicionário do sistema. O dicionário de prática é apenas um exemplo.

**Um código continua sem associação.** Verifique se selecionou Testes ou Resultados. Associar um nível não associa o outro.

**Guardar recusa um limite crítico.** A mensagem, em inglês, indica o campo e o intervalo, por exemplo `HGB range 1: the critical low limit must be at or below the low limit.` Corrija o limite e guarde de novo.

**Não aparece nenhuma linha LOINC abaixo de um campo.** O LOINC ou a sua ontologia não está carregado nesta instalação. Veja [Antes de usar as sugestões LOINC](#antes-de-usar-as-sugestoes-loinc).

**O LOINC não sugere nenhuma unidade.** Esta instalação carregou o LOINC antes de existirem as sugestões LOINC. Importe o LOINC de novo.

**Uma escolha LOINC deixa Nome curto vazio.** Esta instalação carregou o LOINC antes de serem lidos os nomes curtos. Importe o LOINC de novo com `terminology import loinc`. Veja [Antes de usar as sugestões LOINC](#antes-de-usar-as-sugestoes-loinc).

**Uma escolha não adiciona campo de resultado.** O exame já tinha um campo de resultado, ou o código é um painel. Use **Usar o campo de resultado do LOINC** ou **Preencher a partir do painel** nos pontos de Parâmetros de resultado.

**Um intervalo mostra Não é uma unidade UCUM.** A unidade que manteve não está na lista UCUM. Fica guardada como foi escrita. Escolha a mesma unidade na lista, se existir.

**Um intervalo com país nunca é escolhido.** Defina o país do laboratório em [Laboratório](/docs/laboratory). Tem de ser o mesmo país do intervalo.

**Definições não aparece nos pontos de um campo.** Só os campos numérico, texto e data têm definições. **Obrigatório** e as opções de mover estão lá para todos os campos.

**A página indica uma cópia do armazém desatualizada.** Abra as ações de Observados e escolha Reconstruir a cópia do armazém. A página indica falha se não conseguir reconstruir.

## Guias relacionados

[Terminologia](/docs/terminology) explica as listas de códigos configuradas. [Unidades](/docs/facilities) explica códigos de unidades. [Começar aqui](/docs/start-here) explica a CLI instalada e de desenvolvimento. [Configuração do laboratório](/docs/lab-setup) explica os limites críticos e o módulo de laboratório. Um teste também se adiciona na linha de comandos com `openldr test-catalog add`, e o nome local e as amostras deste laboratório definem-se com `openldr test-catalog lab`. A página CLI do site descreve-os.
