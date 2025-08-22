import { Router } from "express";
import multer from "multer";
import { createRequire } from "module";
import { ExtractRequestSchema } from "../lib/validators.js";
import { callGeminiJSON } from "../lib/gemini.js";

export const geminiRouter = Router();
const upload = multer({ storage: multer.memoryStorage() });

async function extractPdfTextWithPdfJs(buffer: Buffer): Promise<string> {
  const pdfModulePath = 'pdfjs-dist' + '/legacy/build/pdf.mjs';
  const pdfjs: any = await import(pdfModulePath as string);
  // Configure standard font URL for Node environment
  try {
    const require = createRequire(import.meta.url);
    const standardFontPath = require.resolve('pdfjs-dist/standard_fonts/');
    if (pdfjs.GlobalWorkerOptions) {
      pdfjs.GlobalWorkerOptions.standardFontDataUrl = standardFontPath;
    }
  } catch (_) {}
  const uint8 = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const loadingTask = pdfjs.getDocument({ data: uint8 });
  const doc = await loadingTask.promise;
  let text = "";
  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    const content = await page.getTextContent();
    const pageText = content.items.map((it: any) => (it.str ?? "")).join(" ");
    text += pageText + "\n";
  }
  return text;
}

geminiRouter.post("/extract", async (req, res) => {
  try {
    console.log("Request body:", req.body); // Debug log
    
    const parsed = ExtractRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      console.log("Validation error:", parsed.error.flatten()); // Debug log
      return res.status(400).json({ 
        error: "Validation failed", 
        details: parsed.error.flatten(),
        received: req.body 
      });
    }

    let { text, model } = parsed.data;
    
    // Force sử dụng model mới nếu không có model hoặc model cũ
    if (!model || model === "gemini-1.5-flash") {
      model = "gemini-2.5-flash";
      console.log(`Model updated from ${parsed.data.model} to ${model}`);
    }
    
    console.log(`Using model: ${model}`);
    console.log(`Text hash: ${Buffer.from(text).toString('hex').slice(0, 16)}...`);
    
    const key = process.env.GEMINI_API_KEY;
    if (!key) return res.status(500).json({ error: "Missing GEMINI_API_KEY" });

    const result = await callGeminiJSON(model, text, key);
    
    // Thêm text hash vào response để debug
    result._textHash = Buffer.from(text).toString('hex').slice(0, 16);
    
    return res.json(result);
  } catch (e: any) {
    console.error("Server error:", e); // Debug log
    return res.status(500).json({ error: e?.message ?? "server_error" });
  }
});

// Upload PDF và trích xuất thông tin bằng Gemini
geminiRouter.post("/extract-pdf", upload.single("file"), async (req, res) => {
  try {
    const file = (req as any).file as { mimetype: string; buffer: Buffer; originalname?: string } | undefined;
    if (!file) {
      console.warn("/extract-pdf 400: missing file field 'file'");
      return res.status(400).json({ error: "Missing PDF file in 'file' field" });
    }

    const looksLikePdf = file.mimetype === "application/pdf"
      || file.mimetype === "application/octet-stream"
      || /pdf/i.test(file.mimetype)
      || (file.originalname && /\.pdf$/i.test(file.originalname));
    if (!looksLikePdf) {
      console.warn("/extract-pdf 400: invalid mimetype", { mimetype: file.mimetype, name: file.originalname });
      return res.status(400).json({ 
        error: "Invalid file type. Expecting PDF",
        details: { mimetype: file.mimetype, filename: file.originalname ?? null }
      });
    }

    const buffer = file.buffer;
    const extractedText = (await extractPdfTextWithPdfJs(buffer)).trim();
    if (!extractedText || extractedText.length < 10) {
      console.warn("/extract-pdf 400: no readable text", { bytes: buffer?.byteLength ?? 0, name: file.originalname });
      return res.status(400).json({ 
        error: "PDF has no readable text",
        details: { filename: file.originalname ?? null, size: buffer?.byteLength ?? 0 }
      });
    }

    let model = (req.body?.model as string) || "gemini-2.5-flash";
    if (!model || model === "gemini-1.5-flash") {
      model = "gemini-2.5-flash";
    }

    const key = process.env.GEMINI_API_KEY;
    if (!key) return res.status(500).json({ error: "Missing GEMINI_API_KEY" });

    const result = await callGeminiJSON(model, extractedText, key);
    result._textHash = Buffer.from(extractedText).toString("hex").slice(0, 16);

    return res.json(result);
  } catch (e: any) {
    console.error("/extract-pdf error:", e);
    return res.status(500).json({ error: e?.message ?? "server_error" });
  }
});
