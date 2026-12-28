import { GoogleGenAI } from '@google/genai';

let cachedClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  attempts = 2,
  baseDelayMs = 350,
  signal?: AbortSignal
): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    if (signal?.aborted) {
      throw new Error('Operation timed out.');
    }
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number; code?: number })?.status;
      const msg = err instanceof Error ? err.message : String(err);
      const isRetryable =
        status === 429 ||
        status === 503 ||
        status === 502 ||
        status === 500 ||
        /rate limit|temporarily|ECONNRESET|ETIMEDOUT|overloaded/i.test(msg);

      if (!isRetryable || i === attempts - 1) {
        throw err;
      }

      const waitMs = baseDelayMs * Math.pow(2, i);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
  throw lastError;
}

export const PRIMARY_MODEL =
  process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';

export async function generateStructuredJson(params: {
  prompt: string;
  systemInstruction?: string;
  schema: Record<string, unknown>;
  model?: string;
  attempts?: number;
  signal?: AbortSignal;
}): Promise<string> {
  const ai = getGeminiClient();
  const model = params.model || PRIMARY_MODEL;
  const response = await withRetry(
    () =>
      ai.models.generateContent({
        model,
        contents: params.prompt,
        config: {
          systemInstruction: params.systemInstruction,
          responseMimeType: 'application/json',
          responseJsonSchema: params.schema,
          temperature: 0,
        },
      }),
    params.attempts ?? 2,
    300,
    params.signal
  );
  return response.text || '';
}
