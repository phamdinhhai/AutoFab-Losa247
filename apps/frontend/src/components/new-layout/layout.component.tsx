'use client';

import React, { ReactNode, useCallback, useState, useRef, useEffect } from 'react';
import { Logo } from '@postmill-ai/frontend/components/new-layout/logo';
import { Wordmark } from '@postmill-ai/frontend/components/new-layout/wordmark';
import { UserAvatarMenu } from '@postmill-ai/frontend/components/new-layout/user-avatar-menu';
import { jakartaSans } from '@postmill-ai/frontend/components/new-layout/jakarta-sans';
const ModeComponent = dynamic(
  () => import('@postmill-ai/frontend/components/layout/mode.component'),
  {
    ssr: false,
  }
);

import clsx from 'clsx';
import dynamic from 'next/dynamic';
import { useFetch } from '@postmill-ai/helpers/utils/custom.fetch';
import { useVariables } from '@postmill-ai/react/helpers/variable.context';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import Link from 'next/link';
import useSWR, { useSWRConfig } from 'swr';
import { CheckPayment } from '@postmill-ai/frontend/components/layout/check.payment';
import { ToolTip } from '@postmill-ai/frontend/components/layout/top.tip';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { ShowLinkedinCompany } from '@postmill-ai/frontend/components/launches/helpers/linkedin.component';
import { MediaSettingsLayout } from '@postmill-ai/frontend/components/launches/helpers/media.settings.component';
import { Toaster } from '@postmill-ai/react/toaster/toaster';
import { ShowPostSelector } from '@postmill-ai/frontend/components/post-url-selector/post.url.selector';
import { NewSubscription } from '@postmill-ai/frontend/components/layout/new.subscription';
import { Support } from '@postmill-ai/frontend/components/layout/support';
import { ContinueProvider } from '@postmill-ai/frontend/components/layout/continue.provider';
import { ContextWrapper } from '@postmill-ai/frontend/components/layout/user.context';
import { CopilotProvider } from '@postmill-ai/frontend/components/layout/copilot.provider';
import { MantineWrapper } from '@postmill-ai/react/helpers/mantine.wrapper';
import { AnnouncementBanner } from '@postmill-ai/frontend/components/layout/announcement.banner';
import { Title } from '@postmill-ai/frontend/components/layout/title';
import { isMarketingCoreNavigation, useMenuItem } from '@postmill-ai/frontend/components/layout/top.menu';
import { WorkspaceSidebar } from '@postmill-ai/frontend/components/new-layout/workspace-sidebar';
import { useSidebarCollapse } from '@postmill-ai/frontend/components/layout/use-sidebar-collapse';
import { CommandPalette } from '@postmill-ai/frontend/components/ui/command-palette';
import { ChromeExtensionComponent } from '@postmill-ai/frontend/components/layout/chrome.extension.component';
import NotificationComponent from '@postmill-ai/frontend/components/notifications/notification.component';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { OrganizationSelector } from '@postmill-ai/frontend/components/layout/organization.selector';
import { StreakComponent } from '@postmill-ai/frontend/components/layout/streak.component';
import { PreConditionComponent } from '@postmill-ai/frontend/components/layout/pre-condition.component';
import { AttachToFeedbackIcon } from '@postmill-ai/frontend/components/new-layout/sentry.feedback.component';
import { FirstBillingComponent } from '@postmill-ai/frontend/components/billing/first.billing.component';
import { TrialTracker } from '@postmill-ai/frontend/components/layout/gtm.component';
import { usePermissions } from '@postmill-ai/frontend/components/layout/use-permissions';
import { BottomTabBar } from '@postmill-ai/frontend/components/new-layout/bottom-tab-bar';
import { useModals } from '@postmill-ai/frontend/components/layout/new-modal';
import { useAddProvider } from '@postmill-ai/frontend/components/launches/add.provider.component';
import { usePreferredLanguageSync } from '@postmill-ai/frontend/components/layout/use-preferred-language-sync';

// Lazy — only loaded when "New Campaign" is actually chosen (keeps the campaign-modal
// dependency graph out of the global layout bundle).
const CreateEditCampaignModal = dynamic(
  () =>
    import(
      '@postmill-ai/frontend/components/campaigns/index/create-edit-campaign.modal'
    ).then((m) => m.CreateEditCampaignModal),
  { ssr: false }
);

