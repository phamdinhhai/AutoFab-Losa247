'use client';

import { usePathname } from 'next/navigation';
import { useMemo } from 'react';
import { useMenuItem } from '@postmill-ai/frontend/components/layout/top.menu';

export const Title = () => {
  const path = usePathname();
  const { all: menuItems = [], groups = [] } = useMenuItem();

  const { section, currentTitle } = useMemo(() => {
    const matched = menuItems.find((item) => path.indexOf(item.path) === 0)
      || menuItems.find((item) => path.indexOf(item.path) > -1);
    const parentGroup = matched
      ? groups.find((g) => g.items.some((i) => i.path === matched.path))
      : undefined;
    return {
      section: parentGroup?.label,
      currentTitle: matched?.name,
    };
  }, [path, menuItems, groups]);

  if (!currentTitle) return null;

  return (
    <div className="flex items-center gap-[8px] min-w-0">
      {section && (
        <>
          <span className="hidden md:inline text-[13px] font-[500] text-newTableText shrink-0">
            {section}
          </span>
          <span className="hidden md:inline text-[13px] text-newTableBorder shrink-0">/</span>
        </>
      )}
      <h1 className="text-[16px] md:text-[18px] font-[600] text-textColor truncate">
        {currentTitle}
      </h1>
    </div>
  );
};
