<sub>[English](../../../../../docs/proposals/a2a-handshake-r2/README.md) · [中文](../../../../zh-CN/docs/proposals/a2a-handshake-r2/README.md) · [Español](../../../../es/docs/proposals/a2a-handshake-r2/README.md) · **日本語** · [Português](../../../../pt-BR/docs/proposals/a2a-handshake-r2/README.md)</sub>

<a id="a2a-handshake-revision-2-dcp-a2ar2"></a>

# A2A ハンドシェイクの改訂 2（`dcp-a2a/r2`）

> [英語版](../../../../../docs/proposals/a2a-handshake-r2/README.md)の参考訳です（01/12/2026 更新）。規範的ではない提案です。内容が異なる場合は英語版が優先されます。識別子とコードブロックは翻訳せずにそのまま掲載しています。

| | |
|---|---|
| **日付** | 2026 年 12 月 1 日 |
| **バージョン** | 1 |
| **分類** | 公開 |
| **状態** | **提案であり、規範的ではありません。** [DCP-04 §3](../../../../../spec/DCP-04.md#3-handshake-protocol) は注意書きとともに引き続き改訂中です。この改訂を実装している SDK はありません |

> **注意。** この文書は、DCP-04 §3 のハンドシェイクと §4 の暗号に関わる部分の置き換えを提案し、その設計を記録します。
> 仕様、スキーマ、SDK、既定値は何も変えません。DCP-04 §3 の改訂が公開されるまでは、その注意書きが適用されます。
> §3 を現在の記述のまま実装せず、それによって確立したセッションを認証済みとして扱わないでください。
> ここにあるものはどれも適合性の要件ではありません。コメントは issue でお寄せください。

<a id="1-summary"></a>

## 1. 概要

DCP-04 §3 で公開されているハンドシェイク（ここでは **r1**）は、2026 年 11 月 18 日から改訂中です。
その注意書きが述べるとおり、r1 のメッセージはエージェントの鍵で署名されないため、ハンドシェイクを完了しても、相手がどのエージェントであるかは確定しません。
この提案は、TLS 1.3 と SIGMA-I の流儀による、署名で認証される鍵交換である **r2** を説明します。

- **X-Wing（ML-KEM-768 + X25519）による 1 回の一時的な鍵交換。** その結合器（combiner）は X25519 の暗号文と公開鍵を結び付けます。
- **すべてのハンドシェイクのメッセージにわたる、単一の累積的なトランスクリプトハッシュ。** 交渉、両方のバンドル、KEM の値も含みます。
- **各エージェントがトランスクリプトに署名します。** 自身のパスポートの鍵を使い、新しいコンテキスト `DCP-AI.v2.A2AHandshake` のもとで Ed25519 + ML-DSA-65 の複合署名として署名し、さらに共有秘密から導出した鍵で **MAC を付けます**（Finished）。
  バンドルはどの鍵がどのエージェントとプリンシパルのものかを示し、署名は相手がこのセッションでその鍵を保持していることを示します。
- **認証されるアイデンティティは（プリンシパルの `human_id`、`agent_id`）の組です。** 相手方のバンドルはローカルの信頼セットに対するアドミッションを通らなければならず、イニシエーターは、レスポンダーが自分の到達しようとした組であることを確認します。
  エージェントの識別子は各プリンシパルが選ぶため、`agent_id` だけでは、プリンシパルをまたいでエージェントを識別できません。
- **TLS 1.3 流の鍵スケジュール**（ラベル付きの HKDF）により、方向ごとに別々の鍵、決定的な AEAD の nonce、単一の 256 ビットの `session_id` が得られます。
- **セッションは相手方の資格情報とともに終わります。** その存続期間は相手方のバンドルと鍵によって上限が定められ、失効はセッション中に再確認されます。
- **フォールバックのない明示的なバージョン管理と、拡張の手段。** r2 の実装は r1 を決して使わず、未知の提示と拡張は無視し（それでもトランスクリプトには入ります）、より短い提示で再試行することはありません。
- **チャレンジ付きの再開**は別の拡張として規定し（§12）、最初の実装には提案しません。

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

## 2. 範囲

r2 は、DCP-04 §3（ハンドシェイク）と §4 の暗号に関わる部分、すなわち鍵交換とその結合器、セッション鍵の導出、セッション識別子、メッセージの保護、鍵の更新、再開を置き換えます。
また、[DCP-09 §8](../../../../../spec/DCP-09.md) の委任の拡張も改訂します。その注意書きも同じ改訂を指しています。
発見（§2）、信頼モデル（§5。下の §8 で改めて述べます）、監査（§6）、トランスポート（§7）は構造を保ちます。

<a id="3-threat-model-and-goals"></a>

## 3. 脅威モデルと目標

**攻撃者。**

- メッセージを読み、破棄し、順序を入れ替え、リプレイし、反射し、注入でき、誠実なエージェントと任意の数のセッションを開けるネットワーク攻撃者（Dolev–Yao）。
- 公開された、または取得されたバンドルをいくつでも持つが、そのパスポートの秘密鍵は持たない攻撃者。
- 悪意のある、しかし正当な当事者：ローカルの信頼セットにあり、自身の有効なバンドルと鍵を持つプリンシパルで、別のエージェントやプリンシパルになりすまそうとしたり、誠実な当事者に別の誰かと話していると信じ込ませようとしたりするもの（アイデンティティの誤結合。未知鍵共有（unknown key-share）とも呼ばれます [SIGMA] [UKS]）。
- 今日の通信を記録する *harvest-now-decrypt-later*（いま収集して後で復号する）量子攻撃者と、将来、Ed25519 を偽造し X25519 を破れるが、ML-DSA-65 や ML-KEM-768 は破れない能動的な量子攻撃者。
- 後でエージェントの長期のパスポート鍵、または 1 つのセッションの状態を侵害する攻撃者。

**目標。**

| Id | 目標 | r2 での意味 |
|---|---|---|
| G1 | DCP のアイデンティティに結び付いた相互認証 | I がハンドシェイクを完了したとき、R は I が到達しようとした組（`human_id`、`agent_id`）であり、I の信頼セットによってアドミッションされており、R はこのハンドシェイクを I と実行しました。R についても対称的で、R は I の組を知ります。そのプリンシパルのアドミッションされたバンドルのパスポートの鍵に結び付けられます。 |
| G2 | 前方秘匿性 | 後で両当事者のパスポート鍵や信頼セットが侵害されても、セッション鍵は秘密のままです。 |
| G3 | トランスクリプトへの結び付け | 両当事者は、すべてのハンドシェイクのメッセージ（バージョン、スイート、署名スイート、拡張、階層、KEM の値、nonce、アイデンティティ、能力、委任）について合意します。どれかが変わるとハンドシェイクは失敗します。ハンドシェイクの後に R が決めること（`established`）は、トランスクリプト全体から導出した鍵で保護されます。 |
| G4 | 堅牢なハイブリッド KEM | ML-KEM-768 と X25519 のどちらかが安全である限り、共有秘密は秘密のままで、KEM は IND-CCA のままです。 |
| G5 | チャレンジ付きの再開 | §12 の拡張を実装した場合のみ：再開はリプレイも反射もできず、双方からの新たな生存確認を必要とし、前方秘匿性を保ち、鍵やカウンターを決して再利用しません。 |
| G6 | 方向ごとの鍵 | 方向の間で鍵、nonce、カウンターを共有しません。レコードを送信者に反射しても失敗します。 |
| G7 | ポスト量子の認証 | 当事者は、ML-DSA-65 の構成要素が検証に成功する複合署名によってのみ認証され、使われるすべての信頼の源（信頼セット、ディレクトリ）自体もポスト量子で認証されています。Ed25519 の偽造だけでは認証されません。 |
| G8 | ダウングレードへの耐性 | どの攻撃者も、2 つの r2 の当事者に、干渉がなければ双方が選ぶものより弱いバージョン、スイート、署名スイート、階層で合意させることはできません。 |
| G9 | 資格情報による上限 | セッションは相手方のバンドルやハンドシェイク鍵より長く存続せず、相手方やその鍵が失効した後、上限のある時間内に終わります。 |

**目標としないこと。** 能動的な攻撃者からレスポンダーのアイデンティティを隠すこと（TLS 1.3 や SIGMA-I と同じく、イニシエーターが認証する前に明かされます）。
受動的な観測者から `responder_agent_id` を隠すこと（TLS の SNI と同様）。
トラフィック解析。§16 を超えるサービス拒否。能動的な攻撃者に対する侵害後のセキュリティ（§10）。
認可（アドミッションと認証は決して行動を認可しません。[docs/ADMISSION.md](../../../../../docs/ADMISSION.md) を参照してください）。

<a id="4-design-choices-and-comparison-with-known-designs"></a>

## 4. 設計上の選択と既知の設計との比較

<a id="41-what-r2-borrows"></a>

### 4.1 r2 が借用しているもの

| r2 の要素 | 出典 | 理由 |
|---|---|---|
| トランスクリプトに署名し、交換から得た鍵で MAC を付ける | SIGMA（"sign-and-MAC"）[SIGMA]、TLS 1.3 の CertificateVerify + Finished [TLS13 §4.4.3, §4.4.4] | 両方の一時的な値と署名者自身のアイデンティティにわたる署名が、なりすましとアイデンティティの誤結合を防ぎます。MAC は鍵を確認し、アイデンティティをその鍵に結び付けます。DCP の既存の署名鍵で機能します。 |
| すべてのメッセージにわたる累積的なトランスクリプトハッシュ | TLS 1.3 のトランスクリプトハッシュ [TLS13 §4.4.1]、Noise のハンドシェイクハッシュ `h` と `MixHash` [Noise §5.2] | 1 つの値が交渉全体を結び付けます。ダウングレードや継ぎはぎ（splicing）は、署名か Finished で失敗します。 |
| 鍵交換の後に暗号化されるアイデンティティ | TLS 1.3（ハンドシェイク鍵のもとでの EncryptedExtensions、Certificate） | I のバンドル、能力、マンデート（プリンシパルと組織の識別子、スコープ）は受動的な観測者から隠され、I は R を認証した後でだけ自らを明かします（SIGMA-I）。R についてはほとんど何も隠しません（その `agent_id` は HELLO にあり、バンドルは通常公開されています）が、コードの経路を 1 つに保てます。 |
| HKDF-Extract/Expand-Label の鍵スケジュール、方向ごとに別々のトラフィックの秘密、`nonce = iv XOR seq` | TLS 1.3 [TLS13 §7.1, §7.3, §5.3]、HPKE の `ComputeNonce` [RFC9180 §5.2]、Noise の `Split()` [Noise §5.2] | 方向の間で共有される鍵がなく、ランダムな IV の衝突がなく、導出はドメインで分離されます。 |
| X-Wing KEM | [XWING] §5.3：`SHA3-256(ss_M ∥ ss_X ∥ ct_X ∥ pk_X ∥ label)`。[HPKE-PQ] の `MLKEM768-X25519`（KEM id `0x647a`）と同じ構成 | どちらかの構成要素が IND-CCA であれば IND-CCA です [XWING-PAPER]。サイズは固定です。4 つの SDK のエコシステムのライブラリで利用できるか、そこから容易に組み立てられます（§15）。 |
| 無視するがハッシュには含める拡張、フォールバックなし | TLS 1.3 の拡張の規則とダウングレード保護 [TLS13 §4.1.3, §4.2] | 後の改訂が r2 の当事者を壊さずに提示を追加でき、提示を気付かれずに取り除くことはできません。 |
| バインダーと新たな KEM を伴う再開（拡張のみ） | TLS 1.3 の `psk_dhe_ke` と PSK のバインダー [TLS13 §4.2.9, §4.2.11]、TLS 1.3 の PSK に対する Selfie 攻撃 [SELFIE] | 前方秘匿性とチャレンジを、TLS の実運用で必要になった反射への対策とともに得られます。 |

<a id="42-comparison"></a>

### 4.2 比較

| 性質 | r2（この提案） | TLS 1.3（相互認証） | Noise XX / PQNoise pqXX | SIGMA-I |
|---|---|---|---|---|
| 認証 | トランスクリプトに対する複合署名 + Finished | 署名（CertificateVerify）+ Finished | 静的な DH（XX）または静的な KEM（pqXX） | 署名 + MAC |
| 使われる長期の鍵の種類 | 既存のパスポートの署名鍵 | 証明書の署名鍵 | 静的な DH/KEM の鍵 | 署名鍵 |
| 名前を鍵に結び付けるもの | 信頼セット：プリンシパルの鍵 → バンドル → パスポート（`human_id`、`agent_id`） | CA が発行した証明書 | 帯域外 | 帯域外（証明書） |
| 前方秘匿性 | 一時的な X-Wing | 一時的な (EC)DHE またはハイブリッド | 一時的な DH/KEM | 一時的な DH |
| トランスクリプトへの結び付け | 累積的なハッシュ。署名と MAC の対象 | トランスクリプトハッシュ | `h`（MixHash） | 署名された一時的な値 + MAC の対象となるアイデンティティ |
| ハイブリッド KEM の結合器 | X-Wing | 共有秘密の連結。鍵スケジュールが共有値（share）を含むトランスクリプトを対象とするため安全 [RFC10024 §6] | 該当なし（pqXX は各 KEM を別々に混ぜる） | 該当なし |
| 方向ごとの鍵 | あり | あり | あり（`Split`） | あり（一般的） |
| 再開 | コアにはなし。バインダー、チャレンジ、役割の結び付けを伴う拡張 | PSK + バインダー（+ (EC)DHE） | 該当なし | 該当なし |
| アイデンティティの保護 | I は能動的な攻撃者から、R は受動的な観測者から | クライアントは能動的な攻撃者から、サーバーは受動的な観測者から | XX：I は能動的な攻撃者から、R は受動的な観測者から [Noise §7.8] | I は能動的な攻撃者から、R は受動的な観測者から |

<a id="43-alternatives-considered-and-not-chosen"></a>

### 4.3 検討したが選ばなかった代替案

1. **TLS 1.3 を使い、エクスポーターで DCP のアイデンティティをそれに結び付ける。** 各エージェントは、ハイブリッドな鍵交換 [RFC10024] を伴う TLS 接続の上で、TLS のエクスポーターの値 [TLS13 §7.5] に自身のパスポートの鍵で署名します。
   十分に検証されたプロトコルを再利用でき、新しい暗号のコードはずっと少なくて済みます。
   基本の設計として選ばなかったのは、DCP-04 がエンドツーエンドのエージェント間のチャネルとトランスポートからの独立性を約束している（§1.1、§7）のに対し、TLS はホップごとであり、通常はエージェントの前にあるゲートウェイやロードバランサーで終端するからです。その場合、署名が結び付けるのはゲートウェイの TLS セッションになります。
   リレーや、Google A2A の統合の HTTP JSON-RPC の形式は、1 つの TLS 接続をエンドツーエンドで運びません。
   また、Python の標準の `ssl` モジュールには鍵材料のエクスポーターがありません（3.12 と 3.13 で確認）。
   エージェント自身が TLS を終端する展開では、引き続き妥当な選択肢であり、後のプロファイルで定義できます。
2. **長期の KEM 鍵を使う Noise や KEMTLS の流儀の認証** [PQNOISE] [KEMTLS]。署名を使わず、十分に分析されていますが、DCP のアイデンティティはパスポートにある署名鍵であり、アドミッションが信頼するのも署名鍵です。
   パスポートに長期の KEM 鍵を加えると、コアのアイデンティティのモデルが変わります。
3. **2 回のカプセル化（それぞれの側から相手の一時的な鍵へ）。** 署名による認証があれば、1 回の一時的な鍵同士の交換ですでに前方秘匿性が得られます。2 回目のカプセル化はコストを増やすだけで、性質は何も加えません。
4. **Finished のない署名。** MAC は安価で、明示的な鍵の確認と、SIGMA のアイデンティティと鍵の結び付けを与えます。そのため残しています。
5. **正規の JSON ではなく、生のワイヤーのバイト列に対するトランスクリプト。** 生のバイト列なら正規化は不要ですが、トランスポートが JSON を再エンコードした途端に壊れます（gRPC、DCP-04 §7.2 による CBOR、ゲートウェイ）。
   r2 は、DCP のほかのすべての署名と同じく、`dcp-jcs-v1` の正規のバイト列をハッシュします（§6.1）。
6. **コアでの再開。** 各側で複合署名とその検証を 1 回ずつ省け、アドミッションはキャッシュしたもので済みますが、その代わりに、バインダー、すべてのレスポンダーのインスタンスが共有する 1 回限りの状態、反射の攻撃面、2 つ目のトランスクリプトの構成が必要になります。
   拡張に移しました（§12）。

<a id="5-building-blocks"></a>

## 5. 基本要素

<a id="51-suite"></a>

### 5.1 スイート

定義するスイートは 1 つです：**`XWING_SHA256_AES256GCM`**。

| 構成要素 | 選択 |
|---|---|
| KEM | X-Wing [XWING]：公開鍵 1216 バイト（`pk_M ∥ pk_X`）、暗号文 1120 バイト（`ct_M ∥ ct_X`）、共有秘密 32 バイト。§5.2 の 2 つの確認を伴う |
| ハッシュ | SHA-256（トランスクリプト、HKDF） |
| KDF | HKDF-SHA256 [RFC5869]。§6.2 のラベルを使う |
| AEAD | AES-256-GCM、12 バイトの nonce、16 バイトのタグ |

r1 の識別子 `x25519-ml-kem-768` は再利用しません。将来のスイート（たとえば ChaCha20-Poly1305 や ML-KEM-1024 を使うもの）は、新しい識別子を受け取り、§11 を経ます。

**署名スイート。** 定義するのは 1 つで、**`ed25519+ml-dsa-65`** です。[DCP-AI v2.0 §5.1](../../../../../spec/DCP-AI-v2.0.md) の `pq_over_classical` バインディングによる複合署名です。
`ed25519+slh-dsa-192f` は、後で同じ交渉を通じて追加できます。r2 では、クラシカルのみの署名は決して受け入れません（G7）。

<a id="52-x-wing-requirements"></a>

### 5.2 X-Wing の要件

- 公開鍵と暗号文は、ちょうど 1216 バイトと 1120 バイトを表す、正規のパディング付きの base64 として運ばれます。それ以外のものは、どの KEM の操作よりも前に拒否されます。
- カプセル化の前に、R は `pk_M` に対して [FIPS203 §7.2] の ML-KEM のカプセル化鍵の確認を実行します。
- **X-Wing への追加：** X25519 の出力がすべてゼロ（位数の小さい `pk_X` または `ct_X`）の場合は、ハンドシェイクを中止します。
  [XWING] はそのような確認を行わず、ライブラリによって挙動が異なるため、RFC 10024 §4.3 が TLS について行っているように、ここで挙動を固定します。影響を受けるのは悪意のある入力だけです。
- イニシエーターは、ハンドシェイクと鍵の更新のたびに新しい X-Wing の鍵ペアを生成して 1 回だけ使い、共有秘密を導出したら秘密鍵を消去します。
- それ以外の点では、実装は [XWING] に厳密に従います。結合器は X25519 の暗号文と公開鍵を含め、ML-KEM のものは省きます。
  ドラフトによれば、この省略は ML-KEM の藤崎–岡本変換の働きに依存しており、KEM 一般について安全かどうかはわかっていません。
  X-Wing の論文は ML-KEM-768 についてそれを証明しており [XWING-PAPER]、[HYBRID-KEMS] §6.1.2 は必要な性質（C2PRI）を挙げています。
  このスイートの識別子のもとでは、ほかのポスト量子 KEM を使ってはなりません。
- ML-KEM のライブラリがシードから鍵を導出できない実装は、自身の一時的な鍵ペアの展開済みの秘密鍵を保持してもかまいません（[XWING] §5.5.1 は展開済みの鍵のキャッシュを認めています）。ワイヤーの形式、カプセル化、カプセル化の解除、結合器は変わりません。
  悪意をもって作られた展開済みの ML-KEM 鍵について指摘されている結合性（binding）の懸念 [SCHMIEG] [CDM24] は、当事者が自ら生成し、決してインポートしない鍵ペアには当てはまりません。
  それでも、カプセル化と結合器のベクター（§14）には合格しなければなりません。

<a id="53-notation"></a>

### 5.3 表記

- `C(x)`：JSON の値 `x` の、`dcp-jcs-v1` による正規のバイト列
  （[CANONICALIZATION_PROFILE.md](../../../../../spec/CANONICALIZATION_PROFILE.md)）。
- `H(x)`：SHA-256。`HMAC`：HMAC-SHA256。`∥`：連結。`u8`、`u16be`、`u32be`、`u64be`：ビッグエンディアンの整数。
- Base64 は正規のパディング付きの標準のアルファベット、hex は小文字です。デコーダーは正規でない入力を拒否します。
- 以下のすべてのラベルは接頭辞 `"dcp-a2a-r2 "` で始まります。ワイヤー上のプロトコル識別子は `"dcp-a2a/r2"` です。

<a id="6-transcript-and-key-schedule"></a>

## 6. トランスクリプトと鍵スケジュール

<a id="61-transcript-and-json-handling"></a>

### 6.1 トランスクリプトと JSON の扱い

トランスクリプトはバイト列のリスト `e1, e2, ...` です（どれが入るかは §7 が述べます）。`k` 個のエントリーの後：

```
TH(k) = H( "dcp-a2a-r2 transcript" ∥ 0x00 ∥ u32be(len(e1)) ∥ e1 ∥ ... ∥ u32be(len(ek)) ∥ ek )
```

JSON のエントリーは正規のバイト列としてハッシュされ、すべてのメッセージは、バイトからのアドミッションと同じ入口の確認を通ります
（[アドミッションのプロファイル](../../../../../spec/profiles/admission/README.md)：`NUMBER_NOT_PORTABLE`、`INGRESS_PARSER_MISMATCH`）。
不正な UTF-8 をエラーとするデコード、重複したキーなし、孤立したサロゲートなし、可搬な整数のみです。

- **平文部分**（HELLO と、WELCOME と CONFIRM の平文部分）はトランスポートによって再エンコードされることがあるため、受信者は `C(parse(bytes))` をハッシュします。
  そのため JSON の空白やメンバーの順序は自由ですが、その中の base64 や hex の*値*は、それぞれ正規でなければなりません。
- **暗号化される平文**は、再エンコードするトランスポートを決して通らないため、すでに正規でなければなりません（MUST）。受信者は `bytes == C(parse(bytes))` を確認し、そうでなければ中止します。
  その後、それらのメンバーは `C(member)` としてトランスクリプトに入ります。

各側は自分が処理の根拠とするものそのものをハッシュするため、2 つの実装の間でパーサーが異なっても、ハンドシェイクが失敗することはあっても、当事者が異なる内容に合意することは決してありません。

<a id="62-labeled-hkdf"></a>

### 6.2 ラベル付きの HKDF

TLS 1.3 [TLS13 §7.1] と同じで、接頭辞は §5.3 のものです。

```
HKDF-Expand-Label(S, L, Ctx, N) = HKDF-Expand(S, u16be(N) ∥ u8(len("dcp-a2a-r2 " ∥ L)) ∥ "dcp-a2a-r2 " ∥ L
                                              ∥ u8(len(Ctx)) ∥ Ctx, N)
Derive-Secret(S, L, TH)         = HKDF-Expand-Label(S, L, TH, 32)
Traffic(S)                      = key: HKDF-Expand-Label(S, "key", "", 32), iv: HKDF-Expand-Label(S, "iv", "", 12)
Finished-Key(S)                 = HKDF-Expand-Label(S, "finished", "", 32)
```

<a id="63-full-handshake"></a>

### 6.3 完全なハンドシェイク

```
ss     = X-Wing shared secret                                   (32 bytes)
HS     = HKDF-Extract(salt = 0^32, IKM = ss)
hs_i2r = Derive-Secret(HS, "i hs traffic", TH(2))               hs_r2i = Derive-Secret(HS, "r hs traffic", TH(2))
MS     = HKDF-Extract(salt = Derive-Secret(HS, "derived", H("")), IKM = 0^32)
ap_i2r[0] = Derive-Secret(MS, "i ap traffic", TH(9))            ap_r2i[0] = Derive-Secret(MS, "r ap traffic", TH(9))
sid    = Derive-Secret(MS, "session id", TH(9))                 session_id = hex(sid)   (64 characters)
```

`session_id` は公開されます。これは唯一のセッション識別子であり、レコード、DCP-04 §6 の監査エントリー、チェーン間の検証で使われます。
アプリケーションの鍵はトランスクリプト全体 `TH(9)` から得られるため、両方のアイデンティティに結び付きます。r2 には 0.5-RTT も早期データもありません。
各当事者は、`A2A_CONFIRM` を処理したら、`ss`、`HS`、ハンドシェイクの秘密、Finished の鍵を消去します。

<a id="7-messages"></a>

## 7. メッセージ

ハンドシェイクのメッセージは JSON オブジェクトであり、そのスキーマは `schemas/v2/a2a/` に追加される予定です。
既知のメンバーは固定ですが、拡張性のための例外が 1 つあります。省略可能な `extensions` オブジェクトで、その未知のメンバーは受信者に無視されますが、ハッシュされるエントリーの一部です（§11）。
提示リストは、列挙ではなくパターンで制約された文字列を持つため、後の改訂の値は拒否されずに無視されます。

<a id="71-a2a_hello-i-r-clear"></a>

### 7.1 `A2A_HELLO`（I → R、平文）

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

`responder_agent_id` は I が求めるエージェントです。I はまた、自身の構成または信頼するディレクトリ（§8.2）から、そのエージェントについて期待するプリンシパルの `human_id` を知っています。
この期待はローカルなもので、送信されません。トランスクリプト：`e1 = C(HELLO)`。

<a id="72-r-on-hello"></a>

### 7.2 HELLO を受けた R

R は次を確認します。`type`。`protocols` が `"dcp-a2a/r2"` を含むこと。`kem_share.suite` が R の対応するスイートであり、`suites` に挙げられていること（R は `kem_share` のスイートを使うか、`unsupported_suite` で拒否しなければなりません（MUST）。再試行の仕組みは後の改訂に委ねます。§11）。
§5.2 の鍵のサイズとエンコーディング。`nonce` が小文字の 64 文字の hex であること。`responder_agent_id` が R のホストするエージェントであること（そうでなければ `unknown_agent`）。`min_security_tier` が既知の階層であること。共通の署名スイートが少なくとも 1 つあること。
レート制限はここで適用されます（§16）。そのうえで初めて、R はカプセル化を行います。

<a id="73-a2a_welcome-r-i"></a>

### 7.3 `A2A_WELCOME`（R → I）

平文部分：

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

`e2 = C(WELCOME without sealed_b64)`。R は `kem_share` に対してカプセル化して `ss` を計算し、続いて `HS` と `hs_r2i` を計算します。

暗号化部分は、`Traffic(hs_r2i)` のもとで、nonce `iv`（シーケンス番号 0）と AAD `TH(2)` を使って AES-256-GCM で暗号化されます。平文は次のものの正規形です。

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

`e3 = C(identity)`、`e4 = C(auth)`、`e5 = finished`（32 バイトの生のバイト列）。

<a id="74-a2a_confirm-i-r"></a>

### 7.4 `A2A_CONFIRM`（I → R）

平文部分は `{ "type": "A2A_CONFIRM", "protocol": "dcp-a2a/r2", "sealed_b64": "..." }` で、
`e6 = C(CONFIRM without sealed_b64)` です。暗号化部分は `Traffic(hs_i2r)` のもとで、シーケンス番号 0、AAD `TH(6)` で暗号化されます。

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

`e7 = C(identity)`、`e8 = C(auth)`、`e9 = finished`。

**各ハンドシェイク鍵が暗号化するのは、ちょうど 1 つのメッセージです。** 再送では同じバイト列を送り直します。メッセージが 2 回暗号化されることはないため、（鍵、nonce）の組が繰り返されることはありません。

<a id="75-handshake-signature"></a>

### 7.5 ハンドシェイクの署名

署名されるペイロードは検証器が再構成するもので、ワイヤーから取ることは決してありません。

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

`auth` は、`"DCP-AI.v2.A2AHandshake" ∥ 0x00 ∥ C(payload)` に対する `composite_sig`（`pq_over_classical`）であり、DCP-AI v2.0 §5.1 のクラシカルの手順と PQ の手順を使います。
両方の構成要素が検証に成功しなければなりません（MUST）。
`role` は、TLS 1.3 が 2 つの CertificateVerify のコンテキスト文字列で行っているように [TLS13 §4.4.3]、2 つの方向に別々の署名済みメッセージを与えます。
組（`human_id`、`agent_id`）は主張されるアイデンティティです（トランスクリプト内のバンドルにもありますが、署名される言明を明示的にするために、ここで繰り返します）。
両方の kid を含めることで、クラシカルの構成要素は、それに伴うポスト量子の鍵にコミットします。

新しいコンテキストは 4 つの SDK すべての受け入れるコンテキストに追加され、`DCP-AI.v2.MandateAcknowledgment` と同じく（DCP-AI v2.0 §4.1、07/11/2026 の注記）、凍結された 19 項目の `DCP_CONTEXTS` マップの外に置かれます。
そのため `domain_separation_all_contexts` のベクターは変わりません。

<a id="76-processing"></a>

### 7.6 処理

**WELCOME を受けた I：** 平文部分を自分の提示と照合します（プロトコル、`kem_share.suite` と等しいスイート）。カプセル化を解除します（§5.2 の確認を伴う）。`HS`、`hs_r2i`、`hs_i2r` を導出します。暗号化部分を開きます。正規形を確認します。
`identity` について §8 を実行します（アドミッション、組が期待した組と等しいこと、署名スイートが提示したものであること、階層の規則）。
kid が指すパスポートの鍵で、`TH(3)` に対する `auth` を検証します。`TH(4)` に対する Finished を定数時間で検証します。

**CONFIRM を受けた R：** `hs_i2r` で開きます。正規形を確認します。アイデンティティについて §8 を実行します（アドミッション、その組に対する R の受け入れのポリシー、`accepted_signature_suites` にある署名スイート）。
`TH(7)` に対する `auth` を検証します。`TH(8)` に対する Finished を検証します。`MS`、アプリケーションの秘密、`session_id` を導出します。
その後、エポック 0 の最初の `r2i` のレコードである `established` のレコード（§9.4）を送ります。

**`established` を受けた I：** セッションが開きます。I はそれより前にアプリケーションのデータを送りません。R は CONFIRM を処理するまで何も送りません。

**ハンドシェイク中の失敗**は、平文の `A2A_REJECT`（§11）か接続の切断でハンドシェイクを終わらせ、ハンドシェイクの鍵を再び使うことは決してありません。
`established` の後の失敗には、暗号化された `close` のレコードを使います。

ハンドシェイク全体は、DCP-04 §7.1 の 10 秒の制限を保ちます。

<a id="8-peer-authentication-and-admission"></a>

## 8. 相手方の認証とアドミッション

<a id="81-what-authenticated-means"></a>

### 8.1 「認証された」の意味

当事者は、次のすべてが成り立つとき、組（`human_id`、`agent_id`）として認証されます。
そのときに限り、その組が相手方として記録され（DCP-04 §6 の監査エントリーの `counterparty_agent_id` と、新しい `counterparty_human_id`）、ローカルのポリシーは常に組をキーとし、`agent_id` だけをキーにすることはありません。

1. バンドルが、`verifySignedBundleV2`（または SDK の同等のもの）で、ちょうど `hybrid_required` のモードで検証に成功すること（`strict-v1` と同じく、`pq_only` では満たしません）。クロックのずれは最大 30 秒です。
2. バンドルが**アドミッションされている**こと：プリンシパルがローカルの信頼セットにあり、プリンシパルの署名の両方の構成要素が信頼済みの鍵にアンカーされており（[docs/ADMISSION.md](../../../../../docs/ADMISSION.md)）、
   ポリシーの上限（既定値 300 秒）より古くない失効スナップショットが、エージェント、バンドル内の署名を検証した各鍵、2 つのハンドシェイク鍵、さらに委任がある場合は、委任付きアドミッションと同じくマンデートと委任者を対象としていること。
   失効済みや不明のものがないこと。
3. `human_id` がアドミッションされたプリンシパルであり、`agent_id` がパスポートの `agent_id` であること。R については、その組が I の期待した組（§7.1）と等しいこと。
   ローカルの構成がプリンシパルの使ってよい `agent_id` の値を列挙している場合は、その組が列挙されていること。
4. `auth.classical.kid` と `auth.pq.kid` が、そのパスポートの鍵であって、署名スイートのアルゴリズムを持ち、`active` で、ハンドシェイクの時点で有効期間内にあるものを指すこと。
5. ハンドシェイクの署名と Finished の MAC が検証に成功すること（§7.5、§6）。
6. バンドルの `session_expires_at` が将来の時刻であること。`intended_verifier` がある場合は、それがローカルのエージェントの `agent_id` と等しいこと（他者宛てのバンドルは拒否されます）。

オーディエンスと鮮度は、両方の nonce と両方のアイデンティティを対象とするハンドシェイクの署名から得られます。
したがって、バンドルは証明書のように働き、相手方ごとやセッションごとに発行する必要はありません。その `session_expires_at` が有効期限です。
そのため r2 は `strict-v1` のプロファイル（`intended_verifier` がローカルの検証器と等しく、セッションウィンドウが最長 300 秒であることを求める）を使いません。
提案するのは、専用でバージョン管理されたアドミッションのプロファイル `a2a-peer-v1` です。規則 1、2、3、6、プリンシパルごとに許可される `agent_id` の値の省略可能なリスト、設定可能なバンドルの最長存続期間（推奨は 24 時間）を持ちます。

<a id="82-trust-directories-and-organizational-trust-dcp-04-2-5"></a>

### 8.2 信頼、ディレクトリ、組織による信頼（DCP-04 §2、§5）

DCP-04 §5.1 は、「バンドルの相互検証の後の信頼」から「相互認証（§8.1）の後の信頼」に変わります。
署名付きのエージェントディレクトリ（DCP-04 §2.1、§5.2）は、信頼セットを埋めるため、あるエージェントについてどの `human_id` を期待するかを I に伝えるため、またはプロトコルのバージョンを固定するため（§11）に使ってもかまいませんが、
**オペレーターが信頼する鍵に対して 2 つの構成要素が検証に成功する、`pq_over_classical` の複合署名を持つ場合に限ります**。
DCP-04 §2.1 のディレクトリの署名は現在 Ed25519 の単一の署名であり、G7 を満たしません。
そうでなければ、オペレーターが信頼セットと期待する組を自ら埋めます。§5.3（推移的な信頼）は変わらず、既定では無効のままです。

<a id="83-security-tier"></a>

### 8.3 セキュリティ階層

順序 routine < standard < elevated < maximum のもとで、`resolved_security_tier = max(min_security_tier of the HELLO, R's own minimum, R's policy floor)` です。
I は、自身の `min_security_tier` より低い決定された階層を拒否します。両方の値は署名されたトランスクリプトにあるため、どちらも転送中に下げることはできません。
階層は署名や KEM のアルゴリズムを選びません（それらは G4 と G7 で固定されています）。決めるのはセッションのパラメーターで、鍵の更新の間隔、監査のチェックポイントの間隔、セッションの最長存続期間、プロファイルのアドミッションの要件です。

<a id="84-capabilities"></a>

### 8.4 能力

`requested_capabilities` は I が署名します。R は、I のパスポートの能力と自身のポリシーを使ってどれを受け入れるかを決め、`established` のレコードで `accepted_capabilities` を返します。
これはアプリケーションのための情報であり、認証は行動を認可しません。

<a id="85-delegation-dcp-09-8"></a>

### 8.5 委任（DCP-09 §8）

`delegation` のメンバーは、委任付きアドミッションが必要とする、署名済みのマンデートチェーン全体と、委任するエージェントのバンドルを運びます（[アドミッションのプロファイル](../../../../../spec/profiles/admission/README.md)）。
受信者は、DCP-09 のマンデートチェーンの検証と委任付きアドミッション（チェーンのプリンシパルがバンドルのプリンシパルと等しいことをすでに要求します）を実行し、末端のマンデートの受任者が送信者の**認証された**組であることを確認します。
マンデートは送信者のハンドシェイクの署名が対象とするアイデンティティの中にあるため、受任エージェント自身がこのセッションでそれを提示していることを示します。
委任の失敗は、`A2A_REJECT {reason: "mandate_verification_failed"}` でハンドシェイクを終わらせます。

<a id="86-during-the-session"></a>

### 8.6 セッション中

- **存続期間。** セッションは、相手方のバンドルの `session_expires_at`、相手方のハンドシェイク鍵の有効期限、プロファイルのセッションの最長存続期間のうち、最も早い時点で、`close` の理由 `timeout` で終わります。
  鍵の更新はそれを延長しません。
- **失効。** 各側は、鍵の更新のたびに、また少なくとも `max_revocation_age`（既定値 300 秒）ごとに、相手方の失効の対象（§8.1 の規則 2）を再確認します。
  対象が失効していれば、`close` の理由 `revocation` と DCP-04 §5.4 の手順でセッションを終わらせます。

<a id="9-record-layer"></a>

## 9. レコード層

<a id="91-keys-nonces-and-limits"></a>

### 9.1 鍵、nonce、上限

各方向 `d ∈ {i2r, r2i}` とエポック `n` は、それぞれ独自の `(key, iv) = Traffic(ap_d[n])` を持ちます。
送信者は、方向とエポックごとにレコードに `seq = 0, 1, 2, ...` の番号を付けます。`nonce = iv XOR (0^32 ∥ u64be(seq))` です（32 個のゼロのビットに続けて 64 ビットのシーケンス番号。[TLS13 §5.3]）。
1 つの鍵のもとでシーケンス番号が再利用されることはありません。
決定的な nonce では、[SP800-38D §8.3] のランダムな IV の呼び出し回数の上限は適用されませんが、AES-GCM の機密性と完全性の上限は適用されます。

- レコードの平文は最大 2^20 バイト（1 MiB）です。より大きなアプリケーションのメッセージは、アプリケーションが分割します。
- 鍵ごとに最大 2^24 レコード**かつ**最大 2^34 バイトの平文です。これは [TLS13 §5.5] で論じられている AES-GCM の上限（2^14 バイトのレコードで 2^24.5 レコード、約 2^38.5 バイト）を十分に下回ります。
  通常は §10 の鍵の更新の間隔が先に来ます。
- 上限に達した送信者は、その鍵のもとでそれ以上何も送りません。I は鍵を更新し、R は `rekey_request` を送って待ちます。
- タグの検証に失敗したレコードは、セッションを終わらせます（可能なら `close` の理由 `error`、そうでなければ接続を切断します）。

<a id="92-record-format-and-aad"></a>

### 9.2 レコードの形式と AAD

```json
{ "type": "A2A_RECORD", "session_id": "<64 hex>", "epoch": 0, "seq": 42, "ciphertext_b64": "<ct ∥ tag>" }
```

```
AAD = "dcp-a2a-r2 record" ∥ 0x00 ∥ sid (32 bytes) ∥ u8(direction: 0x01 i2r, 0x02 r2i) ∥ u32be(epoch) ∥ u64be(seq)
```

AAD は固定長なので、どのフィールドも別のフィールドに入り込むことはありません。
レコードのヘッダーは送信者の識別子も時刻も運びません。送信者は方向と鍵から決まり、時刻は平文の中で運ばれます。

<a id="93-plaintext"></a>

### 9.3 平文

```json
{ "content_type": "data", "sent_at": "2026-12-01T10:00:00Z", "body": { "...": "..." } }
```

これを正規形にしたものです。`sent_at` は認証されます。DCP-04 §6.3 のチェーン間の確認はこれを使います。

<a id="94-content-types"></a>

### 9.4 コンテンツタイプ

`established`（r2i、最初のレコード：`{session_id, accepted_capabilities, resolved_security_tier, rekey_interval,
session_expires_at}`）、`data`、`rekey`、`rekey_request`、`rekey_response`、`close`（`{reason, final_seq, audit_summary_hash}`）。鍵の更新と終了は保護されたチャネルの中で運ばれます。平文の `close` は無視されます。
DCP-04 §4.4 の理由はそのまま残ります。未知のコンテンツタイプはセッションを終わらせます。

<a id="95-receiving"></a>

### 9.5 受信

SDK のセッションのヘルパーがすでに行っているとおり（1000 のウィンドウ、各シーケンス番号は 1 回だけ受け入れ、ウィンドウはタグの検証に成功した後でのみ進む）ですが、方向とエポックごとに行います。
`session_id` や方向が一致しないレコード、エポックが現在のものでも（鍵の更新の猶予期間中（§10）の）直前のものでもないレコード、`seq` が `[0, 2^24)` の整数でないレコードは、復号の前に拒否されます。

<a id="10-rekeying"></a>

## 10. 鍵の更新

送信のカウンターまたはバイト数が鍵の更新の間隔（既定値は DCP-04 §4.1 と同じ 1000 レコード。プロファイルが定めれば、より高い階層ではより小さい）に達すると、I が鍵の更新を始めます。R は `rekey_request` で鍵の更新を求めます。
鍵の更新を始めるのは I だけで、未完了の鍵の更新は最大 1 つなので、2 つの鍵の更新が交差することはありません。

1. I は、本文が `{ "kem_share": {...fresh X-Wing pk...} }` である `rekey` のレコード（エポック `n`）を送ります。
2. R はカプセル化を行い、本文 `{ "kem_ciphertext_b64": "..." }` を持つ `rekey_response`（エポック `n`）で応答します。
3. 両者は次を計算します。ここで `C(rekey)` と `C(rekey_response)` は、2 つのレコードの正規形の**平文全体**（コンテンツタイプ、`sent_at`、本文）です。
   ```
   TH_rk   = H("dcp-a2a-r2 rekey" ∥ 0x00 ∥ sid ∥ u32be(n+1) ∥ u32be(len(C(rekey))) ∥ C(rekey)
             ∥ u32be(len(C(rekey_response))) ∥ C(rekey_response))
   MS[n+1] = HKDF-Extract(salt = Derive-Secret(MS[n], "derived", H("")), IKM = ss_new)
   ap_i2r[n+1] = Derive-Secret(MS[n+1], "i ap traffic", TH_rk)
   ap_r2i[n+1] = Derive-Secret(MS[n+1], "r ap traffic", TH_rk)
   ```
4. R は `rekey_response` を送った後に、I はそれを受け取った後に、エポック `n+1` で送信します。
   レコードは順序どおりに届かないことがあるため、各側は自分が切り替えてから 30 秒間、エポック `n` と `n+1` の**両方**のレコードを受け入れ、その後、エポック `n` のすべての秘密と `MS[n]` を消去します。

新しい KEM の秘密を混ぜることで、エポック `n` の秘密を知ったが鍵の更新の間は受動的なままの攻撃者に対して、エポックをまたいだ回復が得られます。
エポック `n` の秘密を持つ能動的な攻撃者は、鍵の更新でどちらの側にもなりすますことができます。
TLS の KeyUpdate [TLS13 §4.6.3] のようなハッシュのラチェットでは、そのような回復は得られません。`session_id` は鍵の更新で変わりません。

<a id="11-versioning-extensions-and-negotiation-without-downgrade"></a>

## 11. バージョン管理、拡張、ダウングレードのない交渉

- `protocols` は、I が対応するハンドシェイクの改訂を優先順に挙げます。現在は `"dcp-a2a/r2"` だけです。R は、自分が対応する最初のものを `protocol` で答えます。
  `signature_suites` も同じように働きます。`suites` については、R は `kem_share` のスイート（I が鍵を用意した唯一のもの）を使うか、拒否しなければなりません。
  トランスクリプトが対象とする再試行（TLS 1.3 の HelloRetryRequest のようなもの）は、2 つ目のスイートを定義する前に定義します。
- 提示リストの未知の値と `extensions` の未知のメンバーは**無視されます**が、ハッシュされるエントリーには残るため、両方の署名と両方の Finished の MAC がそれらを対象とします。
  提示を取り除いたり並べ替えたり、拡張を改変したりすると、ハンドシェイクは失敗します。
- **フォールバックなし。** ハンドシェイクが失敗または拒否された後、実装はより短い提示リストで再試行してはなりません（MUST NOT）。
  `A2A_REJECT` は認証されていないため、その試行を終わらせることしかできません。
- **r1 は決して使いません。** `protocol_version: "2.0"` を持つメッセージや `protocols` のないメッセージには `A2A_REJECT {reason: "unsupported_protocol"}` で答え、r1 のメッセージで答えることは決してありません。
- **ディレクトリによる固定。** §8.2 の条件を満たすディレクトリには、`a2a_protocols: ["dcp-a2a/r2"]` と
  `supported_algorithms.kem: ["XWING_SHA256_AES256GCM"]` が加わります。I は、署名付きのディレクトリが告知しているものより低いものを交渉するレスポンダーを拒否します。
  これにより、後の改訂が存在するようになった時点で、最初の接触をバージョンの剥ぎ取りから守れます。
- 将来の改訂は、新しい識別子、新しいラベル、新しい署名のコンテキストを持ちます。

`A2A_REJECT` は `{ "type": "A2A_REJECT", "reason": "<code>", "protocols"?: [...] }` で、コードは
`unsupported_protocol`、`unsupported_suite`、`unknown_agent`、`busy`、`authentication_failed`、`admission_failed`、
`mandate_verification_failed`、そして §12 がある場合は `resumption_rejected` です。

<a id="12-resumption-extension"></a>

## 12. 再開の拡張

最初の実装には提案しません。失われたセッションや期限切れのセッションは、完全なハンドシェイクで置き換えます。
後で再開が必要になった場合は、拡張（`extensions.resumption`）として交渉し、次のように動作します。

**チケット。** §7.6 の後、各側は `res = Derive-Secret(MS, "resumption", TH(9))` を導出し、チケットを保存してもかまいません。
チケットには、`res`、そのセッションでの**自身の役割**、相手方の組とバンドルのハッシュ、決定された階層、受け入れられた能力、署名で認証された元のハンドシェイクの時刻が入ります。
チケットの存続期間は最大 `min(24 h from that original
handshake, the peer bundle's session_expires_at, the expiry of the peer's handshake keys)` です。再開によってこの全体の存続期間が延びることは決してありません
（TLS 1.3 は、相手方の証明書の存続期間と失効を考慮して、PSK を使わない元のハンドシェイクから導出された鍵材料の全体の存続期間を制限することを推奨しています [TLS13 §4.6.1]）。

```
ES          = HKDF-Extract(salt = 0^32, IKM = res)
rid         = hex(HKDF-Expand-Label(ES, "resumption id", "", 16))
binder_key  = Finished-Key(Derive-Secret(ES, "res binder",
                 H(u8(len(I_pair)) ∥ I_pair ∥ u8(len(R_pair)) ∥ R_pair)))   where X_pair = C([human_id, agent_id])
binder      = HMAC(binder_key, TH over the single entry C(RESUME without binder_b64))
HS          = HKDF-Extract(salt = Derive-Secret(ES, "derived", H("")), IKM = ss_new)
```

**メッセージ。**

```
I → R  A2A_RESUME   { type, protocols, suites, resumption_id: rid, kem_share, nonce, binder_b64 }
R → I  A2A_RESUMED  { type, protocol, suite, nonce, kem_ciphertext_b64, sealed_b64 }      sealed: { finished_b64 }
I → R  A2A_CONFIRM  { type, protocol, sealed_b64 }                                       sealed: { finished_b64 }
R → I  A2A_RECORD [established]
```

`HS` 以降の鍵スケジュールは §6.3 と同じで、トランスクリプトは `e1 = C(RESUME)`（バインダー付き）、`e2 = C(RESUMED without
sealed_b64)`、`e3 = R finished over TH(2)`、`e4 = C(CONFIRM without sealed_b64)`、`e5 = I finished over TH(4)` です。
アプリケーションの秘密、新しい `res`、新しい `session_id` には `TH(5)` を使います。

**規則。**

- **役割。** R は自分が**レスポンダーとして**保持するチケットだけを受け入れ、I はイニシエーターとして保持するチケットでだけ再開します。
  バインダーの鍵は両方の組を、イニシエーター、レスポンダーの固定の順序で混ぜます。
  そのため、送信者自身に反射された RESUME は失敗します（TLS 1.3 の PSK に対する Selfie 攻撃 [SELFIE]）。
- R はバインダーを検証し、その後、**応答する前にチケットを使用済みにします**。使用済み、不明、期限切れの `rid` には `A2A_REJECT {reason: "resumption_rejected"}` が返り、
  I は完全なハンドシェイクを実行します（ダウングレードではなく、より強い経路です）。
- **両方**の側が、完了する前に、アドミッションの失効の部分（§8.1 の規則 2）を再実行し、相手方のプリンシパルがまだ信頼セットにあることを確認します。
- R の新しい `nonce` と `kem_ciphertext` が**チャレンジ**です。I の Finished がそれらを対象とするため、リプレイされた `A2A_RESUME` からは、`res` と一時的な X-Wing の秘密鍵がなければ何も得られません。
- 再開されたセッションは、新しい鍵、新しい `session_id`、新しいチケット、0 から始まるカウンターを持ちます。古いチケットは消去されます。
  監査エントリー `a2a_session_resumed` は `previous_session_id` を記録します。
- 1 つのエンドポイントの背後にある R の複数のインスタンスは、「使用済み」の印をアトミックに共有するか、再開を提供しないかのどちらかにしなければなりません。

<a id="13-migration-and-coexistence"></a>

## 13. 移行と共存

`A2A_CONFIRM`、`A2A_ESTABLISHED`、DCP-04 §3.4 の鍵導出を実装している SDK はないため（[DCP-04](../../../../../spec/DCP-04.md) の実装に関する注記を参照）、互換性を保つべき r1 の通信はありません。提案する手順：

1. **実装。** 各 SDK で、状態機械全体を実行し、呼び出し側が渡すセッション鍵を使わない新しい API の背後に実装します。
   TypeScript と Go を先に、その後 Python と Rust を、最初の SDK から共通のベクターを使って実装します。
2. **規範的な本文。** 2 つの SDK がベクター上で相互運用できた時点で、DCP-04 §3 全体と §4 の暗号に関わる部分を r2 で置き換え、
   §1.2、§2.1（ディレクトリの複合署名、`a2a_protocols`）、§5、§6（相手方の組）、§8、§9（適合の要件として r2 を挙げる）を更新し、
   DCP-09 §8、A2A プロファイル、暗号プロファイル（X-Wing）、アドミッションのプロファイル（`a2a-peer-v1`）、DCP-AI v2.0 §4.1（新しいコンテキスト）を更新し、§3 の注意書きを削除します。
3. **既存のヘルパー。** r1 のメッセージを構築するヘルパーと、呼び出し側が渡す鍵でメッセージを保護するセッションのヘルパーは、r2 を含むリリースで新しい API への案内を付けて非推奨にし、各 SDK の次のメジャーリリースで削除します。
   これらが r2 と相互運用することは決してありません。メッセージの型とフィールドが異なるからです。
   内部のハイブリッド KEM のコードは X-Wing に置き換えます。バンドルを暗号化して送る機能が後で必要になれば、HPKE [RFC9180] と `MLKEM768-X25519` [HPKE-PQ] を使います。

<a id="14-planned-test-vectors"></a>

## 14. 予定しているテストベクター

4 つの SDK（と、r2 を公開する場合は WASM）が使う新しいファイル `tests/interop/v2/a2a_r2_vectors.json` と、出典を明記して `tests/interop/v2/xwing_vectors.json` にコピーする [XWING] の X-Wing のベクターです（NIST の KAT には手を加えません）。
ML-DSA の署名はランダム化されているため、署名のケースは検証のみです。

**肯定的なケース。**

1. X-Wing：シードからの鍵生成、固定の乱数によるカプセル化、カプセル化の解除（[XWING] から）。シード付きの ML-KEM を持たない SDK のための、結合器のみ（`ss_M`、`ss_X`、`ct_X`、`pk_X` を与える）のケース。
2. ラベル付きの HKDF：§6 と §10（と §12）のすべてのラベルを、固定の入力で。
3. トランスクリプト：固定の HELLO、WELCOME、CONFIRM のオブジェクト → `e1..e9`、`TH(1..9)`。同じ HELLO を別の空白とメンバーの順序で再エンコードしたもの → 同じ `e1`。
4. 鍵スケジュール：固定の `ss` とトランスクリプト → `HS`、ハンドシェイクの秘密、鍵、IV、Finished の鍵、`MS`、アプリケーションの秘密、`session_id`。
5. 固定の一時的なシード、nonce、Ed25519/ML-DSA-65 の鍵による完全なハンドシェイク。各 SDK がイニシエーターとレスポンダーの両方の役割で受け入れなければならないトランスクリプトとして記録します。
6. レコード：鍵、IV、エポック、seq、平文 → nonce、AAD、暗号文。両方の方向。
7. 鍵の更新：固定の入力 → 新しい秘密。猶予期間中は両方のエポックのレコードが受け入れられること。
8. 未知の提示の値と未知の拡張を持つ HELLO → 受け入れられ、両方が `e1` に含まれること。

**否定的なケース**（それぞれ、示した段階で失敗しなければなりません）。

9. 別のエージェントの有効なバンドルを、そのパスポートの鍵を持たずに提示する相手 → `auth` で拒否。
10. アイデンティティの組：I が別の `human_id` のもとで期待している `agent_id` についての、信頼済みのプリンシパルの有効なバンドル →
    拒否（規則 3）。R のポリシーが組を指定している場合の、R から見た I についても同様。
11. 転送中に改変された HELLO のメンバーや拡張（提示リスト、階層、`responder_agent_id`、`kem_share`）→ I で R の署名か Finished が失敗。
12. パスポートにない鍵による署名、失効済みか期限切れの鍵による署名、誤った `role`、`human_id`、`agent_id` を持つ署名、クラシカルのみの `composite_sig`、検証に失敗する PQ の構成要素。
13. 検証に成功するがアドミッションされないバンドル（不明なプリンシパル）。バンドルに署名した失効済みの鍵（ハンドシェイク鍵ではない）。
14. 別のエージェントを指す `intended_verifier`。期限切れの `session_expires_at`。30 秒を超えるクロックのずれ。
15. `ct` の X25519 の部分を同等の正規でないエンコーディングで置き換えたもの → 異なる `ss`、Finished が失敗。位数の小さい `pk_X` や `ct_X` → すべてゼロの X25519 の出力 → すべての SDK で中止。
16. FIPS 203 §7.2 の確認に失敗する ML-KEM のカプセル化鍵 → R が拒否。
17. 正規形でない暗号化された平文、または重複したキー、孤立したサロゲート、可搬でない整数を含む暗号化された平文。
18. レコード：再利用された `seq`、ウィンドウ外の `seq`、送信者に反射されたレコード（別の方向）、誤ったエポック、誤った `session_id`、`seq ≥ 2^24`、2^20 バイトを超える平文、タグの失敗（セッションが終わる）。
19. 平文で送られた `close` や `rekey` → 無視。レコードの中で偽造されたもの → タグが失敗。
20. 信頼セットを埋めるため、またはバージョンを固定するために使われた、Ed25519 のみの署名を持つディレクトリ → その用途では拒否。
21. 相手方のバンドルの `session_expires_at` を過ぎたセッション。セッションの途中で失効した相手方 → `revocation` を伴う `close`。
22. 委任：末端の受任者が認証された組でない、有効なマンデートチェーン。委任者のバンドルの欠落。
23. r1 の `A2A_HELLO`（`protocol_version: "2.0"`）→ `unsupported_protocol`。r1 で答えることは決してない。
24. 長さや大文字・小文字が異なる `session_id` → 拒否。
25. §12 がある場合：リプレイされた `A2A_RESUME`（使用済みの `rid`）。送信者に反射された RESUME（イニシエーターとして保持されたチケット）。
    相手方の失効後、またはそのプリンシパルが信頼セットから外れた後の再開。誤った `res` や誤った組によるバインダー。元のハンドシェイクから 24 時間を過ぎた再開。

<a id="15-impact-on-the-sdks-specifications-and-documentation"></a>

## 15. SDK、仕様、ドキュメントへの影響

| SDK | X-Wing | その他のプリミティブ | 作業 |
|---|---|---|---|
| TypeScript `@dcp-ai/sdk` | すでに依存関係にある `@noble/post-quantum` 0.5.4 が `XWing` をエクスポートしています（構成要素の順序、結合器、ラベルは [XWING] と同じ。その X25519 はすべてゼロの出力を拒否します） | `node:crypto` の HKDF、AES-256-GCM、SHA-256。既存の複合署名 | 新しい A2A r2 のモジュール（状態機械、鍵スケジュール、レコード）、スキーマ、ベクター。r1 のヘルパーの非推奨化。 |
| Go `sdks/go/v2` | Go 1.26 の標準ライブラリから組み立てます：`crypto/mlkem`（64 バイトのシードを受け付けるため、シードからの X-Wing の鍵生成を正確に行えます）、`crypto/ecdh` の X25519（すべてゼロの出力を拒否します）、`crypto/sha3`。`crypto/hpke` には同じ KEM（`MLKEM768X25519`、id `0x647a`）がありますが、HPKE の背後でしか使えません。 | `crypto/hkdf`、`crypto/aes` + `cipher.NewGCM`、既存の複合署名 | `dcp/v2` に新しい r2 のファイル。r1 のヘルパーの非推奨化。 |
| Python `dcp-ai` | パッケージ化された X-Wing はありません。`cryptography`（X25519。すべてゼロを拒否）、`hashlib.sha3_256`、`pqcrypto` の ML-KEM-768 から組み立てます | `cryptography` の HKDF と AESGCM（AESGCM はセッションのヘルパーですでに使われています） | 新しい r2 のモジュール。未解決の点：`pqcrypto` がシードから ML-KEM の鍵を導出できない場合、X-Wing の鍵生成のベクターはそこでは実行できません。ワイヤーでの相互運用性には影響しません（§5.2）。 |
| Rust `dcp-ai`（と WASM） | `fips203`（既存）+ X25519 のクレート（寄与のない出力を明示的に拒否するもの）+ `sha3`（既存）、または §5.2 を満たすなら RustCrypto の `x-wing` クレート | HKDF/HMAC と AES-GCM のための新しい依存関係（RustCrypto の `hkdf`、`hmac`、`aes-gcm`） | Rust には現在 A2A のセッション層がなく、最も大きな作業です。WASM は、そう決めた場合にだけ r2 を公開します。 |

**仕様とスキーマ：** DCP-04（§1.2、§2.1、§3、§4、§5、§6、§8、§9、実装に関する注記）、DCP-09 §8、
A2A プロファイル、暗号プロファイル、アドミッションのプロファイル（`a2a-peer-v1`）、DCP-AI v2.0 §4.1（コンテキスト 1 つ）と §19、
`schemas/v2/a2a/*.schema.json`（新規）、エージェントディレクトリ（`a2a_protocols`、複合署名）、変更履歴、
API リファレンス、相互運用性マトリクス、5 言語のすべての公開ドキュメント。`dcp-jcs-v1` は変更せずに使います。
新しいコンテキストは新しいタグであり、既存のタグの変更ではありません。NIST の KAT は変わりません。

<a id="16-security-argument-and-residual-risks"></a>

## 16. セキュリティの論拠と残るリスク

| 目標 | r2 がそれを満たす理由 | 残るリスク |
|---|---|---|
| G1 | 相手方の複合署名は `TH` を対象とし、`TH` には両方の nonce、両方の KEM の値、交渉全体、署名者自身の組（I については、R のアイデンティティと R の署名も）が含まれます。それを作れるのは、そのプリンシパルのアドミッションされたバンドルのパスポートの鍵を持つ者だけです。Finished はアイデンティティを鍵に結び付けます（SIGMA）。各側は `agent_id` ではなく組を確認します。 | 認証の強さはアドミッションの強さと同じです。信頼済みのプリンシパルの鍵や、まだ失効していない盗まれたパスポートの鍵は、失効とスナップショットの経過時間の上限が追いつくまで、それを持つ者を認証します。プリンシパルごとの `agent_id` の値のリストがなければ、プリンシパルは自分のエージェントに自由に名前を付けられます（ただし、自身の `human_id` の範囲内に限ります）。 |
| G2 | 長期の秘密は署名鍵だけです。セッション鍵は、使用後に消去される一時的な X-Wing の秘密から得られます。 | アプリケーションの秘密は、予定どおり（鍵の更新の猶予期間）に消去しなければなりません。 |
| G3 | 無視される提示や拡張も含め、すべてのメッセージがトランスクリプトのエントリーであり、署名と MAC がそれを対象とし、アプリケーションの鍵はトランスクリプト全体から導出されます。 | 実装の間でパーサーが異なると、ハンドシェイクが失敗することはあっても、当事者の合意が食い違うことは決してありません（§6.1）。 |
| G4 | X-Wing は、ML-KEM-768 か X25519 のどちらかが IND-CCA であれば IND-CCA です [XWING-PAPER]。`pk` と `ct` もトランスクリプトに含まれます。すべてゼロの確認とカプセル化鍵の確認は固定されています。 | X-Wing の正しい実装。§14 のベクター。 |
| G5 | §12 がある場合のみ：両方の組と役割に結び付いたバインダー、1 回限りのチケット、レスポンダーの新しい nonce と KEM、両方の Finished の MAC、新しい鍵と識別子、元のハンドシェイクから数える全体の存続期間。 | 分散したレスポンダーは「使用済み」の印を共有しなければなりません。 |
| G6 | 別々の秘密、鍵、IV、AAD の方向のバイト、方向ごとのカウンター。反射はタグで失敗します。 | — |
| G7 | 署名の両方の構成要素が必須です。クラシカルの構成要素は PQ の kid にコミットします。ディレクトリは複合署名を持つ場合にだけ考慮されます。 | 信頼セット自体はオペレーターの構成であり、その完全性はオペレーターの責任です。 |
| G8 | 提示は署名されたトランスクリプトにあり、フォールバックはなく、条件を満たすディレクトリによる固定があり、階層は署名された最大値です。 | 条件を満たすディレクトリのない最初の接触には固定がありません（トランスクリプトだけです）。 |
| G9 | 相手方のバンドルと鍵による存続期間の上限。鍵の更新のたびと `max_revocation_age` ごとに再確認される失効。 | 失効からセッションの終了まで、最大 `max_revocation_age`（既定値 300 秒）。 |

その他の注記：

- **レスポンダーのアイデンティティ**は、TLS 1.3 と同じく、HELLO を送る誰にでも明かされます。`responder_agent_id` は受動的な観測者に見えます。
- **サービス拒否。** R は、I を知る前に、HELLO ごとにカプセル化、複合署名、アドミッションの処理を行います。
  コネクション指向のトランスポート（WebSocket、gRPC）では、偽装されたアドレスへの反射はありません。DCP-04 §8.3 のレート制限はそのまま残ります。
  必要なら、ステートレスなクッキー（IKEv2 や TLS の HelloRetryRequest のクッキーのようなもの）を、後の改訂で §11 を通じて追加できます。
- **形式解析。** 規範的な本文を確定する前に、TLS 1.3 や PQNoise が分析されたように、r2 の Tamarin か ProVerif のモデル（組の認証、秘匿性、トランスクリプトについての合意、鍵の更新、採用する場合は反射を含む再開）を作ることを推奨します。

<a id="17-proposed-choices-and-open-questions"></a>

## 17. 提案する選択と未解決の問い

| 問い | 提案する答え |
|---|---|
| `routine` の階層で、クラシカルのみのハンドシェイクの署名を認めるか | いいえ。常に複合署名です（G7、コードの経路が 1 つ）。 |
| A2A の相手方のためのアドミッションのプロファイル | 相手方ごとのバンドルを使う `strict-v1` ではなく、新しいバージョン管理されたプロファイル `a2a-peer-v1`（§8.1）。 |
| 再開 | 最初の実装には含めません。§12 は規定された拡張のままです。 |
| WELCOME と CONFIRM でのアイデンティティの暗号化 | はい。I とマンデートを保護し、R にとっては追加のコストがかかりません。 |
| r1 のヘルパー | r2 の出荷時に非推奨にし、各 SDK の次のメジャーリリースで削除します。 |
| KEM の識別子 | `XWING_SHA256_AES256GCM`。`x25519-ml-kem-768` は退役させます。 |
| 信頼や固定に使うエージェントディレクトリ | 複合署名を必須とします（DCP-04 §2.1 の変更）。 |
| Python でのシードからの X-Wing の鍵生成 | 未解決：ML-KEM のライブラリに依存します（§15）。 |

<a id="18-references"></a>

## 18. 参考文献

2026 年 12 月 1 日に一次資料と照合しました。

- [TLS13] E. Rescorla, *The Transport Layer Security (TLS) Protocol Version 1.3*, RFC 8446, 2018 年 8 月,
  <https://www.rfc-editor.org/rfc/rfc8446>。RFC 9846（2026 年 7 月）により廃止されました。RFC 9846 はプロトコルを保ち、§4 の一部の番号を付け直しています：
  CertificateVerify §4.5.2、Finished §4.5.3、ダウングレード保護 §4.2.3、事前共有鍵の交換モード §4.3.9、事前共有鍵 §4.3.11（バインダー §4.3.11.2）、KeyUpdate §4.7.3。トランスクリプトハッシュのセクションも移動しています。
  §5.3、§7.1、§7.3 は番号が変わりません。この文書のセクション番号は RFC 8446 のものです。
- [RFC9180] R. Barnes, K. Bhargavan, B. Lipp, C. Wood, *Hybrid Public Key Encryption*, RFC 9180, 2022 年 2 月
  （§4.1 DHKEM の `kem_context`、§5.1 鍵スケジュール、§5.2 `ComputeNonce`）。
- [RFC5869] H. Krawczyk, P. Eronen, *HMAC-based Extract-and-Expand Key Derivation Function (HKDF)*, RFC 5869, 2010 年 5 月。
- [RFC7748] A. Langley, M. Hamburg, S. Turner, *Elliptic Curves for Security*, RFC 7748, 2016 年 1 月（§5：最上位ビットをマスクし、
  正規でない u 座標を受け入れる。§6.1：省略可能なすべてゼロの確認）。
- [RFC10024] RFC 10024、2026 年 8 月、Proposed Standard：TLS 1.3 のためのハイブリッドな `X25519MLKEM768` 鍵交換
  （旧 draft-ietf-tls-ecdhe-mlkem。§4.3 共有秘密の順序とすべてゼロの確認、§6 セキュリティ上の考慮事項）。
  その姉妹編である設計文書 draft-ietf-tls-hybrid-design は、現在 RFC 9954 です。
- [XWING] D. Connolly, P. Schwabe, B. Westerbaan, *X-Wing: general-purpose hybrid post-quantum KEM*,
  draft-connolly-cfrg-xwing-kem-11, 2026 年 9 月 23 日, Independent Submission stream, Informational（§5.1 サイズ、§5.2 シードからの
  鍵生成、§5.3 結合器、§5.5.1 展開済みの鍵のキャッシュ）。
- [XWING-PAPER] M. Barbosa, D. Connolly, J. Duarte, A. Kaiser, P. Schwabe, K. Varner, B. Westerbaan, *X-Wing: The
  Hybrid KEM You've Been Looking For*, IACR Communications in Cryptology 1(1), 2024, ePrint 2024/039.
- [HPKE-PQ] draft-ietf-hpke-pq-05, 2026 年 7 月 6 日, *Post-Quantum and Post-Quantum/Traditional Hybrid Algorithms for HPKE*
  （`MLKEM768-X25519`、KEM id `0x647a`）。
- [HYBRID-KEMS] draft-irtf-cfrg-hybrid-kems-12, 2026 年 7 月 6 日, *Hybrid PQ/T Key Encapsulation Mechanisms*（§5.1.3
  C2PRI の結合器、§6.1.2 C2PRI の性質）。
- [KEMCOMB] F. Giacon, F. Heuer, B. Poettering, *KEM Combiners*, PKC 2018, ePrint 2018/024.
- [CDM24] C. Cremers, A. Dax, N. Medinger, *Keeping Up with the KEMs: Stronger Security Notions for KEMs and
  Automated Analysis of KEM-based Protocols*, ACM CCS 2024, ePrint 2023/1933.
- [SCHMIEG] S. Schmieg, *Unbindable Kemmy Schmidt: ML-KEM is neither MAL-BIND-K-CT nor MAL-BIND-K-PK*, ePrint 2024/523.
- [SELFIE] N. Drucker, S. Gueron, *Selfie: reflections on TLS 1.3 with PSK*, Journal of Cryptology 34(3), 2021,
  ePrint 2019/347.
- [Noise] T. Perrin, *The Noise Protocol Framework*, revision 34, 2018 年 7 月 11 日（§5.2 `MixHash`、`Split`、§6
  プロローグ、§7.5 XX と IK、§7.8 アイデンティティの秘匿、§11.2 チャネルバインディング）。
- [PQNOISE] Y. Angel, B. Dowling, A. Hülsing, P. Schwabe, F. Weber, *Post Quantum Noise*, ACM CCS 2022, ePrint 2022/539.
- [KEMTLS] P. Schwabe, D. Stebila, T. Wiggers, *Post-Quantum TLS Without Handshake Signatures*, ACM CCS 2020,
  ePrint 2020/534.
- [SIGMA] H. Krawczyk, *SIGMA: The "SIGn-and-MAc" Approach to Authenticated Diffie-Hellman and Its Use in the IKE
  Protocols*, CRYPTO 2003, LNCS 2729（完全版の §3.1 がアイデンティティの誤結合を扱っています）。
- [UKS] S. Blake-Wilson, A. Menezes, *Unknown Key-Share Attacks on the Station-to-Station (STS) Protocol*, PKC 1999,
  LNCS 1560.
- [FIPS203] NIST, *Module-Lattice-Based Key-Encapsulation Mechanism Standard*, FIPS 203, 2024 年 8 月 13 日（§7.2 カプセル化の
  ための入力の確認）。
- [FIPS204] NIST, *Module-Lattice-Based Digital Signature Standard*, FIPS 204, 2024 年 8 月 13 日。
- [SP800-38D] NIST, *Recommendation for Block Cipher Modes of Operation: Galois/Counter Mode (GCM) and GMAC*,
  SP 800-38D, 2007（§8.3 呼び出し回数の上限）。
