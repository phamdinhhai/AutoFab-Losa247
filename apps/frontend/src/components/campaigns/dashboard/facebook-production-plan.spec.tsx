import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FacebookProductionPlan } from './facebook-production-plan';

const fetchMock = vi.fn();
const hasPermission = vi.fn();
const useUser = vi.fn();
vi.mock('@postmill-ai/helpers/utils/custom.fetch', () => ({ useFetch: () => fetchMock }));
vi.mock('@postmill-ai/frontend/components/layout/use-permissions', () => ({ usePermissions: () => ({ hasPermission }) }));
vi.mock('@postmill-ai/frontend/components/layout/user.context', () => ({ useUser: () => useUser() }));
vi.mock('@postmill-ai/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback: string) => fallback,
}));

const planPath = '/campaigns/campaign-1/planned-items';
const listPath = planPath + '?page=0';
const slotsPath = planPath + '/item-1/slots';
const planned = { draftId: null, plannedItemId: 'item-1', revision: 1, title: 'Launch', target: 'FACEBOOK' };
const response = (data: unknown) => ({ ok: true, json: async () => data });

function renderPlan() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
      <FacebookProductionPlan campaignId="campaign-1" />
    </SWRConfig>,
  );
}

function slotGroups(role: string) {
  return screen.getAllByTestId(/^production-slot-[\da-f-]+$/)
    .filter((slot) => slot.getAttribute('data-slot-role') === role)
    .map((slot) => within(slot));
}

