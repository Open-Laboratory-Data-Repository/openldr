# Atividade

Atividade permite verificar se um envio recente chegou e o que OpenLDR registou depois. Um envio é um lote de dados, como um pedido webhook ou um lote de ingestão pela CLI.

Use os seus envios recentes. Não são necessários dados de exemplo. As capturas seguem o paciente fictício enviado na instalação de teste de Fluxos de trabalho. Uma instalação vazia pode não ter envios recentes.

Precisa de **Ver atividade**. Esta página lê os eventos registados. Não altera, repete ou elimina os dados. [Auditoria](/docs/audit) regista alterações de utilizadores e administrativas.

## Acompanhar um envio

Use esta tarefa quando um remetente pergunta se os dados chegaram. Tenha à mão o identificador da resposta ou a hora de envio.

### 1. Abrir Atividade

Selecione **Atividade** no menu principal.

![Abrir Atividade para acompanhar envios recentes.](activity-guide-open-page.png)

### 2. Encontrar o envio

Introduza o identificador em **Search payloads...**. A pesquisa também encontra origem, estado ou etapa na lista carregada.

![Pesquisar o identificador do envio para encontrar este pedido.](activity-guide-search.png)

### 3. Verificar a linha correspondente

Confirme a origem e a hora de início. Leia a etapa e o estado atuais. O exemplo chegou a Persistida e Concluída.

![Confirmar a origem, a hora de início, a etapa e o estado atuais.](activity-guide-matching-row.png)

### 4. Abrir o ciclo de vida

Selecione a linha para abrir **Ciclo de vida da carga**.

![Selecionar a linha para inspecionar o ciclo de vida registado.](activity-guide-open-row.png)

### 5. Guardar o identificador

Copie o identificador por baixo do título do painel ao comunicar um problema.

![Guardar o identificador ao pedir ajuda a um administrador.](activity-guide-payload-id.png)

### 6. Ler Recebida

Leia a data e hora de chegada, os detalhes da origem e o identificador da execução associada. Use esse identificador no histórico de Fluxos de trabalho.

![Recebida regista a chegada e o identificador da execução do workflow.](activity-guide-received.png)

### 7. Ler Persistida

Leia o evento de armazenamento e as contagens de recursos. O exemplo guardou um Patient. Outros workflows podem registar etapas diferentes.

![Persistida regista a contagem de recursos guardados.](activity-guide-persisted.png)

### 8. Regressar à lista

Selecione **Fechar** no canto superior direito.

![Fechar o painel do ciclo de vida para regressar à lista.](activity-guide-close.png)

**Resultado esperado:** identifica o envio e as etapas que foram registadas para ele.

## Obter o último estado registado

Use Atualizar após chegarem novos dados. Feche e reabra o painel para obter os detalhes atuais.

### 1. Abrir Ações da atividade

Selecione os pontos com o nome **Ações da atividade**.

![Ações da atividade contém Atualizar.](activity-guide-actions.png)

### 2. Escolher Atualizar

Selecione **Atualizar**. Reabra a linha para obter os detalhes atualizados do ciclo de vida.

![Atualizar volta a obter a lista recente.](activity-guide-refresh.png)

**Resultado esperado:** a lista de envios recentes volta a carregar.

## Mostrar os envios concluídos

Use filtros Status para rever um resultado específico. Os filtros aplicam-se aos envios recentes carregados.

### 1. Abrir Filtrar

Selecione **Filtrar**.

![Filtrar reduz os envios recentes carregados.](activity-guide-filter.png)

### 2. Adicionar uma regra

Selecione **Adicionar filtro**.

![Adicionar filtro cria uma regra.](activity-guide-add-filter.png)

### 3. Escolher Status

Abra o seletor de coluna e escolha **Status**. Mantenha **Igual a**.

![Escolher Status como coluna e manter Igual a.](activity-guide-status-rule.png)

### 4. Escolher Concluída

