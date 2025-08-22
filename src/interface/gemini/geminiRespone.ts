export interface GeminiResponse {
  candidates?: {
    content?: {
      parts?: { text?: string; json?: any }[];
    };
  }[];
}

export interface FrenchBankingInfo {
  cardholder_name: string;
  iban: string;
  account_number: string;
  bic_swift: string;
  bank_name: string;
  _confidence: number;
  _source: string;
  _textHash?: string; // Optional field for debugging
}
    