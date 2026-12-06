'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardHeader, CardTitle, CardContent, Badge, Button } from '@/components/ui';
import { useSubscription } from '@/hooks/useSubscription';
import { useIsNativePlatform } from '@/hooks/useIsNativePlatform';
import { TIER_FEATURES } from '@/lib/stripe';
import { isApplePurchasesAvailable } from '@/lib/integrations/applePurchases';

export function SubscriptionCard() {
  const { 
    tier, 
    status, 
    effectiveTier, 
    isTrialing, 
    trialDaysRemaining, 
    trialEndsAt,
    currentPeriodEnd, 
    cancelAtPeriodEnd,
    openPortal,
    isLoading
  } = useSubscription();
  const isNative = useIsNativePlatform();
  // App builds with the StoreKit plugin sell plans in the app
  // (/dashboard/pricing); older builds keep the web-managed note.
  const [applePurchases, setApplePurchases] = useState(false);
  useEffect(() => setApplePurchases(isApplePurchasesAvailable()), [isNative]);

  const [isOpeningPortal, setIsOpeningPortal] = useState(false);
  
  const handleManageSubscription = async () => {
    setIsOpeningPortal(true);
    try {
      const url = await openPortal();
      if (url) {
        window.location.href = url;
      }
    } finally {
      setIsOpeningPortal(false);
    }
  };
  
  const tierInfo = TIER_FEATURES[effectiveTier];
  
  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Subscription</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="animate-pulse space-y-4">
            <div className="h-4 bg-sep rounded w-1/3" />
            <div className="h-4 bg-sep rounded w-1/2" />
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Subscription</CardTitle>
          <Badge 
            variant={
              status === 'active' ? 'success' : 
              isTrialing ? 'warning' : 
              status === 'past_due' ? 'danger' : 
              'default'
            }
          >
            {isTrialing ? 'Trial' : status === 'active' ? 'Active' : status === 'past_due' ? 'Past due' : 'Free'}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Current Plan */}
        <div className="p-4 bg-fill/50 rounded-lg">
          <div className="flex items-center justify-between mb-2">
            <span className="text-body text-ink-2">Current plan</span>
            <span className={`text-headline font-bold ${
              effectiveTier === 'elite' ? 'text-action' :
              effectiveTier === 'pro' ? 'text-action' :
              'text-ink-2'
            }`}>
              {tierInfo.name}
            </span>
          </div>
          <p className="text-caption text-ink-3">{tierInfo.description}</p>
        </div>
        
        {/* Trial Info */}
        {isTrialing && trialEndsAt && (
          <div className="p-4 bg-status-warn/10 border border-status-warn/20 rounded-lg">
            <div className="flex items-center gap-2 text-status-warn mb-1">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span className="text-body font-medium">Trial ends in {trialDaysRemaining} days</span>
            </div>
            <p className="text-caption text-ink-2">
              {trialEndsAt.toLocaleDateString('en-US', { 
                weekday: 'long', 
                year: 'numeric', 
                month: 'long', 
                day: 'numeric' 
              })}
            </p>
          </div>
        )}
        
        {/* Billing Period */}
        {status === 'active' && currentPeriodEnd && (
          <div className="flex items-center justify-between text-body">
            <span className="text-ink-2">
              {cancelAtPeriodEnd ? 'Access until' : 'Next billing date'}
            </span>
            <span className="text-ink">
              {currentPeriodEnd.toLocaleDateString('en-US', { 
                month: 'short', 
                day: 'numeric', 
                year: 'numeric' 
              })}
            </span>
          </div>
        )}
        
        {cancelAtPeriodEnd && (
          <div className="p-3 bg-status-bad/10 border border-status-bad/20 rounded-lg">
            <p className="text-body text-status-bad">
              Your subscription will be canceled at the end of this billing period.
            </p>
          </div>
        )}
        
        {/* Actions. iOS with the purchases plugin: link to the in-app plan
            picker (App Store subscriptions). A native build without it shows
            no purchase or management action (App Store Guideline 3.1.1). */}
        {isNative && applePurchases ? (
          <Link href="/dashboard/pricing" className="block">
            <Button className="w-full" variant="primary">
              {tier === 'free' && !isTrialing ? 'See plans' : 'Plans & billing'}
            </Button>
          </Link>
        ) : isNative ? (
          <p className="text-caption text-ink-3">
            Your subscription is managed on the web.
          </p>
        ) : (
          <div className="flex gap-3">
            {tier === 'free' && !isTrialing ? (
              <Link href="/dashboard/pricing" className="flex-1">
                <Button className="w-full" variant="primary">
                  Upgrade now
                </Button>
              </Link>
            ) : status === 'active' || isTrialing ? (
              <>
                <Button
                  variant="outline"
                  onClick={handleManageSubscription}
                  isLoading={isOpeningPortal}
                  className="flex-1"
                >
                  Manage subscription
                </Button>
                <Link href="/dashboard/pricing">
                  <Button variant="secondary">
                    Change plan
                  </Button>
                </Link>
              </>
            ) : (
              <Link href="/dashboard/pricing" className="flex-1">
                <Button className="w-full" variant="primary">
                  Reactivate
                </Button>
              </Link>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
