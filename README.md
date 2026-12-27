# car-hunter-rs

Projeto e skill do Antigravity para busca, auditoria técnica e negociação à vista (Pix) de carro seminovo em Canoas/RS e Região Metropolitana de Porto Alegre.

- **Objetivo:** Carro-ponte confiável, automático/CVT, painel convencional, bom espaço e alta liquidez de revenda.
- **Teto:** R$ 59.900 à vista no Pix sem troca (tolerando anúncios até ~R$ 68.000 com margem clara de negociação).
- **Modelos prioritários:** Nissan Versa 1.6 CVT / V-Drive (2017–2020), Honda City 1.5 AT5/CVT (2014–2016), Honda Fit 1.5 CVT (2015–2016), Hyundai HB20S 1.6 AT6 (2016–2018), Chevrolet Prisma 1.4 LTZ AT6 (2017–2018) e VW Polo 1.6 MSI / 200 TSI AT (2018–2019).

## Estrutura

```text
car-hunter-rs/
├── .agents/
│   └── skills/
│       └── car-hunter-rs/
│           ├── SKILL.md
│           └── scripts/
│               └── fipe_lookup.py
├── docs/
│   └── candidatos.md
├── AGENTS.md
├── README.md
└── .gitignore
```

- Regras e fluxo completo da skill: [`.agents/skills/car-hunter-rs/SKILL.md`](.agents/skills/car-hunter-rs/SKILL.md)
- Lista viva de anúncios auditados e descartes: [`docs/candidatos.md`](docs/candidatos.md)

## Script auxiliar de Tabela FIPE

Usa a API pública Parallelum FIPE v2 (somente biblioteca padrão do Python 3):

```powershell
# Por código FIPE direto
python .agents/skills/car-hunter-rs/scripts/fipe_lookup.py --code 023141-0 --year 2017 --asking 54900

# Por marca e modelo
python .agents/skills/car-hunter-rs/scripts/fipe_lookup.py --brand nissan --model "Versa SL 1.6 Aut" --year 2017 --asking 57900
python .agents/skills/car-hunter-rs/scripts/fipe_lookup.py --brand vw --model "Polo 200 TSI" --year 2019 --asking 64900
```

Flags úteis: `--budget 59900` (padrão), `--limit 6`, `--json`.
