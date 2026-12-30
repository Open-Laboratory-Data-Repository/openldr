# Sincronização distribuída

Sincronização distribuída liga uma instalação de laboratório a uma instalação central do OpenLDR. O laboratório envia os registos clínicos. O central fornece a configuração e a terminologia partilhadas para leitura no laboratório.

Precisa de **Ver a sincronização** para ler estados e eventos. **Gerir a sincronização** permite configurar, gerir sites e decidir sobre divergências. O central inscreve laboratórios em Settings, Sites. O laboratório configura a ligação em Settings, Sincronização distribuída.

Para uma ligação real, obtenha o identificador do site, URL central, emissor OIDC, identificador do cliente e segredo único na inscrição central. Esta exige administração de clientes Keycloak. Mantenha os valores privados e use HTTPS.

As imagens mostram as definições reais e um central local deliberadamente indisponível. Os exemplos verificam a configuração e a consulta de falhas. Não mostram uma transferência bem-sucedida nem inventam credenciais de inscrição. Não precisa de ficheiros de exemplo.

## Inscrever o laboratório no central

O administrador central inscreve primeiro o laboratório. O operador do laboratório introduz depois os valores mostrados pelo central.

### 1. Abrir Sites no central

Abra **Definições** e depois **Sites**.

![O central gere os laboratórios inscritos em Definições, Sites.](sync-guide-sites.png)

### 2. Abrir Inscrever site

Abra o menu de pontos no canto superior direito da lista e selecione **Inscrever site**. Enquanto a lista estiver vazia, a página mostra também um botão **Inscrever site**.

