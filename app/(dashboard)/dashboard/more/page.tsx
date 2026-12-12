'use client';
import { QuickFind } from '@/components/dashboard/QuickFind';

import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { usePrefetchSettings } from '@/hooks/useSettingsQuery';
import { SignOutButton } from '@/components/dashboard/SignOutButton';

import { ListGroup, ListRow } from '@/components/ui/ListRow';
import type { Icon as TablerIcon } from '@tabler/icons-react';
import { ProTag } from '@/components/subscription/ProTag';
import type { Feature } from '@/lib/subscription';
import { SOCIAL_FEATURES_ENABLED } from '@/lib/socialFeatures';
import {
  IconUsers,
  IconUser,
  IconCompass,
  IconTrophy,
  IconActivity,
  IconPhoto,
  IconCreditCard,
  IconSparkles,
  IconTemplate,
  IconBook,
  IconVocabulary,
  IconFlask,
  IconHeartbeat,
  IconHeart,
  IconSettings,
} from '@tabler/icons-react';

interface MoreLink {
  name: string;
  href: string;
  icon: TablerIcon;
  /** Paid feature the page opens (labelled with ProTag; gating unchanged). */
  feature?: Feature;
  /** Community feature — hidden while SOCIAL_FEATURES_ENABLED is false. */
  social?: boolean;
}

interface MoreSection {
  title: string;
  links: MoreLink[];
}

// Every route verified to exist under app/(dashboard)/dashboard/
// P1-9: Profile, Discover, Leaderboards, and Plans were reachable only by
// typing the URL — they now have a nav path.
const moreSections: MoreSection[] = [
  {
    title: 'You',
    links: [
      { name: 'Profile', href: '/dashboard/profile', icon: IconUser, social: true },
      { name: 'Apple Health', href: '/dashboard/apple-health', icon: IconHeart },
      { name: 'Health and nutrition sources', href: '/dashboard/sources', icon: IconBook },
      { name: 'Blood pressure', href: '/dashboard/blood-pressure', icon: IconHeartbeat },
    ],
  },
  {
    title: 'Training',
    links: [
      { name: 'Training review & monthly report', href: '/dashboard/insights', icon: IconFlask },
      { name: 'Video form review', href: '/dashboard/form-review', icon: IconActivity },
      { name: 'Progress photos', href: '/dashboard/progress-photos', icon: IconPhoto },
      { name: 'AI coach', href: '/dashboard/ai-coach', icon: IconSparkles, feature: 'ai-coaching' },
      { name: 'Templates', href: '/dashboard/templates', icon: IconTemplate },
    ],
  },
  {
    title: 'Community',
    links: [
      { name: 'Social feed', href: '/dashboard/feed', icon: IconUsers, social: true },
      { name: 'Discover workouts', href: '/dashboard/discover', icon: IconCompass, social: true },
      { name: 'Leaderboards', href: '/dashboard/leaderboards', icon: IconTrophy, social: true },
    ],
  },
  {
    title: 'Reference',
    links: [
      { name: 'Learn', href: '/dashboard/learn', icon: IconBook },
      { name: 'Glossary', href: '/dashboard/glossary', icon: IconVocabulary },
      { name: 'Science', href: '/dashboard/science', icon: IconFlask },
    ],
  },
  {
    title: 'Account',
    links: [
      { name: 'Plans & billing', href: '/dashboard/pricing', icon: IconCreditCard },
      { name: 'Settings', href: '/dashboard/settings', icon: IconSettings },
    ],
  },
];

// Sections with their social links dropped (and any section left empty).
const visibleSections: MoreSection[] = moreSections
  .map((section) => ({
    ...section,
    links: section.links.filter((link) => SOCIAL_FEATURES_ENABLED || !link.social),
  }))
  .filter((section) => section.links.length > 0);

export default function MorePage() {
  useDocumentTitle('More');
  // Settings is a row on this page: warm it so it opens without a wait.
  usePrefetchSettings(true, 300);
  return (
    <div className="space-y-6 animate-fade-in">
      <h1 className="text-large-title text-ink">More</h1>
      <QuickFind />

      {visibleSections.map((section) => (
        <ListGroup key={section.title} title={section.title}>
          {section.links.map((link) => {
            const Icon = link.icon;
            return (
              <ListRow
                key={link.name}
                href={link.href}
                title={
                  link.feature ? (
                    <span className="inline-flex items-center gap-2">
                      {link.name}
                      <ProTag feature={link.feature} />
                    </span>
                  ) : (
                    link.name
                  )
                }
                icon={<Icon size={18} stroke={2} />}
              />
            );
          })}
        </ListGroup>
      ))}

      {/* Sign out lived only in the web header and sidebar, which the iOS
          app hides (they slid under the status bar), so it is here too. */}
      <div className="rounded-card bg-card shadow-card px-1 py-1" data-testid="more-sign-out">
        <SignOutButton className="w-full flex items-center gap-3 min-h-[44px] px-3 py-2.5 rounded-lg text-body text-status-bad hover:bg-fill transition-colors" />
      </div>
    </div>
  );
}
