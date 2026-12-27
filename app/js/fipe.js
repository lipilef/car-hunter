/**
 * Cliente browser/Node para a API pública Parallelum FIPE v2.
 * Suporta CORS nativo (`access-control-allow-origin: *`).
 */

const BASE_URL = "https://fipe.parallelum.com.br/api/v2/cars";

const BRAND_ALIASES = {
  vw: "volkswagen",
  volks: "volkswagen",
  chevy: "gm",
  chevrolet: "gm",
  gm: "gm",
  citroen: "citroen",
};

const MODEL_TOKEN_ALIASES = {
  auto: "aut",
  automatico: "aut",
  automatica: "aut",
  at: "aut",
  at6: "aut",
  cvt: "aut",
  mec: "mec",
  manual: "mec",
  sedan: "sed",
  especial: "esp",
  special: "esp",
  edition: "ed",
};

const memCache = new Map();

async function fetchJson(url) {
  if (memCache.has(url)) return memCache.get(url);
  const resp = await fetch(url, { headers: { Accept: "application/json" } });
  if (resp.status === 429) {
    throw new Error("Limite temporário da API FIPE atingido (HTTP 429). Aguarde alguns segundos e tente novamente.");
  }
  if (!resp.ok) {
    throw new Error(`Erro HTTP ${resp.status} na API FIPE.`);
  }
  const data = await resp.json();
  memCache.set(url, data);
  return data;
}

