---
title: Root Agent Directives
tags:
  - agents
  - rules
  - car-hunter-rs
updated: 2026-12-30
---

# AGENTS.md — `car-hunter-rs`

Você está trabalhando dentro de `D:\dev\Git\car-hunter-rs`, o repositório de caça, auditoria, app PWA e negociação de veículo seminovo no Rio Grande do Sul (teto **R$ 59.900 à vista no Pix sem troca**).

## Diretrizes Obrigatórias

- **REGRA CRÍTICA — Confirmação antes de subir na `master`:** Nunca faça `git commit`, `git merge` ou `git push` diretamente na branch `master` sem antes mostrar um resumo objetivo do que será alterado/commitado e pedir confirmação explícita do usuário via `ask_question`.
- **Escopo atual (100% lojas sérias):** Priorizar exclusivamente revendas/concessionárias sérias (CNPJ ativo, nota fiscal e garantia legal de 90 dias do CDC), abrangendo **toda a RMPA + corredor da BR-116 até Rio Grande**. **Não** recomendar particulares nem veículos de **repasse / "somente CNPJ"**.
- **Skill principal:** Em toda busca de anúncios, avaliação de link/print/conversa de WhatsApp, checagem de revenda ou montagem de proposta, siga obrigatoriamente [`.agents/skills/car-hunter-rs/SKILL.md`](.agents/skills/car-hunter-rs/SKILL.md).
- **Verificação de FIPE:** Nunca estime valor de mercado de cabeça. Execute sempre:
  ```powershell
  python .agents/skills/car-hunter-rs/scripts/fipe_lookup.py --brand <marca> --model "<modelo>" --year <ano> --asking <preco> --budget 59900
  ```
  *(Ou com `--code <codigo-fipe>` quando o código exato for conhecido.)*
- **Sincronização do App PWA:** O app mobile em [`app/`](app/) usa [`app/js/data.js`](app/js/data.js) como fonte estruturada das regras do plano, lojas e candidatos auditados. Sempre que atualizar modelos aprovados/bloqueados em `SKILL.md` ou candidatos em [`docs/candidatos.md`](docs/candidatos.md), mantenha `app/js/data.js` alinhado.
- **Controle de Tokens (Gemini Vision):** O PWA e o endpoint [`functions/api/identify.js`](functions/api/identify.js) aplicam compressão `768px`, `maxOutputTokens: 256`, limite de payload `2 MB`, cache SHA-256 local (0 tokens em fotos repetidas) e cota diária configurável (`dailyVisionLimit`). Preserve esses limites ao alterar o módulo de visão.
- **Cloudflare Pages + D1:** A hospedagem alvo é Cloudflare Pages (`wrangler.toml` apontando `pages_build_output_dir = "app"`) com armazenamento **client-side first (`localStorage`)** e endpoints opcionais em [`functions/api/`](functions/api/) + [`db/schema.sql`](db/schema.sql). Ver [`docs/CLOUDFLARE_SETUP.md`](docs/CLOUDFLARE_SETUP.md).
- **Markdown compatível com Obsidian/GitHub:** Use YAML frontmatter (`title`, `tags`, `updated`) e links Markdown relativos padrão (`[label](relative/path.md)`).
