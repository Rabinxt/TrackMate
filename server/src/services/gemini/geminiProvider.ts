import { GoogleGenAI, ThinkingLevel as SdkThinkingLevel } from '@google/genai';
import {
  AiProviderError,
  type AiErrorKind,
  type AiProvider,
  type StructuredRequest,
  type StructuredResponse,
  type ThinkingLevel,
} from './provider.js';

const THINKING: Record<ThinkingLevel, SdkThinkingLevel> = {
  low: SdkThinkingLevel.LOW,
  medium: SdkThinkingLevel.MEDIUM,
  high: SdkThinkingLevel.HIGH,
};

function classify(err: unknown): AiProviderError {
  if (err instanceof AiProviderError) return err;
  const e = err as { status?: number; name?: string; message?: string };
  const msg = String(e.message ?? err);
  if (e.name === 'AbortError' || /timed? ?out|aborted/i.test(msg)) {
    return new AiProviderError('timeout', 'The AI request timed out.');
  }
  const status = typeof e.status === 'number' ? e.status : undefined;
  let kind: AiErrorKind = 'unknown';
  if (status === 429) kind = /quota|exhausted|billing/i.test(msg) ? 'quota' : 'rate_limited';
  else if (status === 401 || status === 403) kind = 'auth';
  else if (status === 400) kind = 'bad_request';
  else if (status !== undefined && status >= 500) kind = 'unavailable';
  else if (/fetch failed|ECONN|ENOTFOUND|network/i.test(msg)) kind = 'unavailable';
  // Never include the raw provider message for auth errors (it can echo request details).
  return new AiProviderError(
    kind,
    kind === 'auth' ? 'AI provider rejected the API key.' : msg.slice(0, 300),
    status,
  );
}

export class GeminiProvider implements AiProvider {
  readonly name = 'gemini' as const;
  private readonly client: GoogleGenAI;

  constructor(apiKey: string) {
    this.client = new GoogleGenAI({ apiKey });
  }

  async generate(req: StructuredRequest): Promise<StructuredResponse> {
    const started = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), req.timeoutMs);
    try {
      const res = await this.client.models.generateContent({
        model: req.model,
        contents: req.input,
        config: {
          systemInstruction: req.system,
          responseMimeType: 'application/json',
          responseJsonSchema: req.jsonSchema,
          maxOutputTokens: req.maxOutputTokens,
          temperature: req.temperature,
          thinkingConfig: { thinkingLevel: THINKING[req.thinking] },
          abortSignal: controller.signal,
          httpOptions: { timeout: req.timeoutMs },
        },
      });
      const candidate = res.candidates?.[0];
      const finishReason = String(
        candidate?.finishReason ?? res.promptFeedback?.blockReason ?? 'UNKNOWN',
      );
      if (!candidate || res.promptFeedback?.blockReason) {
        throw new AiProviderError('blocked', `The AI declined to respond (${finishReason}).`);
      }
      const u = res.usageMetadata;
      return {
        text: res.text ?? '',
        finishReason,
        latencyMs: Math.round(performance.now() - started),
        model: res.modelVersion ?? req.model,
        usage: {
          inputTokens: u?.promptTokenCount ?? 0,
          outputTokens: u?.candidatesTokenCount ?? 0,
          thinkingTokens: u?.thoughtsTokenCount ?? 0,
          totalTokens: u?.totalTokenCount ?? 0,
        },
      };
    } catch (err) {
      throw classify(err);
    } finally {
      clearTimeout(timer);
    }
  }
}
