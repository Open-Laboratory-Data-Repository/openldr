# Marketplace

Use Marketplace para rever e instalar plugins, modelos de formulário, relatórios e pacotes de conteúdo. Os pacotes vêm de registos, listas de ficheiros fornecidas por um editor.

**Ver o marketplace** permite consultar pacotes disponíveis e instalados. **Gerir o marketplace** permite instalar, desativar, remover e gerir registos.

Comece pelo registo aprovado pela organização. Uma instalação nova inclui Default registry no GitHub. O servidor tem de chegar a esse registo para ler os pacotes.

As imagens usam um plugin de destino de treino assinado de um registo local de prática. Siga as mesmas tarefas com o pacote aprovado. Não precisa dos exemplos da documentação. A configuração de prática opcional está no fim.

## Encontrar o pacote

Verifique a origem e a finalidade antes de escolher um pacote. Instalar um plugin concede as capacidades declaradas.

### 1. Abrir Marketplace

Abra **Definições** e depois **Marketplace**.

![Abra Definições e depois Marketplace.](marketplace-guide-open.png)

### 2. Escolher Browse

Use **Explorar** para ver pacotes dos registos ativados.

![Browse lista os pacotes oferecidos pelos registos ativados.](marketplace-guide-browse.png)

### 3. Pesquisar o pacote

Introduza o identificador do pacote em Search. O exemplo fictício de prática usa `test-sink`.

![Pesquise pelo identificador do pacote.](marketplace-guide-search.png)

### 4. Escolher um tipo se for útil

Use **Todos os tipos** para limitar a lista a plugins, modelos de formulário, relatórios ou pacotes de conteúdo.

![Filtre por tipo quando precisar de um plugin, formulário, relatório ou pacote de conteúdo.](marketplace-guide-filter.png)

### 5. Verificar o cartão

Leia o identificador, a versão, o editor e o registo. Abra o cartão do pacote certo. Um cartão que mostra **Requer CE** e um intervalo de versões foi feito para uma versão mais recente do CE. Atualize o CE antes de o instalar.

![Leia o identificador, a versão, o editor e o registo do pacote.](marketplace-guide-card.png)

**Resultado esperado:** abre o detalhe do pacote. A abertura obtém a informação necessária às verificações de assinatura, permissões e compatibilidade.

## Ler o pacote antes de instalar

A verificação de assinatura confirma se o ficheiro corresponde à chave do editor. Decida se confia nesse editor e nas ações do pacote.

### 1. Verificar a assinatura

Leia **Verificado** ou a falha de verificação. Um cartão remoto mostra **Assinatura ainda não verificada** até o abrir. Abri-lo verifica a assinatura.

![Abrir os detalhes verifica a assinatura do editor.](marketplace-guide-signature.png)

### 2. Ler a descrição

Leia o que o pacote faz e a configuração necessária. Este pacote de treino não tem um destino real.

![Leia a descrição do pacote antes de instalar.](marketplace-guide-readme.png)

### 3. Ler permissões e requisitos

Verifique o editor, a versão selecionada, as permissões e a compatibilidade. A carregar permissions ou Permissões unavailable não significa que não pede permissões. Espere pelos detalhes confirmados.

Um pacote feito para uma versão mais recente do CE indica a versão do CE de que precisa, e Install fica desativado. Atualize primeiro o CE e depois instale-o.

![Leia a versão selecionada, as permissões e a compatibilidade.](marketplace-guide-permissions.png)

**Resultado esperado:** Install fica disponível apenas quando a versão selecionada passa as verificações exigidas. Selecionar outra versão reinicia as verificações.

## Aprovar e instalar um pacote

Faça esta tarefa apenas depois de rever o pacote selecionado e as capacidades.

### 1. Escolher Install

Abra os pontos do detalhe do pacote e selecione **Instalar**.

![Escolha Install após rever os detalhes.](marketplace-guide-install.png)

### 2. Rever a aprovação

Verifique a versão e **Capacidades solicitadas**. Um pacote de conteúdo mostra as etapas incluídas em alternativa.

