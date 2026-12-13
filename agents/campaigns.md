# Campaigns (developer view)

Campaign Hub: an org-scoped grouping entity that tags posts, files, channels, configs and
designs; carries UTM auto-append, goals, a client-facing share report, draft approvals, and a
Jira-style internal discussion thread. Sibling docs: `agents/backend.md`,
`agents/database.md`, `agents/frontend.md`, `agents/jobs.md`, `agents/security.md`.

## Prisma models

`libraries/nestjs-libraries/src/database/prisma/schema.prisma` (lines ~1712–1820).

| Model | Purpose | Key fields |
|---|---|---|
| `Campaign` | The grouping entity. Soft-deleted. | `organizationId`, `name`, `color?`, `description?`, `startDate?`, `endDate?`, `archived`, `createdById?`, `client?`, `project?`, `tags Json?` (string[]), `goals Json?` (`[{metric, target}]`), `shareToken? @unique` (CSPRNG), `shareEnabled`, `utmEnabled`, `deletedAt?` |
| `CampaignItem` | Polymorphic tag of a campaign onto any of the 9 non-post entity types. **No FK to source tables** — orphans are skipped on read and reaped by cron. | `campaignId`, `organizationId`, `entityType CampaignEntityType`, `entityId`, `createdById?`; `@@unique([campaignId, entityType, entityId])` |
| `CampaignNote` | Internal discussion ("Discussion" tab), sanitized rich HTML, **one level** of threading (`parentId` must be top-level). Distinct from synced social `SocialComment`. Soft-deleted. | `campaignId`, `organizationId`, `createdById`, `parentId?`, `content`, `mentions Json?` (userIds), `pinned`, `resolvedAt?`, `resolvedById?`, `editedAt?`, `deletedAt?` |
| `CampaignNoteReaction` | Emoji reactions on notes. | `noteId`, `userId`, `emoji`; `@@unique([noteId, userId, emoji])` |
| `CampaignEntityType` (enum) | `POST`, `INTEGRATION`, `ORG_VPN_CONFIG`, `AI_ORG_PROVIDER_CONFIG`, `AI_BRAND_PROFILE`, `STORAGE_PROVIDER_CONFIG`, `FILE`, `SETS`, `SIGNATURES` (9 values) | — |

Linking exceptions: **posts** use `Post.campaignId` (direct column, not `CampaignItem`);
**designs** use `Design.campaignId`. `POST` in the enum exists for uniformity but the read
paths resolve posts via the column.

## Backend code

All under `libraries/nestjs-libraries/src/database/prisma/campaigns/`:

| File | Symbol | Role |
|---|---|---|
| `campaigns.service.ts` | `CampaignsService` | CRUD (`create`/`update`/`remove` → soft-delete), `listPaged` (offset paging), `getDashboard`, `getEngagement`, `getCampaignFiles`, `getSummaries` (dashboard widget), `copy`, `mintShareToken`/`disableShare`/`findByShareToken` |
| `campaigns.repository.ts` | `CampaignsRepository` | Sole Prisma access for `Campaign`; all reads filter `organizationId` + `deletedAt: null` |
| `campaign-item.service.ts` | `CampaignTagService` | `tagItem`/`untagItem`/`listItems`/`listCampaignsForItem`, `purgeExpiredItems(days)`. Validates the target entity exists **and belongs to the org** before tagging (foreign ids rejected, not stored as orphans) |
| `campaign-item.resolver.ts` | `CampaignItemResolverRepository` | Resolves `(entityType, entityId)` → real row per type; returns null for orphans (skipped on read) |
| `campaign-note.service.ts` (+ `.repository.ts`, `.sanitize.ts`) | `CampaignNoteService` | Discussion CRUD, pin/resolve/react, author-or-superadmin edit/delete; HTML sanitized in `campaign-note.sanitize.ts` |
| `campaign-report.service.ts` (+ `campaign-report.html.ts`) | `CampaignReportService` | `dispatchReport(id, orgId, format: json\|csv\|pdf)`, `resolveShareToken`, `computeAnalytics`, `toPublicJson`. **Strips `shareToken`/`shareEnabled`** and other internal fields from public payloads |
| `campaign-goal-progress.ts` | — | Goal progress computation for the dashboard (`goals` JSON vs. actuals) |
| `campaign-entity.types.ts` | — | Shared entity-type/slug types |

