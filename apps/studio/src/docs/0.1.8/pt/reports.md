# Relatórios

Use Relatórios para executar uma entrada da biblioteca com filtros, ler Documento ou Folha de cálculo, exportar resultados e consultar o histórico. Um agendamento guarda um ficheiro para um período. Não o envia por email.

Comece com um relatório adequado aos dados recebidos. Não precisa de dados de exemplo. As imagens usam Request summary report criado em Designer de relatórios. O armazém de teste tem zero pedidos. A consulta devolve uma linha com zero.

Precisa de **Ver relatórios** para abrir a biblioteca, **Executar relatórios** para executar entradas e **Exportar relatórios** para descarregar resultados. **Editar modelos de relatório** permite gerir agendamentos, Editar modelo e ações de gestão dos relatórios.

Para acrescentar um relatório à biblioteca, guarde um desenho e use Criar relatório a partir deste modelo em [Editor de relatórios](/docs/report-designer). Publicar revisão, por si só, não cria uma entrada.

## Encontrar e abrir um relatório

Use o nome e a categoria para escolher a entrada pretendida antes de definir filtros.

### 1. Abrir Relatórios

Selecione Relatórios no menu principal.

![Abra Relatórios no menu principal.](reports-guide-open-page.png)

### 2. Pesquisar na biblioteca

Introduza parte do nome em Pesquisar relatórios. Limpe a pesquisa para repor toda a biblioteca.

![Pesquise na biblioteca pelo nome do relatório.](reports-guide-search.png)

### 3. Selecionar o relatório

Selecione o nome sob a categoria. O exemplo é Request summary report em Operational.

![Selecione o relatório sob a categoria.](reports-guide-select-report.png)

### 4. Abrir as ações

Selecione Ações junto do título do relatório escolhido.

![O relatório escolhido tem o próprio menu Ações.](reports-guide-report-actions.png)

## Escolher filtros e executar o relatório

Escolha datas e outros filtros adequados à pergunta. A consulta do exemplo inclui ambas as datas de calendário selecionadas.

### 1. Abrir Parâmetros

Escolha Parâmetros no menu Ações do relatório.

![Parâmetros abre os filtros do relatório.](reports-guide-first-parameters.png)

### 2. Abrir o período

Selecione o controlo Período. Outros relatórios podem chamar-lhe Intervalo de datas ou usar filtros diferentes.

![Abra o controlo de datas para o período do relatório.](reports-guide-first-period.png)

### 3. Escolher as datas do relatório

Escolha uma predefinição, como This year, ou use os seletores de mês, ano e o calendário. Preencha outros filtros obrigatórios.

![Escolha uma predefinição ou as suas datas.](reports-guide-first-preset.png)

### 4. Executar o relatório

Selecione Executar no painel dos parâmetros. Aguarde o resultado completo.

![Executar executa o relatório com os filtros escolhidos.](reports-guide-first-run.png)

**Resultado esperado:** Documento apresenta o relatório com os valores escolhidos. O zero deste exemplo é um resultado válido.

![Documento apresenta a execução escolhida em PDF.](reports-guide-document.png)

## Descarregar o documento e a folha de cálculo

Use Documento para a apresentação imprimível e Folha de cálculo para as linhas exatas. Os nomes podem diferir porque o desenho pode mudar os nomes das colunas impressas.

### 1. Descarregar o PDF

Em Documento, use Transferir para guardar o PDF. As setas de página e o zoom alteram a vista.

![Transferir guarda o PDF desta execução.](reports-guide-pdf-download.png)

### 2. Abrir Folha de cálculo

Selecione Folha de cálculo acima do resultado.

![Folha de cálculo mostra as linhas da consulta numa tabela.](reports-guide-spreadsheet-tab.png)

### 3. Verificar os valores das linhas

Leia os nomes das colunas e as células antes de exportar. O exemplo mostra requests igual a zero.

![Leia a contagem real na linha da folha de cálculo.](reports-guide-spreadsheet-result.png)

### 4. Exportar CSV para obter o resultado da consulta

