# Hypertrophy algorithm review

Reviewed the load recommendations, effort logging, volume accounting, fatigue signals and scheduled workout path beginning at `3966809d`. This is a code and simulation review. It does not include personal workout history or a trial measuring muscle growth.

## What to do during a training block

1. **Keep a few lifts comparable.** Pick one or two anchors for each priority muscle. Track weight and reps at the same gym, exercise setup, range of motion, rest and approximate reps in reserve (RIR). Tap the effort rating even when it matches the suggested number. A rising estimated one-rep max alone does not measure hypertrophy.
2. **Keep productive volume steady.** If reps or load are improving at similar effort and you recover before the next session, stay there. The [ACSM overview](https://pubmed.ncbi.nlm.nih.gov/41843416/) found greater average gains with higher weekly volume, roughly ten or more sets per muscle. This is a reference point, not a requirement for each muscle. [Pelland and colleagues](https://pubmed.ncbi.nlm.nih.gov/41343037/) found diminishing returns and support for counting indirect work fractionally.
3. **Change one thing at a time.** As a practical experiment, if comparable lifts have stalled for several weeks and recovery is good, add one weekly set for one priority muscle. Recheck performance and recovery over the next few weeks. If performance falls across sessions, check rest, sleep, food intake and exercise setup before adding work. A lighter week may help when fatigue persists.
4. **Make effort repeatable.** A starting range of roughly 1–3 RIR on most working sets is a coaching choice. [Research on proximity to failure](https://pubmed.ncbi.nlm.nih.gov/38970765/) favors getting closer on average, with uncertainty about the exact best distance. Avoid chasing a perfect effort score. [Rest interval evidence](https://pubmed.ncbi.nlm.nih.gov/39205815/) supports allowing enough rest to preserve the next set's performance.
5. **Check nutrition across weeks.** Compare logged intake, weight trends and gym performance. For healthy adults doing resistance training, [Morton and colleagues](https://pubmed.ncbi.nlm.nih.gov/28698222/) found little additional average benefit above about 1.6 g protein/kg/day. This population estimate does not establish an individual requirement. Avoid increasing calories based on a single weigh-in or estimated workout burn.

## Changes in this branch

| Problem | Change | Remaining limitation |
| --- | --- | --- |
| The default effort value looked like a lifter rating. | New untouched effort presets carry a target marker. The rating check, effective volume and velocity calibration can distinguish that marker. Raw work still counts. | Old logs cannot be reliably reclassified. Some load formulas still use stored RPE as an estimate. |
| Ten newer sessions away could hide local equipment history. | The live history path and scheduled sessions select the gym before cutting to ten signal blocks. Borrowed history gets a softer anchor, no local PR and no scheduled-session bump from the other gym. | Queries fetch at most 15 blocks per lift. A longer trip can still leave the local history outside that fetch. Global exercises share history by design. |
| A planned reduction in RIR could look like fatigue. | Compare the gap between logged and prescribed RIR on matching lifts and locations. Require two normal working sets per matching lift per week and skip deloads. | Unmatched weeks give no drift signal. A drift alert warrants checking performance, load and rest. |
| A secondary muscle could be counted inconsistently across screens. | Adaptive totals now reuse the shared group credit function, including its cap on overlapping muscle heads. | Indirect credit and the effective set weights are approximations. |

## What to validate next

- **Load stability.** The default simulation covered 407 sessions and 2,398 logged sets in 35 runs. It reported no invariant or contract failures. It flagged 106 large load changes, 32 upward ratchets under flat performance and 14 oscillations. These are advisory flags, can overlap and include downward changes. Review by equipment increment, exercise, week and deload before tightening load limits. Compare changes on the same seeds. Track how often the lifter overrides a suggestion, misses the rep range or hits an unexpected failure.
- **Long-term personalization.** In `src/lib/training/adaptive-volume.ts`, the mesocycle analysis uses effort as a proxy and has placeholder progression metrics. I found no active application callers of that profile-update path. Keep it separate from the live weekly adjustments until there are comparable performance observations. The live hook also uses a fixed form score of 0.8, so a form-based fatigue warning cannot reflect actual form changes.
- **Interpreting effective volume.** In `services/effectiveVolume.ts`, reported 0–2 RIR gets full credit, 3 gets 0.6 and 4+ gets 0.25. These values cannot quantify how much growth a set caused. Read them alongside raw sets and the number of unrated sets.
- **Data integrity.** The separate December review still has open issues involving queued deletes, imports, nutrition deletion and CSV round trips. Resolve those before trusting a large history migration or using imported records to evaluate the recommendations.
