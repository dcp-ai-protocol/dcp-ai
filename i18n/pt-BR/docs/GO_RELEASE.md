<a id="published-go-module"></a>

# Módulo Go publicado

> Tradução informativa da [versão em inglês](../../../docs/GO_RELEASE.md), atualizada em 31/12/2026. Em caso de divergência, prevalece a versão em inglês.

Verificado em 31/12/2026: o SDK Go `v2.16.0` está publicado pela [tag `sdks/go/v2.16.0`](https://github.com/dcp-ai-protocol/dcp-ai/tree/sdks/go/v2.16.0/sdks/go), e o proxy público de módulos e o banco de dados de checksums o servem ([o que mudou](#what-changed-in-v2160)). As versões anteriores, `v2.15.0` ([`sdks/go/v2.15.0`](https://github.com/dcp-ai-protocol/dcp-ai/tree/sdks/go/v2.15.0/sdks/go)), verificada em 30/11/2026, `v2.14.0` ([`sdks/go/v2.14.0`](https://github.com/dcp-ai-protocol/dcp-ai/tree/sdks/go/v2.14.0/sdks/go)), verificada em 09/11/2026, `v2.13.0` ([`sdks/go/v2.13.0`](https://github.com/dcp-ai-protocol/dcp-ai/tree/sdks/go/v2.13.0/sdks/go)), verificada em 05/11/2026, `v2.11.1` ([`sdks/go/v2.11.1`](https://github.com/dcp-ai-protocol/dcp-ai/tree/sdks/go/v2.11.1/sdks/go)), verificada em 28/10/2026, e `v2.11.0` ([`sdks/go/v2.11.0`](https://github.com/dcp-ai-protocol/dcp-ai/tree/sdks/go/v2.11.0/sdks/go)), verificada em 26/10/2026, mantêm suas notas abaixo. O módulo e seus caminhos de importação mantêm `/v2`. A versão do SDK é independente da versão do formato de transmissão e da especificação do DCP. Go não exige um token de registro separado: os consumidores resolvem a tag do repositório pelo sistema de módulos do Go.

<a id="install"></a>

## Instalar

Requer Go 1.26+ (a v2.14.0 e as versões anteriores: Go 1.25+). Execute no módulo da sua aplicação. Atualize e versione seus arquivos `go.mod` e `go.sum`:

```bash
go get github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2@v2.16.0
go mod verify
```

<a id="what-changed-in-v2160"></a>

## O que mudou na v2.16.0

A v2.16.0 foi publicada em 31/12/2026 pela tag `sdks/go/v2.16.0` na `main` (`ceed930f`). O módulo que o proxy público serve tem os arquivos de `sdks/go` nesse commit, mais o `LICENSE` da raiz do repositório, que o Go acrescenta; o banco de dados de checksums registra `h1:Co7Jq3dbeAkRongkF4mGWXGPGnOmtEzZoZHvk5GJUzc=`. `SDKVersion` é `2.16.0`, e a versão mínima do Go continua sendo a 1.26. Muda o que é verificado e quanto dura uma sessão: leia [o que mudou](../CHANGELOG.md#2026-12-31-thirteen-packages) antes de atualizar.

<a id="what-changed-in-v2111"></a>

## O que mudou na v2.11.1

Verifica os campos secundários SHA3-256 do [VERIFICATION.md V2-11](../../../spec/VERIFICATION.md#step-v2-11-verify-dual-hash-audit-chain-if-present) quando estão presentes: `audit_merkle_root_secondary` (a árvore SHA3-256 construída como a primária; `sha3-256:` seguido de 64 zeros para uma trilha vazia), cada `prev_hash_secondary` (`"GENESIS"` na primeira entrada e, depois, o SHA3-256 da entrada anterior tal como consta) e cada `intent_hash_secondary` (o SHA3-256 do payload da intenção). Os campos ausentes não são exigidos, então um bundle verificado pode não ter uma cadeia secundária completa. Um campo presente que seja `null`, não seja uma string ou seja inconsistente é rejeitado: é uma mudança de aceitação para evidências que trazem esses campos, que a v2.11.0 aceitava. Não mudam as APIs, os campos de resultado, `dcp-jcs-v1`, as APIs experimentais opt-in de `dcp-jcs-v2` nem o tratamento de `hash_alg`. A verificação continua não sendo confiança no principal, admissão nem autorização. A telemetria do SDK informa `2.11.1`.

<a id="upgrade-and-compatibility"></a>

## Atualização e compatibilidade

A v2.11.0 (26/10/2026) incluía, e a v2.11.1 mantém, tratamento de erros de comprimento de chave V1, verificação corrigida de principal/chaves/artefatos/checkpoints V2, confiança explícita no principal e `strict-v1`, cadeias de delegação e sessões A2A concorrentes com proteção contra replay. Na v2.11.0, a telemetria do SDK informava `2.11.0`. Veja o [README do SDK](../../../sdks/go/README.md), o [guia de admissão](../../../docs/ADMISSION.md) e a [política de segurança](../../../SECURITY.md).

A verificação é mais rigorosa que na v2.10.0: evidências malformadas ou inconsistentes antes aceitas podem ser rejeitadas. Preserve evidências históricas sem reescrevê-las. `dcp-jcs-v1` continua como padrão normativo; as APIs `dcp-jcs-v2` continuam experimentais, não normativas e opt-in explícito. Verificação não equivale a confiança no principal, admissão ou autorização. Na v2.11.0, os campos secundários SHA3-256 opcionais ficavam fora das verificações do verificador; a v2.11.1 os verifica quando presentes.

<a id="validation"></a>

## Validação

Para a v2.13.0, o módulo que o proxy público serve para a tag `sdks/go/v2.13.0` (commit `46b142bd`) contém os mesmos 92 arquivos que o módulo testado antes da publicação, e a base de dados de checksums registra o hash do módulo testado, `h1:bRkqSUWHQ/qTywPmKWRdzg2bBWI0RG1ZZAlb6IafnyU=`. Os consumidores que resolveram a v2.13.0 pelo `proxy.golang.org`, com a base de dados de checksums ativa e sem um `replace` local, passaram no kit de conformidade externo (697 casos em sete catálogos), nas verificações das APIs que mudam na v2.13.0 e na verificação do perfil padrão.

Para a v2.11.1, os 84 arquivos do zip do módulo servido pelo proxy são idênticos a `main` (o Go acrescenta ao zip o `LICENSE` raiz do repositório), e o proxy e a base de dados de checksums confirmaram a versão. Um consumidor externo que resolve `v2.11.1` pelo proxy, sem `replace` local, passou em 189 testes.

Para a v2.11.0 (26/10/2026), a suíte padrão e a suíte `-race -tags otlp` passaram em 1.154 testes/subtestes cada; um teste é reservado intencionalmente para a matriz ao vivo de produtores/consumidores. Passaram `go mod tidy -diff`, compilação e vet. Um consumidor externo passou em 137 testes/subtestes e seu controle negativo falhou como esperado. O módulo publicado foi baixado em cache novo pelo proxy público com verificação de checksums; as fontes coincidiram com o commit revisado. Depois, o consumidor passou sem diretiva `replace` local. Para a publicação independente do Rust, veja [Rust](../../../docs/RUST_RELEASE.md).

<a id="what-changed-in-v2130"></a>

## O que mudou na v2.13.0

A v2.13.0 foi publicada em 05/11/2026 pela tag `sdks/go/v2.13.0` na `main` (`46b142bd`). Ela substitui a v2.12.0 abaixo, que nunca recebeu tag. Em comparação com a v2.11.1, a v2.13.0:

- **Executa a validação de esquemas V2-2 (mudança de aceitação).** `v2.VerifySignedBundleV2` e suas variantes validam o envelope do bundle assinado e os quatro payloads contra `schemas/v2` antes de qualquer verificação de hash, chave ou assinatura. Bundles inválidos pelo esquema que antes eram aceitos agora falham com diagnósticos `schema: <pointer> <keyword>`.
- **Corrige `v2.VerifyPayloadHash` (mudança de aceitação)**, como a v2.12.0 abaixo: `true` somente para `"sha256:"` seguido do SHA-256 do payload canônico, como `SignPayload` o escreve; um digest sem prefixo é `false`.
- **Adiciona `v2.RawAuditEventV2`**, como a v2.12.0 abaixo.
- **Alinha as verificações de mandatos.** `v2.VerifyMandateValidity` aplica um único contrato e `v2.VerifyMandateValidityAt` (novo) recebe o instante da verificação; uma data ausente ou malformada, antes aceita, é inválida. `v2.VerifyMandateChain` lê todos os instantes da mesma forma e rejeita um mandato raiz que repete um domínio.

`SDKVersion` é `2.13.0`. Não mudam o formato de transmissão, as assinaturas, os perfis, `dcp-jcs-v1` como padrão normativo nem as APIs experimentais de adesão explícita `dcp-jcs-v2`. Preserve a evidência histórica em vez de reescrevê-la: um bundle que as novas verificações rejeitam fica como foi recebido. O README do SDK no módulo publicado é o que foi preparado antes da publicação: diz "prepared, not published", e a linha de `v2.VerifyPayloadHash` e o parágrafo de `v2.RawAuditEventV2` ainda dizem "prepared for v2.12.0". Um módulo publicado não pode mudar; o README do repositório descreve a v2.13.0. Veja o [README do SDK](../../../sdks/go/README.md) e o [changelog](../../../CHANGELOG.md#unreleased).

<a id="prepared-not-published-v2120"></a>

## Preparada, não publicada: v2.12.0

A v2.12.0 está preparada no repositório desde 30/10/2026, mas não publicada: a tag `sdks/go/v2.12.0` não existe, então o proxy de módulos não serve esta versão e o `go get` não consegue resolvê-la. Na época da preparação, o comando de instalação continuava na v2.11.1; a versão atual está em [Versões publicadas](../../../docs/README.md#published-versions). Em relação à v2.11.1, a v2.12.0:

- **Corrige `v2.VerifyPayloadHash` (mudança de aceitação).** Retorna `true` somente quando `payload_hash` é exatamente `"sha256:"` seguido do SHA-256 em hex minúsculo do payload canônico `dcp-jcs-v1`. A saída de `v2.SignPayload` passa a ser aceita e um digest sem prefixo passa a ser rejeitado; a v2.11.1 fazia o contrário. A função só confere a consistência do hash, não a assinatura, as chaves, a política, a confiança no principal nem a admissão. A verificação de bundles nunca a usou e não muda.
- **Adiciona `v2.RawAuditEventV2`.** Ele mantém os bytes literais de uma entrada de auditoria recebida, de modo que membros `null` explícitos e membros desconhecidos sobrevivem ao reenvio; `Typed()` é uma visão com perda. `AuditEventV2` e os demais structs tipados continuam sendo tipos para produzir e mantêm seu comportamento.

As demais APIs, a verificação de bundles, `dcp-jcs-v1` e as APIs experimentais opt-in `dcp-jcs-v2` não mudam; os novos testes do candidato experimental não mudam nenhum padrão. A telemetria do SDK informa `2.12.0`. O módulo não contém mais os READMEs traduzidos, que agora ficam na árvore `i18n/` do repositório. Veja o [README do SDK](../../../sdks/go/README.md) e o [changelog](../../../CHANGELOG.md).

> **Nota (05/11/2026).** A comparação acima foi escrita em 30/10/2026 para a v2.12.0 preparada, que continua sem publicação. Desde então a `main` mudou a verificação: todos os verificadores V2 executam a validação de esquemas V2-2 (#116, 02/11/2026), e mudaram a função auxiliar de validade de mandatos, as verificações de tempo da cadeia e a verificação de domínios raiz repetidos (#117 a #119). Essas mudanças não estão na v2.12.0 descrita acima, que nunca recebeu tag; a v2.13.0 acima as contém e a substitui, e os manifestos da `main` levam a v2.13.0. Veja o [dossiê de auditoria](../../../docs/conformance/AUDIT_DOSSIER.md#artifacts).

<a id="what-changed-in-v2140"></a>

## O que mudou na v2.14.0

A v2.14.0 foi publicada em 09/11/2026 pela tag `sdks/go/v2.14.0` na `main` (`cdb7099b`). O módulo que o proxy serve tem os mesmos 106 arquivos e o mesmo hash, `h1:9O4n7vn3YqOhKlyUg/cm0OnouQi4QbU7mHbIh1BM5Z8=`, que o módulo testado antes da publicação; só a compressão do zip difere. Consumidores que resolveram a v2.14.0 por `proxy.golang.org`, com o banco de dados de checksums ativo, sem um `replace` local e com Go 1.26.10, instalaram esse módulo e deram os mesmos resultados de API que o testado. Em comparação com a v2.13.0:

- **Adicionado (adesão explícita).** `v2.AdmitDelegatedBundleV2`, `v2.AdmitSignedBundleV2FromBytes`, `v2.CreateMandateAcknowledgment` e `v2.EvaluateDelegationActivationV2` ([changelog](../../../CHANGELOG.md#unreleased)).
- **Mudança de aceitação.** P-ED-1 na verificação de objetos V1 e no provedor Ed25519 V2 padrão.
- **Correção.** O provedor SLH-DSA-192f lê as chaves sem pânico. `SDKVersion` é `2.14.0`.

<a id="what-changed-in-v2150"></a>

## O que mudou na v2.15.0

A v2.15.0 foi publicada em 30/11/2026 pela tag `sdks/go/v2.15.0` na `main` (`c2cce54d`). O módulo tem os mesmos 109 arquivos e o mesmo hash, `h1:YFiBPh95Tzf3J4rFSTA9ptr/h6Kq7Jdj+BGS5p8xn6k=`, que o módulo testado antes da publicação. Não mudam o formato de transmissão, as assinaturas, os perfis existentes, `dcp-jcs-v1` nem as APIs experimentais de adesão explícita `dcp-jcs-v2`.

- **Exige Go 1.26 ou posterior.** O `go.mod` declara `go 1.26.0` e o OpenTelemetry Go v1.47.0 para `otel`, `otel/metric`, `otel/sdk`, `otel/sdk/metric` e `otel/trace` (os exportadores OTLP HTTP continuam na v1.46.0); a v2.14.0 e as versões anteriores precisam do Go 1.25 ou posterior. A v1.47.0 corrige [GHSA-q7gw-24fr-5p69](https://github.com/advisories/GHSA-q7gw-24fr-5p69) (CVE-2026-128085); o SDK compila esses módulos apenas na ponte de telemetria opcional (build tag `otlp`).
- **Adicionado (adesão explícita).** Autorização multipartes sob o perfil `mpa-v1`: `v2.EvaluateMultiPartyAuthorization`, `v2.NewMultiPartyPolicyStore`, `v2.NewMultiPartyRequest`, `v2.CreatePartyAuthorization`, `v2.BuildMultiPartyAuthorization` e `v2.CheckMultiPartyAuthorizationStructure` ([changelog](../../../CHANGELOG.md#unreleased)).
- **Correção e mudança de aceitação: registros de rotação de chaves.** `v2.VerifyKeyRotation` só aceita cada chave se estiver em base64 canônico e o kid assinado for derivado dela, e o `new_key` do registro só se for a chave verificada; cada provedor recebido deve ser o do algoritmo da sua assinatura, e `v2.CreateKeyRotation` recusa um algoritmo da chave nova que não seja o do novo provedor. Na v2.14.0 e anteriores, um registro cujo `new_key` tivesse sido substituído por outra chave, com uma prova de posse assinada por essa chave, era verificado. Um registro cujos kids não são derivados das suas chaves, ou cujo `new_key` falta ou não é a chave verificada, deixa de ser válido; os registros criados com `v2.CreateKeyRotation` com os kids derivados das chaves não mudam.
- **Obsoleto.** `v2.VerifyMultiPartyAuthorization` mantém os parâmetros e o resultado: verifica a forma de um registro e não verifica nenhuma assinatura. `SDKVersion` é `2.15.0`.

<a id="related-releases"></a>

## Publicações relacionadas

As versões atuais em cada registro estão em [Versões publicadas](../../../docs/README.md#published-versions). Outras notas de publicação: [pacotes npm](../../../docs/NPM_RELEASES.md), [Python 2.13.0](../../../docs/PYTHON_RELEASE.md) e [Rust 2.16.0](../../../docs/RUST_RELEASE.md).
