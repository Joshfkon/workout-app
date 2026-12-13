/**
 * Suggestion-engine constants — single source of truth.
 *
 * Every tunable threshold / percentage used by the next-set & session-start
 * suggestion path lives here as a named export. Nothing in the engine, the set
 * roles, or the banner may hard-code a magic number: import it from this module.
 *
 * Historical dials that used to live module-private in `setRecommender.ts` were
 * moved here unchanged so the whole suggestion surface has one place to reason
 * about its numbers. See docs/next-set-recommender-design.md §4 for the
 * within-session dials; the role / anchor / override dials are documented inline.
 */

// ============================================================
// ENGINE VERSION
// ============================================================

/**
 * Version stamped on every suggestion record we persist, so a stored role /
 * suggestion can be traced back to the logic that produced it. Bump whenever
 * the prescription math or role semantics change in a way that would make old
 * records read differently.
 *
 *  v1 = pre-roles: session-start progression applied to every slot (the anchor
 *       bug — feeder sets graded as working sets).
 *  v2 = set roles + e1RM-anchored working prescription + ramp %-of-top +
 *       ±10% sanity clamp + honest rep-range banner.
 *  v3 = within-session hold math honors the LOGGED RIR: the maintain-branch rep
 *       prediction shifts by the effort-vs-target gap (11 @ 3 RIR vs a 2 RIR
 *       target → 11, not 10) instead of shaving fatigue alone, so identical
 *       inputs can produce different reps than a v2 record.
 *  v4 = session-to-session progression driven by the shared success predicate
 *       (sessionMetPrescription, design doc §10): top working set(s) at repMax
 *       earn the bump (was: EVERY working set with >= DEADBAND RIR spare); a
 *       bump reseeds reps at repMin; a not-met session seeds prevReps + 1
 *       (capped at repMax) instead of replaying last session; 2-session stalls
 *       hold and a 3rd consecutive miss sets the suggestDeload flag.
 *  v5 = set-position matching (Phase A, intra-session prescription): when the
 *       previous session is comparable (set count, exercise loads so far),
 *       set N's target is what set position N did LAST session plus the
 *       smallest meaningful progression — replacing the per-set re-derivation
 *       from a static session-start anchor that ignored accumulated fatigue.
 *       Anchor-path prescriptions are unchanged when position matching does
 *       not apply.
 *  v6 = Phase 0 hard invariants on every within-session prescription:
 *       INV-2 clamps any ask whose implied capacity (canonical capped
 *       Brzycki, at the asked effort) exceeds the session's best OBSERVED
 *       set (sessionCapacityClamped flag); INV-1 flags a prescription whose
 *       reps fall outside its own stated range (outsideRange) so the banner
 *       re-renders instead of silently contradicting itself.
 *  v7 = rep_total planner parity: the rep_total path re-derives every set
 *       from the sets observed this session (rep-space INV-1/INV-2 analogs,
 *       too-heavy load reduction, positional provenance) instead of
 *       re-serving the session-start plan verbatim; session-start bump
 *       targets derive from OBSERVED reps exchanged through the non-linear
 *       rep-cost model, never a reset to the range floor.
 *  v8 = rep_total spec alignment (2026-07-29, AM range/provenance work
 *       merged with the PM defect fixes): the bump gate prices the
 *       exercise's TRUE smallest increment (availableIncrementsKg honored,
 *       dumbbell default 2.5 lb); a deviating OR auto-reduced load re-prices
 *       the session target for every consumer (no remainder off a
 *       disclaimed total); targets and asks never ship above the range
 *       ceiling (AM-5 option a — over-range capacity drives the LOAD lever
 *       and the load-appropriateness detector), and below-floor asks step
 *       the load down where a meaningful step exists; an evidence floor
 *       keeps over-performance from shrinking later asks; the session
 *       target IS the per-set-target sum, with the overshoot-scaled
 *       (capped) increment distributed into the targets.
 *  v9 = range-floor rule (fatigue-aware prescription, Part 1): a
 *       within-session prescription whose predicted reps fall below the
 *       range floor re-solves as a LOAD reduction (down the increment grid,
 *       bounded by MAX_REDUCE_PCT) until predicted reps — same
 *       fatigue-adjusted curve, ceilinged by the session-capacity cap —
 *       land inside the range (rangeFloorLoadDrop flag, 'range_floor'
 *       provenance). Detected fatigue now discounts the load axis; reps are
 *       never truncated below the floor while the load holds. Sub-floor
 *       counts survive only when no achievable load within the reduction
 *       cap reaches the floor.
 *  v10 = review fixes (2026-11-12): (a) just-missed-set ceiling — after a
 *       set logged today at or below the target RIR, no prescription at or
 *       above that load may ask for more reps than it achieved (simulation
 *       Finding 001; the load lever refuses such candidates, a positional
 *       ask is trimmed); (b) position-match `add_load` resets reps to the
 *       range floor instead of trading one rep; (c) below 10 effective
 *       reps the session-start seed inverts the canonical (Brzycki) anchor
 *       with Brzycki instead of pricing it low through inverse Epley.
 */