![Reveja a versão e as capacidades pedidas antes de aprovar.](marketplace-guide-consent.png)

### 3. Aprovar esta instalação

Selecione **Aprovar e instalar** para avançar. Cancelar fecha a aprovação sem instalar.

![Aprovar e instalar autoriza apenas esta instalação revista.](marketplace-guide-approve.png)

### 4. Verificar Instalados

Use os pontos do detalhe e Voltar, depois escolha **Instalados**. Verifique o identificador instalado e o estado Ativo.

![Instalados lista o plugin guardado com o estado ativo.](marketplace-guide-installed.png)

**Resultado esperado:** o pacote está instalado nesta instância OpenLDR. A instalação não configura todas as dependências externas nem prova que o plugin importa os seus dados.

## Desativar ou ativar um plugin instalado

Desativar mantém os ficheiros e o registo instalado. Impede o carregamento do plugin.

### 1. Escolher Desativar

Em Instalados, abra o plugin. Abra os pontos e selecione **Desativar**.

![Desativar mantém o plugin instalado, mas impede o carregamento.](marketplace-guide-disable.png)

### 2. Ativar novamente quando adequado

Depois de desativar, abra os mesmos pontos dos detalhes e selecione **Ativar**. A ação muda após cada alteração bem-sucedida; pode manter os detalhes abertos.

![Ativar permite voltar a carregar o plugin instalado.](marketplace-guide-enable.png)

**Resultado esperado:** o plugin instalado pode voltar a carregar quando ativado. Isto não altera as definições de ligações externas.

## Atualizar um plugin instalado

Quando o Marketplace tem uma versão mais recente de um plugin instalado, o seu cartão mostra **Atualizar para** e a nova versão.

### 1. Abrir o plugin

Em **Explorar** ou **Instalados**, abra o cartão do plugin.

### 2. Escolher a atualização

Abra os pontos do detalhe e selecione **Atualizar para** a nova versão. Reveja as permissões da nova versão e aprove.

**Resultado esperado:** a nova versão fica ativa. A versão anterior continua instalada e aparece em **Versões instaladas**. Uma leitura ou verificação em curso continua. Se a nova versão ler outros dados, a leitura para e pede para ser lida de novo.

## Voltar a uma versão anterior

Faça-o quando uma nova versão causar um problema.

### 1. Abrir a versão anterior

Em **Instalados**, abra a versão anterior do plugin.

### 2. Escolher Rollback

Abra os pontos do detalhe e selecione **Rollback**.

**Resultado esperado:** a versão anterior volta a estar ativa. O cartão indica que a versão mais recente está disponível, sem pedir para atualizar.

## Remover um plugin instalado

Verifique os workflows e importações dependentes antes de remover um plugin.

### 1. Escolher Remover

Abra os pontos do detalhe do plugin instalado e selecione **Remover**.

![Remover desinstala este plugin.](marketplace-guide-remove.png)

### 2. Escolher o que manter

A folha de remoção lista as leituras e verificações em curso do plugin. A remoção para-as primeiro e espera até estarem paradas. Depois escolha o que manter:

- **Manter tudo.** Instale o plugin de novo mais tarde e continue onde parou. Os dados copiados continuam a ocupar espaço em disco, e a folha mostra quanto.
- **Manter definições, apagar dados copiados.** Liberta o disco. O acesso aos conectores e as definições do plugin ficam. Cada origem tem de ser adicionada e lida de novo, e as correções a pedidos retidos perdem-se.
- **Apagar tudo.** O servidor fica como se o plugin nunca tivesse sido instalado.

Os pedidos já guardados no OpenLDR nunca são apagados. São dados do laboratório, não do plugin.

![Escolha o que manter antes de remover o plugin.](marketplace-guide-remove-confirm.png)

### 3. Escolher Remover

Abra os pontos da folha e selecione **Remover**.

**Resultado esperado:** o plugin deixa de estar instalado e nada dele fica em curso. Se uma leitura não parar em dois minutos e meio, a folha diz qual, não remove nada, e pode tentar de novo. Na linha de comandos, `openldr plugin remove <id> --keep all|settings|nothing` faz o mesmo e recusa sem `--force` quando pararia ou apagaria alguma coisa.

