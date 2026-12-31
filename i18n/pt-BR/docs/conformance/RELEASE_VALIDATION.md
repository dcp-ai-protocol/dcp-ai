<sub>[English](../../../../docs/conformance/RELEASE_VALIDATION.md) · [中文](../../../zh-CN/docs/conformance/RELEASE_VALIDATION.md) · [Español](../../../es/docs/conformance/RELEASE_VALIDATION.md) · [日本語](../../../ja/docs/conformance/RELEASE_VALIDATION.md) · **Português**</sub>

<a id="release-validation"></a>

# Validação de publicações

> Tradução informativa da [versão em inglês](../../../../docs/conformance/RELEASE_VALIDATION.md), atualizada em 31/12/2026. Em caso de divergência, prevalece a versão em inglês. Identificadores, comandos e blocos de código são mantidos sem tradução.

Depois que uma versão é publicada, [`tools/release-validation`](../../../../tools/release-validation/README.md) instala os pacotes publicados a partir de seus registros oficiais, como um consumidor novo faria, e executa os catálogos externos de conformidade contra o que foi instalado. Esta página explica o que isso demonstra, o que foi executado até agora e o que não é coberto. O README da ferramenta é a referência para executá-la.

<a id="what-it-covers"></a>

## O que cobre

Seis versões, por meio de nove lanes: os quatro SDKs, o pacote de WebAssembly e a CLI publicados em 31/12/2026 ([dossiê de auditoria](../../../../docs/conformance/AUDIT_DOSSIER.md#publication-of-31122026)):

| Versão publicada | Lanes |
|---|---|
| npm `@dcp-ai/sdk` 2.6.0 | `npm-sdk` |
| npm `@dcp-ai/wasm` 2.3.0 | `npm-wasm-node` (Node) e `npm-wasm-browser` (um Chrome real) |
| npm `@dcp-ai/cli` 2.3.0 | `npm-cli` |
| PyPI `dcp-ai` 2.13.0 | `pypi-wheel` (o wheel) e `pypi-sdist` (o sdist, construído a partir do código-fonte) |
| Módulo Go `sdks/go/v2` v2.16.0 | `go` |
| crates.io `dcp-ai` 2.16.0 | `crates-default` e `crates-otlp` (com a feature `otlp`) |

Cada lane instala seu pacote em um diretório temporário com um ambiente construído para ele, verifica que os bytes baixados são os publicados e que o que é instalado ou compilado são esses bytes, e só então executa a evidência:

- **60 células de catálogo.** Os oito catálogos externos do [kit de conformidade](../../../../tools/conformance/README.md) em seis lanes (o SDK, os dois lanes de Python, Go e os dois lanes de Rust), e os seis que se aplicam à API de WebAssembly em seus dois lanes. O lane da CLI não tem catálogo. São 6254 casos com os catálogos desta revisão. O catálogo padrão é a versão 1.1.0, que verifica a errata 1 de `dcp-jcs-v1`; as campanhas das versões anteriores usaram a sua versão 1.0.0.
- **103 casos diretos** da API pública `DcpWasm` no navegador.
- **Quatro das cinco suítes da CLI** (218 testes) contra a CLI instalada, e seu controle negativo.
- **58 controles** na mesma execução. Alguns são positivos que devem passar; os demais são cópias alteradas dos relatórios reais, expectativas invertidas, falhas injetadas, prazos esgotados e origens locais, cada um dos quais deve ser recusado da maneira que lhe é exigida.

Não acrescenta nenhum catálogo nem nenhuma expectativa própria. As expectativas são as do kit, versionadas neste repositório.

<a id="what-a-result-means"></a>

## O que um resultado significa

- **PASS** exige tudo o que está acima em uma única execução. Afirma que estes artefatos, com estes hashes, obtidos destes registros, passaram nestes catálogos com o kit nesta revisão e neste ambiente. Não é uma certificação e não diz nada sobre um ambiente que não foi executado.
- **PARTIAL** é uma seleção de lanes ou catálogos sem falhas. É um diagnóstico e nunca é informado como um pass.
- **Uma discrepância** significa que um artefato instalado respondeu e a expectativa versionada não coincide.
- **Um erro** significa que não houve uma resposta válida para julgar: o registro, a rede, um toolchain, uma identidade que não coincide, um relatório incompleto ou que não é desta execução. Um erro nunca conta como uma rejeição do protocolo, nem como um pass.

Instalar um pacote e comprovar de onde ele veio não é conformidade. Apenas as células de catálogo e os blocos são evidência sobre o comportamento.

A ferramenta não muda nada no protocolo: o perfil de canonicalização `dcp-jcs-v1`, o núcleo, os SDKs e os catálogos são usados como estão.

<a id="what-has-been-run"></a>

## O que foi executado

Para as seis versões publicadas em 31/12/2026, uma campanha completa, em 31/12/2026, depois da publicação:

| Item | Observado |
|---|---|
| Resultado | PASS: 60 células (6254 de 6254 casos), 103 casos diretos, 218 testes da CLI, o controle negativo, 58 controles |
| Modo | `locked` (os locks versionados) |
| Host | macOS em Apple silicon (arm64), Node 22.15.0, npm 11.3.0 |
| Python | CPython 3.12.2, arm64 |
| Go | go1.27.5 darwin/arm64 |
| Rust | cargo e rustc 1.93.1, aarch64 |
| Navegador | Google Chrome 159.0.8154.113 |
| Relatório | run `d8f9388a-279a-4f9c-8c29-c0309c9a16f6`, SHA-256 de `report.json` `adafe9ae31ef29442c08ab3c827a83609e20c34a6e89aa308c64894fe088df14` |

Foi executada a partir da `main` em `ceed930f` com o manifesto, os consumidores e os locks destas versões. Os locks foram resolvidos pouco antes, em modo `fresh` a partir dos registros: nesse host, e os de Python para Linux x86_64 em um contêiner no mesmo host (Ubuntu 24.04, CPython 3.12.3, emulado), onde os dois lanes de Python deram 16 de 16 células e 1682 casos (PARTIAL; run `35fcd879-73fd-4b78-a915-7548ecee9dbe`, SHA-256 de `report.json` `4418ac071d5dee9d24de45255af08d0ac45b2873120249db1f19338878645deb`).

A campanha completa também passou no GitHub em 31/12/2026, com as mesmas contagens, em modo `locked` em um runner do GitHub com Ubuntu 24.04 x86_64, a partir do pull request que adicionou estas versões (#203): [Release validation #53004515765](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/53004515765).

Para as quatro versões dos SDKs publicadas em 30/11/2026 e as duas publicadas em 09/11/2026, a campanha completa passou no GitHub em 01/12/2026: o workflow executou os nove lanes em modo `locked` em um runner do GitHub com Ubuntu 24.04 x86_64.

| Item | Observado |
|---|---|
| Resultado | PASS: 60 células (6142 de 6142 casos), 103 casos diretos, 218 testes da CLI, o controle negativo, 58 controles |
| GitHub | [Release validation #46654084810](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/46654084810) |
| Run | `4be39866-9eb2-4244-85e9-10acb6f23177` |
| UTC | `2026-12-01T13:15:54.317Z` – `2026-12-01T13:21:32.852Z` |
| Node / npm | 22.23.5 / 10.9.9 |
| Python / pip | CPython 3.12.16 x86_64 / 25.0.1 |
| Go | 1.26.10 linux/amd64 |
| Rust | cargo / rustc 1.100.1, x86_64-unknown-linux-gnu |
| Chrome | Google Chrome 158.0.8127.36 |
| `report.json` SHA-256 | `44073487a1d0affa35b8d2e8a6206e61dfb37d2a4224ae63625d8100ca8cacce` |

Seus locks de Python para Linux x86_64 foram resolvidos logo antes, em modo `fresh` no mesmo tipo de runner ([wheel](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/46653295089), [sdist](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/46653301103)); cada uma dessas execuções seleciona um lane e termina como PARTIAL. Os demais locks vêm de execuções em modo `fresh` a partir dos registros em macOS arm64 em 30/11/2026, que são seleções e não campanhas. Os dois lanes de Python e os dois de Rust (`590bd5a5-01f4-4836-af65-96823114f906`, SHA-256 de `report.json` `e2fd7e5b4edf8c9f59737dd62fedf460f339b5d7fca762262950f1f6f59c7807`) e o lane de Go (`7f0169c8-8050-426a-b2af-f34af8e15845`, SHA-256 de `report.json` `e17a3649ef5f312e4748f32a3f0404c029f74848b99e9b2b44d200f54b30edca`) deram 40 de 40 células e 4135 casos sem falhas (PARTIAL). O lock de npm vem de outra execução dos lanes de npm; só mudou sua entrada de `@dcp-ai/sdk`.

Para as versões publicadas em 09/11/2026, uma campanha completa, em 10/11/2026, a partir de uma cópia do repositório apenas com seus arquivos públicos:

| Item | Observado |
|---|---|
| Resultado | PASS: 60 células (6142 de 6142 casos), 103 casos diretos, 218 testes da CLI, o controle negativo, 58 controles |
| Modo | `locked` (os locks versionados) |
| Host | macOS em Apple silicon (arm64), Node 22.15.0, npm 11.3.0 |
| Python | CPython 3.12.2, arm64 |
| Go | go1.26.10, que neste host compila `darwin/amd64`: o binário Go validado é amd64 |
| Rust | cargo e rustc 1.93.1, aarch64 |
| Navegador | Google Chrome 157.0.8103.50. Seu user agent é reduzido e não indica qual arquitetura foi executada |
| Relatório | execução `dfeaa975-f449-4947-8238-32bb3f372d87`, SHA-256 de `report.json` `2b5c4c109b76038c693c73ab6485a3a3634949790fd57648637deaf9a23b7ee7` |

O relatório e seus arquivos são mantidos pelos mantenedores; não estão no repositório.

Também foi executado, e não é uma campanha: os dois lanes de Python com o primeiro catálogo em um contêiner Linux x86_64 (Ubuntu 24.04, CPython 3.12.3, emulado no mesmo host), em modo `fresh` e em modo `locked`. Foi daí que veio o primeiro lock de Linux.

**A campanha completa no GitHub para essas versões passou.** Em 10/11/2026 (11/11/2026 em UTC), o workflow executou os nove lanes em modo `locked` em um runner do GitHub com Ubuntu 24.04 x86_64. A evidência preservada foi conferida de forma independente: passaram as 60 células (6142 casos), 103 casos diretos no navegador, 218 testes CLI, o controle negativo com exatamente quatro falhas e os 58 controles; os testes da ferramenta passaram 37/37 sem omissões.

| Item | Observado |
|---|---|
| GitHub | [Release validation #42936377966](https://github.com/dcp-ai-protocol/dcp-ai/actions/runs/42936377966) |
| Run | `29adf7d3-14a9-4ad8-b57b-d3f3e5bcc628` |
| UTC | `2026-11-11T01:06:03.656Z` – `2026-11-11T01:12:52.962Z` |
| Node / npm | 22.23.4 / 10.9.9 |
| Python / pip | CPython 3.12.16 x86_64 / 25.0.1 |
| Go | 1.26.10 linux/amd64 |
| Rust | cargo / rustc 1.99.1, x86_64-unknown-linux-gnu |
| Chrome | Google Chrome 156.0.8078.79 |
| `report.json` SHA-256 | `d0b5da90f06b204ae46677a8fbaeb54d6f3b1620c204f8aea2d33a7efedac84f` |

O workflow é executado nos PRs pertinentes e sob demanda, com acesso de leitura ao repositório e sem etapas de publicação. Seus artefatos são mantidos por 30 dias. Os hashes dos arquivos baixados foram recalculados de forma independente e os hashes das árvores-fonte coincidiram com as verificações das árvores instaladas registradas antes de `--clean` remover os consumidores; isso não afirma uma segunda inspeção dos arquivos removidos.

<a id="running-it"></a>

## Como executar

```bash
node --test tools/release-validation/release-validation.test.mjs
node tools/release-validation/run.mjs --python "/path/to/python3.12" --go "/path/to/go" --cargo "$(rustup which cargo)"
```

O primeiro comando não usa rede externa (um teste serve um índice a partir de um servidor HTTP de loopback). O segundo baixa do npm, do PyPI, do proxy do Go e do crates.io, e precisa do Chrome. `--lane` e `--catalog` selecionam uma parte, que termina como PARTIAL. Na CI, inicie manualmente o workflow *Release validation*. Os requisitos, as opções e a estrutura do relatório estão no [README da ferramenta](../../../../tools/release-validation/README.md).

As dependências de terceiros vêm de locks versionados (`locked`, o padrão) ou são resolvidas naquele momento (`fresh`). Os locks de Python existem para CPython 3.12 em macOS arm64 e em Linux x86_64; em qualquer outro interpretador ou plataforma, os lanes de Python precisam de `fresh`.

<a id="not-covered"></a>

## O que não é coberto

- Nenhuma versão além das seis acima, nem nada que não esteja publicado nesses registros: as integrações com frameworks, as imagens Docker, os templates de projeto, os serviços e os contratos.
- Os comandos `init`, `sign` e `demo` da CLI, novos ou reescritos na 2.3.0. A suíte dos dois primeiros, `cli/__tests__/init-sign.test.mjs`, não está na campanha.
- Sistemas operacionais, arquiteturas, interpretadores e navegadores que não foram executados. Em particular: nem Windows, nem nenhum navegador além do Chrome.
- As ferramentas do próprio host. npm, pip, Go, cargo, rustc, o compilador C e o Chrome são usados como estão e registrados, não fixados.
- As propriedades que os próprios catálogos não cobrem. Seus limites estão no [kit de conformidade](../../../../tools/conformance/README.md) e no [dossiê de auditoria](../../../../docs/conformance/AUDIT_DOSSIER.md#known-limits-and-exclusions).
