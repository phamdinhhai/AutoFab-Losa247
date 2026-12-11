'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import useSWR, { useSWRConfig } from 'swr';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { Button } from '@postmill-ai/react/form/button';
import { SetupStepper } from '@postmill-ai/frontend/components/setup/setup-stepper';
import { StepLlm } from '@postmill-ai/frontend/components/setup/steps/step-llm';
import { StepChannels } from '@postmill-ai/frontend/components/setup/steps/step-channels';

type BusinessGoalId = 'research' | 'ai_content' | 'fanpage' | 'automation';

const StepBusinessGoals: React.FC<{
  selectedGoal: BusinessGoalId;
  onSelectGoal: (goal: BusinessGoalId) => void;
}> = ({ selectedGoal, onSelectGoal }) => {
  const t = useT();

  const goals: Array<{ id: BusinessGoalId; title: string; desc: string }> = [
    {
      id: 'research',
      title: t('setup_goal_research_title', 'Market Intelligence'),
      desc: t(
        'setup_goal_research_desc',
        'Monitor authorized competitors, capture posts, and discover high-potential topics.'
      ),
    },
    {
      id: 'ai_content',
      title: t('setup_goal_ai_content_title', 'AI Content Creation'),
      desc: t(
        'setup_goal_ai_content_desc',
        'Generate original brand-aligned drafts in AI Content Studio.'
      ),
    },
    {
      id: 'fanpage',
      title: t('setup_goal_fanpage_title', 'Fanpage Management & Approval'),
      desc: t(
        'setup_goal_fanpage_desc',
        'Plan content calendar, enforce team approvals, and publish to Facebook Pages.'
      ),
    },
    {
      id: 'automation',
      title: t('setup_goal_automation_title', 'Marketing Automation'),
      desc: t(
        'setup_goal_automation_desc',
        'Configure recurring research sync and automated draft generation with daily limits.'
      ),
    },
  ];

  return (
    <div className="h-full overflow-y-auto px-[24px] py-[28px]">
      <div className="mx-auto max-w-[680px] flex flex-col gap-[18px]">
        <div className="flex flex-col gap-[6px]">
          <span className="text-[12px] font-[600] text-btnPrimaryAccent">
            {t('setup_step_1_of_3', 'Step 1 of 3 — Business Focus')}
          </span>
          <h2 className="text-[22px] font-[700] text-textColor">
            {t('setup_goal_heading', 'What would you like to start with?')}
          </h2>
          <p className="text-[13px] text-newTableText leading-relaxed">
            {t(
              'setup_goal_subheading',
              'Choose your primary marketing workflow. Every native module remains available anytime — advanced storage, media, shortlinks, and VPN can be configured later in Settings.'
            )}
          </p>
        </div>

        <div className="flex flex-col gap-[10px]">
          {goals.map((goal) => {
            const active = selectedGoal === goal.id;
            return (
              <button
                key={goal.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectGoal(goal.id)}
                className={`flex items-center justify-between gap-[14px] rounded-[16px] border px-[18px] py-[16px] text-start transition-all cursor-pointer ${
                  active
                    ? 'border-btnPrimary bg-boxFocused/60 shadow-xs'
                    : 'border-newTableBorder bg-newBgColorInner hover:bg-boxHover/50'
                }`}
              >
                <div className="flex flex-col gap-[3px]">
                  <span className="text-[14px] font-[600] text-textColor">{goal.title}</span>
                  <span className="text-[12px] text-newTableText">{goal.desc}</span>
                </div>
                <span
                  className={`h-[18px] w-[18px] shrink-0 rounded-full border-2 flex items-center justify-center ${
                    active ? 'border-btnPrimary bg-btnPrimary' : 'border-newTableBorder'
                  }`}
                >
                  {active && <span className="h-[6px] w-[6px] rounded-full bg-white" />}
                </span>
              </button>
            );
          })}
        </div>

        <div className="rounded-[12px] border border-newTableBorder bg-newBgColor px-[14px] py-[10px] text-[12px] text-newTableText">
          {t(
            'setup_keyfree_banner',
            'You can use Content Library, Brand Workspace, Calendar, Media Library, and Approval Center immediately without configuring an AI key.'
          )}
        </div>
      </div>
    </div>
  );
};

const CORE_STEP_COUNT = 3;

