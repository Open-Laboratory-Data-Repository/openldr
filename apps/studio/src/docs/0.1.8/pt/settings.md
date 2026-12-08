# Definições

Geral mostra informações da aplicação, funções opcionais e limites de execução. Também contém definições de validação dos dados e ações destrutivas de manutenção.

Ver definições permite abrir Geral. Editar definições gerais permite alterar limites numéricos e validação. Gerir funcionalidades permite os interruptores de funções opcionais. Zona de perigo permite manutenção destrutiva.

Use as suas opções operacionais aprovadas. As capturas mostram uma instalação de teste isolada. Os exemplos destrutivos executaram apenas nessa instalação descartável, após verificar a propriedade da base e do fornecedor de identidade. Não são necessários dados de prática.

Em Definições, use as páginas ligadas Laboratório, Verificações de instalação, Conectores, Funções, Disposições e Exposição de dados. Este guia cobre Geral. Leia [Começar aqui](/docs/start-here) para configurar a linha de comandos.

## Ler a versão e o estado de atualização

Use esta tarefa ao comunicar um problema ou decidir se agenda uma atualização.

### 1. Abrir Definições e Geral

Abra o menu de utilizador no canto inferior esquerdo, escolha **Definições** e depois **Geral**.

![Abrir o menu de utilizador no canto inferior esquerdo.](settings-guide-user-menu.png)

![Escolher Definições.](settings-guide-settings-menu.png)

![Selecionar Geral em Definições.](settings-guide-general-page.png)

### 2. Ler Sobre

Leia a **Versão** em execução, o ambiente e os serviços configurados em Sobre.

![Sobre mostra a versão em execução e os serviços configurados.](settings-guide-about.png)

### 3. Ler Versão mais recente

Leia **Versão mais recente** e a hora da última verificação. Use as ligações disponíveis para notas de versão e procedimento ao planear uma atualização. Esta página não instala atualizações.

![Ler Versão mais recente e a hora da última verificação de atualizações.](settings-guide-update-state.png)

**Resultado esperado:** conhece a versão em execução e o resultado atual da verificação do servidor.

## Alterar as verificações automáticas de atualizações

Use esta tarefa para decidir se o servidor deve procurar versões disponíveis.

### 1. Alterar Verificação automática de atualizações

Ligue ou desligue **Verificação automática de atualizações** em Sobre. A alteração guarda imediatamente.

![Verificação automática de atualizações determina se o servidor procura versões disponíveis.](settings-guide-update-switch.png)

### 2. Ler o estado resultante

Quando desligada, Versão mais recente indica **verificação de atualizações desativada**. Ligar permite novamente as verificações. Não atualiza a instalação.

![Desligar reflete-se em Versão mais recente. Não instala uma atualização.](settings-guide-update-off.png)

**Resultado esperado:** a escolha de verificação fica guardada.

## Ativar ou desativar uma função opcional

Decida primeiro que funções opcionais a instalação deve oferecer. Leia a descrição antes de alterar um interruptor.

### 1. Alterar o interruptor da função

Em **Indicadores de funcionalidades**, ligue ou desligue a opção pretendida. O exemplo liga **SQL bruto no painel**.

![Ligar ou desligar a função opcional. O exemplo ativa SQL bruto no painel.](settings-guide-flag.png)

### 2. Verificar a mensagem de gravação

A alteração guarda imediatamente. Verifique a mensagem **Guardado**. Estas funções não têm um botão Guardar separado.

![As alterações dos interruptores de funções guardam imediatamente.](settings-guide-flag-saved.png)

**Resultado esperado:** a nova escolha aplica-se imediatamente. O exemplo repôs o estado desligado original após a captura.

## Alterar um limite de execução

Use esta tarefa para ajustar um limite sem reiniciar. Leia a descrição e escolha um valor para a sua carga.

### 1. Introduzir o valor

Em **Limites e afinação**, introduza o número pretendido. O exemplo altera **Limite de linhas de SQL do painel** para `5000`.

![Introduzir o limite pretendido. O exemplo define um máximo de 5000 linhas.](settings-guide-number-value.png)

### 2. Sair do campo para guardar

Selecione outro campo ou prima Tab. Sair do campo numérico guarda o valor. O servidor limita os valores ao intervalo aceite.