// v11 distinguishes untouched effort targets and scopes machine history
// before trimming the recent-session window.
export const SUGGESTION_ENGINE_VERSION = 11;

// ============================================================
// SET ROLES (Phase 2)
// ============================================================

/**
 * A set is inferred `ramp` when its load is BELOW this fraction of the session's
 * top working-set load. At/above it, the set is a real working set. 0.75 keeps
 * a genuine back-off / feeder set (e.g. 90 vs a 160 top set = 56%) out of
 * working-set progression, while a 130-vs-160 set (81%) still counts as working.
 */
export const RAMP_ROLE_MAX_FRACTION = 0.75;

/**
 * Prescribed load for a `ramp` set, as a fraction of TODAY's prescribed top
 * working set. ~55–60% is the ramp/feeder zone: enough to potentiate and groove
 * the pattern without eating into the working sets' stimulus. Ramp sets carry no
 * RIR target and are excluded from junk-volume detection.
 */
export const RAMP_LOAD_FRACTION = 0.575;

// ============================================================
// WORKING-SET PRESCRIPTION (Phase 3)
// ============================================================

/**
 * Sanity bound on the e1RM-anchored working prescription: the prescribed weight
 * may not move more than ±this fraction from the best recent same-exercise
 * WORKING weight. A hot e1RM (freshly PR'd, or noisy) can't prescribe a 20% jump
 * — if the anchor implies a bigger move than this, we clamp and say so in
 * provenance.
 */
export const WORKING_WEIGHT_CLAMP_FRACTION = 0.10;

/**
 * Minimum meaningful session-start load change (Phase 3): a prescribed delta
 * below max(this fraction of the recent working weight, one increment) is
 * measurement noise, not a prescription — the seed holds the recent working
 * weight VERBATIM instead (a 1.85% "adjustment" produced by unit-grid
 * rounding is exactly the artifact this suppresses).
 */
export const MIN_MEANINGFUL_CHANGE_FRACTION = 0.025;

// ============================================================
// E1RM ANCHOR RECENCY (audit remediation Fix 3)
// ============================================================

/**
 * Sessions of direct history each exercise reads for suggestions (last-N
 * window). This is the per-exercise fetch limit everywhere direct history is
 * read (workout-page batched query, single-exercise fallback fetch, and the
 * mesocycle session build), AND the per-exercise trim in
 * buildExerciseHistories — one constant so the queries and the grouping
 * cannot disagree.
 */
export const HISTORY_SESSIONS_PER_EXERCISE = 10;

/**
 * Per-exercise DB fetch limit for the direct-history queries, slightly above
 * HISTORY_SESSIONS_PER_EXERCISE. The queries exclude set-less blocks
 * (`set_logs!inner` — a planned-but-skipped exercise leaves an empty block in
 * every completed session, and ten of those in a row starved the window into
 * a false cold start: 50 lb "training profile" estimates on a 240 lb lift).
 * Blocks that still reach the client but carry no suggestion signal — deload
 * sessions, warmup-only blocks — also consume no window slots
 * (selectRecentSignalBlocks); the extra rows here are the headroom that trim
 * draws from.
 */
export const HISTORY_BLOCK_FETCH_LIMIT = HISTORY_SESSIONS_PER_EXERCISE + 5;

