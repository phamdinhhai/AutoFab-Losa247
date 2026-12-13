import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DraftReviewPanel, type DraftReview } from './draft-review-panel';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@postmill-ai/helpers/utils/custom.fetch', () => ({ useFetch: () => request }));
vi.mock('@postmill-ai/react/translation/get.transation.service.client', () => ({
  useT: () => (key: string, fallback?: string) => fallback ?? key,
}));
vi.mock('@postmill-ai/frontend/components/layout/use-permissions', () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}));

vi.mock('@postmill-ai/frontend/components/layout/user.context', () => ({ useUser: () => ({ id: 'author' }) }));

const targetA = { id: 'page-a', name: 'Page A', url: 'https://example.com/page-a', kind: 'MANUAL' as const };
const targetB = { id: 'group-b', name: 'Group B', url: 'https://www.facebook.com/groups/group-b', kind: 'FACEBOOK_GROUP' as const };
const draft = { id: 'draft-id', revision: 4 };
const targetEndpoint = '/content-drafts/manual-targets';
const reviewEndpoint = '/content-drafts/draft-id/reviews';

function review(overrides: Partial<DraftReview>): DraftReview {
  return {
    id: 'review-id', draftId: draft.id, revision: draft.revision, status: 'PENDING',
    content: 'Caption', attachments: [], brandId: null, campaignId: null, materialHash: 'hash',
    target: null, submittedById: 'author', decidedById: null, reason: null,
    createdAt: '2026-12-12T00:00:00Z', handoffState: 'NOT_READY', receipt: null,
    ...overrides,
  };
}

const json = (value: unknown) => ({ ok: true, json: async () => value });

function renderPanel() {
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <DraftReviewPanel draft={draft} dirty={false} />
  </SWRConfig>);
}
const targetPicker = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'Target Channel' });
const submitButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Submit for Approval' });
const submitRequests = () => request.mock.calls.filter(([path, options]) => path === reviewEndpoint && options?.method === 'POST');