describe('Facebook production plan', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    hasPermission.mockReset().mockReturnValue(true);
    useUser.mockReset();
  });

  it.each(['creator-1', 'creator-2'])('shows %s only their assigned work and its review state', async (actorId) => {
    useUser.mockReturnValue({ id: actorId });
    hasPermission.mockImplementation((resource) => resource !== 'settings');
    const assigned = { role: 'IMAGE', required: true, dueAt: null, assignment: 'HUMAN' };
    const plan = { ...planned, draftId: 'draft-1', slots: [
      { ...assigned, id: '11', assigneeUserId: 'creator-1', selectedReview: { status: 'CHANGES_REQUESTED', revision: 2 } },
      { ...assigned, id: '22', assigneeUserId: 'creator-2', selectedReview: { status: 'APPROVED', revision: 2 } },
      { ...assigned, id: '33', assigneeUserId: null },
      { ...assigned, id: '44', role: 'TEXT', assignment: 'AI', assigneeUserId: 'creator-1' },
    ] };
    fetchMock.mockImplementation(async (path: string) => path === listPath ? response({ items: [plan], hasMore: false }) : response(plan));
    renderPlan();
    await screen.findByTestId('production-plan-item');
    fireEvent.click(screen.getByTestId('production-plan-view-human'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Only my assigned work' }));
    const ownSlot = actorId === 'creator-1' ? '11' : '22';
    const work = within(screen.getByTestId('production-plan-work-human'));
    const card = within(work.getByTestId('production-work-slot-' + ownSlot));
    expect(work.getAllByTestId(/^production-work-slot-/)).toHaveLength(1);
    expect(card.getByText('Assigned to me')).toBeTruthy();
    expect(card.getByText(ownSlot === '11' ? 'Changes requested' : 'Approved')).toBeTruthy();
    expect(card.getByRole('link', { name: 'Open draft' }).getAttribute('href')).toBe('/studio?draftId=draft-1');

    fireEvent.click(screen.getByTestId('production-plan-view-ai'));
    const aiWork = within(screen.getByTestId('production-plan-work-ai'));
    if (actorId === 'creator-1') {
      expect(aiWork.getByTestId('production-work-slot-44')).toBeTruthy();
      expect(aiWork.getByText('Not submitted for review')).toBeTruthy();
    } else {
      expect(aiWork.queryByTestId('production-work-slot-44')).toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalledWith('/settings/team');
  });

  it('creates an item before writing a draft, then persists independent media slots with the revision and Vietnam time', async () => {
    let persisted = { ...planned, slots: [] };
    fetchMock.mockImplementation(async (path: string, request?: RequestInit) => {
      if (path === listPath) return response({ items: [], hasMore: false });
      if (path === planPath && request?.method === 'POST') return response(persisted);
      if (path !== slotsPath) return { ok: false };
      if (request?.method === 'PUT') {
        persisted = { ...persisted, revision: 2, slots: JSON.parse(String(request.body)).slots };
      }
      return response(persisted);
    });
    renderPlan();
    await screen.findByText('No planned content yet.');
    fireEvent.change(screen.getByTestId('production-plan-create-title'), { target: { value: 'Launch' } });
    fireEvent.click(screen.getByTestId('production-plan-create'));
    const link = await screen.findByTestId('production-plan-new-draft');
    expect(link.getAttribute('href')).toBe('/studio?draft=new&campaignId=campaign-1&plannedItemId=item-1');
    expect(fetchMock.mock.calls.some(([path]) => path.startsWith('/content-drafts'))).toBe(false);
    fireEvent.click(screen.getByTestId('production-plan-add-IMAGE'));
    fireEvent.click(screen.getByTestId('production-plan-add-IMAGE'));
    const [first, second] = slotGroups('IMAGE');
    fireEvent.change(first.getByTestId('production-slot-assignment'), { target: { value: 'AI' } });
    fireEvent.change(second.getByLabelText('Due date (Vietnam time)'), { target: { value: '2027-01-05T10:00' } });
    fireEvent.click(screen.getByTestId('production-plan-save'));
    await screen.findByText('Production plan saved.');

    const put = fetchMock.mock.calls.find(([, request]) => request?.method === 'PUT');
    const command = JSON.parse(put?.[1].body);
    expect(put?.[0]).toBe(slotsPath);
    expect(command).toEqual({ expectedRevision: 1, slots: [
      { id: expect.any(String), role: 'IMAGE', required: true, dueAt: null, assignment: 'AI', assigneeUserId: null },
      { id: expect.any(String), role: 'IMAGE', required: true, dueAt: '2027-01-05T03:00:00.000Z', assignment: 'HUMAN', assigneeUserId: null },
    ] });
    expect(command.slots[0].id).not.toBe(command.slots[1].id);
    fireEvent.click(screen.getByTestId('production-plan-view-ai'));
    expect(screen.getByTestId('production-work-slot-' + command.slots[0].id)).toBeTruthy();
    expect(screen.queryByTestId('production-work-slot-' + command.slots[1].id)).toBeNull();
  });

  it('keeps stale edits visible and discards them only when the user reloads the current revision', async () => {
    let persisted = { ...planned, slots: [] };
    fetchMock.mockImplementation(async (path: string, request?: RequestInit) => {
      if (path === listPath) return response({ items: [persisted], hasMore: false });
      if (request?.method === 'PUT') {
        persisted = { ...persisted, revision: 2 };
        return { ok: false, status: 409 };
      }
      return response(persisted);
    });
    renderPlan();
    fireEvent.click(await screen.findByTestId('production-plan-add-USER_VIDEO'));
    const [video] = slotGroups('USER_VIDEO');
    expect((video.getByTestId('production-slot-assignment') as HTMLSelectElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('production-plan-save'));
    expect((await screen.findByRole('alert')).textContent).toContain('Your edits are still here');
    expect(slotGroups('USER_VIDEO')).toHaveLength(1);
    expect((screen.getByTestId('production-plan-save') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Reload current plan' }));
    await waitFor(() => expect(screen.queryByTestId(/^production-slot-[\da-f-]+$/)).toBeNull());
    fireEvent.click(screen.getByTestId('production-plan-add-IMAGE'));
    fireEvent.click(screen.getByTestId('production-plan-save'));
    await waitFor(() => {
      const updates = fetchMock.mock.calls.filter(([, request]) => request?.method === 'PUT');
      expect(JSON.parse(updates[1][1].body).expectedRevision).toBe(2);
    });
  });

  it.each([true, false])('shows assignment labels in Human work with Settings read permission: %s', async (canReadSettings) => {
    hasPermission.mockImplementation((resource) => resource !== 'settings' || canReadSettings);
    const slot = { id: '11', role: 'IMAGE', required: true, dueAt: null, assignment: 'HUMAN', assigneeUserId: 'member-1' };
    const firstPlan = { ...planned, slots: [slot] };
    const nextPlan = { ...planned, plannedItemId: 'item-2', title: 'Follow-up', slots: [{ ...slot, id: '22', assigneeUserId: null }] };
    fetchMock.mockImplementation(async (path: string) => {
      if (path === listPath) return response({ items: [firstPlan, nextPlan], hasMore: false });
      if (path === slotsPath) return response(firstPlan);
      if (path === planPath + '/item-2/slots') return response(nextPlan);
      if (path === '/settings/team') return response({
        users: [{ user: { id: 'member-1', email: 'member@example.test', profile: { name: 'Linh Nguyen' } } }],
      });
      return { ok: false };
    });

    renderPlan();
    await screen.findByTestId('production-plan-item');
    expect(fetchMock).not.toHaveBeenCalledWith('/settings/team');
    fireEvent.click(screen.getByTestId('production-plan-view-human'));
    const assigned = within(await screen.findByTestId('production-work-slot-11'));
    if (canReadSettings) {
      await assigned.findByText('Linh Nguyen');
      expect(assigned.queryByText('member@example.test')).toBeNull();
    } else {
      expect(assigned.getByText('Current assignee')).toBeTruthy();
      expect(fetchMock).not.toHaveBeenCalledWith('/settings/team');
    }
    expect(within(screen.getByTestId('production-work-slot-22')).getByText('Unassigned')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Plan editor' }));
    fireEvent.change(screen.getByTestId('production-plan-item'), { target: { value: 'item-2' } });
    const secondEditor = within(await screen.findByTestId('production-slot-22'));
    if (canReadSettings) {
      expect(secondEditor.getByRole('option', { name: 'Linh Nguyen' })).toBeTruthy();
      expect(fetchMock.mock.calls.filter(([path]) => path === '/settings/team')).toHaveLength(1);
    } else {
      expect(secondEditor.queryByRole('option', { name: 'Linh Nguyen' })).toBeNull();
    }
  });

  it('retries an uncertain creation with the same command ID', async () => {
    fetchMock.mockImplementation(async (path: string, request?: RequestInit) => {
      if (path === listPath) return response({ items: [], hasMore: false });
      if (request?.method === 'POST' && fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST').length === 1) {
        throw new Error('Response lost');
      }
      return response({ ...planned, slots: [] });
    });
    renderPlan();
    fireEvent.change(screen.getByTestId('production-plan-create-title'), { target: { value: 'Launch' } });
    fireEvent.click(screen.getByTestId('production-plan-create'));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByTestId('production-plan-create'));
    await screen.findByTestId('production-plan-new-draft');
    const posts = fetchMock.mock.calls.filter(([, request]) => request?.method === 'POST');
    expect(posts).toHaveLength(2);
    expect(posts[0][1].body).toBe(posts[1][1].body);
  });
});
