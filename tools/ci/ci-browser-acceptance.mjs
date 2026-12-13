#!/usr/bin/env node
/**
 * CI Browser Acceptance & Real Screenshot Capture for Losa247 Studio.
 * Executes against a live production-compose candidate at BASE_URL (default http://localhost:4007).
 * Uses controlled internal CI test identities only (no external credentials or providers).
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { verifyKnowledge } from './ci-knowledge-acceptance.mjs';
import { verifyResearchBriefStudio } from './ci-research-brief-acceptance.mjs';

const e2eRequire = createRequire(path.resolve('e2e/package.json'));
const { chromium } = e2eRequire('@playwright/test');

const BASE_URL = (process.env.BASE_URL || 'http://localhost:4007').replace(/\/+$/, '');
const OUT_DIR = path.resolve(process.env.OUT_DIR || '/tmp/losa-browser-evidence');
fs.mkdirSync(OUT_DIR, { recursive: true });

const TEST_EMAIL = 'owner-ci@losa247.internal';
const TEST_PASSWORD = 'Losa247!CiStrongPass99';
const TEST_NAME = 'CI Workspace Owner';
const TEST_COMPANY = 'Losa247 Marketing Team';

const results = {
  baseUrl: BASE_URL,
  startedAt: new Date().toISOString(),
  checks: [],
  pageErrors: [],
  http5xx: [],
  screenshots: [],
};

function record(name, passed, details = '') {
  results.checks.push({ name, passed, details });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${name}${details ? ` — ${details}` : ''}`);
}

async function snap(page, filename) {
  const fullPath = path.join(OUT_DIR, filename);
  await page.screenshot({ path: fullPath, fullPage: false });
  results.screenshots.push(filename);
  console.log(`  📸 Saved ${filename}`);
}

async function settle(page, ms = 1200) {
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(ms);
}

async function sessionCommand(context, endpoint, data, method = 'POST') {
  const csrf = (await context.cookies(BASE_URL)).find((cookie) => cookie.name === 'csrf_token');
  assert.ok(csrf, 'The authenticated context must have a CSRF cookie');
  return context.request.fetch(BASE_URL + '/api' + endpoint, {
    method,
    headers: { 'x-csrf-token': decodeURIComponent(csrf.value) },
    data,
  });
}

async function createSignedInAccount(ownerContext, email, password, observePage, role = 'USER') {
  const created = await sessionCommand(ownerContext, '/settings/team/create-user', { email, password, role });
  assert.ok(created.ok(), `create ${email} status ${created.status()}`);
  const accountContext = await browser.newContext({ locale: 'vi-VN', acceptDownloads: true });
  try {
  accountContext.on('page', observePage);
  const page = await accountContext.newPage();
  await page.goto(BASE_URL + '/auth/login', { waitUntil: 'domcontentloaded' });
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/auth'), { timeout: 20000 });
  const self = await accountContext.request.get(BASE_URL + '/api/user/self');
  assert.equal(self.status(), 200);
  return { context: accountContext, page, user: await self.json() };
  } catch (error) {
    await accountContext.close();
    throw error;
  }
}

function expectResponse(page, endpoint, method, status) {
  return page.waitForResponse((response) =>
    new URL(response.url()).pathname === '/api' + endpoint &&
    response.request().method() === method && response.status() === status, { timeout: 15000 });
}

async function checkedAction(page, endpoint, method, status, click) {
  const [response] = await Promise.all([
    page.waitForResponse((res) =>
      new URL(res.url()).pathname === '/api' + endpoint && res.request().method() === method,
    { timeout: 15000 }),
    click(),
  ]);
  if (response.status() !== status) {
    const body = await response.json().catch(() => null);
    const code = typeof body?.code === 'string' && /^[A-Z0-9_]{1,80}$/.test(body.code) ? ' ' + body.code : '';
    assert.fail(method + ' ' + endpoint + ' returned ' + response.status() + code + ', expected ' + status);
  }
  return response.json();
}

const imageName = 'asymmetric-8x2.png';
const videoName = 'motion.mp4';
const originalNames = [imageName, videoName];
const fixtureBytes = (name) => fs.readFileSync(path.resolve('e2e/fixtures', name.replace(/^planned-/, '')));

async function attachOriginals(writer, names) {
  await writer.getByRole('button', { name: /Attach Media|\u0110\u00ednh k\u00e8m Media/i }).click();
  const picker = writer.getByRole('dialog');
  const uploadStatuses = [];
  const recordUpload = (response) => {
    if (new URL(response.url()).pathname === '/api/files/upload-simple' && response.request().method() === 'POST') {
      uploadStatuses.push(response.status());
    }
  };
  writer.on('response', recordUpload);
  try {
    await picker.locator('input[type="file"]').first().setInputFiles(names.map((name) => ({
      name,
      mimeType: name.endsWith('.png') ? 'image/png' : 'video/mp4',
      buffer: fixtureBytes(name),
    })));
    for (let attempt = 0; attempt < 50; attempt++) {
      if (uploadStatuses.length === names.length || uploadStatuses.some((status) => status !== 201)) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.deepEqual(uploadStatuses, names.map(() => 201), 'Every original upload must commit');
  } finally {
    writer.off('response', recordUpload);
  }
  for (const name of names) await picker.getByText(name, { exact: true }).click();
  await picker.getByRole('button', {
    name: new RegExp('^(Confirm|X\u00e1c nh\u1eadn)\\s*\\(' + names.length + '\\)', 'i'),
  }).click();
}

const browser = await chromium.launch({ headless: true });

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'vi-VN',
  });
  const observePage = (observedPage) => {
    observedPage.on('pageerror', (err) => {
      results.pageErrors.push({ url: observedPage.url(), message: String(err?.message || err) });
    });
    observedPage.on('response', (res) => {
      if (res.status() >= 500) {
        results.http5xx.push({ url: res.url(), status: res.status() });
      }
    });
  };
  context.on('page', observePage);
  const page = await context.newPage();

  // 1. Login page & AGPL-3.0 Source link
  await page.goto(`${BASE_URL}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await settle(page, 1200);
  const agplVisible = await page.locator('a:has-text("AGPL-3.0 Source")').first().isVisible().catch(() => false);
  record('auth-login-renders-and-agpl-notice', agplVisible, `url=${page.url()}`);
  await snap(page, '01-auth-login.png');

  // 2. First-owner bootstrap under DISABLE_REGISTRATION=true
  await page.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await settle(page, 1200);
  const emailInput = page.locator('input[name="email"]');
  const canBootstrap = await emailInput.isVisible().catch(() => false);
  record('first-owner-bootstrap-form-visible-under-disable-registration', canBootstrap);
  await snap(page, '02-first-owner-register.png');

  if (canBootstrap) {
    await emailInput.fill(TEST_EMAIL);
    await page.locator('input[name="password"]').fill(TEST_PASSWORD);
    await page.locator('input[name="name"]').fill(TEST_NAME);
    await page.locator('input[name="company"]').fill(TEST_COMPANY);
    await page.locator('button[type="submit"]').click();
    await page.waitForTimeout(3500);
    await settle(page, 1500);
  }

  // Ensure signed in (registration either sets cookie or redirects to /auth/login)
  if (page.url().includes('/auth')) {
    await page.goto(`${BASE_URL}/auth/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await settle(page, 800);
    await page.locator('input[name="email"]').fill(TEST_EMAIL);
    await page.locator('input[name="password"]').fill(TEST_PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForTimeout(3500);
    await settle(page, 1500);
  }
  record('owner-authenticated-session-active', !page.url().includes('/auth/login'), `url=${page.url()}`);

  // 3. Verify public registration lockout in a separate unauthenticated context
  const anonContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const anonPage = await anonContext.newPage();
  await anonPage.goto(`${BASE_URL}/auth`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await settle(anonPage, 1000);
  const lockoutText = await anonPage.textContent('body').catch(() => '');
  const regFormHidden = !(await anonPage.locator('input[name="company"]').isVisible().catch(() => false));
  const lockoutPassed = regFormHidden && /disabled|tắt|đăng nhập/i.test(lockoutText || '');
  record('public-registration-locked-after-first-owner', lockoutPassed, `formHidden=${regFormHidden}`);
  await snap(anonPage, '03-registration-lockout.png');
  await anonContext.close();

  // 4. Key-free onboarding (/setup): click "Finish setup" directly (without AI keys — verifies GR-G21 live!)
  if (page.url().includes('/setup')) {
    await snap(page, '04-keyfree-onboarding.png');
    const finishBtn = page
      .locator('button:visible')
      .filter({ hasText: /Finish setup|Hoàn tất/i })
      .first();
    if (await finishBtn.isVisible().catch(() => false)) {
      await finishBtn.click();
      await page.waitForURL((u) => !u.pathname.startsWith('/setup'), { timeout: 20000 }).catch(() => {});
      await settle(page, 1500);
    }
  }
  record('keyfree-onboarding-completed-or-bypassed', !page.url().includes('/setup'), `url=${page.url()}`);

  const self = await context.request.get(BASE_URL + '/api/user/self');
  const marketingCore = self.ok() && (await self.json()).productProfile === 'MARKETING_CORE';
  record('marketing-core-runtime-profile', marketingCore, `status=${self.status()}`);

  if (marketingCore) {
    for (const editorPath of ['/media/designer', '/media/ai-designer', '/media/openrouter']) {
      try {
        await page.goto(BASE_URL + editorPath, { waitUntil: 'domcontentloaded' });
        const fallback = page.getByTestId('profile-route-unavailable');
        await fallback.getByRole('heading', { level: 1 }).waitFor({ timeout: 15000 });
        await fallback.locator('a[href="/files"]').click();
        await page.waitForURL((url) => url.pathname === '/files', { timeout: 15000 });
        record('marketing-core-editor-offers-files-' + editorPath.split('/').at(-1), true);
      } catch (error) {
        record('marketing-core-editor-offers-files-' + editorPath.split('/').at(-1), false, String(error));
      }
    }
    await verifyKnowledge({ context, page, baseUrl: BASE_URL, record, snap, sessionCommand });
    await verifyResearchBriefStudio({ context, page, baseUrl: BASE_URL, record, snap, sessionCommand });
    try {
      await page.goto(BASE_URL + '/settings/storage/providers', { waitUntil: 'domcontentloaded' });
      const drive = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Google Drive' }) });
      await drive.getByText(/Google Drive connection is not configured|Máy chủ chưa được cấu hình để kết nối Google Drive/i).waitFor();
      assert.equal(await drive.getByRole('button', { name: /Connect Google Drive|Kết nối Google Drive/i }).count(), 0);
      const availability = await context.request.get(BASE_URL + '/api/files/drive-uploads/availability');
      assert.equal(availability.status(), 200);
      assert.deepEqual(await availability.json(), { enabled: false, ready: false });
      const blocked = await sessionCommand(context, '/settings/storage/drive/oauth/start', {});
      assert.equal(blocked.status(), 503);
      assert.equal((await blocked.json()).code, 'DRIVE_OAUTH_NOT_CONFIGURED');
      record('drive-no-credential-setup', true, 'Authenticated Settings and OAuth admission');
    } catch (error) {
      record('drive-no-credential-setup', false, String(error));
    }
  }

  // Persist a draft in the migrated CI database and verify optimistic concurrency through Studio.
  const draftPage = await context.newPage();
  const otherEditor = await context.newPage();
  try {
    const save = /^(Save Draft|Save Changes|L\u01b0u b\u1ea3n nh\u00e1p|L\u01b0u thay \u0111\u1ed5i)$/i;
    const canvas = (editor) => editor.locator('textarea[rows="13"]');
    const waitForSave = (editor, method, status) => editor.waitForResponse((response) =>
      response.request().method() === method &&
      new URL(response.url()).pathname.includes('/content-drafts') &&
      response.status() === status,
    { timeout: 15000 });

    await draftPage.goto(BASE_URL + '/studio?draft=new', { waitUntil: 'domcontentloaded' });
    await canvas(draftPage).fill('Channel-free draft CI fixture');
    await Promise.all([waitForSave(draftPage, 'POST', 201), draftPage.getByRole('button', { name: save }).click()]);
    await draftPage.waitForURL((url) => url.searchParams.has('draftId'), { timeout: 15000 });
    const draftUrl = draftPage.url();

    await otherEditor.goto(draftUrl, { waitUntil: 'domcontentloaded' });
    await otherEditor.waitForFunction(() =>
      document.querySelector('textarea[rows="13"]')?.value === 'Channel-free draft CI fixture');
    await canvas(draftPage).fill('First editor saved revision two');
    await Promise.all([waitForSave(draftPage, 'PUT', 200), draftPage.getByRole('button', { name: save }).click()]);

    await canvas(otherEditor).fill('Second editor keeps conflicting edits');
    await Promise.all([waitForSave(otherEditor, 'PUT', 409), otherEditor.getByRole('button', { name: save }).click()]);
    const conflict = await canvas(otherEditor).inputValue() === 'Second editor keeps conflicting edits';
    await draftPage.reload({ waitUntil: 'domcontentloaded' });
    await draftPage.waitForFunction(() =>
      document.querySelector('textarea[rows="13"]')?.value === 'First editor saved revision two');
    const libraryResponse = await draftPage.request.get(BASE_URL + '/api/content-drafts?page=0');
    const library = libraryResponse.ok() ? await libraryResponse.json() : { items: [] };
    const savedId = new URL(draftUrl).searchParams.get('draftId');
    record('studio-channel-free-draft-reopen-and-revision-conflict',
      conflict && library.items.some((item) => item.id === savedId && item.content === 'First editor saved revision two'));
    await snap(draftPage, '18-studio-channel-free-draft.png');
  } catch (error) {
    record('studio-channel-free-draft-reopen-and-revision-conflict', false, String(error));
  } finally {
    await otherEditor.close();
    await draftPage.close();
  }

  let plannedCaption;
  if (marketingCore) {
    const planner = await context.newPage();
    const otherPlanner = await context.newPage();
    const check = 'campaign-facebook-plan-before-draft-with-revision-fence';
    try {
      const created = await sessionCommand(context, '/campaigns', { name: 'Facebook Planning CI' });
      assert.equal(created.status(), 201);
      const campaign = await created.json();
      assert.ok(campaign.id);
      const itemsPath = `/campaigns/${campaign.id}/planned-items`;
      const openPlanning = async (tab) => {
        await tab.goto(`${BASE_URL}/campaigns/${campaign.id}`, { waitUntil: 'domcontentloaded' });
        await settle(tab, 400);
        const planningName = /^(Planning|Lập kế hoạch|Kế hoạch)$/i;
        await tab.getByRole('tablist').waitFor();
        const planningTab = tab.getByRole('tab', { name: planningName });
        if (await planningTab.isVisible()) {
          await planningTab.click();
        } else {
          await tab.getByRole('button', { name: /More sections|Thêm mục/i }).click();
          await tab.getByRole('menuitem', { name: planningName }).click();
        }
        await tab.getByTestId('facebook-production-plan').waitFor();
      };

      await openPlanning(planner);
      await planner.getByTestId('production-plan-create-title').fill('Facebook plan before writing');
      const [itemResponse] = await Promise.all([
        expectResponse(planner, itemsPath, 'POST', 201),
        planner.getByTestId('production-plan-create').click(),
      ]);
      const item = await itemResponse.json();
      assert.ok(item.plannedItemId);
      assert.equal(item.draftId, null);
      assert.deepEqual(item.slots, []);
      const endpoint = `${itemsPath}/${item.plannedItemId}/slots`;

      // The same command must resolve to the same planned item.
      const replay = await sessionCommand(context, itemsPath, itemResponse.request().postDataJSON());
      assert.equal(replay.status(), 201);
      assert.equal((await replay.json()).plannedItemId, item.plannedItemId);

      const plannedIds = [item.plannedItemId];
      for (const title of ['Offer follow-up', 'Customer questions', 'Product benefits', 'Campaign recap']) {
        const command = { title, commandId: randomUUID() };
        const created = await sessionCommand(context, itemsPath, command);
        assert.equal(created.status(), 201);
        const { plannedItemId, draftId } = await created.json();
        assert.equal(draftId, null);
        const repeated = await sessionCommand(context, itemsPath, command);
        assert.equal(repeated.status(), 201);
        assert.equal((await repeated.json()).plannedItemId, plannedItemId);
        plannedIds.push(plannedItemId);
      }
      const persisted = await context.request.get(BASE_URL + '/api' + itemsPath + '?page=0');
      assert.equal(persisted.status(), 200);
      assert.deepEqual((await persisted.json()).items.map(({ plannedItemId }) => plannedItemId).sort(), plannedIds.sort());

      // Start both tabs with the same persisted revision.
      await openPlanning(otherPlanner);
      await otherPlanner.getByTestId('production-plan-item').locator('option').filter({ hasText: 'Campaign recap' }).waitFor({ state: 'attached' });
      assert.equal(await otherPlanner.getByTestId('production-plan-item').locator('option').count(), 5);
      await otherPlanner.getByTestId('production-plan-item').selectOption(item.plannedItemId);
      await otherPlanner.getByTestId('production-plan-add-TEXT').click();

      const slotRows = (tab, role) => tab.locator(`fieldset[data-slot-role="${role}"]`);
      await planner.getByTestId('production-plan-add-IMAGE').click();
      await planner.getByTestId('production-plan-add-IMAGE').click();
      const aiImageSlot = slotRows(planner, 'IMAGE').nth(1);
      await aiImageSlot.getByTestId('production-slot-assignment').selectOption('AI');
      const aiRequired = aiImageSlot.getByRole('checkbox');
      await aiRequired.click();
      assert.equal(await aiRequired.getAttribute('aria-checked'), 'false');
      await planner.getByTestId('production-plan-add-USER_VIDEO').click();
      assert.deepEqual(await slotRows(planner, 'USER_VIDEO').getByTestId('production-slot-assignment')
        .locator('option').evaluateAll((options) => options.map((option) => option.value)), ['HUMAN']);

      const [saveResponse] = await Promise.all([
        expectResponse(planner, endpoint, 'PUT', 200),
        planner.getByTestId('production-plan-save').click(),
      ]);
      const saved = await saveResponse.json();
      assert.ok(saved.revision > item.revision);
      assert.equal(saved.draftId, null);
      const images = saved.slots.filter((slot) => slot.role === 'IMAGE');
      assert.equal(images.length, 2);
      assert.notEqual(images[0].id, images[1].id);
      const humanImage = images.find((slot) => slot.assignment === 'HUMAN');
      const aiImage = images.find((slot) => slot.assignment === 'AI');
      const video = saved.slots.find((slot) => slot.role === 'USER_VIDEO');
      assert.ok(humanImage && aiImage && video);

      await Promise.all([
        expectResponse(otherPlanner, endpoint, 'PUT', 409),
        otherPlanner.getByTestId('production-plan-save').click(),
      ]);
      await slotRows(otherPlanner, 'TEXT').waitFor();
      const afterConflict = await context.request.get(BASE_URL + '/api' + endpoint);
      assert.equal(afterConflict.status(), 200);
      assert.deepEqual(await afterConflict.json(), saved);

      // Each producer signs in independently and sees their assigned human work.
      let assignedPlan;
      let assigneeA;
      let assigneeB;
      try {
        assigneeA = await createSignedInAccount(context, `producer-a-${randomUUID()}@losa247.internal`, `Ci!${randomUUID()}`, observePage);
        assigneeB = await createSignedInAccount(context, `producer-b-${randomUUID()}@losa247.internal`, `Ci!${randomUUID()}`, observePage);
        assert.notEqual(assigneeA.user.id, assigneeB.user.id);
        const assignedA = { id: randomUUID(), role: 'IMAGE', required: false, assignment: 'HUMAN', assigneeUserId: assigneeA.user.id };
        const assignedB = { ...assignedA, id: randomUUID(), assigneeUserId: assigneeB.user.id };
        const assigned = await sessionCommand(context, endpoint, {
          expectedRevision: saved.revision,
          slots: [...saved.slots.map(({ selectedReviewId, selectedReview, ...slot }) => slot), assignedA, assignedB],
        }, 'PUT');
        assert.equal(assigned.status(), 200);
        assignedPlan = await assigned.json();
        assert.equal(assignedPlan.slots.find((slot) => slot.id === assignedA.id).assigneeUserId, assigneeA.user.id);
        assert.equal(assignedPlan.slots.find((slot) => slot.id === assignedB.id).assigneeUserId, assigneeB.user.id);

        const verifyMine = async (account, expectedId, hiddenId) => {
          await openPlanning(account.page);
          await account.page.getByTestId('production-plan-item').selectOption(item.plannedItemId);
          const work = account.page.getByTestId('facebook-production-plan');
          await work.getByTestId('production-plan-view-human').click();
          const mine = work.getByRole('checkbox', { name: /Only my assigned work|Chỉ việc được giao cho tôi/i });
          await mine.click();
          assert.equal(await mine.getAttribute('aria-checked'), 'true');
          await work.getByTestId(`production-work-slot-${expectedId}`).waitFor();
          assert.equal(await work.getByTestId(`production-work-slot-${hiddenId}`).count(), 0);
          assert.equal(await work.getByTestId(`production-work-slot-${aiImage.id}`).count(), 0);
        };
        await verifyMine(assigneeA, assignedA.id, assignedB.id);
        await verifyMine(assigneeB, assignedB.id, assignedA.id);
        record('campaign-production-two-account-assignee-handoff', true,
          'Two authenticated producers see distinct assigned slots with Mine scoping');
      } finally {
        await assigneeA?.context.close();
        await assigneeB?.context.close();
      }

      await openPlanning(planner);
      await planner.getByTestId('production-plan-item').selectOption(item.plannedItemId);
      const workPlan = planner.getByTestId('facebook-production-plan');
      const workRow = (slot) => workPlan.getByTestId(`production-work-slot-${slot.id}`);
      await workPlan.getByTestId('production-plan-view-human').click();
      await workRow(humanImage).waitFor();
      await workRow(video).waitFor();
      assert.equal(await workRow(aiImage).count(), 0);
      await workPlan.getByTestId('production-plan-view-ai').click();
      await workRow(aiImage).waitFor();
      assert.equal(await workRow(humanImage).count(), 0);
      assert.equal(await workRow(video).count(), 0);
      await snap(planner, '21-campaign-facebook-production-plan.png');

      await openPlanning(planner);
      await planner.getByTestId('production-plan-item').selectOption(item.plannedItemId);
      await planner.getByTestId('production-plan-new-draft').click();
      await planner.locator('textarea[rows="13"]').fill('Canonical draft linked after planning');
      const [draftResponse] = await Promise.all([
        expectResponse(planner, '/content-drafts', 'POST', 201),
        planner.getByRole('button', { name: /^(Save Draft|Lưu bản nháp)$/i }).click(),
      ]);
      const draft = await draftResponse.json();
      assert.equal(draft.campaignId, campaign.id);
      const linked = await context.request.get(BASE_URL + '/api' + endpoint);
      assert.equal(linked.status(), 200);
      const linkedPlan = await linked.json();
      assert.equal(linkedPlan.draftId, draft.id);
      assert.deepEqual(linkedPlan.slots, assignedPlan.slots);
      const captionSlot = { id: randomUUID(), role: 'TEXT', required: true, assignment: 'HUMAN' };
      const configured = await sessionCommand(context, endpoint, {
        expectedRevision: linkedPlan.revision,
        slots: [...linkedPlan.slots.map(({ selectedReviewId, selectedReview, ...slot }) => slot), captionSlot],
      }, 'PUT');
      assert.equal(configured.status(), 200);
      plannedCaption = { endpoint, openPlanning, draftId: draft.id, slotId: captionSlot.id, humanImageId: humanImage.id, videoSlotId: video.id };
      record(check, true, 'Five persisted plan items with replay, independent slots, conflict, separate work views and canonical Studio link');
    } catch (error) {
      record(check, false, String(error));
    } finally {
      await otherPlanner.close();
      await planner.close();
    }
  }

  // Two independent sessions exercise original bytes, review feedback, CAS resubmission and manual receipts.
  if (marketingCore) {
    const writer = await context.newPage();
    const reviewerContext = await browser.newContext({ locale: 'vi-VN', acceptDownloads: true });
    reviewerContext.on('page', observePage);
    const reviewer = await reviewerContext.newPage();
    try {
      const reviewerEmail = 'reviewer-ci@losa247.internal';
      const reviewerPassword = `Ci!${randomUUID()}`;
      const createdReviewer = await sessionCommand(context, '/settings/team/create-user', {
        email: reviewerEmail, password: reviewerPassword, role: 'ADMIN',
      });
      assert.ok(createdReviewer.ok(), `create reviewer status ${createdReviewer.status()}`);
      await reviewer.goto(BASE_URL + '/auth/login', { waitUntil: 'domcontentloaded' });
      await reviewer.locator('input[name="email"]').fill(reviewerEmail);
      await reviewer.locator('input[name="password"]').fill(reviewerPassword);
      await reviewer.locator('button[type="submit"]').click();
      await reviewer.waitForURL((u) => !u.pathname.startsWith('/auth'), { timeout: 20000 });

      if (plannedCaption) {
        try {
          const { endpoint, openPlanning, draftId, slotId, humanImageId, videoSlotId } = plannedCaption;
          const slot = writer.getByTestId('component-review-slot-' + slotId);
          const componentEndpoint = `/content-drafts/${draftId}/component-reviews/${slotId}`;
          const captionInput = writer.locator('textarea[rows="13"]');
          const submitCaption = async () => {
            return checkedAction(writer, componentEndpoint, 'POST', 201, () =>
              slot.getByRole('button', { name: /Submit for Approval|G\u1eedi (?:ph\u00ea )?duy\u1ec7t/i }).click());
          };
          await writer.goto(BASE_URL + '/studio?draftId=' + encodeURIComponent(draftId), { waitUntil: 'domcontentloaded' });
          await slot.waitFor();
          const previous = await submitCaption();
          assert.equal(previous.component.slotId, slotId);
          assert.equal(previous.component.submittedVia, 'HUMAN');
          await reviewer.goto(BASE_URL + '/approvals?draftId=' + encodeURIComponent(draftId) +
            '&reviewId=' + encodeURIComponent(previous.id), { waitUntil: 'domcontentloaded' });
          const reviewCard = reviewer.locator('article[id="' + previous.id + '"]');
          await reviewCard.getByRole('textbox', { name: /Reason|L\u00fd do/i }).fill('Revise this caption only.');
          await Promise.all([
            expectResponse(reviewer, `/content-drafts/${draftId}/reviews/${previous.id}/decision`, 'POST', 201),
            reviewCard.getByRole('button', { name: /Request changes|Y\u00eau c\u1ea7u (s\u1eeda|ch\u1ec9nh)/i }).click(),
          ]);
          const feedbackPlan = await context.request.get(BASE_URL + '/api' + endpoint);
          assert.equal(feedbackPlan.status(), 200);
          const feedbackSlots = (await feedbackPlan.json()).slots;
          const changed = feedbackSlots.find((entry) => entry.id === slotId);
          assert.equal(changed.selectedReview?.status, 'CHANGES_REQUESTED');
          assert.equal(changed.selectedReviewId, previous.id);
          assert.equal(feedbackSlots.find((entry) => entry.id === humanImageId).selectedReview, null);
          assert.equal(feedbackSlots.find((entry) => entry.id === videoSlotId).selectedReview, null);
          await openPlanning(writer);
          const queue = writer.getByTestId('facebook-production-plan');
          await queue.getByTestId('production-plan-view-human').click();
          await queue.getByTestId('production-work-slot-' + slotId)
            .getByText(/Changes requested|Đã yêu cầu chỉnh sửa/i).waitFor();
          await writer.goto(BASE_URL + '/studio?draftId=' + encodeURIComponent(draftId), { waitUntil: 'domcontentloaded' });
          await slot.waitFor();
          await captionInput.fill('Caption revised after specific feedback');
          await Promise.all([
            expectResponse(writer, '/content-drafts/' + draftId, 'PUT', 200),
            writer.getByRole('button', { name: /^(Save Draft|Save Changes|L\u01b0u b\u1ea3n nh\u00e1p|L\u01b0u thay \u0111\u1ed5i)$/i }).click(),
          ]);
          const replacement = await submitCaption();
          assert.equal(replacement.component.previousReviewId, previous.id);
          assert.equal(replacement.content, 'Caption revised after specific feedback');
          await reviewer.goto(BASE_URL + '/approvals?draftId=' + encodeURIComponent(draftId) +
            '&reviewId=' + encodeURIComponent(replacement.id), { waitUntil: 'domcontentloaded' });
          const replacementCard = reviewer.locator('article[id="' + replacement.id + '"]');
          await Promise.all([
            expectResponse(reviewer, `/content-drafts/${draftId}/reviews/${replacement.id}/decision`, 'POST', 201),
            replacementCard.getByRole('button', { name: /^(Approve|Duy\u1ec7t|Ph\u00ea duy\u1ec7t)$/i }).click(),
          ]);
          record('planned-human-caption-change-and-resubmit', true);
          await snap(reviewer, '22-planned-caption-review.png');

          const targetResponse = await sessionCommand(context, '/content-drafts/manual-targets', {
            name: 'Planned handoff CI', url: 'https://example.invalid/planned', kind: 'MANUAL',
          });
          assert.equal(targetResponse.status(), 201);
          const target = await targetResponse.json();
          await writer.reload({ waitUntil: 'domcontentloaded' });
          await slot.waitFor();

          const draftPath = '/content-drafts/' + draftId;
          const current = await context.request.get(BASE_URL + '/api' + draftPath);
          assert.equal(current.status(), 200);
          const blocked = await sessionCommand(context, draftPath + '/reviews', {
            revision: (await current.json()).revision, targetId: target.id, commandId: randomUUID(),
          });
          assert.equal(blocked.status(), 409);
          assert.equal((await blocked.json()).code, 'PLAN_SLOT_REVIEW_REQUIRED');

          const plannedNames = originalNames.map((name) => 'planned-' + name);
          await attachOriginals(writer, plannedNames);
          const enriched = await checkedAction(writer, draftPath, 'PUT', 200, () =>
            writer.getByRole('button', { name: /^(Save Changes|L\u01b0u thay \u0111\u1ed5i)$/i }).click());
          assert.deepEqual(enriched.attachments.map(({ name }) => name), plannedNames);

          for (const [mediaSlotId, name] of [[humanImageId, plannedNames[0]], [videoSlotId, plannedNames[1]]]) {
            const mediaSlot = writer.getByTestId('component-review-slot-' + mediaSlotId);
            const file = enriched.attachments.find((asset) => asset.name === name);
            await mediaSlot.getByRole('combobox').selectOption(file.fileId);
            const component = await checkedAction(writer, draftPath + '/component-reviews/' + mediaSlotId, 'POST', 201, () =>
              mediaSlot.getByRole('button', { name: /Submit for Approval|G\u1eedi ph\u00ea duy\u1ec7t/i }).click());
            assert.equal(component.component.slotId, mediaSlotId);
            assert.deepEqual(component.attachments.map(({ fileId }) => fileId), [file.fileId]);
            await reviewer.goto(BASE_URL + '/approvals?draftId=' + draftId + '&reviewId=' + component.id,
              { waitUntil: 'domcontentloaded' });
            const mediaCard = reviewer.locator('article[id="' + component.id + '"]');
            const originalPath = draftPath + '/reviews/' + component.id + '/attachments/' + file.fileId;
            await Promise.all([
              expectResponse(reviewer, originalPath, 'GET', 200),
              mediaCard.getByRole('button', { name: /^(Preview|Xem tr\u01b0\u1edbc)$/i }).click(),
            ]);
            await mediaCard.getByRole('button', { name: /^(Close|\u0110\u00f3ng)$/i }).click();
            const decision = await checkedAction(reviewer, draftPath + '/reviews/' + component.id + '/decision', 'POST', 201, () =>
              mediaCard.getByRole('button', { name: /^(Approve|Ph\u00ea duy\u1ec7t)$/i }).click());
            assert.equal(decision.status, 'APPROVED');
          }

          await writer.reload({ waitUntil: 'domcontentloaded' });
          const targetSelect = writer.getByLabel(/Target Channel|K\u00eanh xu\u1ea5t b\u1ea3n m\u1ee5c ti\u00eau/i);
          await targetSelect.selectOption(target.id);
          const targetControls = targetSelect.locator('../..');
          const finalReview = await checkedAction(writer, draftPath + '/reviews', 'POST', 201, () =>
            targetControls.getByRole('button', { name: /Submit for Approval|G\u1eedi ph\u00ea duy\u1ec7t/i }).click());
          assert.equal(finalReview.target.id, target.id);
          assert.equal(finalReview.revision, enriched.revision);
          assert.deepEqual(finalReview.attachments.map(({ name }) => name), plannedNames);
          const reviewPath = draftPath + '/reviews/' + finalReview.id;
          await reviewer.goto(BASE_URL + '/approvals?draftId=' + draftId + '&reviewId=' + finalReview.id,
            { waitUntil: 'domcontentloaded' });
          const finalCard = reviewer.locator('article[id="' + finalReview.id + '"]');
          const approval = await checkedAction(reviewer, reviewPath + '/decision', 'POST', 201, () =>
            finalCard.getByRole('button', { name: /^(Approve|Ph\u00ea duy\u1ec7t)$/i }).click());
          assert.equal(approval.handoffState, 'READY');
          const handoff = await reviewerContext.request.get(BASE_URL + '/api' + reviewPath + '/handoff');
          assert.equal(handoff.status(), 200);
          const verified = await handoff.json();
          assert.equal(verified.content, 'Caption revised after specific feedback');
          assert.equal(verified.materialHash, finalReview.materialHash);
          for (const name of plannedNames) {
            const href = await finalCard.getByRole('link', { name: new RegExp(name) }).getAttribute('href');
            const download = await reviewerContext.request.get(new URL(href, BASE_URL).href);
            assert.equal(download.status(), 200);
            assert.deepEqual(await download.body(), fixtureBytes(name));
          }

          const receiptUrl = 'https://example.invalid/planned/manual-post';
          await finalCard.getByLabel(/Published post URL|Li\u00ean k\u1ebft b\u00e0i \u0111\u00e3 \u0111\u0103ng/i).fill(receiptUrl);
          const receipt = await checkedAction(reviewer, reviewPath + '/manual-receipt', 'POST', 201, () =>
            finalCard.getByRole('button', { name: /Record manual result|Ghi nh\u1eadn k\u1ebft qu\u1ea3 th\u1ee7 c\u00f4ng/i }).click());
          assert.equal(receipt.handoffState, 'MANUAL_REPORTED');
          assert.equal(receipt.receipt.url, receiptUrl);
          const replay = await sessionCommand(reviewerContext, reviewPath + '/manual-receipt', { url: receiptUrl });
          assert.equal(replay.status(), 201);
          assert.deepEqual((await replay.json()).receipt, receipt.receipt);
          await finalCard.getByRole('link', { name: /Original link|Li\u00ean k\u1ebft g\u1ed1c/i }).waitFor();
          await snap(reviewer, '23-planned-manual-handoff.png');
          record('planned-exact-package-manual-handoff', true, 'PG17, two sessions, exact ordered originals and idempotent human-reported receipt');
        } catch (error) {
          const captionPassed = results.checks.some((check) => check.name === 'planned-human-caption-change-and-resubmit' && check.passed);
          if (!captionPassed) record('planned-human-caption-change-and-resubmit', false, String(error));
          record('planned-exact-package-manual-handoff', false, String(error));
        }
      } else {
        record('planned-exact-package-manual-handoff', false, 'The candidate did not prepare a linked planned draft');
      }

      const brandResult = await sessionCommand(context, '/brands', {
        name: 'Thương hiệu Khoá học CI',
        instructions: 'Chỉ sử dụng thông tin học phí đã xác minh.',
        language: 'vi',
      });
      assert.ok(brandResult.ok(), `create brand status ${brandResult.status()}`);
      const brand = await brandResult.json();

      await writer.goto(BASE_URL + '/studio?draft=new', { waitUntil: 'domcontentloaded' });
      const caption = writer.locator('textarea[rows="13"]');
      await caption.fill('Nội dung gốc cần duyệt.');
      await writer.getByLabel(/Brand Voice & Knowledge|Giọng điệu & Tri thức Thương hiệu/i).selectOption(brand.id);
      await attachOriginals(writer, originalNames);
      await writer.getByRole('button', { name: new RegExp(`(Move up|Di chuyển lên) ${videoName}`, 'i') }).click();
      await writer.getByRole('button', { name: /^(Preview|Xem trước)$/i }).click();
      await writer.locator('video').waitFor({ state: 'visible' });
      assert.equal(await writer.locator('video').count(), 1, 'Original video must remain previewable before save');

      const [saved] = await Promise.all([
        expectResponse(writer, '/content-drafts', 'POST', 201),
        writer.getByRole('button', { name: /^(Save Draft|Lưu bản nháp)$/i }).click(),
      ]);
      const draft = await saved.json();
      assert.equal(draft.brandId, brand.id);
      assert.deepEqual(draft.attachments.map((asset) => asset.name), [videoName, imageName]);
      const ids = draft.attachments.map((asset) => asset.fileId).join(',');
      const originalFiles = await context.request.get(BASE_URL + '/api/files/by-ids?ids=' + encodeURIComponent(ids));
      assert.ok(originalFiles.ok(), `inspect stored originals status ${originalFiles.status()}`);
      const originals = (await originalFiles.json()).results;
      assert.equal(originals.length, 2);
      const unauthenticated = await browser.newContext();
      try {
        for (const asset of originals) {
          const originalUrl = new URL(asset.path, BASE_URL);
          assert.equal(originalUrl.origin, BASE_URL);
          const publicRead = await unauthenticated.request.get(originalUrl.href);
          assert.ok([401, 403].includes(publicRead.status()), `Anonymous download status ${publicRead.status()}`);
          const privateRead = await context.request.get(originalUrl.href, { headers: { Range: 'bytes=0-3' } });
          assert.equal(privateRead.status(), 206);
          assert.match(privateRead.headers()['cache-control'], /private/);
        }
      } finally {
        await unauthenticated.close();
      }
      await writer.waitForURL((u) => u.searchParams.get('draftId') === draft.id);
      const targetResult = await sessionCommand(context, '/content-drafts/manual-targets', {
        name: 'Bảng tin nội bộ CI', url: 'https://example.invalid/marketing', kind: 'MANUAL',
      });
      assert.ok(targetResult.ok(), `create manual target status ${targetResult.status()}`);
      const target = await targetResult.json();
      // Seed the target before Studio loads its target list on the new page.
      await writer.reload({ waitUntil: 'domcontentloaded' });
      await writer.getByText(videoName, { exact: true }).waitFor();
      const targetSelect = writer.getByLabel(/Target Channel|Kênh xuất bản mục tiêu/i);
      const submit = writer.getByRole('button', { name: /Submit for Approval|Gửi phê duyệt/i });
      const draftPath = `/content-drafts/${draft.id}`;
      const requestReview = async () => {
        await targetSelect.selectOption(target.id);
        const [sent] = await Promise.all([
          expectResponse(writer, draftPath + '/reviews', 'POST', 201),
          submit.click(),
        ]);
        return sent.json();
      };
      const initial = await requestReview();
      const reviewPath = (review) => `${draftPath}/reviews/${review.id}`;
      const pageFor = (review) => `${BASE_URL}/approvals?draftId=${draft.id}&reviewId=${review.id}`;
      const rejectedSelf = await sessionCommand(context, reviewPath(initial) + '/decision', { decision: 'APPROVE' });
      assert.equal(rejectedSelf.status(), 403);
      assert.equal((await rejectedSelf.json()).code, 'DRAFT_REVIEW_REQUIRES_INDEPENDENT_REVIEWER');
      await reviewer.goto(pageFor(initial), { waitUntil: 'domcontentloaded' });
      const original = reviewer.locator('article').filter({ hasText: 'Nội dung gốc cần duyệt.' });
      await original.getByLabel(/What needs changes|Phần cần chỉnh sửa/i).selectOption('caption');
      await original.getByLabel(/Reason|Lý do từ chối/i).fill('Bổ sung ngày công bố.');
      const [changes] = await Promise.all([
        expectResponse(reviewer, reviewPath(initial) + '/decision', 'POST', 201),
        original.getByRole('button', { name: /Request changes|Yêu cầu chỉnh sửa/i }).click(),
      ]);
      assert.equal((await changes.json()).changeTarget, 'caption');
      await writer.reload({ waitUntil: 'domcontentloaded' });
      await writer.getByText(/Bổ sung ngày công bố\./i).waitFor();

      await caption.fill('Đã bổ sung ngày công bố.');
      await Promise.all([
        expectResponse(writer, draftPath, 'PUT', 200),
        writer.getByRole('button', { name: /^(Save Changes|Lưu thay đổi)$/i }).click(),
      ]);
      const revised = await requestReview();
      assert.equal(revised.revision, draft.revision + 1);
      assert.notEqual(revised.materialHash, initial.materialHash);
      await reviewer.goto(pageFor(revised), { waitUntil: 'domcontentloaded' });
      const approved = reviewer.locator('article').filter({ hasText: 'Đã bổ sung ngày công bố.' });
      await Promise.all([
        expectResponse(reviewer, reviewPath(revised) + '/decision', 'POST', 201),
        approved.getByRole('button', { name: /^(Approve|Phê duyệt)$/i }).click(),
      ]);
      for (const file of revised.attachments) {
        const link = approved.getByRole('link', { name: new RegExp(file.name) });
        const href = await link.getAttribute('href');
        const download = await reviewerContext.request.get(new URL(href, BASE_URL).href);
        assert.ok(download.ok(), `read approved file status ${download.status()}`);
        const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
        assert.equal(digest(await download.body()), digest(fs.readFileSync(path.resolve('e2e/fixtures', file.name))));
      }

      const receiptUrl = 'https://example.invalid/marketing/published-ci-fixture';
      await approved.getByLabel(/Published post URL|Liên kết bài đã đăng/i).fill(receiptUrl);
      const [receipt] = await Promise.all([
        expectResponse(reviewer, reviewPath(revised) + '/manual-receipt', 'POST', 201),
        approved.getByRole('button', { name: /Record manual result|Ghi nhận kết quả thủ công/i }).click(),
      ]);
      assert.equal((await receipt.json()).handoffState, 'MANUAL_REPORTED');
      await approved.getByRole('link', { name: /Original link|Liên kết gốc/i }).waitFor();
      await snap(reviewer, '19-review-manual-handoff.png');
      record('original-files-four-eyes-and-manual-receipt', true, 'Isolated PG17 and two authenticated browser sessions');
    } catch (error) {
      await snap(writer, '19-manual-handoff-failure.png').catch(() => {});
      record('original-files-four-eyes-and-manual-receipt', false, String(error));
    } finally {
      await reviewerContext.close();
      await writer.close();
    }
  }

  // 5. Visit and capture all primary workspaces
  const workspaces = [
    { path: '/dashboard', shot: '05-dashboard.png', name: 'workspace-dashboard' },
    { path: '/library', shot: '06-library.png', name: 'workspace-content-library' },
    { path: '/competitors', shot: '07-competitors.png', name: 'workspace-market-intelligence' },
    { path: '/studio', shot: '08-studio.png', name: 'workspace-ai-studio' },
    { path: '/approvals', shot: '09-approvals.png', name: 'workspace-approvals' },
    { path: '/automation', shot: '10-automation.png', name: 'workspace-automation' },
    { path: '/integrations-hub', shot: '11-integrations-hub.png', name: 'workspace-integrations-hub' },
    { path: '/posts', shot: '12-posts-calendar.png', name: 'workspace-calendar' },
    { path: '/brands', shot: '13-brands.png', name: 'workspace-brands' },
    { path: '/files', shot: '14-files.png', name: 'workspace-media-library' },
    { path: '/settings', shot: '15-settings.png', name: 'workspace-settings' },
  ];

  const postmillLeaks = [];
  for (const ws of workspaces) {
    await page.goto(`${BASE_URL}${ws.path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await settle(page, 1400);
    const bodyText = (await page.textContent('body').catch(() => '')) || '';
    const pageTitle = (await page.title().catch(() => '')) || '';
    const actualPath = new URL(page.url()).pathname;
    const pathMatches = actualPath === ws.path || actualPath.startsWith(`${ws.path}/`);
    const notCrashed =
      pathMatches &&
      bodyText.trim().length > 20 &&
      !/Application error: a client-side exception|500 Internal Server Error/i.test(bodyText);
    if (/postmill/i.test(`${pageTitle}\n${bodyText}`)) {
      postmillLeaks.push({ path: ws.path, title: pageTitle });
    }
    record(ws.name, notCrashed, `finalUrl=${page.url()}`);
    await snap(page, ws.shot);
  }
  record(
    'zero-postmill-branding-on-all-workspaces',
    postmillLeaks.length === 0,
    postmillLeaks.length === 0 ? '0 leaks across 11 workspaces' : JSON.stringify(postmillLeaks),
  );

  // 5b. Verify P0 UX fixes directly in rendered DOM (§22, §24, §27, §29, §36)
  // Settings: visible search bar & zero legacy "Logout from Postmill" string
  await page.goto(`${BASE_URL}/settings`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await settle(page, 1000);
  const settingsSearchBox = await page.locator('input[type="search"]').first().boundingBox().catch(() => null);
  const settingsBody = (await page.textContent('body').catch(() => '')) || '';
  const settingsLayoutOk =
    Boolean(settingsSearchBox && settingsSearchBox.y < 360 && settingsSearchBox.width > 120) &&
    !/Logout from Postmill/i.test(settingsBody);
  record(
    'settings-layout-and-no-postmill-logout',
    settingsLayoutOk,
    `searchY=${settingsSearchBox?.y ?? 'null'}`,
  );

  // Vietnamese-first default check (§36): verify BOTH <html lang="vi"> and actual Vietnamese UI copy
  const htmlLang = await page.evaluate(() => document.documentElement.lang || '');
  const settingsSearchPlaceholder =
    (await page.locator('input[type="search"]').first().getAttribute('placeholder').catch(() => '')) || '';
  const viRendered =
    htmlLang.toLowerCase().startsWith('vi') &&
    /Cài đặt|Tìm kiếm cài đặt/i.test(`${settingsBody} ${settingsSearchPlaceholder}`);
  record(
    'vietnamese-default-html-lang',
    viRendered,
    `lang=${htmlLang}, placeholder=${settingsSearchPlaceholder}`,
  );

  // Calendar empty-channel grid check (§29)
  await page.goto(`${BASE_URL}/posts`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await settle(page, 1000);
  const calendarHasGrid = await page.locator('text=T2').first().isVisible().catch(() => false);
  record('calendar-empty-state-shows-planning-grid', calendarHasGrid);

  // Automation labeled fields check (§27)
  await page.goto(`${BASE_URL}/automation`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await settle(page, 1000);
  const automationBody = (await page.textContent('body').catch(() => '')) || '';
  const automationLabeled = /0–100|Điểm AI tối thiểu|Minimum AI Score/i.test(automationBody);
  record('automation-form-has-labeled-fields', automationLabeled);

  // 6. Verify real persistence via authenticated API (create competitor source + reload)
  const createSourceResult = await page.evaluate(async () => {
    const match = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]*)/);
    const csrf = match ? decodeURIComponent(match[1]) : '';
    const res = await fetch('/api/competitors/sources', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(csrf ? { 'x-csrf-token': csrf } : {}),
      },
      body: JSON.stringify({
        name: 'CI Verified Competitor Source',
        adapterType: 'MANUAL_IMPORT',
        platform: 'facebook',
      }),
    });
    return { status: res.status, ok: res.ok, body: await res.text().catch(() => '') };
  });
  record(
    'real-api-create-competitor-source',
    createSourceResult.ok,
    `status=${createSourceResult.status}`,
  );

  // Verify persistence after reload on /competitors AND verify Source-First Wizard hides disabled cookies input (§24)
  await page.goto(`${BASE_URL}/competitors?tab=sources`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await settle(page, 1400);
  const persistedVisible = await page.locator('text=CI Verified Competitor Source').first().isVisible().catch(() => false);
  const sourcesBody = (await page.textContent('body').catch(() => '')) || '';
  const noCookiesPrompt = !/Session Cookies JSON/i.test(sourcesBody);
  record('competitor-source-persisted-after-reload', persistedVisible);
  record('competitors-source-wizard-hides-disabled-cookies', noCookiesPrompt);
  await snap(page, '16-competitors-persisted.png');

  // 7. Verify Content Library view switcher interaction (List -> Cards)
  await page.goto(`${BASE_URL}/library`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await settle(page, 1200);
  const cardsBtn = page.locator('button').filter({ hasText: /Thẻ|Cards/i }).first();
  let switcherOk = false;
  if (await cardsBtn.isVisible().catch(() => false)) {
    await cardsBtn.click();
    await page.waitForTimeout(400);
    switcherOk = (await cardsBtn.getAttribute('aria-pressed')) === 'true';
  }
  record('content-library-view-toggle-works', switcherOk);

  // 8. Mobile viewport responsive screenshot (390x844)
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await settle(page, 1200);
  await snap(page, '17-dashboard-mobile.png');

  await context.close();
} finally {
  await browser.close();
}

results.finishedAt = new Date().toISOString();
results.summary = {
  totalChecks: results.checks.length,
  passedChecks: results.checks.filter((c) => c.passed).length,
  failedChecks: results.checks.filter((c) => !c.passed).length,
  pageErrorsCount: results.pageErrors.length,
  http5xxCount: results.http5xx.length,
};

fs.writeFileSync(path.join(OUT_DIR, 'e2e-results.json'), JSON.stringify(results, null, 2) + '\n');
console.log('=== E2E SUMMARY ===', JSON.stringify(results.summary));

if (results.summary.failedChecks > 0 || results.summary.pageErrorsCount > 0 || results.summary.http5xxCount > 0) {
  console.error('Failed checks, page errors, or HTTP 5xx detected:', JSON.stringify({
    failed: results.checks.filter((c) => !c.passed),
    pageErrors: results.pageErrors,
    http5xx: results.http5xx,
  }, null, 2));
  process.exit(1);
}
