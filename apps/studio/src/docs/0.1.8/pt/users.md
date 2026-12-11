# Utilizadores

Use Utilizadores para encontrar contas, atualizar perfis, atribuir um papel e controlar o acesso. Os papéis definem as permissões da conta. O painel Utilizadores seleciona um papel por pessoa.

Use as contas reais da equipa e decisões de acesso aprovadas. As imagens usam uma conta fictícia numa instalação de teste isolada. Não precisa de dados de exemplo.

Ver utilizadores permite consultar o diretório. Gerir utilizadores permite criar contas, alterar perfis e ativar ou desativar o acesso. Gerir funções permite atribuir papéis. Repor palavras-passe e Forçar o fim de sessão permitem as respetivas ações de segurança.

Criar contas, editar perfis do fornecedor, repor palavras-passe e terminar sessões do fornecedor exige administração de identidade configurada. Quando não está disponível, a página pede para contactar o administrador do fornecedor de identidade. Os controlos de papéis e acesso OpenLDR continuam disponíveis. Com o início de sessão próprio do OpenLDR, estas ações estão sempre disponíveis. Veja [Início de sessão e palavras-passe](/docs/sign-in).

Para instalação e linha de comandos, leia [Começar aqui](/docs/start-here). Para definir permissões dos papéis, leia [Papéis](/docs/roles).

## Criar uma conta de operador

Faça esta tarefa quando uma pessoa precisa do seu próprio acesso. Verifique o papel necessário antes de criar a conta.

### 1. Abrir Utilizadores

Selecione **Utilizadores** no menu principal.

![Selecione Utilizadores no menu principal.](users-guide-open-users.png)

### 2. Escolher Novo utilizador

Abra os pontos da página acima do diretório e selecione **Novo utilizador**. Se não estiver disponível, contacte o administrador do fornecedor de identidade.

![Abra o menu de pontos de Utilizadores.](users-guide-page-actions.png)

![Escolha Novo utilizador.](users-guide-new-user.png)

### 3. Introduzir o nome de utilizador

Introduza o nome de acesso da pessoa. O exemplo usa `documentation.operator`.

![Introduza o nome de utilizador da conta.](users-guide-username.png)

### 4. Escolher uma palavra-passe inicial

Introduza uma **Palavra-passe** inicial, ou deixe vazia e combine a ativação pelo fornecedor de identidade. Uma palavra-passe inicial exige alteração no próximo acesso. Partilhe as credenciais pelo processo aprovado. Com o início de sessão próprio do OpenLDR não há fornecedor. Uma conta criada sem palavra-passe não consegue iniciar sessão até repor a sua palavra-passe.

![Introduza uma palavra-passe inicial ou deixe vazia e combine a ativação pelo fornecedor.](users-guide-password.png)

### 5. Confirmar a palavra-passe

Se introduziu uma palavra-passe, repita-a em **Confirmar palavra-passe**.

![Introduza novamente a mesma palavra-passe inicial.](users-guide-confirm-password.png)

### 6. Escolher o papel

Selecione o papel que permite as ações necessárias à pessoa. As novas contas usam **Técnico de laboratório** por predefinição.

![Escolha o papel adequado. O exemplo usa Técnico de laboratório.](users-guide-choose-role.png)

### 7. Completar o perfil

Preencha os campos do formulário Utilizadores publicado. O formulário mostrado pede nome próprio, apelido e email. O seu pode ter outros campos. Um formulário publicado é opcional para criar contas.

![Complete o formulário Utilizadores publicado. Este formulário de teste pede nome e email.](users-guide-profile.png)

### 8. Criar a conta

Abra os pontos do painel e selecione **Criar**. Se a atribuição do papel falhar após guardar a conta, escolha um papel válido e tente novamente no mesmo painel.

![Abra os pontos do painel Novo utilizador.](users-guide-sheet-actions.png)

![Escolha Criar para guardar a conta e o papel.](users-guide-create-user.png)

**Resultado esperado:** o painel fecha e a conta aparece Ativo no diretório.

![A conta aparece Ativo com o nome e o email.](users-guide-created-result.png)

## Editar um perfil ou atribuir outro papel

Faça esta tarefa quando os dados ou as responsabilidades mudarem. Alterar o papel altera as permissões da pessoa.

### 1. Encontrar a conta

Pesquise por nome de utilizador, nome ou email. A pesquisa abrange todo o diretório.

![Pesquise em todo o diretório por nome de utilizador, nome ou email.](users-guide-search-user.png)

### 2. Abrir as ações

Selecione os pontos da conta certa.

![Abra os pontos do utilizador certo.](users-guide-row-actions.png)

### 3. Escolher Editar

Selecione **Editar**. Selecionar a linha abre o mesmo painel. Sem administração de identidade, o menu mostra **Editar função**.