Abra o seletor de valor e escolha **Concluída**. Escolha outro estado para investigar esse resultado.

![Escolher Concluída para inspecionar envios guardados sem execução de workflow falhada.](activity-guide-complete-value.png)

### 5. Aplicar a regra

Selecione **Aplicar**. A regra aparece acima da tabela.

![Aplicar atualiza as linhas visíveis.](activity-guide-apply-filter.png)

**Resultado esperado:** as linhas visíveis correspondem à regra Status.

![O filtro Status aplicado aparece acima das linhas correspondentes.](activity-guide-filtered.png)

## Mostrar os inícios mais recentes primeiro

Ordene por hora quando a ordem de chegada importa. A ordenação altera apenas a lista carregada.

### 1. Adicionar uma ordenação

Selecione **Ordenar** e depois **Adicionar ordenação**.

![Adicionar ordenação cria uma regra de ordenação.](activity-guide-add-sort.png)

### 2. Escolher Iniciada

Selecione **Iniciada** nas colunas disponíveis.

![Escolher Iniciada para ordenar pela hora de chegada.](activity-guide-sort-started.png)

### 3. Escolher a ordem descendente

Selecione **Cresc.** uma vez para mudar para **Decresc.**.

![Mudar Cresc. para Decresc. para mostrar os inícios mais recentes primeiro.](activity-guide-sort-direction.png)

### 4. Aplicar a ordenação

Selecione **Aplicar**. Os inícios mais recentes aparecem primeiro.

![Aplicar guarda a ordenação escolhida para as linhas carregadas.](activity-guide-apply-sort.png)

## Escolher as colunas visíveis

Use esta tarefa quando a tabela é mais larga do que a informação necessária.

### 1. Abrir Colunas

Selecione **Colunas**.

![Colunas controla as colunas visíveis da tabela.](activity-guide-columns.png)

### 2. Escolher os campos

Use as caixas das colunas para mostrar ou ocultar campos. Mantenha Carga visível para identificar as linhas. Feche o menu no fim.

![Manter os campos necessários para a revisão.](activity-guide-column-options.png)

### 3. Usar as páginas da tabela

Use o tamanho da página e as setas por baixo da tabela quando a lista carregada ocupa várias páginas.

![Usar o tamanho da página e as setas quando existem várias páginas.](activity-guide-pagination.png)

## Ler um envio num telemóvel

Pesquise primeiro para reduzir a tabela. Desloque horizontalmente para ler as colunas mais à direita.

### 1. Pesquisar envios recentes

Use o campo de pesquisa no topo de Atividade.

![Pesquisar envios recentes no telemóvel.](activity-guide-phone-search.png)

### 2. Abrir o envio

Selecione o identificador na linha.

![Selecionar o identificador para abrir o ciclo de vida.](activity-guide-phone-open.png)

### 3. Ler o ciclo de vida

Desloque o painel para ler as etapas registadas e as contagens de recursos.

![Ler cada etapa registada no painel do telemóvel.](activity-guide-phone-detail.png)

## Ler etapas e estados

A barra destaca as etapas até à última registada. Leia o ciclo de vida para ver que eventos existem. A ausência de Validada não prova que todas as verificações anteriores falharam.

Um envio registado não prova que o destinatário aceitou ou leu os dados. Bloqueada não prova que o processamento parou. Consulte History e os resultados dos nós do workflow.

| Etapa | Significado |
| --- | --- |
| Recebida | Um lote de ingestão ou workflow registou a chegada. |
| Validada | Um workflow registou uma verificação aprovada. |
| Persistida | Um evento de armazenamento registou recursos guardados. |
| Enviada | Uma etapa registou o envio para outro sistema. |

