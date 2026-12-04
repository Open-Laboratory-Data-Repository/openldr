# O plugin Laboratório

O plugin Laboratório (ID `lab-bench`) acrescenta uma página **Laboratório** ao studio. A receção regista doentes, cria pedidos e recebe amostras. A introdução de resultados regista os resultados, e uma segunda pessoa revê-os em Revisão. Um resultado aceite é emitido para o CE como relatório. Uma correção emite uma nova edição e marca a anterior como substituída. Qualidade regista as medições de controlo e as suas ações corretivas. O CE funciona da mesma forma sem o plugin.

## O que é preciso

- Esta versão do CE. O plugin lê unidades, testes e doentes através das funções do anfitrião do CE.
- Unidades no registo de unidades, e os testes do seu laboratório ativados no catálogo. Cada teste precisa de um tipo de amostra, senão a receção não pode receber amostras para ele.

## Instalar

Instale-o a partir de **Marketplace** no studio: procure **lab-bench**, leia a assinatura e as permissões e aprove a instalação. O guia Marketplace do studio mostra cada passo. O Marketplace mostra a versão atual.

Para instalar um bundle descarregado pela linha de comandos:

```sh
openldr artifact publish <bundle-directory> --to <registry-folder> --install --approve
```

Depois reinicie o servidor. Uma instalação pela linha de comandos só chega a um servidor em funcionamento depois de um reinício.

## Dar acesso

O plugin acrescenta seis permissões. Atribua-as na página **Roles**, ou com `openldr roles grant <role> <key>`. [Permissões dos plugins](/docs/plugin-permissions) diz que funções as recebem na instalação.

- `bench.intake`, **Laboratory reception**: registar doentes, criar pedidos e receber amostras.
- `bench.operate`, **Operate Lab Bench**: receber amostras e registar o trabalho de bancada.
- `bench.review`, **Review bench results**: aceitar ou devolver o resultado de outra pessoa.
- `bench.configure`, **Configure laboratory**: definir a unidade executante e as listas da receção.
- `bench.referral_exchange`, **Exchange referrals**: enviar referências e ver o seu estado.
- `bench.referral_poll`, **Poll referral status**: verificar referências pendentes de uma rota aprovada.

## O que chega ao CE

Quando um resultado é emitido, o plugin envia ao CE um ServiceRequest para o teste, um Specimen, uma Observation por resultado, um DiagnosticReport e uma Provenance. Um doente registado de novo chega ao CE como Patient. O CE guarda-os como os registos de qualquer outra fonte, e o armazém preenche `lab_requests` e `lab_results`, por isso os resultados aparecem nos relatórios e painéis.

A emissão para o CE precisa de uma conta do CE sem limite de unidade. Um envio que falha fica em Revisão até alguém o repetir.

## Corrigir um relatório emitido

Abra o teste, escreva o motivo e escolha **Amend report**. Uma segunda pessoa revê os valores corrigidos, e o plugin emite a edição seguinte. O original fica marcado como substituído.

O separador **Guide** da página **Laboratório** mostra cada tarefa passo a passo.

## Uma edição emitida não está disponível nos relatórios do CE

O plugin Laboratório pode abrir uma edição quando o CE registou as versões dos seus recursos na emissão. Instalações mais antigas podem ter um DiagnosticReport com o mesmo ID e sem registo de edição. A ficha do laboratório guarda a sua cópia emitida. Um resultado histórico em falta ou um acesso insuficiente também tornam a edição indisponível. Para a ler no CE, a conta precisa de acesso aos dados sem restrição e das permissões para ver relatórios, relatórios clínicos emitidos, doentes e identificadores de doentes.
