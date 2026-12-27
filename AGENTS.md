---
title: Root Agent Directives
tags:
  - agents
  - rules
  - car-hunter-rs
updated: 2026-12-26
---

# AGENTS.md — `car-hunter-rs`

Você está trabalhando dentro de `D:\dev\Git\car-hunter-rs`, o repositório de caça, auditoria e negociação de veículo seminovo no Rio Grande do Sul (teto **R$ 59.900 à vista no Pix sem troca**).

## Diretrizes Obrigatórias

- **Skill principal:** Em toda busca de anúncios, avaliação de link/print/conversa de WhatsApp, checagem de revenda ou montagem de proposta, siga obrigatoriamente [`.agents/skills/car-hunter-rs/SKILL.md`](.agents/skills/car-hunter-rs/SKILL.md).
- **Verificação de FIPE:** Nunca estime valor de mercado de cabeça. Execute sempre:
  ```powershell
  python .agents/skills/car-hunter-rs/scripts/fipe_lookup.py --brand <marca> --model "<modelo>" --year <ano> --asking <preco> --budget 59900
  ```
  *(Ou com `--code <codigo-fipe>` quando o código exato for conhecido.)*
- **Lista viva de candidatos e descartes:** Mantenha [`docs/candidatos.md`](docs/candidatos.md) atualizado sempre que um anúncio for adicionado, avançar para visita/proposta ou for descartado (incluindo pegadinhas detectadas e revendas bloqueadas).
- **Markdown compatível com Obsidian/GitHub:** Use YAML frontmatter (`title`, `tags`, `updated`) e links Markdown relativos padrão (`[label](relative/path.md)`).
