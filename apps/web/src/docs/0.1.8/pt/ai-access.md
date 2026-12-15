# Acesso de IA com MCP

O MCP (Model Context Protocol) é a forma como uma aplicação de IA, como o Claude ou o Codex, chama ferramentas. O OpenLDR oferece a sua linha de comandos como ferramentas MCP. Pode então pedir à IA em linguagem simples, por exemplo "cria uma função que só pode ver painéis e dá-a ao tech1", e ela corre os comandos `openldr` por si.

A IA só pode fazer o que a conta com sessão iniciada pode fazer. Cada comando que corre passa pelas mesmas verificações e pelo mesmo registo de auditoria que um comando que escreve. Leia primeiro [Início de sessão do CLI e chaves de acesso](/docs/cli-access).

Os testes correram as duas versões em Linux, com um cliente MCP de teste. As configurações dos clientes abaixo não foram corridas à mão. Estão marcadas "Não corrido".

## Duas formas de ligar

| | No seu computador | No servidor |
| --- | --- | --- |
| Como | `openldr mcp`, iniciado pela aplicação de IA | O endereço `https://<o seu servidor>/api/mcp` |
| Sessão | O seu `openldr login`, ou `OPENLDR_KEY_FILE` | Uma chave de acesso, enviada como `Authorization: Bearer <chave>` |
| Comandos | Comandos `app` e `local` | Só comandos `app` |
| Ficheiros | Os comandos podem ler e escrever ficheiros no seu computador | Um comando que indica um ficheiro é recusado |

Use o seu computador quando puder. Funciona com qualquer instalação que o seu CLI alcance, e as importações e exportações de ficheiros funcionam.

## As três ferramentas

| Ferramenta | O que faz |
| --- | --- |
| `search_commands` | Encontra comandos por palavras no nome ou na descrição. Experimente "restore user" ou "role permissions members". A pesquisa ordenada inclui os argumentos, as opções e as permissões necessárias do primeiro resultado. |
| `describe_command` | Mostra os argumentos, as opções e as permissões necessárias de um comando e indica se é destrutivo. |
| `run_command` | Corre um comando e devolve o código de saída e a saída. |

O MCP assinala recusas e códigos de saída diferentes de zero como erros. Um comando executado devolve o código de saída e a saída em texto e em dados estruturados. Cada fluxo de saída tem um limite de 200 000 caracteres. O resultado indica se houve um corte.

## O que a IA não pode fazer

- **Comandos de recuperação.** `db reset`, `auth setup-code`, `user reset-password` e os outros comandos de recuperação não são oferecidos. Dispensam o início de sessão, por isso corre-os à mão no servidor.
- **Comandos destrutivos sem pedir.** Um comando destrutivo, que apaga dados, os substitui sem volta, ou corta um acesso, é recusado a não ser que a chamada diga `confirm: true`. Diga claramente à IA quando quer essa alteração.
- **Comandos além da sua conta.** Um comando que a conta não pode correr responde `This account lacks the capability <name>.`, tal como no terminal.
- **Iniciar ou terminar sessão.** `login` e `logout` não são oferecidos. A IA usa a sessão que já existe. Numa instalação de servidor, a IA usa a sessão que existia quando a aplicação de IA arrancou. Se voltar a iniciar sessão mais tarde, reinicie a aplicação de IA.

## Palavras-passe e chaves chegam à IA

`user create` e `user key create` mostram uma vez uma nova palavra-passe ou chave. Através do MCP, esse texto chega à conversa da IA, e a aplicação de IA pode guardá-lo. Use uma conta de teste numa demonstração, e depois altere ou revogue tudo o que a IA viu.

## Ligar no seu computador

1. Inicie sessão uma vez, como si próprio ou com uma chave de uma conta feita para a IA (veja [Dar acesso a um agente de IA](/docs/cli-access)):

   ```sh
   openldr login
   ```

   Para um servidor noutra máquina, indique o endereço ao iniciar sessão:

   ```sh
   openldr login --server-url https://lab.example.org
   ```

2. Adicione o servidor à sua aplicação de IA.

   Claude Code (Não corrido):

   ```sh
   claude mcp add openldr -- openldr mcp
   ```

   Codex, em `~/.codex/config.toml` (Não corrido):

   ```toml
   [mcp_servers.openldr]
   command = "openldr"
   args = ["mcp"]
   ```

   Claude Desktop, em `claude_desktop_config.json` (Não corrido):

   ```json
   {
     "mcpServers": {
       "openldr": { "command": "openldr", "args": ["mcp"] }
     }
   }
   ```

   Para um servidor noutra máquina, adicione também o mesmo endereço como `OPENLDR_URL` ao ambiente deste servidor na aplicação, por exemplo `"env": { "OPENLDR_URL": "https://lab.example.org" }`.

3. Peça à IA para mostrar o que pode fazer, por exemplo "procura os comandos openldr para funções".

## Ligar ao servidor

1. Crie uma conta e uma chave para a IA, como diz [Dar acesso a um agente de IA](/docs/cli-access). Dê à conta a função mais estreita que faça o trabalho.

2. Adicione o endereço com a chave.

   Claude Code (Não corrido):

   ```sh
   claude mcp add --transport http openldr https://lab.example.org/api/mcp --header "Authorization: Bearer <key>"
   ```

O servidor não guarda sessão. Cada pedido inicia sessão por si.

Os conectores personalizados do Claude.ai também podem enviar uma chave. A página de ajuda da Anthropic descreve um início de sessão por **chave API**, enviada como `Authorization: Bearer`. Isto não foi corrido com o OpenLDR. O Claude liga-se a partir da nuvem da Anthropic, por isso o servidor tem de ser alcançável a partir da internet pública na porta 443. Um servidor de laboratório numa rede privada ou através do Tailscale não o pode usar. Num plano Team ou Enterprise, todos os membros usam a mesma chave, por isso todos agem como a conta da IA. Para um servidor privado, use antes o `openldr mcp` no seu computador.

## Mostrar também o Studio

As ferramentas do OpenLDR correm comandos. Não abrem o Studio. Para mostrar o resultado no ecrã, por exemplo iniciar sessão como o novo utilizador, adicione uma ferramenta de navegador à mesma aplicação de IA. O Playwright MCP é uma.

Claude Code (Não corrido):

```sh
claude mcp add playwright -- npx @playwright/mcp@latest --ignore-https-errors
```

`--ignore-https-errors` serve para uma instalação com um certificado autoassinado. Retire-o num servidor com um certificado de confiança.

Um só pedido pode então fazer as duas coisas, por exemplo: "cria uma função demo-viewer que só pode ver painéis, cria o utilizador demo1 com essa função, depois abre o Studio e inicia sessão como demo1".

## Mensagens que pode ver

| Mensagem | O que quer dizer |
| --- | --- |
| `<command> works on the database itself. Run it by hand on the server.` | Um comando de recuperação. O MCP não os corre. |
| `<command> changes or removes data. Call again with confirm: true if the user asked for it.` | Um comando destrutivo sem `confirm: true`. |
| `<command> runs on your own machine. Use openldr mcp on your laptop.` | Um comando `local` enviado para o endereço do servidor. |
| `<command> with a file runs only from openldr mcp on your laptop.` | Um comando que indica um ficheiro, enviado para o endereço do servidor. |
| `This account lacks the capability <name>.` | A função da conta não permite este comando. |

## Guias relacionados

- [Início de sessão do CLI e chaves de acesso](/docs/cli-access)
- [Interface de linha de comandos (CLI)](/docs/cli)