DTOs: `libraries/nestjs-libraries/src/dtos/campaigns/` (`create-campaign.dto.ts`,
`update-campaign.dto.ts`, `campaign-goals.dto.ts`, `campaign-item.dto.ts`,
`copy-campaign.dto.ts`, `promote-drafts.dto.ts`, `create/update-campaign-note.dto.ts`,
`note-pin.dto.ts`, `note-resolve.dto.ts`, `note-reaction.dto.ts`). The global validation
pipe rejects undeclared fields — extend the DTO, not the controller body type.

## API surface

`apps/backend/src/api/routes/campaigns.controller.ts` — `@Controller('/campaigns')`.
Every route carries `@CheckPolicies([action, Sections.X])` (billing gate → 402);
mutations additionally carry `@RequirePermission('posts', action)` (RBAC gate → 403).
Campaigns reuse the **`posts` RBAC resource** — there is no separate `campaigns` resource
in the permission catalog.

| Route | Gates | Notes |
|---|---|---|
| `GET /` | Read, `POSTS_PER_MONTH` | Offset paging: `?limit&cursor`, hard cap `CAMPAIGNS_MAX_LIMIT = 100` |
| `GET /for/:entityType/:entityId` | Read, `POSTS_PER_MONTH` | Reverse lookup for per-entity campaign selector; declared **before** `/:id` |
| `GET /:id` · `PUT /:id` · `DELETE /:id` | Read/Update/Delete | `PUT` requires `posts:update`; `DELETE` requires `posts:delete` |
| `POST /` | `posts:create` + Create, **`CAMPAIGNS`** | Only route gated on the `CAMPAIGNS` billing section (plan flag: STARTER has `campaigns: false`) |
| `GET /:id/engagement` · `/:id/dashboard` · `/:id/files` | Read | Dashboard aggregation in `CampaignsService.getDashboard` |
| `GET /:id/analytics` | Read | Composes `CampaignsService.get` (ownership) + `AnalyticsService.getOverview({campaignIds:[id]})`; default window = last 90 days; `validateDateRange`/`validateToGteFrom`/`validateWindowCap` from `analytics/date-range.validation.ts` |
| `GET /:id/report?format=json\|csv\|pdf` | Read | `CampaignReportService.dispatchReport` |
| `POST /:id/copy` | `posts:create` | Copies meta + `utmEnabled`/`client`/`project`/`tags`/`goals`, not share token |
| `GET /:id/drafts` · `POST /:id/drafts` | Read / `posts:create` | Drafts are `Post` rows with `type: 'draft'` + `campaignId`; create goes through `PostsService.validateAndCreatePost(..., 'WEB')` |
| `POST /:id/drafts/:postId/approve` · `/reject` · `POST /:id/promote` | `posts:update` | Approval workflow on `PostsService`; controller asserts `post.campaignId === id` (403 otherwise) |
| `POST /:id/share` · `DELETE /:id/share` | `posts:update` | Mint/revoke `shareToken` |
| `GET /:id/items` · `POST /:id/items` · `DELETE /:id/items/:entityType/:entityId` | Read / `posts:update` | Tagging |
| `GET /:id/notes` · `POST` · `PUT /:id/notes/:noteId` · `DELETE` · `/pin` · `/resolve` · `/reactions` | Read / `posts:update` | Discussion; edit/delete pass `user.isSuperAdmin` for the author-or-admin check |

Public share report (unauthenticated):
`apps/backend/src/public-api/routes/public.campaign.controller.ts` —
`GET /public/campaign-report/:token`, `@Throttle(30 req/60 s)`, 404 on unknown/disabled
token **before** any analytics work. Frontend consumes it at
`apps/frontend/src/app/share/campaign/[token]/page.tsx`.


## UTM handling

Two unrelated "utm" codepaths — do not conflate:

- **Campaign UTM (this subsystem):** when `Campaign.utmEnabled`, publish-time code appends
  `utm_campaign=<slugified name>&utm_source=<providerIdentifier>&utm_medium=social` to
  links in the post content, skipping URLs that already contain `utm_campaign`. Two
  implementations that must stay in lockstep:
  `libraries/nestjs-libraries/src/inngest/activities/post.activity.ts`
  (`_maybeAppendUtm`, ~line 397) and
  `libraries/nestjs-libraries/src/database/prisma/posts/posts.service.ts` (~line 1088).
  `post.activity.ts` reads `CampaignsRepository` directly — a
  `// layering: sanctioned leaf-read` (routing through `CampaignsService` would create a
  DI cycle since it depends on `PostsService`).
- **Signup-attribution UTM (unrelated):** `libraries/helpers/src/utils/utm.saver.tsx`
  persists landing `utm_source`/`ref` to localStorage for trial tracking. Not campaigns.

## Jobs, analytics, agent touchpoints

