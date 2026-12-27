/**
 * Cloudflare Pages Function: GET /api/plate?plate=ITH5D38
 *
 * Provedor plugável de consulta de placas + cache automático em Cloudflare D1 (`env.DB`).
 * Variáveis de ambiente suportadas no Cloudflare Pages:
 *   - PLATE_API_URL: URL do provedor com placeholder `{plate}` (ex.: https://wdapi2.com.br/consulta/{plate}/{token} ou https://api.seuprovedor.com/v1/placa/{plate})
 *   - PLATE_API_TOKEN: token opcional (enviado como Bearer ou substituído em `{token}`)
 *   - DB (opcional): binding Cloudflare D1 com a tabela `plate_cache` (db/schema.sql)
 */

const PLATE_RE = /^([A-Z]{3}[0-9]{4}|[A-Z]{3}[0-9][A-Z][0-9]{2})$/;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function normalizeProviderResponse(raw, plate) {
  return {
    plate,
    brand: raw.MARCA || raw.marca || raw.brand || "",
    model: raw.MODELO || raw.modelo || raw.model || raw.SUBMODELO || "",
    year: Number(raw.anoModelo || raw.ano_modelo || raw.ano || raw.year || 0) || null,
    color: raw.cor || raw.COR || raw.color || "",
    city: raw.municipio || raw.cidade || raw.city || "",
    state: raw.uf || raw.UF || raw.state || "",
    fipeCode: raw.codigo_fipe || raw.fipe_code || "",
    raw,
  };
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const plate = String(url.searchParams.get("plate") || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

  if (!PLATE_RE.test(plate)) {
    return jsonResponse({ error: "Placa inválida. Use padrão Mercosul (ITH5D38) ou antigo (ABC1234)." }, 400);
  }

  // 1. Consulta cache em D1 (se conectado) para evitar pagar duas vezes pela mesma placa
  if (env?.DB) {
    try {
      const cached = await env.DB.prepare(
        "SELECT payload_json, updated_at FROM plate_cache WHERE plate = ?"
      )
        .bind(plate)
        .first();
      if (cached?.payload_json) {
        return jsonResponse({
          ...JSON.parse(cached.payload_json),
          cached: true,
          cachedAt: cached.updated_at,
        });
      }
    } catch {
      // Continua se tabela ainda não foi criada
    }
  }

  // 2. Verifica se provedor externo foi configurado
  if (!env?.PLATE_API_URL) {
    return jsonResponse(
      {
        configured: false,
        plate,
        message:
          "API de placas ainda não configurada no Cloudflare (PLATE_API_URL). Use o botão 'Copiar + BuscaPlacas' ou configure um provedor em docs/CLOUDFLARE_SETUP.md.",
      },
      501
    );
  }

  const token = env.PLATE_API_TOKEN || "";
  const targetUrl = env.PLATE_API_URL.replaceAll("{plate}", encodeURIComponent(plate)).replaceAll(
    "{token}",
    encodeURIComponent(token)
  );
  const headers = { Accept: "application/json" };
  if (token && !env.PLATE_API_URL.includes("{token}")) {
    headers.Authorization = `Bearer ${token}`;
  }

  const upstream = await fetch(targetUrl, { headers });
  if (!upstream.ok) {
    return jsonResponse(
      { error: `Provedor de placas retornou HTTP ${upstream.status}.` },
      502
    );
  }

  const raw = await upstream.json();
  const normalized = normalizeProviderResponse(raw, plate);

  // 3. Salva em cache D1 se disponível
  if (env?.DB) {
    try {
      await env.DB.prepare(
        `INSERT INTO plate_cache (plate, payload_json, updated_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(plate) DO UPDATE SET payload_json = excluded.payload_json, updated_at = datetime('now')`
      )
        .bind(plate, JSON.stringify(normalized))
        .run();
    } catch {
      // Cache é best-effort
    }
  }

  return jsonResponse({ ...normalized, cached: false });
}