export function SetupWizard() {
  const t = useT();
  const fetch = useFetch();
  const router = useRouter();
  const { mutate: globalMutate } = useSWRConfig();

  // Setup configures org-level providers (owner/admin only). A member who lands here directly
  // can't complete the required LLM step (AI-config endpoints 403) — send them to the app
  // instead of a dead-end wizard. The layout gate already avoids force-redirecting members
  // here; this covers direct navigation / stale links.
  //
  // Gate on `isLoaded`, not `isResolved`: a FAILED /settings/roles/me (e.g. the backend
  // restarting mid-deploy) leaves the role unknown, and waiting for resolution used to
  // strand a member here forever. Ejecting is safe for a privileged user too — the layout
  // gate sends them back to /setup once the permissions fetch recovers and resolves.
  const permissions = usePermissions();
  const canCompleteSetup =
    permissions.isSuperAdmin || permissions.isOwner || permissions.isAdmin;
  useEffect(() => {
    if (permissions.isLoaded && !canCompleteSetup) {
      router.replace('/dashboard');
    }
  }, [permissions.isLoaded, canCompleteSetup, router]);

  // Restore the active step after an OAuth full-page round-trip (connecting a channel or an
  // OAuth short-link provider navigates the tab out to the provider and back; the gate then
  // returns the still-incomplete user to /setup, remounting this wizard). sessionStorage
  // survives same-tab navigation, so we resume on the step the user left instead of step 0.
  const [currentStep, setCurrentStep] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    const saved = window.sessionStorage.getItem('setup:step');
    const n = saved ? parseInt(saved, 10) : 0;
    return Number.isInteger(n) && n >= 0 && n < CORE_STEP_COUNT ? n : 0;
  });
  const [selectedGoal, setSelectedGoal] = useState<BusinessGoalId>('research');
  const [completedSteps, setCompletedSteps] = useState<Set<number>>(new Set());
  const [skippedSteps, setSkippedSteps] = useState<Set<number>>(new Set());
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  // Live, uncached active-provider signal reported by StepLlm's own SWR surface — the
  // authoritative gate source (the /dashboard/summary read below is Redis-cached 60s).
  const [llmActive, setLlmActive] = useState(false);

  const steps = useMemo(
    () => [
      { id: 'goals', label: t('setup_step_goals', '1. Workspace Focus') },
      { id: 'llm', label: t('setup_step_llm', '2. AI Assistant (Optional)') },
      { id: 'channels', label: t('setup_step_channels', '3. Social Channels (Optional)') },
    ],
    [t]
  );

  // The LLM step's first provider auto-activates synchronously on save (§3.5).
  // Rather than poll (which hammers the throttled /dashboard/summary), we
  // revalidate this once whenever the step reports a provider change — see
  // `handleProviderChange` passed into the active step below.
  const { data: summary, mutate: mutateSummary } = useSWR(
    '/dashboard/summary',
    useCallback(async (url: string) => (await fetch(url)).json(), [fetch]),
    {
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
    }
  );

  const handleProviderChange = useCallback(() => {
    mutateSummary();
  }, [mutateSummary]);

  // Persist the active step so it survives an OAuth round-trip / gate remount (see above).
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem('setup:step', String(currentStep));
    }
  }, [currentStep]);

  // Prefer the live surface signal; fall back to the (cached) summary so a returning user
  // resuming setup with an already-active provider still sees active status on first mount.
  const aiProviderActive = llmActive || !!summary?.aiProviderActive;
  const isLastStep = currentStep === steps.length - 1;
  // Key-free onboarding (GR-G21): workspace setup can always be completed without an AI key.
  // Non-AI workflows work immediately; AI features remain genuinely off until configured.
  const canFinish = true;

  const handleNext = useCallback(() => {
    setCompletedSteps((prev) => new Set(prev).add(currentStep));
    setCurrentStep((s) => Math.min(s + 1, steps.length - 1));
  }, [currentStep, steps.length]);

  const handleSkip = useCallback(() => {
    setSkippedSteps((prev) => new Set(prev).add(currentStep));
    setCompletedSteps((prev) => new Set(prev).add(currentStep));
    setCurrentStep((s) => Math.min(s + 1, steps.length - 1));
  }, [currentStep, steps.length]);

  const handleBack = useCallback(() => {
    setCurrentStep((s) => Math.max(s - 1, 0));
  }, []);

  const handleStepClick = useCallback((index: number) => {
    setCurrentStep(index);
  }, []);

  const finishSetup = useCallback(async () => {
    if (!canFinish) return;
    setFinishing(true);
    setFinishError(null);
    try {
      const res = await fetch('/settings/setup/complete', { method: 'POST' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || t('setup_complete_failed', 'Could not complete setup. Please try again — if it keeps failing, contact support@postmill.ai.'));
      }
      // CRITICAL: update the /user/self cache BEFORE navigating, otherwise the
      // LayoutComponent gate on /dashboard sees the stale setupCompleted:false
      // and bounces the user back to /setup.
      await globalMutate(
        '/user/self',
        (prev: any) => (prev ? { ...prev, setupCompleted: true } : prev),
        { revalidate: true }
      );
      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem('setup:step');
      }
      router.replace('/dashboard');
    } catch (err) {
      setFinishing(false);
      setFinishError(
        err instanceof Error ? err.message : t('setup_complete_failed', 'Could not complete setup. Please try again — if it keeps failing, contact support@postmill.ai.')
      );
    }
  }, [canFinish, fetch, globalMutate, router, t]);

  return (
    <div className="flex flex-col h-full">
      <div className="shrink-0 px-[24px] pt-[20px] pb-[16px] border-b border-newBorder flex flex-wrap items-center justify-between gap-[12px]">
        <div>
          <h1 className="text-[22px] font-[700] text-textColor">
            {t('setup_title', "Welcome — let's set up your workspace")}
          </h1>
          <p className="text-[13px] text-newTableText mt-[4px] max-w-[720px] leading-[1.5]">
            {t(
              'setup_intro_optional',
              'A quick 3-step business setup. Every connection is optional — skip anytime and configure later in Integration Center or Settings.'
            )}
          </p>
        </div>
        <Link
          href="/settings"
          className="text-[12px] font-[500] text-btnPrimaryAccent hover:underline"
        >
          {t('setup_advanced_in_settings', 'Advanced setup (Storage, Media, Import, VPN) in Settings →')}
        </Link>
      </div>

      <SetupStepper
        steps={steps}
        currentStep={currentStep}
        completedSteps={completedSteps}
        skippedSteps={skippedSteps}
        onStepClick={handleStepClick}
      />

      <div className="flex-1 min-h-0 overflow-hidden">
        {currentStep === 0 && (
          <StepBusinessGoals selectedGoal={selectedGoal} onSelectGoal={setSelectedGoal} />
        )}
        {currentStep === 1 && (
          <StepLlm onProviderChange={handleProviderChange} onActiveChange={setLlmActive} />
        )}
        {currentStep === 2 && <StepChannels />}
      </div>

      {finishError && (
        <div className="shrink-0 px-[24px] py-[8px] bg-red-500/10 border-t border-red-500/20 text-red-500 text-[13px]">
          {finishError}
        </div>
      )}

      <div className="shrink-0 h-[64px] px-[24px] border-t border-newBorder flex items-center justify-between bg-primary">
        <div className="flex items-center gap-[20px]">
          <Button
            type="button"
            onClick={handleBack}
            disabled={currentStep === 0}
            className="bg-transparent! border border-newTableBorder text-textColor! hover:bg-boxHover"
          >
            {t('back', 'Back')}
          </Button>
          <div className="flex items-center gap-[16px] text-[12px]">
            <a
              href="https://docs.postmill.ai/user-guide/first-run-setup"
              target="_blank"
              rel="noopener noreferrer"
              className="text-btnPrimaryAccent hover:underline"
            >
              {t('setup_help_guide', 'Need help? Read the setup guide')} ↗
            </a>
            <a
              href="mailto:support@postmill.ai"
              className="text-btnPrimaryAccent hover:underline"
            >
              {t('setup_help_support', 'Contact support')}
            </a>
          </div>
        </div>

        <div className="flex items-center gap-[12px]">
          {!isLastStep && (
            <Button
              type="button"
              onClick={handleSkip}
              className="bg-transparent! border border-newTableBorder text-textColor! hover:bg-boxHover"
            >
              {currentStep === 1 && !aiProviderActive
                ? t('setup_skip_for_later', 'Skip, set up later')
                : t('skip', 'Skip')}
            </Button>
          )}

          {canFinish && (
            <Button
              type="button"
              onClick={finishSetup}
              disabled={finishing}
              className="bg-btnPrimary text-white"
            >
              {finishing
                ? t('finishing', 'Finishing...')
                : t('finish_setup', 'Finish setup')}
            </Button>
          )}

          {!isLastStep && (
            <Button
              type="button"
              onClick={handleNext}
              className="bg-btnPrimary text-white"
            >
              {t('next', 'Next')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
