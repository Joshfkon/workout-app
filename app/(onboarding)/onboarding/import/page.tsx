'use client';

/**
 * Onboarding branch for switchers: import Strong / Hevy history instead of
 * (or before) the strength test. Reached from "Test your strength?"; the
 * history seeds weight suggestions the way a test would, and the import
 * result shows their sets per muscle against MEV–MRV.
 */

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui';
import { OnboardingSteps } from '@/components/onboarding/OnboardingSteps';
import { ImportExportSettings } from '@/components/settings/ImportExportSettings';
import { createUntypedClient } from '@/lib/supabase/client';
import { completeOnboarding } from '@/lib/onboarding/onboardingProgress';

function ImportContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionId = searchParams.get('session');
  const early=searchParams.get('entry')==='first';
  const [finishing, setFinishing] = useState(false);

  // Importing history is a finished setup, like skipping the test.
  const finish = async () => {
    if (finishing) return;
    setFinishing(true);
    if(early){router.push('/dashboard');return;}
    try {
      const supabase = createUntypedClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) await completeOnboarding(supabase, user.id);
    } catch {
      // Best-effort: the worst case is the setup card showing once.
    }
    router.push('/dashboard');
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {early?<h1 className="text-title font-semibold">Bring your training history</h1>:<OnboardingSteps current="strength" />}
      <ImportExportSettings variant="onboarding" onDone={finish} />
      <Button
        variant="ghost"
        className="w-full"
        disabled={finishing}
        onClick={() =>
          router.push(sessionId ? `/onboarding/benchmarks?session=${sessionId}` : '/onboarding')
        }
        data-testid="import-back"
      >
        {early?'Back to setup':'Back to the strength test'}
      </Button>
    </div>
  );
}

export default function OnboardingImportPage() {
  return (
    <Suspense fallback={null}>
      <ImportContent />
    </Suspense>
  );
}