Selecione Exportar CSV. A consulta volta a executar com os parâmetros do resultado mostrado. Os filtros e a ordenação de Folha de cálculo não se aplicam ao CSV. Alterações da origem após a execução podem afetar o ficheiro.

![Exportar CSV executa a consulta com os parâmetros da execução atual.](reports-guide-export-csv.png)

### 5. Exportar as linhas filtradas em XLSX

Selecione Exportar XLSX. Usa o resultado carregado com os filtros e a ordenação de Folha de cálculo em todas as páginas. Inclui todas as colunas, mesmo as ocultas no ecrã.

![Exportar XLSX descarrega os filtros e a ordenação atuais da folha de cálculo.](reports-guide-export-xlsx.png)

**Resultado esperado:** o navegador descarrega o formato escolhido. Escolha a exportação cujo tratamento das linhas serve a tarefa.

## Filtrar e organizar linhas de Folha de cálculo

Estes controlos alteram a vista carregada de Folha de cálculo. Não alteram a definição do relatório nem a apresentação Documento.

### 1. Acrescentar um filtro

Selecione Filtrar e depois Adicionar filtro.

![Adicionar filtro cria uma regra da folha de cálculo.](reports-guide-filter-add.png)

### 2. Escolher a coluna

Selecione a coluna a filtrar. O exemplo tem uma coluna requests.

![Escolha a coluna do resultado a filtrar.](reports-guide-filter-column.png)

### 3. Definir o valor da regra

Escolha um operador e introduza o valor. O exemplo usa Igual a e 0.

![Introduza um valor adequado à coluna do resultado.](reports-guide-filter-value.png)

### 4. Aplicar a regra

Selecione Aplicar para atualizar as linhas mostradas.

![Aplicar altera as linhas mostradas em Folha de cálculo.](reports-guide-filter-apply.png)

### 5. Acrescentar uma ordenação

Selecione Ordenar, depois Adicionar ordenação e escolha uma coluna do resultado.

![Escolha Adicionar ordenação para ordenar as linhas carregadas.](reports-guide-sort-add.png)

### 6. Escolher a direção

Use Cresc. ou Decresc. e selecione Aplicar. Este exemplo tem uma linha, pelo que a ordem não muda visivelmente.

![Cresc. ordena dos valores menores para os maiores. Selecione-o para mudar a direção.](reports-guide-sort-order.png)

### 7. Escolher as colunas visíveis

Abra Colunas e use as caixas de seleção. A última coluna visível não pode ser ocultada. Feche o menu quando terminar.

![Colunas altera os campos visíveis na página.](reports-guide-columns.png)

![Marque os campos necessários. A última coluna visível não pode ser ocultada.](reports-guide-column-options.png)

### 8. Repor ou usar as páginas

Repor limpa as regras e alterações de colunas. Use Linhas por página e as setas quando o resultado ocupar várias páginas.

![Repor limpa filtros, ordenação e alterações de colunas.](reports-guide-reset-table.png)

![Use o tamanho de página e as setas quando houver mais linhas.](reports-guide-pagination.png)

## Atualizar um resultado apresentado

Use esta tarefa após mudanças nos dados para repetir a mesma pergunta.

### 1. Escolher Atualizar

Abra o menu Ações do relatório e escolha Atualizar. Usa os valores do resultado apresentado, mesmo com uma edição de parâmetros por terminar.

![Atualizar volta a executar com os valores do resultado apresentado.](reports-guide-refresh.png)

**Resultado esperado:** a consulta executa novamente. A nova contagem pode ser igual à anterior.

## Consultar o histórico de execuções interativas

Use o histórico para identificar quando um relatório foi executado ou descarregado e os parâmetros dessa execução.

### 1. Abrir Histórico

Abra Ações e escolha Histórico.

![Histórico lista execuções interativas e tentativas agendadas guardadas.](reports-guide-history.png)

### 2. Ler Atividade

Confira formato, número de linhas, utilizador e hora. preview é uma execução interativa. pdf, csv e xlsx identificam descargas.

