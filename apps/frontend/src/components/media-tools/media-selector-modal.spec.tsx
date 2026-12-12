import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { File as NodeFile } from 'node:buffer';
import { SWRConfig } from 'swr';

vi.mock('@postmill-ai/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string, vars?: Record<string, unknown>) =>
    vars
      ? Object.entries(vars).reduce((s, [k, v]) => s.replace(`{{${k}}}`, String(v)), fallback)
      : fallback,
}));

const mockToast = vi.fn();
vi.mock('@postmill-ai/react/toaster/toaster', () => ({
  useToaster: () => ({ show: mockToast }),
}));

const mockFetch = vi.fn();
vi.mock('@postmill-ai/helpers/utils/custom.fetch', () => ({
  useFetch: () => mockFetch,
}));

const mockUser = vi.fn();
vi.mock('@postmill-ai/frontend/components/layout/user.context', () => ({
  useUser: () => mockUser(),
}));

// The stock tabs and the file browser each pull in large trees; this spec is
// about the picker's chrome and selection contract, so stand them in.
vi.mock('./stock-photos', () => ({
  StockPhotos: ({ onSelectFull, onDragStart }: any) => {
    const item = {
      url: 'https://stock.example/p.jpg',
      width: 10,
      height: 10,
      type: 'image',
      name: 'Stock Photo',
      source: 'unsplash',
    };
    return (
      <button
        data-testid="stock-photo"
        draggable={!!onDragStart}
        onClick={() => onSelectFull(item)}
        onDragStart={(event) => onDragStart?.(item, event)}
      >
        pick stock
      </button>
    );
  },
}));
vi.mock('./stock-videos', () => ({ StockVideos: () => <div /> }));
vi.mock('./stock-vectors', () => ({ StockVectors: () => <div /> }));
vi.mock('./stock-stickers', () => ({ StockStickers: () => <div /> }));
vi.mock('./stock-icons', () => ({ StockIcons: () => <div /> }));
vi.mock('@postmill-ai/frontend/components/files/file-manager', () => ({
  FileManager: ({ onSelect, onFileDragStart }: any) => {
    const file = { id: 'file-1', path: '/uploads/a.png', name: 'a.png', type: 'image/png' };
    return (
      <button
        data-testid="my-file"
        draggable={!!onFileDragStart}
        onClick={() => onSelect([file])}
        onDragStart={(event) => onFileDragStart?.(file, event)}
      >
        pick file
      </button>
    );
  },
}));

import { MediaSelectorModal } from './media-selector-modal';

const noop = () => {};

beforeEach(() => {
  mockToast.mockClear();
  mockFetch.mockReset();
  mockUser.mockReset();
});
afterEach(cleanup);

describe('MediaSelectorModal chrome', () => {
  it('names itself, so the dialog is never anonymous', () => {
    render(<MediaSelectorModal open onClose={noop} />);

    const dialog = screen.getByRole('dialog');
    expect(screen.getByRole('heading', { name: 'Select media' })).toBeTruthy();
    // The accessible name comes from the visible title, not a hidden aria-label.
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy!)!.textContent).toBe('Select media');
    expect(dialog.getAttribute('aria-label')).toBeNull();
  });

  it('takes a contextual title from the caller', () => {
    render(<MediaSelectorModal open onClose={noop} title="Background image" />);
    expect(screen.getByRole('heading', { name: 'Background image' })).toBeTruthy();
  });

  it('is exactly one dialog — no nested chrome', () => {
    render(<MediaSelectorModal open onClose={noop} title="Add media" />);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('keeps the same panel size in single and multi-select mode', () => {
    const { unmount } = render(<MediaSelectorModal open onClose={noop} />);
    const single = screen.getByTestId('media-picker').className;
    unmount();

    render(<MediaSelectorModal open onClose={noop} multiple />);
    expect(screen.getByTestId('media-picker').className).toBe(single);
  });

  it('renders nothing when closed', () => {
    const { container } = render(<MediaSelectorModal open={false} onClose={noop} />);
    expect(container.firstChild).toBeNull();
  });
});

