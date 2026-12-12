# Escrever um plugin

Esta página leva-o de uma pasta vazia a um plugin assinado e instalado no seu próprio OpenLDR CE. A segunda parte acrescenta uma página, um cartão do painel e um painel lateral.

Um plugin é um ficheiro WebAssembly com um `manifest.json` assinado. O manifesto diz o que o plugin pode fazer. Um plugin com página leva também um ficheiro `ui.html`.

[Tabelas e funções do anfitrião para plugins](/docs/plugin-host-functions) e [Permissões dos plugins](/docs/plugin-permissions) descrevem o que um plugin pode chamar. Esta página não as repete.

## O que precisa

- Rust, com o alvo WebAssembly: `rustup target add wasm32-wasip1`.
- A linha de comandos `openldr` no mesmo computador que o Rust. Numa cópia do código-fonte do OpenLDR CE é `pnpm openldr`. Com uma instalação autónoma é `openldr-standalone cli --`. Os comandos abaixo começam por `openldr`, por isso escreva em seu lugar o que tiver.
- Um CE onde possa instalar plugins, para o último passo. Use uma instalação de teste enquanto aprende.

O lançador `./openldr` de uma pasta de instalação Docker não consegue compilar um plugin. Corre dentro do contentor `api`, que não tem Rust, e a compilação para com `cargo: not found`. Use-o só para instalar um pacote compilado noutro sítio, a partir da pasta `data` da instalação (ver [Interface de linha de comandos](/docs/cli)).

## 1. Criar a sua chave de editor

Todos os plugins são assinados. Crie a chave uma vez e guarde-a.

```shell
openldr artifact keygen --out keys
```

O comando escreve `keys/publisher.priv` e `keys/publisher.pub`, e mostra a impressão digital da chave.

Mantenha `publisher.priv` privado e com cópia de segurança. Um CE guarda a chave do primeiro pacote que instala de si. Depois recusa qualquer pacote do mesmo editor assinado com outra chave, com `publisher key does not match the pinned key`.

## 2. Criar a estrutura do plugin

```shell
openldr artifact new plugin lab-hello --publisher-id my-lab --sdk-git https://github.com/Open-Laboratory-Data-Repository/openldr
```

O comando cria uma pasta `lab-hello`:

| Ficheiro | O que é |
| --- | --- |
| `Cargo.toml` | O projeto Rust. `--sdk-git` liga-o ao SDK de plugins do OpenLDR. |
| `src/lib.rs` | O código do plugin. O ponto de partida é um conversor: recebe um ficheiro e devolve FHIR. |
| `manifest.json` | O identificador, a versão, o editor e as capacidades do plugin. |
| `README.md` | Os comandos deste guia, em resumo. |

O identificador do plugin é o nome da pasta. Mantenha o mesmo identificador e o mesmo identificador de editor em todas as versões.

A função de partida `convert` devolve um Patient FHIR em JSON delimitado por quebras de linha. Cada tipo de recurso devolvido tem de constar da capacidade `emit-fhir` do manifesto. O anfitrião recusa um lote com qualquer outro tipo. Altere o código para ler os seus próprios ficheiros, e altere a lista em conformidade.

## 3. Compilá-lo

```shell
openldr artifact build lab-hello
```

A primeira compilação descarrega o SDK, por isso demora mais. As seguintes são rápidas.

## 4. Testá-lo com uma amostra

```shell
openldr artifact test lab-hello --sample lab-hello/README.md
```

`--sample` é um ficheiro que o seu plugin deve saber ler. O ponto de partida ignora a entrada, por isso qualquer ficheiro serve até o seu código ler ficheiros reais. Aqui usa-se o README da estrutura. O teste executa o plugin como o CE faria e compara o que devolve com o manifesto:

```
artifact test PASSED  emitted=[Patient]  egress=[]
```

## 5. Empacotá-lo e assiná-lo

```shell
openldr artifact pack lab-hello --key keys/publisher.priv --out dist
```

`dist` contém agora o pacote: `manifest.json` com a sua assinatura, `plugin.wasm` e `publisher.pub`. O empacotamento preenche o hash do ficheiro WebAssembly e a impressão digital da sua chave. Não edite `dist` à mão. Altere o projeto e empacote de novo.

## 6. Publicá-lo e instalá-lo

Um registo é uma pasta de pacotes que o CE pode instalar. Publique o seu pacote num registo e instale-o no seu CE no mesmo passo:

```shell
openldr artifact publish dist --to registry --install --approve
```

O pacote é copiado para `registry/lab-hello/0.1.0`. `--install` instala-o no CE onde tem sessão iniciada. Inicie sessão primeiro com `openldr login`, com uma conta que possa gerir o marketplace. Se o seu CE corre noutro computador, defina primeiro `OPENLDR_URL` com o endereço dele. [Início de sessão na CLI e chaves de acesso](/docs/cli-access) mostra como. `--approve` concede as capacidades que o manifesto pede, e `--install` precisa dela. Para as ler e aprovar no Studio, publique sem `--install`, acrescente a pasta do registo em **Definições** e instale o plugin a partir do **Marketplace**.

