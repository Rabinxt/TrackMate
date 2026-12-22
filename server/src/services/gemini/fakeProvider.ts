import {
  AiProviderError,
  type AiProvider,
  type AiTask,
  type StructuredRequest,
  type StructuredResponse,
} from './provider.js';

/** A scripted reply: model text, or an error to throw. */
export type FakeReply = { text: string; finishReason?: string } | { error: AiProviderError };

/**
 * Deterministic provider for tests and offline runs (AI_PROVIDER=fake).
 * Replies are queued per task and consumed in order; the last reply repeats once the queue is empty.
 */
export class FakeProvider implements AiProvider {
  readonly name = 'fake' as const;
  readonly calls: StructuredRequest[] = [];
  private readonly queues = new Map<AiTask, FakeReply[]>();

  constructor(replies: Partial<Record<AiTask, FakeReply[]>> = {}) {
    for (const [task, list] of Object.entries(replies)) this.queues.set(task as AiTask, [...list]);
  }

  enqueue(task: AiTask, ...replies: FakeReply[]): this {
    this.queues.set(task, [...(this.queues.get(task) ?? []), ...replies]);
    return this;
  }

  async generate(req: StructuredRequest): Promise<StructuredResponse> {
    this.calls.push(req);
    const queue = this.queues.get(req.task) ?? [];
    const reply = queue.length > 1 ? queue.shift() : queue[0];
    if (!reply)
      throw new AiProviderError('unavailable', `FakeProvider has no reply for "${req.task}"`);
    if ('error' in reply) throw reply.error;
    return {
      text: reply.text,
      finishReason: reply.finishReason ?? 'STOP',
      latencyMs: 1,
      model: `fake:${req.model}`,
      usage: { inputTokens: 10, outputTokens: 10, thinkingTokens: 0, totalTokens: 20 },
    };
  }
}
