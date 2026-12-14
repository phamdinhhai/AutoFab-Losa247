# LOSA247 Studio — IA & Product Experience Directive V2: W0 Source-Derived Reconciliation

**Baseline SHA:** `cdc69353db01eda9d59560b1b9a3af3edb9dd52b`  
**Branch:** `feat/marketing-core-transformation`  
**Profile:** `PRODUCT_PROFILE=MARKETING_CORE`  
**Date:** 2026-12-14

---

## 1. Canonical 9-Destination Navigation & Route-to-Domain Mapping

| Group | # | Canonical Destination | Primary Route | Secondary / Contextual Routes Owned | Permission Gate | Legacy / Duplicate Entrypoints Eliminated |
|---|---|---|---|---|---|---|
| **Workbench** | 1 | **Home / Personal Workbench** | `/dashboard` | `/my-work` (integrated tab + deep-link compatible) | Authenticated (`posts:read` for work queues) | Removes `/posts/post` CTAs in `dashboard.header.tsx`, `attention.feed.tsx`, `schedule.timeline.tsx` and retired `/settings/content/ai-media` in `dashboard.setup.tsx`; `WorkspacePulse` reads canonical `/content-drafts/reviews` & `/content-drafts/my-work`. |
| **Strategy** | 2 | **Research** | `/competitors` | Contextual source drawer (`history` moved into source detail) | `posts:read` (`posts:create/update/manage` for mutations) | Removes **Group Distribution** tab (moved to `/posts?tab=groups`); removes header jump-links (`/briefs`, `/automation`) that conflicted with tabs; adds canonical **Insights** tab (`OBSERVATION` / `AI_PROPOSAL` / `HUMAN_VERIFIED` with evidence provenance). |
| **Strategy** | 3 | **Brand & Knowledge** | `/brands` | `/brands/[id]`, `/brands/[id]/voice`, `/brands/[id]/kit`, `/brands/[id]/knowledge` | `brands:read` + `tier.brand_kits` | Guides users to structured Brand Knowledge (`/brands/[id]/knowledge`) instead of legacy RAG `/brands/knowledge`. |
| **Strategy** | 4 | **Campaigns & Planning** | `/campaigns` | `/campaigns/[id]`, `/campaigns/[id]/report`, `/briefs` (integrated tab + route preserved) | `posts:read` (`posts:create/update/delete` for mutations) | Unifies Campaigns + Content Briefs + Planned Items + Production Slots (`TEXT`/`IMAGE`/`USER_VIDEO`) + Assignments + Deadlines + Progress under one Strategy/Planning workspace. |
| **Execution** | 5 | **Content Production** | `/library` | `/files` (Managed Media Library tab + route preserved), `/studio` (contextual detail editor) | `posts:read` / `media:read` | Unifies **Human Production**, **AI Production** (with centralized AI execution receipts, costs, provider status & storage reconciliation), **Hybrid Production**, **Content Library**, and **Managed Media Library** over canonical `ContentDraft`, `CampaignItemComponentSlot`, `AIExecution`, and `File` entities. Studio (`/studio`) remains contextual detail, not a standalone primary destination. |
| **Execution** | 6 | **Approvals** | `/approvals` | `/approvals?queue=HUMAN\|AI\|HYBRID\|PACKAGE\|CHANGES_REQUESTED`, `?reviewId=` | `posts:read` (`posts:manage` + unconditional four-eyes for decisions) | Keeps canonical `DraftReviewsWorkspace` (component review + final package approval + materialHash + target-specific approval); strictly separates approval decisions from publish commands; preserves `/approvals?legacy=1` as read-only historical view only. |
| **Execution** | 7 | **Calendar & Distribution** | `/posts` | `?tab=ready\|calendar\|groups\|history` | `posts:read` (`posts:manage` for Page publish/schedule) | Unifies **Ready-to-publish approved packages**, **Page publication calendar** (merging canonical `ContentDraftReview` scheduled/published receipts with native calendar read-only view), **Human-assisted Group distribution** (moved from `/competitors` — supporting both canonical approved `ContentDraftReview` handoff targets and legacy `GroupDistributionTarget` registry, no auto-Group posting), **Publication receipts**, and **Unknown-state reconciliation**. Blocks `/posts/post/[id]` legacy Composer in `MARKETING_CORE`. |
| **Management** | 8 | **Performance** | `/analytics` | `/analytics/v2` (redirect) | `analytics:read` | Filters out disabled `shortlinks`/`usage`/public-share surfaces in `MARKETING_CORE`; surfaces canonical `ContentDraftReview` published Facebook post metrics (preserving `null` unavailable vs `0`) alongside channel analytics with 1-click **Performance → Learning → Brief** loop. |
| **Management** | 9 | **System** | `/settings` | `/integrations-hub` (canonical Integration Center), `/settings/team`, `/settings/data`, `/settings/storage/*`, `/settings/ai/*`, `/settings/channels`, `/automation` (canonical Automation Center), `/settings/operations` (scoped Operations: jobs, storage, AI usage/reconciliations, exports, audit log) | `settings:read` (sub-surfaces gated by `channels:manage`, `storage-config:manage`, `ai-config:read/update`, `members:manage`, `organization:manage`, `autopost:read`) | Eliminates duplicate mental model between `/integrations-hub` and `/settings`: System hub presents 4 clear pillars (**Integration Center**, **Workspace Settings**, **Automation**, **Operations**) while preserving all existing OAuth callback and API paths (`/settings/storage/drive/callback`, `/integrations/social/*`, `/settings/*`). |