Se o menu não tiver **Inscrever site**, a página indica que o registo de sites não está disponível com a configuração de início de sessão deste servidor. O central precisa então primeiro da administração de clientes Keycloak. Consulte [Resolução de problemas](#resolucao-de-problemas).

![Um central sem administração de clientes Keycloak indica que o registo de sites não está disponível.](sync-guide-admin-unavailable.png)

### 3. Preencher o site

Introduza um **ID do site** estável em minúsculas e o **URL central** público. **Nome (opcional)** ajuda a encontrar o site na lista. Para duas instalações no mesmo computador, consulte [Central no mesmo computador](#central-no-mesmo-computador).

### 4. Inscrever e copiar os valores

Selecione **Inscrever**. Copie o identificador do cliente, o segredo do cliente, o emissor OIDC e o URL central para um local privado. O segredo aparece apenas uma vez.

### 5. Fechar as credenciais

Selecione **Concluído**.

**Resultado esperado:** o laboratório aparece na lista Sites e tem os cinco valores de que o operador precisa: identificador do site, URL central, emissor OIDC, identificador do cliente e segredo do cliente.

## Introduzir os valores de inscrição no laboratório

Use os valores emitidos pelo administrador central. Os valores das capturas apontam apenas para um serviço local de teste inexistente.

### 1. Abrir Sincronização distribuída

No laboratório, abra **Definições** e depois **Sincronização distribuída**.

![O laboratório configura a ligação em Definições, Sincronização distribuída.](sync-guide-open.png)

### 2. Escolher Configurações

Mantenha o separador **Configurações**.

![Mantenha Configurações para configurar o laboratório.](sync-guide-settings.png)

### 3. Verificar Ativar sincronização

Mantenha **Ativar sincronização** desligado enquanto introduz os valores. Ative-o quando estiverem prontos. Desligado, mantém ambos os processos inativos.

![Ativar sincronização controla a execução dos processos de envio e receção.](sync-guide-enabled.png)

### 4. Escolher Direção

Use Enviar para a central apenas para dados do laboratório, Obter da central apenas para configuração partilhada ou **Bidirecional** para ambos.

![Escolha Enviar para a central, Obter da central ou Bidirecional.](sync-guide-direction.png)

### 5. Introduzir URL da central

Use o endereço público HTTPS fornecido na inscrição. A imagem usa um endereço local HTTP ausente e não representa uma configuração de produção.

![Use o endereço central acessível fornecido na inscrição. Esta imagem usa um endereço local de teste ausente.](sync-guide-central.png)

### 6. Introduzir ID do site

Use o identificador estável atribuído pelo central. Não invente outro identificador para um cliente inscrito.

![Use o identificador exato do site inscrito.](sync-guide-site.png)

## Introduzir as credenciais do site e guardar

Continue no separador Configurações. Use as credenciais fornecidas pelo central para este laboratório. Deixe um segredo existente vazio apenas para o manter.

### 1. Introduzir o emissor e o identificador do cliente

Copie **URL do emissor OIDC** e **ID do cliente** exatamente da inscrição central.

![Use o emissor OIDC e o identificador do cliente fornecidos pelo central.](sync-guide-issuer.png)

### 2. Introduzir o segredo único

Preencha **Segredo do cliente**. O campo está oculto e só permite escrita. A captura contém um valor fictício que não permite autenticar.

![Introduza o segredo único. Continua oculto. Este valor fictício é inutilizável.](sync-guide-secret.png)

### 3. Definir o intervalo

Escolha **Intervalo de sincronização (minutos)** entre 1 e 1440. A predefinição é 15.

![Escolha um intervalo de sincronização entre 1 e 1440 minutos.](sync-guide-interval.png)

Por baixo, ative **Manter uma ligação direta ao central** se este site tiver uma ligação estável. Os planos e as tarefas de utilizador do central chegam então em segundos, e não na sincronização seguinte. Para isso, o site mantém uma chamada aberta ao central. Cada alteração continua à espera da aprovação de um administrador do site. Desativado, as alterações chegam na sincronização seguinte. Definido pela linha de comandos com `openldr settings sync set liveLink true`, entra em vigor no próximo arranque do servidor.

### 4. Abrir as ações do separador

Ative Ativar sincronização quando estiver pronto. **Guardar** está no menu de pontos, à direita da barra de separadores. Enquanto houver alterações não guardadas, uma barra sob os separadores mostra também um botão **Guardar**.

![Os pontos da barra de separadores contêm Guardar.](sync-guide-actions.png)

### 5. Guardar a configuração

Selecione **Guardar** na barra ou no menu de pontos. Até guardar, nada nesta página se aplica, e o Studio pergunta antes de sair da página. As alterações iniciam, param ou reconfiguram os processos de imediato, sem reiniciar a API.

![Guardar aplica a configuração sem reiniciar a API.](sync-guide-save.png)

**Resultado esperado:** uma ligação válida consegue autenticar e transferir dados. Uma notificação de gravação prova que as definições foram aceites, não que o central foi alcançado.

Se o laboratório foi usado antes de ser ligado, a gravação dá o identificador do site a esses registos anteriores, e a notificação diz quantos serão enviados. A terminologia continua a ser do central e nunca é enviada.

## Ler a atividade real de sincronização

Use Atividade para determinar se a ligação guardada funciona.

### 1. Abrir Atividade

Selecione o separador **Atividade**. Leia os estados de envio e receção, Envios pendentes, Última verificação e Último sucesso.

![Atividade mostra o estado atual dos processos e os eventos.](sync-guide-activity.png)

### 2. Pedir um ciclo

Abra os pontos do separador e escolha **Sincronizar agora** para pedir um ciclo imediato. Não executa um ciclo com a sincronização desligada.

![Sincronizar agora pede um ciclo imediato.](sync-guide-now.png)

### 3. Ler a linha do evento

Leia o evento, a direção, o número de registos e o detalhe. Este exemplo regista uma falha real porque o central local não existe.

![O central local ausente produz um evento de falha real, não uma ligação bem-sucedida.](sync-guide-failed-row.png)

### 4. Abrir o evento

Selecione a linha para abrir o painel **Evento de sincronização**.

![Abra um evento para ler o erro completo e os metadados.](sync-guide-detail.png)

### 5. Ler o erro completo

Leia o erro e os metadados. Corrija o problema específico de ligação, identidade ou dados antes de repetir.

![Leia a falha de rede real antes de alterar as definições.](sync-guide-error.png)

**Resultado esperado:** uma ligação bem-sucedida mostra eventos com sucesso, cursores a avançar e menos registos em espera. O exemplo comprova apenas a visibilidade das falhas.

## Parar a sincronização e editar em segurança

Use o interruptor geral para suspender ambos os processos sem remover os valores de ligação guardados.

### 1. Guardar com Ativar sincronização desligado

Feche o evento, regresse a Configurações, desligue Ativar sincronização e abra os pontos para escolher Guardar.

![Guardar com Ativar sincronização desligado para ambos os processos.](sync-guide-disable-save.png)

### 2. Manter o segredo guardado ao editar

Reabra ou recarregue Configurações. O segredo continua vazio com a indicação de segredo guardado. Deixe-o vazio para o manter ao alterar outros campos.

![Um segredo guardado continua vazio ao editar outros campos.](sync-guide-secret-kept.png)

**Resultado esperado:** ambos os processos param. A ligação fictícia de teste permanece desligada após a demonstração.

## Usar as definições de sincronização num telemóvel

O formulário desloca-se verticalmente à largura de um telemóvel. Tabelas largas de eventos podem deslocar-se na sua própria área.

### 1. Ler os campos de ligação

Abra Sincronização distribuída, Configurações e desloque até ao campo necessário.

![Os campos de definições ficam empilhados à largura do telemóvel.](sync-guide-phone-settings.png)

### 2. Consultar Atividade

Use Atividade para o estado atual e os eventos. Abra uma linha para ler o detalhe completo.

![Atividade continua disponível num telemóvel.](sync-guide-phone-activity.png)

## Valores fornecidos pela inscrição central

Num central com administração de clientes Keycloak configurada, abra Sites, os pontos e Inscrever site. Indique um ID do site estável em minúsculas, um Nome opcional e a URL central pública. A inscrição cria um cliente sync-<siteId> e a associação site_id do token.

O resultado mostra o identificador e segredo do cliente, o emissor OIDC e a URL central. Copie o segredo em privado antes de fechar. Aparece apenas uma vez. Um segredo perdido exige Rodar segredo na linha do site e atualização no laboratório. Revogar elimina o cliente e marca o site como revogado.

A conta de serviço central precisa de manage-clients e view-clients no realm Keycloak.

## Ver o estado de cada site

No central, a informática vê o último relatório de cada site inscrito: a versão do OpenLDR, o tipo de instalação, os plugins e o estado da sincronização. Precisa de **Gerir os sites a partir do central**. A função Administrador tem-no. Só com essa permissão, Sites é uma lista só de leitura com o estado de cada site. Inscrever um site e mudar as credenciais precisam de **Gerir a sincronização**.

### 1. Abrir Sites no central

Abra **Definições** e depois **Sites**. A tabela mostra **Estado**, **Versão** e **Último relatório** de cada site.

### 2. Ler o distintivo de estado

- **Em bom estado**: o central recebeu um relatório há pouco, e o site não indica nenhum envio ou receção falhado, quarentena ou divergência.
- **A verificar**: um envio ou uma receção falhou depois do último sucesso, ou um registo está em quarentena ou em divergência.
- **Sem notícias**: nenhum relatório há mais de três intervalos de sincronização do site.
- **Nunca reportou**: o central ainda não tem nenhum relatório deste site.

### 3. Abrir o relatório

Abra o menu de pontos do site e escolha **Ver relatório**. O painel mostra a versão, a instalação, o último envio e a última receção com o erro, se houver, o que espera ser enviado, o disco livre, e os plugins e pacotes instalados.

**Resultado esperado:** um site com a sincronização ativa mostra a versão e um **Último relatório** recente. Um site só envia o relatório com a sincronização ativa: uma vez quando o OpenLDR arranca e depois uma vez por intervalo de sincronização.

## Definir o plano de um site

No central, a informática pode planear os plugins, os pacotes de conteúdo e as definições de sincronização de um site. Precisa de **Gerir os sites a partir do central**. Nada muda no site até o seu administrador aprovar o plano. O guia [Alterações do central](/docs/central-changes) mostra o lado do site.

### 1. Abrir o plano do site

Abra **Definições** e depois **Sites**. Abra o menu de pontos do site, escolha **Ver relatório** e depois o separador **Plano**.

### 2. Adicionar ou alterar o que o site deve ter

Abra o menu de pontos ao lado dos separadores e escolha **Adicionar plugin**, **Adicionar pacote de conteúdo** ou **Adicionar definição**. Escreva o ID e a versão, depois abra o menu de pontos dessa folha e escolha **Concluído**. Para alterar ou remover uma linha, use o menu de pontos da linha.

### 3. Guardar o plano

Abra o menu de pontos ao lado dos separadores e escolha **Guardar plano**.

**Resultado esperado:** Uma mensagem dá a nova revisão. **Resposta do site** mostra que o central espera que o site a aprove. Quando o site aprova ou recusa, a resposta aparece aqui em poucos segundos, com qualquer passo que falhou e o seu erro. Se o site não conseguir chegar ao central nesse momento, a resposta vem com a sincronização seguinte.

Para dar a um site o mesmo plano de outro, escolha **Copiar o plano de outro site** e escolha o site.

Para atualizar o OpenLDR no site, abra o menu de pontos ao lado dos separadores e escolha **Definir a versão do OpenLDR**. Escreva uma versão como `0.1.16`, ou deixe vazio para nenhuma. O site só atualiza depois de o administrador aprovar. Um plano nunca faz o OpenLDR voltar atrás.

Um plano não pode remover um plugin ou um pacote. Tirá-lo do plano deixa-o instalado no site.

## Pedir a um site que adicione ou reponha um utilizador

No central, a informática pode pedir a um site que adicione um utilizador, o desative ou reponha a sua palavra-passe. Precisa de **Gerir os sites a partir do central**. Nada acontece até o administrador do site aprovar o pedido.

### 1. Abrir os utilizadores do site

Abra **Definições** e depois **Sites**. Abra o menu de pontos do site, escolha **Ver relatório** e depois o separador **Utilizadores**.

### 2. Enviar um pedido

Abra o menu de pontos ao lado dos separadores e escolha **Adicionar utilizador**, **Desativar utilizador** ou **Repor a palavra-passe**. Escreva o nome de utilizador e, para um novo utilizador, a sua função no site. Abra o menu de pontos dessa folha e escolha **Enviar**. Uma desativação ou uma reposição pede primeiro confirmação.

### 3. Ler a nova palavra-passe

Quando o site aprovou um novo utilizador ou uma reposição, abra o menu de pontos do pedido e escolha **Mostrar palavra-passe**. Só a pessoa que o pediu a vê, uma única vez, dentro de 7 dias depois de o central receber a resposta do site. Uma desativação não tem palavra-passe.

**Resultado esperado:** O pedido mostra **A aguardar no site** até o administrador agir, depois **Feito**, **Recusado** ou **Falhou** com o motivo.

## Confiar no TLS central no servidor do laboratório

Aceitar um certificado autoassinado no navegador não o torna fiável para o servidor do laboratório. O servidor do laboratório mantém a sua própria lista.

No laboratório, abra **Definições** e depois **Rede**, e adicione o certificado do central. Compare a impressão digital com a que o administrador do central lhe der, depois guarde e reinicie o OpenLDR. O guia [Rede](/docs/network) tem os passos.

O certificado deve corresponder ao nome ou IP central, incluindo o Subject Alternative Name. Mantenha a validação normal de certificados.

Uma instalação feita antes da página Rede pode mostrar a lista como definida fora do OpenLDR. Nesse caso continua a confiar no ficheiro que a definição `NODE_EXTRA_CA_CERTS` indica, como antes. O guia de ambiente do site explica como a mover.

## Central no mesmo computador

Para um teste, o central e o laboratório podem ser duas instalações num só computador. Dentro do servidor do laboratório, `localhost` é o próprio laboratório, por isso o central não está lá. Use `host.docker.internal`, um nome deste computador. O certificado que o instalador cria para o central contém-no. Se o central usar um certificado seu, use antes um nome que esse certificado contenha e que o servidor do laboratório consiga contactar:

- No central, inscreva o site com o URL do central `https://host.docker.internal:<porta HTTPS do central>`.
- No laboratório, introduza esse URL do central. Em **URL do emissor OIDC**, use o da inscrição com `localhost` trocado por `host.docker.internal`.
- Confie no certificado do central no laboratório, como diz a secção acima.

Uma instalação feita antes de este nome existir pode não o conhecer no Linux, e a sincronização mostra então **fetch failed**. Execute de novo o instalador na pasta dessa instalação: ele atualiza o `docker-compose.yml` dessa instalação.

## Usar a CLI

Siga [Começar aqui](/docs/start-here) para configurar a CLI. Em `openldr_ce`, o central usa sync enroll, list, rotate e revoke. Estas credenciais são segredos reais. Não coloque os resultados em registos partilhados ou capturas.

No laboratório, settings sync show oculta o segredo guardado. Defina um campo de cada vez com settings sync set. Sincronização status e sync now consultam ou pedem processamento real. Se a última sincronização falhou, sync status mostra também quando falhou e o erro.

```shell
pnpm openldr settings sync show
pnpm openldr sync status
pnpm openldr sync now
pnpm openldr settings sync set enabled false
```

No central, sync health lista cada site com o seu estado, e sync site mostra o relatório de um site. Ambos precisam de **Gerir os sites a partir do central**.

```shell
pnpm openldr sync health
pnpm openldr sync site lab-a
```

No central, sync plan define e lê o plano de um site. Set substitui o plano inteiro.

```shell
pnpm openldr sync plan show lab-a
pnpm openldr sync plan set lab-a --plugin lab-bench@0.6.7 --pack lab-profile@0.1.0 --sync-interval 30
pnpm openldr sync plan copy lab-a lab-b
pnpm openldr sync plan set lab-a --plugin lab-bench@0.6.7 --openldr 0.1.16
```

No central, sync job envia e lê os pedidos de utilizador. Desativar e repor precisam de --force.

```shell
pnpm openldr sync job add-user lab-a ana --role lab-technician --name "Ana M"
pnpm openldr sync job disable-user lab-a ben --force
pnpm openldr sync job reset-password lab-a ana --force
pnpm openldr sync job list lab-a
pnpm openldr sync job list lab-a --offset 50
pnpm openldr sync job password lab-a 7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e
```

## Resolução de problemas

**A inscrição está indisponível.** Confira as capacidades de administração Keycloak central e as funções da conta de serviço. O OIDC genérico não cria clientes de sincronização.

**A autenticação falha.** Faça corresponder o site, o emissor, o identificador do cliente e o segredo atual à inscrição central. Renove um segredo perdido e atualize o laboratório.

**Erro de certificado.** Confira a confiança no servidor da API do laboratório e a correspondência do endereço do certificado. A exceção do navegador não configura o servidor.

**Atividade contém eventos failed, quarantined ou diverged.** Abra o evento e leia o motivo completo. Nem todas as falhas são problemas de rede. Resolva a condição indicada antes de repetir alterações.

**Envios pendentes continua elevado.** Leia Último sucesso e as falhas recentes. Sincronizar agora pede um ciclo sem provar o sucesso.

**Um site mostra Sem notícias.** Verifique no site que a sincronização está ativa e que a última sincronização correu bem. Um site numa versão mais antiga do OpenLDR não envia relatório, por isso mostra Nunca reportou.

## Guias relacionados

[Fornecedores de autenticação](/docs/auth-providers), [Variáveis de ambiente](/docs/environment) e [Definições](/docs/settings).