describe('MediaSelectorModal tabs', () => {
  const tabNames = () => screen.getAllByRole('tab').map((t) => t.textContent);

  it('opens on your own files, not on stock', () => {
    render(<MediaSelectorModal open onClose={noop} />);

    expect(tabNames()[0]).toBe('My Files');
    expect(screen.getByRole('tab', { name: 'My Files' }).getAttribute('aria-selected')).toBe(
      'true'
    );
  });

  it('takes an explicit tab list verbatim, in order', () => {
    // `kinds` can't separate the image sub-sources — Photos, Vectors, Stickers
    // and Icons are all 'image' — so "My Files and stock photos, nothing else"
    // needs an allow-list.
    render(
      <MediaSelectorModal open onClose={noop} tabs={['My Files', 'Stock Photos']} />
    );
    expect(tabNames()).toEqual(['My Files', 'Photos']);
  });

  it('lets the tab list beat kinds and excludeTabs', () => {
    render(
      <MediaSelectorModal
        open
        onClose={noop}
        tabs={['Stock Videos']}
        kinds={['image']}
        excludeTabs={['Stock Videos']}
      />
    );
    expect(tabNames()).toEqual(['Videos']);
  });

  it('ignores a tab name it does not have', () => {
    render(
      <MediaSelectorModal
        open
        onClose={noop}
        tabs={['My Files', 'Stock Nonsense' as never]}
      />
    );
    expect(tabNames()).toEqual(['My Files']);
  });

  it('labels the stock group once rather than on every tab', () => {
    render(<MediaSelectorModal open onClose={noop} />);
    // The whole point of the change: no tab repeats the word.
    expect(tabNames().some((n) => n?.startsWith('Stock '))).toBe(false);
    expect(screen.getAllByText('Stock:')).toHaveLength(1);
  });

  it('still leads with My Files when kinds filters the stock tabs away', () => {
    render(<MediaSelectorModal open onClose={noop} kinds={['audio']} />);

    // Audio now has a stock source of its own, so the tab list is My Files
    // plus Stock: Audio.
    expect(tabNames()).toEqual(['My Files', 'Audio']);
  });

  it('drops individual stock tabs via excludeTabs', () => {
    render(
      <MediaSelectorModal
        open
        onClose={noop}
        kinds={['image', 'video']}
        excludeTabs={['Stock Stickers', 'Stock Icons']}
      />
    );

    expect(tabNames()).not.toContain('Stickers');
    expect(tabNames()).not.toContain('Icons');
    expect(tabNames()).toContain('Photos');
  });
});