---

## 2. Verified Source-Level Contract Gaps (W0 Audit Findings)

1. **Duplicate / Broken Legacy Composer Entrypoints (`W1`):**
   - `WorkspaceSidebar` had a static `<Link href="/studio">` button **separate** from header `CreateMenu`, and did not check `posts:create`.
   - `dashboard.header.tsx`, `attention.feed.tsx`, `schedule.timeline.tsx`, and `/posts` calendar (`grid.tsx`, `menu.tsx`, `new.post.tsx`) still link to `/posts/post` (which hits `profile-route-unavailable` in `MARKETING_CORE`).
   - `/posts/post/[id]` is missing from `marketingCoreRouteFallback` in `layout.component.tsx`.
   - `BottomTabBar` lists `/media` (hidden in `MARKETING_CORE`), leaving only 3 primary tabs on mobile.
   - `dashboard.setup.tsx` links to retired `/settings/content/ai-media`.
2. **Research Insights Missing & Competitor AI Blocked in `MARKETING_CORE` (`W2`):**
   - No `ResearchInsight` persistence or `/competitors/insights` endpoint exists today; `CompetitorContentItem` only carries flat per-item `ai*` fields.
   - `CompetitorsService.analyzeItem` (`competitors.service.ts:931`) and `generateDraftFromItem` (`competitors.service.ts:1057`) call `_aiModelProvider.generateObject(...)` which throws `403 PRODUCT_CAPABILITY_DISABLED` (`legacy_text_generation`) in `MARKETING_CORE`.
   - `generateDraftFromItem` creates a legacy `Post` instead of a canonical `ContentDraft` in `MARKETING_CORE`.
   - Minimal compatible extension: add `ResearchInsight` model (additive Prisma migration: `id`, `organizationId`, `title`, `summary`, `kind: OBSERVATION | AI_PROPOSAL | HUMAN_VERIFIED`, `status`, `evidenceItemIds`, `evidenceSnapshot`, `verifiedById`, `verifiedAt`, `aiExecutionId`) + `/competitors/insights` CRUD/verify endpoints + route `analyzeItem` cleanly when in `MARKETING_CORE` or surface clear explicit provenance.
3. **Production Center Operational Views (`W3`):**
   - `FacebookProductionPlan` (`campaigns/[id]`) has `PLAN`, `CALENDAR`, `HUMAN`, `AI` views, and `DraftReviewsWorkspace` has `HUMAN`/`AI`/`HYBRID` review queues, **but** `/library` (Content Production) only lists flat posts/drafts without unified `Human Production`, `AI Production` (including centralized AI executions/receipts/costs/reconciliation), `Hybrid Production`, `Content Library`, and `Managed Media Library` views over shared canonical entities (`GET /content-drafts/production-overview` or combining existing `/content-drafts`, `/content-drafts/my-work`, `/content-drafts/ai-executions`, `/files`).
   - Need an org-wide cross-campaign production slots read endpoint (`GET /content-drafts/production-slots` filtered by `assignment=HUMAN|AI|HYBRID`) so producers & managers can work directly on assigned caption/image/video slots from Production Center without hunting across campaigns.
