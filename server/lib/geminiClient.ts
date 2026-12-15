import { GoogleGenAI } from '@google/genai';

let cachedClient: GoogleGenAI | null = null;

export class GeminiServiceError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiServiceError(
      'GEMINI_API_KEY is not configured on the server. Set a valid key in Settings > Secrets.',
      503,
      'GEMINI_API_KEY_MISSING'
    );
  }

  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  return cachedClient;
}

function parseErrorStatus(err: unknown): number | undefined {
  if (typeof err === 'object' && err !== null) {
    const record = err as Record<string, unknown>;
    if (typeof record.status === 'number') return record.status;
    if (typeof record.code === 'number') return record.code;
    if (typeof record.message === 'string') {
      if (record.message.includes('429') || record.message.includes('RESOURCE_EXHAUSTED')) return 429;
      if (record.message.includes('403') || record.message.includes('PERMISSION_DENIED')) return 403;
      if (record.message.includes('400') || record.message.includes('API_KEY_INVALID')) return 400;
      if (record.message.includes('503') || record.message.includes('UNAVAILABLE')) return 503;
    }
  }
  return undefined;
}

export async function withGeminiRetry<T>(
  operationName: string,
  fn: () => Promise<T>,
  maxAttempts = 3
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const status = parseErrorStatus(err);

      if (status === 400 || status === 401 || status === 403) {
        throw new GeminiServiceError(
          `Gemini authentication/permission error during ${operationName}. Verify GEMINI_API_KEY in Settings > Secrets.`,
          status === 400 ? 400 : 403,
          'GEMINI_AUTH_ERROR'
        );
      }

      const isRetryable = status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
      if (!isRetryable || attempt === maxAttempts) {
        if (status === 429) {
          throw new GeminiServiceError(
            `Gemini API rate limit reached during ${operationName}. Please retry shortly.`,
            429,
            'GEMINI_RATE_LIMITED'
          );
        }
        const msg = err instanceof Error ? err.message : String(err);
        throw new GeminiServiceError(
          `Gemini request failed during ${operationName}: ${msg}`,
          status && status >= 400 ? status : 502,
          'GEMINI_UPSTREAM_ERROR'
        );
      }

      const backoffMs = 500 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 250);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }

  throw lastError;
}
