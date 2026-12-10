# Architecture/data/security
Baseline: 56bac3870037a3e07788c02594c631090f5bd366. Static review; no migrations/runtime/sidecar/Docker/external collection executed.

Architecture: PNPM monorepo, Next frontend, thin Nest API, shared library services/repositories, PostgreSQL/Prisma, Redis coordination/cache/throttle, Inngest jobs, provider packages through ProviderResolutionService/ProviderKernel, helpers/React primitives, separate SDK/extension/commands. tools/fb-collector/collector.py is auxiliary Python read acquisition over authenticated sidecar or CLI, not a publishing/database engine.

Flow: frontend/extension -> authentication/CSRF/RBAC/billing -> service -> org-scoped repository -> database; side effects -> Inngest/provider kernel/storage/collector adapter -> Python -> external platform.

Identity: User/UserProfile, Organization/UserOrganization, AppRole/Permission, Session refresh hashes. Native Post supports custom draft/approval/publishing. CompetitorSource/Item/rules/logs add intelligence; group distribution tracks assisted sharing separately. BrandProfile/RAG chunks support brand grounding. No model removal justified.

## Findings
| ID | Evidence | Impact/recommendation |
|---|---|---|
| SEC-01 | collector.py:134-149 resolve_isolated_state_file hashes auth-mode+org only | Different authenticated credentials in same org share state; credential-identity isolation unmet. FIX before authenticated operational acceptance; nonsecret credential revision key and concurrent tests |
| SEC-02 | CompetitorsService.revokeSourceCredentials:251-268 clears credentials/disables sync; purge failure swallowed; syncSource:514-530 ingests after await without fresh revision | In-flight results/state can survive revocation. FIX revision/cancellation semantics and purge failure visibility; not exploit-tested |
| SEC-03 | syncSource:469-473 checks authorization only when truthy | Schema:2246 and migration enforce NOT NULL DEFAULT PENDING, so null legacy rows are not demonstrated. Empty string still bypasses the truthy check, but no supported writer producing it identified. Defensive simplification only; not a confirmed authorization bypass |
| SEC-04 | posts.service.ts:1491-1519 changePostStatus uses undeclared action | Demonstrated status-transition defect/release blocker |
| SEC-05 | PostActivity:102-110,482-494 worker approval checks; posts.repository.ts:839-845 invalidates approval | Positive defense in depth, not race-free safety acceptance. Test policy changes on scheduled content, edit races, retries and siblings |
| SEC-06 | competitors.controller posts:manage for authorize/revoke; posts:create sync; public competitor controller uses PublicAuthMiddleware/scoped keys | Authentication differs from source authorization. Verify exact API-scope matrix before complete isolation claim |

Collector has constant-time Bearer comparison, target validation, bounded body/concurrency, temp-cookie cleanup, best-effort0600/0700, redacted errors. Windows ACL behavior unverified. Shared secret authenticates caller, not external source rights. Session state remains sensitive after temp-cookie removal; trusted network deployment matters.

Existing controls: safe.fetch.ts/SSRF dispatcher DNS-pin/per-hop validation; EncryptionService AES-GCM v2 deployment-wide key (query scoping still provides tenant isolation); authenticated-controller CSRF middleware; global whitelist/forbidNonWhitelisted; independent RBAC403/billing402; no env AI-key fallback; tenant budgets/guardrails. These sampled controls are not a penetration-test attestation.

posts.repository.ts:856-861 org-scopes upserts; approval queue filters org/integration/deletion. Competitor lookups include org. Custom migrations 20261208150000_competitor_intelligence_approval_groups and 20261208163000_competitor_source_authorization are present; applied database state UNKNOWN.

Documentation drift: ARCHITECTURE.md cross-cutting table broadly says NOT_SECURED bypasses CSRF/Copilot policy; agents/security.md explicitly corrects that to development transport relaxation, not general bypass. agents/frontend.md says Tailwind3 vs entry guidance Tailwind4; resolve manifest/lock/config rather than prose.

Unexecuted: public scope matrix, verifySource authorization, group status tampering, atomic approval/publication race tests, concurrent dedup, AI injection/output validation, advisory provenance, runtime secret handling, backup/restore. Explicit limitations, not clean security acceptance. No new architecture/schema/collector introduced.

## Platform security cross-validation

The following identifiers are distinct from the collector findings above. These findings were independently checked against source by the platform reviewer and leader where indicated. They are AS-IS findings; no remediation has been applied.

