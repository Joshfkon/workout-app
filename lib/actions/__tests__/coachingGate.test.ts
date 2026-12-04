/**
 * sendCoachingMessage must enforce, server-side, the tier gate the AI Coach
 * page applies in the UI, plus a message-length cap, a history cap and the
 * daily quota — before any provider client is built.
 */
const mockGetUser = jest.fn();
const mockRpc = jest.fn();
const mockConversation = jest.fn();
jest.mock('@/lib/supabase/server', () => ({
  createClient: jest.fn(async () => ({
    auth: { getUser: mockGetUser },
    rpc: mockRpc,
    from: () => {
      const builder: Record<string, unknown> = {};
      builder.select = () => builder;
      builder.eq = () => builder;
      builder.single = async () => mockConversation();
      builder.update = () => ({ eq: async () => ({ error: null }) });
      builder.insert = () => builder;
      return builder;
    },
  })),
  createUntypedServerClient: jest.fn(),
}));
jest.mock('@/lib/ai/consent', () => ({
  AI_CONSENT_REQUIRED_MESSAGE: 'consent required',
  hasAiDataSharingConsent: jest.fn(async () => true),
}));
const mockGetSubscriptionData = jest.fn();
jest.mock('@/lib/subscription', () => ({
  ...jest.requireActual('@/lib/subscription'),
  getSubscriptionData: (...args: unknown[]) => mockGetSubscriptionData(...args),
}));
jest.mock('@/lib/data/coachingContext', () => ({ buildCoachingContext: jest.fn(async () => null) }));

const mockCreate = jest.fn();
const mockAnthropic = jest.fn(() => ({ beta: { messages: { create: mockCreate } } }));
jest.mock('@anthropic-ai/sdk', () => ({
  __esModule: true,
  default: function Anthropic(...args: unknown[]) {
    return mockAnthropic(...(args as []));
  },
}));

import { sendCoachingMessage } from '@/lib/actions/coaching';
import { AI_DAILY_LIMITS } from '@/lib/ai/rateLimit';

const subscription = (tier: string, status: string, isTrialing = false) => ({
  tier,
  status,
  isTrialing,
  trialEndsAt: null,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
});

describe('sendCoachingMessage gating', () => {
  const env = process.env;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...env, ANTHROPIC_API_KEY: 'key' };
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });
    mockGetSubscriptionData.mockResolvedValue(subscription('elite', 'active'));
    mockRpc.mockResolvedValue({ data: true, error: null });
    mockCreate.mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'reply' }] });
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    process.env = env;
    errorSpy.mockRestore();
  });

  it('refuses a user without ai-coaching access and never calls the provider', async () => {
    mockGetSubscriptionData.mockResolvedValue(subscription('pro', 'active'));
    await expect(sendCoachingMessage('hi')).rejects.toThrow(/Elite/);
    expect(mockGetSubscriptionData).toHaveBeenCalledWith('user-1');
    expect(mockAnthropic).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('rejects empty and over-long messages without spending quota', async () => {
    await expect(sendCoachingMessage('   ')).rejects.toThrow(/Type a message/);
    await expect(sendCoachingMessage('x'.repeat(4001))).rejects.toThrow(/under 4000 characters/);
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockAnthropic).not.toHaveBeenCalled();
  });

  it('refuses when the daily quota is used up', async () => {
    mockRpc.mockResolvedValue({ data: false, error: null });
    await expect(sendCoachingMessage('hi')).rejects.toThrow(/today's limit/);
    expect(mockRpc).toHaveBeenCalledWith('consume_ai_quota', {
      p_feature: 'coach_chat',
      p_daily_limit: AI_DAILY_LIMITS.coach_chat.paid,
    });
    expect(mockAnthropic).not.toHaveBeenCalled();
  });

  it('uses the lower trial cap during the free trial', async () => {
    mockGetSubscriptionData.mockResolvedValue(subscription('free', 'trialing', true));
    // Only the quota call matters here; what happens after it isn't mocked.
    await sendCoachingMessage('hi').catch(() => {});
    expect(mockRpc).toHaveBeenCalledWith('consume_ai_quota', {
      p_feature: 'coach_chat',
      p_daily_limit: AI_DAILY_LIMITS.coach_chat.trial,
    });
  });

  it('sends only the most recent history to the model', async () => {
    const history = Array.from({ length: 60 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `m${i}`,
      timestamp: 't',
    }));
    mockConversation.mockResolvedValue({ data: { id: 'c1', messages: history }, error: null });

    await sendCoachingMessage('latest', 'c1');

    const params = mockCreate.mock.calls[0][0];
    const sent = params.messages;
    // The 20 most recent turns (the new message is the last); the system
    // prompt travels separately.
    expect(typeof params.system).toBe('string');
    expect(sent).toHaveLength(20);
    expect(sent[sent.length - 1].content).toContain('latest');
    expect(sent[0].content).toBe('m41');
    expect(params.model).toBe('claude-opus-5-5');
    expect(params.temperature).toBeUndefined();
  });
});
