---
title: Deploy no Cloudflare Pages + D1
tags:
  - cloudflare
  - deploy
  - d1
  - car-hunter-rs
updated: 2026-12-27
---

# Guia de Deploy — Cloudflare Pages + D1 (Custo Zero)

O app em [`app/`](../app/) é um **PWA estático zero-build** que já funciona 100% client-side (`localStorage`) sem precisar de banco nem servidor pago. As Functions em [`functions/api/`](../functions/api/) são **opcionais** e ativam recursos extras automaticamente assim que configuradas no painel do Cloudflare.

## 1. Subir no Cloudflare Pages (2 minutos)

1. No dashboard do Cloudflare: **Workers & Pages → Create → Pages → Connect to Git**.
2. Selecione o repositório **`lipilef/car-hunter`**.
3. Configure o build:
   - **Framework preset:** `None`
   - **Build command:** *(deixe vazio)*
   - **Build output directory:** `app`
4. Clique em **Save and Deploy**.
   - O Cloudflare detecta automaticamente a pasta `functions/` na raiz e publica `/api/health`, `/api/identify`, `/api/plate` e `/api/cars` junto com o PWA (e aplica `app/_headers`).
5. **Verificação rápida pós-deploy:** abra `https://<seu-projeto>.pages.dev/api/health` — deve retornar JSON com `ok: true` e mostrar quais bindings/secrets estão ativos (`d1Connected`, `geminiConfigured`, `plateApiConfigured`, `writeProtected`). A aba **Config** do próprio app também mostra esse status automaticamente!

## 2. Conectar banco Cloudflare D1 (opcional — sincronizar carros salvos + cache de placas)

```bash
# 1. Criar o banco D1 (Free Tier: 5 GB e 5M leituras/dia)
npx wrangler d1 create car-hunter-rs-db

# 2. Aplicar o schema mínimo (2 tabelas: saved_cars e plate_cache)
npx wrangler d1 execute car-hunter-rs-db --remote --file=./db/schema.sql
```

3. No painel do projeto no Cloudflare Pages: **Settings → Functions → D1 database bindings**:
   - Variable name: **`DB`**
   - D1 database: **`car-hunter-rs-db`**
4. *(Opcional, recomendado)* Em **Settings → Environment variables**, adicione um secret **`APP_WRITE_TOKEN`** (qualquer senha curta) para proteger `POST`/`DELETE` em `/api/cars`. Depois, no celular, abra a aba **Config** do app, escolha **Cloudflare D1** e informe o mesmo token.

## 3. Ativar leitura por Foto server-side (opcional — grátis no AI Studio)

1. Gere uma chave gratuita em [aistudio.google.com](https://aistudio.google.com/apikey).
2. No Cloudflare Pages (**Settings → Environment variables**), crie o secret:
   - **`GEMINI_API_KEY`**: sua chave da Gemini API.
   - *(Opcional)* `GEMINI_MODEL`: padrão `gemini-2.5-flash`.
3. Com isso ativo, qualquer foto tirada no celular vai para `/api/identify` sem expor a chave no frontend.

## 4. Plugar API de Placas (opcional — `/api/plate`)

> **Por que não fazemos scraping direto do `buscaplacas.com.br`?**  
> O link de consulta (`?t=60466374...`) usa token anti-scraping gerado por sessão. Por isso, o app já oferece **validação/conversão Mercosul + detecção de placa RS + botão 1-toque ("Copiar + Abrir BuscaPlacas")** de graça no frontend, e deixa `/api/plate` pronto para qualquer API oficial/comercial com **cache automático em D1** (para nunca pagar duas vezes pela mesma placa).

Para ativar `/api/plate`, defina no Cloudflare Pages:
- **`PLATE_API_URL`**: endpoint do provedor escolhido com placeholder `{plate}` (e `{token}` se o token for na URL), ex.: `https://wdapi2.com.br/consulta/{plate}/{token}` ou `https://api.seuprovedor.com/v1/placa/{plate}`.
- **`PLATE_API_TOKEN`**: token do provedor (se `{token}` não estiver na URL, é enviado como `Authorization: Bearer <token>`).

## 5. Rodar localmente com Functions + D1

```bash
# Apenas frontend estático (sem Node/Wrangler):
python -m http.server 8788 --directory app

# Completo com Cloudflare Pages Functions + D1 local:
npx wrangler pages dev app --d1=DB=car-hunter-rs-db
```
