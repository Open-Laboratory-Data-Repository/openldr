# Alterações do central

O central pode planear os plugins, os pacotes de conteúdo e as definições de sincronização do seu site. Nada muda no seu site até um administrador do site o aprovar aqui. Precisa de **Aprovar as alterações do central**. A função Administrador tem-na.

## Ver o que o central planeia

Quando o central envia um novo plano, recebe uma notificação de que há alterações à espera de aprovação. Com **Manter uma ligação direta ao central** ativado na sincronização distribuída, aparece segundos depois de o central o guardar. Caso contrário, aparece na sincronização seguinte.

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

**Resultado esperado:** Uma mensagem diz que a revisão foi aplicada, e **Estado** mostra **Aplicada**. O site envia o resultado ao central de imediato. Se o central não estiver acessível, a sincronização seguinte envia-o.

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

## Aprovar uma atualização do OpenLDR

Um plano pode pedir a este site que passe para uma versão mais recente do OpenLDR. O site descarrega-a, verifica a assinatura e reinicia nela. Só a aplicação de ambiente de trabalho e o lançador o fazem.

1. Abra o menu de pontos da linha e escolha **Ver alterações**.
2. Encontre `Atualizar o OpenLDR de 0.1.14 para 0.1.16`. Vem em último. Se um plugin precisar da nova versão, vem em primeiro, como `Atualizar o OpenLDR de 0.1.14 para 0.1.16, e o resto depois do reinício`.
3. Abra o menu de pontos e escolha **Aprovar**.
4. Leia **O OpenLDR vai reiniciar. As sessões terminam durante alguns minutos.** Depois selecione **Aprovar**.

**Resultado esperado:** uma mensagem diz que o OpenLDR está a atualizar. **Estado** mostra **A atualizar para 0.1.16**. O OpenLDR para, a aplicação de ambiente de trabalho mostra **A atualizar o OpenLDR para 0.1.16**, e o OpenLDR arranca de novo na nova versão. Inicie sessão de novo. **Estado** mostra depois **Aplicada**. O central vê a nova versão na sincronização seguinte.

O OpenLDR para primeiro. Depois descarrega a versão, verifica a assinatura e copia a base de dados. As sessões ficam interrompidas durante todo esse tempo, por isso uma ligação lenta torna a paragem mais longa. A cópia precisa de espaço livre em disco de 1,2 vezes o tamanho da base de dados.

## Se uma atualização falhar

Se a nova versão não arrancar em 3 minutos, o OpenLDR repõe a versão antiga e a cópia da base de dados, e arranca a versão antiga. **Estado** mostra **Falhou**, e o erro por baixo diz o que aconteceu, por exemplo `OpenLDR 0.1.16: OpenLDR 0.1.16 did not start within 180 seconds, so 0.1.14 was put back.`

1. Abra o menu de pontos da linha e escolha **Ver alterações**.
2. Leia o erro no fundo da folha.
3. Corrija a causa, ou peça ao central uma versão mais recente.
4. Abra o menu de pontos e escolha **Aprovar** de novo.

Uma transferência que falha, uma versão cuja assinatura esta instalação não reconhece, ou falta de espaço em disco, faz falhar a atualização. O OpenLDR arranca então de novo na versão antiga, e **Estado** mostra **Falhou** com a razão.

Se a cópia da base de dados não puder ser reposta, o OpenLDR fica parado e o erro di-lo. Reponha a cópia à mão antes de arrancar a versão antiga. Está na pasta `update` dentro da pasta de dados.

## Num servidor Docker

Um servidor Docker atualiza-se da mesma forma depois de a informática ligar a atualização automática (`install.sh --self-update`), com duas diferenças. Descarrega e verifica a versão antes de parar seja o que for, e as sessões só terminam quando os serviços param. E a nova versão pode levar até 10 minutos a arrancar, porque uma base de dados grande pode precisar de tempo. Se não arrancar a tempo, a versão antiga e as bases de dados são repostas.

Sem atualização automática, o passo de atualização mostra um destes problemas:

- `Self-update is off on this server. Turn it on with install.sh --self-update, or update by hand as the upgrading guide says.` A informática não a ligou.
- `The self-update helper on this server is not running.` Está ligada, mas o contentor do assistente parou. Peça à informática para o arrancar de novo.

Se o assistente parar durante uma atualização enquanto o OpenLDR continua a correr, **Estado** mostra **Falhou** ao fim de 10 minutos com `The self-update helper stopped during the update. OpenLDR still runs the version it had.` Enquanto o próprio OpenLDR estiver parado, nada pode aparecer até voltar a correr.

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

Quando as alterações incluem uma atualização do OpenLDR, `central changes` mostra `OpenLDR will restart. Sign-ins end for a few minutes.` Durante a atualização, a linha da revisão diz `Updating to 0.1.16`.

Para um pedido de utilizador, `central changes` mostra o seu identificador. Aprovar uma adição ou uma reposição que resulte mostra a nova palavra-passe uma vez. Uma desativação não mostra nenhuma.

```shell
pnpm openldr central approve-job 7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e
pnpm openldr central decline-job 7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e
```

## Limites

- Um servidor Docker só se atualiza sozinho com a atualização automática ligada, e só no Linux. Uma cópia a correr a partir do código-fonte nunca o faz. O passo de atualização mostra um problema; atualize-os à mão.
- Um plano nunca faz o OpenLDR voltar a uma versão mais antiga.
- Um plano não pode remover um plugin nem um pacote. Tirá-lo do plano deixa-o instalado.
- Um plano só define o intervalo de sincronização e a verificação de atualizações.

## Resolução de problemas

**Uma mensagem diz que chegou uma revisão mais recente.** O central enviou outro plano enquanto lia. A página recarrega com o novo. Leia-o de novo antes de aprovar.

**Uma mensagem diz que já está a decorrer uma aplicação.** Outro administrador, ou a CLI, está a aplicar. Espere e depois recarregue a página.

**Uma revisão fica em A aplicar.** Uma aprovação feita com a CLI pode ainda estar a correr. Espere que termine. Se o OpenLDR parou durante uma aplicação, marca a revisão como falhada quando volta a arrancar, a não ser que uma aplicação pela CLI ainda esteja a correr. Depois aprove-a de novo.

## Guias relacionados

[Sincronização distribuída](/docs/sync), [Marketplace](/docs/marketplace) e [Funções](/docs/roles).
