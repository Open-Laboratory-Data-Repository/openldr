# Formulários

Formulários permite ao pessoal introduzir dados em formulários publicados. Os autores usam o construtor para escolher campos, pré-visualizar e publicar versões.

Use os seus pacientes, testes ativos do catálogo e um formulário aprovado. As imagens mostram registos fictícios e Example request form numa instalação de teste isolada. Não precisa de ficheiros de exemplo da documentação.

Usar formulários permite ler definições. Submeter formulários permite recolher dados. Editar formulários permite alterar o desenho e Publicar formulários publicá-lo. Para escrever dados, o formulário também precisa de uma configuração de envio válida e de um workflow ativo para os dados recebidos.

Os formulários Rascunho e Arquivado continuam a abrir com Ver/Executar. Submeter está desativado até ao estado Publicado. Pré-visualizar no construtor permite experimentar o desenho sem guardar uma resposta.

Os números de versão nas imagens são exemplos. Cada publicação guarda um instantâneo e recebe o número seguinte. Os seus números dependem do histórico de publicação. Leia [Começar aqui](/docs/start-here) para a instalação e a CLI.

## Escolher o paciente, teste e amostra de um pedido

Use esta tarefa para registar um pedido pretendido no formulário publicado Lab order. Use o paciente e os testes adequados ao pedido.

### 1. Abrir Formulários

Selecione **Formulários** no menu principal.

![Formulários está no menu principal à esquerda.](forms-guide-open-page.png)

### 2. Abrir Lab order

Abra os pontos da linha **Lab order** e selecione **Ver/Executar**.

![Use os pontos da linha Lab order para abrir a página de recolha.](forms-guide-order-row-actions.png)

![Ver/Executar abre o formulário publicado para introduzir dados.](forms-guide-order-run.png)

### 3. Pesquisar o paciente

Em **Patient**, pesquise pelo nome ou identificador do paciente.

![Pesquise o paciente real pelo nome ou identificador.](forms-guide-order-patient-search.png)

### 4. Selecionar o paciente

Confira o registo correspondente e selecione o paciente correto.

![Selecione o paciente correto nos resultados.](forms-guide-order-patient-choice.png)

### 5. Pesquisar o teste

Em **Tests**, pesquise o teste pedido no catálogo. A lista usa testes ativos neste laboratório.

![Tests lista os testes do catálogo ativos neste laboratório.](forms-guide-order-test-search.png)

### 6. Escolher o teste

Selecione o teste pedido. Repita apenas quando o pedido precisar de outro teste.

![Escolha o teste do catálogo pedido para este paciente.](forms-guide-order-test-choice.png)

### 7. Abrir os detalhes

Em **Results**, selecione a linha do teste escolhido para abrir os detalhes.

![Abra a linha do teste em Results para completar a amostra e os detalhes do resultado.](forms-guide-order-test-details.png)

### 8. Escolher a amostra

Selecione o tipo de amostra registado para este teste na lista configurada.

![Selecione o tipo de amostra usado neste teste.](forms-guide-order-specimen.png)

**Resultado esperado:** os detalhes do teste contêm a amostra escolhida. O pedido ainda não foi enviado.

## Rever e enviar o pedido de laboratório

Continue após escolher o paciente, testes e detalhes da amostra. Preencha os outros campos obrigatórios antes de enviar.

### 1. Fechar os detalhes do teste

Selecione **Fechar** no canto superior direito do painel de detalhes.

![Fechar regressa ao pedido com a amostra escolhida.](forms-guide-order-details-close.png)

### 2. Escolher a prioridade

Escolha a **Priority** registada. A imagem usa **Routine**.

![Escolha a prioridade deste pedido. O exemplo usa Routine.](forms-guide-order-priority.png)

### 3. Rever o pedido e abrir as ações

Confira o paciente, testes e amostras e abra os pontos no canto superior direito.

![Reveja o pedido e abra o menu de pontos.](forms-guide-order-submit-actions.png)

### 4. Enviar o pedido pretendido

Selecione **Submeter** uma vez. Aguarde o resultado. Não envie novamente apenas para confirmar o sucesso.

![Submeter escreve uma resposta do formulário. Use-o uma vez para este pedido pretendido.](forms-guide-order-submit.png)

**Resultado esperado:** **Resposta registada.** confirma a resposta guardada. As respostas ficam no ecrã. Outro Submeter é outra escrita. Use-o apenas para um envio pretendido.

![Response captured confirma a resposta enviada. Envie novamente apenas para outro pedido pretendido.](forms-guide-order-result.png)