describe('MediaSelectorModal selection', () => {
  it('hands back a file pick and closes', async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(<MediaSelectorModal open onClose={onClose} onSelect={onSelect} />);

    fireEvent.click(screen.getByTestId('my-file'));

    await waitFor(() => expect(onSelect).toHaveBeenCalled());
    expect(onSelect.mock.calls[0][0]).toMatchObject({
      source: 'file',
      fileId: 'file-1',
      url: '/uploads/a.png',
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('accumulates a batch in multi-select and confirms it', async () => {
    const onConfirm = vi.fn();
    render(<MediaSelectorModal open onClose={noop} multiple onConfirm={onConfirm} />);

    fireEvent.click(screen.getByTestId('my-file'));
    fireEvent.click(screen.getByRole('button', { name: /Confirm/ }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    expect(onConfirm.mock.calls[0][0]).toHaveLength(1);
  });
});

describe('MediaSelectorModal outbound drags', () => {
  it('routes a File Library drag without selecting and restores the picker on cancel', async () => {
    const onMediaDragStart = vi.fn();
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <MediaSelectorModal
        open
        onClose={onClose}
        onSelect={onSelect}
        onMediaDragStart={onMediaDragStart}
      />
    );

    fireEvent.dragStart(screen.getByTestId('my-file'), {
      dataTransfer: { effectAllowed: 'copy', dropEffect: 'none' },
    });
    const overlay = screen.getByTestId('media-picker').parentElement!;
    expect(onMediaDragStart).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'file', fileId: 'file-1', type: 'image' }),
      expect.anything()
    );
    expect(onSelect).not.toHaveBeenCalled();
    expect(overlay.className).not.toContain('pointer-events-none');
    await waitFor(() => expect(overlay.className).toContain('pointer-events-none'));
    expect(overlay.className).toContain('opacity-0');

    fireEvent.dragEnd(overlay, { dataTransfer: { dropEffect: 'none' } });
    expect(overlay.className).not.toContain('pointer-events-none');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('supports stock-photo drags and closes after an accepted copy drop', async () => {
    const onMediaDragStart = vi.fn();
    const onClose = vi.fn();
    render(
      <MediaSelectorModal
        open
        onClose={onClose}
        tabs={['My Files', 'Stock Photos']}
        onMediaDragStart={onMediaDragStart}
      />
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Photos' }));
    fireEvent.dragStart(screen.getByTestId('stock-photo'), {
      dataTransfer: { effectAllowed: 'copy', dropEffect: 'none' },
    });
    expect(onMediaDragStart).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'stock', url: 'https://stock.example/p.jpg' }),
      expect.anything()
    );

    await waitFor(() => expect(screen.getByTestId('media-picker').parentElement!.className).toContain('pointer-events-none'));
    fireEvent.dragEnd(screen.getByTestId('media-picker').parentElement!, {
      dataTransfer: { dropEffect: 'copy' },
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('never hides the picker after a drag ends before the deferred transition', async () => {
    render(<MediaSelectorModal open onClose={noop} onMediaDragStart={vi.fn()} />);
    fireEvent.dragStart(screen.getByTestId('my-file'), {
      dataTransfer: { effectAllowed: 'copy', dropEffect: 'none' },
    });
    const overlay = screen.getByTestId('media-picker').parentElement!;

    fireEvent.dragEnd(overlay, { dataTransfer: { dropEffect: 'none' } });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(overlay.className).not.toContain('pointer-events-none');
    expect(overlay.className).not.toContain('opacity-0');
  });
});

describe('MediaSelectorModal requireFile', () => {
  it('imports a stock pick so the caller always gets a fileId', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'imported-1', path: '/uploads/imported.png' }),
    });
    const onSelect = vi.fn();
    render(
      <MediaSelectorModal open onClose={noop} onSelect={onSelect} requireFile importName="logo" />
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Photos' }));
    fireEvent.click(screen.getByTestId('stock-photo'));

    await waitFor(() => expect(onSelect).toHaveBeenCalled());
    expect(mockFetch).toHaveBeenCalledWith('/files/import', expect.objectContaining({ method: 'POST' }));
    expect(JSON.parse(mockFetch.mock.calls[0][1].body).name).toBe('logo');
    expect(onSelect.mock.calls[0][0]).toMatchObject({
      source: 'file',
      fileId: 'imported-1',
      url: '/uploads/imported.png',
    });
  });

  it('does not import a pick that is already a file', async () => {
    const onSelect = vi.fn();
    render(<MediaSelectorModal open onClose={noop} onSelect={onSelect} requireFile />);

    fireEvent.click(screen.getByTestId('my-file'));

    await waitFor(() => expect(onSelect).toHaveBeenCalled());
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('keeps the dialog open and warns when the import fails', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 415, text: async () => 'nope' });
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(<MediaSelectorModal open onClose={onClose} onSelect={onSelect} requireFile />);

    fireEvent.click(screen.getByRole('tab', { name: 'Photos' }));
    fireEvent.click(screen.getByTestId('stock-photo'));

    await waitFor(() => expect(mockToast).toHaveBeenCalled());
    // Handing back a fileId-less item is what used to strand picks silently.
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});


describe('Marketing Core Drive upload selection', () => {
  const availabilityPath = '/files/drive-uploads/availability';

  const renderPicker = (onConfirm = vi.fn()) => {
    mockUser.mockReturnValue({ productProfile: 'MARKETING_CORE', orgId: 'drive-test-org', id: 'drive-test-actor' });
    const view = render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <MediaSelectorModal open onClose={noop} multiple onConfirm={onConfirm} requireFile />
      </SWRConfig>,
    );
    return {
      ...view, onConfirm,
      select: () => fireEvent.change(screen.getByLabelText('Drop files here or click to upload'), {
        target: { files: [new NodeFile([new Uint8Array([1, 2, 3])], 'managed.png', { type: 'image/png' })] },
      }),
    };
  };

  it('adds only a verified private File reference and leaves confirmation to the author', async () => {
    let commandId = '';
    mockFetch.mockImplementation(async (path, init) => {
      if (path === availabilityPath) return Response.json({ enabled: true, ready: true });
      if (path === '/files/drive-uploads') {
        commandId = JSON.parse(init.body).commandId;
        return Response.json({ commandId, status: 'UPLOADING', nextByte: 0, fileId: null });
      }
      if (path === `/files/drive-uploads/${commandId}/chunk?offset=0`) {
        return Response.json({ commandId, status: 'READY_VERIFIED', nextByte: 3, fileId: 'verified-file' });
      }
      throw new Error('Unexpected request ' + path);
    });
    const { onConfirm, select } = renderPicker();
    select();
    const confirm = await screen.findByRole('button', { name: 'Confirm (1)' });
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith([
      expect.objectContaining({ fileId: 'verified-file', url: '/files/drive-uploads/originals/verified-file', type: 'image' }),
    ]));
    expect(mockFetch.mock.calls.some(([path]) => path === '/files/upload-simple')).toBe(false);
  });

  it('keeps existing files selectable and never falls back when Drive is enabled but unavailable', async () => {
    mockFetch.mockResolvedValue(Response.json({ enabled: true, ready: false }));
    const { select } = renderPicker();
    await screen.findByText('Drive uploads are unavailable. Check the storage connection and try again.');
    select();
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.stringContaining('Drive uploads are unavailable'), 'warning'));
    expect(mockFetch.mock.calls.every(([path]) => path === availabilityPath)).toBe(true);
    expect(screen.getByTestId('my-file')).toBeTruthy();
  });
});
