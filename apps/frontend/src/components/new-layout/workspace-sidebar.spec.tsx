import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WorkspaceSidebar } from './workspace-sidebar';

vi.mock('next/navigation', () => ({
  usePathname: () => '/studio',
}));

vi.mock('@postmill-ai/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock('@postmill-ai/frontend/components/layout/user.context', () => ({
  useUser: () => ({ id: 'u1', orgId: 'org1', tier: { brand_kits: true } }),
}));

vi.mock('@postmill-ai/frontend/components/layout/use-permissions', () => ({
  usePermissions: () => ({
    isLoaded: true,
    isResolved: true,
    role: 'admin',
    isSuperAdmin: false,
    isOwner: false,
    isAdmin: true,
    hasPermission: () => true,
  }),
}));

vi.mock('@postmill-ai/react/helpers/variable.context', () => ({
  useVariables: () => ({ isGeneral: true, billingEnabled: false }),
}));

describe('WorkspaceSidebar', () => {
  it('renders the 5 business navigation groups and highlights active route', () => {
    const onToggle = vi.fn();
    render(<WorkspaceSidebar collapsed={false} onToggleCollapse={onToggle} />);

    expect(screen.getByText('Workspace')).toBeDefined();
    expect(screen.getByText('Research & Creation')).toBeDefined();
    expect(screen.getByText('Content Operations')).toBeDefined();
    expect(screen.getByText('Performance')).toBeDefined();
    expect(screen.getByText('System')).toBeDefined();

    const studioLink = screen.getByTitle('AI Content Studio');
    expect(studioLink.getAttribute('href')).toBe('/studio');
    expect(studioLink.className).toContain('bg-boxFocused');

    fireEvent.click(screen.getByLabelText('Collapse sidebar'));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('renders the 4 canonical Marketing Core navigation groups with 9 destinations', () => {
    vi.stubEnv('NEXT_PUBLIC_PRODUCT_PROFILE', 'MARKETING_CORE');
    try {
      render(<WorkspaceSidebar collapsed={false} onToggleCollapse={vi.fn()} />);

      expect(screen.getByText('Workbench')).toBeDefined();
      expect(screen.getByText('Strategy')).toBeDefined();
      expect(screen.getByText('Execution')).toBeDefined();
      expect(screen.getByText('Management')).toBeDefined();

      const navLinks = screen.getByRole('navigation').querySelectorAll('a');
      expect(Array.from(navLinks).map((a) => a.getAttribute('href'))).toEqual([
        '/dashboard',
        '/competitors',
        '/brands',
        '/campaigns',
        '/library',
        '/approvals',
        '/posts',
        '/analytics',
        '/settings',
      ]);
      // /studio highlights its parent Execution -> Content Production (/library)
      const libraryLink = screen.getByTitle('Content Library');
      expect(libraryLink.className).toContain('bg-boxFocused');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