![Leia formato, número de linhas, utilizador e hora de cada execução interativa.](reports-guide-history-rows.png)

### 3. Repor uma escolha anterior de parâmetros

Selecione uma linha Atividade para repor os parâmetros nos controlos. Abra Parâmetros e Executar para um novo resultado. Selecionar o histórico não reproduz o resultado guardado.

![Selecionar uma linha de atividade repõe os parâmetros sem reproduzir o resultado antigo.](reports-guide-history-apply.png)

## Criar um agendamento de relatório

Um agendamento guarda um resultado para um período. Não tem campo de destinatário. Confira o ficheiro gerado antes de depender das execuções automáticas.

### 1. Abrir Agendamentos

Abra Ações e escolha Agendamentos.

![Agendamentos gere os resultados automáticos deste relatório.](reports-guide-schedules.png)

### 2. Escolher Novo agendamento

Selecione Novo agendamento no painel de agendamentos.

![Novo agendamento abre as definições do agendamento.](reports-guide-new-schedule.png)

### 3. Escolher a frequência

Defina Frequência. O exemplo escolhe Semanal.

![Escolha a frequência do agendamento.](reports-guide-weekly.png)

### 4. Escolher o dia

Para Semanal, escolha Dia da semana. O exemplo usa Mon. Mensal oferece os dias 1 a 28.

![Escolha o dia da semana para o agendamento semanal.](reports-guide-weekday.png)

### 5. Escolher o formato de saída

Defina Formato de saída como CSV, XLSX ou PDF. O exemplo usa PDF.

![Escolha o formato do ficheiro guardado.](reports-guide-schedule-format.png)

### 6. Guardar o agendamento

Abra os pontos Ações do editor e escolha Guardar. O período é calculado na execução, em vez de ser guardado como datas fixas.

![O editor do agendamento tem o próprio menu Ações.](reports-guide-schedule-actions.png)

![Guardar guarda o agendamento.](reports-guide-schedule-save-step-6.png)

**Resultado esperado:** a lista mostra frequência, hora e fuso, formato, interruptor de ativação e próxima execução.

![O agendamento guardado mostra frequência, formato e próxima execução.](reports-guide-schedule-saved.png)

## Executar agora e descarregar o resultado guardado

Executar permite verificar um novo agendamento. Uma mensagem de fila não prova sucesso. Consulte Execuções agendadas para o resultado.

### 1. Colocar a execução em fila

Mantenha o agendamento ativo e selecione Executar. Um agendamento desligado não executa, mesmo que mostre uma mensagem de fila.

![Executar coloca uma execução imediata em fila. Confira o resultado em Execuções agendadas.](reports-guide-schedule-run.png)

### 2. Abrir Execuções agendadas

Feche Agendamentos. Abra Ações, Histórico e o separador Execuções agendadas. Reabra o painel se o resultado ainda não chegou.

![Execuções agendadas separa resultados agendados guardados da atividade interativa.](reports-guide-scheduled-tab.png)

### 3. Ler o estado e o período

Confira OK ou Falhou e o período registado. Uma tentativa falhada não tem ficheiro de saída.

![Confira OK e o período registado antes de descarregar.](reports-guide-scheduled-result.png)

### 4. Descarregar o resultado com sucesso

Selecione Transferir numa execução guardada com sucesso.

![Transferir obtém o resultado guardado com sucesso.](reports-guide-scheduled-download.png)

**Resultado esperado:** o PDF descarregado é o resultado agendado guardado. Não substitui o resultado apresentado na página do relatório.

## Desativar, alterar ou remover um agendamento

Use os controlos da linha correta. A verificação desliga e remove o agendamento descartável após conferir o ficheiro guardado.

### 1. Desativar as execuções automáticas

Abra Agendamentos e desligue o interruptor da linha. Uma data Próxima apresentada não se sobrepõe ao interruptor desligado.

![Desligue o interruptor para parar futuras execuções automáticas.](reports-guide-schedule-toggle.png)

### 2. Editar o agendamento guardado

Selecione Editar na linha.