/**
 * The anchor aggregation window, in SESSIONS (Phase 2): the prescription
 * anchor is the best qualifying set among the newest this-many sessions.
 * Counted in sessions — not wall-clock — so the anchor moves only when the
 * user trains. 5 balances stability (one odd session can't own the anchor
 * for long) against freshness (a 10-session-old peak no longer qualifies).
 */
export const ANCHOR_QUALIFYING_SESSIONS = 5;

/**
 * Staleness guard on the anchor window: a session only qualifies if it is
 * within this many days of the NEWEST session (never of "today" — ages are
 * measured session-to-session so the anchor is calendar-independent). This
 * is the crisp replacement for the old exp(-age/45d) decay: a 10-month-old
 * pre-layoff peak can't anchor a comeback, while the newest session always
 * qualifies by definition.
 */
export const ANCHOR_MAX_AGE_DAYS = 90;

// ============================================================
// LOGGED-SET OVERRIDE (Phase 4)
// ============================================================

/**
 * If the user logs a set whose load deviates by MORE than this fraction from the
 * suggested load, the logged set becomes the new anchor for the rest of the
 * session and for next-session prescriptions. We stop generating "vs suggestion"
 * commentary off the now-stale suggestion.
 */
export const OVERRIDE_DEVIATION_FRACTION = 0.20;

/**
 * Recalibration weighting hook (Phase 4). A set's raw e1RM under-states true
 * capacity in proportion to how much intra-session fatigue preceded it. When we
 * recalibrate the stored e1RM from a session, each already-completed working set
 * before the current one adds this fatigue-correction, so a FRESH near-failure
 * set (position 0, no correction) is trusted at face value while a late grinder
 * at the same weight×reps is credited for the fatigue it fought through.
 *
 * Deliberately small (2%/set) and capped by RECAL_MAX_FRESHNESS_CORRECTION so it
 * nudges rather than dominates. This is the ONLY fatigue-model touch-point the
 * suggestion fix is allowed (see task constraints); the within-session fatigue
 * dials below are unchanged.
 */
export const RECAL_FATIGUE_CORRECTION_PER_SET = 0.02;

/** Cap on the cumulative freshness correction so deep sets can't over-inflate e1RM. */
export const RECAL_MAX_FRESHNESS_CORRECTION = 0.08;

// ============================================================
// WITHIN-SESSION DIALS (design doc §4 — moved here verbatim)
// ============================================================

/** How far the last set's RIR must miss target before we touch the weight. */
export const DEADBAND_RIR = 2;
/**
 * Tolerance for calling a hold set's effort "on target". Inside ±this of the
 * target RIR the last set is treated as matching; outside it the set was
 * genuinely easier / harder and both the rep prediction and the banner copy say
 * so. 0.5 keeps integer-RIR chips (3 vs 2 -> easier) decisive while absorbing
 * the half-step from the RIR-2 "good" bucket (rpe 7.5).
 */
export const EFFORT_MATCH_TOLERANCE = 0.5;
/** Cap on per-set load increase. */
export const MAX_STEP_PCT = 0.10;
/**
 * Cap on per-set load reduction. Asymmetric on purpose: increases are capped tight
 * (+10%) to prevent wild jumps, but when the last set proves the load is far too
 * heavy (e.g. 2 reps against a 10–15 range) the correction to mid-range can need a
 * ~30% drop.
 */
export const MAX_REDUCE_PCT = 0.30;
/** Expected rep decline per set at a fixed load (HOLD case). */
export const HOLD_DROP_RATE = 0.07;
/**
 * Rep de-rating per already-completed set (weight-CHANGED case).
 * @deprecated Superseded by FATIGUE_E1RM_PER_SET — within-session fatigue is
 * now an INPUT adjustment (effective-e1RM decrement, see
 * setRecommender.fatigueAdjustedE1RM), never a post-hoc de-rating of the
 * output reps. Kept only for historical reference in the design doc.
 */
export const FATIGUE_PER_SET = 0.05;
/**
 * Lower bound on the fatigue factor.
 * @deprecated See FATIGUE_E1RM_FLOOR.
 */