## Preencher um formulário no seu próprio local

Faça isto quando a sua conta estiver limitada a um local ou a alguns locais. Um administrador define esse limite em [Utilizadores](/docs/users).

1. Selecione **Formulários** no menu principal.
2. Abra os pontos da linha do formulário e selecione **Ver/Executar**.
3. Verifique o campo da unidade. Se o seu limite abrange uma só unidade, ela já está preenchida e não a pode alterar.
4. Se o seu limite abrange várias unidades, abra o campo da unidade e escolha uma delas.
5. Preencha os outros campos.
6. Abra o menu de pontos no canto superior direito e selecione **Submeter**.

**Resultado esperado:** aparece **Resposta registada.** e o registo fica listado em **Registos**.

O servidor volta a verificar a unidade quando submete. Um formulário nunca é guardado para uma unidade fora do seu limite.

## Ver os registos de um formulário

Cada submissão de um formulário cria um registo. O separador **Registos** lista-os, do mais recente para o mais antigo. Precisa de **Usar formulários** e de poder abrir o formulário.

1. Selecione **Formulários** no menu principal.
2. Abra os pontos da linha do formulário e selecione **Ver/Executar**.
3. Selecione o separador **Registos**, ao lado de **Novo registo**.
4. Escreva o início de um número de requisição em **Pesquisar requisição**.
5. Abra a lista que mostra **Qualquer estado** e escolha **Ativo**, **Não totalmente guardado** ou **Introduzido por erro**.
6. Abra a lista que mostra **Qualquer pessoa** e escolha quem fez o registo.
7. Selecione a linha do registo.

**Resultado esperado:** abre-se um painel com todas as respostas do registo, só de leitura, e com quem o fez e quando.

As colunas são **Requisição**, **Resumo**, **Introduzido em** e **Por**. Num telemóvel, **Por** fica oculta. **Qualquer pessoa** oferece só as pessoas cujos registos já viu nesta visita.

Se a sua conta não tem limite de dados, vê todos os registos do formulário. Se está limitado a um local, vê os registos das unidades do seu limite e os registos que fez. Um registo num formulário sem campo de unidade é visto por quem o fez e pelos utilizadores sem limite.

## Corrigir um número de requisição repetido

Um número de requisição só pode ser usado uma vez por formulário e por unidade. Se submeter um número que já está em uso, nada é guardado. Aparece uma mensagem como esta por baixo do campo do número de requisição:

`CS-0001 já foi introduzido em 22 de nov. de 2026 às 13:50 por aisha.`

1. Selecione **Ver esse registo** no fim da mensagem.
2. Comparar esse registo com o pedido que tem à sua frente.
3. Se for o mesmo pedido, feche o painel e pare. Já está guardado.
4. Se escreveu mal o número, corrija-o no campo do número de requisição.
5. Abra o menu de pontos no canto superior direito e selecione **Submeter**.

**Resultado esperado:** aparece **Resposta registada.** A mensagem desaparece logo que altera o número.

As suas respostas ficam no ecrã depois da recusa, por isso não precisa de as escrever de novo. Se o registo antigo é que está errado, peça a quem pode marcar registos por erro que o marque. O número dele fica livre e pode submeter o seu. A mensagem está na sua língua. A data e a hora são a hora local do seu navegador. A CLI `openldr` dá a mesma mensagem em inglês, com a hora no fuso horário do laboratório quando está definido, senão UTC.

Dois formulários podem usar o mesmo número, e duas unidades também. Um formulário sem campo de número de requisição não verifica repetições.

## Marcar um registo como introduzido por erro

Faça isto quando um registo não devia ter sido guardado, por exemplo um paciente errado ou um pedido introduzido duas vezes. Precisa de **Marcar registos como introduzidos por erro**. As funções Administrador e Gestor do laboratório têm esta permissão.

1. Abra o separador **Registos** do formulário.
2. Encontre o registo com **Pesquisar requisição**.
3. Abra os pontos da linha do registo e selecione **Marcar como introduzido por erro**.
4. Escreva em **Motivo** porque é que o registo está errado.
5. Selecione **Marcar como introduzido por erro**.

**Resultado esperado:** uma mensagem diz `<número> está marcado como introduzido por erro.` A linha fica na lista, riscada, com **Introduzido por erro** por baixo do resumo.

Esta ação não pode ser anulada. O registo fica guardado, e o painel mostra **Marcado por**, **Marcado em** e **Motivo**. O pedido, as amostras e os resultados que o registo guardou também são marcados. O número de requisição pode voltar a ser usado. O motivo é obrigatório e tem no máximo 500 caracteres. Cada marcação fica gravada em **Auditoria**.

