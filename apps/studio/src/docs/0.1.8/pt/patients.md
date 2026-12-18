# Pacientes

Encontre as fichas de pacientes recebidas com os dados laboratoriais, leia identificadores e pedidos e reveja possíveis duplicados. A página Pacientes lê fichas da origem. Não permite editar nem juntar pacientes.

**As definições de pacientes são opcionais.** O OpenLDR recebe pacientes com os dados laboratoriais antes de dar nomes aos sistemas de identificadores. Recomendamos adicionar nomes úteis e rever possíveis duplicados durante o uso.

Use as fichas recebidas e os seus sistemas de identificadores. Não precisa de dados de exemplo da documentação. As imagens mostram pacientes fictícios numa instalação de teste. Há [dados opcionais de prática](#pratica-opcional-com-pacientes-ficticios) no fim.

**Ver o índice de pacientes** permite uma lista mascarada e pesquisas por identificador exato. **Ver identificadores de pacientes** permite nomes completos, identificadores, datas de nascimento, contactos e pesquisas por nome. Estas consultas sem máscara são auditadas. As imagens usam esta permissão.

**Gerir o índice de pacientes** permite definir sistemas de identificadores e decidir sobre duplicados. Um laboratório que recebe os nomes do central não os pode alterar aqui.

## Encontrar um paciente e ler os detalhes

Verifique assim quem uma ficha da origem descreve e os seus pedidos laboratoriais. Se a lista estiver vazia, volte depois de o fluxo habitual enviar pacientes.

### 1. Abrir Pacientes

Selecione **Pacientes** no menu principal e use o separador **Pacientes**.

![Pacientes está no menu principal à esquerda.](patients-guide-open-page.png)

![Pacientes lista fichas recebidas dos sistemas de origem.](patients-guide-patients-tab.png)

### 2. Pesquisar a pessoa

Em **Pesquisar nome ou identificador**, introduza um nome ou identificador. Sem permissão para ver identificadores, o campo mostra **Identificador exato** e exige o valor completo.

![Com permissão para ver identificadores, a pesquisa encontra parte de um nome.](patients-guide-search-name.png)

### 3. Verificar a linha correspondente

Leia o nome, o sexo, a idade, os identificadores listados e a contagem de pedidos. Confirme a pessoa pelas fichas da origem. O nome, por si só, não estabelece a identidade.

![Leia a linha do paciente correspondente antes de abrir.](patients-guide-search-result.png)

### 4. Abrir o paciente

Selecione a linha. **Identidade** no painel Paciente mostra dados da origem. O menu de pontos da linha também oferece **Ver**.

![Selecione a linha do paciente para abrir os detalhes de leitura.](patients-guide-open-row.png)

![Ver no menu da linha abre os mesmos detalhes.](patients-guide-row-view.png)

![Identidade mostra dados da origem. A página Pacientes não os edita.](patients-guide-identity.png)

### 5. Ler os identificadores

Em **Identificadores**, leia cada sistema e valor. Um nome do sistema altera a apresentação, não o valor da origem.

![Identificadores mostra os sistemas e valores recebidos para este paciente.](patients-guide-identifiers.png)

### 6. Ler os pedidos

Em **Pedidos**, verifique datas de pedido, painéis, unidades requisitantes, estados e contagens de resultados. Use a paginação se houver mais linhas.

![Pedidos mostra pedidos, estados e contagens de resultados do paciente.](patients-guide-requests.png)

### 7. Fechar o painel

Selecione **Fechar** no canto superior direito para voltar à lista.

![Fechar volta à lista de pacientes.](patients-guide-close-details-step-7.png)

**Resultado esperado:** consulta a ficha sem alterar os dados do paciente. As correções de identidade pertencem ao sistema que mantém esses dados.

## Dar nome a um sistema de identificadores e mostrá-lo na lista

Um sistema de identificadores é o URI que indica o tipo de um valor de identificador. Configure os sistemas recebidos das suas origens. Use um nome reconhecível.

### 1. Abrir Sistemas de identificadores

Selecione **Sistemas de identificadores** no topo de Pacientes. Lista os sistemas recebidos e as contagens de pacientes.

![Sistemas de identificadores lista os tipos de identificadores recebidos.](patients-guide-identifier-tab.png)

### 2. Escolher Editar para o sistema

Abra os pontos da linha certa e selecione **Editar**. Verifique o URI antes de alterar as definições.

![Abra os pontos do sistema a que pretende dar nome.](patients-guide-identifier-row-actions.png)

![Editar abre as definições de apresentação e pesquisa do sistema.](patients-guide-identifier-edit.png)

### 3. Introduzir o nome

Em **Etiqueta**, introduza um nome legível. O exemplo fictício usa `Example ID`. Deixe vazio para usar o nome fornecido pela origem.

![Dê um nome reconhecível ao sistema. O exemplo usa Example ID.](patients-guide-identifier-label.png)

### 4. Escolher se mostra os valores

Ative **Mostrar na lista** para incluir este sistema na coluna Identificadores da tabela Pacientes.

![Mostrar na lista inclui o sistema de identificadores na tabela de pacientes.](patients-guide-identifier-list.png)

### 5. Verificar se participa nas pesquisas

Mantenha **A pesquisa encontra-o** ligado para valores úteis à identificação. Desligue para um sistema de valores genéricos que não deve identificar uma pessoa. Isto também afeta a correspondência de duplicados por identificador igual.

![A pesquisa encontra-o define se os identificadores do sistema participam nas pesquisas.](patients-guide-identifier-searchable.png)

### 6. Abrir Ações do sistema de identificadores

Selecione os pontos deste painel de definições.

![As definições do sistema têm o seu próprio menu de pontos.](patients-guide-identifier-actions.png)

### 7. Guardar as definições

Selecione **Guardar**.

![Guardar guarda o nome e as escolhas de apresentação e pesquisa.](patients-guide-identifier-save.png)

**Resultado esperado:** a linha do sistema mostra o nome guardado e as definições de apresentação e pesquisa.

![O sistema mostra agora o nome guardado.](patients-guide-identifier-saved.png)

## Encontrar um paciente por um identificador listado

Pesquise pelo valor do identificador, não pelo nome do sistema. Pode aparecer mais de uma ficha quando a origem tem um identificador partilhado ou duplicado.

### 1. Voltar a Pacientes e pesquisar

Selecione **Pacientes** e introduza o valor do identificador. O exemplo pesquisa `DOCS-001`.

![Pacientes lista fichas recebidas dos sistemas de origem.](patients-guide-patients-tab.png)

![Pesquise o valor, não o nome. Estas duas fichas fictícias partilham DOCS-001 de propósito.](patients-guide-search-identifier.png)

### 2. Verificar o valor com nome

Leia a coluna Identificadores. O exemplo mostra **Example ID: DOCS-001**. As duas fichas fictícias partilham-no de propósito.

![O identificador listado aparece com o nome configurado.](patients-guide-listed-identifier.png)

**Resultado esperado:** os pacientes correspondentes aparecem com o nome de identificador configurado. A coluna Identificadores vazia não significa que a ficha da origem não tem identificadores. Verifique a definição de apresentação.

## Encontrar fichas marcadas Fundido

Faça esta tarefa quando a origem desativou uma ficha ou comunicou uma substituição. A lista predefinida mostra fichas ativas.

### 1. Abrir Filtrar

Selecione **Filtrar** acima da lista de pacientes.

![Use Filtrar para incluir fichas marcadas Fundido pela origem.](patients-guide-filter-open.png)

### 2. Adicionar um filtro

Selecione **Adicionar filtro**.

![Adicionar filtro inicia uma regra Estado.](patients-guide-filter-add.png)

### 3. Verificar a regra Estado

Use **Estado** como coluna e mantenha **Igual a**.

![Escolha Estado e mantenha o operador Igual a.](patients-guide-filter-status.png)

### 4. Escolher Fundido

Selecione **Fundido** como valor.

![Escolha Fundido para consultar fichas inativas ou substituídas.](patients-guide-filter-merged.png)

### 5. Aplicar o filtro

Selecione **Aplicar**.

![Aplicar atualiza a lista com esta regra Estado.](patients-guide-filter-apply.png)

**Resultado esperado:** a lista mostra fichas Fundido. Aparece uma indicação junto aos nomes. Limpe o filtro de estado para voltar às fichas ativas.

![As fichas Fundido mostram uma indicação junto ao nome do paciente.](patients-guide-merged-row-step-0.png)

## Seguir uma substituição comunicada pela origem

Uma ficha substituída pode apontar para o paciente com que foi junta na origem. O OpenLDR segue essa ligação comunicada. Esta ação não junta fichas.

### 1. Abrir a ficha juntada

Selecione a linha do paciente juntado. Uma substituição comunicada acrescenta um menu de ações em Identidade. A linha **Substituído por** indica o paciente de substituição. O seu identificador segue o nome se puder ver identificadores. Selecione o nome para abrir esse paciente.

![As fichas Fundido mostram uma indicação junto ao nome do paciente.](patients-guide-merged-row-step-1.png)

![Uma substituição comunicada acrescenta um menu de pontos ao painel Paciente.](patients-guide-merged-actions-step-1.png)

### 2. Abrir as ações do painel Paciente

Selecione os pontos junto a **Identidade**.

![Uma substituição comunicada acrescenta um menu de pontos ao painel Paciente.](patients-guide-merged-actions-step-2.png)

### 3. Seguir a substituição

Selecione **Abrir o paciente em que este registo foi fundido**.

![Abrir o paciente em que este registo foi fundido segue a substituição da origem.](patients-guide-merged-replacement.png)

**Resultado esperado:** o paciente de substituição abre no painel Paciente de leitura.

![O paciente de substituição abre no mesmo painel de leitura.](patients-guide-replacement-result.png)

## Inspecionar um grupo de possíveis duplicados

Reveja os elementos antes de decidir se as fichas descrevem a mesma pessoa. Um identificador partilhado pode ser um erro de introdução ou um valor genérico. O OpenLDR não decide por si.

### 1. Abrir Duplicados

Selecione **Duplicados** no topo de Pacientes.

![Duplicados lista grupos que podem representar a mesma pessoa.](patients-guide-duplicates-tab.png)

### 2. Ler a regra e os elementos

Verifique a razão da sugestão e quantos pacientes contém cada grupo. O exemplo corresponde a um identificador partilhado.

![Leia a regra e os elementos antes de decidir se o grupo é duplicado.](patients-guide-duplicate-group.png)

### 3. Abrir o grupo

Selecione a linha para abrir **Duplicados prováveis**.

![Selecione a linha do grupo para inspecionar os membros.](patients-guide-duplicate-open.png)

### 4. Comparar os membros

Leia os elementos, os identificadores e os dados de identidade disponíveis. A correspondência por nome igual também exige dados de nascimento iguais e valores de sexo compatíveis.

![O painel do grupo explica porque estes pacientes foram associados.](patients-guide-duplicate-evidence.png)

### 5. Abrir um membro quando necessário

Use os pontos desse membro e selecione **Abrir paciente** para consultar a ficha completa e os pedidos.

![Cada membro tem um menu de pontos para abrir o paciente completo.](patients-guide-member-actions.png)

![Abrir paciente abre a ficha de leitura do membro selecionado.](patients-guide-member-open.png)

**Resultado esperado:** o membro selecionado abre num painel Paciente de leitura. Rever o grupo não junta fichas de pacientes.

![Abrir paciente mostra o membro selecionado no seu painel de leitura.](patients-guide-member-view-result.png)

## Registar que um grupo contém pessoas diferentes

Use apenas depois de confirmar que as fichas sugeridas são pessoas diferentes. Num duplicado real, corrija as fichas da origem. A decisão do grupo é reversível.

### 1. Voltar ao grupo

Se o painel Paciente de um membro estiver aberto, selecione **Fechar** para voltar a Duplicados prováveis.

![Fechar volta à lista de pacientes.](patients-guide-close-details-step-1.png)

### 2. Introduzir uma razão se for útil

Em **Motivo**, registe porque são pessoas diferentes. O exemplo descreve explicitamente a demonstração fictícia.

![Depois de confirmar pessoas diferentes, introduza uma razão para a decisão.](patients-guide-duplicate-reason.png)

### 3. Abrir as ações do grupo

Selecione os pontos junto ao título Elemento comum do grupo.

![Use os pontos do grupo para registar a decisão.](patients-guide-duplicate-actions.png)

### 4. Marcar o grupo como pessoas diferentes

Selecione **Marcar como não duplicados**.

![Marcar como não duplicados oculta este grupo revisto em Abertos. Não junta nem elimina pacientes.](patients-guide-duplicate-mark.png)

**Resultado esperado:** o grupo desaparece de Abertos. As fichas de pacientes permanecem iguais.

![O grupo revisto está ausente da lista Abertos.](patients-guide-duplicate-dismissed.png)

## Mostrar novamente um grupo revisto

Anule assim uma decisão anterior Não são duplicados e devolva o grupo à revisão.

### 1. Escolher Não são duplicados

Em Duplicados, abra **Estado** e escolha **Não são duplicados**.

![Use Estado para encontrar grupos marcados como não duplicados.](patients-guide-duplicate-status.png)

![Não são duplicados lista grupos revistos.](patients-guide-duplicate-status-option.png)

### 2. Abrir o grupo revisto

Selecione a linha.

![Abra o grupo revisto se precisar de anular a decisão.](patients-guide-duplicate-reopen.png)

### 3. Escolher Mostrar de novo

Abra os pontos do grupo e selecione **Mostrar de novo**.

![Use os pontos do grupo para registar a decisão.](patients-guide-duplicate-actions.png)

![Mostrar de novo devolve o grupo a Abertos sem alterar fichas de pacientes.](patients-guide-duplicate-restore.png)

### 4. Voltar a Abertos

Use **Estado** para escolher **Abertos**.

![Escolha Abertos para voltar aos grupos de duplicados por resolver.](patients-guide-duplicate-status-open.png)

**Resultado esperado:** o grupo volta à lista aberta de revisão.

![O grupo está novamente em Abertos para revisão.](patients-guide-duplicate-restored.png)

## Exportar grupos de duplicados abertos

Faça esta tarefa quando a equipa que mantém as fichas da origem precisa dos grupos abertos. A exportação exige Ver identificadores de pacientes e é auditada.

### 1. Abrir as ações de Duplicados

Selecione os pontos acima da tabela Duplicados.

![O separador Duplicados tem um menu de exportação separado.](patients-guide-duplicate-export-actions.png)

### 2. Escolher Exportar CSV

Selecione **Exportar CSV**. O navegador descarrega os grupos abertos.

![Exportar CSV descarrega grupos abertos para a equipa que mantém os dados da origem.](patients-guide-duplicate-export.png)

**Resultado esperado:** o CSV inclui os identificadores necessários à revisão na origem. A exportação não marca nem junta pacientes.

## Usar Pacientes num telemóvel

Os separadores e o painel Paciente continuam disponíveis no telemóvel. Uma lista larga pode deslocar-se horizontalmente.

### 1. Escolher o separador

Use Pacientes, Sistemas de identificadores ou Duplicados no topo.

![Pacientes, Sistemas de identificadores e Duplicados continuam no topo no telemóvel.](patients-guide-phone-tabs.png)

### 2. Pesquisar o paciente

Use o campo de pesquisa com as mesmas permissões de identificadores do computador.

![Use a pesquisa de pacientes no telemóvel.](patients-guide-phone-search.png)

### 3. Abrir os detalhes do paciente

Selecione a linha correspondente e desloque o painel Paciente para ler as secções.

![O painel Paciente usa a largura do telemóvel e permite deslocar pelas secções.](patients-guide-phone-details.png)

## Prática opcional com pacientes fictícios

Todas as tarefas anteriores podem usar as fichas recebidas. Este ficheiro opcional destina-se apenas a teste. Contém três pacientes fictícios, um pedido, um relatório e um resultado. Dois pacientes partilham um identificador. Uma ficha antiga aponta para a substituição.

[Descarregue o lote de prática com seis recursos](https://openldr.online/docs-samples/user-guide/patients/example-patients.json). Leia [Começar aqui](/docs/start-here) para a CLI instalada e de desenvolvimento. Coloque depois o ficheiro na pasta data da instalação.

Exemplo numa cópia de desenvolvimento:

```shell
cd ~/Downloads/openldr_ce
pnpm openldr ingest data/example-patients.json
```

Numa instalação Linux ou macOS, use `./openldr` em vez de `pnpm openldr`. No Windows, use `.\openldr.ps1` na pasta da instalação, como `C:\openldr_ce`. Substitua as pastas de exemplo pela real. Começar aqui mostra cada plataforma.

O ficheiro não exige os ficheiros opcionais de prática do catálogo de testes. As contagens de pedidos e pacientes podem diferir das imagens.

## Compreender a máscara e os limites dos duplicados

Sem Ver identificadores de pacientes, os nomes ficam mascarados, os identificadores mostram só os últimos quatro caracteres e as datas de nascimento apenas o ano. Telefone e email ficam ocultos. A pesquisa exige um identificador exato. Estes limites também se aplicam aos grupos de duplicados.

Os grupos por identificador igual usam o mesmo valor no mesmo sistema pesquisável. Excluem identificadores sem sistema e sistemas com A pesquisa encontra-o desligado. A comparação de nome e nascimento ignora maiúsculas, espaços e acentos. Compara fichas ativas.

Um grupo mostra no máximo 50 membros. Não pode marcar aqui um grupo maior. Verifique se um identificador genérico foi usado para muitas pessoas. Corrija os dados da origem ou a definição de pesquisa do sistema.

Os dados dos pacientes pertencem ao processo da origem. Esta página lê identidades, dá nomes aos sistemas de identificadores e regista decisões de revisão de duplicados. Não permite editar nem juntar pacientes.

## Resolução de problemas

**A lista de pacientes está vazia.** Verifique se chegaram dados de pacientes pelo fluxo habitual. Não precisa de exemplos nem de nomes de identificadores para receber pacientes.

**Parte de um nome não encontra nada.** Sem Ver identificadores de pacientes, pesquise o valor completo do identificador. Verifique A pesquisa encontra-o para esse sistema.

**A coluna Identificadores está vazia.** Ative Mostrar na lista num sistema recebido. Abra o painel Paciente para verificar os identificadores da origem.

**Não pode editar as definições de identificadores.** Verifique Gerir o índice de pacientes e se os nomes vêm do central. Um laboratório gerido pelo central consulta esses nomes aqui.

**O painel indica que a lista está desatualizada.** Recarregue a página e reabra o paciente. A referência da lista pode expirar após reiniciar o servidor.

**Um grupo de duplicados volta após uma atualização da origem.** Compare os membros e os elementos atuais. Corrija duplicados reais no sistema de origem em vez de os marcar como pessoas diferentes.

## Guias relacionados

[Unidades](/docs/facilities) explica a identidade das unidades. [Catálogo de testes](/docs/test-catalog) explica códigos de testes e resultados. [Começar aqui](/docs/start-here) explica a CLI.