Sem `--install`, o comando só copia o pacote para a pasta do registo.

Para que outros laboratórios instalem o seu plugin, coloque a pasta do registo onde o CE deles a possa ler, e acrescente-a como registo em **Definições**. O guia integrado **Marketplace** mostra como um laboratório instala a partir desse registo.

## 7. Publicar uma nova versão

Aumente `version` em `manifest.json`, depois compile, empacote e publique de novo. O CE instala a nova versão e mantém a antiga, por isso um laboratório pode voltar atrás com `openldr market rollback lab-hello 0.1.0`.

## Acrescentar uma página, um cartão do painel e um painel lateral

Um só ficheiro, `ui.html`, pode ser uma página na barra lateral, um cartão no painel e um painel ao lado de qualquer página. O Studio desenha-o numa moldura fechada e dá-lhe `window.openldr`.

### 1. Escrever a página

Coloque `ui.html` ao lado de `manifest.json`:

```html
<style>
  :root { color-scheme: light; --bg: #ffffff; --text: #0f172a; }
  :root[data-openldr-theme="dark"] { color-scheme: dark; --bg: #0c1322; --text: #e6edf6; }
  body { margin: 0; padding: 16px; font-family: system-ui, sans-serif; background: var(--bg); color: var(--text); }
</style>
<h1 style="font-size:16px;margin:0 0 8px">Lab hello</h1>
<p>Drawn in: <strong id="site">…</strong></p>
<p>Last visit: <span id="last">…</span></p>
<script>
  (async function () {
    await window.openldr.ready;
    // 'page', 'widget' (a dashboard card) or 'panel' (a side panel).
    document.getElementById('site').textContent = window.openldr.site || 'page';
    var saved = await window.openldr.storage.get('visits', 'last');
    document.getElementById('last').textContent = saved ? saved.at : '(first visit)';
    await window.openldr.storage.put('visits', 'last', { at: new Date().toISOString() });
  })();
</script>
```

Espere por `window.openldr.ready` antes de mais nada. `window.openldr.site` diz onde o Studio desenhou a página, por isso um mesmo ficheiro pode organizar-se de outra forma em cada sítio. `window.openldr.storage` guarda pequenos registos para o seu plugin. O Studio define `data-openldr-theme` como `dark` ou `light` na página, que assim pode seguir o tema do utilizador.

### 2. Declará-la no manifesto

Acrescente um bloco `ui` dentro de `payload`:

```json
"ui": {
  "entry": "ui.html",
  "sha256": "<the hash of ui.html>",
  "uiSdkVersion": "1",
  "nav": { "label": "Lab hello", "icon": "puzzle", "section": "apps" },
  "sites": {
    "widget": { "title": "Lab hello", "height": "small" },
    "panel": { "title": "Lab hello" }
  }
}
```

| Campo | O que faz |
| --- | --- |
| `entry` | O ficheiro da página, um simples nome de ficheiro ao lado do manifesto. |
| `sha256` | O hash SHA-256 desse ficheiro. O empacotamento não o preenche. |
| `nav` | A entrada da barra lateral: etiqueta, ícone e secção. [Permissões dos plugins](/docs/plugin-permissions) trata do ícone e de quem vê a entrada. |
| `sites.widget` | Um cartão do painel, com o seu título e uma altura `height` de `small`, `medium` ou `large`. Omita-o para não ter cartão. |
| `sites.panel` | Um painel lateral, com o seu título. Omita-o para não ter painel. |

Calcule o hash depois de cada alteração a `ui.html`, e coloque-o em `sha256`:

```shell
sha256sum lab-hello/ui.html
```

No Windows, use `(Get-FileHash lab-hello\ui.html).Hash.ToLower()` no PowerShell: o manifesto só aceita o hash em minúsculas. O empacotamento recusa um manifesto que tenha `entry` sem `sha256`.

### 3. Empacotar, publicar e ver

Aumente a versão, depois compile, empacote e publique como nos passos 3, 5 e 6. Recarregue o Studio:

- **Lab hello** aparece na barra lateral e abre a página.
- O painel mostra um cartão **Lab hello**.
- **Side panels**, no topo do Studio, oferece **Lab hello**.

Cada um diz onde foi desenhado: `page`, `widget` ou `panel`.

Um laboratório pode desligar o cartão ou o painel sem remover o plugin, com **Places** no Marketplace ou `openldr market sites lab-hello widget off`. O guia integrado **Cartões e painéis laterais dos plugins** trata deste ponto.

## Resolução de problemas

**`ui.entry and ui.sha256 must be provided together`.** Acrescente `sha256` com o hash de `ui.html`.

**`publisher key does not match the pinned key`.** O pacote está assinado com uma chave diferente da do primeiro pacote que este CE instalou. Assine-o com a sua chave original.

**`emitted Patient, which is not permitted by its emit-fhir capability grant`.** O plugin devolveu um tipo de recurso que o manifesto não lista. Acrescente o tipo à capacidade `emit-fhir`, ou deixe de o devolver.