![Escolha Editar para abrir o perfil e o papel.](users-guide-edit-user.png)

### 4. Atualizar o perfil

Edite os campos fornecidos pelo formulário Utilizadores. Não pode alterar o nome de utilizador aqui.

![Atualize os campos de perfil fornecidos pelo formulário Utilizadores.](users-guide-edit-profile.png)

### 5. Escolher o papel

Abra **Função** e selecione o papel necessário. O exemplo escolhe **Auditor do sistema**. A folha mostra um só papel. Se outros papéis foram adicionados com `openldr user assign-role`, guardar mantém-nos.

![Escolha outro papel. O exemplo muda para Sistema Auditor.](users-guide-change-role.png)

### 6. Guardar a conta

Abra os pontos do painel e selecione **Guardar**.

![Escolha Guardar no menu de pontos do painel.](users-guide-save-user.png)

**Resultado esperado:** o painel fecha e o diretório mostra o perfil guardado. Reabra a conta para consultar o papel guardado.

![O perfil guardado aparece na tabela Utilizadores.](users-guide-edited-result.png)

## Desativar o acesso de uma conta

Faça esta tarefa quando uma pessoa já não deve entrar. Não pode desativar a própria conta pelo menu da sua linha.

### 1. Escolher Desativar

Encontre a conta. Abra os pontos da linha e selecione **Desativar**.

![Escolha Desativar para o utilizador certo.](users-guide-disable-menu.png)

### 2. Confirmar a conta

Verifique o nome de utilizador na confirmação. Selecione **Desativar** para continuar.

![Confirme o nome da conta antes de selecionar Desativar.](users-guide-disable-confirm.png)

### 3. Abrir Estado

As contas desativadas desaparecem da lista Ativo predefinida. Abra **Estado**.

![Use Estado para encontrar uma conta desativada.](users-guide-status-filter.png)

### 4. Escolher Desativado

Selecione **Desativado**.

![Escolha Desativado.](users-guide-disabled-option.png)

**Resultado esperado:** a conta aparece com estado Desativado. Desativar o acesso mantém a conta e o perfil.

![A conta aparece com estado Desativado.](users-guide-disabled-result.png)

## Restaurar o acesso de uma conta

Faça esta tarefa quando uma pessoa desativada deve voltar a entrar.

### 1. Escolher Ativar

Encontre a conta com Estado em Desativado ou Todos os estados. Abra os pontos da linha e selecione **Ativar**.

![Escolha Ativar para restaurar o acesso da conta.](users-guide-enable-menu.png)

### 2. Confirmar a conta

Verifique o nome de utilizador e selecione **Ativar**.

![Verifique a conta e confirme Ativar.](users-guide-enable-confirm.png)

### 3. Voltar a Ativo

Abra **Estado** e escolha **Ativo**.

![Escolha Ativo para encontrar a conta ativada.](users-guide-active-option.png)

**Resultado esperado:** a conta volta à lista Ativo.

![A conta volta à lista Ativo.](users-guide-enabled-result.png)

## Repor uma palavra-passe

Faça esta tarefa quando uma conta precisa de uma nova palavra-passe. Exige administração de identidade e Repor palavras-passe.

### 1. Abrir Repor palavra-passe

Encontre a conta. Abra os pontos da linha e selecione **Repor palavra-passe**.

![Escolha Repor palavra-passe para a conta certa.](users-guide-reset-menu.png)

### 2. Introduzir uma nova palavra-passe

Introduza **Nova palavra-passe**. **Gerar** cria uma palavra-passe e preenche ambos os campos. O olho revela-a e Copy copia-a.

![Introduza uma nova palavra-passe. Gerar pode preencher ambos os campos.](users-guide-reset-new-password.png)

### 3. Confirmar a nova palavra-passe

Introduza a mesma palavra-passe em **Confirmar palavra-passe**. Gerar já preencheu este campo.

![Introduza novamente a mesma nova palavra-passe.](users-guide-reset-confirm-password.png)

### 4. Escolher se é temporária

Mantenha **Exigir alteração da palavra-passe no próximo início de sessão** selecionado para uma palavra-passe temporária. Desmarque apenas se a pessoa deve usar esta palavra-passe diretamente.

![Mantenha Require password change ligado para uma palavra-passe temporária, ou desligue quando adequado.](users-guide-reset-change.png)

### 5. Repor a palavra-passe

Selecione **Repor palavra-passe**. Partilhe a palavra-passe de forma segura pelo processo aprovado.

![Selecione Repor palavra-passe após verificar a escolha de alteração da palavra-passe.](users-guide-reset-submit.png)

**Resultado esperado:** a página confirma a reposição. Com a opção temporária predefinida, a pessoa tem de a alterar no próximo acesso.

