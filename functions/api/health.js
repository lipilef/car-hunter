/**
 * Cloudflare Pages Function: GET /api/health
 * Informa rapidamente quais bindings/secrets opcionais estão ativos no Cloudflare Pages.
 */

export async function onRequestGet({ env }) {
  return new Response(
    JSON.stringify({
      ok: true,
      service: "car-hunter-rs",
      d1Connected: Boolean(env?.DB),
      geminiConfigured: Boolean(env?.GEMINI_API_KEY),
      plateApiConfigured: Boolean(env?.PLATE_API_URL),
      writeProtected: Boolean(env?.APP_WRITE_TOKEN),
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    }
  );
}