![Sair do campo numérico guarda o valor.](settings-guide-number-saved.png)

### 3. Verificar o valor guardado

Reabra Geral para confirmar a persistência. Leia o valor que o servidor manteve.

![O limite guardado mantém-se após reabrir Geral.](settings-guide-number-reopened.png)

**Resultado esperado:** o limite numérico permanece guardado após reabrir Geral.

## Alterar a validação dos dados recebidos

Use esta tarefa para alterar que dados recebidos a instalação aceita. Aumentar o rigor pode rejeitar dados antes aceites. Reduzir permite mais dados incompletos.

### 1. Abrir Validação de dados

Desloque até **Zona de perigo** e abra **Validação de dados**.

![Abrir Validação de dados em Zona de perigo.](settings-guide-validation-menu.png)

### 2. Escolher o nível

Escolha Baixo, Médio ou Alto conforme necessário. O exemplo muda Alto para **Médio**.

![Escolher o nível necessário. O exemplo muda para Médio.](settings-guide-validation-level.png)

### 3. Ler o efeito

Leia o aviso de confirmação correspondente ao sentido da alteração.

![Ler como o novo rigor afeta os dados recebidos.](settings-guide-validation-warning.png)

### 4. Introduzir a frase de confirmação

Introduza exatamente o nível em minúsculas apresentado. O exemplo escreve `medium`.

![Introduzir a frase em minúsculas apresentada na confirmação.](settings-guide-validation-phrase.png)

### 5. Aplicar a alteração

Selecione **Aplicar**. Escolha Cancelar para manter o nível anterior.

![Escolher Aplicar para guardar o novo rigor.](settings-guide-validation-apply.png)

**Resultado esperado:** Validação de dados apresenta o nível guardado.

![Validação de dados apresenta agora o nível Médio guardado.](settings-guide-validation-result.png)

## Repor todos os painéis no exemplo

Use apenas para remover todos os painéis e repor o exemplo integrado. Esta operação é irreversível.

### 1. Abrir os pontos da ação

Em Zona de perigo, selecione os pontos junto de **Repor painéis**.

![Abrir os pontos junto de Repor painéis.](settings-guide-reset-dashboards-actions.png)

### 2. Escolher Repor

Selecione **Repor**.

![Escolher Repor.](settings-guide-reset-dashboards-menu.png)

### 3. Ler o que a ação remove

Verifique o título e o aviso. Cancele se a ação não corresponde à sua intenção.

![Ler o que Repor painéis remove antes de confirmar.](settings-guide-reset-dashboards-warning.png)

### 4. Introduzir a frase exata

Introduza `reset dashboards` exatamente como apresentado.

![Introduzir a frase de confirmação exata apresentada pela aplicação.](settings-guide-reset-dashboards-phrase.png)

### 5. Confirmar Repor

Selecione **Repor** para executar a operação. Aguarde a conclusão.

![Confirmar Repor apenas para a operação pretendida.](settings-guide-reset-dashboards-confirm.png)

**Resultado esperado:** todos os painéis são eliminados e o exemplo integrado é recriado.

![A página indica a conclusão de Repor painéis.](settings-guide-reset-dashboards-result.png)

## Limpar eventos de auditoria e histórico de execuções

Use apenas para remover permanentemente a auditoria e o histórico de execuções dos workflows. Esta operação é irreversível.

### 1. Abrir os pontos da ação

Em Zona de perigo, selecione os pontos junto de **Limpar registo de auditoria**.

![Abrir os pontos junto de Limpar registo de auditoria.](settings-guide-clear-audit-actions.png)

### 2. Escolher Limpar

Selecione **Limpar**.

![Escolher Limpar.](settings-guide-clear-audit-menu.png)

### 3. Ler o que a ação remove

Verifique o título e o aviso. Cancele se a ação não corresponde à sua intenção.

![Ler o que Limpar registo de auditoria remove antes de confirmar.](settings-guide-clear-audit-warning.png)

### 4. Introduzir a frase exata

Introduza `clear audit` exatamente como apresentado.

![Introduzir a frase de confirmação exata apresentada pela aplicação.](settings-guide-clear-audit-phrase.png)

### 5. Confirmar Limpar