Hoje, um pedido marcado ainda conta nos relatórios e nos painéis. Nenhum relatório o exclui por enquanto.

## Escolher as respostas que a lista de registos mostra

A coluna **Resumo** mostra até três respostas de cada registo. Se nenhum campo for escolhido, mostra os três primeiros campos de primeiro nível respondidos, sem o número de requisição. Um campo dentro de um grupo nunca aparece aí.

1. Abra o formulário no construtor.
2. Selecione o controlo de edição do campo.
3. Ative **Mostrar na lista de registos**.
4. Abra os pontos do editor de campo e selecione **Guardar**.
5. Repita para cada campo que quiser. Pode escolher quantos quiser, mas a lista mostra os três primeiros que têm resposta.
6. Abra os pontos do construtor e selecione **Guardar rascunho** e depois **Publicar**.

**Resultado esperado:** os novos registos mostram as respostas escolhidas em **Resumo**. Os registos guardados antes mantêm o resumo que tinham.

## Começar o desenho de um formulário de pedido

Use esta tarefa quando um formulário existente não recolhe a informação necessária ao workflow. O construtor escolhe uma versão do formato de dados de saúde FHIR e um tipo de recurso.

### 1. Escolher Novo

Em Formulários, abra os pontos no canto superior direito e selecione **Novo**.

![O menu de pontos de Formulários contém Novo.](forms-guide-page-actions.png)

![Novo abre Construtor de Formulários.](forms-guide-new-menu.png)

### 2. Dar nome ao formulário

Introduza um nome que descreva a tarefa. O exemplo usa `Example request form`.

![Dê nome ao formulário segundo a tarefa que vai servir.](forms-guide-builder-name.png)

### 3. Escolher a versão FHIR

Abra **Versão FHIR** e escolha a versão exigida pelos registos. O exemplo seleciona **R4 (a mais comum)**.

![Escolha a versão FHIR dos recursos de destino. Este exemplo usa R4.](forms-guide-builder-fhir-version.png)

### 4. Escolher o tipo de recurso

Abra **Tipo de recurso**, encontre **ServiceRequest** e selecione-o para este exemplo de pedido.

![Selecione ServiceRequest para construir um formulário de pedido.](forms-guide-builder-resource.png)

**Resultado esperado:** o pacote inicial disponível abre para escolher os campos.

## Escolher campos do pacote inicial e guardar um rascunho

Mantenha no pacote inicial os campos necessários. Este exemplo mantém Patient, Tests, Results, Priority e Reference Number. O seu workflow pode precisar de mais campos.

### 1. Desmarcar Requesting Clinician neste exemplo

Desmarque **Requesting Clinician** quando este formulário de exemplo não o recolhe.

![Desmarque Requesting Clinician se o formulário de exemplo não precisar dele.](forms-guide-pack-clinician.png)

### 2. Desmarcar Clinical Notes neste exemplo

Desmarque **Clinical Notes**. Mantenha-o no seu formulário se o workflow precisar dele.

![Desmarque Clinical Notes se o formulário de exemplo não precisar dele.](forms-guide-pack-notes.png)

### 3. Desmarcar Referring Facility neste exemplo

Desmarque **Referring Facility** para o exemplo de cinco campos.

![Desmarque Referring Facility se o formulário de exemplo não precisar dele.](forms-guide-pack-facility.png)

### 4. Desmarcar Order rejection neste exemplo

Desmarque **Order rejection** neste exemplo.

![Desmarque Order rejection se o formulário de exemplo não precisar dele.](forms-guide-pack-rejection.png)

### 5. Verificar a seleção restante

Confira que **Patient**, **Tests**, **Results**, **Priority** e **Reference Number** continuam selecionados. O pacote ilustrado indica **5 of 9 selected**.

![Mantenha os campos necessários. Este exemplo mantém Patient, Tests, Results, Priority e Reference Number.](forms-guide-pack-choices.png)

![Cinco campos continuam selecionados neste exemplo.](forms-guide-pack-selected-count.png)

### 6. Acrescentar os campos

Abra os pontos do pacote e selecione **Add 5 fields**.

![O pacote inicial tem o próprio menu de pontos.](forms-guide-pack-actions.png)

![Acrescente os cinco campos escolhidos ao novo formulário.](forms-guide-pack-add.png)

### 7. Guardar o rascunho

Abra os pontos do construtor no canto superior direito e selecione **Guardar rascunho**.

