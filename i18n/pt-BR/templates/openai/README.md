<sub>[English](../../../../templates/openai/README.md) · [中文](../../../zh-CN/templates/openai/README.md) · [Español](../../../es/templates/openai/README.md) · [日本語](../../../ja/templates/openai/README.md) · **Português**</sub>

<a id="dcp-ai--openai-function-calling-template"></a>
<a id="dcp-ai-openai-function-calling-template"></a>

# Template DCP-AI + chamada de funções da OpenAI

> Tradução informativa da [versão em inglês](../../../../templates/openai/README.md), atualizada em 31/12/2026. Em caso de divergência, prevalece a versão em inglês. Identificadores, comandos e blocos de código são mantidos sem tradução.

Chamadas de função da OpenAI em que cada chamada deixa um recibo DCP assinado. O [guia da OpenAI](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_OPENAI.md) cobre a integração Python e mais opções.

<a id="quick-start"></a>

## Início rápido

```bash
npm install
npm start
```

Sem `OPENAI_API_KEY`, ele chama a função diretamente, sem modelo. Com a chave no seu ambiente, quem decide é o modelo, e a OpenAI cobra cada execução. Os recibos são assinados nos dois casos.

<a id="what-this-template-does"></a>

## O que este template faz

- Cria chaves Ed25519 e ML-DSA-65, e assina com elas um registro do principal e um passaporte do agente
- Envolve cada função com `withDcpReceipt`: assina a intenção e aplica a política antes da chamada, e assina o recibo depois
- Verifica cada recibo contra os argumentos e o resultado, e sai com 1 se algum falhar
- Grava os recibos em `receipts.json`

O clima é um dado de exemplo. Um recibo prova quem o assinou e que nada mudou desde então, não que a ferramenta disse a verdade.

<a id="make-it-yours"></a>

## Adapte-o

- **Suas funções.** Adicione cada uma a `functions`, envolvida com `withDcpReceipt`, e descreva-a em `tools`.
- **Sua política.** Por padrão, cada chamada conta como de baixo impacto e é aprovada. Passe `classify` e `decide` a `withDcpReceipt` para mudar isso ([opções](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/integrations/anthropic-mcp/README.md#classification-and-policy)).
- **Suas chaves.** O template cria chaves novas a cada execução, então ninguém consegue reconhecê-las depois. Crie a identidade uma vez e carregue-a:

  ```js
  // Once: save the identity, readable only by you
  writeFileSync('identity.json', JSON.stringify(identity), { flag: 'wx', mode: 0o600 });

  // Later runs: load it instead of calling createReceiptIdentity
  const identity = JSON.parse(readFileSync('identity.json', 'utf8'));
  ```

  O arquivo contém as chaves secretas sem cifra: mantenha-o fora do controle de versão. Os registros salvos também conservam o nonce de sessão, então o DCP conta todas essas execuções como uma única sessão.

<a id="files"></a>

## Arquivos

- `index.js`: as funções e o laço da conversa
- `package.json`: dependências
