# Training review and photo import

## Rollout

Apply `supabase/migrations/20261212000001_training_review.sql` through the usual database release process before enabling account sync. It creates two user-owned tables. Existing photos, logs, subscriptions and pricing are unchanged. New photo uploads use the existing progress photo table and storage bucket and work independently of this migration.

- A missing experiments table keeps the trial on the current device. Once the table is available, the first successful change saves local state to an empty account. A populated account takes precedence. A connection error does not create a new local trial.
- Starting and confirming account trials need a connection. A revision check reserves a weekly change before editing the workout. The workout still uses its normal offline queue. Reservation and workout editing are separate writes. If the app is interrupted between them, check the actual target in the session before making further changes. The review treats a missing session as unverified.
- A completed workout counts as following an accepted target only when both its target and completed working set count agree. The active trial reflects edits to training history. Finishing saves a snapshot with the latest twelve experiments retained. Stopping leaves completed workouts and previously accepted changes intact.
- Nutrition days marked partial are excluded from training review averages. Unconfirmed days are included and labeled. These labels do not change nutrition targets. Day editing requires the migration.

## What to check in the app

1. On a fresh account, try importing Strong or Hevy before entering body details. Check a preview, then repeat a one-set or two-set exercise. Verify the working set count and optionally tap a rating on the first set. Use a log with some blank RPE values. New imports preserve those blanks through export. Existing imports without provenance remain unverified.
2. Compare Home and Training review on the same date. The import summary ends at the latest workout. The review ends today and compares consecutive 28-day windows. With shorter history, compare the observed weekly rate with the full-window rate. A heavier lift at the same reps and effort can be a milestone even when there is no matched rep trend.
3. Start an eligible four-week trial on one device. Try accepting it on two devices, changing the target, skipping a session, shortening the workout, then editing a completed set. Verify there is only one accepted target per week. Check that the review distinguishes changed, completed and pending work. Finish the trial and check its history.
4. In Progress photos, choose several original images in reverse date order. Check dates, adjust a pose and correct an undated screenshot. Save and select Done. Confirm the gallery shows newest first and time machine plays oldest first. Try a near-midnight photo from another time zone. Check single-photo weight suggestions against the selected date.
5. Photo capture dates are read on device before JPEG conversion. The original camera day wins. A creation date alone is labeled for review. If metadata is unavailable, the user chooses a date. HEIC and HEIF depend on device decoding. Test both the Photos picker and Files on iOS. Batch uploads omit optional weight, body fat and notes apart from pose. Retry an interrupted batch in the open modal and check completed rows stay out of the retry.
6. In the time machine, exclude and restore a photo, apply the fixed top cover, then inspect the exported movie. This cover is manual. Check every frame before sharing.

## Device beta

Use a fresh iPad install and an iPhone with and without Apple Health access. Verify permission copy, health sources, camera permission only after choosing the camera, and capture dates when the system picker strips EXIF. Test offline launch, force-close mid-set, lock screen rest timer, Watch disconnection, duplicate taps, undo and reconnect. Reconcile completed sets against history before widening the beta.

For a first-use pilot, invite five Hevy and five Strong users. Record whether each can import, repeat a workout and explain one recommendation without help. Check back after four weeks to compare accepted, completed and overridden changes. The pilot, a pricing test and independent Watch operation are separate follow-up work.
