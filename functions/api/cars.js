/**
 * Cloudflare Pages Function: GET / POST / DELETE /api/cars
 * Persistência opcional de carros salvos usando Cloudflare D1 (`env.DB`).
 * Se `env.APP_WRITE_TOKEN` estiver definido, exige header `X-App-Token` em POST e DELETE.
 */

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function checkWriteAuth(request, env) {
  if (!env?.APP_WRITE_TOKEN) return true;
  const provided = request.headers.get("X-App-Token") || "";
  return provided === env.APP_WRITE_TOKEN;
}

export async function onRequestGet({ env }) {
  if (!env?.DB) {
    return jsonResponse({ configured: false, cars: [], message: "Cloudflare D1 (DB) não conectado." }, 501);
  }
  try {
    const { results } = await env.DB.prepare(
      `SELECT id, payload_json, created_at FROM saved_cars ORDER BY created_at DESC LIMIT 200`
    ).all();
    const cars = (results || []).map((row) => {
      try {
        return { ...JSON.parse(row.payload_json), id: row.id, createdAt: row.created_at };
      } catch {
        return { id: row.id, createdAt: row.created_at };
      }
    });
    return jsonResponse({ configured: true, cars });
  } catch (err) {
    const msg = String(err?.message || err);
    if (msg.toLowerCase().includes("no such table")) {
      return jsonResponse(
        {
          configured: false,
          cars: [],
          error: "Tabela saved_cars ainda não existe no D1. Execute db/schema.sql no banco remoto.",
        },
        503
      );
    }
    return jsonResponse({ error: `Falha ao ler D1: ${msg}` }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  if (!env?.DB) {
    return jsonResponse({ configured: false, error: "Cloudflare D1 (DB) não conectado." }, 501);
  }
  if (!checkWriteAuth(request, env)) {
    return jsonResponse({ error: "Token de escrita inválido (X-App-Token)." }, 401);
  }

  let car;
  try {
    car = await request.json();
  } catch {
    return jsonResponse({ error: "JSON inválido." }, 400);
  }

  const id = String(car.id || `car-${Date.now()}`);
  const plate = String(car.plate || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const verdict = String(car.verdict || "ATENCAO");
  const createdAt = car.createdAt || new Date().toISOString();

  try {
    await env.DB.prepare(
      `INSERT INTO saved_cars (id, plate, brand, model, year, asking, fipe_value, verdict, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         plate = excluded.plate,
         brand = excluded.brand,
         model = excluded.model,
         year = excluded.year,
         asking = excluded.asking,
         fipe_value = excluded.fipe_value,
         verdict = excluded.verdict,
         payload_json = excluded.payload_json`
    )
      .bind(
        id,
        plate,
        String(car.brand || ""),
        String(car.model || ""),
        car.year ? Number(car.year) : null,
        car.asking ? Number(car.asking) : null,
        car.fipeValue ? Number(car.fipeValue) : null,
        verdict,
        JSON.stringify({ ...car, id, plate, createdAt }),
        createdAt
      )
      .run();

    return jsonResponse({ ok: true, id }, 201);
  } catch (err) {
    const msg = String(err?.message || err);
    if (msg.toLowerCase().includes("no such table")) {
      return jsonResponse(
        {
          configured: false,
          error: "Tabela saved_cars ainda não existe no D1. Execute db/schema.sql no banco remoto.",
        },
        503
      );
    }
    return jsonResponse({ error: `Falha ao salvar no D1: ${msg}` }, 500);
  }
}

export async function onRequestDelete({ request, env }) {
  if (!env?.DB) {
    return jsonResponse({ configured: false, error: "Cloudflare D1 (DB) não conectado." }, 501);
  }
  if (!checkWriteAuth(request, env)) {
    return jsonResponse({ error: "Token de escrita inválido (X-App-Token)." }, 401);
  }
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (!id) {
    return jsonResponse({ error: "Parâmetro ?id= é obrigatório." }, 400);
  }
  try {
    await env.DB.prepare("DELETE FROM saved_cars WHERE id = ?").bind(id).run();
    return jsonResponse({ ok: true, id });
  } catch (err) {
    const msg = String(err?.message || err);
    if (msg.toLowerCase().includes("no such table")) {
      return jsonResponse(
        {
          configured: false,
          error: "Tabela saved_cars ainda não existe no D1. Execute db/schema.sql no banco remoto.",
        },
        503
      );
    }
    return jsonResponse({ error: `Falha ao remover do D1: ${msg}` }, 500);
  }
}
