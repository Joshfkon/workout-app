'use client';

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { purgeUserCaches } from '@/lib/query/clientCachePurge';
import { writeUserTimeZoneCookie } from '@/components/providers/userTimeZone';
import Link from 'next/link';
import { createUntypedClient } from '@/lib/supabase/client';
import { Sidebar } from './Sidebar';
import { BottomNavigation } from './BottomNavigation';
import { TabPendingSkeleton } from './TabPendingSkeleton';
import { SubscriptionBadge } from './SubscriptionBadge';
import { SignOutButton } from './SignOutButton';
import { ThemeToggleCompact } from '@/components/settings/ThemeToggle';
import { TextSizeSync } from '@/hooks/useTextSize';
// Direct file import, NOT the '@/components/workout' barrel: the barrel
// re-exports ExerciseCard / SessionSummary and friends, which would ride into
// the dashboard shell's bundle on every route.
import { ResumeWorkoutBanner } from '@/components/workout/ResumeWorkoutBanner';
import { flushSetOutbox, unparkOutboxEntries } from '@/lib/offline/setOutbox';
import { useWeeklyVolume } from '@/hooks/useWeeklyVolume';
import { useHealthKitForegroundSync } from '@/hooks/useHealthKitSync';
import { useReminderSync } from '@/hooks/useReminderSync';
import { isActiveWorkoutRoute } from './isActiveWorkoutRoute';
import { AiConsentProvider } from '@/components/ai/AiConsentGate';

interface DashboardLayoutClientProps {
  children: React.ReactNode;
}

export function DashboardLayoutClient({ children }: DashboardLayoutClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();

  // Tell the server which timezone "today" is in. Server components / actions
  // run in the host's zone, so without this the dashboard's server-rendered
  // day (calories, weigh-in, scheduled workout) is the host's day. Re-checked
  // on foreground so a traveller's zone change is picked up.
  useEffect(() => {
    writeUserTimeZoneCookie();
    const onVisible = () => {
      if (!document.hidden) writeUserTimeZoneCookie();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // Weekly volume coverage for the Train tab indicator: lit when every
  // muscle group has hit at least MEV this week. Fetched once here so the
  // sidebar and bottom nav share a single query.
  const { tiles, isLoading: volumeLoading } = useWeeklyVolume();
  const volumeGoalsMet = !volumeLoading && tiles.totalSets > 0 && tiles.lowCount === 0;

  // Apple Health: anchored pull on entry + every app foreground (iOS native
  // only; no-op everywhere else).
  useHealthKitForegroundSync();
  useReminderSync();

  // Offline outbox (P0-2): flush queued set writes whenever connectivity
  // returns, from ANY dashboard tab — not just the workout page.
  // Post-finish work items (B3) are settled from the same trigger: a finish
  // whose completion was drained by some other flush leaves work behind, and
  // this is where it gets picked up — including after an app restart.
  useEffect(() => {
    const flush = () => {
      const supabase = createUntypedClient();
      // Parked (repeatedly refused) writes get another chance on reconnect.
      void unparkOutboxEntries()
        .catch(() => 0)
        .then(() => flushSetOutbox(supabase))
        .then(() =>
        // Dynamic so the finish flow (and the deload engine behind it) stays
        // out of the dashboard shell's initial bundle.
        import('@/app/(dashboard)/dashboard/workout/[id]/_lib/finishWorkout')
          .then(({ drainPostFinishWork }) => drainPostFinishWork(supabase))
          .catch((err) => console.error('Post-finish drain failed:', err))
      );
    };
    window.addEventListener('online', flush);
    if (navigator.onLine) flush();
    return () => window.removeEventListener('online', flush);
  }, []);

  const handleSignOut = async () => {
    const supabase = createUntypedClient();
    await supabase.auth.signOut();
    // Leave nothing of this user's data behind for the next sign-in on this
    // browser (query cache, SW Cache Storage, localStorage snapshots, store).
    await purgeUserCaches(queryClient);
    router.push('/login');
    router.refresh();
  };

  // The tab the user just tapped, until its page arrives: its skeleton shows
  // in place of the old page (see TabPendingSkeleton). Never on the first
  // render, so server and client HTML match.
  const [pendingTab, setPendingTab] = useState<string | null>(null);
  const showPendingTab = pendingTab != null && pendingTab !== pathname;

  // Hide the app header on active workout pages (they have their own back button)
  const hideAppHeader = isActiveWorkoutRoute(pathname);

  return (
    // overflow-x-clip, NOT -hidden: hidden makes this div a scroll container,
    // which kills the sticky header below and makes iOS unpin the fixed
    // bottom nav mid-scroll. clip clips without creating a scroll container.
    // AiConsentProvider: the "Allow AI features?" sheet, asked at the first
    // AI tap (never on load) — see components/ai/AiConsentGate.
    <AiConsentProvider>
    <div className="min-h-screen bg-canvas overflow-x-clip">
      {/* Picks up a text size saved on another device (users.preferences). */}
      <TextSizeSync />
      <Sidebar onSignOut={handleSignOut} volumeGoalsMet={volumeGoalsMet} />

      {/* Main content */}
      <div className="lg:pl-64">
        {/* Top header - hidden on workout pages to avoid two sticky headers at top-0 */}
        {!hideAppHeader && (
          // native-hide: the app has bottom tabs and More for all of this;
          // in the iPhone shell the sticky bar slid under the status bar.
          <header className="native-hide sticky top-0 z-30 flex items-center h-16 px-4 bg-canvas/80 backdrop-blur-lg border-b border-sep lg:px-6">
          {/* Spacer for mobile menu button */}
          <div className="w-10 lg:hidden" />

          {/* Logo - links to dashboard. Hidden on lg+ where the sidebar
              already carries the brand (P2-9: duplicated logo on desktop). */}
          <Link
            href="/dashboard"
            className="flex lg:hidden items-center gap-2 hover:opacity-80 transition-opacity"
          >
            <div className="w-8 h-8 rounded-lg bg-action flex items-center justify-center">
              <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
            </div>
            <span className="text-body font-bold text-ink hidden sm:block">HyperTrack</span>
          </Link>

          {/* Spacer */}
          <div className="flex-1" />

          {/* Header actions */}
          <div className="flex items-center gap-3">
            <ThemeToggleCompact />
            <SubscriptionBadge />
            <Link
              href="/dashboard/science"
              className="text-caption text-ink-3 hover:text-ink-2 transition-colors"
            >
              About
            </Link>
            <SignOutButton showOnMobile />
          </div>
        </header>
        )}

        {/* Page content */}
        <main className="native-safe-top p-4 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:p-6 lg:pb-6 overflow-x-clip">
          {showPendingTab && <TabPendingSkeleton href={pendingTab} />}
          {/* Hidden, not unmounted: a cancelled navigation shows it again as it was. */}
          <div hidden={showPendingTab} className={showPendingTab ? undefined : 'contents'}>
            {children}
          </div>
        </main>
      </div>

      {/* Bottom navigation for mobile */}
      <BottomNavigation volumeGoalsMet={volumeGoalsMet} onPendingChange={setPendingTab} />

      {/* Resume workout banner - shows when there's an active workout */}
      <ResumeWorkoutBanner />
    </div>
    </AiConsentProvider>
  );
}
