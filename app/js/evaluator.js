/**
 * Motor de avaliação do plano `car-hunter-rs`.
 * Cruza marca, modelo, versão, ano, câmbio, preço pedido, FIPE e loja
 * para devolver um veredito claro: NO_PLANO | ATENCAO | FORA_DO_PLANO.
 */

import {
  APPROVED_MODELS,
  DEALERSHIPS,
  DEFAULT_BUDGET,
  FLOOD_RISK_ZONES_RS,
  MAX_ASKING_RECOMMENDED,
  REJECTED_MODELS,
} from "./data.js";
import { computePriceAnalysis, formatBrl, normalizeText } from "./fipe.js";

export function evaluateCar({
  brand = "",
  model = "",
  version = "",
  year = null,
  transmission = "",
  asking = null,
  fipeValue = null,
  budget = DEFAULT_BUDGET,
  storeName = "",
  neighborhood = "",
  notes = "",
} = {}) {
  const fullText = normalizeText(`${brand} ${model} ${version} ${notes}`);
  const brandNorm = normalizeText(brand);
  const transNorm = normalizeText(transmission);
  const storeNorm = normalizeText(`${storeName} ${neighborhood}`);
  const yearNum = year ? Number.parseInt(String(year), 10) : null;
  const askingNum = asking ? Number(asking) : null;
  const fipeNum = fipeValue ? Number(fipeValue) : null;

  const reasons = [];
  const checks = [];
  let verdict = "ATENCAO";
  let matchedPlanModel = null;

  // 1. Checagem de câmbio manual / motor 1.0 aspirado
  const isManual =
    transNorm.includes("manual") ||
    transNorm.includes("mec") ||
    /\bmec\b/.test(fullText) ||
    fullText.includes("manual");

  const isOneLiterAspirated =
    /\b1\.0\b/.test(fullText) &&
    !fullText.includes("tsi") &&
    !fullText.includes("turbo") &&
    !fullText.includes("tb");

  if (isManual) {
    verdict = "FORA_DO_PLANO";
    reasons.push("Câmbio manual — requisito obrigatório do plano é automático convencional ou CVT.");
  }
  if (isOneLiterAspirated) {
    verdict = "FORA_DO_PLANO";
    reasons.push("Motor 1.0 aspirado — descartado pelo perfil do comprador.");
  }

  // 2. Checagem de red flags na descrição/texto
  for (const [flag, msg] of [
    ["gnv", "Menção a GNV / gás — descarte imediato (risco crônico de injeção/chicote)."],
    ["leilao", "Menção a leilão — descarte imediato."],
    ["sinistro", "Menção a sinistro — descarte imediato."],
    ["enchente", "Menção a enchente/alagamento — descarte imediato."],
    ["repasse", "Anunciado como REPASSE (sem garantia / no estado) — alto risco de defeito oculto."],
  ]) {
    if (fullText.includes(flag)) {
      verdict = "FORA_DO_PLANO";
      reasons.push(msg);
    }
  }

  // 3. Checagem de modelos explicitamente rejeitados
  for (const rej of REJECTED_MODELS) {
    const brandMatch = rej.brandOnly && brandNorm.includes(rej.brandOnly);
    const kwMatch = rej.keywords.some((kw) => fullText.includes(normalizeText(kw)));
    if (brandMatch || kwMatch) {
      if (rej.maxYearOnly && yearNum && yearNum > rej.maxYearOnly) {
        // ex.: Cruze 1.4T 2018+ não cai na regra do 1.8 antigo, mas ainda checa orçamento
        continue;
      }
      verdict = "FORA_DO_PLANO";
      reasons.push(`${rej.name}: ${rej.reason}`);
    }
  }

  // 4. Regra específica Duster 2.0 AT4 vs 1.6 CVT
  if (fullText.includes("duster") && (/\b2\.0\b/.test(fullText) || (yearNum && yearNum < 2018))) {
    verdict = "FORA_DO_PLANO";
    reasons.push("Duster 2.0 AT4 / anterior a 2018 usa câmbio antigo (AL4/DP2) e bebe muito — considerar SOMENTE Duster 1.6 SCe CVT (2018+).");
  }

  // 5. Checagem contra modelos aprovados do plano
  if (verdict !== "FORA_DO_PLANO") {
    for (const ap of APPROVED_MODELS) {
      if (ap.keywords.some((kw) => fullText.includes(normalizeText(kw)))) {
        matchedPlanModel = ap;
        verdict = "NO_PLANO";
        reasons.push(`Alinhado ao plano (${ap.brand} ${ap.model}): ${ap.why}`);
        checks.push(...ap.checks);

        if (ap.id === "nissan-versa" && yearNum && yearNum < 2017) {
          verdict = "ATENCAO";
          reasons.push("Atenção: o câmbio CVT estreou no Versa na linha 2016/2017 — confirme nas fotos que não é manual.");
        }
        if (ap.id === "hyundai-hb20s" && yearNum && yearNum <= 2015) {
          verdict = "ATENCAO";
          reasons.push("Atenção: HB20S 2013–2015 usava câmbio automático de 4 marchas; o plano prioriza o 6 marchas (2016+).");
        }
        if (ap.id === "vw-polo" && fullText.includes("tsi") && askingNum && askingNum <= MAX_ASKING_RECOMMENDED) {
          checks.push("Polo 200 TSI abaixo de R$ 68k está bem abaixo da FIPE — exigir laudo cautelar rigoroso!");
        }
        break;
      }
    }

    if (!matchedPlanModel) {
      verdict = "ATENCAO";
      reasons.push("Modelo fora da lista principal do plano — avalie liquidez de revenda, câmbio e manutenção antes de avançar.");
    }
  }

  // 6. Checagem de loja bloqueada / atenção + zona de enchente maio/2024
  if (storeNorm) {
    for (const blk of DEALERSHIPS.blocked) {
      const blkKey = normalizeText(blk.name.split("(")[0]);
      if (storeNorm.includes(blkKey)) {
        verdict = "FORA_DO_PLANO";
        reasons.push(`Loja bloqueada (${blk.name}): ${blk.reason}`);
      }
    }
    for (const caut of DEALERSHIPS.caution) {
      const cautKey = normalizeText(caut.name.split(" ")[0] + " " + (caut.name.split(" ")[1] || ""));
      if (storeNorm.includes(normalizeText(caut.name)) || (cautKey.length > 5 && storeNorm.includes(cautKey))) {
        if (verdict === "NO_PLANO") verdict = "ATENCAO";
        reasons.push(`Cuidado com a loja (${caut.name}): ${caut.reason}`);
      }
    }
    const floodHit = FLOOD_RISK_ZONES_RS.find((z) => storeNorm.includes(normalizeText(z)));
    if (floodHit) {
      if (verdict === "NO_PLANO") verdict = "ATENCAO";
      checks.push(`⚠️ ALERTA ENCHENTE RS (maio/2024): região '${floodHit}' foi atingida — inspeção física + cautelar obrigatórios!`);
    }
  }

  // 7. Análise de preço pedido vs FIPE vs Teto Pix
  const fipeAnalysis = fipeNum ? computePriceAnalysis(fipeNum, askingNum, budget) : null;
  let pixOffer = null;

  if (askingNum) {
    if (askingNum > MAX_ASKING_RECOMMENDED) {
      if (verdict === "NO_PLANO") verdict = "ATENCAO";
      reasons.push(
        `Preço pedido (${formatBrl(askingNum)}) passa do teto de busca recomendado (${formatBrl(MAX_ASKING_RECOMMENDED)}) para fechar em ${formatBrl(budget)} no Pix.`
      );
    }
    if (fipeAnalysis?.isSuspiciouslyCheap) {
      if (verdict === "NO_PLANO") verdict = "ATENCAO";
      reasons.push(fipeAnalysis.signal);
    }
    const target = Math.min(askingNum, budget, fipeNum ? Math.round(fipeNum * 0.96) : budget);
    pixOffer = {
      suggested: target,
      text: askingNum <= budget
        ? `Já cabe no teto! Tente fechar em ~${formatBrl(Math.min(askingNum - 1500, target))} no Pix após cautelar.`
        : `Tente ofertar ${formatBrl(budget)} à vista no Pix sem troca (desconto de ${formatBrl(askingNum - budget)}).`,
    };
  } else if (fipeNum && fipeNum > MAX_ASKING_RECOMMENDED + 4000) {
    if (verdict === "NO_PLANO") verdict = "ATENCAO";
    reasons.push(`FIPE (${formatBrl(fipeNum)}) está bem acima do alvo de ${formatBrl(budget)} à vista.`);
  }

  const headlines = {
    NO_PLANO: "✅ NO PLANO — Candidato alinhado ao seu objetivo!",
    ATENCAO: "⚠️ ATENÇÃO — Só avance validando os pontos abaixo",
    FORA_DO_PLANO: "❌ FORA DO OBJETIVO — Melhor pular este carro",
  };

  return {
    verdict,
    headline: headlines[verdict],
    matchedPlanModel,
    reasons,
    checks,
    fipeAnalysis,
    pixOffer,
  };
}
