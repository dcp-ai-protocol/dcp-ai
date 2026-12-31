<sub>[English](../../../../../docs/proposals/a2a-handshake-r2/README.md) · [中文](../../../../zh-CN/docs/proposals/a2a-handshake-r2/README.md) · [Español](../../../../es/docs/proposals/a2a-handshake-r2/README.md) · [日本語](../../../../ja/docs/proposals/a2a-handshake-r2/README.md) · **Português**</sub>

<a id="a2a-handshake-revision-2-dcp-a2ar2"></a>

# Revisão 2 do handshake A2A (`dcp-a2a/r2`)

> Tradução informativa da [versão em inglês](../../../../../docs/proposals/a2a-handshake-r2/README.md), atualizada em 02/12/2026. Proposta não normativa; em caso de divergência, prevalece a versão em inglês. Identificadores, nomes de mensagens, rótulos, membros JSON, blocos de código e títulos das referências são mantidos sem tradução.

| | |
|---|---|
| **Data** | 01/12/2026, atualizada em 02/12/2026 |
| **Versão** | 2 |
| **Classificação** | Pública |
| **Estado** | **Proposta, não normativa.** O [DCP-04 §3](../../../../../spec/DCP-04.md#3-handshake-protocol) continua em revisão, com o seu aviso. Os quatro SDKs implementam esta revisão em `main`, como código-fonte que não está em nenhuma versão publicada (§13) |

> **Aviso.** Este documento propõe um substituto para o handshake do DCP-04 §3 e para as partes criptográficas do
> §4, e registra o seu design. Ele não muda nenhuma especificação, schema ou padrão; os SDKs o implementam por trás
> de uma nova API (§13). Até que uma revisão do DCP-04 §3 seja publicada, vale o seu aviso: não implemente o §3 tal
> como está escrito e não trate como autenticada uma sessão estabelecida com ele. Nada aqui é um requisito de
> conformidade. Comentários são bem-vindos em uma issue.

<a id="1-summary"></a>

## 1. Resumo

O handshake publicado no DCP-04 §3 (aqui **r1**) está em revisão desde 18/11/2026. Como diz o seu aviso, as suas
mensagens não são assinadas com as chaves dos agentes, de modo que concluí-lo não estabelece qual agente está do outro
lado. Esta proposta descreve o **r2**, uma troca de chaves autenticada por assinaturas no estilo do TLS 1.3 e do
SIGMA-I:

- **Uma única troca de chaves efêmera com X-Wing** (ML-KEM-768 + X25519), cujo combinador vincula o texto cifrado e
  a chave pública do X25519.
- **Um único hash acumulado da transcrição** sobre todas as mensagens do handshake, incluindo a negociação, os dois
  bundles e os valores do KEM.
- **Cada agente assina a transcrição** com as chaves do seu próprio passaporte, como uma assinatura composta
  Ed25519 + ML-DSA-65 sob um novo contexto `DCP-AI.v2.A2AHandshake`, e **a autentica com um MAC** usando uma chave
  derivada do segredo compartilhado (Finished). O bundle mostra quais chaves pertencem a qual agente e a qual principal; a
  assinatura mostra que a contraparte as possui, nesta sessão.
- **A identidade autenticada é o par (`human_id` do principal, `agent_id`).** O bundle da contraparte precisa passar
  pela admissão contra o conjunto de confiança local, e o iniciador verifica que o respondente é o par que ele
  pretendia alcançar. Os identificadores de agente são escolhidos por cada principal, de modo que um `agent_id`
  sozinho não identifica um agente entre principais diferentes.
- **Um escalonamento de chaves no estilo do TLS 1.3** (HKDF com rótulos) fornece chaves separadas para cada direção,
  nonces AEAD determinísticos e um único `session_id` de 256 bits.
- **As sessões terminam junto com as credenciais da contraparte**: a sua duração é limitada pelo bundle e pelas
  chaves da contraparte, e a revogação é verificada de novo durante a sessão.
- **Versionamento explícito sem fallback, com uma forma de extensão**: as implementações do r2 nunca falam r1,
  ignoram ofertas e extensões desconhecidas (que ainda assim entram na transcrição) e nunca tentam de novo com uma
  oferta mais curta.
- **A retomada com desafio** é especificada como uma extensão separada (§12), não proposta para uma primeira
  implementação.

```
Initiator I                                              Responder R
  A2A_HELLO       protocols, suites, sig suites, X-Wing pk_e,
                  nonce_I, responder_agent_id, min tier        ------>
                                                               <------  A2A_WELCOME   suite, nonce_R, X-Wing ct
                                                                          {R identity: bundle, tier, ...}
                                                                          {R signature over TH(3)}
                                                                          {R Finished over TH(4)}
  A2A_CONFIRM     {I identity: bundle, capabilities, delegation}
                  {I signature over TH(7)}
                  {I Finished over TH(8)}                      ------>
                                                               <------  A2A_RECORD [established]
  A2A_RECORD [data] <=================== per-direction keys ===================> A2A_RECORD [data]

  {...} = encrypted under the handshake traffic key of the sender's direction
```

<a id="2-scope"></a>

## 2. Escopo

O r2 substitui o DCP-04 §3 (handshake) e as partes criptográficas do §4: a troca de chaves e o seu combinador, a
derivação das chaves de sessão, o identificador de sessão, a proteção das mensagens, a renovação da chave e a
retomada. Ele também revisa a extensão de delegação do [DCP-09 §8](../../../../../spec/DCP-09.md), cujo aviso remete
à mesma revisão. A descoberta (§2), o modelo de confiança (§5, reformulado no §8 abaixo), a auditoria (§6) e os
transportes (§7) mantêm a sua estrutura.

<a id="3-threat-model-and-goals"></a>

## 3. Modelo de ameaças e objetivos

**Adversários.**

- Um atacante de rede que lê, descarta, reordena, repete, reflete e injeta mensagens, e pode abrir qualquer número
  de sessões com agentes honestos (Dolev–Yao).
- Um atacante que tem qualquer número de bundles publicados ou capturados, mas não as chaves privadas dos seus
  passaportes.
- Uma parte maliciosa mas legítima: um principal do conjunto de confiança local, com os seus próprios bundles e
  chaves válidos, que tenta se passar por outro agente ou principal, ou fazer uma parte honesta acreditar que fala
  com outra parte (vinculação incorreta de identidade, *identity misbinding*, também chamada de *unknown key-share*
  [SIGMA] [UKS]).
- Um adversário quântico *harvest-now-decrypt-later*, que grava o tráfego hoje; e um adversário quântico ativo no
  futuro, capaz de falsificar Ed25519 e quebrar o X25519, mas não o ML-DSA-65 nem o ML-KEM-768.
- Um atacante que mais tarde compromete as chaves de longo prazo do passaporte de um agente, ou o estado de uma
  sessão.

**Objetivos.**

| Id | Objetivo | Significado no r2 |
|---|---|---|
| G1 | Autenticação mútua vinculada à identidade DCP | Quando I conclui, R é o par (`human_id`, `agent_id`) que I pretendia alcançar, admitido pelo conjunto de confiança de I, e R executou este handshake com I. Simetricamente para R, que fica sabendo o par de I. Vinculada a chaves do passaporte de um bundle admitido desse principal. |
| G2 | Sigilo futuro (forward secrecy) | As chaves de sessão continuam secretas após um comprometimento posterior das chaves de passaporte das duas partes ou do conjunto de confiança. |
| G3 | Vinculação à transcrição | As duas partes concordam sobre cada mensagem do handshake: versão, suítes, suítes de assinatura, extensões, nível, valores do KEM, nonces, identidades, capacidades e delegação. Qualquer alteração faz o handshake falhar. O que R decide após o handshake (`established`) é protegido por chaves derivadas da transcrição completa. |
| G4 | KEM híbrido robusto | O segredo compartilhado continua secreto, e o KEM continua IND-CCA, enquanto o ML-KEM-768 ou o X25519 for seguro. |
| G5 | Retomada com desafio | Somente se a extensão do §12 for implementada: uma retomada não pode ser repetida nem refletida, exige prova recente de atividade (liveness) dos dois lados, mantém o sigilo futuro e nunca reutiliza chaves nem contadores. |
| G6 | Chaves por direção | Nenhuma chave, nonce ou contador é compartilhado entre as direções; a reflexão de um registro de volta ao seu remetente falha. |
| G7 | Autenticação pós-quântica | Uma parte só se autentica com uma assinatura composta cujo componente ML-DSA-65 verifica, e toda fonte de confiança usada (conjunto de confiança, diretório) é ela própria autenticada de forma pós-quântica; uma falsificação de Ed25519 sozinha não autentica. |
| G8 | Resistência ao rebaixamento | Nenhum atacante consegue fazer duas partes r2 concordarem com uma versão, suíte, suíte de assinatura ou nível mais fraco do que ambas escolheriam sem interferência. |
| G9 | Limitada pelas credenciais | Uma sessão não sobrevive ao bundle nem às chaves de handshake da contraparte, e termina dentro de um tempo limitado após a revogação da contraparte ou das suas chaves. |

**Fora dos objetivos.** Ocultar a identidade do respondente de um atacante ativo (ela é revelada antes de o
iniciador se autenticar, como no TLS 1.3 e no SIGMA-I); ocultar `responder_agent_id` de um observador passivo (como o
SNI do TLS); análise de tráfego; negação de serviço além do §16; segurança pós-comprometimento contra um atacante
ativo (§10); autorização (a admissão e a autenticação nunca autorizam uma ação, veja
[docs/ADMISSION.md](../../../../../docs/ADMISSION.md)).

<a id="4-design-choices-and-comparison-with-known-designs"></a>

## 4. Escolhas de design e comparação com designs conhecidos

<a id="41-what-r2-borrows"></a>

### 4.1 O que o r2 toma emprestado

| Elemento do r2 | Origem | Por quê |
|---|---|---|
| Assinar a transcrição e depois autenticá-la com um MAC usando uma chave da troca | SIGMA ("sign-and-MAC") [SIGMA]; CertificateVerify + Finished do TLS 1.3 [TLS13 §4.4.3, §4.4.4] | Uma assinatura sobre os dois valores efêmeros mais a identidade do próprio assinante impede a personificação e a vinculação incorreta de identidade; o MAC confirma a chave e vincula a identidade a ela. Funciona com as chaves de assinatura que o DCP já tem. |
| Hash acumulado da transcrição sobre todas as mensagens | Hash da transcrição do TLS 1.3 [TLS13 §4.4.1]; hash do handshake `h` e `MixHash` do Noise [Noise §5.2] | Um único valor vincula toda a negociação; o rebaixamento e a junção de sessões (splicing) falham na assinatura ou no Finished. |
| Identidades cifradas após a troca de chaves | TLS 1.3 (EncryptedExtensions, Certificate sob as chaves de handshake) | O bundle, as capacidades e os mandatos de I (identificadores de principal e de organização, escopos) ficam ocultos para observadores passivos, e I só se revela depois de autenticar R (SIGMA-I). Para R, oculta pouco (o seu `agent_id` está no HELLO e o seu bundle costuma ser público), mas mantém um único caminho de código. |
| Escalonamento de chaves com HKDF-Extract/Expand-Label, segredo de tráfego separado por direção, `nonce = iv XOR seq` | TLS 1.3 [TLS13 §7.1, §7.3, §5.3]; `ComputeNonce` do HPKE [RFC9180 §5.2]; `Split()` do Noise [Noise §5.2] | Nenhuma chave compartilhada entre as direções, nenhuma colisão de IV aleatório, derivações com separação de domínio. |
| KEM X-Wing | [XWING] §5.3: `SHA3-256(ss_M ∥ ss_X ∥ ct_X ∥ pk_X ∥ label)`; a mesma construção que `MLKEM768-X25519` (KEM id `0x647a`) do [HPKE-PQ] | IND-CCA se qualquer um dos componentes for [XWING-PAPER]; tamanhos fixos; disponível nas bibliotecas dos ecossistemas dos quatro SDKs, ou fácil de compor a partir delas (§15). |
| Extensões ignoradas mas incluídas no hash, sem fallback | Regras de extensões e proteção contra rebaixamento do TLS 1.3 [TLS13 §4.1.3, §4.2] | Revisões posteriores podem acrescentar ofertas sem quebrar as partes r2, e as ofertas não podem ser removidas sem que se perceba. |
| Retomada (só como extensão) com binder e KEM novo | `psk_dhe_ke` e binders de PSK do TLS 1.3 [TLS13 §4.2.9, §4.2.11]; o ataque Selfie ao PSK do TLS 1.3 [SELFIE] | Sigilo futuro e um desafio, com a correção contra reflexão de que as implantações de TLS precisaram. |

<a id="42-comparison"></a>

### 4.2 Comparação

| Propriedade | r2 (esta proposta) | TLS 1.3 (autenticação mútua) | Noise XX / PQNoise pqXX | SIGMA-I |
|---|---|---|---|---|
| Autenticação | Assinatura composta sobre a transcrição + Finished | Assinatura (CertificateVerify) + Finished | DH estático (XX) ou KEM estático (pqXX) | Assinatura + MAC |
| Tipo de chave de longo prazo usado | Chaves de assinatura do passaporte já existentes | Chaves de assinatura do certificado | Chaves DH/KEM estáticas | Chaves de assinatura |
| Nome vinculado à chave por | Conjunto de confiança: chaves do principal → bundle → passaporte (`human_id`, `agent_id`) | Certificado emitido por uma autoridade certificadora | Fora de banda | Fora de banda (certificados) |
| Sigilo futuro | X-Wing efêmero | (EC)DHE efêmero ou híbrido | DH/KEM efêmero | DH efêmero |
| Vinculação à transcrição | Hash acumulado, assinado e autenticado com MAC | Hash da transcrição | `h` (MixHash) | Efêmeros assinados + identidade autenticada com MAC |
| Combinador do KEM híbrido | X-Wing | Concatenação dos segredos compartilhados; segura porque o escalonamento de chaves cobre a transcrição com as contribuições de chave (shares) [RFC10024 §6] | n/a (o pqXX mistura cada KEM separadamente) | n/a |
| Chaves por direção | Sim | Sim | Sim (`Split`) | Sim (típico) |
| Retomada | Nenhuma no núcleo; extensão com binder, desafio e vinculação aos papéis | PSK + binder (+ (EC)DHE) | n/a | n/a |
| Proteção da identidade | I contra ativo, R contra passivo | Cliente contra ativo, servidor contra passivo | XX: I contra ativo, R contra passivo [Noise §7.8] | I contra ativo, R contra passivo |

<a id="43-alternatives-considered-and-not-chosen"></a>

### 4.3 Alternativas consideradas e não escolhidas

1. **Usar o TLS 1.3 e vincular a ele as identidades DCP com um exporter.** Cada agente assinaria um valor de exporter
   do TLS [TLS13 §7.5] com as chaves do seu passaporte, sobre uma conexão TLS com troca de chaves híbrida
   [RFC10024]. Isso reutiliza um protocolo já avaliado e exige muito menos código criptográfico novo. Não foi
   escolhido como design base porque o DCP-04 promete um canal de ponta a ponta entre agentes e independência de
   transporte (§1.1, §7), enquanto o TLS funciona salto a salto e normalmente termina em um gateway ou balanceador de
   carga na frente do agente: a assinatura vincularia então a sessão TLS do gateway. Os retransmissores (relays), e o
   estilo HTTP JSON-RPC da integração com o Google A2A, não transportam uma única conexão TLS de ponta a ponta. E o
   módulo padrão `ssl` do Python não tem exporter de material de chaves (verificado no 3.12 e no 3.13). Continua
   sendo uma opção sólida para implantações em que os próprios agentes terminam o TLS; um perfil posterior poderia
   defini-la.
2. **Noise ou autenticação no estilo do KEMTLS com chaves KEM de longo prazo** [PQNOISE] [KEMTLS]. Dispensa
   assinaturas e foi bem analisado, mas as identidades DCP são chaves de assinatura em passaportes, e a admissão
   confia em chaves de assinatura. Acrescentar chaves KEM de longo prazo aos passaportes muda o modelo central de
   identidade.
3. **Dois encapsulamentos (cada lado para a chave efêmera do outro).** Com autenticação por assinatura, uma única
   troca efêmera-efêmera já dá sigilo futuro; um segundo encapsulamento acrescenta custo e nenhuma propriedade.
4. **Assinaturas sem Finished.** O MAC é barato e dá confirmação explícita da chave e a vinculação entre identidade e
   chave do SIGMA; mantido.
5. **Transcrição sobre os bytes brutos transmitidos em vez de JSON canônico.** Os bytes brutos evitam a
   canonicalização, mas deixam de funcionar assim que um transporte recodifica o JSON (gRPC, CBOR conforme o DCP-04
   §7.2, gateways). O r2 calcula o hash dos bytes canônicos `dcp-jcs-v1`, como todas as outras assinaturas do DCP
   (§6.1).
6. **Retomada no núcleo.** Em cada lado, economiza uma assinatura composta e uma verificação, e a admissão pode
   reutilizar um resultado em cache, ao custo de um binder, de um estado de uso único compartilhado por todas as instâncias do respondente, de
   uma superfície de reflexão e de um segundo layout de transcrição. Movida para uma extensão (§12).

<a id="5-building-blocks"></a>

## 5. Blocos de construção

### 5.1 Suíte

Uma suíte é definida: **`XWING_SHA256_AES256GCM`**.

| Componente | Escolha |
|---|---|
| KEM | X-Wing [XWING]: chave pública de 1216 bytes (`pk_M ∥ pk_X`), texto cifrado de 1120 bytes (`ct_M ∥ ct_X`), segredo compartilhado de 32 bytes, com as duas verificações do §5.2 |
| Hash | SHA-256 (transcrição, HKDF) |
| KDF | HKDF-SHA256 [RFC5869] com os rótulos do §6.2 |
| AEAD | AES-256-GCM, nonce de 12 bytes, tag de 16 bytes |

O identificador `x25519-ml-kem-768` do r1 não é reutilizado. Uma suíte futura (por exemplo, com ChaCha20-Poly1305 ou
ML-KEM-1024) recebe um novo identificador e passa pelo §11.

**Suítes de assinatura.** Uma é definida: **`ed25519+ml-dsa-65`**, uma assinatura composta na vinculação
`pq_over_classical` do [DCP-AI v2.0 §5.1](../../../../../spec/DCP-AI-v2.0.md). `ed25519+slh-dsa-192f` pode ser
acrescentada mais tarde pela mesma negociação. Uma assinatura apenas clássica nunca é aceita no r2 (G7).

<a id="52-x-wing-requirements"></a>

### 5.2 Requisitos do X-Wing

- As chaves públicas e os textos cifrados viajam como base64 canônico com padding de exatamente 1216 e 1120 bytes;
  qualquer outra coisa é recusada antes de qualquer operação do KEM.
- Antes de encapsular, R executa sobre `pk_M` a verificação da chave de encapsulamento do ML-KEM do [FIPS203 §7.2].
- **Acréscimo ao X-Wing:** uma saída do X25519 toda em zeros (um `pk_X` ou `ct_X` de ordem baixa) aborta o
  handshake. O [XWING] não faz essa verificação e as bibliotecas diferem, por isso o comportamento é fixado aqui, como
  a RFC 10024 §4.3 faz para o TLS. Isso só afeta entradas maliciosas.
- O iniciador gera um novo par de chaves X-Wing para cada handshake e cada renovação da chave, usa-o uma única vez e
  apaga a chave privada assim que o segredo compartilhado é derivado.
- No resto, as implementações seguem exatamente o [XWING]. O combinador inclui o texto cifrado e a chave pública do
  X25519 e omite os do ML-KEM. O draft diz que essa omissão depende de como funciona a transformação de
  Fujisaki–Okamoto do ML-KEM e que não se sabe se é segura para KEMs em geral; o artigo do X-Wing a prova para o
  ML-KEM-768 [XWING-PAPER], e o [HYBRID-KEMS] §6.1.2 dá nome à propriedade de que ela precisa (C2PRI). Nenhum outro
  KEM pós-quântico pode ser usado sob este identificador de suíte.
- Uma implementação cuja biblioteca de ML-KEM não consiga derivar chaves a partir de uma semente pode guardar a chave
  privada expandida do seu próprio par de chaves efêmero (o [XWING] §5.5.1 permite guardar em cache a chave
  expandida); o formato no fio, o encapsulamento, o desencapsulamento e o combinador não mudam. As preocupações de
  vinculação levantadas para chaves ML-KEM expandidas formadas de modo malicioso [SCHMIEG] [CDM24] não se aplicam a
  um par de chaves que a própria parte gerou e nunca importa. Ainda assim, ela precisa passar nos vetores de
  encapsulamento e do combinador (§14).

<a id="53-notation"></a>

### 5.3 Notação

- `C(x)`: os bytes canônicos `dcp-jcs-v1` do valor JSON `x`
  ([CANONICALIZATION_PROFILE.md](../../../../../spec/CANONICALIZATION_PROFILE.md)).
- `H(x)`: SHA-256. `HMAC`: HMAC-SHA256. `∥`: concatenação. `u8`, `u16be`, `u32be`, `u64be`: inteiros big-endian.
- O base64 é o alfabeto padrão canônico com padding; o hex é em minúsculas. Os decodificadores recusam entradas não
  canônicas.
- Todo rótulo abaixo começa com o prefixo `"dcp-a2a-r2 "`. O identificador do protocolo no fio é `"dcp-a2a/r2"`.

<a id="6-transcript-and-key-schedule"></a>

## 6. Transcrição e escalonamento de chaves

<a id="61-transcript-and-json-handling"></a>

### 6.1 Transcrição e tratamento do JSON

A transcrição é uma lista de cadeias de bytes `e1, e2, ...` (o §7 diz quais). Após `k` entradas:

```
TH(k) = H( "dcp-a2a-r2 transcript" ∥ 0x00 ∥ u32be(len(e1)) ∥ e1 ∥ ... ∥ u32be(len(ek)) ∥ ek )
```

As entradas JSON entram no hash como os seus bytes canônicos, e toda mensagem passa pelas mesmas verificações de
ingresso que a admissão a partir de bytes ([perfil de admissão](../../../../../spec/profiles/admission/README.md):
`NUMBER_NOT_PORTABLE`, `INGRESS_PARSER_MISMATCH`): decodificação UTF-8 com erro fatal, sem chaves duplicadas, sem
surrogates isolados, apenas inteiros portáveis.

- **Partes em claro** (o HELLO e as partes em claro do WELCOME e do CONFIRM) podem ser recodificadas por um
  transporte, então o receptor calcula o hash de `C(parse(bytes))`. Os espaços em branco e a ordem dos membros do JSON
  são, portanto, livres; todo *valor* base64 e hex dentro delas ainda precisa ser canônico.
- **Textos claros selados** nunca atravessam um transporte que recodifica, então já devem (MUST) ser canônicos: o
  receptor verifica `bytes == C(parse(bytes))` e aborta caso contrário. Os seus membros entram então na transcrição
  como `C(member)`.

Cada lado calcula o hash exatamente daquilo sobre o que age, de modo que uma diferença de parser entre duas
implementações só pode fazer um handshake falhar, nunca fazer as partes concordarem sobre conteúdos diferentes.

<a id="62-labeled-hkdf"></a>

### 6.2 HKDF com rótulos

Como no TLS 1.3 [TLS13 §7.1], com o prefixo do §5.3:

```
HKDF-Expand-Label(S, L, Ctx, N) = HKDF-Expand(S, u16be(N) ∥ u8(len("dcp-a2a-r2 " ∥ L)) ∥ "dcp-a2a-r2 " ∥ L
                                              ∥ u8(len(Ctx)) ∥ Ctx, N)
Derive-Secret(S, L, TH)         = HKDF-Expand-Label(S, L, TH, 32)
Traffic(S)                      = key: HKDF-Expand-Label(S, "key", "", 32), iv: HKDF-Expand-Label(S, "iv", "", 12)
Finished-Key(S)                 = HKDF-Expand-Label(S, "finished", "", 32)
```

<a id="63-full-handshake"></a>

### 6.3 Handshake completo

```
ss     = X-Wing shared secret                                   (32 bytes)
HS     = HKDF-Extract(salt = 0^32, IKM = ss)
hs_i2r = Derive-Secret(HS, "i hs traffic", TH(2))               hs_r2i = Derive-Secret(HS, "r hs traffic", TH(2))
MS     = HKDF-Extract(salt = Derive-Secret(HS, "derived", H("")), IKM = 0^32)
ap_i2r[0] = Derive-Secret(MS, "i ap traffic", TH(9))            ap_r2i[0] = Derive-Secret(MS, "r ap traffic", TH(9))
sid    = Derive-Secret(MS, "session id", TH(9))                 session_id = hex(sid)   (64 characters)
```

`session_id` é público; é o único identificador de sessão, nos registros, nas entradas de auditoria do DCP-04 §6 e
para a verificação entre cadeias. As chaves de aplicação vêm da transcrição completa `TH(9)`, então vinculam as duas
identidades; o r2 não tem 0.5-RTT nem dados antecipados (early data). Cada parte apaga `ss`, `HS`, os segredos de
handshake e as chaves de Finished assim que `A2A_CONFIRM` é processada.

<a id="7-messages"></a>

## 7. Mensagens

As mensagens do handshake são objetos JSON com schemas a acrescentar em `schemas/v2/a2a/`. Os seus membros conhecidos
são fixos, com uma exceção para a extensibilidade: um objeto opcional `extensions` cujos membros desconhecidos são
ignorados pelo receptor, mas fazem parte da entrada incluída no hash (§11). As listas de ofertas contêm strings
restritas por um padrão (pattern), não por uma enumeração, de modo que um valor de uma revisão posterior é ignorado em
vez de recusado.

<a id="71-a2a_hello-i-r-clear"></a>

### 7.1 `A2A_HELLO` (I → R, em claro)

```json
{
  "type": "A2A_HELLO",
  "protocols": ["dcp-a2a/r2"],
  "suites": ["XWING_SHA256_AES256GCM"],
  "signature_suites": ["ed25519+ml-dsa-65"],
  "kem_share": { "suite": "XWING_SHA256_AES256GCM", "public_key_b64": "<1216 bytes>" },
  "nonce": "<32 random bytes, hex>",
  "responder_agent_id": "agent:acme-purchasing-001",
  "min_security_tier": "elevated",
  "extensions": {}
}
```

`responder_agent_id` é o agente que I quer. I também sabe, pela sua própria configuração ou por um diretório em que
confia (§8.2), qual `human_id` de principal espera para esse agente; essa expectativa é local e não é enviada.
Transcrição: `e1 = C(HELLO)`.

<a id="72-r-on-hello"></a>

### 7.2 R ao receber o HELLO

R verifica: `type`; `protocols` contém `"dcp-a2a/r2"`; `kem_share.suite` é uma suíte que R suporta e está listada
em `suites` (R deve (MUST) usar a suíte de `kem_share` ou rejeitar com `unsupported_suite`; um mecanismo de nova
tentativa fica para uma revisão posterior, §11); o tamanho e a codificação da chave do §5.2; `nonce` tem 64
caracteres hex em minúsculas; `responder_agent_id` é um agente que R hospeda (senão, `unknown_agent`);
`min_security_tier` é um nível conhecido; há pelo menos uma suíte de assinatura em comum. Os limites de taxa se
aplicam aqui (§16). Só então R encapsula.

### 7.3 `A2A_WELCOME` (R → I)

Parte em claro:

```json
{
  "type": "A2A_WELCOME",
  "protocol": "dcp-a2a/r2",
  "suite": "XWING_SHA256_AES256GCM",
  "nonce": "<32 random bytes, hex>",
  "kem_ciphertext_b64": "<1120 bytes>",
  "extensions": {},
  "sealed_b64": "<AEAD ciphertext and tag>"
}
```

`e2 = C(WELCOME without sealed_b64)`. R calcula `ss` encapsulando para `kem_share`, e depois `HS` e `hs_r2i`.

Parte selada, AES-256-GCM sob `Traffic(hs_r2i)` com nonce `iv` (sequência 0) e AAD `TH(2)`; o texto claro é a forma
canônica de:

```json
{
  "identity": {
    "agent_id": "agent:acme-purchasing-001",
    "bundle": { "...SignedBundleV2..." },
    "signature_suite": "ed25519+ml-dsa-65",
    "accepted_signature_suites": ["ed25519+ml-dsa-65"],
    "resolved_security_tier": "elevated",
    "delegation": { "...optional, §8.5..." }
  },
  "auth": { "...composite signature over TH(3), §7.5..." },
  "finished_b64": "<HMAC(Finished-Key(hs_r2i), TH(4))>"
}
```

`e3 = C(identity)`, `e4 = C(auth)`, `e5 = finished` (os 32 bytes brutos).

### 7.4 `A2A_CONFIRM` (I → R)

Parte em claro `{ "type": "A2A_CONFIRM", "protocol": "dcp-a2a/r2", "sealed_b64": "..." }`;
`e6 = C(CONFIRM without sealed_b64)`. Selada sob `Traffic(hs_i2r)`, sequência 0, AAD `TH(6)`:

```json
{
  "identity": {
    "agent_id": "agent:globex-sales-002",
    "bundle": { "...SignedBundleV2..." },
    "signature_suite": "ed25519+ml-dsa-65",
    "requested_capabilities": ["negotiate", "purchase_order"],
    "delegation": { "...optional, §8.5..." }
  },
  "auth": { "...composite signature over TH(7)..." },
  "finished_b64": "<HMAC(Finished-Key(hs_i2r), TH(8))>"
}
```

`e7 = C(identity)`, `e8 = C(auth)`, `e9 = finished`.

**Cada chave de handshake sela exatamente uma mensagem.** Uma retransmissão reenvia os mesmos bytes; uma mensagem
nunca é selada duas vezes, então nenhum par (chave, nonce) se repete.

<a id="75-handshake-signature"></a>

### 7.5 Assinatura do handshake

O payload assinado é reconstruído pelo verificador, nunca tirado do fio:

```json
{
  "type": "a2a_handshake_signature",
  "protocol": "dcp-a2a/r2",
  "role": "responder",
  "human_id": "<signer's principal human_id>",
  "agent_id": "<signer's agent_id>",
  "transcript_hash": "<hex of TH(3) for R, TH(7) for I>",
  "classical_kid": "<kid of the Ed25519 key>",
  "pq_kid": "<kid of the ML-DSA-65 key>"
}
```

`auth` é uma `composite_sig` (`pq_over_classical`) sobre `"DCP-AI.v2.A2AHandshake" ∥ 0x00 ∥ C(payload)`, com o
passo clássico e o passo PQ do DCP-AI v2.0 §5.1. Os dois componentes devem (MUST) verificar. `role` dá às duas
direções mensagens assinadas distintas, como o TLS 1.3 faz com as suas duas strings de contexto do CertificateVerify
[TLS13 §4.4.3]. O par (`human_id`, `agent_id`) é a identidade reivindicada (também presente no bundle da transcrição;
repetida aqui para que a declaração assinada seja explícita). Incluir os dois kids faz o componente clássico se
comprometer com a chave pós-quântica que o acompanha.

O novo contexto seria acrescentado aos contextos aceitos dos quatro SDKs e mantido fora do mapa congelado
`DCP_CONTEXTS` de 19 entradas, como foi feito com `DCP-AI.v2.MandateAcknowledgment` (DCP-AI v2.0 §4.1, nota de
07/11/2026), de modo que o vetor `domain_separation_all_contexts` não muda.

<a id="76-processing"></a>

### 7.6 Processamento

**I ao receber o WELCOME:** verifica a parte em claro contra a sua oferta (protocolo, suíte igual a
`kem_share.suite`); desencapsula (com as verificações do §5.2); deriva `HS`, `hs_r2i`, `hs_i2r`; abre a parte selada;
verifica a forma canônica; executa o §8 sobre `identity` (admissão, o par igual ao par esperado, suíte de assinatura
oferecida, regra do nível); verifica `auth` sobre `TH(3)` com as chaves do passaporte indicadas pelos seus kids;
verifica o Finished sobre `TH(4)` em tempo constante.

**R ao receber o CONFIRM:** abre com `hs_i2r`; verifica a forma canônica; executa o §8 sobre a identidade (admissão,
a política de aceitação de R para esse par, suíte de assinatura em `accepted_signature_suites`); verifica `auth`
sobre `TH(7)`; verifica o Finished sobre `TH(8)`; deriva `MS`, os segredos de aplicação e `session_id`; depois envia o
registro `established` (§9.4), o primeiro registro `r2i` da época 0.

**I ao receber `established`:** a sessão está aberta; I não envia dados de aplicação antes disso. R não envia nada
antes de ter processado o CONFIRM.

**As falhas durante o handshake** o encerram com um `A2A_REJECT` em claro (§11) ou com o fechamento da conexão; elas
nunca usam de novo uma chave de handshake. As falhas após `established` usam um registro `close` cifrado.

Todo o handshake mantém o limite de 10 segundos do DCP-04 §7.1.

<a id="8-peer-authentication-and-admission"></a>

## 8. Autenticação da contraparte e admissão

<a id="81-what-authenticated-means"></a>

### 8.1 O que significa "autenticado"

Uma parte é autenticada como o par (`human_id`, `agent_id`) quando todas as condições a seguir são atendidas. Só então
o par é registrado como a contraparte (`counterparty_agent_id` e um novo `counterparty_human_id` nas entradas de
auditoria do DCP-04 §6), e as políticas locais usam o par como chave, nunca `agent_id` sozinho.

1. O seu bundle verifica com `verifySignedBundleV2` (ou o equivalente do SDK) exatamente no modo `hybrid_required`
   (`pq_only` não o satisfaz, como no `strict-v1`), com um desvio de relógio de no máximo 30 s.
2. O bundle é **admitido**: o principal está no conjunto de confiança local, os dois componentes das assinaturas do
   principal estão ancorados em chaves confiáveis ([docs/ADMISSION.md](../../../../../docs/ADMISSION.md)), e um
   snapshot de revogação com idade não superior ao limite da política (padrão de 300 s) cobre o agente, toda chave
   que verificou uma assinatura no bundle, as duas chaves de handshake e, com delegação, os mandatos e os
   delegadores, como faz a admissão delegada. Nenhum deles revogado nem desconhecido.
3. `human_id` é o principal admitido e `agent_id` é o `agent_id` do passaporte. Para R, o par é igual ao par que I
   esperava (§7.1). Onde a configuração local lista os valores de `agent_id` que um principal pode usar, o par precisa
   estar na lista.
4. `auth.classical.kid` e `auth.pq.kid` indicam chaves desse passaporte, com os algoritmos da suíte de assinatura,
   `active` e dentro da sua janela de validade no momento do handshake.
5. A assinatura do handshake e o MAC Finished verificam (§7.5, §6).
6. O bundle tem `session_expires_at` no futuro; se tiver `intended_verifier`, ele é igual ao `agent_id` do agente
   local (um bundle endereçado a outro é recusado).

O destinatário pretendido e o frescor vêm da assinatura do handshake, que cobre os dois nonces e as duas identidades.
O bundle funciona, portanto, como um certificado e não precisa ser emitido por contraparte nem por sessão; o seu
`session_expires_at` é a sua expiração. Por isso, o r2 não usa o perfil `strict-v1` (que exige `intended_verifier`
igual ao verificador local e uma janela de sessão de no máximo 300 s). A proposta é um perfil de admissão dedicado e
versionado, `a2a-peer-v1`, com as regras 1, 2, 3 e 6, uma lista opcional, por principal, dos valores de `agent_id`
permitidos e uma duração máxima configurável do bundle (24 h recomendadas).

<a id="82-trust-directories-and-organizational-trust-dcp-04-2-5"></a>

### 8.2 Confiança, diretórios e confiança organizacional (DCP-04 §2, §5)

O DCP-04 §5.1 muda de "confiança após a verificação mútua dos bundles" para "confiança após a autenticação mútua
(§8.1)". Um diretório de agentes assinado (DCP-04 §2.1, §5.2) pode ser usado para preencher o conjunto de confiança,
para dizer a I qual `human_id` esperar para um agente ou para fixar versões do protocolo (§11) **somente se tiver uma
assinatura composta `pq_over_classical` cujos dois componentes verificam** contra chaves em que o operador confia; a
assinatura de diretório do DCP-04 §2.1 é hoje uma única assinatura Ed25519, que não atenderia ao G7. Caso contrário,
o próprio operador preenche o conjunto de confiança e os pares esperados. O §5.3 (confiança transitiva) não muda e
continua desativado por padrão.

<a id="83-security-tier"></a>

### 8.3 Nível de segurança

`resolved_security_tier = max(min_security_tier of the HELLO, R's own minimum, R's policy floor)` sob a ordem
routine < standard < elevated < maximum. I recusa um nível resolvido abaixo do seu `min_security_tier`. Os dois
valores estão na transcrição assinada, então nenhum deles pode ser rebaixado em trânsito. O nível não seleciona os
algoritmos de assinatura nem de KEM (eles são fixados pelo G4 e pelo G7); ele define parâmetros da sessão: o
intervalo de renovação da chave, o intervalo dos checkpoints de auditoria, a duração máxima da sessão e os requisitos
de admissão do perfil.

<a id="84-capabilities"></a>

### 8.4 Capacidades

`requested_capabilities` é assinado por I. R decide quais aceita, usando as capacidades do passaporte de I e a sua
própria política, e devolve `accepted_capabilities` no registro `established`. Isso é informação para a aplicação: a
autenticação não autoriza uma ação.

<a id="85-delegation-dcp-09-8"></a>

### 8.5 Delegação (DCP-09 §8)

O membro `delegation` transporta a cadeia completa de mandatos assinados e os bundles dos agentes delegadores de que
a admissão delegada precisa ([perfil de admissão](../../../../../spec/profiles/admission/README.md)). O receptor
executa a verificação da cadeia de mandatos do DCP-09 e a admissão delegada (que já exige que o principal da cadeia
seja igual ao principal do bundle), e verifica que o delegado do mandato folha é o par **autenticado** do remetente.
Como o mandato está dentro da identidade coberta pela assinatura do handshake do remetente, isso mostra que o próprio
agente delegado o apresenta nesta sessão. Uma falha de delegação encerra o handshake com
`A2A_REJECT {reason: "mandate_verification_failed"}`.

<a id="86-during-the-session"></a>

### 8.6 Durante a sessão

- **Duração.** Uma sessão termina, com o motivo `timeout` em `close`, no primeiro destes momentos: o
  `session_expires_at` do bundle da contraparte, a expiração das chaves de handshake da contraparte e a duração
  máxima de sessão do perfil. A renovação da chave não a prolonga.
- **Revogação.** Cada lado verifica de novo os sujeitos de revogação da contraparte (§8.1, regra 2) a cada renovação
  da chave e pelo menos a cada `max_revocation_age` (padrão de 300 s). Um sujeito revogado encerra a sessão com o
  motivo `revocation` em `close` e os passos do DCP-04 §5.4.

<a id="9-record-layer"></a>

## 9. Camada de registros

<a id="91-keys-nonces-and-limits"></a>

### 9.1 Chaves, nonces e limites

Cada direção `d ∈ {i2r, r2i}` e época `n` tem o seu próprio `(key, iv) = Traffic(ap_d[n])`. O remetente numera os
seus registros `seq = 0, 1, 2, ...` por direção e época; `nonce = iv XOR (0^32 ∥ u64be(seq))` (32 bits zero, depois
a sequência de 64 bits; [TLS13 §5.3]). Um número de sequência nunca é reutilizado sob uma mesma chave. Com nonces
determinísticos, o limite de invocações para IV aleatório do [SP800-38D §8.3] não se aplica; os limites de
confidencialidade e de integridade do AES-GCM, sim.

- O texto claro de um registro tem no máximo 2^20 bytes (1 MiB); mensagens de aplicação maiores são divididas pela
  aplicação.
- Por chave, no máximo 2^24 registros **e** no máximo 2^34 bytes de texto claro, bem abaixo do limite do AES-GCM
  discutido no [TLS13 §5.5] (2^24.5 registros de 2^14 bytes, cerca de 2^38.5 bytes). Normalmente, o intervalo de
  renovação da chave do §10 chega antes.
- Um remetente que atinge um limite não envia mais nada sob essa chave: I renova a chave; R envia `rekey_request` e
  espera.
- Um registro cuja tag falha encerra a sessão (motivo `error` em `close`, se possível; senão, a conexão é derrubada).

<a id="92-record-format-and-aad"></a>

### 9.2 Formato do registro e AAD

```json
{ "type": "A2A_RECORD", "session_id": "<64 hex>", "epoch": 0, "seq": 42, "ciphertext_b64": "<ct ∥ tag>" }
```

```
AAD = "dcp-a2a-r2 record" ∥ 0x00 ∥ sid (32 bytes) ∥ u8(direction: 0x01 i2r, 0x02 r2i) ∥ u32be(epoch) ∥ u64be(seq)
```

O AAD tem tamanho fixo, então nenhum campo pode transbordar para outro. O cabeçalho do registro não traz
identificador do remetente nem horário: o remetente fica implícito pela direção e pela chave, e o horário viaja dentro
do texto claro.

<a id="93-plaintext"></a>

### 9.3 Texto claro

```json
{ "content_type": "data", "sent_at": "2026-12-01T10:00:00Z", "body": { "...": "..." } }
```

em forma canônica. `sent_at` é autenticado; as verificações entre cadeias do DCP-04 §6.3 o usam.

<a id="94-content-types"></a>

### 9.4 Tipos de conteúdo

`established` (r2i, primeiro registro: `{session_id, accepted_capabilities, resolved_security_tier, rekey_interval,
session_expires_at}`), `data`, `rekey`, `rekey_request`, `rekey_response`, `close`
(`{reason, final_seq, audit_summary_hash}`). A renovação da chave e o encerramento viajam dentro do canal protegido;
um `close` em claro é ignorado. Os motivos do DCP-04 §4.4 continuam valendo. Tipos de conteúdo desconhecidos encerram
a sessão.

<a id="95-receiving"></a>

### 9.5 Recepção

Como as funções auxiliares de sessão dos SDKs já fazem (uma janela de 1000, cada sequência aceita uma única vez, a
janela avança só depois que a tag verifica), mas por direção e época. Um registro cujo `session_id` ou cuja direção
não corresponde, cuja época não é a atual nem (durante o período de tolerância de uma renovação da chave, §10) a
anterior, ou cujo `seq` não é um inteiro em `[0, 2^24)`, é recusado antes da decifração.

<a id="10-rekeying"></a>

## 10. Renovação da chave

Quando o seu contador de envio ou a sua contagem de bytes atinge o intervalo de renovação da chave (padrão de 1000
registros, como no DCP-04 §4.1; menor nos níveis mais altos se o perfil assim disser), I inicia uma renovação da
chave; R pede uma com `rekey_request`. Só I inicia, e há no máximo uma renovação pendente, então duas renovações
nunca se cruzam.

1. I envia um registro `rekey` (época `n`) cujo corpo é `{ "kem_share": {...fresh X-Wing pk...} }`.
2. R encapsula e responde com `rekey_response` (época `n`), com o corpo `{ "kem_ciphertext_b64": "..." }`.
3. Os dois calculam, onde `C(rekey)` e `C(rekey_response)` são os **textos claros inteiros** canônicos dos dois
   registros (tipo de conteúdo, `sent_at` e corpo):
   ```
   TH_rk   = H("dcp-a2a-r2 rekey" ∥ 0x00 ∥ sid ∥ u32be(n+1) ∥ u32be(len(C(rekey))) ∥ C(rekey)
             ∥ u32be(len(C(rekey_response))) ∥ C(rekey_response))
   MS[n+1] = HKDF-Extract(salt = Derive-Secret(MS[n], "derived", H("")), IKM = ss_new)
   ap_i2r[n+1] = Derive-Secret(MS[n+1], "i ap traffic", TH_rk)
   ap_r2i[n+1] = Derive-Secret(MS[n+1], "r ap traffic", TH_rk)
   ```
4. R envia com a época `n+1` depois de enviar `rekey_response`; I, depois de recebê-la. Como os registros podem
   chegar fora de ordem, cada lado aceita registros de **ambas** as épocas `n` e `n+1` durante 30 s após a sua própria
   troca, e depois apaga todos os segredos da época `n` e `MS[n]`. A renovação seguinte encerra antes essa margem: só a
   época atual e a anterior são mantidas (§9.5).

Misturar um segredo KEM novo dá recuperação entre épocas contra um atacante que conheceu os segredos da época `n` mas
continua passivo durante a renovação da chave; um atacante que tem os segredos da época `n` e está ativo pode se
passar por qualquer um dos lados na renovação. Um ratchet de hash como o KeyUpdate do TLS [TLS13 §4.6.3] não dá essa
recuperação. `session_id` não muda na renovação da chave.

<a id="11-versioning-extensions-and-negotiation-without-downgrade"></a>

## 11. Versionamento, extensões e negociação sem rebaixamento

- `protocols` lista, em ordem de preferência, as revisões do handshake que I suporta; hoje, apenas `"dcp-a2a/r2"`.
  R responde em `protocol` com a primeira que suporta. `signature_suites` funciona da mesma forma. Para `suites`, R
  precisa usar a suíte de `kem_share` (a única para a qual I preparou uma chave) ou rejeitar; uma nova tentativa
  coberta pela transcrição (como o HelloRetryRequest do TLS 1.3) precisa ser definida antes que uma segunda suíte o
  seja.
- Os valores desconhecidos nas listas de ofertas e os membros desconhecidos de `extensions` são **ignorados**, mas
  permanecem na entrada incluída no hash, de modo que as duas assinaturas e os dois MACs Finished os cobrem. Remover
  ou reordenar uma oferta, ou alterar uma extensão, faz o handshake falhar.
- **Sem fallback.** Após um handshake que falhou ou foi rejeitado, uma implementação não deve (MUST NOT) tentar de
  novo com uma lista de ofertas mais curta. `A2A_REJECT` não é autenticado; ele só pode encerrar a tentativa.
- **O r1 nunca é falado.** Uma mensagem com `protocol_version: "2.0"` ou sem `protocols` recebe como resposta
  `A2A_REJECT {reason: "unsupported_protocol"}`, e nunca uma mensagem r1.
- **Fixação pelo diretório.** Um diretório que se qualifica segundo o §8.2 ganha `a2a_protocols: ["dcp-a2a/r2"]` e
  `supported_algorithms.kem: ["XWING_SHA256_AES256GCM"]`; I recusa um respondente que negocia menos do que o seu
  diretório assinado anuncia. Isso protege os primeiros contatos contra a remoção de versões quando existir uma
  revisão posterior.
- Uma revisão futura recebe um novo identificador, novos rótulos e um novo contexto de assinatura.

`A2A_REJECT` é `{ "type": "A2A_REJECT", "reason": "<code>", "protocols"?: [...] }`, com os códigos
`unsupported_protocol`, `unsupported_suite`, `unknown_agent`, `busy`, `authentication_failed`, `admission_failed`,
`mandate_verification_failed` e, com o §12, `resumption_rejected`.

<a id="12-resumption-extension"></a>

## 12. Extensão de retomada

Não é proposta para uma primeira implementação: uma sessão perdida ou expirada é substituída por um handshake
completo. Se a retomada for desejada mais tarde, ela é negociada como uma extensão (`extensions.resumption`) e
funciona da seguinte forma.

**Ticket.** Após o §7.6, cada lado pode derivar `res = Derive-Secret(MS, "resumption", TH(9))` e guardar um ticket:
`res`, **o seu próprio papel** nessa sessão, o par e o hash do bundle da contraparte, o nível resolvido, as
capacidades aceitas e o horário do handshake original, autenticado por assinaturas. Os tickets vivem no máximo `min(24 h from that original
handshake, the peer bundle's session_expires_at, the expiry of the peer's handshake keys)`; a retomada nunca
prolonga essa duração total (o TLS 1.3 recomenda limitar a duração total do material de chaves derivado do handshake
original sem PSK, levando em conta a duração do certificado da contraparte e a revogação [TLS13 §4.6.1]).

```
ES          = HKDF-Extract(salt = 0^32, IKM = res)
rid         = hex(HKDF-Expand-Label(ES, "resumption id", "", 16))
binder_key  = Finished-Key(Derive-Secret(ES, "res binder",
                 H(u8(len(I_pair)) ∥ I_pair ∥ u8(len(R_pair)) ∥ R_pair)))   where X_pair = C([human_id, agent_id])
binder      = HMAC(binder_key, TH over the single entry C(RESUME without binder_b64))
HS          = HKDF-Extract(salt = Derive-Secret(ES, "derived", H("")), IKM = ss_new)
```

**Mensagens.**

```
I → R  A2A_RESUME   { type, protocols, suites, resumption_id: rid, kem_share, nonce, binder_b64 }
R → I  A2A_RESUMED  { type, protocol, suite, nonce, kem_ciphertext_b64, sealed_b64 }      sealed: { finished_b64 }
I → R  A2A_CONFIRM  { type, protocol, sealed_b64 }                                       sealed: { finished_b64 }
R → I  A2A_RECORD [established]
```

A partir de `HS`, o escalonamento é o do §6.3, com a transcrição `e1 = C(RESUME)` (com o binder), `e2 = C(RESUMED without
sealed_b64)`, `e3 = R finished over TH(2)`, `e4 = C(CONFIRM without sealed_b64)`, `e5 = I finished over TH(4)`; os
segredos de aplicação, o novo `res` e o novo `session_id` usam `TH(5)`.

**Regras.**

- **Papéis.** R só aceita um ticket que guarda **como respondente**, e I só retoma com um ticket que guarda como
  iniciador; a chave do binder mistura os dois pares em uma ordem fixa, primeiro o do iniciador e depois o do
  respondente. Portanto, um RESUME refletido de volta ao seu próprio remetente falha (o ataque Selfie ao PSK do
  TLS 1.3 [SELFIE]).
- R verifica o binder e então **marca o ticket como usado antes de responder**; um `rid` usado, desconhecido ou
  expirado recebe `A2A_REJECT {reason: "resumption_rejected"}` e I executa um handshake completo (um caminho mais
  forte, não um rebaixamento).
- **Os dois** lados executam de novo a parte de revogação da admissão (§8.1, regra 2) e verificam que o principal da
  contraparte ainda está no conjunto de confiança, antes de concluir.
- O `nonce` e o `kem_ciphertext` novos de R são o **desafio**: o Finished de I os cobre, de modo que um `A2A_RESUME`
  repetido não produz nada sem `res` e a chave privada X-Wing efêmera.
- A sessão retomada tem chaves novas, um novo `session_id`, um novo ticket e contadores a partir de 0; o ticket
  antigo é apagado. A entrada de auditoria `a2a_session_resumed` registra `previous_session_id`.
- Várias instâncias de R atrás de um mesmo endpoint precisam compartilhar de forma atômica a marca de "usado", ou não
  oferecer a retomada.

<a id="13-migration-and-coexistence"></a>

## 13. Migração e coexistência

Nenhum SDK implementa o `A2A_CONFIRM`, o `A2A_ESTABLISHED` nem a derivação de chave do DCP-04 §3.4 (veja as notas
de implementação do [DCP-04](../../../../../spec/DCP-04.md)), então não há tráfego r1 com o qual manter
compatibilidade. Os passos propostos:

1. **Implementação**, por trás de uma nova API em cada SDK que executa toda a máquina de estados, sem chaves de
   sessão fornecidas por quem chama. TypeScript e Go primeiro, depois Python e Rust, com vetores compartilhados desde
   o primeiro SDK.

   **Feito em 02/12/2026** nos quatro SDKs, como código-fonte em `main` que não está em nenhuma versão publicada. A
   API está na [referência da API](../../../../../docs/API_REFERENCE.md#a2a-handshake-r2). Os quatro SDKs reproduzem
   os vetores do §14: cada mensagem de handshake e cada registro que eles produzem coincidem com os vetores byte a
   byte. O Python verifica a metade ML-KEM do X-Wing contra chaves expandidas registradas (§15). Esta primeira
   implementação deixa de fora:

   - a delegação: uma `delegation` não nula é recusada com `mandate_verification_failed`;
   - a retomada (§12);
   - o HelloRetry;
   - a fixação pelo diretório (§11): o iniciador passa o par que espera;
   - os schemas JSON das mensagens;
   - o WASM.

   As funções auxiliares r1 não mudam até a versão que trouxer o r2.
2. **Texto normativo**, assim que dois SDKs interoperarem sobre os vetores: o DCP-04 §3 e as partes criptográficas do
   §4 substituídos pelo r2; §1.2, §2.1 (assinatura composta do diretório, `a2a_protocols`), §5, §6 (par da
   contraparte), §8 e §9 (a conformidade passa a nomear o r2) atualizados; o DCP-09 §8, o perfil A2A, o perfil
   criptográfico (X-Wing), o perfil de admissão (`a2a-peer-v1`) e o DCP-AI v2.0 §4.1 (novo contexto) atualizados; o
   aviso do §3 removido.
3. **Funções auxiliares existentes.** As funções auxiliares que constroem mensagens r1, e as funções auxiliares de
   sessão que protegem mensagens com uma chave fornecida por quem chama, são descontinuadas na versão que trouxer o
   r2, com uma indicação para a nova API, e removidas na próxima versão major de cada SDK. Elas nunca interoperam com
   o r2: os tipos de mensagem e os campos diferem. O código interno de KEM híbrido é substituído pelo X-Wing; um
   recurso de bundle selado, se for desejado mais tarde, usaria HPKE [RFC9180] com `MLKEM768-X25519` [HPKE-PQ].

<a id="14-planned-test-vectors"></a>

## 14. Vetores de teste planejados

Um novo arquivo `tests/interop/v2/a2a_r2_vectors.json`, consumido pelos quatro SDKs (e pelo WASM, se ele expuser o
r2), mais os vetores X-Wing do [XWING], copiados com atribuição. A primeira implementação os mantém nesse mesmo
arquivo, na seção `xwing_draft`, e os KATs do NIST ficam intactos. Os vetores assinam com ML-DSA-65 de forma
determinística. Um SDK cuja assinatura ML-DSA-65 seja aleatorizada verifica essas assinaturas e não as reproduz.

**Positivos.**

1. X-Wing: geração de chaves a partir de semente, encapsulamento com aleatoriedade fixa, desencapsulamento (do
   [XWING]); apenas o combinador (dados `ss_M`, `ss_X`, `ct_X`, `pk_X`) para SDKs sem ML-KEM com semente.
2. HKDF com rótulos: todos os rótulos do §6 e do §10 (e do §12) com entradas fixas.
3. Transcrição: objetos HELLO, WELCOME e CONFIRM fixos → `e1..e9`, `TH(1..9)`; o mesmo HELLO recodificado com outros
   espaços em branco e outra ordem de membros → o mesmo `e1`.
4. Escalonamento de chaves: `ss` e transcrição fixos → `HS`, segredos de handshake, chaves, IVs, chaves de Finished,
   `MS`, segredos de aplicação, `session_id`.
5. Handshake completo com sementes efêmeras, nonces e chaves Ed25519/ML-DSA-65 fixos, registrado como uma transcrição
   que cada SDK precisa aceitar nos papéis de iniciador e de respondente.
6. Registros: chave, IV, época, seq, texto claro → nonce, AAD, texto cifrado; as duas direções.
7. Renovação da chave: entradas fixas → novos segredos; registros das duas épocas aceitos durante o período de
   tolerância.
8. Um HELLO com um valor de oferta desconhecido e uma extensão desconhecida → aceito, e os dois estão em `e1`.

**Negativos** (cada um precisa falhar no passo indicado).

9. Uma contraparte que apresenta o bundle válido de outro agente sem possuir as chaves do seu passaporte → recusada
   em `auth`.
10. Par de identidade: o bundle válido de um principal confiável para um `agent_id` que I espera sob outro
    `human_id` → recusado (regra 3); o mesmo para a visão que R tem de I quando a política de R indica o par.
11. Qualquer membro ou extensão do HELLO alterado em trânsito (lista de ofertas, nível, `responder_agent_id`,
    `kem_share`) → a assinatura ou o Finished de R falha em I.
12. Assinatura por uma chave que não está no passaporte, por uma chave revogada ou expirada, com `role`, `human_id`
    ou `agent_id` errado, com uma `composite_sig` apenas clássica, ou com um componente PQ que não verifica.
13. Um bundle que verifica mas não é admitido (principal desconhecido); uma chave revogada que assinou o bundle (não
    uma chave de handshake).
14. `intended_verifier` que indica outro agente; `session_expires_at` expirado; desvio de relógio acima de 30 s.
15. Parte X25519 de `ct` substituída por uma codificação equivalente não canônica → `ss` diferente, o Finished falha;
    um `pk_X` ou `ct_X` de ordem baixa → saída X25519 toda em zeros → aborto, em todos os SDKs.
16. Chave de encapsulamento ML-KEM que falha na verificação do FIPS 203 §7.2 → R recusa.
17. Texto claro selado fora da forma canônica, com uma chave duplicada, um surrogate isolado ou um inteiro não
    portável.
18. Registros: `seq` reutilizado, `seq` fora da janela, registro refletido para o seu remetente (outra direção), época
    errada, `session_id` errado, `seq ≥ 2^24`, texto claro acima de 2^20 bytes, falha da tag (a sessão termina).
19. `close` ou `rekey` enviado em claro → ignorado; forjado em um registro → a tag falha.
20. Um diretório com uma assinatura apenas Ed25519 usado para preencher o conjunto de confiança ou fixar versões →
    recusado para esse uso.
21. Sessão além do `session_expires_at` do bundle da contraparte; contraparte revogada no meio da sessão → `close`
    com `revocation`.
22. Delegação: cadeia de mandatos válida cujo delegado da folha não é o par autenticado; bundle de delegador ausente.
23. Um `A2A_HELLO` r1 (`protocol_version: "2.0"`) → `unsupported_protocol`, nunca uma resposta r1.
24. `session_id` de outro tamanho ou com outra caixa → recusado.
25. Com o §12: `A2A_RESUME` repetido (`rid` usado); um RESUME refletido para o seu remetente (ticket guardado como
    iniciador); retomada após a revogação da contraparte, ou após o seu principal sair do conjunto de confiança;
    binder com um `res` errado ou pares errados; retomada mais de 24 h após o handshake original.

<a id="15-impact-on-the-sdks-specifications-and-documentation"></a>

## 15. Impacto nos SDKs, nas especificações e na documentação

| SDK | X-Wing | Outras primitivas | Trabalho |
|---|---|---|---|
| TypeScript `@dcp-ai/sdk` | `@noble/post-quantum` 0.5.4, que já é uma dependência, exporta `XWing` (mesma ordem de componentes, mesmo combinador e mesmo rótulo do [XWING]; o seu X25519 recusa uma saída toda em zeros) | HKDF, AES-256-GCM e SHA-256 de `node:crypto`; assinatura composta já existente | Novo módulo A2A r2 (máquina de estados, escalonamento de chaves, registros), schemas, vetores; descontinuação das funções auxiliares r1. |
| Go `sdks/go/v2` | Composto a partir da biblioteca padrão do Go 1.26: `crypto/mlkem` (aceita uma semente de 64 bytes, então a geração de chaves X-Wing a partir de semente é exata), X25519 de `crypto/ecdh` (recusa uma saída toda em zeros) e `crypto/sha3`. `crypto/hpke` tem o mesmo KEM (`MLKEM768X25519`, id `0x647a`), mas apenas por trás do HPKE. | `crypto/hkdf`, `crypto/aes` + `cipher.NewGCM`, assinatura composta já existente | Novos arquivos r2 em `dcp/v2`; descontinuação das funções auxiliares r1. |
| Python `dcp-ai` | Nenhum X-Wing empacotado; composto a partir de `cryptography` (X25519, recusa a saída toda em zeros), `hashlib.sha3_256` e o ML-KEM-768 do `pqcrypto` | HKDF e AESGCM de `cryptography` (o AESGCM já é usado pelas funções auxiliares de sessão) | Novo módulo r2. O `pqcrypto` não consegue derivar chaves ML-KEM a partir de uma semente. Por isso, o SDK guarda a chave privada expandida do seu próprio par de chaves (§5.2). Ele verifica a metade ML-KEM dos vetores de geração de chaves e de encapsulamento contra as suas chaves expandidas registradas. A interoperabilidade no fio não é afetada. |
| Rust `dcp-ai` (e WASM) | `fips203` (presente) + X25519 de `curve25519-dalek` (que recusa explicitamente uma saída não contributiva) + `sha3` (presente) | Novas dependências para HKDF/HMAC e AES-GCM (`hkdf`, `hmac`, `aes-gcm` da RustCrypto) | Novo módulo r2 com a sua própria camada de registros; o WASM não o expõe. |

**Especificações e schemas:** DCP-04 (§1.2, §2.1, §3, §4, §5, §6, §8, §9 e as notas de implementação), DCP-09 §8, o
perfil A2A, o perfil criptográfico, o perfil de admissão (`a2a-peer-v1`), DCP-AI v2.0 §4.1 (um contexto) e §19,
`schemas/v2/a2a/*.schema.json` (novos), o diretório de agentes (`a2a_protocols`, assinatura composta), o registro de
alterações, a referência da API e a matriz de interoperabilidade, todos os documentos públicos em cinco idiomas.
`dcp-jcs-v1` é usado sem mudanças; o novo contexto é uma nova tag, não uma mudança em uma existente; nenhum KAT do
NIST muda.

<a id="16-security-argument-and-residual-risks"></a>

## 16. Argumento de segurança e riscos residuais

| Objetivo | Por que o r2 o atende | Risco residual |
|---|---|---|
| G1 | A assinatura composta da contraparte cobre `TH`, que contém os dois nonces, os dois valores do KEM, a negociação completa e o seu próprio par (e, para I, a identidade de R e a assinatura de R). Só quem possui as chaves do passaporte de um bundle admitido desse principal pode produzi-la. O Finished vincula a identidade à chave (SIGMA). Cada lado verifica o par, não o `agent_id`. | A autenticação é tão boa quanto a admissão: uma chave de principal confiável, ou uma chave de passaporte roubada e ainda não revogada, autentica quem a possuir até que a revogação e o limite de idade do snapshot a alcancem. Sem uma lista, por principal, de valores de `agent_id`, um principal pode dar nomes livremente aos seus agentes (apenas dentro do seu próprio `human_id`). |
| G2 | Os únicos segredos de longo prazo são chaves de assinatura; a chave de sessão vem de segredos X-Wing efêmeros apagados após o uso. | Os segredos de aplicação precisam ser apagados no prazo (período de tolerância da renovação da chave). |
| G3 | Toda mensagem, incluindo as ofertas e extensões ignoradas, é uma entrada da transcrição; as assinaturas e os MACs a cobrem; as chaves de aplicação derivam da transcrição completa. | Uma diferença de parser entre implementações pode fazer um handshake falhar, nunca fazer as partes discordarem (§6.1). |
| G4 | O X-Wing é IND-CCA se o ML-KEM-768 ou o X25519 for [XWING-PAPER]; `pk` e `ct` também estão na transcrição; as verificações de saída toda em zeros e da chave de encapsulamento são fixadas. | Implementações corretas do X-Wing; vetores do §14. |
| G5 | Só com o §12: binder vinculado aos dois pares e papéis, ticket de uso único, nonce e KEM novos do respondente, os dois MACs Finished, novas chaves e novos identificadores, duração total contada a partir do handshake original. | Respondentes distribuídos precisam compartilhar a marca de "usado". |
| G6 | Segredos, chaves e IVs separados, byte de direção no AAD, contadores por direção; a reflexão falha na tag. | — |
| G7 | Os dois componentes de assinatura são exigidos; o componente clássico se compromete com o kid PQ; os diretórios só contam com uma assinatura composta. | O próprio conjunto de confiança é configuração do operador: a sua integridade cabe ao operador. |
| G8 | As ofertas estão na transcrição assinada, sem fallback, fixação por meio de diretórios qualificados, o nível é um máximo assinado. | Um primeiro contato sem diretório qualificado não tem fixação (apenas a transcrição). |
| G9 | Duração limitada pelo bundle e pelas chaves da contraparte; revogação verificada de novo nas renovações da chave e a cada `max_revocation_age`. | Até `max_revocation_age` (padrão de 300 s) entre a revogação e o fim da sessão. |

Outras observações:

- **A identidade do respondente** é revelada a quem enviar um HELLO, como no TLS 1.3. `responder_agent_id` é
  visível para observadores passivos.
- **Negação de serviço.** R faz um encapsulamento, uma assinatura composta e o trabalho de admissão para cada HELLO
  antes de conhecer I. Sobre transportes orientados a conexão (WebSocket, gRPC) não há reflexão para endereços
  falsificados; os limites de taxa do DCP-04 §8.3 continuam valendo. Um cookie sem estado (como no IKEv2 ou o cookie
  do HelloRetryRequest do TLS) pode ser acrescentado em uma revisão posterior por meio do §11, se necessário.
- **Análise formal.** Antes que o texto normativo seja congelado, recomenda-se um modelo do r2 em Tamarin ou ProVerif
  (autenticação do par, sigilo, acordo sobre a transcrição, a renovação da chave e, se adotada, a retomada, incluindo
  a reflexão), como foram analisados o TLS 1.3 e o PQNoise.

<a id="17-proposed-choices-and-open-questions"></a>

## 17. Escolhas propostas e questões em aberto

Onde uma linha se aplica ao código, a primeira implementação (§13) segue a resposta proposta. Ela aplica diretamente
as regras do §8.1; nenhum perfil `a2a-peer-v1` é publicado. As funções auxiliares r1, `x25519-ml-kem-768` e os
diretórios não mudam.

| Questão | Resposta proposta |
|---|---|
| Assinaturas de handshake apenas clássicas para o nível `routine`? | Não: sempre compostas (G7, um único caminho de código). |
| Perfil de admissão para contrapartes A2A | Um novo perfil versionado `a2a-peer-v1` (§8.1), em vez de `strict-v1` com bundles por contraparte. |
| Retomada | Não em uma primeira implementação; o §12 continua sendo uma extensão especificada. |
| Identidades cifradas no WELCOME e no CONFIRM | Sim: protege I e os mandatos; para R, não custa nada a mais. |
| Funções auxiliares r1 | Descontinuadas quando o r2 for lançado; removidas na próxima versão major de cada SDK. |
| Identificador do KEM | `XWING_SHA256_AES256GCM`; `x25519-ml-kem-768` aposentado. |
| Diretórios de agentes usados para confiança ou fixação | Assinatura composta exigida (uma mudança no DCP-04 §2.1). |
| Geração de chaves X-Wing a partir de semente em Python | Resolvida na primeira implementação: a chave privada expandida do seu próprio par de chaves (§5.2, §15). |

<a id="18-references"></a>

## 18. Referências

Verificadas contra as fontes primárias em 01/12/2026.

- [TLS13] E. Rescorla, *The Transport Layer Security (TLS) Protocol Version 1.3*, RFC 8446, agosto de 2018,
  <https://www.rfc-editor.org/rfc/rfc8446>. Tornada obsoleta pela RFC 9846 (julho de 2026), que mantém o protocolo e
  renumera parte do §4: CertificateVerify §4.5.2, Finished §4.5.3, proteção contra rebaixamento §4.2.3, modos de troca
  de chaves com chave pré-compartilhada §4.3.9, chave pré-compartilhada §4.3.11 (binders §4.3.11.2), KeyUpdate
  §4.7.3; a seção do hash da transcrição também muda de número. Os §5.3, §7.1 e §7.3 mantêm os seus números. Os
  números de seção deste documento são os da RFC 8446.
- [RFC9180] R. Barnes, K. Bhargavan, B. Lipp, C. Wood, *Hybrid Public Key Encryption*, RFC 9180, fevereiro de 2022
  (§4.1 `kem_context` do DHKEM, §5.1 escalonamento de chaves, §5.2 `ComputeNonce`).
- [RFC5869] H. Krawczyk, P. Eronen, *HMAC-based Extract-and-Expand Key Derivation Function (HKDF)*, RFC 5869,
  maio de 2010.
- [RFC7748] A. Langley, M. Hamburg, S. Turner, *Elliptic Curves for Security*, RFC 7748, janeiro de 2016 (§5:
  mascarar o bit mais alto e aceitar coordenadas u não canônicas; §6.1: verificação opcional de saída toda em zeros).
- [RFC10024] RFC 10024, agosto de 2026, Proposed Standard: a troca de chaves híbrida `X25519MLKEM768` para o TLS 1.3
  (antes draft-ietf-tls-ecdhe-mlkem; §4.3 ordem do segredo compartilhado e verificação de saída toda em zeros, §6
  considerações de segurança). O seu documento de design associado, draft-ietf-tls-hybrid-design, é agora a
  RFC 9954.
- [XWING] D. Connolly, P. Schwabe, B. Westerbaan, *X-Wing: general-purpose hybrid post-quantum KEM*,
  draft-connolly-cfrg-xwing-kem-11, 23/09/2026, fluxo Independent Submission, Informational (§5.1 tamanhos, §5.2
  geração de chaves a partir de uma semente, §5.3 combinador, §5.5.1 cache da chave expandida).
- [XWING-PAPER] M. Barbosa, D. Connolly, J. Duarte, A. Kaiser, P. Schwabe, K. Varner, B. Westerbaan, *X-Wing: The
  Hybrid KEM You've Been Looking For*, IACR Communications in Cryptology 1(1), 2024, ePrint 2024/039.
- [HPKE-PQ] draft-ietf-hpke-pq-05, 06/07/2026, *Post-Quantum and Post-Quantum/Traditional Hybrid Algorithms for HPKE*
  (`MLKEM768-X25519`, KEM id `0x647a`).
- [HYBRID-KEMS] draft-irtf-cfrg-hybrid-kems-12, 06/07/2026, *Hybrid PQ/T Key Encapsulation Mechanisms* (§5.1.3
  combinador C2PRI, §6.1.2 propriedade C2PRI).
- [KEMCOMB] F. Giacon, F. Heuer, B. Poettering, *KEM Combiners*, PKC 2018, ePrint 2018/024.
- [CDM24] C. Cremers, A. Dax, N. Medinger, *Keeping Up with the KEMs: Stronger Security Notions for KEMs and
  Automated Analysis of KEM-based Protocols*, ACM CCS 2024, ePrint 2023/1933.
- [SCHMIEG] S. Schmieg, *Unbindable Kemmy Schmidt: ML-KEM is neither MAL-BIND-K-CT nor MAL-BIND-K-PK*, ePrint 2024/523.
- [SELFIE] N. Drucker, S. Gueron, *Selfie: reflections on TLS 1.3 with PSK*, Journal of Cryptology 34(3), 2021,
  ePrint 2019/347.
- [Noise] T. Perrin, *The Noise Protocol Framework*, revisão 34, 11/07/2018 (§5.2 `MixHash`, `Split`; §6 prólogo;
  §7.5 XX e IK; §7.8 ocultação da identidade; §11.2 vinculação de canal).
- [PQNOISE] Y. Angel, B. Dowling, A. Hülsing, P. Schwabe, F. Weber, *Post Quantum Noise*, ACM CCS 2022, ePrint 2022/539.
- [KEMTLS] P. Schwabe, D. Stebila, T. Wiggers, *Post-Quantum TLS Without Handshake Signatures*, ACM CCS 2020,
  ePrint 2020/534.
- [SIGMA] H. Krawczyk, *SIGMA: The "SIGn-and-MAc" Approach to Authenticated Diffie-Hellman and Its Use in the IKE
  Protocols*, CRYPTO 2003, LNCS 2729 (versão completa, §3.1 sobre a vinculação incorreta de identidade).
- [UKS] S. Blake-Wilson, A. Menezes, *Unknown Key-Share Attacks on the Station-to-Station (STS) Protocol*, PKC 1999,
  LNCS 1560.
- [FIPS203] NIST, *Module-Lattice-Based Key-Encapsulation Mechanism Standard*, FIPS 203, 13/08/2024 (§7.2 verificação
  das entradas para o encapsulamento).
- [FIPS204] NIST, *Module-Lattice-Based Digital Signature Standard*, FIPS 204, 13/08/2024.
- [SP800-38D] NIST, *Recommendation for Block Cipher Modes of Operation: Galois/Counter Mode (GCM) and GMAC*,
  SP 800-38D, 2007 (§8.3 limites de invocação).
