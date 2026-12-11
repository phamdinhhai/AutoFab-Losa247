'use client';

import { FC, useCallback, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import dayjs from 'dayjs';
import { orderBy } from 'lodash';
import { CalendarWeekProvider } from '@postmill-ai/frontend/components/launches/calendar.context';
import { useCalendar } from '@postmill-ai/frontend/components/launches/calendar';
import { pushAgentUiContext } from '@postmill-ai/frontend/components/agent/agent-context-bridge';
import { Filters } from '@postmill-ai/frontend/components/launches/filters';
import { LoadingComponent } from '@postmill-ai/frontend/components/layout/loading';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useToaster } from '@postmill-ai/react/toaster/toaster';
import { useFireEvents } from '@postmill-ai/helpers/utils/use.fire.events';
import { Calendar } from './calendar';
import { DNDProvider } from '@postmill-ai/frontend/components/launches/helpers/dnd.provider';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';
import { useIntegrationList } from '@postmill-ai/frontend/components/launches/helpers/use.integration.list';
import { useAddProvider } from '@postmill-ai/frontend/components/launches/add.provider.component';
import { useModals } from '@postmill-ai/frontend/components/layout/new-modal';

// Kept as a shared export — imported by agents/agent.tsx.
export const SVGLine = () => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="5"
      height="52"
      viewBox="0 0 5 52"
      fill="none"
      className="rtl:rotate-180"
    >
      <path
        d="M0.5 4C0.5 1.79086 2.29086 0 4.5 0V52C2.29086 52 0.5 50.2091 0.5 48V4Z"
        fill="url(#paint0_linear_1930_1119)"
      />
      <path
        d="M0.5 4C0.5 1.79086 2.29086 0 4.5 0V52C2.29086 52 0.5 50.2091 0.5 48V4Z"
        fill="url(#paint1_radial_1930_1119)"
      />
      <defs>
        <linearGradient
          id="paint0_linear_1930_1119"
          x1="-7"
          y1="-27.7727"
          x2="-2.58929"
          y2="-28.6843"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#662FDA" />
          <stop offset="1" stopColor="#5720CB" />
        </linearGradient>
        <radialGradient
          id="paint1_radial_1930_1119"
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(1.19333 7.45342) rotate(21.2064) scale(16.1503 188.627)"
        >
          <stop stopColor="#8C66FF" />
          <stop offset="1" stopColor="#8C66FF" stopOpacity="0" />
        </radialGradient>
      </defs>
    </svg>
  );
};

// Producer for the `/agents` view context (2.3): while the launches calendar is
// mounted, expose the current week + the ids of the posts on screen so the agent
// ("move this to Monday") can resolve them later. The producer never co-mounts
// with the agent chat, so on unmount the snapshot is KEPT and flagged stale
// (`leftViewAt`) as the user's last-viewed context, not deleted.
const LaunchesAgentContext: FC = () => {
  const { startDate, endDate, posts } = useCalendar();
  const visiblePostIds = useMemo(
    () => (posts || []).map((p) => p.id).slice(0, 50),
    [posts]
  );
  useEffect(() => {
    return pushAgentUiContext({
      view: 'launches',
      calendarWeek: `${startDate}/${endDate}`,
      visiblePostIds,
    });
  }, [startDate, endDate, visiblePostIds]);
  return null;
};

/**
 * `/posts?post=<id>` — a shareable URL for one post, which the calendar had no
 * way to express. The dashboard's schedule chips link here.
 *
 * The modal is lazy-loaded at open time (same reason as the inbox card: a static
 * import pulls the whole composer tree into this bundle), and the param is
 * dropped once opened so closing the modal doesn't leave a URL that reopens it.
 */