![Editar altera a frequência, os filtros ou o formato guardados.](reports-guide-schedule-edit.png)

### 3. Guardar as alterações pretendidas

Altere as definições necessárias e use Ações e Guardar nesse editor. O exemplo muda o formato do agendamento desligado para XLSX.

![Este exemplo desligado muda o formato futuro para XLSX.](reports-guide-schedule-edit-format.png)

![Guardar guarda o agendamento.](reports-guide-schedule-save-step-3.png)

### 4. Remover um agendamento sem uso

Selecione Eliminar na linha correta.

![Eliminar remove apenas o agendamento selecionado.](reports-guide-schedule-delete.png)

### 5. Confirmar a remoção

Leia a confirmação e selecione Eliminar se pretender remover esse agendamento.

![Confirme a remoção quando o agendamento deixar de ser necessário.](reports-guide-schedule-delete-confirm.png)

**Resultado esperado:** o agendamento escolhido desaparece. A verificação não deixa agendamentos ativos ou guardados para o relatório.

## Manter um relatório fácil de encontrar

Os favoritos organizam a biblioteca neste navegador. Não alteram os dados dos relatórios.

### 1. Fixar o relatório

Aponte para a linha do relatório e selecione a estrela. Também aparece em Fixados.

![Fixe o relatório para o manter perto do topo da biblioteca deste navegador.](reports-guide-pin.png)

### 2. Retirar o favorito

Selecione novamente a estrela preenchida para deixar de o fixar.

![Selecione novamente a estrela preenchida para retirar o favorito.](reports-guide-unpin.png)

## Abrir o desenho associado

Use esta tarefa quando um responsável autorizado precisar de alterar a apresentação ou os filtros do modelo.

### 1. Escolher Editar modelo

Abra Ações e selecione Editar modelo.

![Editar modelo abre o desenho associado em Designer de relatórios.](reports-guide-edit-template.png)

### 2. Verificar o nome do desenho

Confirme que Designer de relatórios abriu o desenho associado pretendido antes de editar.

![O modelo associado abre para um responsável autorizado.](reports-guide-edit-template-result.png)

## Retirar um relatório da publicação

Use Despublicar para ocultar uma entrada da biblioteca mantendo o desenho. O relatório passa a Rascunho.

### 1. Escolher Despublicar

Abra o menu **Ações** do relatório pretendido e selecione **Despublicar**.

![Escolha Despublicar para o relatório que pretende ocultar.](reports-guide-unpublish.png)

### 2. Confirmar a saída da biblioteca

Confira a mensagem **Relatório despublicado** e a lista da biblioteca. O relatório já não deve aparecer.

![Relatório despublicado confirma o sucesso da ação.](reports-guide-unpublish-success.png)

**Resultado esperado:** o relatório está em Rascunho e já não aparece na biblioteca. O desenho continua disponível em Designer de relatórios.

## Eliminar um relatório sem uso da biblioteca

Eliminar elimina definitivamente a definição selecionada. Confira se a equipa já não precisa dela. O exemplo remove uma entrada descartável e mantém o relatório principal e o desenho.

### 1. Escolher Eliminar relatório

Abra Ações do relatório sem uso e selecione Eliminar relatório.

![Eliminar relatório elimina definitivamente a entrada selecionada.](reports-guide-delete-report.png)

### 2. Confirmar a ação indicada

Leia a confirmação e escolha Eliminar relatório apenas para a remoção pretendida.

![Confirme apenas a entrada que pretende remover.](reports-guide-delete-report-confirm.png)

**Resultado esperado:** a entrada desaparece da biblioteca. O desenho associado continua disponível em Designer de relatórios.

## Executar um relatório existente num telemóvel

A biblioteca começa recolhida numa barra estreita. Use-a para escolher o relatório e depois dê mais espaço ao resultado.

### 1. Expandir a biblioteca

Selecione Expandir a biblioteca na barra estreita.

![Expanda a barra da biblioteca num telemóvel.](reports-guide-phone-library.png)

### 2. Encontrar e escolher o relatório

