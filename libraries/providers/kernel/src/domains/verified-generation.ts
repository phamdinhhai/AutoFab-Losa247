
export interface GenerationReceipt {
  requestId: string | null;
  model: string | null;
  costUsd: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface VerifiedTextRequest {
  model: string;
  system: string;
  input: string;
  maxOutputTokens: number;
}

export interface VerifiedTextQuote {
  model: string;
  provider: string;
  maxOutputTokens: number;
  inputBound: number;
  maxUsd: number;
  maxPrice: { prompt: number; completion: number; request: number };
}

export interface VerifiedTextGeneration {
  readGenerationReceipt(requestId: string, credentials: Record<string, string>): Promise<GenerationReceipt>;
  verifySpendLimit(quoteUsd: number, credentials: Record<string, string>): Promise<void>;
  quoteText(request: VerifiedTextRequest, credentials: Record<string, string>): Promise<VerifiedTextQuote>;
  executeText(
    request: VerifiedTextRequest, quote: VerifiedTextQuote, credentials: Record<string, string>,
  ): Promise<{ receipt: GenerationReceipt; text: string | null }>;
}

export interface VerifiedImageRequest {
  model: string;
  prompt: string;
  aspectRatio: string;
  resolution: string;
  format: 'png' | 'jpeg' | 'webp';
}

export interface VerifiedImageQuote {
  model: string;
  provider: string;
  aspectRatio: string;
  resolution: string;
  format: VerifiedImageRequest['format'];
  maxUsd: number;
}

export interface VerifiedImageGeneration {
  quoteTextToImage(request: VerifiedImageRequest, credentials: Record<string, string>): Promise<VerifiedImageQuote>;
  executeTextToImage(
    request: VerifiedImageRequest, quote: VerifiedImageQuote, credentials: Record<string, string>,
  ): Promise<{ receipt: GenerationReceipt; bytes: Buffer | null }>;
}
