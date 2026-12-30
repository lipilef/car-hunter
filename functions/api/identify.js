/**
 * Cloudflare Pages Function: POST /api/identify
 * Proxy seguro para a Gemini Vision API usando o secret `env.GEMINI_API_KEY`.
 */

const VISION_PROMPT = `Você é um especialista em carros vendidos no Brasil.
Analise a imagem enviada (pode ser foto de um carro na rua, traseira/frente, painel ou print de anúncio Webmotors/OLX/SóCarrão/Instagram).
Retorne APENAS um JSON válido neste formato exato:
{
  "brand": "marca oficial no Brasil (ex: Nissan, Honda, Toyota, Renault, Hyundai, Chevrolet, VW, Jeep)",
  "model": "nome do modelo e versão curta para buscar na FIPE (ex: Versa SL 1.6 Aut, Duster 1.6 Aut, Tiida SL 1.8 Aut, Renegade Sport 1.8 Aut)",
  "version": "versão ou acabamento visível (ou string vazia)",
  "year": 2018,
  "transmission": "Automático, CVT, Manual ou Desconhecido",
  "plate": "placa visível normalizada sem hífen se houver (ex: ITH5D38), ou string vazia",
  "askingPrice": null,
  "storeName": "nome da loja se for print de anúncio, ou string vazia",
  "notes": "observação curta sobre o que está visível",
  "confidence": "alta, media ou baixa"
}`;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export async function onRequestPost({ request, env }) {
  if (!env?.GEMINI_API_KEY) {
    return jsonResponse(
      {
        configured: false,
        error: "Secret GEMINI_API_KEY não configurada no Cloudflare Pages.",
      },
      501
    );
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "Corpo JSON inválido." }, 400);
  }

  const { imageBase64, mimeType = "image/jpeg" } = payload || {};
  if (!imageBase64 || typeof imageBase64 !== "string") {
    return jsonResponse({ error: "Campo imageBase64 é obrigatório." }, 400);
  }
  if (imageBase64.length > 2_000_000) {
    return jsonResponse(
      { error: "Imagem excede o limite de 2 MB (comprima antes de enviar para economizar tokens)." },
      413
    );
  }

  const modelName = env.GEMINI_MODEL || "gemini-2.5-flash";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;

  const upstream = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: VISION_PROMPT },
            { inline_data: { mime_type: mimeType, data: imageBase64 } },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.2,
        maxOutputTokens: 256,
      },
    }),
  });

  if (!upstream.ok) {
    const errText = await upstream.text();
    return jsonResponse(
      { error: `Gemini API retornou HTTP ${upstream.status}`, detail: errText.slice(0, 300) },
      502
    );
  }

  const result = await upstream.json();
  const rawText = result?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  const um = result?.usageMetadata || {};
  const _usage = {
    promptTokens: Number(um.promptTokenCount) || 0,
    outputTokens: Number(um.candidatesTokenCount) || 0,
    totalTokens: Number(um.totalTokenCount) || 0,
  };
  try {
    const parsed = JSON.parse(rawText);
    return jsonResponse({ ...parsed, _usage }, 200);
  } catch {
    return jsonResponse({ error: "Resposta da visão não veio em JSON válido.", rawText, _usage }, 502);
  }
}