## Adicionar um registo

Use o URL do registo ou a pasta do servidor fornecidos pela organização. Uma pasta de registo local contém diretórios de pacotes. Tem de estar acessível ao servidor OpenLDR. Um registo remoto é lido sem início de sessão nem token, por isso o URL tem de estar aberto a todos. Um repositório GitHub privado não pode ser um registo.

### 1. Abrir Registos

Escolha o separador **Registos**. Verifique as origens existentes antes de criar um duplicado.

![Registos lista as origens dos pacotes.](marketplace-guide-registries.png)

### 2. Escolher Adicionar registo

Abra os pontos da barra de separadores e selecione **Adicionar registo**.

![Escolha Adicionar registo nos pontos da barra de separadores.](marketplace-guide-add-registry.png)

### 3. Dar nome à origem

Introduza um **Nome** útil. O exemplo usa Example local registry.

![Use um nome que identifique o dono do registo.](marketplace-guide-registry-name.png)

### 4. Escolher o tipo

Escolha **Diretório local** para uma pasta no servidor da API ou **Remoto (HTTP)** para um registo web.

![Um registo local é uma pasta no servidor OpenLDR.](marketplace-guide-registry-type.png)

### 5. Introduzir a localização

Preencha **Location** com a pasta do servidor ou o URL base do registo. A imagem usa uma pasta de prática isolada. Numa instalação Docker, o servidor da API é um contentor. Coloque a pasta do registo dentro da pasta `data` da pasta de instalação (a que tem `docker-compose.yml`). O contentor vê essa pasta como `/data`, por isso `data/registry` no computador é `/data/registry` em **Location**.

![Introduza a pasta visível para o servidor da API, não a do portátil.](marketplace-guide-registry-location.png)

### 6. Guardar a origem

Abra os pontos do painel e selecione **Guardar**.

![Guardar adiciona o registo.](marketplace-guide-registry-save.png)

**Resultado esperado:** o registo ativado aparece na lista. Os pacotes disponíveis aparecem em Browse. Uma pasta do portátil não fica automaticamente visível para um servidor ou contentor.

![O registo local aparece na lista e está ativado.](marketplace-guide-registry-saved.png)

## Alterar um registo

Um registo desativado deixa de fornecer pacotes disponíveis. Não desinstala os pacotes já instalados.

### 1. Escolher Editar

Abra os pontos da linha do registo e selecione **Editar**.

![Editar altera o nome, o tipo, a localização ou a ativação de um registo.](marketplace-guide-registry-edit.png)

### 2. Verificar as definições e Ativado

Atualize o nome, o tipo, a localização ou o estado Ativado. Guarde pelos pontos do painel. Feche sem Guardar para descartar alterações.

![Verifique a localização guardada e Ativado antes de alterar um registo.](marketplace-guide-registry-settings.png)

## Rever pacotes num telemóvel

Os mesmos separadores e ações estão disponíveis no telemóvel.

### 1. Ler um cartão de pacote

Pesquise em Browse e abra o cartão certo. Os cartões ficam empilhados verticalmente.

![Os cartões de Browse ficam empilhados na largura do telemóvel.](marketplace-guide-phone.png)

### 2. Rever a versão e as permissões

Leia os detalhes acima da descrição e desça para as restantes secções.

![A versão e as permissões aparecem antes da descrição no telemóvel.](marketplace-guide-phone-details.png)

## Pacotes de conteúdo e outros tipos de pacote

Um pacote de conteúdo aplica as etapas declaradas por ordem. Reveja a lista e as contagens antes de instalar. Pode atualizar sistemas de códigos, conjuntos de valores, unidades, associações e consultas com nome. Uma nova tentativa pode substituir uma consulta alterada localmente. Um pacote também pode criar uma função, uma disposição da barra lateral e formulários. O guia [Pacotes de perfil](/docs/profile-packs) explica esses passos.

