import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { SWRConfig } from 'swr';

const mockFetch = vi.fn();

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('@postmill-ai/helpers/utils/custom.fetch', () => ({
  useFetch: () => mockFetch,
}));

vi.mock('@postmill-ai/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock('@postmill-ai/frontend/components/layout/use-permissions', () => ({
  usePermissions: () => ({
    isResolved: true,
    isAdmin: true,
    isOwner: true,
    isSuperAdmin: false,
    hasPermission: () => true,
  }),
}));

import { WorkspacePulse } from './workspace.pulse';

describe('WorkspacePulse truthful error feedback (GR-G14)', () => {
  it('displays failure state instead of healthy zero counts when endpoints return HTTP 500', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ message: 'Database unavailable' }),
    });

    render(
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <WorkspacePulse upcomingCount={3} />
      </SWRConfig>,
    );

    await waitFor(() => {
      const failureHints = screen.getAllByText(/failed to load data/i);
      expect(failureHints.length).toBeGreaterThanOrEqual(3);
    });
    expect(screen.queryByText(/all configured sources healthy/i)).toBeNull();
  });
});
