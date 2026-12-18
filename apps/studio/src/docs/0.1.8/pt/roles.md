# Funções

Uma função agrupa capacidades, as permissões para ações específicas. Atribua funções em Utilizadores. O painel Utilizadores atribui uma função por pessoa.

Use os seus próprios nomes de funções e requisitos de acesso. As imagens mostram uma função temporária Documentation reader numa instalação de teste isolada. Não precisa de dados de prática.

Precisa de Ver funções para consultar funções e de Gerir funções para criar, alterar, eliminar ou atribuir funções. Abrir Utilizadores também exige Ver utilizadores. Criar ou editar identidades exige Gerir utilizadores. Administrador está bloqueado. As restantes funções do sistema podem ser editadas, mas não eliminadas.

Para a instalação e a CLI, leia [Começar aqui](/docs/start-here). Este guia cobre a página Funções.

## Consultar uma função antes de alterar o acesso

Use esta tarefa para verificar as ações permitidas por uma função existente.

### 1. Abrir Definições e Funções

Abra o menu de utilizador no canto inferior esquerdo, escolha **Definições** e selecione **Funções**.

![Abra o menu de utilizador no canto inferior esquerdo.](roles-guide-open-user-menu.png)

![Escolha Definições no menu de utilizador.](roles-guide-settings-menu.png)

![Selecione Funções na lista de secções de Definições.](roles-guide-roles-page.png)

### 2. Abrir a função

Selecione a linha de uma função. Leia o nome, a descrição e as capacidades selecionadas. Desloque o painel para ler cada permissão.

![Leia o nome, a descrição e as capacidades selecionadas da função.](roles-guide-inspect-role.png)

### 3. Verificar se está bloqueada

A função integrada Administrador mostra um aviso e campos apenas de leitura. Selecione **Fechar** no canto superior direito quando terminar.

![Administrador está bloqueado. As suas capacidades não podem ser alteradas.](roles-guide-locked-role.png)

**Resultado esperado:** consultar uma função não altera as permissões.

## Criar uma função com permissões escolhidas

Use esta tarefa quando as funções existentes não correspondem ao acesso necessário. Decida as ações necessárias antes de selecionar capacidades.

### 1. Abrir as ações da página

Selecione os pontos acima da tabela Funções.

![Abra o menu de pontos de Funções.](roles-guide-create-actions.png)

### 2. Escolher Criar função

Selecione **Criar função**.

![Escolha Criar função.](roles-guide-create-menu.png)

### 3. Introduzir o nome

Use um nome reconhecido pela equipa. O exemplo usa `Documentation reader`.

![Introduza um nome que descreva esta função.](roles-guide-name.png)

### 4. Verificar o slug

**Identificador** é o identificador da função. O nome preenche-o automaticamente até o editar. Escolha-o com cuidado porque não pode alterá-lo após a criação.

![Confira o identificador. Fica apenas de leitura após a criação.](roles-guide-slug.png)

### 5. Descrever a função

Indique o objetivo em **Descrição**. Isto ajuda outros administradores a perceber a quem atribuir a função.

![Descreva quem deve usar esta função.](roles-guide-description.png)

### 6. Selecionar as capacidades

Ative cada permissão necessária. Leia a descrição junto de cada interruptor. O exemplo seleciona **Ver painéis**.

![Escolha cada permissão necessária. O exemplo permite consultar painéis.](roles-guide-capability.png)

### 7. Abrir as ações do painel

Selecione os pontos no topo do painel Criar função.

![Abra o menu de pontos do painel da função.](roles-guide-sheet-actions.png)

### 8. Criar a função

Selecione **Criar**.

![Escolha Criar para guardar a função.](roles-guide-create-save.png)

**Resultado esperado:** o painel fecha e a função aparece na lista. Criá-la não a atribui a ninguém. Use Utilizadores para a atribuir.

![A função criada aparece com a descrição e o número de membros.](roles-guide-created-result.png)

## Alterar a descrição ou as permissões de uma função

Use esta tarefa quando mudam as responsabilidades das pessoas com a função. Confira quem a tem antes de alterar o acesso.

### 1. Encontrar a função

Introduza o nome em **Pesquisar funções**. O exemplo pesquisa `Documentation`.

![Use Pesquisar funções para encontrar uma função pelo nome.](roles-guide-search.png)

### 2. Abrir as ações da linha

Selecione os pontos na linha da função correspondente.

![Abra os pontos da função correspondente.](roles-guide-row-actions.png)

### 3. Escolher Editar

Selecione **Editar**. Selecionar a linha abre o mesmo painel.

![Escolha Editar para alterar a descrição ou as permissões.](roles-guide-edit-menu.png)

### 4. Atualizar a descrição

Altere **Descrição** se o objetivo mudou. Também pode alterar Nome. Identificador continua apenas de leitura.

![Atualize a descrição. O slug continua apenas de leitura.](roles-guide-edit-description.png)

### 5. Ajustar as permissões individuais

Ative ou desative capacidades. O exemplo acrescenta **Ver relatórios**.

O número de membros junto de **Capacidades** indica quantos utilizadores têm esta função.

![Ative ou desative capacidades individuais.](roles-guide-edit-capability.png)

### 6. Guardar a função

Abra os pontos do painel e selecione **Guardar**.

![Escolha Guardar para guardar as alterações.](roles-guide-edit-save.png)

**Resultado esperado:** a lista mostra a descrição guardada. Os utilizadores com esta função recebem as suas permissões.

