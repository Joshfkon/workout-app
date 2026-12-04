const mockCreate = jest.fn();
const mockAnthropic = jest.fn((..._args: unknown[]) => ({ beta: { messages: { create: mockCreate } } }));
jest.mock('@anthropic-ai/sdk', () => ({
  __esModule: true,
  default: function Anthropic(...args: unknown[]) {
    return mockAnthropic(...args);
  },
}));

import { AiNotConfiguredError, claudeText, COACH_MODEL } from '@/lib/ai/claude';

describe('claudeText', () => {
  const env = process.env;
  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...env, ANTHROPIC_API_KEY: 'k' };
  });
  afterEach(() => {
    process.env = env;
  });

  const req = {
    system: 'sys',
    messages: [{ role: 'user' as const, content: 'hi' }],
    maxTokens: 1000,
    effort: 'low' as const,
  };

  it('returns only the text blocks, skipping thinking', async () => {
    mockCreate.mockResolvedValue({
      stop_reason: 'end_turn',
      content: [
        { type: 'thinking', thinking: '', signature: 's' },
        { type: 'text', text: 'Hello ' },
        { type: 'text', text: 'there.' },
      ],
    });
    await expect(claudeText(req)).resolves.toEqual({ text: 'Hello there.', refused: false });
  });

  it('sends Opus 5.5 with effort, refusal fallbacks and no temperature', async () => {
    mockCreate.mockResolvedValue({ stop_reason: 'end_turn', content: [] });
    await claudeText({ ...req, timeoutMs: 5000, maxRetries: 0 });
    const params = mockCreate.mock.calls[0][0];
    expect(params).toMatchObject({
      model: COACH_MODEL,
      max_tokens: 1000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      system: 'sys',
    });
    expect(params).not.toHaveProperty('temperature');
    expect(params).not.toHaveProperty('thinking');
    expect(mockAnthropic).toHaveBeenCalledWith({ apiKey: 'k', timeout: 5000, maxRetries: 0 });
  });

  it('reports a refusal that survived the fallback', async () => {
    mockCreate.mockResolvedValue({ stop_reason: 'refusal', content: [{ type: 'text', text: 'partial' }] });
    await expect(claudeText(req)).resolves.toEqual({ text: '', refused: true });
  });

  it('throws when no key is configured, without creating a client', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    await expect(claudeText(req)).rejects.toBeInstanceOf(AiNotConfiguredError);
    expect(mockAnthropic).not.toHaveBeenCalled();
  });
});