![Abra Ações do construtor para pré-visualizar e guardar.](forms-guide-builder-actions-step-7.png)

![Guardar rascunho guarda o desenho atual sem o publicar.](forms-guide-draft-save.png)

**Resultado esperado:** a definição fica guardada como Rascunho. Guardar o desenho não envia respostas nem o publica.

![O construtor lista os campos acrescentados do pacote.](forms-guide-builder-fields.png)

## Alterar o texto do campo de referência

Use esta tarefa para usar termos reconhecidos pelo pessoal. O exemplo muda Reference Number para Requisition reference.

### 1. Abrir o editor do campo

Selecione Editar no campo **Reference Number** do construtor.

![Abra Reference Number para alterar o nome visível.](forms-guide-field-open.png)

### 2. Alterar Rótulo apresentado

Em **Rótulo apresentado**, introduza `Requisition reference`.

![Rótulo apresentado altera o texto visto pela pessoa que introduz dados.](forms-guide-field-label.png)

### 3. Introduzir uma indicação

Em **Texto de exemplo**, introduza `Enter the requisition number`. Esta indicação aparece no campo vazio.

![Texto de exemplo fornece uma indicação curta num campo vazio.](forms-guide-field-placeholder.png)

### 4. Verificar Obrigatório

Mantenha **Obrigatório** desligado quando a resposta for opcional. Ative-o apenas quando o workflow exigir uma resposta.

![Obrigatório torna a resposta obrigatória. Deixe-o desligado num campo opcional.](forms-guide-field-required.png)

### 5. Verificar Ativo

Mantenha **Ativado** ativo para mostrar o campo e recolher uma resposta.

![Ativo controla a apresentação do campo e a recolha de uma resposta.](forms-guide-field-enabled.png)

### 6. Aplicar a alteração do campo

Abra os pontos do editor do campo e selecione **Guardar**. A alteração aplica-se ao desenho atual do construtor.

![Ações do campo contém Guardar e Cancelar.](forms-guide-field-actions.png)

![Guardar aplica as alterações do campo ao desenho atual.](forms-guide-field-save.png)

**Resultado esperado:** a lista mostra Requisition reference. Use Guardar rascunho ou Publicar do construtor para guardar o formulário alterado.

![A lista de campos usa o novo nome visível.](forms-guide-field-updated.png)

## Experimentar o desenho sem recolher dados

Use Pré-visualizar para consultar o desenho atual antes de publicar. As respostas de exemplo não se tornam respostas enviadas.

### 1. Abrir Pré-visualizar

Abra os pontos do construtor e selecione **Pré-visualizar**.

![Abra Ações do construtor para pré-visualizar e guardar.](forms-guide-builder-actions-step-1.png)

![Preview abre o desenho atual sem enviar dados.](forms-guide-preview-menu.png)

### 2. Abrir Ações da pré-visualização

Selecione os pontos no cabeçalho do painel Pré-visualização.

![Ações da pré-visualização contém Preencher exemplo e Repor.](forms-guide-preview-actions.png)

### 3. Preencher respostas de exemplo

Selecione **Preencher exemplo**.

![Preencher exemplo fornece respostas de demonstração sem guardar uma resposta.](forms-guide-preview-fill.png)

### 4. Ler a pré-visualização

Confira o texto, os campos e as respostas de exemplo. O exemplo mostra o campo Requisition reference.

![Preview mostra o formulário com respostas de exemplo.](forms-guide-preview-filled.png)

### 5. Limpar as respostas de exemplo

Abra novamente Ações da pré-visualização e selecione **Repor**.

![Repor limpa as respostas de demonstração.](forms-guide-preview-reset.png)

### 6. Fechar Pré-visualizar

Selecione **Fechar** no canto superior direito para regressar ao construtor.

![Fechar regressa ao construtor.](forms-guide-preview-close.png)

**Resultado esperado:** regressa ao mesmo desenho. Preencher exemplo e Repor não enviaram respostas nem guardaram a definição.

## Guardar e publicar o desenho revisto

Use esta tarefa quando o desenho estiver pronto. Publicar guarda o desenho atual e cria um instantâneo numerado.

### 1. Guardar o rascunho editado

Abra os pontos do construtor e selecione **Guardar rascunho**.

![Guardar rascunho guarda o desenho atualizado sem o publicar.](forms-guide-draft-save-edited.png)

### 2. Publicar o desenho

Abra novamente os pontos do construtor e selecione **Publicar**.

