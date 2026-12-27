# car-hunter-rs

Projeto, skill do Antigravity e **PWA mobile-first (Cloudflare Pages)** para busca, auditoria técnica e negociação à vista (Pix) de carro seminovo em Canoas/RS e Região Metropolitana de Porto Alegre.

- **Objetivo:** Carro-ponte confiável, automático/CVT, painel convencional, bom espaço e alta liquidez de revenda.
- **Teto:** R$ 59.900 à vista no Pix sem troca (tolerando anúncios até ~R$ 68.000 com margem clara de negociação).
- **Modelos prioritários:** Nissan Versa 1.6 CVT / V-Drive (2017–2020), Honda City 1.5 AT5/CVT (2014–2016), Honda Fit 1.5 CVT (2015–2016), Renault Duster 1.6 SCe CVT (2018–2019), Hyundai HB20S 1.6 AT6 (2016–2018), Chevrolet Prisma 1.4 LTZ AT6 (2017–2018) e VW Polo 1.6 MSI / 200 TSI AT (2018–2019).

## Estrutura

```text
car-hunter-rs/
├── app/                         # PWA estático zero-build (Cloudflare Pages output)
│   ├── index.html
│   ├── manifest.webmanifest
│   ├── sw.js
│   ├── icons/icon.svg
│   ├── css/styles.css
│   └── js/
│       ├── app.js               # Controlador das 4 abas (Raio-X, Plano, Pátio, Config)
│       ├── data.js              # Regras do plano, modelos aprovados/rejeitados, lojas e candidatos
│       ├── evaluator.js         # Motor de veredito (NO_PLANO / ATENCAO / FORA_DO_PLANO)
│       ├── fipe.js              # Cliente Parallelum FIPE v2 (CORS nativo no browser)
│       ├── plate.js             # Validador/conversor Mercosul, detector RS e atalhos 1-toque
│       ├── storage.js           # Client-side (localStorage) + adaptador remoto Cloudflare D1
│       └── vision.js            # Compressão de foto + Gemini Vision (extrai carro e placa)
├── functions/api/               # Cloudflare Pages Functions (opcionais, zero custo no free tier)
│   ├── identify.js              # Proxy server-side para Gemini Vision (env.GEMINI_API_KEY)
│   ├── plate.js                 # Hook de API de placas + cache automático em D1 (env.DB)
│   └── cars.js                  # REST CRUD de carros salvos em Cloudflare D1 (env.DB)
├── db/
│   └── schema.sql               # DDL mínima para Cloudflare D1 (saved_cars + plate_cache)
├── .agents/skills/car-hunter-rs/
│   ├── SKILL.md
│   └── scripts/fipe_lookup.py
├── docs/
│   ├── candidatos.md
│   └── CLOUDFLARE_SETUP.md      # Guia rápido para hospedar no Cloudflare Pages + D1
├── wrangler.toml
├── AGENTS.md
└── README.md
```

## Rodar o PWA localmente (zero instalação)

```powershell
python -m http.server 8788 --directory app
```
Abra `http://localhost:8788` no navegador (ou pelo IP da rede local no celular).

Para deploy no **Cloudflare Pages** com D1 / Functions, veja [`docs/CLOUDFLARE_SETUP.md`](docs/CLOUDFLARE_SETUP.md).

## Script CLI de Tabela FIPE

```powershell
# Por código FIPE direto
python .agents/skills/car-hunter-rs/scripts/fipe_lookup.py --code 023141-0 --year 2017 --asking 54900

# Por marca e modelo
python .agents/skills/car-hunter-rs/scripts/fipe_lookup.py --brand renault --model "Duster 1.6 Aut" --year 2018 --asking 61000
python .agents/skills/car-hunter-rs/scripts/fipe_lookup.py --brand hyundai --model "HB20S C.Style 1.6 Aut" --year 2017 --asking 63000
```