![A página confirma a reposição da palavra-passe.](users-guide-reset-result.png)

## Terminar as sessões do fornecedor de um utilizador

Faça esta tarefa quando as sessões existentes do fornecedor devem terminar. Exige administração de identidade e Forçar o fim de sessão. Com o início de sessão próprio do OpenLDR, termina as sessões OpenLDR da pessoa.

### 1. Escolher Forçar término de sessão

Encontre a conta. Abra os pontos da linha e selecione **Forçar término de sessão**. Não pode aplicar esta ação à própria conta aqui.

![Escolha Forçar término de sessão para terminar as sessões do fornecedor deste utilizador.](users-guide-logout-menu.png)

### 2. Confirmar a conta

Verifique o nome de utilizador e selecione **Forçar término de sessão**.

![Confirme Forçar término de sessão para a conta certa.](users-guide-logout-confirm.png)

**Resultado esperado:** a página confirma o fim de todas as sessões. Esta ação não desativa a conta.

![A página confirma o fim de todas as sessões.](users-guide-logout-result.png)

## Criar uma chave de acesso para uma IA

Use isto quando um agente de IA ou um script tiver de correr comandos `openldr` com a sua própria conta. Age com a chave, sem nenhuma pessoa iniciar sessão. Isto exige Gerir utilizadores. Crie primeiro a conta da IA com **Criar uma conta de operador** acima. Deixe **Palavra-passe** em branco, e escolha o papel mais restrito que chega para o trabalho.

1. Selecione **Utilizadores** no menu principal.
2. Pesquise a conta da IA pelo nome de utilizador.
3. Abra os pontos da linha e selecione **Chaves de acesso**.
4. Abra os pontos no canto superior direito do painel e selecione **Nova chave**.
5. Escreva um nome em **Nome**, por exemplo `claude-test`.
6. Selecione **Expira em** e escolha o último dia em que a chave pode funcionar.
7. Abra os pontos de **Nova chave** e selecione **Criar chave**.
8. Selecione o botão de cópia ao lado de **Chave**, e cole a chave onde a IA a lê.

**Resultado esperado:** a chave aparece uma só vez, com "Esta chave não pode voltar a ser mostrada. Copie-a agora." A tabela lista a chave como Ativa, com o nome e os primeiros caracteres da chave.

Dê à IA a chave e o endereço do servidor. Só pode correr os comandos que o seu papel permite. Não pode correr os comandos que trabalham na própria base de dados, nem registar o trabalho em nome de outra pessoa. Cada comando que corre fica no registo Auditoria com a sua conta e o nome da chave. A página do site **Início de sessão do CLI e chaves de acesso** mostra como um programa usa a chave. Estes passos não foram verificados no ecrã. As etiquetas vêm dos textos do Studio.

A mesma chave serve também para uma aplicação de IA que fala com o OpenLDR através do MCP, no endereço `/api/mcp` do servidor. A página do site **Acesso de IA com MCP** mostra como a configurar.

## Revogar uma chave de acesso

Use isto quando o trabalho da IA terminar, ou quando uma chave possa ter sido divulgada.

1. Selecione **Utilizadores** no menu principal.
2. Pesquise a conta pelo nome de utilizador.
3. Abra os pontos da linha e selecione **Chaves de acesso**.
4. Encontre a chave pelo nome e pelos primeiros caracteres.
5. Abra os pontos no fim da linha da chave e selecione **Revogar**.
6. Confirme o nome da chave na confirmação e selecione **Revogar**.

**Resultado esperado:** o estado da chave passa a Revogada. Um programa que a use é recusado a partir da chamada seguinte. Um comando que já tenha iniciado continua até ao fim. Uma revogação não pode ser anulada. Crie uma chave nova se a IA voltar a precisar de acesso.

## Limitar os dados de um utilizador a alguns locais

Faça isto quando uma pessoa só deve ver números dos painéis da sua unidade, distrito ou região. É preciso a permissão de gerir funções.

1. Selecione **Utilizadores** no menu principal.
2. Encontre a conta, abra os pontos da linha e selecione **Editar**.
3. Selecione **Dados** e escolha **Limitado**.
4. Selecione **Adicionar uma região**, **Adicionar um distrito** ou **Adicionar uma unidade**, e escolha um local. Repita para cada local.
5. Abra os pontos no canto superior direito da folha e selecione **Guardar**.

**Resultado esperado:** a folha fecha. Na próxima vez que a pessoa entrar, os painéis contam apenas pedidos enviados dos locais listados, ou analisados neles. Escolha **Tudo** em **Dados** para tirar o limite.

