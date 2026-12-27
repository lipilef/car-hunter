/**
 * Compressão de imagem no browser e identificação via Gemini Vision.
 * Tenta primeiro a Cloudflare Pages Function `/api/identify` (chave segura no servidor);
 * se não estiver configurada (501/404) e o usuário tiver colado uma chave gratuita do
 * Google AI Studio nas configurações locais, chama a Gemini API direto do cliente.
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
  "notes": "observação curta sobre o que está visível (ex: adesivo de concessionária, versão pela traseira, cor, sinais de atenção)",
  "confidence": "alta, media ou baixa"
}
Regras:
- Se o ano exato não aparecer (foto de rua), estime o ano-modelo mais provável da geração visível.
- Se for foto de print de anúncio, extraia askingPrice como número inteiro (ex: 54900) e storeName.
- Se não houver placa legível, retorne plate como "".`;

function loadImageFallback(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo de imagem."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Formato de imagem não suportado pelo navegador."));
      img.onload = () => resolve(img);
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export async function compressImageToBase64(file, maxDim = 1024, quality = 0.82) {
  let source;
  let needsClose = false;
  let srcWidth;
  let srcHeight;

  if (typeof createImageBitmap === "function") {
    try {
      source = await createImageBitmap(file);
      srcWidth = source.width;
      srcHeight = source.height;
      needsClose = true;
    } catch {
      source = await loadImageFallback(file);
      srcWidth = source.naturalWidth || source.width;
      srcHeight = source.naturalHeight || source.height;
    }
  } else {
    source = await loadImageFallback(file);
    srcWidth = source.naturalWidth || source.width;
    srcHeight = source.naturalHeight || source.height;
  }

  const scale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(source, 0, 0, width, height);
  if (needsClose && typeof source.close === "function") {
    source.close();
  }

  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  const base64 = dataUrl.split(",")[1];
  return { base64, mimeType: "image/jpeg", previewUrl: dataUrl };
}

export async function identifyCarFromImage(file, { clientApiKey = "" } = {}) {
  const { base64, mimeType, previewUrl } = await compressImageToBase64(file);

  // 1. Tenta proxy server-side no Cloudflare Pages (/api/identify)
  try {
    const serverResp = await fetch("/api/identify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageBase64: base64, mimeType }),
    });
    const ct = serverResp.headers.get("content-type") || "";
    if (serverResp.ok && ct.includes("application/json")) {
      const data = await serverResp.json();
      return { source: "cloudflare", previewUrl, data };
    }
    if (serverResp.status !== 404 && serverResp.status !== 405 && serverResp.status !== 501) {
      const errJson = ct.includes("application/json") ? await serverResp.json() : {};
      throw new Error(errJson.error || `Erro no servidor (/api/identify HTTP ${serverResp.status}).`);
    }
  } catch (err) {
    // Em ambiente estático local sem Functions, cai no fallback client-side abaixo
    if (!clientApiKey) {
      throw new Error(
        "Para identificar carros por foto agora, cole sua chave gratuita do Google AI Studio na aba Config (ou peça pro seu amigo configurar GEMINI_API_KEY no Cloudflare)."
      );
    }
  }

  if (!clientApiKey) {
    throw new Error(
      "Servidor de visão não configurado ainda. Cole uma chave gratuita do Google AI Studio na aba Config para ativar a leitura por foto."
    );
  }

  // 2. Fallback client-side usando chave gratuita do usuário (salva só no localStorage)
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
    clientApiKey.trim()
  )}`;
  const resp = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: VISION_PROMPT },
            { inline_data: { mime_type: mimeType, data: base64 } },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.2,
      },
    }),
  });

  if (!resp.ok) {
    const errTxt = await resp.text();
    throw new Error(`Erro na Gemini API (HTTP ${resp.status}): ${errTxt.slice(0, 180)}`);
  }

  const json = await resp.json();
  const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  const parsed = JSON.parse(rawText);
  return { source: "gemini-client", previewUrl, data: parsed };
}
