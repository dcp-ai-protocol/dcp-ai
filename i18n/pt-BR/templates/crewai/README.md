<sub>[English](../../../../templates/crewai/README.md) · [中文](../../../zh-CN/templates/crewai/README.md) · [Español](../../../es/templates/crewai/README.md) · [日本語](../../../ja/templates/crewai/README.md) · **Português**</sub>

<a id="dcp-ai--crewai-template"></a>
<a id="dcp-ai-crewai-template"></a>

# Template DCP-AI + CrewAI

> Tradução informativa da [versão em inglês](../../../../templates/crewai/README.md), atualizada em 31/12/2026. Em caso de divergência, prevalece a versão em inglês. Identificadores, comandos e blocos de código são mantidos sem tradução.

Uma equipe CrewAI cujos membros assinam cada chamada a uma ferramenta. Cada membro tem seu próprio passaporte e suas chaves sob um mesmo principal responsável. O [guia do CrewAI](https://github.com/dcp-ai-protocol/dcp-ai/blob/main/docs/QUICKSTART_CREWAI.md) tem mais opções.

<a id="quick-start"></a>

## Início rápido

```bash
pip install -r requirements.txt
python main.py
```

Python 3.10 ou posterior. Sem `OPENAI_API_KEY`, ele chama as ferramentas diretamente, sem CrewAI nem modelo. Com a chave no seu ambiente a equipe roda, e a OpenAI cobra cada execução. Os bundles são assinados nos dois casos.

<a id="what-this-template-does"></a>

## O que este template faz

- Cria chaves Ed25519 e ML-DSA-65 para o principal e para cada membro, e assina seus registros com `dcp-ai`
- Assina a intenção e a decisão da política de cada chamada, executa a ferramenta se a política aprovar e sela a chamada em um bundle assinado
- Mostra os dois resultados: `search_web` roda e `publish` é escalada, porque a política só aprova chamadas de baixo impacto
- Verifica cada bundle, grava-os em `bundles.json` e sai com 1 se algum falhar

Os resultados da busca são dados de exemplo. Um bundle prova quem o assinou e que nada mudou desde então, não que a ferramenta disse a verdade.

<a id="make-it-yours"></a>

## Adapte-o

- **Suas ferramentas.** Passe cada uma a `Member.call`, como faz `search_web`, e à equipe.
- **Sua política.** É a linha `approved = impact == "low"` de `Member.call`.
- **Suas chaves.** O template cria chaves novas a cada execução, então ninguém consegue reconhecê-las depois. Guarde uma vez os quatro valores de cada `CompositeKeyInfo`, em um arquivo que só você possa ler ou em um gerenciador de chaves, e carregue-os.

<a id="files"></a>

## Arquivos

- `main.py`: a equipe, suas ferramentas e a assinatura
- `requirements.txt`: dependências
