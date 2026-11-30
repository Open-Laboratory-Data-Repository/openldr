# Alterações do central

O central pode planear os plugins, os pacotes de conteúdo e as definições de sincronização do seu site. Nada muda no seu site até um administrador do site o aprovar aqui. Precisa de **Aprovar as alterações do central**. A função Administrador tem-na.

## Ver o que o central planeia

Quando o central envia um novo plano, recebe uma notificação de que há alterações à espera de aprovação.

1. Abra **Definições** e depois **Alterações do central**.
2. Leia a linha: **Pedido** (por exemplo Plano, revisão 3), **Recebida**, **Estado** e **Alterações**.
3. Abra o menu de pontos da linha e escolha **Ver alterações**.
4. Leia cada alteração, por exemplo `Atualizar lab-bench de 0.6.2 para 0.6.7` ou `Definir o intervalo de sincronização para 30 minutos`.
5. Leia **Permissões** por baixo de um plugin. Aprovar dá estas permissões ao plugin.
6. Leia qualquer problema a vermelho por baixo de uma alteração. Essa alteração vai falhar até ser corrigida.

**Resultado esperado:** A folha lista cada alteração pela ordem em que corre.

## Aprovar as alterações

1. Abra o menu de pontos da linha e escolha **Aprovar**.
2. Leia as permissões que os plugins recebem.
3. Selecione **Aprovar**.

**Resultado esperado:** Uma mensagem diz que a revisão foi aplicada, e **Estado** mostra **Aplicada**. O central vê o resultado na sincronização seguinte.

As alterações correm por ordem: plugins, depois pacotes de conteúdo, depois definições. A primeira falha para as restantes.

## Recusar as alterações

1. Abra o menu de pontos da linha e escolha **Recusar**.
2. Selecione **Recusar**.

**Resultado esperado:** **Estado** mostra **Recusada**. Nada muda no seu site. O central vê que recusou.

## Aprovar de novo depois de uma falha

1. Abra o menu de pontos da linha e escolha **Ver alterações**.
2. Leia o passo que falhou e o seu erro no fundo da folha.
3. Corrija a causa, por exemplo um registo ou um plugin em falta.
4. Abra o menu de pontos e escolha **Aprovar** de novo.

**Resultado esperado:** Os passos que já funcionaram não mudam nada. Os restantes correm.

Se um plugin pedir agora mais permissões do que as que viu, o passo falha e pede-lhe que veja as alterações de novo. Abra **Ver alterações** e aprove de novo.

## Aprovar um pedido de utilizador

A informática do central pode pedir a este site que adicione um utilizador, o desative ou lhe dê uma nova palavra-passe. Cada pedido é uma linha em **Alterações do central**, por exemplo `Adicionar o utilizador ana como lab-technician`. Para aprovar um, precisa também de **Gerir utilizadores**, ou de **Repor palavras-passe** para um pedido de palavra-passe.

1. Abra **Definições** e depois **Alterações do central**.
2. Abra o menu de pontos do pedido e escolha **Aprovar**.
3. Leia quem o pediu no central e selecione **Aprovar**.
4. Para um novo utilizador ou uma nova palavra-passe, copie a palavra-passe da folha e dê-a ao utilizador.

**Resultado esperado:** O pedido mostra **Feito**. O utilizador tem de mudar a palavra-passe no primeiro início de sessão. A folha mostra-a uma vez; depois de a fechar, só a pessoa do central que a pediu a pode ler, uma vez, dentro de 7 dias depois de o central receber o resultado.

Para recusar um pedido, escolha antes **Recusar**. Nada muda neste site, e o central vê que recusou.

## Usar a CLI

Siga [Comece aqui](/docs/start-here) para configurar a CLI. `central changes` mostra as alterações e o comando exato para as aprovar. O valor `--seen` prova que aprova o que viu. Se as alterações forem diferentes, o comando recusa.

```shell
pnpm openldr central changes
pnpm openldr central approve 3 --seen 1a2b3c4d5e6f
pnpm openldr central decline 3
```

Para um pedido de utilizador, `central changes` mostra o seu identificador. Aprovar uma adição ou uma reposição que resulte mostra a nova palavra-passe uma vez. Uma desativação não mostra nenhuma.

```shell
pnpm openldr central approve-job 7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e
pnpm openldr central decline-job 7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e
```

## Limites

- Um plano não pode mudar a versão do OpenLDR.
- Um plano não pode remover um plugin nem um pacote. Tirá-lo do plano deixa-o instalado.
- Um plano só define o intervalo de sincronização e a verificação de atualizações.

## Resolução de problemas

**Uma mensagem diz que chegou uma revisão mais recente.** O central enviou outro plano enquanto lia. A página recarrega com o novo. Leia-o de novo antes de aprovar.

**Uma mensagem diz que já está a decorrer uma aplicação.** Outro administrador, ou a CLI, está a aplicar. Espere e depois recarregue a página.

**Uma revisão fica em A aplicar.** Uma aprovação feita com a CLI pode ainda estar a correr. Espere que termine. Se o OpenLDR parou durante uma aplicação, marca a revisão como falhada quando volta a arrancar, a não ser que uma aplicação pela CLI ainda esteja a correr. Depois aprove-a de novo.

## Guias relacionados

[Sincronização distribuída](/docs/sync), [Marketplace](/docs/marketplace) e [Funções](/docs/roles).
