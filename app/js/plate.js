/**
 * Utilitários de placa brasileira (Padrão Antigo ABC-1234 e Mercosul ABC1D23),
 * conversão entre padrões, detecção de faixa original do RS e atalhos de consulta.
 */

const DIGIT_TO_LETTER = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];
const LETTER_TO_DIGIT = Object.fromEntries(
  DIGIT_TO_LETTER.map((letter, idx) => [letter, String(idx)])
);

const OLD_PLATE_RE = /^[A-Z]{3}[0-9]{4}$/;
const MERCOSUL_PLATE_RE = /^[A-Z]{3}[0-9][A-Z][0-9]{2}$/;

// Faixas oficiais de prefixos originalmente emitidos pelo Detran-RS
const RS_PREFIX_RANGES = [
  ["IAQ", "JDO"],
  ["JDP", "JDP"], // fronteira histórica
];

export function normalizePlate(raw) {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 7);
}

export function formatPlateDisplay(plate) {
  const clean = normalizePlate(plate);
  if (OLD_PLATE_RE.test(clean)) {
    return `${clean.slice(0, 3)}-${clean.slice(3)}`;
  }
  return clean;
}

export function validatePlate(raw) {
  const clean = normalizePlate(raw);
  if (MERCOSUL_PLATE_RE.test(clean)) {
    return { valid: true, format: "MERCOSUL", clean, display: clean };
  }
  if (OLD_PLATE_RE.test(clean)) {
    return { valid: true, format: "ANTIGA", clean, display: `${clean.slice(0, 3)}-${clean.slice(3)}` };
  }
  return { valid: false, format: null, clean, display: clean };
}

export function convertPlate(raw) {
  const info = validatePlate(raw);
  if (!info.valid) return null;
  const p = info.clean;
  if (info.format === "ANTIGA") {
    const letter = DIGIT_TO_LETTER[Number(p[4])];
    const mercosul = `${p.slice(0, 4)}${letter}${p.slice(5)}`;
    return { mercosul, old: `${p.slice(0, 3)}-${p.slice(3)}` };
  }
  const digit = LETTER_TO_DIGIT[p[4]];
  if (digit === undefined) return null;
  const oldClean = `${p.slice(0, 4)}${digit}${p.slice(5)}`;
  return { mercosul: p, old: `${oldClean.slice(0, 3)}-${oldClean.slice(3)}` };
}

export function isRioGrandeDoSulPlate(raw) {
  const info = validatePlate(raw);
  if (!info.valid) return false;
  const prefix = info.clean.slice(0, 3);
  return RS_PREFIX_RANGES.some(([start, end]) => prefix >= start && prefix <= end);
}

export function analyzePlate(raw) {
  const info = validatePlate(raw);
  if (!info.valid) {
    return {
      valid: false,
      clean: info.clean,
      message: info.clean.length === 0
        ? "Digite uma placa (ex.: ITH5D38 ou ABC1234)."
        : "Formato inválido. Use padrão Mercosul (ABC1D23) ou antigo (ABC-1234).",
    };
  }
  const converted = convertPlate(info.clean);
  const isRS = isRioGrandeDoSulPlate(info.clean);
  return {
    valid: true,
    clean: info.clean,
    display: info.display,
    format: info.format,
    mercosul: converted?.mercosul || info.clean,
    old: converted?.old || null,
    isRS,
    originLabel: isRS
      ? "Faixa original do RS (IAQ–JDO)"
      : "Prefixo originalmente emitido fora do RS (pode ter sido transferido)",
    links: buildExternalPlateLinks(info.clean),
  };
}

export function buildExternalPlateLinks(plate) {
  const clean = normalizePlate(plate);
  return {
    buscaplacas: "https://buscaplacas.com.br/",
    olhonocarro: "https://www.olhonocarro.com.br/",
    detranRs: "https://www.detran.rs.gov.br/consulta-veiculos",
    plateText: clean,
  };
}

/**
 * Chama a Cloudflare Pages Function opcional `/api/plate?plate=...`.
 * Se não houver API configurada no servidor (HTTP 501/404), retorna erro amigável
 * para o usuário usar os botões 1-toque do BuscaPlacas / Olho no Carro.
 */
export async function lookupPlateViaApi(raw) {
  const info = validatePlate(raw);
  if (!info.valid) {
    throw new Error("Placa inválida para consulta.");
  }
  const resp = await fetch(`/api/plate?plate=${encodeURIComponent(info.clean)}`, {
    headers: { Accept: "application/json" },
  });
  const contentType = resp.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return {
      configured: false,
      message: "API de placas ainda não conectada neste ambiente. Use o botão 'Copiar + Abrir BuscaPlacas' acima.",
    };
  }
  const payload = await resp.json();
  if (resp.status === 501 || payload?.configured === false) {
    return {
      configured: false,
      message: payload?.message || "API de placas não configurada no Cloudflare ainda. Use o atalho do BuscaPlacas.",
    };
  }
  if (!resp.ok) {
    throw new Error(payload?.error || `Falha ao consultar placa (HTTP ${resp.status}).`);
  }
  return { configured: true, data: payload };
}
