# Atualizações planeadas

<!-- operator-platform -->

Faça a manutenção no anfitrião OpenLDR, na pasta Compose instalada. Os exemplos usam `~/Downloads/openldr_ce` no Linux/macOS e `C:\openldr_ce` no PowerShell. Substitua estes caminhos. O terminal já mostra o prompt azul; escreva apenas o comando. Os exemplos de configuração indicam o ficheiro a editar; não são comandos de terminal. As imagens não provam uma operação concluída. Os dados de exemplo são opcionais.

## Atualizações planeadas pelo central

O central pode planear uma versão mais recente do OpenLDR para um site. A aplicação de ambiente de trabalho, o lançador e um servidor Docker com a atualização automática ligada aplicam-na sozinhos, depois de o administrador do site a aprovar.

- **Ligar a atualização automática** num servidor Docker em Linux: execute o instalador na pasta da instalação com `--dir <pasta> --self-update`. Acrescenta um contentor assistente, `updater`, com acesso ao socket do Docker: isso é acesso root neste anfitrião. Anfitriões Windows e macOS ainda não são suportados.
- **O que o assistente faz.** Descarrega a lista assinada `IMAGES` da versão e verifica-a, descarrega cada imagem pela sua impressão digital, para os serviços da aplicação, copia as bases interna e analítica (e a do Keycloak quando o perfil está ligado), troca as imagens e os ficheiros da instalação, e arranca a nova versão. Se a nova versão não arrancar em 10 minutos, repõe os ficheiros antigos, as imagens antigas e as bases de dados, e arranca a versão antiga. O site vê a razão em Alterações do central.
- **Onde ficam as cópias.** O assistente guarda as últimas cópias das bases no seu próprio volume Docker, `updater-state`, em `backup-<attempt>/`. A API não pode ler nem escrever nesse volume.
- **O que não faz.** Só copia bases do Postgres incluído: um armazém SQL Server, MySQL ou outro é recusado e continua a ser atualizado à mão com este guia. Não copia o armazenamento de objetos. Uma versão marcada «atualizar à mão» (precisa de uma nova chave no `.env` ou de outro passo manual) é recusada, e a razão aparece no site: siga este guia para ela.
- **Uma nova versão que arrancou e depois falhou.** O assistente só volta atrás se a nova versão nunca arrancar. Se arrancou e depois deixou de funcionar, nada é reposto: siga **Voltar atrás à mão depois de uma atualização automática** mais abaixo.
- Sem atualização automática, o passo de atualização de um servidor Docker mostra `Self-update is off on this server. Turn it on with install.sh --self-update, or update by hand as the upgrading guide says.` Siga este guia.
- Uma cópia a correr a partir do código-fonte mostra `This copy runs from source code. Update it with git.` Mude para a etiqueta da nova versão, instale e arranque de novo.

## Voltar atrás à mão depois de uma atualização automática

Use isto quando uma atualização correu bem e depois a nova versão deixou de funcionar. A cópia é a feita mesmo antes da atualização, por isso o trabalho guardado desde então perde-se ao repô-la. Execute cada passo a partir da pasta da instalação e pare no primeiro erro: os serviços ficam parados até ao último passo.

1. Pare o assistente e todos os serviços da aplicação. Retire `keycloak` numa instalação com início de sessão local, aqui e no passo 8.

   ```sh
   docker compose stop updater api studio web gateway keycloak
   ```

2. Faça uma cópia do que existe agora, para nada se perder se mudar de ideias. Os nomes das bases são a última parte de `INTERNAL_DATABASE_URL` e `TARGET_DATABASE_URL` no `.env`, e `keycloak` com o perfil ligado; mude a lista se os seus forem outros. Retire `keycloak` com início de sessão local. Cada passagem tem a sua própria pasta, e uma cópia que falhe para-a.

   ```sh
   mkdir -p recovery && R=$(mktemp -d recovery/run-XXXXXX) && (
     cp .env docker-compose*.yml "$R/" || { echo "STOP: the settings were not copied" >&2; exit 1; }
     for db in openldr openldr_target keycloak; do
       docker compose exec -T postgres pg_dump -U openldr -Fc "$db" > "$R/$db.dump" || { echo "STOP: the dump of $db failed" >&2; exit 1; }
     done
     echo "BACKED UP in $R"
   )
   ```

3. Tire a cópia de antes da atualização do volume do assistente. O nome é o nome do projeto seguido de `_updater-state`; `attempt.json` indica a tentativa.

   ```sh
   P=$(grep '^COMPOSE_PROJECT_NAME=' .env | cut -d= -f2)
   docker run --rm -v "${P}_updater-state":/s -v "$PWD/$R":/out alpine sh -c 'cat /s/attempt.json; cp -a /s/backup-* /out/'
   ```

