'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { IconChevronLeft } from '@tabler/icons-react';

/**
 * Pages opened from the More tab. On a phone (and always in the iOS app,
 * where the web header is hidden) they had no way back except the tab bar.
 * Each entry also covers its subpages (e.g. /dashboard/settings/...).
 */
export const MORE_SUBPAGE_ROUTES: readonly string[] = [
  '/dashboard/profile',
  '/dashboard/apple-health',
  '/dashboard/sources',
  '/dashboard/blood-pressure',
  '/dashboard/insights',
  '/dashboard/form-review',
  '/dashboard/progress-photos',
  '/dashboard/ai-coach',
  '/dashboard/templates',
  '/dashboard/feed',
  '/dashboard/discover',
  '/dashboard/leaderboards',
  '/dashboard/learn',
  '/dashboard/glossary',
  '/dashboard/science',
  '/dashboard/pricing',
  '/dashboard/settings',
];

/** Pages with their own back control already; no second one. */
const HAS_OWN_BACK: readonly RegExp[] = [/^\/dashboard\/discover\/[^/]+$/];

export function isMoreSubpage(pathname: string | null): boolean {
  if (!pathname) return false;
  if (HAS_OWN_BACK.some((re) => re.test(pathname))) return false;
  return MORE_SUBPAGE_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}

/**
 * In-app page views this session. document.referrer doesn't change on
 * client-side navigation (and is empty in the iOS shell), so count route
 * changes instead: more than one means history.back() stays inside the app.
 */
let pageViews = 0;

/** Where Back goes when there's no in-app history: the parent, else More. */
export function backFallback(pathname: string): string {
  const root = MORE_SUBPAGE_ROUTES.find((r) => pathname.startsWith(`${r}/`));
  return root ?? '/dashboard/more';
}

/**
 * "‹ Back" above a More subpage, on phone-sized screens. Goes back in history
 * when the previous page was inside the app, else to the parent page.
 */
export function SubpageBackBar() {
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    pageViews += 1;
  }, [pathname]);
  if (!isMoreSubpage(pathname)) return null;

  const goBack = () => {
    if (pageViews > 1) router.back();
    else router.push(backFallback(pathname!));
  };

  return (
    <div className="lg:hidden -mt-1 mb-2" data-testid="subpage-back-bar">
      <button
        type="button"
        onClick={goBack}
        className="inline-flex items-center gap-0.5 min-h-[44px] -ml-2 pr-3 pl-1 text-body font-medium text-action"
        aria-label="Back"
      >
        <IconChevronLeft size={24} aria-hidden="true" />
        Back
      </button>
    </div>
  );
}