// Lazy — the CSV bulk-import surface is only pulled in when "Bulk Import" is chosen.
const BulkImport = dynamic(
  () =>
    import('@postmill-ai/frontend/components/composer/bulk/bulk.import').then(
      (m) => m.BulkImport
    ),
  { ssr: false }
);

const retiredSettings = [
  '/billing', '/agents', '/settings/autopost', '/settings/broadcast', '/settings/comms',
  '/settings/content/ai-media', '/settings/content/content-packs', '/settings/content/media-defaults',
  '/settings/developers', '/settings/subscription', '/settings/templates',
];

function marketingCoreRouteFallback(path: string) {
  if (path === '/posts/post' || path.startsWith('/posts/post/')) return '/studio';
  if (path === '/media' || path.startsWith('/media/')) return '/files';
  if (retiredSettings.some((route) => path === route || path.startsWith(route + '/'))) return '/settings';
  return null;
}

function marketingCoreBreadcrumb(
  path: string,
  t: ReturnType<typeof useT>,
): { parentHref: string; parentLabel: string; currentLabel: string } | null {
  if (path === '/my-work' || path.startsWith('/my-work/')) {
    return {
      parentHref: '/dashboard',
      parentLabel: t('home', 'Home'),
      currentLabel: t('my_work_title', 'My Work'),
    };
  }
  if (path === '/briefs' || path.startsWith('/briefs/')) {
    return {
      parentHref: '/campaigns',
      parentLabel: t('campaigns', 'Campaigns'),
      currentLabel: t('brief_library', 'Content briefs'),
    };
  }
  if (path === '/studio' || path.startsWith('/studio/')) {
    return {
      parentHref: '/library',
      parentLabel: t('nav_content_library', 'Content Library'),
      currentLabel: t('nav_ai_studio', 'AI Content Studio'),
    };
  }
  if (path === '/files' || path.startsWith('/files/')) {
    return {
      parentHref: '/library',
      parentLabel: t('nav_content_library', 'Content Library'),
      currentLabel: t('files', 'Media Library'),
    };
  }
  if (path === '/integrations-hub' || path.startsWith('/integrations-hub/')) {
    return {
      parentHref: '/settings',
      parentLabel: t('settings', 'Settings'),
      currentLabel: t('nav_integrations', 'Integration Center'),
    };
  }
  if (path === '/automation' || path.startsWith('/automation/')) {
    return {
      parentHref: '/settings',
      parentLabel: t('settings', 'Settings'),
      currentLabel: t('nav_automation', 'Automation Center'),
    };
  }
  return null;
}

