import { z } from "zod";

export const ExtractRequestSchema = z.object({
  text: z.string().min(10, "text quá ngắn"),
  model: z.string().default("gemini-2.5-flash")
});

export type ExtractRequest = z.infer<typeof ExtractRequestSchema>;

export const ExtractResponseSchema = z.object({
  cardholder_name: z.string().optional(),
  iban: z.string().optional(),
  account_number: z.string().optional(),
  bic_swift: z.string().optional(),
  bank_name: z.string().optional(),
  _confidence: z.number().optional(),
  _source: z.literal("gemini").default("gemini")
});
export type ExtractResponse = z.infer<typeof ExtractResponseSchema>;
