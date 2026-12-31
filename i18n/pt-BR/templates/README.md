<sub>[English](../../../templates/README.md) · [中文](../../zh-CN/templates/README.md) · [Español](../../es/templates/README.md) · [日本語](../../ja/templates/README.md) · **Português**</sub>

# Templates

> Tradução informativa da [versão em inglês](../../../templates/README.md), atualizada em 31/12/2026. Em caso de divergência, prevalece a versão em inglês. Identificadores, comandos e blocos de código são mantidos sem tradução.

Quatro projetos iniciais, um por framework. Os de LangChain, OpenAI e CrewAI assinam cada chamada a uma ferramenta com chaves novas, verificam o que assinaram e saem com 1 se isso falhar; o do Express verifica os bundles que recebe. Nenhum precisa de chave de API.

Os mesmos templates são distribuídos como `npm create @dcp-ai/<name>` (`packages/create-*`), a partir da versão 2.1.0 de cada pacote (ainda não publicada); as anteriores só mostram o fluxo, com chaves e assinaturas de preenchimento.

<a id="available-templates"></a>

## Templates disponíveis

| Template | Linguagem | Descrição |
|----------|----------|-------------|
| [express/](../../../templates/express/) | Node.js | API que só admite agentes de principais em que confia, com `@dcp-ai/express`, e um cliente que mostra isso |
| [openai/](../../../templates/openai/) | Node.js | Chamadas de função com um recibo assinado por chamada |
| [langchain/](../../../templates/langchain/) | Node.js | Agente LangChain.js v1 cujas ferramentas deixam um recibo assinado por chamada |
| [crewai/](../../../templates/crewai/) | Python | Equipe cujos membros assinam cada chamada com seu próprio passaporte e suas chaves |

<a id="quick-start"></a>

## Início rápido

A partir da raiz do repositório (cada comando roda em uma subshell, então o seguinte começa de novo na raiz):

```bash
(cd templates/langchain && npm install && npm start)
(cd templates/openai && npm install && npm start)
(cd templates/crewai && pip install -r requirements.txt && python main.py)

# Express: the API in one terminal and its client in another
(cd templates/express && npm install && npm start)
(cd templates/express && npm run client)
```

Para o seu próprio servidor MCP, [`dcp-ai demo`](../../../cli/README.md#demo) cria um quinto exemplo.

<a id="what-each-call-goes-through"></a>

## Por onde passa cada chamada

1. **Identidade.** Um principal responsável e um passaporte do agente, assinados com Ed25519 e ML-DSA-65
2. **Intenção.** O que o agente quer fazer, assinado antes da ação
3. **Política.** Aprovar, escalar ou bloquear. Só uma chamada aprovada é executada
4. **Entrada de auditoria.** O resultado e os hashes dos argumentos e da resposta
5. **Bundle.** Tudo isso sob uma assinatura composta que qualquer pessoa pode verificar offline

O template Express é o outro lado: recebe um bundle e decide se confia nele.

<a id="see-also"></a>

## Veja também

- [Guia de início rápido](../../../docs/QUICKSTART.md)
- [Referência da API](../../../docs/API_REFERENCE.md)
- [Guia de migração (V1 para V2)](../../../docs/MIGRATION_V1_V2.md)