export const LayoutComponent = ({ children }: { children: ReactNode }) => {
  const fetch = useFetch();
  const t = useT();

  const { billingEnabled, isGeneral } = useVariables();

  // Feedback icon component attaches Sentry feedback to a top-bar icon when DSN is present
  const searchParams = useSearchParams();
  const load = useCallback(
    async (path: string) => {
      const res = await fetch(path);
      // Without this check a non-2xx body (notably the throttler's
      // `{"statusCode":429,...}`) is parsed as the user object; `setupCompleted`
      // is then `undefined` and the layout ejects a perfectly healthy user to
      // /setup. Throwing keeps `user` undefined and lets SWR retry instead.
      if (!res.ok) {
        throw new Error(`Failed to load ${path}: ${res.status}`);
      }
      return await res.json();
    },
    [fetch]
  );
  const {
    data: user,
    error: userError,
    mutate,
  } = useSWR('/user/self', load, {
    revalidateOnFocus: false,
    revalidateOnReconnect: true,
    revalidateIfStale: false,
    refreshWhenOffline: false,
    refreshWhenHidden: false,
    // Same ride-out-a-restart budget as /settings/roles/me (use-permissions):
    // the app-wide default of 3 retries can be exhausted by a deploy's backend
    // restart, after which only the manual Retry button below would recover.
    errorRetryCount: 10,
  });
  usePreferredLanguageSync(user, fetch);

  const router = useRouter();
  const pathname = usePathname();
  // The header wordmark shows ONLY on the dashboard route (other pages show their
  // own <Title/> in the header instead).
  const isDashboard = pathname === '/dashboard';
  // Only gate once `user` has loaded. `!user?.setupCompleted` is truthy while the
  // SWR request is still in flight (user === undefined), which would redirect to
  // /setup on every reload before we even know the real value.
  //
  // Setup configures org-level providers (AI/channels/…) — an owner/admin concern. A member
  // CANNOT complete the required LLM step (the AI-config endpoints 403), so forcing them onto
  // /setup is a dead-end. Only redirect users who can actually finish it; everyone else
  // proceeds into the app, which runs in the existing no-AI state until an admin configures a
  // provider. Wait for permissions to resolve before deciding, so a member is never trapped.
  const permissions = usePermissions();
  const { collapsed: sidebarCollapsed, toggle: toggleSidebar } = useSidebarCollapse(
    'workspace-sidebar-collapsed',
  );
  const { groups: navGroups = [] } = useMenuItem(user?.productProfile);
  const marketingCoreNavigation = isMarketingCoreNavigation(user?.productProfile);
  const routeFallback = marketingCoreNavigation ? marketingCoreRouteFallback(pathname) : null;
  const canCreatePost = !permissions.isResolved || permissions.hasPermission('posts', 'create');
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const paletteItems = React.useMemo(
    () => [
      ...navGroups.flatMap((g) =>
        g.items.map((item) => ({
          id: `nav-${item.path}`,
          label: item.name,
          section: g.label,
          href: item.path,
          keywords: item.keywords,
        })),
      ),
      ...(marketingCoreNavigation ? [
        ...(canCreatePost ? [
          {
            id: 'nav-my-work',
            label: t('my_work_title', 'My Work'),
            section: t('nav_group_workbench', 'Workbench'),
            href: '/my-work',
            keywords: 'my work assigned tasks slots viec cua toi',
          },
          {
            id: 'nav-briefs',
            label: t('brief_library', 'Content briefs'),
            section: t('nav_group_strategy', 'Strategy'),
            href: '/briefs',
            keywords: 'briefs strategy research ke hoach',
          },
          {
            id: 'nav-files',
            label: t('files', 'Media Library'),
            section: t('nav_group_execution', 'Execution'),
            href: '/files',
            keywords: 'files media drive images videos thu vien media',
          },
        ] : []),
        ...((!permissions.isResolved || permissions.hasPermission('settings', 'read')) ? [
          {
            id: 'nav-integrations-hub',
            label: t('nav_integrations', 'Integration Center'),
            section: t('nav_group_management', 'Management'),
            href: '/integrations-hub',
            keywords: 'integrations facebook drive openrouter clipper ket noi',
          },
          {
            id: 'nav-automation',
            label: t('nav_automation', 'Automation Center'),
            section: t('nav_group_management', 'Management'),
            href: '/automation',
            keywords: 'automation rules schedule tu dong hoa',
          },
        ] : []),
      ] : []),
      ...(canCreatePost ? [{
        id: 'quick-new-post',
        label: t('new_post', 'New Post'),
        section: t('quick_actions', 'Quick Actions'),
        href: marketingCoreNavigation ? '/studio' : '/posts/post',
        keywords: 'create compose draft bai viet moi',
      }] : []),
      ...(!marketingCoreNavigation ? [{
        id: 'quick-studio',
        label: t('open_ai_studio', 'Open AI Content Studio'),
        section: t('quick_actions', 'Quick Actions'),
        href: '/studio',
        keywords: 'ai writer generate content',
      }] : []),
    ],
    [canCreatePost, marketingCoreNavigation, navGroups, permissions, t],
  );
  const canCompleteSetup =
    permissions.isSuperAdmin || permissions.isOwner || permissions.isAdmin;
  const setupIncomplete = !!user && !user.setupCompleted;
  const mustSetup = setupIncomplete && permissions.isResolved && canCompleteSetup;

  useEffect(() => {
    if (mustSetup) {
      router.replace('/setup');
    }
  }, [mustSetup, router]);

  if (!user) {
    // SWR has run out of retries (a throttled or otherwise failing /user/self).
    // Offer a way back instead of leaving the user on a permanently blank page.
    if (userError) {
      return (
        <div
          className={clsx(
            'min-h-screen flex flex-col gap-[12px] items-center justify-center text-newTextColor',
            jakartaSans.className
          )}
        >
          <div className="text-[14px]">
            {t(
              'could_not_load_your_account',
              'We could not load your account. Please try again.'
            )}
          </div>
          <button
            type="button"
            onClick={() => mutate()}
            className="h-[36px] px-[16px] rounded-[8px] border border-newTableBorder hover:bg-boxHover text-[13px]"
          >
            {t('retry', 'Retry')}
          </button>
        </div>
      );
    }
    return null;
  }
  // Hold rendering while setup is incomplete and we don't yet know the role — avoids briefly
  // flashing the app to someone who is about to be redirected to /setup. Gate on `isLoaded`,
  // not `isResolved`: a failed /settings/roles/me (e.g. throttled) leaves `isResolved` false
  // forever, which used to blank the page permanently. Once the lookup has settled either way
  // we render the app — an unresolvable role simply can't complete setup.
  if (setupIncomplete && !permissions.isLoaded) return null;
  if (mustSetup) return null;

  return (
    <ContextWrapper user={user}>
      <CopilotProvider>
        <MantineWrapper>
          <ToolTip />
          <Toaster />
          <TrialTracker />
          <CheckPayment
            check={searchParams.get('check') || ''}
            providerRef={searchParams.get('subscription_id') || searchParams.get('ref') || undefined}
            mutate={mutate}
          >
            <ShowLinkedinCompany />
            <MediaSettingsLayout />
            <ShowPostSelector />
            <PreConditionComponent />
            <NewSubscription />
            <ContinueProvider />
            <div
              className={clsx(
                'flex flex-col min-h-screen min-w-full bg-newBgColor text-newTextColor mobile:pb-[72px]',
                jakartaSans.className
              )}
            >
              {!marketingCoreNavigation && user.tier === 'FREE' && isGeneral && billingEnabled ? (
                <FirstBillingComponent />
              ) : (
                <>
                  <AnnouncementBanner />
                  <CommandPalette
                    open={paletteOpen}
                    onClose={() => setPaletteOpen(false)}
                    items={paletteItems}
                  />
                  <div className="flex-1 flex min-w-0">
                    <Support />
                    <WorkspaceSidebar
                      collapsed={sidebarCollapsed}
                      onToggleCollapse={toggleSidebar}
                      createAction={
                        marketingCoreNavigation ? (
                          <CreateMenu variant="sidebar" collapsed={sidebarCollapsed} />
                        ) : undefined
                      }
                    />
                    <div className="flex-1 min-w-0 flex flex-col blurMe">
                      <header className="sticky top-0 z-40 flex h-[60px] items-center justify-between gap-[12px] border-b border-newTableBorder bg-newBgColorInner/95 px-[16px] lg:px-[24px] backdrop-blur-xs">
                        <div className="flex flex-1 items-center gap-[10px] min-w-0">
                          <Link
                            href="/"
                            aria-label={t('home', 'Home')}
                            className="mobile:flex hidden items-center gap-[8px] shrink-0"
                          >
                            <Logo size={30} />
                            {isDashboard && (
                              <Wordmark height={22} className="text-textColor" />
                            )}
                          </Link>
                          {isDashboard && (
                            <Link
                              href="/"
                              aria-label={t('home', 'Home')}
                              className="mobile:hidden flex shrink-0"
                            >
                              <Wordmark height={24} className="text-textColor" />
                            </Link>
                          )}
                          {!isDashboard && <Title />}
                        </div>

                        <div className="flex items-center gap-[10px] text-textItemBlur">
                          <button
                            type="button"
                            onClick={() => setPaletteOpen(true)}
                            aria-label={t('cmd_palette_trigger', 'Search workspace (Ctrl+K)')}
                            className="hidden md:flex h-[34px] w-[220px] lg:w-[260px] items-center justify-between gap-[8px] rounded-[8px] border border-newTableBorder bg-newBgColor px-[10px] text-[12px] text-newTableText hover:border-btnPrimary/40 hover:text-textColor transition-colors"
                          >
                            <span className="inline-flex items-center gap-[6px] truncate">
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <circle cx="11" cy="11" r="8" />
                                <path d="m21 21-4.3-4.3" />
                              </svg>
                              <span className="truncate">{t('search_workspace_short', 'Search workspace...')}</span>
                            </span>
                            <kbd className="rounded-[5px] border border-newTableBorder bg-newBgColorInner px-[5px] py-[1px] text-[10px] font-mono">
                              Ctrl K
                            </kbd>
                          </button>

                          <div className="contents mobile:hidden">
                            <div className="flex items-center justify-center w-[34px] h-[34px]">
                              <StreakComponent />
                            </div>
                            <OrganizationSelector />
                            <div className="w-px h-[20px] bg-blockSeparator" />
                            <div className="hover:text-newTextColor flex items-center justify-center w-[34px] h-[34px] rounded-[8px] hover:bg-boxHover">
                              <ModeComponent />
                            </div>
                            <div className="flex items-center justify-center w-[34px] h-[34px] empty:hidden">
                              <ChromeExtensionComponent />
                            </div>
                            <div className="flex items-center justify-center w-[34px] h-[34px] empty:hidden">
                              <AttachToFeedbackIcon />
                            </div>
                          </div>
                          {!marketingCoreNavigation && <CreateMenu />}
                          <div className="flex items-center justify-center w-[34px] h-[34px]">
                            <NotificationComponent />
                          </div>
                          <div className="flex items-center justify-center w-[34px] h-[34px]">
                            <UserAvatarMenu />
                          </div>
                        </div>
                      </header>
                      <main className="flex-1 min-w-0">
                        {marketingCoreNavigation && !routeFallback && (() => {
                          const crumb = marketingCoreBreadcrumb(pathname, t);
                          if (!crumb) return null;
                          return (
                            <nav
                              aria-label={t('breadcrumb', 'Breadcrumb')}
                              className="flex items-center gap-[6px] border-b border-newTableBorder/60 bg-newBgColor px-[16px] lg:px-[24px] py-[8px] text-[12px] text-newTableText"
                            >
                              <Link
                                href={crumb.parentHref}
                                className="font-[500] text-btnPrimaryAccent hover:underline"
                              >
                                {crumb.parentLabel}
                              </Link>
                              <span aria-hidden="true">/</span>
                              <span className="font-[600] text-textColor truncate">
                                {crumb.currentLabel}
                              </span>
                            </nav>
                          );
                        })()}
                        {routeFallback ? (
                          <div data-testid="profile-route-unavailable" className="m-4 rounded-xl border border-newTableBorder bg-newBgColorInner p-4">
                            <h1 className="text-lg font-semibold">{t('profile_route_unavailable', 'This feature is unavailable in this workspace')}</h1>
                            <Link className="mt-2 inline-block text-btnPrimaryAccent underline" href={routeFallback}>
                              {routeFallback === '/files'
                                ? t('my_files_tab', 'My Files')
                                : routeFallback === '/studio'
                                  ? t('new_post', 'New Post')
                                  : t('settings', 'Settings')}
                            </Link>
                          </div>
                        ) : children}
                      </main>
                    </div>
                  </div>
                  <BottomTabBar />
                </>
              )}
            </div>
          </CheckPayment>
        </MantineWrapper>
      </CopilotProvider>
    </ContextWrapper>
  );
};

