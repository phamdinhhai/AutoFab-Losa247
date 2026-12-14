'use client';

import { FC } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { useUser } from '@postmill-ai/frontend/components/layout/user.context';
import { isMarketingCoreNavigation } from '@postmill-ai/frontend/components/layout/top.menu';
import { useT } from '@postmill-ai/react/translation/get.transation.service.client';

interface StrategyPlanningTabsProps {
  active: 'campaigns' | 'briefs';
}

export const StrategyPlanningTabs: FC<StrategyPlanningTabsProps> = ({ active }) => {
  const user = useUser();
  const t = useT();

  if (!isMarketingCoreNavigation(user?.productProfile)) {
    return null;
  }

  return (
    <nav
      aria-label={t('planning_workspace_tabs', 'Campaigns & Planning views')}
      className="flex flex-wrap items-center gap-[8px] border-b border-newTableBorder pb-[10px]"
    >
      <Link
        href="/campaigns"
        aria-current={active === 'campaigns' ? 'page' : undefined}
        className={clsx(
          'inline-flex h-[34px] items-center rounded-full px-[14px] text-[13px] font-[600] transition-colors',
          active === 'campaigns'
            ? 'bg-boxFocused text-textItemFocused'
            : 'text-newTableText hover:bg-boxHover hover:text-textColor',
        )}
      >
        {t('campaigns', 'Campaigns')}
      </Link>
      <Link
        href="/briefs"
        aria-current={active === 'briefs' ? 'page' : undefined}
        className={clsx(
          'inline-flex h-[34px] items-center rounded-full px-[14px] text-[13px] font-[600] transition-colors',
          active === 'briefs'
            ? 'bg-boxFocused text-textItemFocused'
            : 'text-newTableText hover:bg-boxHover hover:text-textColor',
        )}
      >
        {t('brief_library', 'Content briefs')}
      </Link>
    </nav>
  );
};