Se um pacote falhar durante a aplicação, as etapas anteriores podem ficar guardadas. Leia Falhou at step N e o erro, corrija a causa e escolha Install novamente. Um pacote recusa assinaturas inválidas e verificações prévias com falha antes de escrever.

**Desanexar** esquece o registo de um modelo de formulário instalado, mantendo os dados criados. Não é uma desinstalação. Um pacote de conteúdo instalado oferece antes **Remover**. Apaga as funções e as disposições que o pacote criou e mantém os formulários e os dados de referência. Os plugins oferecem Remover. Uma versão antiga de plugin instalada pode oferecer Rollback. Estas opções dependem do tipo selecionado e das versões instaladas.

Um pacote cujos detalhes não carregam mantém a instalação desativada. Verifique a disponibilidade do registo antes de repetir. O teste documentado exercitou o percurso de plugin. Não aplicou pacotes de conteúdo nem reverteu uma versão antiga de plugin.

## Usar um pacote local pela CLI

Siga [Começar aqui](/docs/start-here) para configurar a CLI. Em `openldr_ce`, a instalação pela CLI envia um diretório de pacote da sua máquina para o servidor em execução, por isso inicie sessão primeiro. Verifique e simule antes de aplicar um pacote aprovado.

Para instalar a partir dos registos que o Studio consulta, liste-os com `market browse` e instale pelo identificador com `market add`. Acrescente `--registry <nome>` quando mais de um registo tem o pacote. Um pacote feito para uma versão mais recente do CE aparece com a versão do CE de que precisa, e `market add` recusa-o. Um servidor em execução carrega um plugin instalado pela CLI depois de reiniciar.

```shell
pnpm openldr market list
pnpm openldr market browse
pnpm openldr market add <bundle-id> --dry-run
pnpm openldr market add <bundle-id> --approve
pnpm openldr market verify <bundle-directory>
pnpm openldr market install <bundle-directory> --dry-run
pnpm openldr market install <bundle-directory>
pnpm openldr market disable <plugin-id>
pnpm openldr market remove <plugin-id>
```

## Prática opcional com um destino de treino local

Use registos e pacotes aprovados no trabalho normal. O [manifesto de prática](https://openldr.online/docs-samples/user-guide/marketplace/manifest.json) opcional pertence a um pacote de treino assinado. Não tem dados clínicos e não envia nada para um destino real.

Numa cópia do código numa instalação temporária, `pnpm build:test-sink` e `pnpm make:docs-marketplace-bundle` criam o pacote de treino do repositório. Use a pasta gerada nesse servidor como registo local. As raízes locais contêm diretamente os diretórios dos pacotes. O formato do índice HTTP é diferente.

As imagens usam uma pasta de prática gerada separada. Não trate a chave do editor de teste como uma decisão de confiança para produção.

## Resolução de problemas

**Browse está vazio.** Limpe Search e o filtro de tipo. Verifique os registos ativados e o acesso da API à pasta ou URL. Use os pontos da barra de separadores e Atualizar após alterar origens.

**Falta um pacote local.** Aponte o registo para o diretório cujos filhos imediatos são diretórios de pacotes legíveis, cada um com manifesto e conteúdo.

**Permissões indisponíveis.** Não foi possível obter os detalhes do pacote. Isto não prova uma lista de permissões vazia.

**A aprovação continua aberta após um erro.** Leia a notificação. Corrija os requisitos indicados de armazenamento, compatibilidade, assinatura ou outros antes de repetir.

**Um plugin está instalado, mas falta noutro local.** Confirme que está ativado e declara o importador, a página ou a capacidade esperada. Para cartões e painéis, veja [Cartões e painéis de plugins](/docs/plugin-sites).

## Guias relacionados

[Conectores](/docs/connectors) explica os destinos dos plugins. [Formulários](/docs/forms) explica a edição de formulários. [Cartões e painéis de plugins](/docs/plugin-sites) explica os locais opcionais dos plugins. Os registos também se listam, adicionam e alteram na linha de comandos com `openldr market registry list`, `add` e `set`. A página CLI do site descreve-os.
