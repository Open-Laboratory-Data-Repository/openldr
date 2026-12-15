# AI access with MCP

MCP (Model Context Protocol) is how an AI app such as Claude or Codex calls tools. OpenLDR offers its command line as MCP tools. You can then ask the AI in plain words, for example "make a role that can only view dashboards and give it to tech1", and it runs the `openldr` commands for you.

The AI can only do what the signed-in account may do. Each command it runs goes through the same checks and the same audit log as a command you type. Read [CLI sign-in and access keys](/docs/cli-access) first.

The tests ran both versions on Linux, with a test MCP client. The client set-ups below were not run by hand. They are marked "Not run".

## Two ways to connect

| | On your own computer | On the server |
| --- | --- | --- |
| How | `openldr mcp`, started by the AI app | The address `https://<your server>/api/mcp` |
| Sign-in | Your `openldr login`, or `OPENLDR_KEY_FILE` | An access key, sent as `Authorization: Bearer <key>` |
| Commands | `app` and `local` commands | `app` commands only |
| Files | Commands can read and write files on your computer | A command that names a file is refused |

Use your own computer when you can. It works with any install your CLI can reach, and file imports and exports work.

## The three tools

| Tool | What it does |
| --- | --- |
| `search_commands` | Finds commands by words in their name or description. Try "restore user" or "role permissions members". A ranked search includes the first match's arguments, options, and required permissions. |
| `describe_command` | Shows the arguments, options, required permissions, and whether a given command is destructive. |
| `run_command` | Runs one command and returns its exit code and output. |

MCP marks refusals and nonzero exit codes as errors. A command that ran returns its exit code and output in text and structured data. Each output stream is capped at 200,000 characters, and the result says if it was cut.

## What the AI cannot do

- **Recovery commands.** `db reset`, `auth setup-code`, `user reset-password` and the other recovery commands are not offered. They skip sign-in, so you run them by hand on the server.
- **Destructive commands without asking.** A destructive command, one that removes data, overwrites it with no way back, or cuts off access, is refused unless the call says `confirm: true`. Tell the AI plainly when you want such a change.
- **Commands beyond its account.** A command the account may not run answers `This account lacks the capability <name>.`, the same as at the terminal.
- **Sign in or out.** `login` and `logout` are not offered. The AI uses the sign-in that is already there. On a server install, the AI takes that sign-in when your AI app starts. If you sign in again later, restart the AI app.

## Passwords and keys reach the AI

`user create` and `user key create` print a new password or key once. Through MCP, that text lands in the AI's conversation, and the AI app may keep it. Use a test account for a demo, and change or revoke anything the AI saw afterwards.

## Connect on your own computer

1. Sign in once, as yourself or with a key for an account made for the AI (see [Give an AI agent access](/docs/cli-access)):

   ```sh
   openldr login
   ```

   For a server on another machine, give its address when you sign in:

   ```sh
   openldr login --server-url https://lab.example.org
   ```

2. Add the server to your AI app.

   Claude Code (Not run):

   ```sh
   claude mcp add openldr -- openldr mcp
   ```

   Codex, in `~/.codex/config.toml` (Not run):

   ```toml
   [mcp_servers.openldr]
   command = "openldr"
   args = ["mcp"]
   ```

   Claude Desktop, in `claude_desktop_config.json` (Not run):

   ```json
   {
     "mcpServers": {
       "openldr": { "command": "openldr", "args": ["mcp"] }
     }
   }
   ```

   For a server on another machine, also add the same address as `OPENLDR_URL` to the app's environment for this server, for example `"env": { "OPENLDR_URL": "https://lab.example.org" }`.

3. Ask the AI to list what it can do, for example "search the openldr commands for roles".

## Connect to the server

1. Make an account and a key for the AI, as [Give an AI agent access](/docs/cli-access) says. Give the account the narrowest role that does the job.

2. Add the address with the key.

   Claude Code (Not run):

   ```sh
   claude mcp add --transport http openldr https://lab.example.org/api/mcp --header "Authorization: Bearer <key>"
   ```

The server keeps no session. Each request is signed in on its own.

Claude.ai's custom connectors can also send a key. Anthropic's help page lists an **API key** sign-in, sent as `Authorization: Bearer`. This was not run against OpenLDR. Claude connects from Anthropic's cloud, so the server must be reachable from the public internet on port 443. A lab server on a private network or over Tailscale cannot use it. On a Team or Enterprise plan, every member uses the same key, so they all act as the AI's account. For a private server, use `openldr mcp` on your own computer instead.

## Show Studio too

The OpenLDR tools run commands. They do not open Studio. To show the result on screen, for example signing in as the new user, add a browser tool to the same AI app. Playwright MCP is one.

Claude Code (Not run):

```sh
claude mcp add playwright -- npx @playwright/mcp@latest --ignore-https-errors
```

`--ignore-https-errors` is for an install with a self-signed certificate. Leave it out for a server with a trusted certificate.

Then one request can do both, for example: "create a role demo-viewer that can only view dashboards, create user demo1 with that role, then open Studio and sign in as demo1".

## Messages you may see

| Message | What it means |
| --- | --- |
| `<command> works on the database itself. Run it by hand on the server.` | A recovery command. MCP does not run those. |
| `<command> changes or removes data. Call again with confirm: true if the user asked for it.` | A destructive command without `confirm: true`. |
| `<command> runs on your own machine. Use openldr mcp on your laptop.` | A `local` command sent to the server address. |
| `<command> with a file runs only from openldr mcp on your laptop.` | A command that names a file, sent to the server address. |
| `This account lacks the capability <name>.` | The account's role does not allow this command. |

## Related guides

- [CLI sign-in and access keys](/docs/cli-access)
- [CLI reference](/docs/cli)
