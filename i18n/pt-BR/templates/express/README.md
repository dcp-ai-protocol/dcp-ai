<sub>[English](../../../../templates/express/README.md) · [中文](../../../zh-CN/templates/express/README.md) · [Español](../../../es/templates/express/README.md) · [日本語](../../../ja/templates/express/README.md) · **Português**</sub>

<a id="dcp-ai--express-api-server-template"></a>
<a id="dcp-ai-express-api-server-template"></a>

# Template DCP-AI + servidor de API Express

> Tradução informativa da [versão em inglês](../../../../templates/express/README.md), atualizada em 31/12/2026. Em caso de divergência, prevalece a versão em inglês. Identificadores, comandos e blocos de código são mantidos sem tradução.

Uma API Express que só deixa entrar agentes em cujo principal confia, e um cliente que mostra isso. [`@dcp-ai/express`](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/integrations/express/README.md) verifica o bundle assinado de cada requisição; o [guia do Express](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_EXPRESS.md) tem mais opções.

<a id="quick-start"></a>

## Início rápido

```bash
npm install
npm start          # the API, on http://localhost:3100
npm run client     # in another terminal
```

O cliente chama a API três vezes e sai com 1 se uma resposta não for a esperada:

```
✓ a trusted principal: 200 …
✓ the same bundle, altered: 403 …
✓ an unknown principal: 403 …
```

<a id="what-this-template-does"></a>

## O que este template faz

- `/agents/*` recebe um bundle assinado no corpo. O middleware confere seu schema, seus hashes, suas assinaturas e a cadeia de auditoria, e que as chaves do seu principal estão em `trusted-principals.json`
- O limite de requisições vem primeiro: verificar um bundle custa várias assinaturas
- `/agents/action` responde com o agente e seu principal, depois de conferir que o passaporte tem a capacidade `api_call`. Substitua-o pela sua própria ação e pela sua própria autorização
- `/health` é aberto a todos

O cliente grava `trusted-principals.json` para que o exemplo funcione sozinho e o apaga ao terminar; ele nunca substitui um que já exista. Em produção, quem escreve esse arquivo é o operador da API, com chaves recebidas por um canal em que confia, e ele nunca vem de uma requisição. Sem o arquivo, a API responde 503.

<a id="before-production"></a>

## Antes da produção

Aqui um bundle funciona como uma senha que outros podem ter. Qualquer bundle de um principal confiável é aceito, inclusive o recibo de outra ação que ele entregou a outra pessoa, e a API não se lembra dos bundles que já viu. O template só recusa aqueles cuja decisão de política não é `approve`. Para fechar isso:

- Aceite apenas bundles feitos para a sua API: configure `verifierPolicy.require_audience_binding` e `verifier_id`, e faça os agentes assinarem com esse `intended_verifier` ([como](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/integrations/express/README.md#what-verified-means))
- Limite quanto tempo um bundle dura e rejeite `audit_id` repetidos
- Use HTTPS

<a id="files"></a>

## Arquivos

- `index.js`: a API
- `client.js`: as chamadas confiável, alterada e desconhecida
- `package.json`: dependências