export const FATIGUE_FLOOR = 0.6;
/**
 * Within-session fatigue as an e1RM haircut: each completed set reduces the
 * EFFECTIVE e1RM fed into prescribe() by this fraction. ~1%/set lands the same
 * rep decline the old rep-space de-rating produced at typical working
 * intensities (a 1% e1RM drop ≈ 0.4 reps at ~10-rep loads), but lives on the
 * curve INPUT so weight↔reps stays RIR-invariant within any fixed layer state.
 */
export const FATIGUE_E1RM_PER_SET = 0.01;
/** Floor on the cumulative within-session e1RM haircut (max −8%). */
export const FATIGUE_E1RM_FLOOR = 0.92;
/** Max reps shown above repMax (prevents absurd "30 reps", keeps honest under-load). */
export const OVERSHOOT_CEILING = 5;
/**
 * Reps beyond repMax that objectively prove the load is too light, regardless of
 * self-reported RIR.
 */
export const REP_OVERSHOOT = 2;

// ============================================================
// SESSION-CAPACITY INVARIANT (Phase 0, INV-2)
// ============================================================

/**
 * Rounding slack on the INV-2 ceiling: a prescription's implied capacity
 * (canonical capped Brzycki at the asked effort) may exceed the session's
 * best observed set by at most this fraction before the rep ask is trimmed.
 * 1% ≈ the slack a half-rep of Math.round can introduce; anything beyond it
 * is a genuine "session best demanded under fatigue" ask (the Arnold Press
 * 42.5×10 = 61.2-implied case against a 60.0 session best).
 */
export const SESSION_CAPACITY_TOLERANCE = 0.01;

/**
 * Per-set fatigue discount on the session-capacity cap (INV-2), applied in
 * e1RM SPACE — the 2026-07-29 pushdown fix. The cap on the next set is
 *
 *   cap_e1rm = max over today's logged sets i of
 *              e1rm_floor(set i) × FATIGUE_K ^ (sets performed AFTER set i)
 *
 * so a set's demonstrated capacity decays 3% for each set that has since
 * been performed. Two properties this encodes:
 *
 *  - The JUST-COMPLETED set always carries exponent 0 — repeating the set
 *    you just did is always a legal ask (a cap below it would forbid
 *    "match your last set", the engine's most basic prescription).
 *  - The cap is RECOMPUTED as sets log, so an early top set cannot anchor
 *    the whole session verbatim (the stale-anchor defect: set 1 at 72.5×12
 *    capped both set-2 and set-3 prescriptions identically).
 *
 * The cap comparison itself is strictly e1RM vs e1RM via the canonical
 * module (services/shared/e1rm.ts). Never compare or cap raw rep counts
 * across different loads — reps are load-dependent, so a rep-count cap
 * TIGHTENS as the top set gets heavier, which is the unit error this
 * constant's introduction removed.
 */
export const FATIGUE_K = 0.97;

// ============================================================
// REP-TOTAL LOAD↔REP EXCHANGE (rep_total planner parity)
// ============================================================

/**
 * Above 12 reps the load-rep relationship flattens: each rep past 12 tapers
 * the rep cost of a 1% load change by this much (from Epley's 0.42/% at 12).
 * Calibrated against live evidence: a +10% load change at ~17 observed reps
 * cost ~1 rep, where Epley's slope predicts ~4.7 — high-rep sets live in the
 * endurance domain where reps are cheap relative to load.
 */
export const HIGH_REP_COST_TAPER_PER_REP = 0.045;

/**
 * Floor on the high-rep cost slope (reps lost per 1% load increase): even
 * deep in the endurance domain a load increase is never free.
 */
export const HIGH_REP_COST_MIN_PER_PCT = 0.15;

/**
 * A rep_total plan's projected tonnage may land below last session's by at
 * most this fraction before the plan carries an explicit volumeShortfall (a
 * bump structurally trades a little volume — rep cost slightly outruns the
 * load gain — and a ~2% dip is that trade, not a cut worth alarming on; the
 * live defects were −21% to −53%).
 */
export const REP_TOTAL_VOLUME_SHORTFALL_TOLERANCE = 0.05;

/**
 * Rep-total target growth per rep of demonstrated overshoot (spec §3). The
 * overshoot is measured in rep space: the margin by which last session's
 * total beat the session before it (at the same load) plus the effort left
 * in reserve beyond the asked RIR. Half a rep of target growth per overshoot
 * rep asks for real progress after a decisive session without demanding the
 * whole demonstrated surplus at once. A session with no overshoot keeps the
 * +1 baseline.
 */
