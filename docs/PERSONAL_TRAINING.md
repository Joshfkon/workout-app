# Personal training and photo tools

## Where to find them

- **Home or More → Find a feature, lift or workout** opens the search sheet. Pin up to four shortcuts. Feature matches are ordered by previous selections on this device. Type at least two characters to search the signed-in user's completed workouts by exercise or date. Open the exercise library from the results to search lifts you haven't logged yet.
- **Train → Missed a workout?** shows a calendar-week guide for an active program. It counts completed program sessions from Monday through today, skips blocked dates and suggests at most one session per available day through Sunday. The Train statistics card still describes a rolling seven-day window. The guide leaves the underlying schedule intact.
- **Active workout → Save setup** remembers settings per user, exercise and gym on this device. Change gyms to check the correct note. **Machine taken?** can move an unstarted, unpaired exercise to the end or open a session-only swap. The normal swap still updates the program. The finish time combines the plan with the median time per working set from recent sessions when enough history exists.
- **Review → 12 weeks** compares three 28-day windows. Repeated improvement requires supported comparisons at the same exercise, gym and weight with similar effort. The existing coach still decides which changes qualify for a trial. Starting a trial and accepting its weekly target remain separate decisions.
- **Photos** offers pose and date correction on individual photos. Exact file duplicates are flagged within a batch when the browser supports hashing. Different crops or edits can have different hashes. Choose a labeled anchor in Physique evolution. The nearest earlier photo with the same pose must be within 20% of the requested interval or seven days, whichever is larger. Same weight allows a 1 kg difference and requires at least 28 days between photos. It uses photo weight first and exact-day log entries second.
- **Photos → Show milestones & measurements** combines photos and measurement entries with same-rep load records from the available 28-week review. The time machine's optional video captions include available same-day weight, waist and recent lifting records. Leave the checkbox off for a video without those statistics.

## Release and device verification

This release adds no database migration. Account experiments and food log coverage still depend on the migration described in [Weekly coaching](WEEKLY_COACHING.md).

The optional iOS photo lock needs a new native build. The native preference applies to the installation. The iOS app asks for device authentication when enabling, unlocking or disabling the lock. The web app and previous native builds retain their existing access. The lock controls the gallery, Analytics photo section and monthly photo previews on this device. It does not encrypt stored files or revoke existing links or exports.

Before release, verify on a physical iPhone and iPad.

1. Enable the lock, cancel authentication, retry, and test the device passcode fallback. Open the app switcher and verify the privacy cover. Return and verify the gallery prompts again. Check the Analytics and monthly report routes separately.
2. With the lock enabled, import a batch from Photos and Files. Try the camera and the system share sheet. Check that returning from those system sheets preserves expected progress and never exposes photos while locked.
3. Confirm a temporary swap leaves future program slots intact. Test setup notes in two gyms, reorder during a session with a superset, go offline and reopen the workout. Check that set counts and exercise IDs survive reconnect.
4. Review the 12-week report with partial history and compare the linked trial with the Coach tab. Check both pounds and kilograms. Export a captioned movie and verify the chosen cover and captions on the saved file.