Selecione **Limpar** para executar a operação. Aguarde a conclusão.

![Confirmar Limpar apenas para a operação pretendida.](settings-guide-clear-audit-confirm.png)

**Resultado esperado:** os eventos antigos e o histórico dos workflows são removidos. A própria limpeza escreve um novo evento de auditoria.

![A página indica a conclusão de Limpar registo de auditoria.](settings-guide-clear-audit-result.png)

## Repor as predefinições internas de fábrica

Use apenas para apagar todos os dados internos e os repor. Remover formulários, conectores, painéis, workflows, terminologia, utilizadores locais, auditoria e outros registos internos. Esta operação é irreversível.

### 1. Abrir os pontos da ação

Em Zona de perigo, selecione os pontos junto de **Redefinição de fábrica**.

![Abrir os pontos junto de Redefinição de fábrica.](settings-guide-factory-reset-actions.png)

### 2. Escolher Redefinição de fábrica

Selecione **Redefinição de fábrica**.

![Escolher Redefinição de fábrica.](settings-guide-factory-reset-menu.png)

### 3. Ler o que a ação remove

Verifique o título e o aviso. Cancele se a ação não corresponde à sua intenção.

![Ler o que Redefinição de fábrica remove antes de confirmar.](settings-guide-factory-reset-warning.png)

### 4. Introduzir a frase exata

Introduza `factory reset` exatamente como apresentado.

![Introduzir a frase de confirmação exata apresentada pela aplicação.](settings-guide-factory-reset-phrase.png)

### 5. Confirmar Redefinição de fábrica

Selecione **Redefinição de fábrica** para executar a operação. Aguarde a conclusão.

![Confirmar Redefinição de fábrica apenas para a operação pretendida.](settings-guide-factory-reset-confirm.png)

**Resultado esperado:** a base interna é apagada e as predefinições de fábrica são recriadas. Os dados externos de destino e as contas do fornecedor de identidade ficam fora desta reposição. Com o início de sessão próprio do OpenLDR, todas as contas e palavras-passe são também removidas. Para voltar a iniciar sessão é preciso um novo código de configuração obtido na linha de comandos do servidor.

![A página indica a conclusão de Redefinição de fábrica.](settings-guide-factory-reset-result.png)

## Ler Geral num telemóvel

Use a mesma página Geral no telemóvel. A página desloca-se verticalmente.

### 1. Ler Sobre

Leia a versão e as informações de atualização perto do topo.

![Ler as informações de Geral no telemóvel.](settings-guide-phone-about.png)

### 2. Deslocar até aos limites

Leia a descrição do campo antes de alterar um limite numérico.

![Deslocar até aos limites. Os controlos mantêm-se dentro da largura do telemóvel.](settings-guide-phone-limit.png)

### 3. Ler Zona de perigo com atenção

Desloque até à ação e leia a descrição antes de abrir os pontos.

![Deslocar até Zona de perigo e ler a descrição antes de abrir os pontos.](settings-guide-phone-danger.png)

## Prática opcional

Use uma instalação de teste descartável. Altere uma opção reversível ou um limite, confirme que guardou e reponha o valor. Não pratique manutenção destrutiva com dados do pessoal.

## Limites

A verificação de atualizações não instala uma versão. Os interruptores guardam imediatamente. Os campos numéricos guardam ao sair. As ações destrutivas afetam a base interna e não podem ser anuladas nesta página.

## Resolução de problemas

**Falta um controlo.** Verifique a permissão separada para funções, alterações gerais ou ações Zona de perigo.

**Um valor muda após guardar.** O servidor limita-o ao intervalo aceite. Leia o valor guardado.

**Uma confirmação permanece desativada.** Introduza a frase exata apresentada.

**Versão mais recente não confirma uma atualização.** Leia o erro da última verificação e resolva a ligação de saída do servidor antes de confiar no resultado.

## Guias relacionados

Leia [Verificações da configuração](/docs/setup-checks) para preparação e [Laboratório](/docs/laboratory) para os dados do laboratório emissor. Leia [Auditoria](/docs/audit) para as ações administrativas registadas. **Verificação automática de atualizações** também se define na linha de comandos com `openldr settings update-check on` ou `off`. A página CLI do site descreve-o.
