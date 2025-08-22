import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { geminiRouter } from "./routes/gemini.js";

const app = express();

// Bảo mật & CORS
const allowed = (process.env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
app.use(helmet());
app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);                 // cho phép cURL/CLI
    if (allowed.includes(origin)) return cb(null, true);
    cb(new Error("Not allowed by CORS"));
  }
}));

app.use(express.json({ limit: "1mb" }));
app.use(rateLimit({ windowMs: 60_000, max: 60 }));      // 60 req/phút/IP

app.get("/health", (_, res) => res.json({ ok: true }));
app.use("/api/gemini", geminiRouter);

// Error handler (trả JSON gọn)
app.use((err: any, _req: any, res: any, _next: any) => {
  res.status(500).json({ error: err?.message ?? "internal_error" });
});

const port = Number(process.env.PORT || 8787);
app.listen(port, () => console.log(`Server listening on http://localhost:${port}`));