| ID | Classification | Source, consequence and attribution | Required regression / remediation |
|---|---|---|---|
| PLAT-SEC-01 | G0 / FAIL | `PostsService.changePostStatus`, posts.service.ts:1501 references undeclared `action`; signature takes `status`. Existing-post transitions throw before the later valid policy guard. This is SEC-04 above and CI-06 in the CI report. `promoteApprovedDraft` and campaign promotion delegate here. Introduced bf596a28, confirmed by `git diff` and `git log -S 'if (action ==='`. | Correct identifier in a separate fix. Test draft→schedule, schedule→draft, campaign promotion and mandatory/optional policy. |
| PLAT-SEC-02 | G0 approval integrity / FAIL static logic; request reproduction pending | `validateAndCreatePost` :1292–1318 allows now/schedule using approved existing IDs without comparing supplied material. `createPost` :1208 invalidates approval only for `body.type === 'update'`. `PostsRepository.createOrUpdatePost` :814–845 writes new text/media/settings for now/schedule while retaining approved status. An approved ID submitted with changed content can retain approval and pass worker status checks. Leader independently traced this path. Custom mandatory policy introduced bf596a28. | Bind approval to exact material revision or force pending draft on every material write across all request types. Test approved ID + changed text/media/settings under schedule and now, including each channel and thread. Retain worker guards. |
| PLAT-SEC-03 | G1 security gate / FAIL static | `ApiKeysService.rotateKey` :48–50 revokes old key then calls createKey without its scope; createKey defaults to `full`. A rotated `competitors:clip` key broadens to general API access. Leader independently confirmed. The inherited rotation acquired this defect when custom scopes were added. | Load scoped existing key and preserve scope atomically; test clip→clip, full→full, expiry, foreign/revoked IDs and create failure. |
| PLAT-SEC-04 | G1 authorization concern / PARTIAL static, no exploit executed | `/user/api-keys` controller has no RequirePermission; OrgRbacGuard allows absent metadata and skips RBAC for API-key/OAuth public callers. `ApiKeysRepository.findActiveByHash` does not require a current matching membership; middleware falls back to member and still accepts the key. Source comment that owner's role scopes key creation is unsupported by this controller. Absent issuance metadata/membership predicate already exist in pinned upstream. | Enforce deliberate issuance permission and role/removal/key revocation semantics. Test viewer issuance and removed-member requests, not only key possession. Do not attribute the entire inherited posture to new clipper code. |
| PLAT-SEC-05 | G4 reliability/security race / PARTIAL hypothesis | `PostActivity.claimForPublish` :104 reads policy/approval then separately calls repository `claimForPublish` :614 whose predicate is id/org/QUEUE/not-deleted. `postSocial` :482 checks a fresh first-post approval while publishing an earlier supplied snapshot. Edit/policy changes can race. Repeat flows skip queue claim. | Revision-aware claim/publish guard and adversarial interleaving tests. No concurrent race was executed. |
| PLAT-SEC-06 | G2 approval consistency / PARTIAL | Material invalidation compares only text/image for update + mandatory policy. Settings, campaign-only approval, channel roots and thread children need explicit coverage. `post-publish.ts` reads postsList then sends delayed children to `PostActivity.postComment` :318, which checks deletion but has no fresh approval/policy gate. Root checks do not prove all external operations are freshly approved. | Define materiality and approval grouping; test multi-channel/thread edits, settings changes, delayed replies after policy changes and per-channel results. |
| PLAT-SEC-07 | G2 manual workflow gap / PARTIAL | GroupDistributionService.assignPostToGroups initially checks approval but can then generate a new caption. updateDistributionStatus accepts new customCaption/SHARED without a fresh approval check. There is no external Group publication call in this service. | If approval covers community captions, add review/approval state and recheck before manual sharing. This is a business safeguard gap; do not label it automatic external posting. |

The public status endpoint is `PUT /public/v1/posts/:id/status`, `apps/backend/src/public-api/routes/v1/public.integrations.controller.ts:633`. App approval promotion also reaches the same service defect.

Membership revocation cross-check: `OrganizationService.deleteTeamMember` delegates to `OrganizationRepository.deleteTeamMember` (:638), whose write deletes only UserOrganization. No API-key revocation appears on that path. This strengthens PLAT-SEC-04; current user membership must be checked or keys explicitly revoked when removing/disabling a member.

Positive approval controls are substantive: create/schedule guards check every referenced channel root, approve/reject require posts/manage, self-approval is forbidden under mandatory policy when createdById is known, update text/image edits can invalidate approval and cancel jobs, retry checks policy, and workers check at queue claim and root publication. Retain these controls while closing bypasses. They do not establish whole-group transactional approval or race-free safety. Missing author IDs on legacy/imported drafts mean self-approval identity cannot always be established.