export const REP_TOTAL_OVERSHOOT_GAIN = 0.5;

/**
 * Cap on per-session rep-total target growth, as a fraction of last
 * session's total (min 2 so small totals can still scale) — overshoot
 * scaling must never let one outlier session run the target away.
 */
export const REP_TOTAL_TARGET_GROWTH_CAP_FRACTION = 0.10;

/**
 * 2026-07-29 step 5(a) — ceiling on the load increase a rep_total bump may
 * take in ONE session while fitting the observed rep counts back inside the
 * configured range ceiling. The bump must land INSIDE the range at both
 * ends: fitting a 15-rep history into an 8-12 range costs ~10.5% of load; a
 * fit needing more than this bound stops stepping and clamps the residual
 * targets to the range ceiling instead (the volume constraint pads sets).
 * Mirrors MAX_REDUCE_PCT's role in the other direction.
 */
export const REP_TOTAL_RANGE_FIT_MAX_STEP_PCT = 0.3;

/**
 * Two rep_total loads count as THE SAME load when they differ by no more
 * than max(half the smallest increment, this fraction). Everything beyond it
 * is a genuine load change: rep totals stop being comparable (the prior
 * total is invalidated as a target and today sets the new baseline), and in
 * history grouping it separates ramp steps from micro-loading / lb↔kg
 * conversion noise.
 */
export const REP_TOTAL_LOAD_MATCH_FRACTION = 0.025;

// ============================================================
// REST PRESCRIPTION (services/restPrescription.ts)
// ============================================================

/**
 * Fallback working rest when a block has no usable stored rest (the DB CHECK
 * allows 0–600, and legacy paths wrote `?? 180` at every call site — this is
 * that same default given one name).
 */
export const DEFAULT_REST_SECONDS = 180;

/**
 * Rest extension when the last set ran a full rep hotter than the target
 * reserve (dev ≤ −1): recovery debt is real but bounded.
 */
export const REST_EXTEND_HARD_S = 30;

/**
 * Rest extension when the last set hit/passed the failure deadband
 * (dev ≤ −DEADBAND_RIR — e.g. 0 RIR against a 2-RIR target): the next set is
 * being asked to perform after a maximal effort; the base rest was priced
 * for a submaximal one.
 */
export const REST_EXTEND_FAILURE_S = 60;

/**
 * Calibrated true-RIR ceiling for the rest timer's "at/near failure" step.
 * Absolute, matching sanityChecks / muscleRecovery (RIR ≤ 1); a set past the
 * relative deadband but above this gets the hard step instead.
 */
export const NEAR_FAILURE_TRUE_RIR = 1;

/** Ceiling on any prescribed rest — matches the DB CHECK bound (0–600). */
export const REST_MAX_S = 600;

// ============================================================
// SET-POSITION MATCHING (Phase A — intra-session prescription)
// ============================================================

/**
 * Position matching applies only when today's planned working-set count is
 * within this many sets of the previous session's performed count. A 4-set
 * plan against a 5-set history is the same session shape; a 4 vs 6 is a
 * different scheme and falls through to the anchor path.
 */
export const POSITION_MATCH_SET_COUNT_TOLERANCE = 1;

/**
 * Session-comparability gate: every already-completed set today must sit
 * within this fraction of the load the SAME position carried last session,
 * or position matching disengages (the lifter overrode the plan / a swap or
 * pyramid restructure happened — replaying last session's positions would
 * prescribe against a session that is not being repeated). 10% absorbs
 * micro-loading self-adjustments (e.g. 195 vs 202.5 = 3.7%) while catching
 * genuine divergence.
 */
export const POSITION_MATCH_LOAD_TOLERANCE = 0.10;

// ============================================================
// SESSION SUCCESS PREDICATE (sessionMetPrescription) DIALS
// ============================================================

/**
 * Sets within this fraction of the session's top GRADED load count as "top
 * set(s)" for the success predicate — double progression is graded where the
 * progression actually happens, not on lighter back-off work. 3% absorbs
 * micro-loading and unit-conversion rounding (e.g. 180 vs 182.5 lb).
 */