describe('Manual handoff target selection', () => {
  beforeEach(() => request.mockReset());

  it('loads further targets and keeps submitted and component reviews in their own scopes', async () => {
    request.mockImplementation(async (path, options) => {
      if (path === targetEndpoint) return json({ items: [targetA], hasMore: true });
      if (path === targetEndpoint + '?page=1') return json({ items: [targetA, targetB], hasMore: false });
      if (options?.method === 'POST') return json({});
      return json({
        items: [review({ target: targetA }), review({ id: 'component', component: { slotId: 'text-1', role: 'TEXT' } })],
        hasMore: false,
      });
    });
    renderPanel();
    await screen.findByRole('option', { name: 'Page A' });
    await waitFor(() => expect(submitButton().disabled).toBe(false));
    fireEvent.change(targetPicker(), { target: { value: targetA.id } });
    expect(submitButton().disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByRole('option', { name: 'Group B' });
    expect(screen.getAllByRole('option', { name: 'Page A' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    expect(targetPicker().value).toBe(targetA.id);

    fireEvent.change(targetPicker(), { target: { value: targetB.id } });
    expect(submitButton().disabled).toBe(false);
    fireEvent.click(submitButton());
    await waitFor(() => expect(submitRequests()).toHaveLength(1));
    expect(JSON.parse(submitRequests()[0][1].body)).toMatchObject({ targetId: targetB.id, revision: draft.revision });
  });

  it('keeps a newly registered target selected even when it is outside fetched pages', async () => {
    request.mockImplementation(async (path, options) => {
      if (path === targetEndpoint && options?.method === 'POST') return json(targetB);
      if (path === targetEndpoint) return json({ items: [targetA], hasMore: true });
      if (options?.method === 'POST') return json({});
      return json({ items: [], hasMore: false });
    });
    renderPanel();
    await screen.findByRole('option', { name: 'Page A' });

    fireEvent.click(screen.getByText('Register manual target'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: targetB.name } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Link' }), { target: { value: targetB.url } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Type' }), { target: { value: targetB.kind } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await screen.findByRole('option', { name: 'Group B' });
    expect(targetPicker().value).toBe(targetB.id);
    fireEvent.click(submitButton());
    await waitFor(() => expect(submitRequests()).toHaveLength(1));
    expect(JSON.parse(submitRequests()[0][1].body)).toMatchObject({ targetId: targetB.id });
  });

  it('retains a failed request?s command when switching between distinct target scopes', async () => {
    request.mockImplementation(async (path, options) => {
      if (path === targetEndpoint) return json({ items: [targetA, targetB], hasMore: false });
      if (options?.method === 'POST') throw new Error('Lost response');
      return json({ items: [], hasMore: false });
    });
    renderPanel();
    await screen.findByRole('option', { name: 'Page A' });

    for (const id of [targetA.id, targetB.id, targetA.id]) {
      fireEvent.change(targetPicker(), { target: { value: id } });
      expect(screen.queryByRole('alert')).toBeNull();
      fireEvent.click(submitButton());
      await screen.findByRole('alert');
      await waitFor(() => expect(submitButton().disabled).toBe(false));
    }
    const requests = submitRequests().map(([, options]) => JSON.parse(options.body));
    expect(requests).toHaveLength(3);
    expect(requests[0]).toEqual(requests[2]);
    expect(requests[1]).toMatchObject({ targetId: targetB.id });
    expect(requests[1].commandId).not.toBe(requests[0].commandId);
  });
});


describe('Planned target release commands', () => {
  it('starts a fresh command after an earlier review of the same revision is invalidated', async () => {
    request.mockReset();
    let posts = 0;
    request.mockImplementation(async (path, options) => {
      if (path === targetEndpoint) return json({ items: [targetA], hasMore: false });
      if (path === reviewEndpoint && options?.method === 'POST') {
        posts++;
        return json(review({ target: targetA }));
      }
      return json({ items: posts ? [review({ target: targetA, status: 'INVALIDATED' })] : [], hasMore: false });
    });
    renderPanel();
    await screen.findByRole('option', { name: 'Page A' });
    fireEvent.change(targetPicker(), { target: { value: targetA.id } });
    await waitFor(() => expect(submitButton().disabled).toBe(false));
    fireEvent.click(submitButton());
    await waitFor(() => expect(submitRequests()).toHaveLength(1));
    await waitFor(() => expect(submitButton().disabled).toBe(false));
    fireEvent.click(submitButton());
    await waitFor(() => expect(submitRequests()).toHaveLength(2));
    const commands = submitRequests().map(([, options]) => JSON.parse(options.body).commandId);
    expect(new Set(commands).size).toBe(2);
  });
});

describe('Planned component submission', () => {
  it('keeps rejected AI caption submission disabled until the saved candidate matches the selected feedback', async () => {
    request.mockReset();
    const itemPath = '/campaigns/campaign-1/planned-items/item-1/slots';
    const submission = '/content-drafts/draft-id/component-reviews/caption-1';
    request.mockImplementation(async (path) => path === itemPath ? json({ slots: [
      { id: 'caption-1', role: 'TEXT', required: true, assignment: 'AI', assigneeUserId: 'author',
        selectedReviewId: 'feedback-2', selectedReview: { status: 'CHANGES_REQUESTED', revision: 3 } },
      { id: 'image-1', role: 'IMAGE', required: false, assignment: 'AI', assigneeUserId: 'author' },
    ] }) : json({ items: [], hasMore: false }));
    const cache = new Map();
    const planned = { ...draft, campaignId: 'campaign-1', plannedItemId: 'item-1', componentReviewRequired: true };
    const view = (reviewId: string) => <SWRConfig value={{ provider: () => cache, dedupingInterval: 0 }}>
      <DraftReviewPanel draft={{ ...planned, captionProvenance: {
        origin: 'AI', initiatingActorId: 'author', rework: { slotId: 'caption-1', reviewId },
      } }} dirty={false} />
    </SWRConfig>;
    const { rerender } = render(view('feedback-1'));
    const action = (await screen.findByTestId('component-review-slot-caption-1')).querySelector('button')!;
    expect(action.disabled).toBe(true);
    expect(screen.getByTestId('component-review-slot-image-1').querySelector('button')).toBeNull();
    rerender(view('feedback-2'));
    expect(action.disabled).toBe(false);
    fireEvent.click(action);
    await waitFor(() => {
      const [, options] = request.mock.calls.find(([path]) => path === submission)!;
      expect(JSON.parse(options.body)).toMatchObject({ revision: 4, expectedPreviousReviewId: 'feedback-2' });
    });
  });

  it('submits the selected saved file to its own slot and references previous feedback', async () => {
    request.mockReset();
    const item = '/campaigns/campaign-1/planned-items/item-1/slots';
    const componentPath = '/content-drafts/draft-id/component-reviews/image-1';
    request.mockImplementation(async (path) => {
      if (path === item) return json({ slots: [{
        id: 'image-1', role: 'IMAGE', required: true, assignment: 'HUMAN', assigneeUserId: 'author',
        selectedReviewId: 'previous-review', selectedReview: { status: 'CHANGES_REQUESTED', revision: 3 },
      }] });
      if (path === componentPath) return json({});
      return json({ items: [], hasMore: false });
    });
    render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <DraftReviewPanel
        draft={{ ...draft, campaignId: 'campaign-1', plannedItemId: 'item-1', componentReviewRequired: true }}
        dirty={false}
        attachments={[
          { id: 'image-id', name: 'Replacement photo', mime: 'image/png' },
          { id: 'video-id', name: 'Video', mime: 'video/mp4' },
        ]}
      />
    </SWRConfig>);
    const picker = await screen.findByRole('combobox', { name: 'Image' });
    expect(screen.queryByRole('option', { name: 'Video' })).toBeNull();
    fireEvent.change(picker, { target: { value: 'image-id' } });
    const slot = await screen.findByTestId('component-review-slot-image-1');
    fireEvent.click(slot.querySelector('button')!);
    await waitFor(() => {
      const sent = request.mock.calls.find(([path]) => path === componentPath);
      expect(sent?.[1]?.method).toBe('POST');
      expect(JSON.parse(sent?.[1]?.body)).toMatchObject({
        revision: 4, fileId: 'image-id', expectedPreviousReviewId: 'previous-review',
      });
    });
  });
});