| Estado | Significado |
| --- | --- |
| Concluída | Os dados chegaram ao armazenamento sem execução de workflow falhada registada. |
| Falhou | Uma execução de workflow ou lote de ingestão associado falhou. |
| Bloqueada | Os eventos registados não estabelecem conclusão nem falha. |
| Em curso | Uma importação ou lote CLI continua ativo. |
| Parada | Uma importação ou lote CLI foi parado. |

## Acompanhar uma cópia da origem

Uma cópia de uma base de dados de origem aparece em Atividade como uma linha cuja origem começa por `copy:`. Abra-a para ler a linha **Persistida**. Enquanto a cópia não termina, a linha dá as linhas copiadas e depois a parte das chaves da origem já lida, por exemplo `45% of 2342719 keys`. Enquanto corre, acrescenta o tempo restante, por exemplo `about 31 min left`.

O OpenLDR conta as chaves da origem quando uma cópia começa ou continua. O tempo restante é o número de chaves ainda por ler, à velocidade média desde esse momento. Aparece depois de um minuto de leitura. Muda quando a origem fica mais ocupada, e um reinício recomeça a média. Sem contagem, a linha dá só as linhas.

## Verificar se o armazém está atualizado

Os painéis e os relatórios leem o armazém. O OpenLDR guarda primeiro cada registo e depois copia-o para o armazém. Durante uma importação grande, o armazém pode ficar muito atrasado, e um painel mostra então menos do que foi guardado.

A linha **Armazém** no topo de Atividade mostra em que ponto está. Atualiza-se sozinha.

| A linha diz | Significado |
| --- | --- |
| Atualizado | Tudo o que foi guardado está no armazém. Os painéis e os relatórios estão completos. |
| Um número em atraso, com um tempo restante | O armazém está a recuperar. O tempo é uma estimativa feita com os últimos segundos. |
| O atraso está a aumentar | Os registos chegam mais depressa do que o armazém os recebe, como durante uma importação. O tempo restante aparece quando a importação termina. |

**dados até** indica a hora do registo mais antigo ainda em espera. Os relatórios estão completos para o que foi guardado antes.

Num terminal, `openldr db warehouse-status` mostra os mesmos números.

## Compreender a janela do histórico

Atividade carrega até 200 envios recentes. A pesquisa, os filtros, a ordenação e a paginação atuam nessas linhas. Não pesquisam toda a base de dados.

O histórico de lotes CLI também tem um limite próprio. Para lotes antigos, use `openldr pipeline status`. Leia [Começar aqui](/docs/start-here) para o lançador instalado ou a forma de desenvolvimento `pnpm openldr pipeline status`. Use a sua pasta real, como `~/Downloads/openldr_ce` ou `C:\openldr_ce`.

## Prática opcional com dados fictícios

Pode acompanhar qualquer envio recebido sem criar mais dados. Para praticar num teste, use o Bundle fictício opcional de [Fluxos de trabalho](/docs/workflows#ficheiros-ficticios-opcionais-de-pratica). Concluída os passos do webhook e procure aqui o identificador de correlação devolvido. Não é necessário um exemplo na utilização normal.

## Resolução de problemas

**A lista está vazia.** Limpe a pesquisa e os filtros e escolha Atualizar. Consulte as respostas ao remetente e History em Fluxos de trabalho antes de concluir que nada chegou. Os eventos antigos podem ficar fora da janela recente.

**Uma linha indica Falhou.** Abra History do workflow e inspecione o nó que falhou. Atividade não oferece repetição. Confira os efeitos antes de seguir o procedimento de recuperação do workflow.

**O painel permanece em A carregar.** Feche, escolha Atualizar e reabra a linha. Se persistir, peça a um administrador que verifique o pedido API e os registos do servidor. O painel não distingue todos os pedidos falhados dos pedidos lentos.

**Atualizar apresenta um erro.** Tente mais uma vez. Comunique o erro exato se persistir.

## Guias relacionados

[Fluxos de trabalho](/docs/workflows) explica as execuções e recibos webhook. [Auditoria](/docs/audit) explica os registos de alterações administrativas.
