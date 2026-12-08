# Exposição de dados

Exposição de dados controla as colunas adicionais propostas pelo construtor de painéis. Os administradores usam-no para ocultar colunas ou aprovar a disponibilidade. Precisa de Gerir a exposição de dados.

Esta política cobre as colunas adicionais do construtor de painéis. Exclui dimensões integradas, SQL direto e relatórios de conectores. Ocultar uma coluna não apaga os dados nem remove o acesso à base.

O distintivo DPI significa informação que permite identificar uma pessoa. Mostrar uma destas colunas exige confirmação adicional e depois Guardar.

Use a política de colunas aprovada. As imagens usam uma instalação de teste isolada e repõem as colunas após a demonstração. Não precisa de registos de exemplo.

## Ocultar uma coluna adicional do painel

Use esta tarefa quando uma coluna adicional deixar de ser proposta no construtor de painéis.

### 1. Abrir Definições e Exposição de dados

Abra o menu de utilizador no canto inferior esquerdo, escolha **Definições** e selecione **Exposição de dados**.

![Abra o menu de utilizador no canto inferior esquerdo.](data-exposure-guide-user-menu.png)

![Escolha Definições.](data-exposure-guide-settings-menu.png)

![Selecione Exposição de dados em Definições.](data-exposure-guide-exposure-page.png)

### 2. Encontrar o grupo da tabela

Encontre a tabela que contém a coluna. O exemplo usa **Patient**. Confira os nomes da tabela e da coluna.

![Encontre o grupo correto antes de alterar uma coluna.](data-exposure-guide-table-group.png)

### 3. Verificar o estado atual

Leia **Visível** ou **Oculta** junto do interruptor. O exemplo começa com `managing_organization` em Visível.

![Visível indica que a coluna adicional é proposta no construtor de painéis.](data-exposure-guide-shown-column.png)

### 4. Desativar a coluna

Desligue o interruptor. O rascunho passa a indicar **Oculta**.

![Desligue o interruptor para marcar a coluna adicional como Oculta.](data-exposure-guide-hide-column.png)

### 5. Verificar o indicador de alterações

**Alterações não guardadas** significa que o rascunho ainda não alterou a política guardada.

![Alterações não guardadas indica que a política ainda não foi aplicada.](data-exposure-guide-unsaved.png)

### 6. Guardar a política

Abra os pontos da página no canto superior direito e selecione **Guardar**.

![Abra os pontos da página Exposição de dados.](data-exposure-guide-page-actions.png)

![Escolha Guardar para aplicar a política de colunas.](data-exposure-guide-save-hidden.png)

**Resultado esperado:** o indicador desaparece. A coluna continua Oculta após reabrir a página e deixa de aparecer nas colunas adicionais do construtor.

![A coluna guardada continua Oculta após reabrir a página.](data-exposure-guide-hidden-result.png)

## Descartar alterações não guardadas

Use esta tarefa para manter a política guardada após alterar um interruptor.

### 1. Rever a alteração do rascunho

Confira o interruptor alterado. O exemplo voltou a ativar a coluna oculta sem guardar.

![Alterar um interruptor apenas prepara uma política. Este exemplo não foi guardado.](data-exposure-guide-discard-draft.png)

### 2. Escolher Descartar

Abra os pontos da página e selecione **Descartar**.

![Descartar recarrega a política guardada e remove as alterações do rascunho.](data-exposure-guide-discard-menu.png)

**Resultado esperado:** a página recarrega a política guardada. A alteração não guardada do interruptor desaparece.

![A coluna regressa ao estado guardado Oculta.](data-exposure-guide-discard-result.png)

## Aprovar a apresentação de uma coluna identificável

Use esta tarefa apenas após decidir que os utilizadores dos painéis devem poder usar esta coluna. As imagens usam uma instalação de teste.

### 1. Verificar o distintivo DPI

Encontre a tabela e a coluna corretas. O exemplo usa `surname` em Patient, marcado **DPI** e **Oculta**.