4. Confirme que essa cópia está completa antes de mudar seja o que for. `$R/backup-<attempt>/db/` tem de ter um `.dump` para cada base do passo 2, e `old/` tem de ter `.env` e `images.json`. Se faltar algum, pare: não use essa cópia. Depois liste cada arquivo; uma cópia que não se lista está vazia ou cortada. Uma lista é uma verificação básica, não um teste de reposição completo:

   ```sh
   (
     for f in "$R"/backup-<attempt>/db/*.dump; do
       docker compose exec -T postgres pg_restore --list < "$f" > /dev/null || { echo "STOP: $f does not read" >&2; exit 1; }
     done
     echo "ALL ARCHIVES READ"
   )
   ```

5. Reponha as definições antigas. Copie `old/.env` por cima de `.env`. Copie cada outro ficheiro de `old/` para o seu lugar segundo a tabela abaixo, exceto `images.json` e `absent.json`. Depois apague o ficheiro instalado de cada nome listado em `old/absent.json`.

   | Ficheiro em `old/` | Vai para |
   | --- | --- |
   | `docker-compose.yml`, `docker-compose.updater.yml`, `renew-cert.sh` | a pasta da instalação |
   | `garage.toml`, `init-target-db.sql`, `init-keycloak-db.sql` | `config/` |
   | `openldr-realm.json` | `config/keycloak/` |

6. Volte a etiquetar as imagens exatas de antes. `old/images.json` dá um identificador de imagem por serviço. Use o registo do `.env` reposto (`OPENLDR_REGISTRY`), ou `ghcr.io/open-laboratory-data-repository` se não tiver nenhum:

   ```sh
   docker tag <id> <registo>/openldr-<serviço>:<versão antiga>
   ```

7. Reponha cada base numa base vazia, e pare no primeiro erro:

   ```sh
   docker compose exec -T postgres dropdb -U openldr --if-exists --force <nome>
   docker compose exec -T postgres createdb -U openldr <nome>
   docker compose exec -T postgres pg_restore -U openldr --exit-on-error -d <nome> < $R/backup-<attempt>/db/<nome>.dump
   ```

8. Arranque a versão antiga sem descarregar, e depois o assistente:

   ```sh
   docker compose up -d --pull never api studio web gateway keycloak
   docker compose up -d --pull never updater
   ```

## Preparar a versão

Planeie uma interrupção. Mantenha projeto, ficheiro de ambiente e sobreposições Compose. Preserve versões dos motores de base. Leia as notas da versão.

### 1. Registar imagens e serviços atuais

Guarde identificadores e versões fora da instalação. Os comandos seguintes usam esta pasta.

```sh
{{operator:upgrade-folder}}
```

![Registar imagens e serviços atuais.](guide:operator-upgrade-folder)

### 2. Guardar configuração e chaves

Substitua BEFORE_UPGRADE. Restrinja acesso. Inclua sobreposições, chaves de cifra e assinatura, certificados e ficheiros locais. Isto não copia volumes das bases nem dos objetos. Guarde o guia fora do Studio.

```sh
{{operator:upgrade-private-copy}}
```

![Guardar configuração e chaves.](guide:operator-upgrade-private-copy)

## Parar escritas e aguardar

Suspenda emissores, sincronização e escritas agendadas. Bloqueie tráfego novo. Pare tarefas CLI e todas as réplicas API, incluindo outros anfitriões.

### 1. Permitir terminar o trabalho ativo

Acrescente em services.api nas instalações antigas. Preveja o trabalho mais longo. O tempo explícito abaixo tem prioridade.

```text
{{operator:upgrade-grace}}
```

![Permitir terminar o trabalho ativo.](guide:operator-upgrade-grace)

### 2. Parar a API e verificar o encerramento

300 segundos é um exemplo. Tempo excedido, paragem forçada ou código 137 não prova trabalho concluído. Investigue tarefas e efeitos interrompidos.

```sh
{{operator:upgrade-stop}}
```

![Parar a API e verificar o encerramento.](guide:operator-upgrade-stop)

### 3. Parar escritas de identidade e ficheiros

Use nomes reais. O armazenamento antigo pode chamar-se minio. Mantenha PostgreSQL ativo para cópias lógicas. Pare também outros processos que escrevam nesses serviços.

```sh
{{operator:upgrade-stores-stop}}
```

![Parar escritas de identidade e ficheiros.](guide:operator-upgrade-stores-stop)

## Copiar e provar o restauro

Copie bases, funções e todos os objetos ou volumes parados no mesmo intervalo sem escritas. Nunca use docker compose down -v. Não copie um volume PostgreSQL ativo como cópia lógica.