const PostDeepLink: FC = () => {
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const modal = useModals();
  const postId = search.get('post');
  const openedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!postId || openedFor.current === postId) return;
    openedFor.current = postId;
    let cancelled = false;
    (async () => {
      const { PostDetailModal } = await import(
        '@postmill-ai/frontend/components/launches/post-detail/post.detail.modal'
      );
      if (cancelled) return;
      modal.openModal({
        title: '',
        closeOnClickOutside: true,
        closeOnEscape: true,
        withCloseButton: false,
        flush: true,
        classNames: { modal: 'w-[100%] max-w-[1100px] text-textColor' },
        children: <PostDetailModal postId={postId} />,
        size: '80%',
      });
      router.replace(pathname, { scroll: false });
    })();
    return () => {
      cancelled = true;
    };
  }, [postId, modal, router, pathname]);

  return null;
};

export const LaunchesComponent = () => {
  const search = useSearchParams();
  const toast = useToaster();
  const fireEvents = useFireEvents();
  const t = useT();
  const { isLoading, data: integrationsRaw, mutate, error } = useIntegrationList();
  const addChannel = useAddProvider(() => mutate(), false);
  // Guard at the consumer: `integrations` is iterated in a render `useMemo`
  // (`orderBy`), so a non-array value (error/edge response) throws during render
  // and white-screens the page. Coerce to an array so usage is always safe.
  const integrations: any[] = Array.isArray(integrationsRaw)
    ? integrationsRaw
    : [];

  const sortedIntegrations = useMemo(() => {
    return orderBy(
      integrations,
      ['type', 'disabled', 'identifier'],
      ['desc', 'asc', 'asc']
    );
  }, [integrations]);

  const isSameOrigin = useCallback((opener: Window | null) => {
    // Reading `.location.origin` on a cross-origin window throws a SecurityError
    // (a throwing getter is NOT guarded by optional chaining) — swallow it and
    // treat cross-origin as "not same origin" so the calendar never crashes.
    try {
      return !!opener && opener.location.origin === window.location.origin;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    if (search.get('msg')) {
      toast.show(search.get('msg')!, 'success');
      if (isSameOrigin(window.opener)) {
        window.opener.postMessage(
          {
            msg: search.get('msg')!,
            success: false,
          },
          window.location.origin
        );
      }
    }
    if (search.get('added')) {
      fireEvents('channel_added');
      if (isSameOrigin(window.opener)) {
        window.opener.postMessage(
          {
            msg: t('channel_added', 'Channel added'),
            success: true,
          },
          window.location.origin
        );
      }
    }
    // Only auto-close when we were opened as an OAuth popup carrying a result
    // (`msg`/`added`); a normal opener (e.g. a same-tab navigation) must not
    // close the calendar out from under the user.
    if (window.opener && (search.get('msg') || search.get('added'))) {
      window.close();
    }
  }, [search, toast, fireEvents, t, isSameOrigin]);

  if (isLoading) {
    return (
      <div className="bg-newBgColorInner p-[20px] flex flex-1 flex-col gap-[15px] transition-all items-center justify-center">
        <LoadingComponent />
      </div>
    );
  }

  return (
    <DNDProvider>
      <CalendarWeekProvider integrations={sortedIntegrations}>
        <LaunchesAgentContext />
        <PostDeepLink />
        <div className="bg-newBgColorInner flex-1 flex-col flex p-[20px] mobile:p-[12px] gap-[12px]">
          {error ? (
            <div className="flex-1 flex items-center justify-center">
              <div className="flex flex-col gap-[12px] text-center p-[16px]">
                <div className="text-red-500 text-[14px] font-[500]">
                  {t('could_not_load_channels', "Couldn't load channels")}
                </div>
                <div className="text-[12px] text-textColor">
                  {t(
                    'retry_or_check_connection',
                    'Check your connection and retry'
                  )}
                </div>
                <div>
                  <button
                    onClick={() => mutate()}
                    className="bg-btnPrimary text-white px-[24px] py-[8px] rounded-[8px] text-[12px] cursor-pointer"
                  >
                    {t('retry', 'Retry')}
                  </button>
                </div>
              </div>
            </div>
          ) : sortedIntegrations.length === 0 ? (
            <div className="flex-1 flex flex-col gap-[16px]">
              {/* Banner + Quick Actions when no publishing channels are connected (§29 P0) */}
              <div className="flex flex-wrap items-center justify-between gap-[12px] rounded-[16px] border border-btnPrimary/25 bg-boxFocused/50 px-[18px] py-[14px]">
                <div className="flex flex-col gap-[2px]">
                  <div className="text-[14px] font-[600] text-textColor">
                    {t('calendar_empty_channels_title', 'No publishing channel connected yet')}
                  </div>
                  <div className="text-[13px] text-newTableText">
                    {t(
                      'calendar_empty_channels_desc',
                      'You can still plan your content calendar and draft posts in AI Studio. Connect a Facebook Page when you are ready to schedule and publish.'
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-[8px]">
                  <Link
                    href="/studio"
                    className="inline-flex h-[38px] items-center rounded-full border border-newTableBorder bg-newBgColorInner px-[16px] text-[13px] font-[500] text-textColor hover:bg-boxHover transition-colors"
                  >
                    + {t('nav_ai_studio', 'AI Content Studio')}
                  </Link>
                  <button
                    type="button"
                    onClick={addChannel}
                    className="h-[38px] rounded-full bg-btnPrimary px-[18px] text-[13px] font-[600] text-white hover:bg-btnPrimaryHover transition-colors cursor-pointer"
                  >
                    + {t('add_channel', 'Add Channel')}
                  </button>
                </div>
              </div>

              {/* Clean M3 Monthly Planning Grid */}
              {(() => {
                const now = dayjs();
                const startOfMonth = now.startOf('month');
                const startOffset = (startOfMonth.day() + 6) % 7; // Monday = 0
                const daysInMonth = now.daysInMonth();
                const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
                const weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

                return (
                  <div className="flex-1 flex flex-col rounded-[16px] border border-newTableBorder bg-newBgColorInner overflow-hidden">
                    <div className="flex items-center justify-between border-b border-newTableBorder px-[18px] py-[12px]">
                      <div className="text-[16px] font-[600] text-textColor">
                        {t('calendar_planning_title', 'Publishing Calendar')} · {now.format('MM / YYYY')}
                      </div>
                      <Link
                        href="/library"
                        className="text-[12px] font-[600] text-btnPrimaryAccent hover:underline"
                      >
                        {t('nav_content_library', 'Content Library')} →
                      </Link>
                    </div>
                    <div className="grid grid-cols-7 border-b border-newTableBorder bg-newBgColor text-[11px] font-[600] uppercase tracking-wider text-newTableText">
                      {weekdays.map((day) => (
                        <div key={day} className="px-[10px] py-[8px] text-center">
                          {day}
                        </div>
                      ))}
                    </div>
                    <div className="grid flex-1 grid-cols-7 auto-rows-[minmax(88px,1fr)] divide-x divide-y divide-newTableBorder">
                      {Array.from({ length: totalCells }).map((_, idx) => {
                        const dayNum = idx - startOffset + 1;
                        const inMonth = dayNum >= 1 && dayNum <= daysInMonth;
                        const isToday = inMonth && dayNum === now.date();
                        return (
                          <div
                            key={idx}
                            className={`p-[8px] flex flex-col justify-between ${
                              inMonth ? 'bg-newBgColorInner' : 'bg-newBgColor/50'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              {inMonth ? (
                                <span
                                  className={`inline-flex h-[24px] w-[24px] items-center justify-center rounded-full text-[12px] font-[600] ${
                                    isToday
                                      ? 'bg-btnPrimary text-white'
                                      : 'text-textColor'
                                  }`}
                                >
                                  {dayNum}
                                </span>
                              ) : (
                                <span />
                              )}
                            </div>
                            {isToday && (
                              <Link
                                href="/studio"
                                className="rounded-[8px] border border-dashed border-btnPrimary/40 bg-boxFocused/40 px-[8px] py-[4px] text-[11px] font-[500] text-btnPrimaryAccent hover:bg-boxFocused transition-colors"
                              >
                                + {t('calendar_draft_today', 'Draft post')}
                              </Link>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : (
            <>
              <Filters />
              <div className="flex-1 flex">
                <Calendar />
              </div>
            </>
          )}
        </div>
      </CalendarWeekProvider>
    </DNDProvider>
  );
};
