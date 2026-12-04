'use server';

/**
 * Optional LLM phrasing of motion coach feedback (off unless
 * NEXT_PUBLIC_MOTION_COACH_LLM === 'true'). Sends only the structured
 * findings payload; the reply is validated (lib/motion/coachPhrasing) and
 * any failure returns { ok: false } so the client keeps the template.
 */

import { claudeText, isClaudeConfigured } from '@/lib/ai/claude';
import { createClient } from '@/lib/supabase/server';
import { hasAiDataSharingConsent } from '@/lib/ai/consent';
import { authorizeAiRequest } from '@/lib/ai/access';
import {
  COACH_PHRASING_SYSTEM_PROMPT,
  validateCoachPhrasing,
  type CoachPhrasedText,
  type CoachPhrasingPayload,
} from '@/lib/motion/coachPhrasing';

const COACH_TIMEOUT_MS = 2_800;
const MAX_PAYLOAD_CHARS = 4_000;

export async function phraseCoachFeedback(
  payload: CoachPhrasingPayload
): Promise<{ ok: true; text: CoachPhrasedText } | { ok: false }> {
  try {
    if (process.env.NEXT_PUBLIC_MOTION_COACH_LLM !== 'true') return { ok: false };
    const body = JSON.stringify(payload);
    if (body.length > MAX_PAYLOAD_CHARS) return { ok: false };

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false };
    if (!(await hasAiDataSharingConsent(user.id))) return { ok: false };

    if (!isClaudeConfigured()) return { ok: false };

    if (!(await authorizeAiRequest(supabase, user.id, 'motion_coach')).ok) return { ok: false };

    const reply = await claudeText({
      system: COACH_PHRASING_SYSTEM_PROMPT,
      messages: [{ role: 'user', content: body }],
      maxTokens: 1500,
      effort: 'low',
      timeoutMs: COACH_TIMEOUT_MS,
      maxRetries: 0,
    });
    if (reply.refused) return { ok: false };
    const text = validateCoachPhrasing(reply.text, payload);
    return text ? { ok: true, text } : { ok: false };
  } catch {
    return { ok: false };
  }
}