### 1. Criar cada cópia PostgreSQL

Substitua DB_NAME e DB_USER. Repita para bases interna, analítica e Keycloak. Use também o procedimento nativo testado para SQL Server/MySQL.

```sh
{{operator:upgrade-dump}}
```

![Criar cada cópia PostgreSQL.](guide:operator-upgrade-dump)

### 2. Copiar cada ficheiro para fora dos volumes

O destino privado deve existir. Verifique cada código de saída. A cópia evita redirecionamento binário no PowerShell.

```sh
{{operator:upgrade-dump-copy}}
```

![Copiar cada ficheiro para fora dos volumes.](guide:operator-upgrade-dump-copy)

### 3. Guardar também as funções

Substitua DB_USER. Proteja globals.sql, que pode conter credenciais. Copie todos os buckets ou volumes parados com o procedimento testado.

```sh
{{operator:upgrade-roles}}
```

![Guardar também as funções.](guide:operator-upgrade-roles)

### 4. Restaurar num destino isolado

Use apenas um destino vazio isolado, nunca produção. Restaure funções e resolva conflitos iniciais. Copie o ficheiro para esse anfitrião. Listar o arquivo não prova restauro. Restaure objetos, compare somas e dados, decifre segredos com as chaves guardadas e verifique ligações a ficheiros antes de migrar.

```sh
{{operator:upgrade-restore}}
```

![Restaurar num destino isolado.](guide:operator-upgrade-restore)

## Preparar instalações antigas MinIO

Ignore se já usa Garage. Antes da migração, obtenha Compose e configuração da versão alvo e reponha o serviço guardado. Mantenha imagem exata, volume e credenciais antigas.

### 1. Preservar o serviço de origem antigo

Substitua todos os marcadores pela configuração guardada. Use o volume real se diferente de miniodata. As credenciais antigas explícitas continuam válidas após alterar S3. Não transfira uma imagem latest presumida.

```text
{{operator:upgrade-minio-config}}
```

![Preservar o serviço de origem antigo.](guide:operator-upgrade-minio-config)

### 2. Gerar novos valores Garage

Acrescente GK aos 24 caracteres hexadecimais. Gere separadamente 64 caracteres para segredo S3, segredo RPC e token admin. Mantenha privados.

```sh
{{operator:upgrade-garage-key}}
```

![Gerar novos valores Garage.](guide:operator-upgrade-garage-key)

### 3. Guardar os novos parâmetros de armazenamento

Substitua todos os marcadores. Inclua config/garage.toml e os ficheiros Compose alvo. Compose recusa segredos Garage em falta. Não inicie ainda a API.

```text
{{operator:upgrade-garage-config}}
```

![Guardar os novos parâmetros de armazenamento.](guide:operator-upgrade-garage-config)

## Migrar com a imagem API escolhida

Mantenha bases disponíveis e todas as escritas antigas paradas. Preserve versões dos motores e do armazenamento.

### 1. Fixar a versão aplicativa escolhida

Use a versão concreta escolhida nas notas, não o marcador. Não altere emissor nem chave de cifra.

```text
{{operator:upgrade-version}}
```

![Fixar a versão aplicativa escolhida.](guide:operator-upgrade-version)

### 2. Transferir apenas imagens aplicativas

Use todas as sobreposições existentes. Guarde imagens anteriores para recuperação. Isto não atualiza PostgreSQL nem Garage.

```sh
{{operator:upgrade-pull}}
```

![Transferir apenas imagens aplicativas.](guide:operator-upgrade-pull)

### 3. Executar migrações uma vez

Exija código 0 e migrações interna e alvo concluídas. Não inicia dependências nem o servidor API. Se falhar, pare. Algumas alterações podem estar gravadas. Não execute binários antigos num esquema alterado. Restaure bases, objetos, chaves e imagens em conjunto se necessário.

```sh
{{operator:upgrade-migrate}}
```

![Executar migrações uma vez.](guide:operator-upgrade-migrate)

## Copiar objetos antigos antes de reabrir escritas

Apenas para MinIO para Garage. Mantenha a API parada. As bases devem estar disponíveis para o CLI de manutenção.

### 1. Iniciar armazenamentos de origem e destino

Use nomes reais da configuração combinada. Não inclua api neste comando.

```sh
{{operator:upgrade-stores}}
```

![Iniciar armazenamentos de origem e destino.](guide:operator-upgrade-stores)

### 2. Copiar e verificar os objetos

Substitua OLD_KEY, OLD_SECRET e SOURCE_BUCKET. Segredos aparecem em argumentos e histórico. MinIO não é alterado. Repita após falha. Objetos do mesmo tamanho são ignorados; tamanho igual não prova conteúdo igual. Exija verificação concluída, compare somas e abra ficheiros. Guarde o volume antigo. A eliminação posterior é opcional.