- **Purge cron:** `apps/backend/src/inngest/functions/campaign-tag-purge.ts`
  (`campaign-tag-purge`, `TZ=UTC 0 3 * * *`) → `CampaignActivity.purgeExpiredItems` →
  `CampaignTagService.purgeExpiredItems`. Window: `CAMPAIGN_PURGE_DAYS` env (default 30).
  Reaps `CampaignItem` rows whose source entity was deleted/expired.
- **Analytics:** `apps/backend/src/public-api/routes/v1/public.analytics.v1.controller.ts` accepts a
  `?campaigns=` comma-separated uuid list (`parseCampaigns` — invalid uuids → 400) and
  passes `campaignIds` into `AnalyticsService` scopes.
- **Dashboard widget:** `apps/frontend/src/components/dashboard/widgets/campaigns.widget.tsx`
  + `hooks/useDashboardCampaigns.ts` ← `CampaignsService.getSummaries(orgId, 6)`.
- **Agent tools:** `libraries/nestjs-libraries/src/chat/tools/campaign.create.tool.ts`,
  `campaign.update.tool.ts`, `campaign.tag.tool.ts`, `campaign.dashboard.tool.ts` — the
  chat agent's campaign surface; they call the same services, not Prisma directly.

## Frontend surface

- Pages: `apps/frontend/src/app/(app)/(site)/campaigns/page.tsx` (index),
  `.../campaigns/[id]/` (hub), `apps/frontend/src/app/share/campaign/[token]/page.tsx`
  (public report).
- Components: `apps/frontend/src/components/campaigns/` —
  `campaigns.page.tsx`, `index/` (card, filter bar, create/edit + copy modals,
  tags-input), `dashboard/` (`campaign-dashboard.page.tsx` + sections: analytics, posts,
  drafts, files, discussion, comments, channels, templates, KPIs, planning-workspace),
  `report/campaign-report-view.tsx`, `selector/campaign-selector.tsx`,
  `hooks/campaign.hooks.ts` (one SWR hook per endpoint, via `useFetch`),
  `campaign-types.ts`, `metric-labels.ts`.
- Calendar/composer integration: `components/launches/campaign-filter-select.tsx`,
  `calendar.context.tsx`; dashboard widget under `components/dashboard/widgets/`.

## Facebook production planning

`FACEBOOK_PLAN` rows reuse `CampaignItem`. The idempotent creation command is the tag entity ID.
`GET/POST /campaigns/:id/planned-items` lists or creates plan items before a draft exists.
The creation command is scoped to its campaign, and replay requires the same actor and title.
`GET/PUT /campaigns/:id/planned-items/:itemId/slots` reads or edits an existing item.
Slot writes require the expected planning revision. A stale writer receives HTTP 409 and the
UI retains unsaved edits until explicit reload. Slots have stable UUIDs and ordered positions.
Removing a slot archives its identity. Its role cannot be changed later by reusing its ID.
Every new human assignee must be an active workspace member. User video remains HUMAN.
The Campaign Hub separately filters Human and AI assignments from the same loaded items.
Deadlines are entered and displayed in Vietnam time and stored as UTC timestamps.

A Studio draft created with the matching `campaignId` and `plannedItemId` links to the item in
its existing create transaction. Draft retries preserve their command receipt. A concurrent
create cannot attach a second draft. Changing the campaign of a linked draft conflicts.
Planning writes update assignment metadata only.

### Component review and release

Configuring the first production slot enables component review for that planned item.
Archiving the slots retains the policy. Standalone drafts and plans that have never had
slots keep the standard draft approval flow.

The Studio-private endpoint `POST /content-drafts/:draftId/component-reviews/:slotId` takes
`revision`, `commandId`, optional `fileId`, and optional `expectedPreviousReviewId`.
Omit `fileId` for the caption. Media selects one original from the current draft revision
and the server verifies its type, bytes and workspace. A human with posts:update may submit
to a HUMAN slot if unassigned or assigned to that account. The server records the submitting
account and material actor when known. Caption attribution changes only if the exact text
changes. Attachment-only saves preserve the last caption editor for independent review.
Historical attribution is backfilled only from complete, coherent revision histories.
This does not establish external authorship or claim
that the caption did not use prior AI suggestions. Tracked AI file outputs require a
separate provenance-aware path.

The existing `ContentDraftReview` row stores the immutable submission, scoped material hash
and previous review ID. The slot points at the selected submission. The underlying draft
revision and file references are retained by the existing `ContentDraftRevision` and
`ContentDraftFileReference` rows, so reviewed media cannot be deleted underneath the history.
An authorized independent reviewer uses the existing decision endpoint. The slot itself
identifies the requested correction. Save edits to the canonical draft, then submit a new
component referencing the previous review. Unchanged component decisions remain usable in the
same brand, campaign and brief scope.