![Publicar guarda o desenho e cria uma versão publicada.](forms-guide-publish-menu.png)

### 3. Ler a versão publicada

Confira o estado publicado e o número de instantâneo gerado no cabeçalho. Não pode escrever esse número.

![O cabeçalho mostra o estado publicado e o número de versão.](forms-guide-published-version.png)

**Resultado esperado:** a lista Formulários indica Publicado. O envio continua a exigir respostas válidas e um workflow de recolha configurado.

![O novo formulário aparece como Publicado na lista.](forms-guide-published-row.png)

## Comparar uma indicação alterada com uma versão publicada

Use esta tarefa antes de publicar uma alteração posterior. O exemplo muda apenas a indicação do campo de referência. O nome visível já corresponde à versão publicada.

### 1. Alterar a indicação

Abra o editor de Requisition reference. Altere **Texto de exemplo** para `Enter the reference from the paper form` e use os pontos do campo para Guardar.

![Faça a alteração a comparar. O exemplo muda a indicação do campo.](forms-guide-version-draft-change.png)

### 2. Abrir Comparar

Abra os pontos do construtor e selecione **Comparar**.

![Comparar lê as diferenças entre versões e o rascunho atual.](forms-guide-compare-menu.png)

### 3. Escolher a versão à esquerda

Abra o seletor esquerdo e escolha o instantâneo publicado a comparar. O exemplo seleciona **v1**.

![Escolha a versão publicada do lado De.](forms-guide-compare-from.png)

![Selecione a versão de referência para comparar.](forms-guide-compare-from-version.png)

### 4. Verificar a versão à direita

Mantenha **Rascunho atual** no seletor direito para comparar o desenho atual do construtor. Também pode escolher outra versão publicada.

![O lado To pode ser Rascunho atual ou outra versão publicada.](forms-guide-compare-to.png)

### 5. Ler a diferença indicada

O exemplo indica uma propriedade de campo alterada, **Field reference-number · placeholder**. Não indica alteração do nome visível.

![Leia as diferenças antes de decidir publicar ou restaurar.](forms-guide-compare-result.png)

### 6. Fechar Comparar com Escape

Prima Escape para regressar ao construtor. Fechar Comparar não guarda nem publica o desenho alterado.

![Escape regressa ao construtor sem alterar uma versão guardada.](forms-guide-compare-close.png)

**Resultado esperado:** reviu a diferença mantendo a edição atual no construtor.

## Guardar e publicar uma alteração posterior

Use esta tarefa após comparar uma alteração com uma versão publicada.

### 1. Guardar o rascunho alterado

Abra os pontos do construtor e selecione **Guardar rascunho**.

![Guarde a alteração revista em rascunho antes de publicar.](forms-guide-changed-save-draft.png)

### 2. Verificar o estado Rascunho

Se o conteúdo guardado diferir do publicado, o formulário passa a **Rascunho**. Ver/Executar continua a abri-lo, mas Submeter fica desativado até publicar.

![Alterar o conteúdo publicado guardado devolve o formulário a Rascunho.](forms-guide-changed-draft-status.png)

### 3. Publicar a alteração revista

Abra os pontos do construtor e selecione **Publicar** quando a alteração estiver pronta.

![Publique o rascunho alterado revisto para criar a versão seguinte.](forms-guide-changed-publish.png)

**Resultado esperado:** o formulário passa a Publicado com o número seguinte. Guardar sem alterações não transforma, por si só, um formulário Publicado em Rascunho.

## Restaurar o conteúdo de um instantâneo publicado

Use esta tarefa quando um desenho publicado anterior contiver o conteúdo pretendido. Restaurar substitui o formulário editável por esse instantâneo.

### 1. Abrir Versões

Abra os pontos do construtor e selecione **Versões**.

![Versões abre os instantâneos publicados, mais recentes primeiro.](forms-guide-versions-menu.png)

### 2. Encontrar o instantâneo

Leia o número, o nome e a data de publicação. As versões mais recentes aparecem primeiro. A lista tem paginação quando necessário.

![Leia o número de versão, o nome e a data de publicação.](forms-guide-versions-list.png)

### 3. Abrir as ações da versão

Selecione os pontos do instantâneo a restaurar. A imagem usa a versão 1.

![Cada versão publicada tem o próprio menu de pontos.](forms-guide-version-row-actions.png)

### 4. Escolher Repor

Selecione **Restaurar**.

![Repor substitui o formulário editável pelo instantâneo escolhido.](forms-guide-restore-menu.png)

### 5. Confirmar o instantâneo

