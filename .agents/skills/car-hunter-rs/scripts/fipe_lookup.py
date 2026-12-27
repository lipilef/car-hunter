#!/usr/bin/env python3
"""Consulta a Tabela FIPE via API pública Parallelum v2 (somente stdlib).

Exemplos:
  python fipe_lookup.py --code 023168-1 --year 2021 --asking 67900
  python fipe_lookup.py --brand vw --model "Polo 200 TSI" --year 2019 --asking 64900
  python fipe_lookup.py --brand toyota --model "Etios Sedan 1.5 Aut" --year 2018 --asking 62900
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
import urllib.error
import urllib.request
from typing import Any

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

BASE_URL = "https://fipe.parallelum.com.br/api/v2/cars"
USER_AGENT = "Mozilla/5.0"
TIMEOUT_SECONDS = 15

BRAND_ALIASES = {
    "vw": "volkswagen",
    "volks": "volkswagen",
    "chevy": "gm",
    "chevrolet": "gm",
    "gm": "gm",
    "citroen": "citroen",
}

MODEL_TOKEN_ALIASES = {
    "auto": "aut",
    "automatico": "aut",
    "automatica": "aut",
    "at": "aut",
    "at6": "aut",
    "cvt": "aut",
    "mec": "mec",
    "manual": "mec",
    "sedan": "sed",
    "especial": "esp",
    "special": "esp",
    "edition": "ed",
}


def fetch_json(url: str) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            msg = f"Erro HTTP 429 (limite de requisições da API FIPE) ao acessar {url}. Aguarde alguns segundos e reduza --limit."
        elif exc.code == 404:
            msg = f"Recurso não encontrado (HTTP 404) na API FIPE: {url}"
        else:
            msg = f"Erro HTTP {exc.code} ao consultar API FIPE ({url}): {exc.reason}"
        print(msg, file=sys.stderr)
        sys.exit(1)
    except urllib.error.URLError as exc:
        print(f"Erro de conexão ao consultar API FIPE ({url}): {exc.reason}", file=sys.stderr)
        sys.exit(1)
    except json.JSONDecodeError as exc:
        print(f"Resposta inválida (JSON) da API FIPE ({url}): {exc}", file=sys.stderr)
        sys.exit(1)


def strip_accents(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch))


def normalize_text(text: str) -> str:
    txt = strip_accents(text).lower()
    txt = re.sub(r"([a-z])(\d+\.\d+)", r"\1 \2", txt)
    # Preserva números decimais como 1.5, 1.6, 1.0 e substitui outros separadores por espaço
    txt = re.sub(r"(?<!\d)\.(?!\d)", " ", txt)
    txt = re.sub(r"[-_/(),:;]+", " ", txt)
    txt = re.sub(r"\s+", " ", txt).strip()
    return txt


def tokenize_model(text: str, *, expand_aliases: bool = True) -> list[str]:
    norm = normalize_text(text)
    tokens = norm.split()
    out: list[str] = []
    for tok in tokens:
        if expand_aliases and tok in MODEL_TOKEN_ALIASES:
            out.append(MODEL_TOKEN_ALIASES[tok])
        else:
            out.append(tok)
    return out


def model_matches(query_tokens: list[str], candidate_name: str) -> bool:
    cand_norm = normalize_text(candidate_name)
    cand_tokens = cand_norm.split()
    for qt in query_tokens:
        if qt == "sed":
            # Casa tanto "sed" quanto "sedan" (e variantes com prefixo)
            if not any(ct.startswith("sed") for ct in cand_tokens):
                return False
        elif qt == "aut":
            if not any(ct in ("aut", "automatico", "automatica", "cvt", "xtronic", "tiptronic") or ct.startswith("aut") for ct in cand_tokens):
                return False
        elif qt == "esp":
            if not any(ct.startswith("esp") or ct.startswith("spec") for ct in cand_tokens):
                return False
        elif qt == "ed":
            if not any(ct.startswith("ed") for ct in cand_tokens):
                return False
        elif re.fullmatch(r"\d+(?:\.\d+)?", qt):
            if qt not in cand_tokens:
                return False
        else:
            if not any(qt in ct for ct in cand_tokens):
                return False
    return True


def parse_brl(price_str: str) -> float:
    cleaned = price_str.replace("R$", "").strip()
    cleaned = cleaned.replace(".", "").replace(",", ".")
    return float(cleaned)


def format_brl(value: float, *, signed: bool = False) -> str:
    sign = ""
    if signed:
        sign = "+" if value > 0 else ("-" if value < 0 else "")
    elif value < 0:
        sign = "-"
    abs_val = abs(value)
    formatted = f"{abs_val:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"{sign}R$ {formatted}"


def find_brand(brand_query: str) -> dict[str, str]:
    brands = fetch_json(f"{BASE_URL}/brands")
    norm_q = normalize_text(brand_query)
    alias_q = BRAND_ALIASES.get(norm_q, norm_q)

    exact = [b for b in brands if normalize_text(b["name"]) == alias_q or normalize_text(b["name"]) == norm_q]
    if exact:
        return exact[0]

    partial = [
        b for b in brands
        if alias_q in normalize_text(b["name"]) or norm_q in normalize_text(b["name"])
    ]
    if partial:
        return partial[0]

    print(f"Marca não encontrada para '{brand_query}'. Exemplos válidos: Nissan, Toyota, VW - VolksWagen, Hyundai.", file=sys.stderr)
    sys.exit(1)


def filter_years(years: list[dict[str, str]], year_filter: str | None) -> list[dict[str, str]]:
    if not year_filter:
        return years
    y = str(year_filter).strip()
    return [
        item for item in years
        if str(item.get("name", "")).startswith(y) or str(item.get("code", "")).startswith(y)
    ]


def build_result(price_data: dict[str, Any], asking: float | None, budget: float) -> dict[str, Any]:
    fipe_value = parse_brl(price_data["price"])
    item: dict[str, Any] = {
        "brand": price_data.get("brand"),
        "model": price_data.get("model"),
        "modelYear": price_data.get("modelYear"),
        "fuel": price_data.get("fuel"),
        "codeFipe": price_data.get("codeFipe"),
        "referenceMonth": price_data.get("referenceMonth"),
        "fipeFormatted": price_data.get("price"),
        "fipeValue": fipe_value,
        "budget": budget,
    }
    if asking is not None:
        diff_fipe = asking - fipe_value
        diff_fipe_pct = (diff_fipe / fipe_value * 100.0) if fipe_value else 0.0
        discount_for_budget = asking - budget
        discount_for_budget_pct = (discount_for_budget / asking * 100.0) if asking else 0.0
        item["asking"] = asking
        item["diffFromFipe"] = round(diff_fipe, 2)
        item["diffFromFipePct"] = round(diff_fipe_pct, 2)
        item["discountNeededForBudget"] = round(discount_for_budget, 2)
        item["discountNeededForBudgetPct"] = round(discount_for_budget_pct, 2)

        if diff_fipe_pct < -10.0:
            item["signal"] = "ALERTA: >10% abaixo da FIPE — exigir laudo cautelar rigoroso!"
        elif diff_fipe > 0:
            item["signal"] = "Acima da FIPE — margem clara de negociação no Pix."
        else:
            item["signal"] = "Abaixo/na faixa da FIPE — validar laudo cautelar e estado real."
    return item


def print_text_results(results: list[dict[str, Any]], warnings: list[str]) -> None:
    if not results:
        print("Nenhuma cotação encontrada para os filtros informados.")
        for w in warnings:
            print(f"Aviso: {w}")
        return

    for idx, r in enumerate(results, start=1):
        print(f"[{idx}] {r['brand']} {r['model']} ({r['modelYear']} - {r['fuel']})")
        print(f"    Código FIPE: {r['codeFipe']} | Ref.: {r['referenceMonth']}")
        print(f"    Tabela FIPE: {r['fipeFormatted']}")
        if "asking" in r:
            pct = r["diffFromFipePct"]
            pos = "acima da FIPE" if r["diffFromFipe"] > 0 else ("abaixo da FIPE" if r["diffFromFipe"] < 0 else "na FIPE")
            print(f"    Pedido: {format_brl(r['asking'])} ({format_brl(r['diffFromFipe'], signed=True)} | {pct:+.1f}% {pos})")
            print(f"    Diagnóstico: {r['signal']}")
            disc = r["discountNeededForBudget"]
            if disc > 0:
                print(
                    f"    Para teto de {format_brl(r['budget'])}: desconto necessário de "
                    f"{format_brl(disc)} ({r['discountNeededForBudgetPct']:.1f}%)."
                )
            else:
                print(
                    f"    Para teto de {format_brl(r['budget'])}: já cabe com folga de "
                    f"{format_brl(abs(disc))}."
                )
        if idx < len(results):
            print()

    for w in warnings:
        print(f"\nAviso: {w}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Consulta Tabela FIPE (Parallelum v2) com comparativo de preço e teto no Pix.")
    parser.add_argument("--code", help="Código FIPE direto (ex.: 023168-1).")
    parser.add_argument("--brand", help="Marca (ex.: Nissan, Toyota, VW, Hyundai).")
    parser.add_argument("--model", help='Termos do modelo (ex.: "Polo 200 TSI", "Etios Sedan 1.5 Aut").')
    parser.add_argument("--year", help="Ano-modelo para filtrar (ex.: 2021).")
    parser.add_argument("--asking", type=float, help="Preço pedido no anúncio em R$ (ex.: 67900).")
    parser.add_argument("--budget", type=float, default=59900.0, help="Teto à vista em R$ (padrão: 59900).")
    parser.add_argument("--limit", type=int, default=6, help="Máximo de cotações consultadas (padrão: 6).")
    parser.add_argument("--json", action="store_true", help="Saída em JSON estruturado.")
    args = parser.parse_args()

    if not args.code and not (args.brand and args.model):
        parser.error("Informe --code OU o par --brand e --model.")
    if args.limit < 1:
        parser.error("--limit deve ser >= 1.")

    results: list[dict[str, Any]] = []
    warnings: list[str] = []

    if args.code:
        code = args.code.strip()
        years = fetch_json(f"{BASE_URL}/{code}/years")
        matched_years = filter_years(years, args.year)
        if not matched_years:
            avail = ", ".join(y.get("name", y.get("code", "")) for y in years[:10])
            warnings.append(f"Ano {args.year} não encontrado para FIPE {code}. Anos disponíveis: {avail}")
        for y in matched_years[: args.limit]:
            price_data = fetch_json(f"{BASE_URL}/{code}/years/{y['code']}")
            results.append(build_result(price_data, args.asking, args.budget))
        if len(matched_years) > args.limit:
            warnings.append(f"Exibindo {args.limit} de {len(matched_years)} anos disponíveis (use --limit para ampliar).")
    else:
        brand = find_brand(args.brand)
        brand_code = brand["code"]
        models = fetch_json(f"{BASE_URL}/brands/{brand_code}/models")
        query_tokens = tokenize_model(args.model)
        matched_models = [m for m in models if model_matches(query_tokens, m["name"])]

        if not matched_models:
            # Fallback mais frouxo caso o token de alias não case
            raw_tokens = tokenize_model(args.model, expand_aliases=False)
            matched_models = [m for m in models if model_matches(raw_tokens, m["name"])]

        if not matched_models:
            warnings.append(f"Nenhum modelo compatível com '{args.model}' em {brand['name']}.")
        else:
            remaining = args.limit
            checked_models = 0
            truncated_models = 0
            for m in matched_models:
                if remaining <= 0:
                    truncated_models = len(matched_models) - checked_models
                    break
                checked_models += 1
                years = fetch_json(f"{BASE_URL}/brands/{brand_code}/models/{m['code']}/years")
                matched_years = filter_years(years, args.year)
                if not matched_years:
                    continue
                for y in matched_years:
                    if remaining <= 0:
                        break
                    price_data = fetch_json(f"{BASE_URL}/brands/{brand_code}/models/{m['code']}/years/{y['code']}")
                    results.append(build_result(price_data, args.asking, args.budget))
                    remaining -= 1
            if truncated_models > 0 or (len(matched_models) > checked_models):
                extra = len(matched_models) - checked_models
                warnings.append(
                    f"Há mais {extra} modelo(s) compatível(is) além do limite de {args.limit} cotação(ões) "
                    "(refine --model ou aumente --limit)."
                )
            if not results and args.year:
                warnings.append(
                    f"Encontrados {len(matched_models)} modelo(s) para '{args.model}', mas nenhum com ano-modelo {args.year}."
                )

    if args.json:
        print(json.dumps({"results": results, "warnings": warnings}, ensure_ascii=False, indent=2))
    else:
        print_text_results(results, warnings)


if __name__ == "__main__":
    main()