Os locais vêm do registo de unidades, por isso são escolhidos, nunca escritos. Um distrito aparece com a sua região, porque duas regiões podem ter um distrito com o mesmo nome. Um limite lista no máximo 300 locais; para mais, escolha o distrito ou a região. **Limitado** sem nenhum local não mostra números nos painéis.

Um utilizador limitado perde estas permissões, seja qual for a sua função: relatórios, pacientes, consultas, exportações, fluxos de trabalho, conectores, auditoria, atividade, correções retidas, o registo de unidades e a sincronização. Não pode criar nem editar painéis, e um widget escrito em SQL mostra **Não disponível com o seu limite de dados**. Mantém os formulários. Num formulário, o limite decide a unidade que pode indicar e os registos que vê. Leia [Formulários](/docs/forms). O limite não cobre a pesquisa de pacientes dentro de um formulário. Nos pacientes, perde **Ver o índice de pacientes** (`patients.view`), **Ver identificadores de pacientes** (`patients.view_identifiers`) e **Gerir o índice de pacientes** (`patients.manage`). Mantém **Encontrar um paciente** (`patients.find`), ou seja, encontrar um paciente, quando a sua função lha dá. Uma página de plugin, como uma página de laboratório, pode então encontrar um paciente nas suas próprias unidades, por um identificador exato, ou pelo nome com a data de nascimento completa. Não pode percorrer a lista de pacientes. Leia [Funções](/docs/roles).

## Usar Utilizadores num telemóvel

Use o mesmo diretório e painel de conta no telemóvel. Colunas largas podem exigir deslocamento horizontal.

### 1. Encontrar a conta

Pesquise por nome de utilizador, nome ou email.

![Pesquise uma conta no telemóvel.](users-guide-phone-search.png)

### 2. Abrir a conta

Selecione a linha. Desloque o painel Utilizador para ler o perfil e o papel. Selecione **Fechar** no canto superior direito para voltar.

![O painel Utilizador usa a largura do telemóvel. Desloque para ler os campos do perfil.](users-guide-phone-profile.png)

## Enviar email de reposição quando o correio está configurado

Os pontos da conta também oferecem **Enviar e-mail de reposição**. Pede ao fornecedor de identidade para enviar uma ligação de reposição. Verifique primeiro o email e a configuração de envio do fornecedor. O teste documentado não enviou email. O início de sessão próprio do OpenLDR não tem email de reposição, por isso o Studio oculta aí esta ação.

## Prática opcional

Use uma instalação de teste e um operador fictício. Siga as tarefas com o seu nome de utilizador de teste e um email example.invalid. Não teste desativação, reposição de palavra-passe ou saída forçada na conta de outra pessoa sem autorização.

## Limites

Utilizadores não permite eliminar contas. Desative o acesso quando uma conta já não deve entrar. Os campos abaixo de Função dependem do formulário Utilizadores publicado. O OpenLDR não configura aqui o envio de email do fornecedor.

Uma chave só é mostrada uma vez, quando a cria. O Studio não guarda nenhuma cópia. Uma data de expiração significa o fim desse dia no fuso horário do seu navegador. Numa instalação Keycloak ou OIDC, dê os papéis à conta da IA aqui, em Utilizadores. Desativar a conta só no fornecedor de identidade não bloqueia as suas chaves. Desative-a aqui, ou revogue a chave.

## Resolução de problemas

**Novo utilizador ou as ações de palavra-passe não aparecem.** Leia o aviso acima do diretório. Peça ao administrador do fornecedor de identidade para configurar a administração de contas.

**A conta desaparece após mudar o estado.** Mude Estado para Ativo, Desativado ou Todos os estados para a encontrar.

**A conta foi guardada, mas a atribuição do papel falhou.** Mantenha o painel aberto, escolha um papel válido e guarde novamente. Não retire a última pessoa capaz de gerir papéis.

**Chaves de acesso não aparece nos pontos da linha.** Exige Gerir utilizadores. Peça a um administrador.

**O botão de cópia não copia.** Por HTTP simples noutro endereço, o navegador pode bloquear a cópia. Selecione a chave em **Chave** e copie-a à mão.

**A IA recebe "This account lacks the capability".** O seu papel não permite esse comando. Dê-lhe um papel que o permita, ou deixe a recusa.

**A chave não é criada.** O Studio mostra "Não foi possível criar a chave: create access key failed: name holds a control character, such as a tab or a line break". O nome tem uma tabulação ou uma quebra de linha no meio. Escreva o nome outra vez.

## Guias relacionados

Leia [Papéis](/docs/roles) para definir permissões. Leia [Começar aqui](/docs/start-here) para instalação e linha de comandos. O mesmo trabalho com contas faz-se na linha de comandos com `openldr user create`, `openldr user show` e `openldr user set-role`. A página CLI do site descreve-os.