Leia a confirmação e selecione **Restaurar** para substituir o desenho atual. Cancelar mantém o desenho.

![Reveja a versão escolhida. Restaurar conteúdo diferente devolve a Rascunho e desativa o envio até publicar.](forms-guide-restore-confirm.png)

### 6. Verificar o estado resultante

A restauração ilustrada altera o conteúdo publicado e o formulário passa a **Rascunho**. Restaurar conteúdo idêntico pode manter um formulário Publicado em Publicado.

![O formulário restaurado é Rascunho. Publique-o novamente apenas após revisão.](forms-guide-restore-result.png)

**Resultado esperado:** o construtor contém o conteúdo restaurado. Um Rascunho restaurado continua visível com Ver/Executar, com Submeter desativado até publicar.

## Publicar conteúdo restaurado revisto

Use esta tarefa após confirmar que o Rascunho restaurado é o desenho que o pessoal deve usar.

### 1. Publicar o formulário restaurado

Abra os pontos do construtor e selecione **Publicar**.

![Publicar volta a disponibilizar o formulário restaurado revisto.](forms-guide-republish-menu.png)

### 2. Verificar o novo número do instantâneo

Leia a versão publicada no cabeçalho. Publicar novamente cria o instantâneo seguinte sem reutilizar o número restaurado.

![O formulário restaurado revisto volta a ser publicado com o número seguinte.](forms-guide-republished-version.png)

**Resultado esperado:** o desenho restaurado volta a Publicado. A instalação de exemplo tem instantâneos 1 a 4. Os números são ilustrativos.

## Escolher quem pode abrir e submeter um formulário

Faça isto quando só algumas funções devem usar um formulário, por exemplo um formulário de seguimento de amostras para uma equipa.

### 1. Abrir as ações do construtor

Abra o formulário no construtor e depois abra o menu de pontos no canto superior direito.

### 2. Escolher Acesso

Selecione **Acesso**. Abre-se o painel **Quem pode usar este formulário**.

### 3. Adicionar as funções que o podem abrir

Em **Quem pode abrir**, selecione **Adicionar uma função** e escolha uma função. Repita para cada função.

### 4. Adicionar as funções que o podem submeter

Em **Quem pode submeter**, selecione **Adicionar uma função** e escolha uma função. Repita para cada função.

### 5. Guardar

Abra o menu de pontos da linha **Funções** e selecione **Guardar**.

**Resultado esperado:** aparece **Acesso guardado**. Quem não tem nenhuma das funções listadas deixa de ver o formulário em Formulários. Uma lista vazia mostra **Todos com a permissão**.

## Exportar a definição do formulário

Use esta tarefa para obter um ficheiro JSON FHIR Questionnaire. A exportação contém a definição, não as respostas enviadas. Também lista os códigos permitidos de cada campo de lista, para preencher o formulário sem procurar cada lista. Importar o ficheiro devolve o mesmo formulário.

### 1. Abrir as ações da linha do formulário

Regresse a Formulários e abra os pontos do formulário a exportar.

![O menu da linha contém ações de ciclo de vida e exportação.](forms-guide-list-actions.png)

### 2. Escolher Exportar

Selecione **Exportar**. O navegador descarrega o ficheiro JSON Questionnaire.

![Exportar descarrega o formulário como ficheiro JSON Questionnaire.](forms-guide-export-menu.png)

**Resultado esperado:** o ficheiro contém a definição do formulário. Exportar não envia nem altera o formulário.

## Importar um formulário de um ficheiro

Use esta tarefa para juntar um formulário a partir de um ficheiro `.form.json`, ou do ficheiro que **Exportar** guarda. A importação junta um formulário novo. Nunca substitui um formulário.

### 1. Abrir o menu da página

Em Formulários, abra os pontos no fim da barra de ferramentas, à direita.

### 2. Escolher Importar

Selecione **Importar**. O seletor de ficheiros abre.

### 3. Escolher o ficheiro

Escolha o ficheiro `.form.json`.

