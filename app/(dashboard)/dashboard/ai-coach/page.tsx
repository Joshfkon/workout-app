'use client';
import { useAuthUser } from '@/hooks/useAuthUser';
import { HealthSources } from '@/components/learn/HealthSources';

import { useState, useEffect, useRef } from 'react';
import { Button, Card, CardContent, PageHeader } from '@/components/ui';
import { sendCoachingMessage, getCoachingConversations, getCoachingContext } from '@/lib/actions/coaching';
import type { CoachingMessage, CoachingContext } from '@/types/coaching';
import { useSubscription } from '@/hooks/useSubscription';
import { UpgradePrompt } from '@/components/subscription';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useAiConsentGate } from '@/components/ai/AiConsentGate';

export default function AICoachPage() {
  useDocumentTitle('AI Coach');
  
  const { tier, canAccess } = useSubscription();
  const [messages, setMessages] = useState<CoachingMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [context, setContext] = useState<CoachingContext | null>(null);
  const [showContext, setShowContext] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const ensureAiConsent = useAiConsentGate();

  // Check if user has access to AI coaching feature
  const hasAccess = canAccess('ai-coaching');

  // Keep private review data out of URLs. The normal send and consent flow
  // remains in control, and opening this page never submits the draft.
  const { user } = useAuthUser();
  useEffect(() => {
    if (!user || !hasAccess || !new URLSearchParams(location.search).has('review')) return;
    const key = 'review-draft.' + user.id;
    try {
      const draft = JSON.parse(sessionStorage.getItem(key) ?? 'null');
      sessionStorage.removeItem(key);
      if (draft?.at > Date.now() - 600000 && typeof draft.text === 'string') setInput(value => value || draft.text);
    } catch { /* Empty draft when storage isn't available. */ }
  }, [user, hasAccess]);

  // Load coaching context on mount
  useEffect(() => {
    if (hasAccess) {
      loadContext();
    }
  }, [hasAccess]);

  const loadContext = async () => {
    try {
      const ctx = await getCoachingContext();
      setContext(ctx);
    } catch (error) {
      console.error('Failed to load coaching context:', error);
    }
  };

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSendMessage = async () => {
    if (!input.trim() || isLoading) return;

    // First AI use asks for consent; on "Don't allow" nothing is sent and the
    // typed message stays in the box.
    setIsLoading(true);
    const allowed = await ensureAiConsent();
    if (!allowed) {
      setIsLoading(false);
      return;
    }

    const userMessage: CoachingMessage = {
      role: 'user',
      content: input,
      timestamp: new Date().toISOString(),
    };

    // Add user message to UI immediately
    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);

    try {
      // Send message to AI coach
      const response = await sendCoachingMessage(input, conversationId);

      // Add AI response to messages
      const assistantMessage: CoachingMessage = {
        role: 'assistant',
        content: response.message,
        timestamp: response.timestamp,
      };

      setMessages((prev) => [...prev, assistantMessage]);
      setConversationId(response.conversationId);
    } catch (error: any) {
      console.error('Failed to send message:', error);

      // Show error message with more details
      const errorText = error?.message || 'Unknown error occurred';
      const errorMessage: CoachingMessage = {
        role: 'assistant',
        content: `Sorry, I encountered an error: ${errorText}. Please try again or contact support if the issue persists.`,
        timestamp: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const startNewConversation = () => {
    setMessages([]);
    setConversationId(undefined);
  };

  if (!hasAccess) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">
        <PageHeader
          title="AI coach"
          subtitle="Get personalized training advice based on your actual data"
        />

        <UpgradePrompt
          feature="ai-coaching"
          description="Get personalized training advice from an AI coach that analyzes your actual workout data, body composition, and training phase."
          requiredTier="elite"
        />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 space-y-6">
      {/* Header */}
      <PageHeader
        title="AI coach"
        subtitle="Ask me anything about your training, nutrition, or progress"
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowContext(!showContext)}
            >
              {showContext ? 'Hide' : 'Show'} Context
            </Button>
            {messages.length > 0 && (
              <Button variant="outline" size="sm" onClick={startNewConversation}>
                New chat
              </Button>
            )}
          </>
        }
      />

      <HealthSources topics={['training','nutrition','recovery','body','pressure']} />
      {/* Context Panel */}
      {showContext && context && (
        <Card>
          <CardContent className="p-4">
            <h3 className="text-subhead font-semibold text-ink mb-2">Your data context</h3>
            <div className="text-caption text-ink-2 space-y-1">
              <p>
                <strong>User:</strong> {context.user.name} ({context.user.age}yo,{' '}
                {context.user.sex}, {context.user.height}cm, {context.user.trainingAge}y training age)
              </p>
              {context.phase && (
                <p>
                  <strong>Phase:</strong> {context.phase.type} - Week {context.phase.weekNumber}{' '}
                  ({context.phase.startWeight}kg → {context.phase.targetWeight}kg)
                </p>
              )}
              <p>
                <strong>Current stats:</strong> {context.currentStats.weight}kg
                {context.currentStats.weightTrend && ` (${context.currentStats.weightTrend})`}
                {context.currentStats.bodyFat && `, ${context.currentStats.bodyFat.toFixed(1)}% BF`}
              </p>
              {context.training.currentBlock && (
                <p>
                  <strong>Training:</strong> {context.training.currentBlock} - Week{' '}
                  {context.training.weekInBlock} ({context.training.daysPerWeek} days/week)
                </p>
              )}
              <p>
                <strong>Recent lifts:</strong> {context.training.recentLifts.length} tracked
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Messages Container */}
      <div className="min-h-[200px] sm:min-h-[400px] max-h-[calc(100dvh-28rem)] overflow-y-auto space-y-4">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center space-y-3 py-8 sm:py-12">
            <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-full bg-action/10 flex items-center justify-center">
              <svg
                className="w-6 h-6 sm:w-8 sm:h-8 text-action"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
                />
              </svg>
            </div>

            <div>
              <h3 className="text-headline sm:text-headline font-semibold text-ink mb-1 sm:mb-2">
                Welcome to your AI coach
              </h3>
              <p className="text-subhead sm:text-body text-ink-2 max-w-md px-4">
                I have access to your training data, body composition, and current program.
                Ask me anything about your progress, form, programming, or recovery.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3 max-w-2xl mt-4 sm:mt-6 w-full px-4">
              <button
                onClick={() => setInput("How's my progress looking?")}
                className="p-3 sm:p-4 bg-fill hover:bg-sep border border-sep rounded-lg text-left transition-colors"
              >
                <p className="text-subhead font-medium text-ink">How&apos;s my progress?</p>
                <p className="text-caption text-ink-2 mt-0.5 sm:mt-1">
                  Get a summary of your recent performance
                </p>
              </button>

              <button
                onClick={() =>
                  setInput('Should I deload this week or keep pushing?')
                }
                className="p-3 sm:p-4 bg-fill hover:bg-sep border border-sep rounded-lg text-left transition-colors"
              >
                <p className="text-subhead font-medium text-ink">Deload or push?</p>
                <p className="text-caption text-ink-2 mt-0.5 sm:mt-1">
                  Get advice on when to take a deload week
                </p>
              </button>

              <button
                onClick={() => setInput('What exercises should I focus on for hypertrophy?')}
                className="p-3 sm:p-4 bg-fill hover:bg-sep border border-sep rounded-lg text-left transition-colors"
              >
                <p className="text-subhead font-medium text-ink">Exercise selection</p>
                <p className="text-caption text-ink-2 mt-0.5 sm:mt-1">
                  Get recommendations on exercise choices
                </p>
              </button>

              <button
                onClick={() =>
                  setInput('How should I adjust my training for my current phase?')
                }
                className="p-3 sm:p-4 bg-fill hover:bg-sep border border-sep rounded-lg text-left transition-colors"
              >
                <p className="text-subhead font-medium text-ink">Phase adjustments</p>
                <p className="text-caption text-ink-2 mt-0.5 sm:mt-1">
                  Optimize training for cut/bulk/maintenance
                </p>
              </button>
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[80%] rounded-lg p-4 ${
                    msg.role === 'user'
                      ? 'bg-action text-on-action'
                      : 'bg-fill text-ink border border-sep'
                  }`}
                >
                  <div className="prose prose-sm prose-invert max-w-none">
                    {msg.content.split('\n').map((line, i) => (
                      <p key={i} className="mb-2 last:mb-0">
                        {line}
                      </p>
                    ))}
                  </div>
                  <div className="text-caption opacity-70 mt-2">
                    {new Date(msg.timestamp).toLocaleTimeString()}
                  </div>
                </div>
              </div>
            ))}

            {isLoading && (
              <div className="flex justify-start">
                <div className="max-w-[80%] rounded-lg p-4 bg-fill border border-sep">
                  <div className="flex items-center space-x-2">
                    <div className="w-2 h-2 bg-action rounded-full animate-bounce" />
                    <div
                      className="w-2 h-2 bg-action rounded-full animate-bounce"
                      style={{ animationDelay: '0.2s' }}
                    />
                    <div
                      className="w-2 h-2 bg-action rounded-full animate-bounce"
                      style={{ animationDelay: '0.4s' }}
                    />
                  </div>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Input Area */}
      <Card>
        <CardContent className="p-3 sm:p-4">
          <div className="flex gap-2">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyPress={handleKeyPress}
              placeholder="Ask me anything about your training..."
              className="flex-1 bg-card text-ink rounded-lg p-2.5 sm:p-3 resize-none focus:outline-none focus:ring-2 focus:ring-action text-subhead sm:text-body shadow-card"
              rows={2}
              disabled={isLoading}
            />
            <Button
              onClick={handleSendMessage}
              disabled={!input.trim() || isLoading}
              className="self-end"
            >
              Send
            </Button>
          </div>
          {/* Keyboard hint is desktop-only copy (P2-8) */}
          <p className="hidden sm:block text-caption text-ink-2 mt-2">
            Press Enter to send, Shift+Enter for new line
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