// GitHub-style "create" control. The desktop header shows a bordered "+" button (with a caret)
// that opens a dropdown of these actions; on mobile — where the header "+" is hidden — the same
// rows live in the avatar menu. New Post / New Design are plain navigations; New Campaign opens
// the shared campaign modal; New Channel (admin-only) opens the add-channel flow.
const createMenuRow =
  'w-full flex items-center gap-[10px] px-[14px] py-[8px] text-[13px] text-textColor hover:bg-boxHover text-start';

const useCreateActions = () => {
  const t = useT();
  const modals = useModals();
  const { mutate } = useSWRConfig();
  const addChannel = useAddProvider(() => mutate('/integrations'), false);

  const openCampaign = useCallback(() => {
    modals.openModal({
      title: t('new_campaign', 'New Campaign'),
      withCloseButton: true,
      children: (
        <CreateEditCampaignModal
          editing={null}
          onDone={() => {
            modals.closeAll();
            mutate('/campaigns');
          }}
        />
      ),
    });
  }, [modals, mutate, t]);

  const openBulkImport = useCallback(() => {
    modals.openModal({
      title: t('bulk_import', 'Bulk Import'),
      withCloseButton: true,
      children: <BulkImport />,
    });
  }, [modals, t]);

  return { openCampaign, openChannel: addChannel, openBulkImport };
};

