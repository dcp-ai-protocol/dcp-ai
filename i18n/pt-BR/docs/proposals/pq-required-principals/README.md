<sub>[English](../../../../../docs/proposals/pq-required-principals/README.md) · [中文](../../../../zh-CN/docs/proposals/pq-required-principals/README.md) · [Español](../../../../es/docs/proposals/pq-required-principals/README.md) · [日本語](../../../../ja/docs/proposals/pq-required-principals/README.md) · **Português**</sub>

<a id="post-quantum-required-principals-require_pq"></a>

# Principais com pós-quântico obrigatório (`require_pq`)

> Tradução informativa da [versão em inglês](../../../../../docs/proposals/pq-required-principals/README.md), atualizada em 01/12/2026. Proposta não normativa; em caso de divergência, prevalece a versão em inglês. Identificadores, membros JSON, blocos de código e títulos das referências são mantidos sem tradução.

| | |
|---|---|
| **Data** | 01/12/2026 |
| **Versão** | 1 |
| **Classificação** | Pública |
| **Estado** | **Proposta, não normativa.** Nenhum SDK, schema ou padrão a implementa; a verificação e a admissão funcionam como estão especificadas hoje |

> **Aviso.** Este documento propõe uma regra opt-in para verificadores que admitem bundles contra um conjunto de
> confiança, e registra o seu design. Ele não muda nenhuma especificação, schema, SDK ou padrão, e nada aqui é um
> requisito de conformidade. Comentários são bem-vindos em uma issue.

<a id="1-problem"></a>

## 1. Problema

Na vinculação `pq_over_classical` ([DCP-AI v2.0 §5.1](../../../../../spec/DCP-AI-v2.0.md)):

```
classical_sig = Classical.Sign(ctx ∥ 0x00 ∥ C(payload))
pq_sig        = PQ.Sign(ctx ∥ 0x00 ∥ C(payload) ∥ classical_sig)
```

A assinatura pós-quântica cobre a clássica, mas não o contrário. Como dizem as notas de implementação do DCP-AI v2.0
e do [perfil criptográfico](../../../../../spec/profiles/crypto/README.md), remover a assinatura pós-quântica e
trocar o rótulo da vinculação para `classical_only` é aceito quando o modo de verificação efetivo é `classical_only`
ou `hybrid_preferred`, e recusado sob `hybrid_required` e `pq_only`.

Duas consequências:

1. **Troca de rótulo.** Contra um adversário clássico, isso só devolve o que o assinante realmente assinou: reduz a
   garantia que um verificador informa, não a autenticidade.
2. **Nenhuma proteção do lado do assinante.** Um adversário capaz de falsificar Ed25519 no futuro (um adversário
   quântico) poderia falsificar assinaturas `classical_only`, e um verificador no modo `classical_only` ou
   `hybrid_preferred` não consegue distingui-las das genuínas. `hybrid_preferred` é o modo que corresponde ao nível
   `standard`. Um principal que sempre assina de forma híbrida não tem como dizer isso.

O item 2 é o que importa, e nenhuma mudança de formato de mensagem o resolve: um falsificador assina em qualquer
formato que o verificador ainda aceite, enquanto uma assinatura `pq_over_classical` com um componente pós-quântico que
verifica, em qualquer formato, já está fora do alcance do falsificador. O que o resolve é uma regra do verificador,
alimentada por uma fonte que o falsificador não consegue alterar, que exija um componente pós-quântico que verifique,
de uma chave pós-quântica confiável.

O [perfil de admissão `strict-v1`](../../../../../spec/profiles/admission/README.md) já faz isso para os bundles
admitidos: exige `hybrid_required` em todos os níveis de risco. Esta proposta é para implantações que admitem contra
um conjunto de confiança sem `strict-v1`, e para as assinaturas que a admissão de bundles não cobre.

<a id="2-goals"></a>

## 2. Objetivos

- C1. Um principal pode ser declarado como de pós-quântico obrigatório em uma fonte que o adversário não consegue
  falsificar (o conjunto de confiança do operador). Os verificadores então recusam toda assinatura desse principal que
  não tenha um componente pós-quântico que verifique **por uma chave pós-quântica que o mesmo conjunto de confiança
  lista para o mesmo principal**, seja qual for o modo de verificação.