Há exemplos para importar em [examples/forms](https://github.com/Open-Laboratory-Data-Repository/openldr/tree/v{{version}}/examples/forms).

**Resultado esperado:** aparece o nome do formulário, seguido de **importado**. O formulário fica na lista como **Rascunho**. Publique-o quando estiver pronto.

## Criar um rascunho separado e consultar o estado de envio

Use Duplicar para adaptar um formulário existente mantendo a definição original.

### 1. Escolher Duplicar

Nos pontos da linha do formulário original, selecione **Duplicar**.

![Duplicar cria um rascunho separado para adaptar um formulário existente.](forms-guide-duplicate-menu.png)

### 2. Verificar a cópia separada

Encontre a nova cópia em Formulários. Começa como **Rascunho**. O original mantém-se.

![Duplicar cria um Rascunho separado mantendo o original.](forms-guide-duplicate-result.png)

### 3. Abrir Ver/Executar no Rascunho

Abra os pontos da cópia e selecione **Ver/Executar**. A página avisa que o envio está desativado até publicar.

![Pode abrir um Rascunho para consulta, mas o envio fica desativado até publicar.](forms-guide-draft-run-warning.png)

### 4. Verificar Submeter

Abra os pontos da página. **Submeter** está desativado neste formulário não publicado.

![Submeter está desativado neste formulário não publicado.](forms-guide-draft-submit-disabled.png)

**Resultado esperado:** a cópia continua um Rascunho separado. Abrir Ver/Executar não publica nem envia respostas.

## Arquivar ou eliminar uma cópia sem uso

Arquivar mantém a definição e impede o uso para envios. Eliminar elimina definitivamente a definição escolhida. As imagens retiram apenas a cópia de demonstração separada.

### 1. Regressar a Formulários

Selecione **Formulários** no menu principal. Encontre a cópia a retirar.

![Formulários está no menu principal à esquerda.](forms-guide-open-page.png)

### 2. Arquivar a cópia

Abra os pontos da linha e selecione **Arquivar**.

![Arquivar impede o uso normal para envios mantendo a definição.](forms-guide-archive-menu.png)

### 3. Verificar Arquivado

A cópia mantém-se na lista de gestão com o estado **Arquivado**. Deixa de ser Publicado para envio.

![O formulário arquivado mantém-se na lista com o estado.](forms-guide-archive-result.png)

### 4. Escolher Eliminar para uma remoção pretendida

Para remover definitivamente, abra os pontos da mesma cópia e selecione **Eliminar**. Confira que escolheu a cópia e não o original.

![Eliminar elimina definitivamente a definição escolhida. Esta é apenas a cópia de demonstração prevista.](forms-guide-delete-menu.png)

### 5. Confirmar o formulário indicado

Leia o nome na confirmação. Selecione **Eliminar** para remover ou Cancelar para manter.

![Leia o nome antes de confirmar. Cancelar mantém o formulário.](forms-guide-delete-confirm.png)

**Resultado esperado:** a cópia eliminada desaparece de Formulários. O exemplo manteve o formulário original.

## Consultar formulários e pré-visualizações num telemóvel

Use as mesmas ações da lista e do construtor no telemóvel. Uma tabela larga pode deslocar-se horizontalmente.

### 1. Encontrar o formulário

Use **Search forms** na lista à largura do telemóvel.

![Formulários está disponível num telemóvel. Colunas largas podem deslocar-se horizontalmente.](forms-guide-phone-list.png)

### 2. Abrir Ações do construtor

Abra o formulário no construtor e selecione os pontos no canto superior direito.

![Ações do construtor continua disponível num telemóvel.](forms-guide-phone-builder-actions.png)

### 3. Escolher Pré-visualizar

Selecione **Pré-visualizar** no menu do construtor.

![Abra Pré-visualizar no mesmo menu do construtor.](forms-guide-phone-preview-menu.png)

### 4. Consultar a pré-visualização no telemóvel

Leia a pré-visualização e desloque os campos. Ações da pré-visualização continua nos pontos do cabeçalho.

![Pré-visualizar abre sobre o construtor à largura do telemóvel.](forms-guide-phone-preview.png)

**Resultado esperado:** o desenho continua disponível para consulta à largura do telemóvel.

## Limites

Este percurso recolhe um pedido e uma escolha de amostra. Não demonstra a introdução de valores de resultados laboratoriais nem a rejeição de um pedido.

As listas de acesso nomeiam funções. Uma pessoa passa quando uma das suas funções está listada. Para submeter, a pessoa também tem de poder abrir o formulário. Quem gere funções abre sempre todos os formulários, e só os editores de formulários veem **Acesso**.

Guardar do editor de campo aplica uma edição local do construtor. Guardar rascunho do construtor guarda a definição. Publicar guarda o desenho e cria uma versão. As ações de Pré-visualização não fazem nenhuma destas escritas.

Guardar ou restaurar conteúdo diferente pode devolver um formulário Publicado a Rascunho. Conteúdo idêntico não força essa alteração. Ver/Executar continua disponível, mas o envio exige Publicado.

O painel de um registo mostra cada resposta com o rótulo atual do campo. Se mudar o nome de um campo, os registos mais antigos também mostram o novo rótulo.

Os formulários **Users** e **Facility** preenchem as páginas Utilizadores e Unidades. A lista de formulários só os mostra a quem tem **Editar formulários**. Numa instalação nova, o formulário **Lab order** só abre para as funções Técnico de laboratório e Gestor do laboratório. Quem gere funções ou edita formulários abre-o sempre. Uma instalação que já tinha o formulário mantém a sua lista de acesso.

## Resolução de problemas

**Não há paciente correspondente.** Confira a pesquisa e se o fluxo habitual forneceu esse paciente. Use Pacientes para consultar o registo recebido.

**Falta um teste.** Confira se existe em Catálogo de exames e está ativo neste laboratório.

**Submeter está desativado.** Confira o estado e a mensagem de preparação para envio. Publique um Rascunho revisto e confira a configuração de recolha.

**Submeter indica respostas inválidas.** Leia os erros dos campos e corrija valores obrigatórios ou inválidos antes de repetir. Uma mensagem Response captured com sucesso não precisa de um segundo envio.

**Repor deixa Rascunho.** Reveja o conteúdo restaurado e use Publicar quando o envio voltar a ser necessário.

**Um registo mostra Não totalmente guardado.** A gravação parou depois de guardar parte do registo. Pode existir um pedido, por isso o registo mantém o número de requisição. Abra o registo para ver o que contém. Depois peça a quem tem **Marcar registos como introduzidos por erro** que o marque, e introduza o pedido de novo.

**Submeter mostra `this entry names a facility outside your limit`.** A unidade escolhida está fora do seu limite, ou ficou vazia. Escolha uma das suas unidades.

**Submeter mostra `this form's facility field is free text, so it cannot be used by a user limited to a site`.** Um utilizador limitado só pode usar um campo de unidade que escolhe do registo de unidades. Peça a um editor de formulários que altere o campo.

**Submeter mostra `your data limit names no facility, so you cannot enter this form`.** O seu limite não indica nenhuma unidade. O campo da unidade mostra então **A sua conta não está ligada a nenhuma unidade. Peça a um administrador.** Peça a um administrador que adicione a sua unidade em Utilizadores.

**Depois de marcar, uma mensagem diz `The entry is marked in error, but its saved records were not updated.`** O registo está marcado e o número está livre, mas o pedido, as amostras e os resultados não foram marcados. Peça a um administrador que verifique a execução indicada na mensagem, ou o fluxo de ingestão.

**Depois de marcar, uma mensagem diz `The records this entry made are not known yet. If its save is still running, they will be marked when it finishes.`** O servidor ainda não sabe que dados o registo criou. Se a gravação ainda estiver a decorrer, esses dados são marcados quando ela terminar.

**Depois de marcar, uma mensagem diz `Some records this entry made may exist but are not known, so they were not marked.`** A gravação do registo falhou a meio. Pode ter guardado um pedido, amostras ou resultados, mas o servidor não conseguiu saber quais. O registo está marcado e o número está livre. Peça a um administrador que encontre esses dados e os corrija.

## Guias relacionados

Leia [Pacientes](/docs/patients) para registos recebidos e [Catálogo de testes](/docs/test-catalog) para testes ativos. Leia [Fluxos de trabalho](/docs/workflows) para o workflow de recolha e [Começar aqui](/docs/start-here) para instalação e CLI. Leia [Utilizadores](/docs/users) para limitar uma pessoa a um local, e [Funções](/docs/roles) para dar a uma função **Marcar registos como introduzidos por erro**.

A página CLI do site descreve `openldr forms submit`, que guarda uma entrada a partir de um ficheiro JSON de respostas, com as mesmas verificações e mensagens desta página. Descreve também `forms import`, `publish`, `set-status`, `copy`, `delete`, `export` e `export-bundle`, que fazem as ações da página Formulários.

## Prática opcional

Use uma instalação de teste com pacientes fictícios e testes ativos no laboratório. As tarefas de recolha usam os seus registos recebidos. Não precisa de ficheiros de exemplo.

Para praticar o desenho, use um nome separado e o exemplo ServiceRequest de cinco campos. Experimente Pré-visualizar, Guardar rascunho, Publicar, Comparar e Versões. Duplique a definição antes de praticar Arquivar ou Eliminar.

Envie um Lab order de teste apenas quando pretender escrever esse pedido. O exemplo documentado enviou uma resposta. As capturas seguintes não enviaram outra resposta.