// The create actions as a list of menu rows, shared by the desktop "+" dropdown and the mobile
// avatar menu. `onSelect` closes the host menu; `showChannel` gates the admin-only channel row.
const CreateMenuItems: React.FC<{ onSelect?: () => void; showChannel: boolean }> = ({
  onSelect,
  showChannel,
}) => {
  const t = useT();
  const { openCampaign, openChannel, openBulkImport } = useCreateActions();
  const marketingCoreNavigation = isMarketingCoreNavigation(useUser()?.productProfile);
  const permissions = usePermissions();
  const canCreate = (resource: 'posts' | 'media' | 'campaigns') =>
    !permissions.isResolved || permissions.hasPermission(resource, 'create');
  return (
    <>
      {!marketingCoreNavigation && <a
        href="/studio"
        role="menuitem"
        onClick={onSelect}
        className={createMenuRow}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="text-aiAccent">
          <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z" />
        </svg>
        {t('nav_ai_studio', 'AI Content Studio')}
      </a>}
      {canCreate('posts') && <a
        href={marketingCoreNavigation ? '/studio' : '/posts/post'}
        role="menuitem"
        onClick={onSelect}
        className={createMenuRow}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
        {t('new_post', 'New Post')}
      </a>}
      {marketingCoreNavigation && canCreate('posts') && <Link
        href="/briefs"
        role="menuitem"
        onClick={onSelect}
        className={createMenuRow}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
        {t('brief_new', 'New brief')}
      </Link>}
      {marketingCoreNavigation && canCreate('media') && <Link
        href="/files"
        role="menuitem"
        onClick={onSelect}
        className={createMenuRow}
      >
        {t('upload', 'Upload')}
      </Link>}
      {!marketingCoreNavigation && canCreate('posts') && <button
        type="button"
        role="menuitem"
        onClick={() => {
          onSelect?.();
          openBulkImport();
        }}
        className={createMenuRow}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M14 3v4a1 1 0 0 0 1 1h4" />
          <path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2Z" />
          <path d="M12 18v-6" />
          <path d="m9 15 3 3 3-3" />
        </svg>
        {t('bulk_import', 'Bulk Import')}
      </button>}
      {canCreate('campaigns') && <button
        type="button"
        role="menuitem"
        onClick={() => {
          onSelect?.();
          openCampaign();
        }}
        className={createMenuRow}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m3 11 18-5v12L3 14v-3Z" />
          <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
        </svg>
        {t('new_campaign', 'New Campaign')}
      </button>}
      {!marketingCoreNavigation && <a
        href="/media/designer"
        role="menuitem"
        onClick={onSelect}
        className={createMenuRow}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <circle cx="9" cy="9" r="2" />
          <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
        </svg>
        {t('new_design', 'New Design')}
      </a>}
      {showChannel && (
        marketingCoreNavigation ? (
          <Link
            href="/integrations-hub"
            role="menuitem"
            onClick={onSelect}
            className={createMenuRow}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="16" />
              <line x1="8" y1="12" x2="16" y2="12" />
            </svg>
            {t('new_channel', 'New Channel')}
          </Link>
        ) : (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onSelect?.();
              openChannel();
            }}
            className={createMenuRow}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="16" />
              <line x1="8" y1="12" x2="16" y2="12" />
            </svg>
            {t('new_channel', 'New Channel')}
          </button>
        )
      )}
    </>
  );
};

