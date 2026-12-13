import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function verifyResearchBriefStudio({ context, page, baseUrl, record, snap, sessionCommand }) {
  const title = 'CI Research Evidence';
  const observed = 'Observed offer evidence for the persisted research-to-brief journey.';
  const briefTitle = 'CI Evidence Brief';
  const draftText = 'A new draft from the saved evidence and brief objective.';
  const write = (method, endpoint) => page.waitForResponse((response) =>
    response.request().method() === method && new URL(response.url()).pathname === endpoint,
  { timeout: 15000 });
  try {
    const campaignResponse = await sessionCommand(context, '/campaigns', { name: 'CI Evidence Campaign' });
    assert.equal(campaignResponse.status(), 201);
    const campaign = await campaignResponse.json();
    const itemsEndpoint = `/campaigns/${encodeURIComponent(campaign.id)}/planned-items`;
    const planResponse = await sessionCommand(context, itemsEndpoint, { commandId: randomUUID(), title: 'CI Evidence Plan Item' });
    assert.equal(planResponse.status(), 201);
    const plan = await planResponse.json();
    assert.equal(plan.draftId, null);

    const item = await sessionCommand(context, '/competitors/import', {
      platform: 'facebook', title, content: observed, url: 'https://example.invalid/ci-research-evidence',
    });
    assert.equal(item.status(), 201, 'Research evidence import must commit');
    const { inserted, createdIds } = await item.json();
    assert.equal(inserted, 1);
    const [itemId] = createdIds;
    assert.ok(itemId);
    const itemResponse = await context.request.get(`${baseUrl}/api/competitors/items/${encodeURIComponent(itemId)}`);
    assert.equal(itemResponse.status(), 200);
    const savedItem = await itemResponse.json();
    assert.match(savedItem.contentHash, /^[a-f0-9]{64}$/);

    await page.goto(`${baseUrl}/competitors?itemId=${encodeURIComponent(itemId)}`, { waitUntil: 'domcontentloaded' });
    const evidence = page.getByRole('dialog', { name: title });
    await evidence.getByText(observed, { exact: true }).waitFor({ timeout: 15000 });
    await evidence.locator(`a[href="/briefs?itemId=${encodeURIComponent(itemId)}"]`).click();
    await page.waitForURL((url) => url.pathname === '/briefs' && url.searchParams.get('itemId') === itemId);
    const form = page.locator('form').filter({ has: page.locator('input[name="title"]') });
    const checkbox = form.getByRole('checkbox', { name: title });
    await checkbox.waitFor({ timeout: 15000 });
    assert.ok(await checkbox.isChecked());
    await form.locator('input[name="title"]').fill(briefTitle);
    await form.locator('textarea[name="objective"]').fill('Turn the observed offer into a reviewable content objective.');
    await form.locator('textarea[name="instructions"]').fill('Keep the offer fact-bound and cite the saved research.');
    await form.locator('select[name="campaignId"]').selectOption(campaign.id);
    const [brief] = await Promise.all([write('POST', '/api/content-briefs'), form.locator('button[type="submit"]').click()]);
    assert.equal(brief.status(), 201, 'Brief creation must commit');
    const savedBrief = await brief.json();
    assert.equal(savedBrief.campaignId, campaign.id);
    assert.equal(savedBrief.evidence[0].itemId, itemId);
    assert.equal(savedBrief.evidence[0].content, observed);
    assert.equal(savedBrief.evidence[0].contentHash, savedItem.contentHash);

    await page.waitForURL((url) => url.pathname === '/briefs' && url.searchParams.get('briefId') === savedBrief.id);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('select[name="plannedItemId"]').selectOption(plan.plannedItemId);
    const draftEndpoint = `/api/content-briefs/${encodeURIComponent(savedBrief.id)}/draft`;
    const [draftResponse] = await Promise.all([
      write('POST', draftEndpoint),
      page.getByRole('button', { name: /^(Start content draft|Bắt đầu bản nháp)$/ }).click(),
    ]);
    assert.equal(draftResponse.status(), 201, 'Brief draft creation must commit');
    const draft = await draftResponse.json();
    assert.equal(draft.briefId, savedBrief.id);
    assert.equal(draft.campaignId, campaign.id);
    assert.equal(draft.plannedItemId, plan.plannedItemId);
    const linkedPlan = await context.request.get(`${baseUrl}/api${itemsEndpoint}/${encodeURIComponent(plan.plannedItemId)}/slots`);
    assert.equal(linkedPlan.status(), 200);
    assert.equal((await linkedPlan.json()).draftId, draft.id);
    const replay = await sessionCommand(context, draftEndpoint.slice('/api'.length), draftResponse.request().postDataJSON());
    assert.equal(replay.status(), 201);
    assert.equal((await replay.json()).id, draft.id);
    const changedCommand = await sessionCommand(context, draftEndpoint.slice('/api'.length), {
      ...draftResponse.request().postDataJSON(), plannedItemId: randomUUID(),
    });
    assert.equal(changedCommand.status(), 409);
    assert.equal((await changedCommand.json()).code, 'DRAFT_COMMAND_CONFLICT');
    await page.waitForURL((url) => url.pathname === '/studio' && url.searchParams.get('draftId') === draft.id);
    const briefContext = page.getByRole('region', { name: /Brief context|Ngữ cảnh brief/i });
    await briefContext.getByText(briefTitle, { exact: true }).waitFor({ timeout: 15000 });
    const canvas = page.locator('textarea[rows="13"]');
    await canvas.waitFor({ timeout: 15000 });
    assert.equal(await canvas.inputValue(), '', 'Research prose must stay in context');
    await canvas.fill(draftText);
    const [draftSave] = await Promise.all([
      write('PUT', `/api/content-drafts/${encodeURIComponent(draft.id)}`),
      page.getByRole('button', { name: /^(Save Draft|Save Changes|Lưu bản nháp|Lưu thay đổi)$/i }).click(),
    ]);
    assert.equal(draftSave.status(), 200);
    const updated = await draftSave.json();
    assert.equal(updated.briefId, savedBrief.id);
    assert.equal(updated.plannedItemId, plan.plannedItemId);
    assert.equal(updated.content, draftText);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction((text) => document.querySelector('textarea[rows="13"]')?.value === text, draftText, { timeout: 15000 });
    await snap(page, 'research-brief-studio-lineage.png');

    await briefContext.getByRole('link', { name: title, exact: true }).click();
    await evidence.getByText(observed, { exact: true }).waitFor({ timeout: 15000 });
    record('research-evidence-brief-studio-lineage', true,
      `itemId=${itemId} briefId=${savedBrief.id} campaignId=${campaign.id} plannedItemId=${plan.plannedItemId} draftId=${draft.id}`);
  } catch (error) {
    record('research-evidence-brief-studio-lineage', false, String(error));
    await snap(page, 'research-brief-studio-failure.png').catch(() => {});
  }
}
