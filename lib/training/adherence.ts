import type { ReviewData } from '@/services/trainingReview';
import type { Trial } from './trial';

export function adherence(trial: Trial, sessions: ReviewData['sessions']) {
  const accepted = Object.entries(trial.applied);
  let completed = 0,
    changed = 0,
    unknown = 0;
  for (const [week, id] of accepted) {
    const target = trial.targets?.[week];
    const session = sessions.find((s) => s.id === id);
    if (!target || !session) {
      unknown++;
      continue;
    }
    const block = session.exercise_blocks.find((b) => b.id === target.block);
    if (!block || session.is_deload) {
      changed++;
      continue;
    }
    const actual = block.set_logs.filter((s) => !s.is_warmup && s.set_type !== 'warmup').length;
    if (actual === target.sets && block.target_sets === target.sets) completed++;
    else changed++;
  }
  return { accepted: accepted.length, completed, changed, unknown };
}