Updating organization policy delegates directly to OrganizationRepository; it does not immediately sweep scheduled posts. Worker checks handle unapproved scheduled content when the job reaches execution. Existing queue changes and user feedback need acceptance coverage. `getApprovalPolicy` has an optional OrganizationService dependency and returns approval disabled if missing; verify real Nest wiring and keep test fixtures realistic rather than weakening checks.

Approval audits store truncated postContent and rejection reason. If content includes personal information, AuditLog needs explicit access/retention policy; this is a sensitive-data review concern, not evidence of an observed owner-data leak. JWT HS256/expiry enforcement, scoped upserts, GCM encryption, CSRF, validation and safeFetch are useful sampled controls, not a blanket security attestation.

## Data model and migration detail

Canonical schema: `libraries/nestjs-libraries/src/database/prisma/schema.prisma`. Domains include identity/profile/session, organizations/RBAC, payments/entitlements, posts/threads/tags, integrations, files/folders/storage, designs/templates/versions/shares, brand/AI configuration/indexes, Mastra persistence, campaigns/items/notes, snapshots/anomalies/alerts/shares, social comments/read state, watchlists, notifications/digests/push, audits, OAuth/federation, webhooks, email logs, run ledger, portability and retention. The leader's source index enumerates models; model presence does not prove runtime use or owner-data population.

Custom first migration adds organization default-false mandatory approval, nullable Post rejection/competitor link, default-full API-key scope, and six new tables (CompetitorSource, CompetitorContentItem, ContentAutomationRule, CompetitorExecutionLog, GroupDistributionTarget, PostGroupDistribution). The second adds source authorization with NOT NULL default PENDING; existing sources require deliberate authorization. Both are additive. Applied DB state is UNKNOWN.

| Source observation | Implication |
|---|---|
| WatchedAccount/Metric coexist with custom Source/Item | Native follower-trend watchlist differs from content acquisition; integrate UX/provenance before considering consolidation or deletion. |
| CompetitorContentItem has generatedPostId scalar and generatedPosts relation through Post.competitorItemId | Dual backlink mechanisms need reconciliation; multiple generated posts cannot be fully represented by one scalar. |
| Dedup keys are ordinary indexes, not unique constraints | Read-before-write acquisition dedup can race; test parallel sync/import. |
| ContentAutomationRule brandId scalar, sourceIds/integrationIds JSON | Service validation owns tenant/reference integrity; removed resources can leave stale rule IDs. |
| New FKs reference entity ID with separate organizationId | Database does not independently prove same-org endpoints; scoped service/repository validation remains mandatory. |
| CREATE TABLE / columns IF NOT EXISTS but ADD CONSTRAINT statements unguarded | Correct once-only Prisma ledger path is expected; raw SQL replay is not idempotent. |

Use `prisma migrate deploy` for shared/production apply. `tools/db/migrate-deploy-safe.mjs` baseline recovery is for the documented legacy db-push shape, not arbitrary older databases. Existing schema/destructive gates and forward-only repair should be reused. No schema push, migration, drift comparison, data export or reset was performed.

## Application and package coverage

`pnpm-workspace.yaml` declares five apps: backend, frontend, extension, commands and SDK. Shared helpers supply auth/configuration/billing/fetch/translation/storage utilities; react-shared-libraries supplies form primitives, helpers, toaster, translation and Sentry integration. Nest shared library contains the domain services and repositories. Individual providers/kernel are separately inventoried in [07](07_EXTERNAL_INTEGRATIONS_REVIEW.md).

`apps/commands/src/command.module.ts` registers token refresh, configuration check, agent run, provider-version and thumbnail backfills, demo seed, owner announcement and storage migration. It reuses shared DI/kernel rather than a duplicate publishing engine. `apps/sdk/src/index.ts` reuses `/public/v1`; `_request` parses JSON without checking res.ok, so consumer error handling is incomplete. No CLI or SDK build/execution occurred in this workstream.

The production Dockerfile launches nginx, frontend and backend using `docker/entrypoint.sh`; therefore the architecture prose's “only server” simplification does not cover separate Next.js runtime and custom Python sidecar. Acquisition registry is separate from social provider resolution. Detailed minimum deployment, health semantics, backup/restore, resources and release gates are in [DEPLOYMENT_OPERATIONS.md](evidence/DEPLOYMENT_OPERATIONS.md). No replacement architecture is justified by these observations.

Onboarding caveat: `OrganizationService.completeSetup` calls `OrgAiSettingsService.getActiveProvider` and throws without an active LLM provider. External AI credentials are not a process-startup dependency, but guided setup completion is currently AI-gated. A key-free Release 00 must verify actual navigation/setup behavior; do not infer usable onboarding merely from backend boot.