const CreateMenu: React.FC<{ variant?: 'header' | 'sidebar'; collapsed?: boolean }> = ({
  variant = 'header',
  collapsed = false,
}) => {
  const t = useT();
  const permissions = usePermissions();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [open]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    if (open) {
      document.addEventListener('keydown', handleKeyDown);
      return () => document.removeEventListener('keydown', handleKeyDown);
    }
  }, [open]);

  const isSidebar = variant === 'sidebar';

  return (
    <div className={clsx('relative', isSidebar && !collapsed && 'w-full')} ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-haspopup={true}
        aria-label={t('create_new', 'Create new')}
        title={t('create_new', 'Create new')}
        className={
          isSidebar
            ? clsx(
                'inline-flex items-center justify-center gap-[8px] rounded-[16px] bg-btnPrimary text-white font-[600] text-[13px] shadow-xs hover:bg-btnPrimaryHover transition-colors',
                collapsed ? 'h-[42px] w-[42px]' : 'h-[44px] w-full px-[16px] justify-between',
              )
            : 'flex items-center gap-[5px] h-[34px] px-[10px] rounded-[8px] bg-btnPrimary text-white hover:bg-btnPrimaryHover transition-colors text-[12px] font-[600]'
        }
      >
        <span className="inline-flex items-center gap-[8px]">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          {isSidebar && !collapsed && (
            <span>{t('workspace_quick_create', 'Create new')}</span>
          )}
        </span>
        {(!isSidebar || !collapsed) && (
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        )}
      </button>
      {open && (
        <div
          className={clsx(
            'absolute w-[224px] bg-newBgColorInner border border-newTableBorder rounded-[10px] shadow-lg z-300 py-[4px]',
            isSidebar ? 'left-0 top-[48px]' : 'right-0 top-[40px]',
          )}
          role="menu"
        >
          <CreateMenuItems
            onSelect={() => setOpen(false)}
            showChannel={permissions.isAdmin}
          />
        </div>
      )}
    </div>
  );
};