Pesquise pelo nome e selecione-o. A biblioteca fecha-se e o relatório abre.

![Pesquise e abra o relatório.](reports-guide-phone-select.png)

### 3. Escolher as datas

Abra Ações e Parâmetros. Abra o período e escolha uma predefinição ou datas. No telemóvel, as predefinições mudam de linha acima de um único mês.

![As predefinições mudam de linha acima do calendário de um mês no telemóvel.](reports-guide-phone-dates.png)

### 4. Executar com os valores selecionados

Selecione Executar no painel dos parâmetros.

![Executar continua disponível no painel dos parâmetros do relatório.](reports-guide-phone-run.png)

### 5. Ler Folha de cálculo

Após terminar, selecione Folha de cálculo e consulte os valores. Tabelas largas podem deslocar-se horizontalmente.

![Folha de cálculo mostra o mesmo resultado completo num telemóvel.](reports-guide-phone-result.png)

## Compreender a hora e os períodos dos agendamentos

Cada agendamento executa à sua própria Hora, no seu próprio Fuso horário. Um novo agendamento começa às 06:00 no fuso do seu navegador. Pode mudar os dois no editor. Os fusos são nomes como Africa/Maputo, por isso a hora de verão é tratada onde existe. Os agendamentos criados antes desta definição mantêm 06:00 UTC até serem editados.

Próxima e Última mostram a hora no fuso do agendamento. Quando o seu navegador está noutro fuso, a sua hora aparece entre parênteses. O filtro de fuso do relatório controla o agrupamento dos dados, não o relógio do agendamento.

Um novo agendamento Diário começa amanhã, mesmo que a hora escolhida ainda não tenha passado hoje. O mesmo acontece quando muda a hora, o fuso ou a frequência de um agendamento, ou o volta a ativar: a próxima execução é no período seguinte. Semanal usa o próximo dia escolhido, nunca hoje. Mensal usa o dia escolhido do próximo mês. Trimestral usa o primeiro dia do próximo trimestre civil. O dia da semana e o dia do mês seguem o fuso do agendamento.

| Frequência | Período na execução |
| --- | --- |
| Diário | O dia anterior, no fuso do agendamento. |
| Semanal | Os sete dias anteriores, até ontem. |
| Mensal | O mês civil anterior. |
| Trimestral | O trimestre civil anterior. |

O período vem da hora prevista, não do momento em que a execução começa. Uma execução prevista para as 00:00 que começa uns minutos atrasada cobre na mesma o dia anterior. Quando uma mudança de hora elimina a hora escolhida, a execução acontece uma vez, no primeiro momento seguinte; em algumas ilhas é meia hora depois. Quando o servidor esteve parado, o agendamento executa uma vez para o último período perdido e depois continua. Não repete cada período perdido.

Executar usa o mesmo período calculado. Não reutiliza as datas escolhidas na página do relatório. A consulta deve incluir o dia final completo. A execução semanal verificada cobriu 5 a 11 de novembro de 2026.

## Compreender filtros e dados dos relatórios

Os filtros vêm dos parâmetros do modelo. Altere-os em Designer de relatórios. A consulta principal fornece as linhas de Folha de cálculo. As associações dos elementos fornecem Documento. Um relatório pode ter várias tabelas associadas enquanto Folha de cálculo mostra a consulta principal.

Relatórios fornece as datas escolhidas aos parâmetros de consulta Intervalo de datas, incluindo `period`. As consultas existentes com parâmetros Texto chamados `from` e `to` continuam compatíveis. Apresente as datas com um parâmetro de modelo Intervalo de datas em Designer de relatórios.

Os relatórios exigem dados recebidos diferentes. Um relatório de amostras, organismos ou suscetibilidade não os pode inventar a partir de uma contagem de pedidos. Um resultado vazio pode ser correto para os filtros ou dados disponíveis.

Nos relatórios integrados, Facility costuma significar o laboratório que testa. Leia a ajuda do filtro e a consulta antes de assumir agrupamento pela clínica que enviou o pedido.

## Executar um relatório pela CLI