export const TOP_SET_LOAD_TOLERANCE = 0.03;

/**
 * Upper bound multiple on the grading scheme's rep window: a working-load set
 * is gradable only when its reps land in [repMin, max(repMin × this, repMax)].
 * Sets outside it (a heavy 200×4 pyramid top against a 6–10 range, or a
 * high-rep burnout) are a different scheme and are excluded from grading —
 * they must neither earn nor block a bump. Rep overshoot past
 * repMax + REP_OVERSHOOT stays gradable (it objectively proves under-load).
 * TODO(known debt): the durable fix is per-slot rep ranges for pyramid
 * schemes; this window is the interim heuristic.
 */
export const SCHEME_REP_WINDOW_FLOOR_MULTIPLE = 2;

/**
 * Two sessions count as attempts at the SAME prescription (for the stall
 * rule) when their top graded loads are within this fraction of each other.
 */
export const STALL_LOAD_TOLERANCE = 0.05;

/**
 * When the exercise's smallest loadable increment exceeds this fraction of the
 * top set's load, a load bump is a big jump (e.g. 10 kg DB + 2.5 kg = +25%) —
 * bump-then-fail-then-stall territory. The success predicate then requires the
 * EXTENDED rep ceiling below instead of the nominal repMax: reps climb past
 * the range top as a substitute for the fractional load that doesn't exist.
 * Only applies when the increment is explicitly known (never guessed).
 */
export const LIGHT_LOAD_INCREMENT_FRACTION = 0.10;

/** Extra reps over repMax required to earn a bump on a light-load exercise. */
export const LIGHT_LOAD_REP_CEILING_EXTENSION = 2;

// ============================================================
// COLD-START (first-ever session of an exercise) DIALS
// ============================================================

/**
 * On a COLD-START exercise (no logged history), an "easy" rating — this many
 * or more reps in reserve — bumps the next set's load even when the reps
 * landed inside the range. Cold-start estimates are expected to be wrong low,
 * so the first session converges aggressively instead of holding a bad guess.
 */
export const COLD_START_EASY_RIR = 4;

/**
 * Per-set load increase cap on a cold-start exercise (vs MAX_STEP_PCT
 * elsewhere). +15% lets an under-estimated first set correct within the same
 * session; from set two onward the normal history-anchored math takes over.
 */
export const COLD_START_STEP_PCT = 0.15;

// ============================================================
// DURATION-BASED EXERCISE DIALS (services/suggestionEngine/durationPolicy.ts)
// ============================================================
//
// Duration exercises (planks, carries, hangs — exerciseType 'duration_based')
// never enter the Epley/e1RM curve: seconds are not reps and a "1RM" derived
// from a hold time is fiction. Their progression is time-then-load double
// progression, driven by the dials below.

/**
 * Expected hold-time decline per set at a fixed load — the duration analogue
 * of HOLD_DROP_RATE. Isometric endurance drops set-to-set roughly like rep
 * endurance does, so the same 7% haircut is the starting dial.
 */
export const DURATION_HOLD_DROP_RATE = 0.07;

/**
 * Seconds of hold time one RIR is worth, as a fraction of the last hold. Used
 * to shift the next-set time target by the logged effort gap (easier than
 * target → more seconds in hand), mirroring the rep engine honoring logged RIR.
 */
export const DURATION_RIR_SECONDS_FRACTION = 0.08;

/**
 * Max seconds shown above the range top (honest overshoot, duration analogue
 * of OVERSHOOT_CEILING). Prevents absurd targets while keeping a genuinely
 * long hold visible instead of clamping it back to the range.
 */
export const DURATION_OVERSHOOT_CEILING_S = 15;

/**
 * Seconds beyond the range top that objectively prove the load is too light
 * for a LOADED duration exercise, regardless of self-reported RIR (duration
 * analogue of REP_OVERSHOOT).
 */
export const DURATION_OVERSHOOT_S = 10;

/**
 * Session-to-session time progression step (seconds): a not-met session asks
 * for this much more hold time at the same load, capped at the range top.
 * Matches the logging UI's 5-second stepper granularity.
 */
export const DURATION_PROGRESSION_STEP_S = 5;
