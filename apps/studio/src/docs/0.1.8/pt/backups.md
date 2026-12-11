# Cópias de segurança

As cópias de segurança guardam uma cópia desta instalação: cada base de dados, os ficheiros guardados e as definições e chaves da instalação. Um administrador ativa uma vez a cópia noturna e depois copia as cópias para fora do servidor. Precisa da permissão **Gerir cópias de segurança**.

## Ativar a cópia noturna

1. Abra **Definições** e depois **Cópias de segurança**.
2. Abra o menu de pontos no canto superior direito e selecione **Agendamento noturno**.
3. Ative **Cópia noturna**.
4. Em **Hora de início**, escreva uma hora calma, como `02:00`.
5. Em **Dias a guardar**, escreva quantos dias de cópias guardar, como `14`.
6. Abra o menu de pontos da janela e selecione **Guardar**.

**Resultado esperado:** a linha acima da tabela mostra **Cópia noturna: ativa às 02:00**, com o fuso horário e os dias guardados.

A hora é a do fuso horário do laboratório. Sem fuso definido, é em UTC. Defina o fuso em **Definições** e depois **Laboratório**.

Na linha de comandos, numa instalação Docker:

```
openldr backup schedule --on --time 02:00 --keep-days 14
```

## Fazer uma cópia agora

Faça-o antes de uma atualização, ou antes de uma grande mudança de definições ou de dados.

1. Abra **Definições** e depois **Cópias de segurança**.
2. Abra o menu de pontos no canto superior direito e selecione **Fazer cópia agora**.
3. Espere pela mensagem de que a cópia está concluída. Pode levar vários minutos.

**Resultado esperado:** uma nova linha no topo da tabela, com o **Estado** **Concluída** e o seu tamanho.

Na linha de comandos: `openldr backup now`.

## Copiar uma cópia para fora do servidor

Uma cópia que fica no servidor perde-se com ele. Copie uma para outro lado pelo menos uma vez por semana.

1. Abra **Definições** e depois **Cópias de segurança**.
2. Na linha de uma cópia concluída, abra o menu de pontos e selecione **Transferir**.
3. Guarde o ficheiro `.tar` num disco ou numa máquina longe do servidor.

**Resultado esperado:** o navegador guarda um ficheiro com o nome da cópia, como `2026-12-11-020005.tar`.

Na linha de comandos, o ficheiro vai para a pasta `data` da instalação:

```
openldr backup list
openldr backup export 2026-12-11-020005 --out data/2026-12-11-020005.tar
```

O ficheiro contém cada registo e as chaves da instalação. Mantenha-o tão privado como o servidor.

## Limites

- As cópias cobrem o PostgreSQL que vem com o OpenLDR. Uma instalação cujo armazém é SQL Server, MySQL ou outro servidor PostgreSQL não pode fazê-las. Faça a cópia desse armazém com as suas próprias ferramentas.
- Corre uma cópia de cada vez. Um segundo **Fazer cópia agora** durante uma cópia é recusado.
- Depois de uma cópia concluída, as cópias mais antigas do que os dias guardados são removidas. A cópia concluída mais recente fica sempre.
- Um restauro cria uma nova instalação a partir de um `.tar` transferido. Corre a partir do instalador, não desta página. O guia **Cópias noturnas** do site mostra como, e como testar um restauro todos os meses.

## Resolução de problemas

- **A página diz que as cópias não puderam ser lidas.** As cópias correm numa instalação de servidor Docker com o `docker-compose.yml` desta versão. A aplicação de ambiente de trabalho e o lançador autónomo não as têm. Uma instalação atualizada à mão com o seu ficheiro compose antigo precisa do novo: transfira-o para a pasta da instalação e depois corra `docker compose up -d`.
- **A cópia falhou: a backup is already running.** Espere alguns minutos e depois selecione **Atualizar** no menu de pontos.
- **Uma linha mostra Falhou.** O texto a seguir dá a razão. Uma cópia falhada não tem **Transferir**. Corrija a razão e depois selecione **Fazer cópia agora**.
- **A cópia falhou: the mounted .env does not match the running install.** O ficheiro `.env` mudou depois de o OpenLDR arrancar. Na pasta da instalação, corra `docker compose up -d` e depois faça a cópia de novo.

## Guias relacionados

- [Definições](/docs/settings)
- [Atualização](/docs/upgrading)
