import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CommandPalette } from './command-palette';

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@postmill-ai/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));

describe('command palette session', () => {
  it('opens with a fresh query and selection after closing a filtered session', () => {
    const props = {
      onClose: vi.fn(),
      items: [
        { id: 'posts', label: 'Posts', section: 'Operations', href: '/posts' },
        { id: 'brand', label: 'Brand', section: 'Research', href: '/brands' },
      ],
    };
    const view = render(<CommandPalette {...props} open />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Brand' } });
    expect(screen.queryByText('Posts')).toBeNull();
    view.rerender(<CommandPalette {...props} open={false} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    view.rerender(<CommandPalette {...props} open />);
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('');
    expect(screen.getByText('Posts')).toBeDefined();
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/posts');
  });
});