- C2. A regra se aplica, e este documento diz exatamente onde, em todo caminho que consulta um conjunto de confiança;
  ela não afirma cobertura em outros lugares.
- C3. Nada que um verificador aceita hoje é recusado, a menos que o operador defina o sinalizador; nenhum formato no
  fio muda.
- C4. Nenhuma mudança em `dcp-jcs-v1`, nas tags de contexto existentes nem nos KATs do NIST.

<a id="3-proposal-require_pq-per-principal-in-the-trust-set"></a>

## 3. Proposta: `require_pq` por principal no conjunto de confiança

Os principais de um conjunto de confiança
([`principal_trust_set.schema.json`](../../../../../schemas/v2/principal_trust_set.schema.json),
[docs/ADMISSION.md](../../../../../docs/ADMISSION.md)) ganham um membro opcional:

```json
{ "human_id": "human:acme-ops", "require_pq": true, "keys": [ ... ] }
```

**Regra.** Quando uma assinatura por uma chave de um principal com `require_pq: true` é verificada em um caminho que
consulta o conjunto de confiança:

1. a sua vinculação precisa ter um componente pós-quântico (`pq_over_classical`);
2. esse componente precisa verificar;
3. a sua chave precisa ser uma chave pós-quântica listada para **o mesmo principal** no conjunto de confiança, ativa e
   dentro da sua janela de validade no horário do verificador (valem os `not_before`, `expires_at` e `status` do
   conjunto de confiança);
4. caso contrário, a assinatura é recusada com um novo código de erro (`principal_requires_pq`), em todos os modos,
   incluindo `classical_only` e `hybrid_preferred`. Sob `pq_only`, o componente clássico não precisa verificar, como
   hoje.

Uma assinatura na vinculação `pq_over_classical` atual satisfaz a regra: um falsificador de Ed25519 não consegue
produzir um componente ML-DSA-65 que verifique por uma chave confiável. As assinaturas antigas do principal continuam
verificáveis enquanto tiverem a sua parte pós-quântica. O sinalizador é por principal, e não por chave, de modo que
também cobre uma segunda chave clássica enquanto o operador faz a rotação das chaves do principal no conjunto de
confiança, e as assinaturas `classical_only`, que não indicam nenhuma chave pós-quântica.

**Onde se aplica (C2).**

| Caminho | Hoje | Com `require_pq` |
|---|---|---|
| Admissão de bundles (`evaluateAdmissionV2` e os seus equivalentes em Python, Go e Rust): assinaturas do manifesto do bundle e do RPR | Ancoragem das chaves na confiança; híbrido só sob `strict-v1` | Regra aplicada às duas assinaturas |
| Admissão delegada (mandato raiz do DCP-09, `human_composite_sig`) | Ancoragem na confiança | Regra aplicada |
| Autorização multipartes (`mpa-v1`) | Já exige híbrido | Sem mudança (já satisfeita) |
| Servidor de referência e middlewares que carregam um conjunto de confiança | Como a admissão | Como a admissão, pelas mesmas funções |
| `verifySignedBundleV2` sozinho, e os verificadores de confirmação humana, atestação de jurisdição e registros de revogação, que não carregam nenhum conjunto de confiança | Nenhum conjunto de confiança | **Não coberto.** Sem um conjunto de confiança, nada pode proteger um verificador de um falsificador do algoritmo clássico: o falsificador falsificaria também as chaves. |

**Assinaturas de agentes (segunda fase).** Um bundle admitido de um principal `require_pq` traz um passaporte cujas
chaves são autenticadas pela assinatura pós-quântica do principal. Uma segunda fase estende a regra às próprias
assinaturas do agente verificadas contra esse passaporte (registros do DCP-05 ao DCP-09, o handshake A2A): elas
precisam de um componente pós-quântico que verifique, por uma chave desse passaporte. Isso não exige mudança em
`key_entry`, ao contrário de um sinalizador por chave nos passaportes, que os verificadores atuais recusariam (o schema
é fechado). A revisão proposta do handshake A2A
([a2a-handshake-r2](../../../../../docs/proposals/a2a-handshake-r2/README.md)) já o exige para toda assinatura de
handshake.

