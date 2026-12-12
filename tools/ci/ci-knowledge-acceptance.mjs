import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function verifyKnowledge({ context, page, baseUrl, record, snap, sessionCommand }) {
  try {
    const brandResponse = await sessionCommand(context, '/brands', { name: 'Knowledge acceptance school' });
    assert.ok(brandResponse.ok(), `Brand creation HTTP ${brandResponse.status()}`);
    const brand = await brandResponse.json();
    const endpoint = `/brands/${brand.id}/knowledge`;
    await page.goto(`${baseUrl}/brands/${brand.id}/knowledge`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /^(Add knowledge|Thêm tri thức)$/ }).click();
    const dialog = page.getByRole('dialog').filter({ has: page.locator('textarea[name="content"]') });
    await dialog.locator('input[name="title"]').fill('Verified tuition fixture');
    await dialog.locator('textarea[name="content"]').fill('Course A tuition is 100 units.');
    await dialog.locator('input[name="source"]').fill('Signed tuition list v1');
    await dialog.locator('select[name="kind"]').selectOption('offer');
    await dialog.locator('select[name="status"]').selectOption('verified');
    const created = page.waitForResponse((response) => new URL(response.url()).pathname === `/api${endpoint}` && response.request().method() === 'POST' && response.status() === 201);
    await dialog.getByRole('button', { name: /^(Save knowledge|Lưu tri thức)$/ }).click();
    const entry = await (await created).json();
    await dialog.waitFor({ state: 'hidden' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByText('Verified tuition fixture', { exact: true }).waitFor();
    const getContext = async () => {
      const response = await context.request.get(`${baseUrl}/api${endpoint}/context`);
      assert.ok(response.ok(), `Knowledge context HTTP ${response.status()}`);
      return response.json();
    };
    assert.ok((await getContext()).some((item) => item.id === entry.id && item.revision === 1 && item.source === 'Signed tuition list v1'));
    record('knowledge-manual-ui-persists-source-without-ai', true);
    const row = page.getByRole('row').filter({ hasText: 'Verified tuition fixture' });
    await row.getByRole('button', { name: /^(Edit|Chỉnh sửa|Sửa)$/ }).click();
    await dialog.locator('select[name="status"]').selectOption('disabled');
    await dialog.locator('textarea[name="content"]').fill('Withdrawn offer retained in version history.');
    const saved = page.waitForResponse((response) => new URL(response.url()).pathname === `/api${endpoint}/${entry.id}` && response.request().method() === 'PUT' && response.status() === 200);
    await dialog.getByRole('button', { name: /^(Save knowledge|Lưu tri thức)$/ }).click();
    await saved;
    await dialog.waitFor({ state: 'hidden' });
    assert.ok(!(await getContext()).some((item) => item.id === entry.id));
    const historyResponse = await context.request.get(`${baseUrl}/api${endpoint}/${entry.id}/history`);
    assert.ok(historyResponse.ok());
    const history = await historyResponse.json();
    assert.deepEqual(history.map((item) => item.revision), [2, 1]);
    assert.equal(history[1].snapshot.content, 'Course A tuition is 100 units.');
    record('knowledge-disable-excludes-context-and-preserves-history', true);
    const material = { title: 'Ineligible fact', kind: 'fact', content: 'Do not use this claim.', source: 'Synthetic acceptance fixture', status: 'unverified' };
    const excluded = [];
    for (const values of [{}, { status: 'verified', expiresAt: '2020-01-01T00:00:00Z' }, { status: 'verified', validFrom: '2099-01-01T00:00:00Z' }]) {
      const response = await sessionCommand(context, endpoint, { ...material, ...values, commandId: randomUUID() });
      assert.ok(response.ok());
      excluded.push((await response.json()).id);
    }
    assert.ok(!(await getContext()).some((item) => excluded.includes(item.id)));
    record('knowledge-expiry-future-and-unverified-claims-excluded', true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await snap(page, 'knowledge-validity-and-provenance.png');
  } catch (error) {
    record('knowledge-lifecycle-acceptance', false, String(error));
    await snap(page, 'knowledge-failure.png').catch(() => {});
  }
}
