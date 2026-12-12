# Training review and video tools

## Where to start

| Entry point | What to try |
| --- | --- |
| Home → Training review or More → Training review & monthly report | Inspect the leading observation, then expand previous training blocks. |
| Coach → Preview adjustment | Accept or decline one four-week experiment. Confirm changes separately during eligible workouts. |
| My lifts | Compare matched performance by exercise and gym. A dash means insufficient comparable history. |
| Monthly | Select a month and save the automatically generated report. Photos are excluded from the PDF until explicitly selected. |
| Progress photos → Physique time machine | Use AI match, check view labels, then play, scrub or export selected frames. Same-day mode groups the latest labeled front, side and back views for each date. |
| Add photo → Take photo → Guide my pose | Compare your current position with the guide and previous image. |
| Active workout → Short on time? | Preview a time budget and priority muscle. Pairing is a separate immediate action. Apply to change the remaining set targets and skip untouched exercises. |
| More → Video form review | Record or open short clips of squats, push-ups or curls. Review one or two clips and play from the first detected rep. |

## Interpretation

The coach uses rules over the training log. The optional Discuss with AI coach link prepares an editable message for the existing consent-gated chat. Opening the link does not transmit the draft to an AI service.

The comparison uses two consecutive 28-day windows, plus older four-week comparisons when available. At each gym, matching uses the same lift, weight and effort within half a rep. Each session contributes its best rep count for that comparison. Two observations per window are required, and the best-supported load is chosen before looking at the change. Sessions without location data are pooled as unspecified. Unmarked effort in older logs may reflect a preset. Deloads, timed movements, unloaded or bodyweight exercises, marked effort presets and sets above 20 reps do not drive the comparison.

The software counts raw working sets separately from effort-matched comparisons. Muscle totals include indirect credit. Exercise grades summarize performance, logged discomfort and group-level recovery flags. Bands summarize past periods where performance rose alongside reported recovery. These are descriptive app heuristics. Changes in strength, body measurements, photos and nutrition logs cannot isolate hypertrophy or show that a particular training dose caused it.

Experiments require supporting observations and explicit confirmation. Confirming a change updates a target in that session. It never logs a set for you. Only one trial can run on this device at a time. Stopping ends future reminders and leaves accepted changes in place. After four weeks review actual weekly volume, effort-matched performance and recovery. The time budget is an estimate and includes room for setup and planned rest. Allow additional time for warm-ups. The optional carryover list offers deferred sets one at a time on later matching workouts for up to seven days. It does not schedule extra workouts.

## Data and privacy

- No new database tables or API credentials. Queries use the signed-in user's existing rows. Optional missing sources are labeled. The monthly report covers the current and previous four calendar months and compares load records against the available history, up to 196 days.
- Trial state, deferred sets and corrected view labels are scoped to the account in local device storage. They do not sync across devices. The AI coach draft uses temporary session storage and expires after ten minutes for loading.
- Progress photos continue to use existing signed storage reads. The pose guide, timelapse matching and form review use the same local MediaPipe model. Form review does not upload clips or save a video history. The second clip must be selected again on a later visit.
- Movies include the selected photos, dates and view labels. PDFs and videos are generated locally. The operating system may offer a share sheet. Browser recording formats vary and unsupported devices can still play the timeline.
- Video estimates are experimental. Use an unobstructed side view of one adult with a stationary camera. Only full cycles across the angle thresholds are counted. A camera angle or occlusion can change apparent depth and left/right differences. Use replay to check. This feature does not verify safe form.

## Release verification

1. Test the dashboard with an empty account, a history covering two months and one with more than 1,000 food entries. Verify a second account cannot see the first account's trial, view corrections or deferred sets.
2. In a test workout, compare the shortened preview to the saved blocks after reload. Check a linked pair, timed exercise, partially logged sets, offline edits and a declined adjustment.
3. On an iPhone and iPad, check Safari and the native webview with permission accepted and declined. Verify camera shutdown when leaving the page, PDF sharing with and without photos, video export and playback, and two clips of known rep counts for each exercise.
4. Verify signed photo reads and both WASM variants on the deployed host. Rebuild the native shell to include the updated camera purpose string.
5. With disposable records only, test import write rejection and cleanup under the deployed database policies. Cleanup is compensating, scoped to returned session IDs, and relies on existing cascading foreign keys. If cleanup cannot be verified, check history before retrying. No automatic repair of previously corrupt imports or deleted rows is attempted. Strong and Lose It CSV remain exchange formats and omit app-specific metadata.