**Notas de implementação.** As chaves que uma verificação informa (`SignerKeyUse` em TypeScript) também precisam
registrar a vinculação e se o componente pós-quântico verificou, para que a admissão e o cache de verificação possam
aplicar a regra sem verificar duas vezes.

**Ordem de implantação.** O schema do conjunto de confiança é fechado e os carregadores recusam membros
desconhecidos, então um conjunto de confiança com `require_pq` faz um SDK mais antigo falhar ao carregá-lo. Todo
verificador que lê o conjunto de confiança precisa ser atualizado antes de o operador definir o sinalizador.

<a id="4-considered-and-deferred-a-pq_over_classical_v2-binding"></a>

## 4. Considerada e adiada: uma vinculação `pq_over_classical_v2`

Uma nova vinculação em que o componente clássico também se compromete com a versão da vinculação, com os dois
algoritmos e com a chave pública pós-quântica tornaria inútil a troca de rótulo (item 1 do §1):

```
M'            = ctx ∥ 0x00 ∥ "DCP-AI.Composite.v2" ∥ 0x00
                ∥ u8(len(alg_c)) ∥ alg_c ∥ u8(len(alg_pq)) ∥ alg_pq
                ∥ SHA-256(alg_pq ∥ 0x00 ∥ pq_public_key)          (32 bytes)
                ∥ C(payload)
classical_sig = Classical.Sign(M')
pq_sig        = PQ.Sign(M' ∥ classical_sig)
```

`M'` só pode ser decomposto de uma maneira, e o hash que contém tem a mesma pré-imagem que o kid
([DCP-AI v2.0 §3.2](../../../../../spec/DCP-AI-v2.0.md)). Toda mensagem assinada no DCP começa com uma tag de contexto
e `0x00`; nas mensagens atuais, o byte seguinte inicia o JSON canônico, e em `M'` ele é `D`, de modo que as duas
nunca podem ser confundidas, para nenhum dos componentes.

Ela é adiada porque não acrescenta nenhuma proteção contra um falsificador (o §3 faz isso), enquanto exigiria que
todo lugar dos quatro SDKs que nomeia a vinculação aceitasse o novo valor, e acabaria com o propósito da apresentação
compacta, que remove a parte pós-quântica nos níveis baixos. Ela pode ser reconsiderada junto com um tipo de chave
composta no estilo da RFC 10073, que vincula os dois componentes por meio de uma única chave composta e de um rótulo.

**Reforço relacionado, independente da vinculação:** o argumento acima depende de os payloads assinados serem JSON. A
função auxiliar de separação de domínio (`domainSeparatedMessage` e os seus equivalentes) poderia recusar bytes de
payload que contenham `0x00`; o JSON canônico nunca os contém, então nenhum chamador conforme é afetado.

<a id="5-comparison"></a>

## 5. Comparação

| | Hoje (`pq_over_classical`) | `require_pq` | Vinculação v2 adiada | ML-DSA composto da RFC 10073 |
|---|---|---|---|---|
| Mensagens dos componentes | Clássico sobre `ctx ∥ 0x00 ∥ payload`; PQ sobre isso mais a assinatura clássica | Sem mudança | Os dois sobre `M'`; o PQ também sobre a assinatura clássica | Os dois componentes, em paralelo, sobre `M' = Prefix ∥ Label ∥ len(ctx) ∥ ctx ∥ PH(M)` (§2.2) |
| Chaves | Chaves e kids separados | Sem mudança | Sem mudança | Uma chave composta; o §9.3 proíbe reutilizar as chaves dos componentes em outros lugares |
| Remoção da parte PQ | Assinatura `classical_only` válida | Recusada para principais sinalizados | Inútil para os verificadores DCP | Não separabilidade fraca para os dois componentes e uma forma forte limitada para o ML-DSA (§9.2.3, com as definições da RFC 9955) |
| O assinante pode exigir PQ | Não | Sim, por principal, pelo conjunto de confiança do operador | Não, por si só | Implícito na chave composta |