```sh
{{operator:upgrade-storage-copy}}
```

![Copiar e verificar os objetos.](guide:operator-upgrade-storage-copy)

## Instalações que usam o Keycloak

Faça isto antes de arrancar o novo ficheiro compose. Se o serviço `keycloak` do `docker-compose.yml` para o qual está a passar tiver uma linha `profiles`, acrescente esta linha ao ficheiro `.env` da instalação:

```sh
COMPOSE_PROFILES=keycloak
```

Sem ela, o Keycloak não arranca e ninguém consegue iniciar sessão. Se o `.env` já tiver uma linha `COMPOSE_PROFILES`, acrescente-lhe `keycloak` depois de uma vírgula. Voltar a executar o instalador de uma linha acrescenta a linha por si. Uma instalação com início de sessão local não tem nada a fazer aqui.

## Instalações anteriores a Definições > Rede

A partir da 0.1.14, o ficheiro compose acrescenta uma pasta `config/trust` para os certificados em que este OpenLDR confia, e um serviço `trust-init` que a prepara. Esse serviço corre uma vez antes da API e termina. Um `trust-init` terminado é o esperado.

Não tem nada a fazer antes de arrancar o novo ficheiro compose. Um `.env` antigo ainda indica o antigo ficheiro de certificado, e a API continua a lê-lo. Definições > Rede mostra então os certificados de confiança sem o deixar alterá-los.

Para os gerir nessa página, execute de novo o instalador na pasta de instalação. [Variáveis de ambiente](/docs/environment) diz o que ele move e o que deixa.

## Consultas guardadas de pacotes de conteúdo instalados antes

A partir desta versão uma consulta guardada pode ser mantida como conjunto de dados, mas não uma consulta que um pacote de conteúdo acrescentou. A atualização encontra cada consulta de pacote no registo de auditoria, que regista cada instalação de pacote. Se o registo de auditoria foi limpo antes da atualização (Definições, Zona de perigo), a consulta de um pacote não se distingue de uma escrita por uma pessoa, e a página Query oferece **Guardar como conjunto de dados** para ela. Deixe essa consulta como está, ou guarde uma cópia com outro nome e use a cópia.

## Verificar antes de retomar tráfego

Inicie a API nova apenas após migração e cópia concluídas. Se o tráfego já voltou, reconcilie entregas e efeitos externos antes de restaurar um estado antigo.

### 1. Iniciar os serviços escolhidos e verificar estado

Mantenha versões e sobreposições. Leia registos e dados representativos antes de reabrir tráfego.

```sh
{{operator:upgrade-start}}
```

![Iniciar os serviços escolhidos e verificar estado.](guide:operator-upgrade-start)

### 2. Verificar saúde e trabalho pendente

HTTP 202 significa aceite, não concluído. Examine recibos webhook e execuções ligadas. Repita pedidos interrompidos apenas com Idempotency-Key e entrada originais. Saúde não prova restauro nem efeitos externos.

```sh
{{operator:upgrade-health}}
```

![Verificar saúde e trabalho pendente.](guide:operator-upgrade-health)

### 3. Substituir o script openldr

Corra isto depois de as imagens estarem na nova versão. Reescreve apenas o script `openldr` desta pasta, e `openldr.ps1` onde o instalador escreve um. Não muda mais nada. Sem isto, o script antigo não envia início de sessão, e cada comando que passa pela aplicação responde `Sign in first: openldr login, or set OPENLDR_KEY.` Depois inicie sessão com `./openldr login`, ou defina `OPENLDR_KEY`. No Windows, `.\openldr.ps1` inicia sessão apenas com uma chave, por isso defina `OPENLDR_KEY`. Ver [Início de sessão do CLI e chaves de acesso](/docs/cli-access). Nenhuma das formas foi corrida numa instalação real. A forma PowerShell não foi corrida no Windows.

```sh
{{operator:upgrade-wrapper}}
```

![Substituir o script openldr.](guide:operator-upgrade-wrapper)

### 4. Reconstruir projeções antigas apenas se necessário

Para versões anteriores ao estado dos resultados, índice de pacientes ou duplicados, preenche campos novos. Reescreve o modelo de leitura e exige --force. Passa pela aplicação em execução, por isso inicie sessão primeiro com uma conta que tenha a permissão `settings.danger_zone`. Ignore quando desnecessário. Guarde cópia verificada e imagens anteriores segundo a política de retenção.

```sh
{{operator:upgrade-reproject}}
```

![Reconstruir projeções antigas apenas se necessário.](guide:operator-upgrade-reproject)