Use `./openldr` na pasta instalada em Linux ou macOS, `.\openldr.ps1` em Windows, ou `pnpm openldr` numa cópia de desenvolvimento. Execute o comando na sua pasta `openldr_ce`. [Start here](/docs/start-here) explica o lançador e os caminhos.

```shell
./openldr report list
./openldr report run REPORT_ID --param from=2026-01-01 --param to=2026-11-12 --json
./openldr report run REPORT_ID --param from=2026-01-01 --param to=2026-11-12 --format pdf --out data/report.pdf
```

Substitua REPORT_ID pela entrada listada no primeiro comando. Substitua as datas e os caminhos de saída pelos valores pretendidos. A execução JSON verificada pela CLI devolveu uma linha com requests igual a zero.

## Gerir a biblioteca pela CLI

```shell
./openldr report-def categories list
./openldr report-def add --name "Monthly TB summary" --design DESIGN_ID --query QUERY_ID --category CATEGORY_ID
./openldr report-def set-status REPORT_ID draft
./openldr report-def categories add CATEGORY_ID "Category label"
./openldr report-def categories remove CATEGORY_ID --force
```

`report-def add` faz o que faz **Novo relatório**. O desenho, a consulta e a categoria têm de existir já nesta instalação. O relatório fica publicado de imediato. Acrescente `--draft` para o manter como rascunho. `set-status` publica ou despublica um relatório, sem mudar mais nada. Uma categoria que um relatório ainda usa não pode ser removida. Cada alteração é auditada como no Studio.

## Resultados opcionais de verificação

O uso normal precisa dos seus relatórios e dados recebidos. Não exige um pacote de documentação. Para criar o mesmo relatório pequeno, use a consulta opcional em [Editor de relatórios](/docs/report-designer#referencia-opcional-de-pratica).

As descargas reais são [o PDF interativo](https://openldr.online/docs-samples/user-guide/reports/request-summary.pdf), [CSV](https://openldr.online/docs-samples/user-guide/reports/request-summary.csv), [XLSX](https://openldr.online/docs-samples/user-guide/reports/request-summary.xlsx) e [o PDF agendado guardado](https://openldr.online/docs-samples/user-guide/reports/scheduled-request-summary.pdf). Contêm apenas uma contagem de pedidos igual a zero.

## Resolução de problemas

**A biblioteca está vazia.** Limpe a pesquisa e confira Ver relatórios. Publicar um desenho, por si só, não cria uma entrada.

**Executar está indisponível.** Preencha os filtros obrigatórios e confira Executar relatórios. Uma consulta pode exigir valores que o modelo não marcou como obrigatórios.

**Um relatório não devolve linhas.** Confira o período, a unidade e os registos de origem necessários. Um ficheiro de exemplo não é requisito para relatórios reais.

**Um relatório personalizado indica required parameter: period.** Defina ambas as datas em Parâmetros e execute novamente. Confira se o desenho apresenta um filtro Intervalo de datas e se a consulta declara os parâmetros obrigatórios.

**Falta uma execução agendada.** Confira o interruptor de ativação, feche e reabra Execuções agendadas. Uma mensagem de fila, por si só, não comprova execução.

**Uma execução agendada indica Falhou.** Num computador, aponte para o estado para ler o erro guardado. Corrija as definições reais e repita Executar.

## Guias relacionados

[Editor de relatórios](/docs/report-designer) define a apresentação e cria entradas na biblioteca. [Consultas](/docs/query) define os dados. [Relatórios agendados com workflows](/docs/report-pipeline) cobre workflows de livros personalizados e email.

## Abrir uma edição do relatório de laboratório

1. No Laboratório, abra Relatórios. Procure o número da requisição e selecione a edição que pretende consultar.
2. Selecione **Open edition … in CE Reports**. Confira o número da edição, a data de emissão e os resultados. **Versão anterior** indica que existe uma versão mais recente no CE.
3. Selecione **Voltar ao relatório do laboratório** para regressar à mesma edição. Se a edição estiver indisponível no CE, a cópia emitida continua disponível no painel do laboratório.