<a id="6-planned-vectors"></a>

## 6. Vetores planejados

Um novo `tests/interop/v2/require_pq_vectors.json`, nos caminhos de admissão, de admissão delegada e multipartes:

- **Aceitos:** um principal sinalizado com assinaturas `pq_over_classical` atuais, em todos os modos; um principal não
  sinalizado com os resultados atuais inalterados em todos os modos (regressão).
- **Recusados:** um principal sinalizado com uma assinatura `classical_only`, sob `classical_only` e
  `hybrid_preferred`; com uma assinatura cuja parte pós-quântica foi removida e cujo rótulo foi trocado; com um
  componente pós-quântico que não verifica; com uma chave pós-quântica que não está no conjunto de confiança, que
  pertence a outro principal, que está expirada ou revogada no conjunto de confiança, ou fora de `not_before`.
- **Configuração:** um conjunto de confiança com `require_pq` do tipo errado.

<a id="7-impact"></a>

## 7. Impacto

| Área | Mudança |
|---|---|
| SDKs (TypeScript, Python, Go, Rust; WASM a partir do Rust) | O carregador do conjunto de confiança lê `require_pq`; a admissão, a admissão delegada e o avaliador multipartes aplicam a regra; as chaves de assinante informadas registram a vinculação e o resultado PQ; um novo código de erro |
| Schemas | `principal_trust_set.schema.json`: `require_pq` opcional |
| Especificações | Perfil de admissão (regra, código de erro, caminhos cobertos e não cobertos), DCP-AI v2.0 §7 e §19, perfil criptográfico, `docs/ADMISSION.md`; cinco idiomas |
| Servidor e middlewares | Nada de novo: eles passam o conjunto de confiança que já carregam |

<a id="8-proposed-choices"></a>

## 8. Escolhas propostas

| Questão | Resposta proposta |
|---|---|
| `require_pq` por principal no conjunto de confiança | Sim, em uma versão minor, com a ordem de implantação do §3 |
| Extensão às próprias assinaturas do agente em bundles admitidos | Sim, após a primeira fase, junto com o trabalho do handshake A2A |
| Nova vinculação `pq_over_classical_v2` | Adiada (§4) |
| Recusar `0x00` nos bytes de payload na função auxiliar de separação de domínio | Sim, como um pequeno reforço independente da vinculação |

<a id="9-references"></a>

## 9. Referências

- [DCP-AI v2.0](../../../../../spec/DCP-AI-v2.0.md) §3.2, §4, §5, §7, §19; o
  [perfil de admissão](../../../../../spec/profiles/admission/README.md); o
  [perfil criptográfico](../../../../../spec/profiles/crypto/README.md) (notas de implementação);
  [CANONICALIZATION_PROFILE.md](../../../../../spec/CANONICALIZATION_PROFILE.md), regra 3 (caracteres de controle
  escapados).
- [RFC10073] RFC 10073, novembro de 2026, Proposed Standard: ML-DSA composto (antes
  draft-ietf-lamps-pq-composite-sigs; §2.2 representante da mensagem, §9.2.3 não separabilidade, §9.3 reutilização
  de chaves).
- [RFC9955] RFC 9955, julho de 2026 (§1.3.3 e §1.3.4: não separabilidade fraca e forte, a partir de N. Bindel,
  B. Hale, *A Note on Hybrid Signature Schemes*, ePrint 2023/423).
- N. Bindel, U. Herath, M. McKague, D. Stebila, *Transitioning to a Quantum-Resistant Public Key Infrastructure*,
  PQCrypto 2017, LNCS 10346, ePrint 2017/460 (introduz a não separabilidade para assinaturas híbridas).
- [FIPS204] NIST, *Module-Lattice-Based Digital Signature Standard*, FIPS 204, 13/08/2024 (§5.2 string de contexto);
  [FIPS205] NIST, *Stateless Hash-Based Digital Signature Standard*, FIPS 205, 13/08/2024 (§10.2 string de contexto).
