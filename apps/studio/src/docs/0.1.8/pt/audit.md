# Auditoria

Auditoria regista quem executou uma ação, quando ocorreu e que elemento afetou. Os administradores e revisores usam-no para investigar alterações e acessos.

Precisa de Ver o registo de auditoria. Use os eventos já registados na instalação. As capturas mostram alterações a contas e disposições fictícias numa instalação de teste. Não são necessários dados de exemplo.

Auditoria é só de leitura. Ler um evento não o altera. Antes, Depois e Metadados aparecem apenas quando a ação registou esses valores.

## Encontrar eventos de uma ação

Use esta tarefa quando conhece o tipo de ação a investigar. Também pode filtrar por autor, elemento ou hora.

### 1. Abrir Auditoria

Selecione **Auditoria** no menu principal.

![Selecionar Auditoria no menu principal.](audit-guide-open-audit.png)

### 2. Ler as colunas

Leia **Quando**, **Ator**, **Ação**, **Tipo de entidade** e **ID da entidade**. Uma ação como user.update descreve a operação registada.

![Ler Quando, Ator, Ação e os detalhes do elemento antes de abrir um evento.](audit-guide-read-event-row.png)

### 3. Abrir Filtrar

Selecione **Filtrar** acima da tabela.

![Usar Filtrar para encontrar uma ação ou autor.](audit-guide-filter-open.png)

### 4. Adicionar uma regra

Selecione **Adicionar filtro**.

![Escolher Adicionar filtro.](audit-guide-filter-add.png)

### 5. Escolher Ação

Abra o seletor de coluna e escolha **Ação**. Mantenha **Igual a** para um nome de ação exato.

![Escolher Ação como coluna do filtro.](audit-guide-filter-action.png)

### 6. Introduzir a ação

Introduza a ação a inspecionar. O exemplo usa `user.update` para alterações de perfil. Use uma ação presente na sua instalação.

![Introduzir o nome da ação. O exemplo usa user.update.](audit-guide-filter-value.png)

### 7. Aplicar o filtro

Selecione **Aplicar**.

![Escolher Aplicar para pedir os eventos correspondentes.](audit-guide-filter-apply.png)

**Resultado esperado:** a lista mostra os eventos correspondentes. Um resultado vazio significa que nenhum evento corresponde às regras atuais.

![A lista contém os eventos user.update correspondentes.](audit-guide-filter-result.png)

## Ler um evento e os valores registados

Use esta tarefa para identificar a ficha afetada e comparar alterações. Ações diferentes registam detalhes diferentes.

### 1. Abrir o evento

Selecione a linha correspondente. No painel, leia o identificador do evento, a data e hora, o autor, a ação e o elemento afetado.

![Verificar ID do evento, Data e hora, Ator e o elemento afetado.](audit-guide-event-identifiers.png)

### 2. Ler Antes

Desloque até **Antes**. Contém os valores anteriores quando a ação os forneceu. **Nada registado.** significa que não foi registada uma cópia desses valores.

![Antes regista os valores anteriores quando a ação os fornece.](audit-guide-event-before.png)

### 3. Ler Depois

Desloque até **Depois**. Compare os valores guardados com Antes. São cópias registadas, não um editor.

![Depois regista os valores guardados quando a ação os fornece.](audit-guide-event-after.png)

### 4. Ler Metadados

Desloque até **Metadados** para consultar o contexto adicional registado.

![Metadados contém contexto adicional quando a ação o regista.](audit-guide-event-metadata.png)

### 5. Copiar uma referência quando necessário

Use **Copy Event ID** junto do identificador para guardar uma referência na investigação. Os restantes valores preenchidos também têm comandos de cópia.

![Usar o comando de cópia junto de um valor para guardar uma referência.](audit-guide-event-copy.png)

### 6. Fechar o painel

Selecione **Fechar** no canto superior direito.

![Fechar regressa à lista filtrada.](audit-guide-event-close.png)

**Resultado esperado:** regressa à mesma lista filtrada. O registo de auditoria permanece inalterado.

## Percorrer mais eventos e atualizar a lista

Use esta tarefa para consultar eventos noutra página ou alterações registadas após abrir Auditoria.

### 1. Limpar o filtro quando necessário

Abra Filtrar e escolha **Limpar** para regressar a todos os eventos.

![Limpar remove as regras de filtro ativas.](audit-guide-filter-clear.png)

### 2. Escolher o tamanho da página

Abra **Linhas por página** em baixo e escolha um tamanho. O exemplo escolhe **10**.

![Usar Linhas por página para alterar o número de eventos apresentados.](audit-guide-page-size.png)

![Escolher o tamanho da página. O exemplo escolhe 10.](audit-guide-ten-rows.png)

### 3. Ler a página seguinte

Selecione **Página seguinte** quando estiver disponível.

![Página seguinte lê o grupo seguinte de eventos.](audit-guide-next-page.png)

### 4. Regressar à página anterior

Selecione **Página anterior**.

![Página anterior regressa ao grupo anterior.](audit-guide-previous-page.png)

### 5. Atualizar a lista

Abra o menu de pontos da página e escolha **Atualizar**. Os filtros atuais continuam aplicados.

![Abrir o menu de pontos de Auditoria.](audit-guide-refresh-actions.png)

![Escolher Atualizar para pedir novamente a lista filtrada atual.](audit-guide-refresh-menu.png)

**Resultado esperado:** a tabela lê do servidor a página pedida ou os eventos atualizados.

## Ler eventos num telemóvel

Use a mesma página Auditoria no telemóvel. A tabela pode deslocar-se horizontalmente.

### 1. Usar os filtros

Use **Filtrar** acima da tabela para reduzir os resultados antes de ler linhas largas.

![Filtrar continua disponível acima da tabela no telemóvel.](audit-guide-phone-filter.png)

### 2. Abrir o painel do evento

Selecione uma linha. Desloque o painel para ler os identificadores e as cópias registadas.

![O painel usa a largura do telemóvel e permite percorrer os valores registados.](audit-guide-phone-event.png)

## Prática opcional

Numa instalação de teste, faça uma alteração aprovada de perfil ou disposição e encontre o respetivo evento. Compare Antes e Depois quando existirem. Não é necessário importar dados de auditoria.

## Limites

Esta página não edita, elimina ou exporta eventos. A ausência de uma cópia não prova que a ação não alterou nada. Significa que a ação não registou essa cópia.

## Resolução de problemas

**Nenhum evento corresponde.** Reveja os filtros ativos ou escolha Filtrar e depois Limpar.

**Falta um evento recente.** Escolha Atualizar e verifique os filtros e a página atuais.

**Antes ou Depois indica Nenhum recorded.** Use o autor, a ação, os detalhes do elemento e os metadados disponíveis. Não pode recuperar essa cópia através desta página.

## Guias relacionados

Leia [Utilizadores](/docs/users) para ações sobre contas e [Papéis](/docs/roles) para permissões. Leia [Começar aqui](/docs/start-here) para configurar a linha de comandos.