Target review, approval, handoff and manual receipt require approved selected versions for all
required slots and every material component in the draft. The plan order must match the exact
attachment order. A release review binds the selected component IDs and rules in addition to
the existing draft and target hash. Changing a material slot rule invalidates pending and
approved release reviews with no receipt. The plan-to-draft lock order is draft first when
both are needed. Plan-only writes lock the item without trying to lock the draft.

### Caption AI provenance

Studio applies text from an existing settled AI execution through the canonical draft save.
The server validates tenant, initiating actor, draft ID, expected base revision, context IDs
and exact result text. The save does not call the provider. The execution detects paid or
uncertain work through the existing ledger. The draft and its immutable revision retain a
safe provenance projection with execution ID, initiating account, provider, model, prompt
version and SHA-256 of the accepted source. An attachment-only save keeps the origin.
Editing the caption afterward records HYBRID and preserves the originating execution.

An explicit historical caption restore copies the scoped revision's attribution after
matching submitted text exactly. It cannot be combined with applying a separate AI result.
Historical captions with no trustworthy attribution remain unknown. Component caption
hashes bind provenance when present and use the previous format for older material.
An AI-assigned caption slot accepts an exact settled AI candidate submitted by its
initiating account, subject to the slot's assignee. Targeted rework additionally binds
the currently selected change request and its feedback digest to the AI execution,
caption save and resubmission. The action still requires a human click and budget
admission. The initiating account and material editor are excluded from independent review.

Campaign planning can assign an AI caption to a workspace member who operates the
AI workflow. The campaign work views can filter loaded slots by the signed-in member's
ID and show the selected review status and Studio link for each slot.

An immutable brief may be created with a campaign. Starting a draft from that
brief can select an unlinked planned item in the same campaign. The canonical
draft create command binds the brief and planned item in its replay hash and
locks the item until the draft link commits. Without an item, the same workflow
creates an independent draft with the saved brief context.

Caption generation can read the draft's immutable, workspace-scoped ContentBrief.
The model receives bounded excerpts of saved evidence as source material. The execution
result records the input and brief digests and the exact evidence item IDs and hashes used.
Replaying a known command returns its existing execution without re-reading its sources.
Applying a settled caption preserves the ordered attachments of the locked draft
revision. Older clients may echo those same IDs. Changing media uses an ordinary
revisioned save so a caption action cannot remove or reorder originals.

### Drive text snapshots

For the enabled Drive pilot workspace, save and whole-package submit, approve and manual receipt create projection intents
in the same PostgreSQL transaction as the canonical revision or review. Drive availability does
not block those writes. The worker waits for a verified writable root. Published is a manual reporting milestone when the source is a manual
receipt. Empty captions have no text projection.

Each intent is unique by draft, revision and kind. It references immutable ContentDraftRevision
and stores the SHA-256 of the exact UTF-8 caption bytes. It carries no second copy of the content.
A new save supersedes older, never-attempted SAVED intents, preserving claimed work and all
milestones. Worker claims are time-bounded and fenced. A receipt must match the workspace's
connection and root and the intent SHA-256. Studio draft reads expose safe status and error codes.
The original draft remains authoritative if Drive is unavailable or the mirror changes externally.

## Key rules

- Campaign logic belongs in `libraries/nestjs-libraries/src/database/prisma/campaigns/`;
  the controller composes services (`PostsService`, `AnalyticsService`,
  `CampaignReportService`) and stays thin. Repositories are the only Prisma touchpoints.
- New campaign routes need **both** gates: `@CheckPolicies` (billing; use
  `Sections.CAMPAIGNS` only for plan-flag-gated features, `POSTS_PER_MONTH` for ordinary
  access) and `@RequirePermission('posts', ...)` for mutations.
- Every query path must filter `organizationId` (and `deletedAt: null` where applicable);
  the public share controller must never expose `shareToken`/`shareEnabled` or org
  internals — extend `CampaignReportService.toPublicJson`, not a new serializer.
- Generic `CampaignItem` tags have no FK to their source entities; resolve them through
  `CampaignItemResolverRepository`, skip orphans, and let the purge cron reap them. Keep
  `FACEBOOK_PLAN` scoped to the owning tenant and campaign.
- Changing the UTM format requires editing both `post.activity.ts` and
  `posts.service.ts` implementations plus their specs.
- Schema changes to campaign models follow the migration workflow in
  `agents/database.md`; new DTO fields must be declared or the global pipe 400s.
