<sub>[English](../../../cli/README.md) · [中文](../../zh-CN/cli/README.md) · [Español](../../es/cli/README.md) · [日本語](../../ja/cli/README.md) · **Português**</sub>

# @dcp-ai/cli

> Tradução informativa da [versão em inglês](../../../cli/README.md), atualizada em 31/12/2026. Em caso de divergência, prevalece a versão em inglês. Identificadores, comandos e blocos de código são mantidos sem tradução.

Ferramenta de linha de comando do Digital Citizenship Protocol para agentes de IA (DCP-AI). `dcp-ai verify` verifica as assinaturas e a estrutura de um arquivo de bundle, e `dcp-init` prepara um diretório para um agente. Requer Node.js 18 ou posterior.

<a id="installation"></a>

## Instalação

```bash
npm install -g @dcp-ai/cli@^2.2.0
dcp-ai --version
```

A versão 2.2.0 requer `@dcp-ai/sdk` `^2.4.0`, que o npm instala junto. Para as versões disponíveis no registro, veja [Versões publicadas](../../../docs/README.md#published-versions).

<a id="commands"></a>

## Comandos

| Comando | O que faz |
|---|---|
| `dcp-ai verify <bundle.json> [--no-pin]` | Verifica um arquivo de bundle: um bundle V2 com o verificador V2 normativo de `@dcp-ai/sdk`, um arquivo V1 com a assinatura Ed25519 dele sobre o bundle canônico |
| `dcp-ai demo [directory]` | Cria um servidor MCP que assina um recibo por chamada, o executa e verifica os recibos (2.3.0 ou posterior) |
| `dcp-ai init` | Cria uma identidade assinada em `.dcp/` do diretório atual |
| `dcp-ai status` | Mostra a configuração encontrada em `.dcp/` |
| `dcp-ai sign <bundle.json>` | Assina um bundle V2 sem assinatura com essa identidade |
| `dcp-ai info` | Mostra a versão do protocolo e as capacidades |
| `dcp-ai --version` | Imprime a versão da CLI e a do protocolo |

<a id="demo"></a>

## Demonstração

`dcp-ai demo` copia um pequeno servidor MCP e seu cliente para `dcp-mcp-demo/`, ou para o diretório que você indicar, instala suas dependências do npm e os executa. O cliente chama duas ferramentas: uma roda e a política bloqueia a outra. Ele verifica os dois recibos, confere que um alterado é rejeitado e guarda o primeiro em `receipt.json`. O código é seu para mudar: `server.js` tem cerca de 30 linhas.

<a id="identity"></a>

## Identidade

```bash
dcp-ai init --name "Example Operator" --jurisdiction ES
```

`dcp-ai init` (também `dcp-init`) pede o nome da pessoa ou organização responsável, seu tipo, uma jurisdição, um framework e um nível de segurança padrão. Com `--name` e `--jurisdiction` ele não pergunta nada; `--entity-type` (`natural_person` ou `organization`), `--framework` e `--tier` substituem os outros padrões.

Ele cria chaves Ed25519 e ML-DSA-65 com `@dcp-ai/sdk` e grava:

- `.dcp/identity.json`: o Responsible Principal Record, assinado com as duas chaves
- `.dcp/passport.json`: o Agent Passport, assinado com as duas chaves
- `.dcp/keys/`: os arquivos de chaves, os das chaves secretas com modo `0600` (o Windows o ignora), e um `.gitignore` que mantém a pasta fora do Git
- `.dcp/config.json`: as respostas do assistente

O principal e o agente compartilham as chaves, e os registros levam um único nonce de sessão, então uma identidade serve para uma sessão. `init` nunca substitui uma existente.

`dcp-ai sign` recebe um bundle que o `BundleBuilderV2` do `@dcp-ai/sdk` construiu com esses dois registros, adiciona a assinatura composta do manifesto, verifica o resultado e o grava sobre o arquivo. Não grava nada se o bundle assinado não fosse verificado. Se o manifesto não traz validade, as versões do `@dcp-ai/sdk` posteriores à 2.5.0 acrescentam a padrão do nível de segurança (4 horas para `standard`); `sign` a mostra.

**Versões.** Esta seção descreve a 2.3.0, que ainda não foi publicada; uma cópia de `main` já se comporta como ela e ainda mostra 2.2.0. O `init` da 2.2.0 e anteriores grava chaves ML-DSA-65 simuladas e registros sem assinatura que não são artefatos V2, e seu `sign` grava uma assinatura que nenhum verificador DCP aceita. Não reutilize esse `.dcp/`: mova-o e execute `init` de novo.

<a id="verification-and-exit-codes"></a>

## Verificação e códigos de saída

`dcp-ai verify` sai com 0 quando o bundle é VALID. Sai com 1 quando o bundle é INVALID, quando o arquivo não pode ser lido ou analisado, e para o envelope V2 pré-normativo. Procura um diretório `.dcp/` no diretório atual e depois em cada diretório acima: uma chave em `.dcp/keys/ed25519_public.key` fixa o signatário esperado, e sem ela as chaves vêm do próprio bundle. Com `--no-pin` elas sempre vêm dele: use-o para um bundle que outra pessoa assinou.

VALID é um resultado apenas sobre assinaturas e estrutura. Não estabelece que o principal seja confiável, não é uma decisão de admissão com um conjunto de confiança ou um perfil, e não autoriza nenhuma ação; essas são etapas separadas da aplicação (veja [ADMISSION.md](../docs/ADMISSION.md)).

<a id="ed25519-p-ed-1-in-220"></a>

## Ed25519 P-ED-1 na 2.2.0

`dcp-ai verify` rejeita uma assinatura Ed25519 cuja chave pública ou R não seja uma codificação canônica, ou seja um ponto de ordem divisora de 8, além de uma com S ≥ L: imprime INVALID e sai com 1. Mantenha a evidência que falha como está; assine de novo com a mesma chave quando ela cumprir P-ED-1, faça a rotação de uma chave pública não canônica e substitua uma chave de ordem pequena. Veja o [changelog](../../../CHANGELOG.md#unreleased) e o [perfil criptográfico](../spec/profiles/crypto/README.md).

<a id="limits"></a>

## Limites

- A CLI não executa admissão, cadeias de mandatos nem ativação, e não autoriza nenhuma ação.
- `dcp-ai init` guarda chaves secretas sem cifra em `.dcp/keys/`. Mantenha esse diretório fora do controle de versão e longe de locais compartilhados.
- [TESTING.md](TESTING.md) explica como o repositório testa a CLI contra o SDK compilado do mesmo checkout.