![A descrição atualizada aparece na linha da função.](roles-guide-edited-result.png)

## Dar a uma função as permissões de um plugin

Faça isto depois de instalar um plugin que acrescenta as suas próprias permissões. Elas aparecem num grupo com o nome do plugin.

1. Abra o menu de utilizador no canto inferior esquerdo, escolha **Definições** e selecione **Funções**.
2. Encontre a função, abra os pontos da sua linha e selecione **Editar**.
3. Desloque o painel até ao grupo com o nome do plugin.
4. Ative cada permissão do plugin de que a função precisa. Leia a descrição junto de cada interruptor.
5. Abra os pontos do painel e selecione **Guardar**.

**Resultado esperado:** as pessoas com esta função podem executar as ações do plugin que pedem estas permissões. Se o plugin só mostra a sua página a algumas permissões, passam a vê-la no menu principal.

Administrador recebe todas as permissões de um plugin quando o plugin é instalado. As outras funções não recebem nenhuma até as ativar.

## Eliminar uma função personalizada

Use esta tarefa apenas quando as pessoas devem perder as permissões concedidas pela função. Não pode eliminar funções do sistema.

Uma instalação que executou uma versão de desenvolvimento pode mostrar uma função **Reception**. Agora é uma função comum, por isso pode eliminá-la aqui quando ninguém precisar dela.

### 1. Escolher Eliminar

Encontre a função, abra os pontos da linha e selecione **Eliminar**.

![Eliminar está disponível para uma função personalizada.](roles-guide-delete-menu.png)

### 2. Confirmar a função e o efeito

Leia a confirmação. Os membros perdem as capacidades concedidas pela função. Selecione **Eliminar** para confirmar ou **Cancelar** para a manter.

![Confira o nome da função e o efeito nos membros antes de confirmar.](roles-guide-delete-confirm.png)

**Resultado esperado:** a função desaparece. Não pode anular a eliminação. Confira os utilizadores afetados após remover a função.

![A função eliminada deixa de aparecer na pesquisa.](roles-guide-deleted-result.png)

## Consultar funções num telemóvel

Use a mesma página Funções no telemóvel. Colunas largas podem exigir deslocação horizontal.

### 1. Pesquisar a função

Introduza o nome em **Pesquisar funções**.

![Pesquise funções no telemóvel. A tabela pode deslocar-se horizontalmente.](roles-guide-phone-search.png)

### 2. Abrir as definições

Selecione a linha da função. Desloque o painel para ler a descrição e as capacidades. Selecione **Fechar** no canto superior direito para regressar.

![O painel da função usa a largura do telemóvel. Desloque-o para consultar as capacidades.](roles-guide-phone-sheet.png)

## Prática opcional

Numa instalação de teste, crie a função `Documentation reader`. Selecione apenas Ver painéis. Acrescente Ver relatórios na tarefa de edição e elimine a função de prática quando terminar. Não a atribua a pessoal real.

## Antes de alterar o acesso

Administrador está bloqueado. As restantes funções do sistema podem ser editadas, mas não eliminadas. Não pode alterar um slug guardado.

Uma função personalizada criada com o slug de uma função do sistema, como `lab_technician`, bloqueia essa função do sistema. O CE não cria a função do sistema enquanto o slug estiver ocupado. `openldr roles doctor` indica essa função como BLOCKED e termina com o código 1. Passe as suas pessoas para outra função e elimine-a. O arranque seguinte cria a função do sistema.

Criar uma função não a atribui a ninguém. As atribuições são geridas em Utilizadores. Confira as pessoas afetadas antes de alterar ou eliminar uma função atribuída.

## Permissões dos plugins e Encontrar um paciente

As permissões de um plugin ficam nas funções que as têm quando o plugin é desativado ou removido. O seu grupo sai da página Funções, e as permissões deixam de abrir o que quer que seja. Guardar a função mantém-nas. Quando o plugin volta a ser instalado, o seu grupo regressa com os mesmos interruptores ativos. Para retirar uma permissão, desative-a enquanto o plugin está instalado. `openldr roles doctor` lista como mantidas as permissões que um plugin removido deixou.

**Encontrar um paciente** (`patients.find`), ou seja, encontrar um paciente, está no grupo **Pacientes**. Permite a uma página de plugin encontrar um paciente nas unidades da própria pessoa, por um identificador exato, ou pelo nome com a data de nascimento completa. Não abre o índice de pacientes. Uma pessoa cujos dados estão limitados a alguns locais mantém-na, e perde **Ver o índice de pacientes** (`patients.view`). Entre as funções do sistema, só Administrador a tem.

## Resolução de problemas

**A função está apenas de leitura.** Confira se abriu a função bloqueada Administrador e se a sua conta tem Gerir funções.

**Uma nova função não altera o acesso de ninguém.** Criá-la apenas guarda as permissões. Use Utilizadores para atribuir a função à pessoa pretendida.

**Falta o grupo de um plugin.** O plugin está desativado ou removido, ou não acrescenta permissões. Verifique Marketplace.

**Uma pessoa não vê um plugin no menu principal.** As suas funções não têm a permissão que o plugin pede, ou o seu layout não lista a página do plugin. Verifique as suas funções e depois a caixa do plugin em **Páginas de plugins** no seu layout (veja [Disposições](/docs/layouts)).

## Guias relacionados

[Começar aqui](/docs/start-here) explica a CLI instalada e de desenvolvimento. Utilizadores explica a atribuição de funções às pessoas.