export function stripAccents(text) {
  return String(text || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function normalizeText(text) {
  let txt = stripAccents(text).toLowerCase();
  // Separa cilindrada colada em letras (ex.: C.Plus1.6 -> c plus 1.6)
  txt = txt.replace(/([a-z])(\d+\.\d+)/g, "$1 $2");
  txt = txt.replace(/(?<!\d)\.(?!\d)/g, " ");
  txt = txt.replace(/[-_/(),:;]+/g, " ");
  return txt.replace(/\s+/g, " ").trim();
}

export function tokenizeModel(text, expandAliases = true) {
  return normalizeText(text)
    .split(" ")
    .filter(Boolean)
    .map((tok) => (expandAliases && MODEL_TOKEN_ALIASES[tok] ? MODEL_TOKEN_ALIASES[tok] : tok));
}

export function modelMatches(queryTokens, candidateName) {
  const candTokens = normalizeText(candidateName).split(" ").filter(Boolean);
  for (const qt of queryTokens) {
    if (qt === "sed") {
      if (!candTokens.some((ct) => ct.startsWith("sed"))) return false;
    } else if (qt === "aut") {
      if (
        !candTokens.some(
          (ct) =>
            ["aut", "automatico", "automatica", "cvt", "xtronic", "tiptronic"].includes(ct) ||
            ct.startsWith("aut")
        )
      ) {
        return false;
      }
    } else if (qt === "esp") {
      if (!candTokens.some((ct) => ct.startsWith("esp") || ct.startsWith("spec"))) return false;
    } else if (qt === "ed") {
      if (!candTokens.some((ct) => ct.startsWith("ed"))) return false;
    } else if (/^\d+(?:\.\d+)?$/.test(qt)) {
      if (!candTokens.includes(qt)) return false;
    } else {
      if (!candTokens.some((ct) => ct.includes(qt))) return false;
    }
  }
  return true;
}

export function parseBrl(priceStr) {
  const cleaned = String(priceStr || "")
    .replace(/R\$/gi, "")
    .trim()
    .replace(/\./g, "")
    .replace(",", ".");
  return Number.parseFloat(cleaned);
}

export function formatBrl(value, { signed = false } = {}) {
  const num = Number(value) || 0;
  let sign = "";
  if (signed) {
    sign = num > 0 ? "+" : num < 0 ? "-" : "";
  } else if (num < 0) {
    sign = "-";
  }
  const abs = Math.abs(num).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}R$ ${abs}`;
}

export async function getBrands() {
  return fetchJson(`${BASE_URL}/brands`);
}

export async function findBrand(brandQuery) {
  const brands = await getBrands();
  const normQ = normalizeText(brandQuery);
  const aliasQ = BRAND_ALIASES[normQ] || normQ;

  const exact = brands.find((b) => {
    const n = normalizeText(b.name);
    return n === aliasQ || n === normQ;
  });
  if (exact) return exact;

  const partial = brands.find((b) => {
    const n = normalizeText(b.name);
    return n.includes(aliasQ) || n.includes(normQ);
  });
  if (partial) return partial;

  throw new Error(`Marca '${brandQuery}' não encontrada na Tabela FIPE.`);
}

export function computePriceAnalysis(fipeValue, asking, budget = 59900) {
  if (!Number.isFinite(asking) || asking <= 0) return null;
  const diffFromFipe = Number((asking - fipeValue).toFixed(2));
  const diffFromFipePct = fipeValue ? Number(((diffFromFipe / fipeValue) * 100).toFixed(2)) : 0;
  const discountNeededForBudget = Number((asking - budget).toFixed(2));
  const discountNeededForBudgetPct = asking
    ? Number(((discountNeededForBudget / asking) * 100).toFixed(2))
    : 0;

  let signal = "Abaixo/na faixa da FIPE — validar laudo cautelar e estado real.";
  let isSuspiciouslyCheap = false;
  if (diffFromFipePct < -10) {
    signal = "ALERTA: >10% abaixo da FIPE — exigir laudo cautelar rigoroso (risco de leilão/enchente/repasse)!";
    isSuspiciouslyCheap = true;
  } else if (diffFromFipe > 0) {
    signal = "Acima da FIPE — margem clara de negociação à vista no Pix.";
  }

  return {
    asking,
    budget,
    diffFromFipe,
    diffFromFipePct,
    discountNeededForBudget,
    discountNeededForBudgetPct,
    signal,
    isSuspiciouslyCheap,
  };
}

export async function lookupFipeByCode(code, { year = "", asking = null, budget = 59900, limit = 4 } = {}) {
  const cleanCode = String(code || "").trim();
  const years = await fetchJson(`${BASE_URL}/${encodeURIComponent(cleanCode)}/years`);
  const yStr = String(year || "").trim();
  const matchedYears = yStr
    ? years.filter((y) => String(y.name).startsWith(yStr) || String(y.code).startsWith(yStr))
    : years;

  const results = [];
  for (const y of matchedYears.slice(0, limit)) {
    const data = await fetchJson(`${BASE_URL}/${encodeURIComponent(cleanCode)}/years/${encodeURIComponent(y.code)}`);
    const fipeValue = parseBrl(data.price);
    results.push({
      ...data,
      fipeValue,
      analysis: computePriceAnalysis(fipeValue, asking, budget),
    });
  }
  return results;
}

export async function lookupFipe({ brand, model, year = "", asking = null, budget = 59900, limit = 5 } = {}) {
  const brandObj = await findBrand(brand);
  const models = await fetchJson(`${BASE_URL}/brands/${brandObj.code}/models`);
  let tokens = tokenizeModel(model, true);
  let matchedModels = models.filter((m) => modelMatches(tokens, m.name));

  if (matchedModels.length === 0) {
    tokens = tokenizeModel(model, false);
    matchedModels = models.filter((m) => modelMatches(tokens, m.name));
  }
  // Fallback progressivo: remove último token se busca da visão veio muito verbosa
  if (matchedModels.length === 0 && tokens.length > 1) {
    for (let len = tokens.length - 1; len >= 1 && matchedModels.length === 0; len -= 1) {
      const subset = tokens.slice(0, len);
      matchedModels = models.filter((m) => modelMatches(subset, m.name));
    }
  }

  const yStr = String(year || "").trim();
  const results = [];
  let remaining = limit;

  for (const m of matchedModels) {
    if (remaining <= 0) break;
    const years = await fetchJson(`${BASE_URL}/brands/${brandObj.code}/models/${m.code}/years`);
    const matchedYears = yStr
      ? years.filter((y) => String(y.name).startsWith(yStr) || String(y.code).startsWith(yStr))
      : years.slice(0, 2);

    for (const y of matchedYears) {
      if (remaining <= 0) break;
      const data = await fetchJson(
        `${BASE_URL}/brands/${brandObj.code}/models/${m.code}/years/${encodeURIComponent(y.code)}`
      );
      const fipeValue = parseBrl(data.price);
      results.push({
        ...data,
        fipeValue,
        analysis: computePriceAnalysis(fipeValue, asking, budget),
      });
      remaining -= 1;
    }
  }

  return {
    brand: brandObj,
    totalMatchedModels: matchedModels.length,
    results,
  };
}
