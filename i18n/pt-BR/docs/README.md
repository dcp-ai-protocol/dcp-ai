<sub>[English](../../../docs/README.md) · [中文](../../zh-CN/docs/README.md) · [Español](../../es/docs/README.md) · [日本語](../../ja/docs/README.md) · **Português**</sub>

<a id="documentation"></a>

# Documentação

> Tradução informativa da [versão em inglês](../../../docs/README.md), atualizada em 31/12/2026. Em caso de divergência, prevalece a versão em inglês. Identificadores, comandos e blocos de código são mantidos sem tradução.

Este índice organiza a documentação do DCP-AI por tarefa: primeiros passos, arquitetura e segurança, testes, referência,
operações, especificações e propostas. As versões atuais dos pacotes em cada registro estão em
[Versões publicadas](#published-versions).

<a id="published-versions"></a>

## Versões publicadas

Verificadas em 31/12/2026. As versões dos pacotes são independentes da versão do formato de transmissão e da especificação do DCP (2.0).

| Registro | Pacote | Versão | Notas de publicação |
|---|---|---|---|
| npm | [`@dcp-ai/sdk`](https://www.npmjs.com/package/@dcp-ai/sdk) (SDK TypeScript) | 2.6.0 | [pacotes npm](../../../docs/NPM_RELEASES.md) |
| npm | [`@dcp-ai/wasm`](https://www.npmjs.com/package/@dcp-ai/wasm) | 2.3.0 | [pacotes npm](../../../docs/NPM_RELEASES.md) |
| npm | [`@dcp-ai/cli`](https://www.npmjs.com/package/@dcp-ai/cli) | 2.3.0 | [pacotes npm](../../../docs/NPM_RELEASES.md) |
| PyPI | [`dcp-ai`](https://pypi.org/project/dcp-ai/2.13.0/) (SDK Python) | 2.13.0 | [publicação Python](../../../docs/PYTHON_RELEASE.md) |
| Go modules | `github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2` | v2.16.0 | [publicação Go](../../../docs/GO_RELEASE.md) |
| crates.io | [`dcp-ai`](https://crates.io/crates/dcp-ai/2.16.0) (SDK Rust) | 2.16.0 | [publicação Rust](../../../docs/RUST_RELEASE.md) |

- Publicadas em 31/12/2026: a partir da `main` (`3b2f682f`), `@dcp-ai/sdk` 2.6.0, `@dcp-ai/wasm` e `@dcp-ai/cli` 2.3.0, `dcp-ai` 2.13.0 (PyPI), Rust `dcp-ai` 2.16.0, `@dcp-ai/anthropic-mcp`, `@dcp-ai/express` e `@dcp-ai/openclaw` 2.2.0 e os quatro `@dcp-ai/create-*` 2.1.0; e Go v2.16.0, a tag `sdks/go/v2.16.0` na `main` (`ceed930f`). Agora uma sessão expira por padrão, e os SDKs rejeitam os inteiros além de ±(2^53 − 1) e as cadeias de mandatos com membros que o esquema não define: leia o [changelog](../CHANGELOG.md#2026-12-31-thirteen-packages) antes de atualizar. Numa instalação nova, a CLI e os adaptadores resolvem `@dcp-ai/sdk` 2.6.0.
- Publicadas em 30/11/2026 a partir da `main` (`c2cce54d`): `@dcp-ai/sdk` 2.5.0, `dcp-ai` 2.12.0, Go v2.15.0 e Rust `dcp-ai` 2.15.0, com `@dcp-ai/google-a2a` 2.1.1 e `@dcp-ai/create-langchain` e `@dcp-ai/create-openai` 2.0.2. Os quatro SDKs corrigem os verificadores de rotação de chaves ([GHSA-678r-m295-m7r5](https://github.com/dcp-ai-protocol/dcp-ai/security/advisories/GHSA-678r-m295-m7r5)), uma mudança de aceitação, e adicionam a autorização multipartes sob o perfil `mpa-v1`, de adesão explícita; o Go v2.15.0 exige Go 1.26. `@dcp-ai/wasm` e `@dcp-ai/cli` continuaram na 2.2.0. Veja o [changelog](../../../CHANGELOG.md#2026-11-30-security-releases) e as notas de publicação.
- Publicadas em 09/11/2026 a partir da `main` (`cdb7099b`): `@dcp-ai/sdk` 2.4.0, `@dcp-ai/wasm` 2.2.0, `@dcp-ai/cli` 2.2.0,
  `dcp-ai` 2.11.0, Go v2.14.0 e Rust `dcp-ai` 2.14.0. Os quatro SDKs adicionam a admissão delegada, a admissão a partir
  de bytes e a confirmação de mandato, de adesão explícita, e todos os verificadores Ed25519 aplicam P-ED-1, uma mudança
  de aceitação que rejeita codificações não canônicas e pontos de ordem pequena. Mantêm a validação de esquemas V2-2 de
  05/11/2026 e, como as versões desde 28/10/2026, verificam os campos secundários SHA3-256 opcionais de V2-11 quando
  estão presentes. Veja o [changelog](../../../CHANGELOG.md#2026-11-09-six-releases) e as notas de publicação.
- `@dcp-ai/cli` 2.2.0 e posteriores requerem `@dcp-ai/sdk` `^2.4.0`. Em 09/11/2026 os adaptadores npm não foram republicados: seus intervalos `^2.2.0`
  (`@dcp-ai/express`, `@dcp-ai/openclaw`, `@dcp-ai/anthropic-mcp` e `@dcp-ai/google-a2a`) aceitam `@dcp-ai/sdk`
  2.4.0 e posteriores, e eles recebem suas verificações, P-ED-1 incluída, somente quando a instalação o resolve; um lockfile existente
  mantém a resolução anterior até que você o atualize.
- O README de cada arquivo de 09/11/2026 indica a própria versão e remete a esta tabela para a disponibilidade no
  registro. As versões de 05/11/2026 e anteriores mantêm suas notas no
  [changelog](../../../CHANGELOG.md#2026-11-05-auditable-releases) e nas notas de publicação.
- Os adaptadores e geradores de projetos npm são opcionais e independentes do núcleo do protocolo; suas versões exatas
  estão em [NPM_RELEASES.md](../../../docs/NPM_RELEASES.md), que lista os 13 pacotes npm.
- As versões anteriores afetadas e as notas de atualização estão em [SECURITY.md](../../../SECURITY.md#supported-versions); a migração
  a partir do DCP v1.0 é explicada em [MIGRATION_V1_V2.md](../../../docs/MIGRATION_V1_V2.md).
- Em todos os SDKs, `dcp-jcs-v1` continua sendo a canonicalização normativa e padrão; as APIs de `dcp-jcs-v2` são
  experimentais e opt-in. A verificação não estabelece a confiança no principal, a admissão nem a autorização.
- Este inventário cobre os quatro registros acima; não cobre as imagens de contêiner.

<a id="quick-start"></a>

## Início rápido

- [QUICKSTART.md](../../../docs/QUICKSTART.md) — Produzir e verificar evidências com um SDK (pacotes publicados ou cópia do repositório); as demos são indicadas à parte
- [QUICKSTART_EXPRESS.md](../../../docs/QUICKSTART_EXPRESS.md) — Integração do middleware Express
- [QUICKSTART_LANGCHAIN.md](../../../docs/QUICKSTART_LANGCHAIN.md) — Encapsular ferramentas do LangChain
- [QUICKSTART_OPENAI.md](../../../docs/QUICKSTART_OPENAI.md) — Chamadas de função da OpenAI (SDK de Node, Chat Completions; wrapper do cliente Python)
- [QUICKSTART_CREWAI.md](../../../docs/QUICKSTART_CREWAI.md) — Equipes multiagente do CrewAI
- [QUICKSTART_AGNO.md](../../../docs/QUICKSTART_AGNO.md) — Agentes, equipes e workflows do Agno com `agno-dcp`

<a id="architecture--security"></a>
<a id="architecture-security"></a>

## Arquitetura e segurança

- [TECHNICAL_ARCHITECTURE.md](../../../docs/TECHNICAL_ARCHITECTURE.md) — Arquitetura do sistema e plano de implantação
- [SECURITY_MODEL.md](../../../docs/SECURITY_MODEL.md) — Modelo de ameaças, vetores de ataque, camadas de proteção
- [STORAGE_AND_ANCHORING.md](../../../docs/STORAGE_AND_ANCHORING.md) — Armazenamento P2P e ancoragem opcional em blockchain
- [ARCHITECTURE.md](../../../docs/ARCHITECTURE.md) — Mapa do repositório para quem contribui
- [OBSERVABILITY.md](../../../docs/OBSERVABILITY.md) — Traces e métricas do OpenTelemetry a partir dos SDKs

<a id="testing--assurance"></a>
<a id="testing-assurance"></a>

## Testes e garantias

- [tools/interop-matrix](../../../tools/interop-matrix/README.md) — Agentes reais nos quatro SDKs assinam e verificam os bundles uns dos outros, intactos e adulterados em trânsito
- [tools/difffuzz](../../../tools/difffuzz/README.md) — Fuzzing diferencial dos quatro verificadores V2
- [tools/enterprise-rehearsal](../../../tools/enterprise-rehearsal/README.md) — Ensaio opcional de integração empresarial: pacotes construídos a partir de um commit, uma aplicação Express e outra FastAPI, expectativas escritas antes da execução
- [tests/interop/v2](../../../tests/interop/v2/) — Vetores compartilhados que cada SDK deve aceitar ou rejeitar
- [tests/interop/candidate/phase4](../../../tests/interop/candidate/phase4/README.md) — Matriz cruzada dos produtores experimentais de `dcp-jcs-v2` (cinco SDKs)

<a id="reference"></a>

## Referência

- [API_REFERENCE.md](../../../docs/API_REFERENCE.md) — Referência da API do SDK TypeScript, como está em `main`
- [NIST_CONFORMITY.md](../../../docs/NIST_CONFORMITY.md) — Declaração de conformidade com NIST FIPS 203/204/205
- [EU_AI_ACT_MAPPING.md](../../../docs/EU_AI_ACT_MAPPING.md) — Obrigações de registro, supervisão humana e manutenção de registros do Regulamento de IA da UE (Regulamento (UE) 2024/1689) mapeadas para os artefatos DCP
- [WIMSE_AIMS_MAPPING.md](../../../docs/WIMSE_AIMS_MAPPING.md) — O que um recibo DCP cobre dos registros de auditoria que o rascunho WIMSE AIMS do IETF exige, e o que não cobre
- [MIGRATION_V1_V2.md](../../../docs/MIGRATION_V1_V2.md) — Migrar do DCP v1.0 para o v2.0

<a id="operations"></a>

## Operação

- [OPERATOR_GUIDE.md](../../../docs/OPERATOR_GUIDE.md) — Executar um serviço de verificação DCP
- [ADMISSION.md](../../../docs/ADMISSION.md) — Aceitar bundles apenas de principais confiáveis, e o perfil strict-v1
- [OPERATIONAL_LIMITS.md](../../../docs/OPERATIONAL_LIMITS.md) — O que limita as entradas, as fontes, a concorrência, a desconexão e o cache, e o que o operador define
- [AGENT_CREATION_AND_CERTIFICATION.md](../../../docs/AGENT_CREATION_AND_CERTIFICATION.md) — Fluxo de criação e certificação de agentes

<a id="specifications"></a>

## Especificações

- [spec/DCP-01.md](../../../spec/DCP-01.md) — Identidade e vinculação do principal responsável
- [spec/DCP-02.md](../../../spec/DCP-02.md) — Declaração de intenção e controle por políticas
- [spec/DCP-03.md](../../../spec/DCP-03.md) — Cadeia de auditoria e transparência
- [spec/DCP-04.md](../../../spec/DCP-04.md) — Comunicação entre agentes
- [spec/DCP-05.md](../../../spec/DCP-05.md) — Gestão do ciclo de vida dos agentes
- [spec/DCP-06.md](../../../spec/DCP-06.md) — Sucessão e herança digital
- [spec/DCP-07.md](../../../spec/DCP-07.md) — Resolução de conflitos e arbitragem de disputas
- [spec/DCP-08.md](../../../spec/DCP-08.md) — Estrutura de direitos e obrigações
- [spec/DCP-09.md](../../../spec/DCP-09.md) — Representação pessoal e delegação
- [spec/profiles](../../../spec/profiles/README.md) — Perfis opcionais: criptografia, A2A, governança e admissão

<a id="proposals-experimental-not-normative"></a>

## Propostas (experimentais, não normativas)

- [proposals/a2a-handshake-r2](../../../docs/proposals/a2a-handshake-r2/README.md) — Uma revisão proposta do handshake do DCP-04 que autentica os dois agentes; o DCP-04 §3 continua em revisão
- [proposals/canonicalization-candidate](../../../docs/proposals/canonicalization-candidate/README.md) — O candidato inativo `dcp-jcs-v2` e suas APIs opt-in nos SDKs; `dcp-jcs-v1` continua sendo o único perfil
- [proposals/pq-required-principals](../../../docs/proposals/pq-required-principals/README.md) — Uma regra opt-in proposta para o conjunto de confiança que exige assinaturas pós-quânticas de principais escolhidos

<a id="community--vision"></a>
<a id="community-vision"></a>

## Comunidade e visão

- [EARLY_ADOPTERS.md](../../../docs/EARLY_ADOPTERS.md) — Programa de adotantes iniciais, benefícios e requisitos
- [GENESIS_PAPER.md](../../../docs/GENESIS_PAPER.md) — Documento fundador

---

Para as especificações do protocolo, veja [spec/](../../../spec/). Para as diretrizes de contribuição, veja [CONTRIBUTING.md](../../../CONTRIBUTING.md).