![DPI identifica colunas com informação que permite identificar uma pessoa.](data-exposure-guide-pii-hidden.png)

### 2. Ler e confirmar o aviso

Ative o interruptor. Leia o aviso e selecione **Tornar visível** para aprovar o rascunho. Selecione Cancelar para manter a coluna oculta.

![Leia o aviso de exposição antes de escolher Tornar visível.](data-exposure-guide-pii-confirm.png)

### 3. Rever o estado do rascunho

A coluna indica agora **Visível**. A política continua com alterações não guardadas.

![Confirmar marca a coluna Visível no rascunho. Guardar continua necessário para aplicar.](data-exposure-guide-pii-draft.png)

### 4. Guardar a aprovação

Abra os pontos da página e selecione **Guardar**.

![Escolha Guardar para aplicar a política de colunas.](data-exposure-guide-save-pii.png)

**Resultado esperado:** a coluna guardada fica disponível nas colunas adicionais do construtor de painéis.

![A coluna identificável guardada indica agora Visível.](data-exposure-guide-pii-result.png)

## Voltar a ocultar uma coluna identificável

Use esta tarefa quando uma coluna identificável aprovada deixar de ser proposta.

### 1. Desativar a coluna

Encontre a coluna e desligue o interruptor. O exemplo volta a ocultar `surname`.

![Desligue novamente a coluna identificável quando deva ficar oculta.](data-exposure-guide-rehide-pii.png)

### 2. Guardar a nova política

Abra os pontos da página e selecione **Guardar**.

![Escolha Guardar para aplicar a política de colunas.](data-exposure-guide-save-rehide.png)

**Resultado esperado:** a coluna fica Oculta na política guardada. Não foram eliminados dados identificáveis.

## Mostrar uma coluna sem aviso DPI

Use esta tarefa para voltar a disponibilizar uma coluna adicional sem DPI.

### 1. Ativar a coluna

Encontre a coluna correta e ative o interruptor. O exemplo repõe `managing_organization`.

![Ative uma coluna sem DPI quando deva ficar disponível novamente.](data-exposure-guide-show-normal.png)

### 2. Guardar a política

Abra os pontos da página e selecione **Guardar**.

![Escolha Guardar para aplicar a política de colunas.](data-exposure-guide-restore-column.png)

**Resultado esperado:** a coluna guardada volta a estar disponível nas colunas adicionais do construtor.

## Rever a política num telemóvel

Use os mesmos grupos e interruptores no telemóvel. Desloque os grupos verticalmente.

### 1. Encontrar o grupo da tabela

Encontre o grupo correto antes de alterar uma coluna.

![Desloque os grupos de tabelas num telemóvel.](data-exposure-guide-phone-group.png)

### 2. Ler a coluna e o estado

Confira o nome, o eventual distintivo DPI e o estado Visível ou Oculta antes de alterar o interruptor. Guarde nos pontos da página.

![Leia o nome, o distintivo DPI e o estado Visível ou Oculta antes de alterar.](data-exposure-guide-phone-column.png)

## Prática opcional

Use uma instalação de teste. Oculte uma coluna sem DPI, guarde e reponha-a. Experimente Descartar com uma alteração não guardada. Pratique a aprovação DPI apenas com dados fictícios e reponha a política pretendida.

## Limites

Esta função não é uma barreira de segurança da base nem uma ferramenta de eliminação. As dimensões integradas, o SQL direto e os relatórios de conectores ficam fora da política. As alterações continuam em rascunho até Guardar.

## Resolução de problemas

**A política não mudou.** Confira Alterações não guardadas e escolha Guardar nos pontos da página.

**Descartar está indisponível.** Não existe alteração de interruptor por guardar.

**Um campo oculto continua disponível noutro local.** Confira se é uma dimensão integrada, um campo de SQL direto ou de relatório de conector. Esta política não os abrange.

## Guias relacionados

Leia [Painéis](/docs/dashboard) para criar widgets e [Funções](/docs/roles) para permissões. Leia [Começar aqui](/docs/start-here) para configurar a CLI.
