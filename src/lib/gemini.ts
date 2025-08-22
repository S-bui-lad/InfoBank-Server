import fetch from "node-fetch";
import type { GeminiResponse, FrenchBankingInfo } from "../interface/gemini/geminiRespone";

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";

// Gọi Gemini JSON-mode để trích xuất thông tin ngân hàng từ PDF tiếng Pháp
export async function callGeminiJSON(model: string, text: string, apiKey: string) {
  const prompt = `
Vous êtes un système d'extraction d'informations bancaires.  
Veuillez extraire les informations suivantes d'un document PDF bancaire français et retourner UNIQUEMENT un JSON avec les clés suivantes :

- cardholder_name (nom du titulaire de la carte)  
- iban (IBAN français : la chaîne commençant par "FR", vous pouvez conserver ou enlever les espaces)  
- account_number (numéro de compte)  
- bic_swift (code BIC/SWIFT de la banque)  
- bank_name (nom de la banque)

Règles :
- Si une information n'est pas disponible, utilisez une chaîne vide.
- Ne retournez AUCUNE explication, AUCUN texte supplémentaire, UNIQUEMENT le JSON.
- Si plusieurs IBAN sont détectés, choisissez celui qui commence par "FR" et qui correspond au format IBAN (caractères alphanumériques, éventuellement séparés par des espaces).
- N’inventez aucune valeur.

Document :  
"""${text.slice(0, 8000)}"""

JSON :
`.trim();

  const url = `${GEMINI_BASE}/models/${model}:generateContent`;

  const sendRequest = async (maxOutputTokens: number) => {
    const body = {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.0,
        maxOutputTokens,
        responseMimeType: "application/json",
        responseSchema: {
          type: "object",
          properties: {
            cardholder_name: { type: "string" },
            iban: { type: "string" },
            account_number: { type: "string" },
            bic_swift: { type: "string" },
            bank_name: { type: "string" }
          }
        }
      }
    } as any;

    console.log(`Calling Gemini API with model: ${model}`);
    console.log(`Text length: ${text.length}, truncated to: ${text.slice(0, 100)}...`);

    const resp = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify(body)
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`Gemini error ${resp.status}: ${errText}`);
    }

    const data = (await resp.json()) as GeminiResponse & { candidates?: any[] };
    console.log("Raw Gemini response:", JSON.stringify(data, null, 2));
    return data;
  };

  const data = await sendRequest(2048);

  // Cải thiện logic extract JSON từ response
  let parsed: any = null;
  
  try {
    const firstCandidate = data?.candidates?.[0];
    const parts = firstCandidate?.content?.parts;
    // JSON mode
    if (parts?.[0]?.json) {
      parsed = parts[0].json;
      console.log("Found JSON in parts[0].json:", parsed);
    }
    // Text fallback
    else if (parts?.[0]?.text) {
      const textResponse = parts[0].text as string;
      console.log("Found text response:", textResponse);
      const jsonMatch = textResponse.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0]);
        console.log("Parsed JSON from text:", parsed);
      } else {
        throw new Error("No JSON object found in text response");
      }
    }
    // Không có content → nếu do MAX_TOKENS thì thử retry với nhiều token hơn
    else if (firstCandidate?.finishReason === "MAX_TOKENS") {
      console.warn("No content and finishReason=MAX_TOKENS. Retrying with larger maxOutputTokens...");
      const retryData = await sendRequest(4096);
      const retryParts = retryData?.candidates?.[0]?.content?.parts;
      if (retryParts?.[0]?.json) {
        parsed = retryParts[0].json;
      } else if (retryParts?.[0]?.text) {
        const textResponse = retryParts[0].text as string;
        const jsonMatch = textResponse.match(/\{[\s\S]*\}/);
        if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
      }

      if (!parsed) {
        throw new Error("Retry still returned no JSON content");
      }
    } else {
      throw new Error("No valid response content found");
    }
  } catch (parseError) {
    console.error("Error parsing response:", parseError);
    console.error("Raw response data:", data);
    throw new Error(`Failed to parse Gemini response: ${parseError}`);
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error("Invalid parsed response format");
  }

  const fields = ["cardholder_name", "iban", "account_number", "bic_swift", "bank_name"];
  const output: Record<string, string> = {};
  let hit = 0;
  
  for (const k of fields) {
    const v = (parsed?.[k] ?? "").toString().trim();
    if (v) hit++;
    output[k] = v;
  }
  
  console.log("Extracted fields:", JSON.stringify(output, null, 2));
  console.log("Fields found:", hit);
  
  const _confidence = Math.min(1, hit / 3); // Cần ít nhất 3 trường để có độ tin cậy
  
  // Tạo result object sạch sẽ
  const result: FrenchBankingInfo = {
    cardholder_name: output.cardholder_name,
    iban: output.iban,
    account_number: output.account_number,
    bic_swift: output.bic_swift,
    bank_name: output.bank_name,
    _confidence,
    _source: "gemini"
  };
  
  console.log("Final result:", JSON.stringify(result, null, 2));
  return result;
}
