/**
 * One place the AI coach, plan review and motion-coach phrasing call Claude.
 * Server-only (ANTHROPIC_API_KEY, same key as nutrition / label / photo AI).
 *
 * Claude Opus 5.5: thinking is always on (adaptive), so `max_tokens` must
 * leave room for it, and `temperature` is not accepted. Depth is set with
 * `effort` per call site. Refusals fall back server-side to another model
 * (`fallbacks: "default"`); a refusal that survives the fallback is reported
 * as `refused` so callers can show their usual "unavailable" path.
 */

import Anthropic from '@anthropic-ai/sdk';

export const COACH_MODEL = 'claude-opus-5-5';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export class AiNotConfiguredError extends Error {
  constructor() {
    super('ANTHROPIC_API_KEY is not set');
    this.name = 'AiNotConfiguredError';
  }
}

export function isClaudeConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export interface ClaudeTextRequest {
  system: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  /** Room for adaptive thinking plus the visible reply. */
  maxTokens: number;
  effort: 'low' | 'medium' | 'high';
  /** Client timeout in ms; omit for the SDK default. */
  timeoutMs?: number;
  /** SDK retries (default 2). Latency-bound callers pass 0. */
  maxRetries?: number;
}

export interface ClaudeTextResult {
  text: string;
  /** The whole fallback chain declined: treat as unavailable. */
  refused: boolean;
}

export async function claudeText(req: ClaudeTextRequest): Promise<ClaudeTextResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new AiNotConfiguredError();

  const client = new Anthropic({
    apiKey,
    ...(req.timeoutMs !== undefined ? { timeout: req.timeoutMs } : {}),
    ...(req.maxRetries !== undefined ? { maxRetries: req.maxRetries } : {}),
  });

  // `fallbacks` postdates the installed SDK's types; the field is sent as-is.
  const params = {
    model: COACH_MODEL,
    max_tokens: req.maxTokens,
    betas: [FALLBACK_BETA],
    fallbacks: 'default',
    output_config: { effort: req.effort },
    system: req.system,
    messages: req.messages,
  } as unknown as Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;

  const response = await client.beta.messages.create(params);

  if ((response.stop_reason as string) === 'refusal') {
    return { text: '', refused: true };
  }
  // Thinking (and any fallback marker) blocks carry no reply text.
  const text = response.content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('')
    .trim();
  return { text, refused: false };
}