4. **Distribution Split & Calendar Read Model (`W4`):**
   - `ContentDraftReview` approved packages (ready-to-publish, scheduled UTC+7, published receipts, `UNKNOWN` reconciliation) currently live only inside `/approvals` and per-campaign calendar — NOT on `/posts` (Calendar & Distribution).
   - `GroupDistribution` (`/group-distribution/*`) currently sits inside `/competitors?tab=groups` and binds only to legacy `Post.id`, whereas canonical manual Group targets sit on `ContentDraftManualTarget` (`kind: 'FACEBOOK_GROUP'`).
   - Minimal compatible extension: lift `Calendar & Distribution` (`/posts`) to unify **Ready to Publish** (approved `ContentDraftReview` packages), **Page Publication Calendar** (canonical `ContentDraftReview` scheduled/published receipts + legacy read-only calendar), **Human-Assisted Group Distribution** (canonical approved drafts + existing `GroupDistributionTarget` registry, strictly manual — zero automatic Group posting), and **Receipts & Reconciliation** (`UNKNOWN` state inspection + manual URL reconciliation).
5. **System Hub, Scoped Operations & Performance Metrics Bridge (`W5`):**
   - `GET /settings/storage/audit-log` is currently the only org-scoped `AuditLog` read endpoint; there is no scoped Operations summary endpoint (`GET /settings/operations/summary`) uniting Inngest recent runs, storage quota/usage, AI spend/reconciliations, org portability export jobs, and filtered `AuditLog`.
   - `/analytics` shows disabled `shortlinks`, `usage`, and public share in `MARKETING_CORE`, and does not display published `ContentDraftReview.receipt.metrics` with 1-click Learning-to-Brief creation.

---

## 3. Bounded Execution Waves & Traceability

| Wave | Scope | Primary Files / Contracts | Verification Gate |
|---|---|---|---|
| **W0** | Source-derived IA & contract reconciliation (this doc) | `docs/marketing-core-transformation/IA_V2_W0_RECONCILIATION.md` | Verified against actual frontend & backend source |
| **W1** | Application shell, 4-group / 9-destination permission-aware sidebar, single canonical Create menu, mobile BottomTabBar, dead `/posts/post` & `/posts/post/[id]` cleanup, Breadcrumbs & parent highlighting | `top.menu.tsx`, `workspace-sidebar.tsx`, `layout.component.tsx`, `bottom-tab-bar.tsx`, `dashboard.component.tsx`, `dashboard.header.tsx`, `dashboard.setup.tsx`, `attention.feed.tsx`, `schedule.timeline.tsx`, `workspace.pulse.tsx` | Vitest (`top.menu`, `workspace-sidebar`, `layout.component`) + `tsc --noEmit` + ESLint |
| **W2** | Research (`Research Feed`, `Source Management` with contextual History drawer, `Insights` with `OBSERVATION`/`AI_PROPOSAL`/`HUMAN_VERIFIED` provenance), Brand Knowledge canonical routing, Campaigns & Planning (Campaigns + Briefs unified tabs) | `schema.prisma` (additive `ResearchInsight` migration), `competitors.*`, `competitors.component.tsx`, `campaigns.page.tsx`, `content-briefs.component.tsx`, `brand-list.tsx` | Prisma generate + Vitest unit/repo tests + ESLint + `tsc` |
| **W3** | Content Production Center (`Human`, `AI`, `Hybrid`, `Content Library`, `Managed Media Library`) over canonical `ContentDraft` / `CampaignItemComponentSlot` / `AIExecution` / `File`, cross-campaign slot worklist API, contextual Studio detail preservation | `content-drafts.controller.ts`, `content-draft.service.ts`, `content-library.component.tsx`, `ai-content-studio.component.tsx` | Vitest + ESLint + `tsc` |
| **W4** | Approvals integrity verification + Calendar & Distribution unification (`Ready to publish`, `Page Calendar`, `Human-Assisted Group Distribution`, `Receipts & Reconciliation`) | `launches.component.tsx`, `distribution-workspace.tsx`, `draft-reviews-workspace.tsx`, `meta-integrations.controller.ts` | Vitest (approval integrity + four-eyes + distribution) + ESLint + `tsc` |
| **W5** | System hub (`Integration Center`, `Workspace Settings`, `Automation`, `Operations` scoped summary/audit), Performance (`MARKETING_CORE` tab hygiene + published draft metrics & learning loop), full hosted Linux CI + browser acceptance (`F01–F72`, `J01–J15`, `A01–A40`, `V3`) | `settings-nav.config.tsx`, `settings-index.tsx`, `operations-workspace.tsx`, `analytics.dashboard.tsx`, `settings.controller.ts`, `12_PRODUCT_FUNCTION_CATALOG.csv` | Full hosted Linux CI (`ESLint`, `Boot Guard`, `Build`, `Test`, `Designer Browser`, `Production Candidate Image`) |
