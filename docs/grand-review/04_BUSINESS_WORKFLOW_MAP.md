# Business workflow map
Baseline: 56bac3870037a3e07788c02594c631090f5bd366. Static inspection only; no runtime/test execution by this reviewer. All live/operational outcomes UNKNOWN. L2 means inspected implementation, not complete workflow acceptance.

Common path: App Router -> component -> useFetch (org/cookies/CSRF) -> guarded Nest controller -> library service -> org-scoped repository/Prisma -> worker/provider -> persisted result -> UI feedback.

Paths below are relative to apps/frontend/src/components (UI), apps/backend/src/api/routes (controllers), libraries/nestjs-libraries/src/database/prisma (services/repositories) unless otherwise specified.

| Workflow | Preconditions/role | Implementation trace | Assessment/gap |
|---|---|---|---|
| 01 Onboarding/workspace | identity/creator/member | auth/setup/no-workspace routes -> backend services/auth/auth.service.ts -> User/UserProfile/Organization/Session | Native; setup/invitation runtime UNKNOWN |
| 02 Brand/knowledge | brands read/write, enabled Knowledge | /brands/:id/{kit,voice,knowledge} -> settings/brand -> brands.controller -> BrandsService/repository/RAG | L2 PARTIAL; retrieval infrastructure/AI required |
| 03 Competitor sources | posts:create/update | competitors.component -> /competitors/sources -> CompetitorsService.createSource/updateSource -> CompetitorSource | L2; creation is separate from collection authorization |
| 04 Authorized acquisition | posts:manage authorization; posts:create sync | /sources/:id/authorization -> setSourceAuthorization; /sync -> syncSource -> adapter -> ingestNormalizedItems | L2 PARTIAL; revocation race |
| 05 Clip/import | authorized browser access, scoped key/session | extension -> /public/v1/competitors/clip -> ingestBrowserClip; JSON/CSV -> ingestBulkManual | L2; optional AI failure does not invalidate saved clip |
| 06 Normalize/dedup | valid content | ingestNormalizedItems -> URL/content hashes -> CompetitorContentItem | L2; concurrency unexecuted |
| 07 AI scoring | tenant AI/budget, posts:create | /items/:id/analyze -> analyzeItem -> structured output -> scores | PARTIAL; current compiler failures |
| 08 Research-to-content | item/channel/optional brand | /items/:id/generate-draft -> generateDraftFromItem -> AI -> native Post | L2 PARTIAL; no combined acceptance |
| 09 Studio editing | target integration/content | studio/ai-content-studio.component.tsx -> POST /posts -> submit-approval | PARTIAL; duplicate saves/unchecked submission |
| 10 Creative/media | media permission/provider credentials | /media/{designer,ai-designer,studios} -> media/design controllers -> jobs/storage -> picker | Native depth; generation/export unexecuted |
| 11 Strategy/campaign | campaign context | /campaigns -> campaigns/dashboard/planning-workspace.tsx -> campaign services/entities | Native; Studio objective text is not campaign linkage |
| 12 Submit draft | authorized editor | Studio/Approval Center -> submitDraftForApproval -> pending | L2; UI can misreport submission |
| 13 Approve/reject | posts:manage/self-approval policy | posts.service approveDraft/rejectDraft -> metadata/audit | PARTIAL; regression failures |
| 14 Material revision | authorized editor | update -> repository invalidateApproval -> pending/DRAFT/approver reset | L2; sibling/edit races unexecuted |
| 15 Calendar/schedule | approved under policy/channel | /posts -> changePostStatus/changeDate/startWorkflow -> QUEUE/Inngest | FAIL: undeclared action at posts.service.ts:1501 |
| 16 Facebook publication | valid Meta connection/permissions | post-publish.ts -> PostActivity -> IntegrationManager -> kernel provider -> remote | L2 PARTIAL; no current live evidence; Pages do not imply Groups |
| 17 Result/retry | Inngest active | durable steps -> PostActivity state/recovery/notifications | L2; restart/retry feedback unexecuted |
| 18 Community distribution | group target/post/posts:update | group-distribution.controller -> GroupDistributionService.assignPostToGroups/updateDistributionStatus -> queue | Assisted manual sharing/status; no automatic Groups publisher demonstrated |
| 19 Engagement | supported provider/comments permission | /comments,/replies -> services/provider/jobs | Native; live per-provider support UNKNOWN |
| 20 Analytics/reporting | snapshots/analytics permission | /analytics,campaign reports/shares -> services; collection jobs -> snapshots | Native; freshness/completeness UNKNOWN |
| 21 Recurring acquisition | authorized autoSync source/Inngest | Automation -> PUT source -> competitor-automation.ts/activity -> syncSource | L2; recovery unexecuted |
| 22 Recurring production | rule/AI/fresh scored items/channel | automation-rules -> activity -> bounded drafts -> approval | L2 PARTIAL; limits/concurrency unexecuted |
| 23 Configure/revoke | source posts:manage/channel admin | hub/settings -> encrypted config; revokeSourceCredentials -> autoSync off/best-effort purge | L2 PARTIAL; in-flight ingestion not stopped |

## Material findings
WF-F01: posts/posts.service.ts:1491-1519 changePostStatus(orgId,id,status) evaluates undeclared action before valid status check. Preserve original failing evidence.
WF-F02: AiContentStudioComponent.handleSaveNativeDraft always creates a new post, ignoring lastSavedPostId. Generation already persists a draft. Submission response status is ignored; HTTP failures can still show success.
WF-F03: CompetitorsService.syncSource checks authorization before awaiting acquisition; ingestion has no fresh authorization/credential revision check.
No L4/L5/L6 claim is justified. Native composer, Designer, campaign planner and media picker offer reuse rather than new engines.

## Detailed workflow persistence, authorization and result ledger

Baseline and scope above apply to every row. S = session/org authentication plus CSRF on cookie mutations, DTO validation, backend RBAC and any endpoint billing policies. Frontend visibility is not authority. Paths are exact known HTTP paths without deployment API prefix. Manual means an explicit human step remains; disconnected means a missing demonstrated transition; duplicated means repeated save/generation creates separate artifacts. Every workflow lacks current browser/live/operational acceptance evidence. Native subflows whose exact frontend endpoint was not enumerated are labeled as limitations.

### WF-01 Onboard and establish workspace

User begins unauthenticated; owner/admin then completes setup. Auth components call AuthController POST `/auth/register`, `/auth/login`, `/auth/activate`, `/auth/forgot`, `/auth/forgot-return`; auth service/session rotation persists User/UserProfile/Session/Organization through repositories. SetupWizard POST `/settings/setup/complete` uses S and `settings:update`; SetupController calls OrganizationService.completeSetup → OrganizationRepository.markSetupCompleted. **Source-confirmed constraint:** completeSetup first requires OrgAiSettingsService.getActiveProvider; wizard `canFinish = aiProviderActive`, blocks skipping AI step and only then updates `/user/self` cache and redirects dashboard. Base processes may start key-free, but fresh owner onboarding completion is AI-gated. No publishing worker needed; email/SSO can have separate delivery requirements. Finish errors show in wizard. Status PARTIAL/BLOCKED for key-free Local Preview usability; runtime UNKNOWN.

### WF-02 Configure brand and knowledge

BrandList/BrandVoice/BrandAssets/KnowledgeBase under `/brands/:id/{voice,kit,knowledge}` call GET/POST `/brands`, PUT `/brands/:id`, POST `/brands/:id/default`; S + `brands:read/create/update` and corresponding billing policy. BrandsController → BrandsService → BrandsRepository → AIBrandProfile; visual references use File/DesignTemplate. KnowledgeBase GET `/rag/status` and `/rag/items`, POST `/rag/index`, `/rag/search`, `/rag/backfill`, settings endpoints → RagController/RagService → AiRagRepository/AIContentIndex and selected vector store/embeddings. UI saves/revalidates brand, shows indexing/status/search controls. Actual retrieval quality, grounding and enabled storage are UNKNOWN; no assumption that UI existence proves custom drafts consume useful knowledge. Manual brand/knowledge setup remains.

### WF-03 Configure and authorize competitor source

Creator enters source form in CompetitorsComponent → POST `/competitors/sources` (S, `posts:create`) → CompetitorsService.createSource → CompetitorsRepository → CompetitorSource with encrypted credential/config. Approver authorizes separately via PUT `/competitors/sources/:id/authorization` (`posts:manage`) → setSourceAuthorization → source/AuditLog. No collection worker is required for creation. UI refetches source and shows feedback plus separate connectivity/auth and authorization badges. External access permission remains a human prerequisite. Source creation/connection is not approval to collect. Status PARTIAL; no live access acceptance.

### WF-04 Acquire authorized competitor content

Creator clicks sync in Intelligence/Automation → POST `/competitors/sources/:id/sync` (S, `posts:create`) → CompetitorsService.syncSource checks source/auth state → CompetitorAdapterRegistry adapter → external API/bridge/collector → ingestNormalizedItems → CompetitorsRepository → CompetitorContentItem/CompetitorExecutionLog/source sync metadata. UI renders counts/warning/error and refreshes sources/history. Recurring path WF-21 uses same service. In-flight revoke/authorization checks and collector isolation findings prevent acceptance. A limited anonymous host PoC is not runtime integration or authorization proof. Status PARTIAL/BLOCKED, actual acquisition UNKNOWN.

### WF-05 Browser clipping and structured import

User explicitly extracts active tab through `apps/extension/src/clipper/extract-page.ts::extractActivePageClip`, reviews/edit popup, selects source; popup GET `/public/v1/competitors/sources`, POST `/public/v1/competitors/clip` using scoped key in Authorization header. PublicAuthMiddleware authenticates and gates route scope. CompetitorsService.ingestBrowserClip → normalized ingestion → CompetitorsRepository → CompetitorContentItem/CompetitorExecutionLog; optional AI invokes analyze/generate. Manual bulk form POST `/competitors/import/bulk` uses S + `posts:create`; public bulk path `/public/v1/competitors/import/bulk` uses API scope. Popup shows status and local last-ten history. Install/config/extraction/review/source authorization are manual. No browser execution evidence; PARTIAL. Local disconnect only clears extension config, not server key.

### WF-06 Normalize and deduplicate

Internal transition from sync/manual/clip → CompetitorsService.ingestNormalizedItems → `competitors/deduplication.util.ts` canonical URLs/hash identity → CompetitorsRepository organization-scoped upsert/write → CompetitorContentItem and execution totals. No independent frontend endpoint, provider or worker for dedup itself. Parent import/sync response reports inserted/updated/duplicates; history shows counts. Concurrent duplicate races and cross-adapter semantics need regression verification; no current claim of perfect deduplication. Status PARTIAL, no E2E.

### WF-07 Analyze and score

Creator selects research → POST `/competitors/items/:id/analyze` or `/competitors/items/analyze-batch` (S, `posts:create`) → analyzeItem/analyzeBatch → org/user/brand-scoped AIModelProvider structured schema → CompetitorsRepository updates aiOverallScore/aiSummary/aiTopics/angle/hook and related fields on CompetitorContentItem. Manual call awaits result; recurring rule uses same service. Intelligence refreshes items and renders score/detail feedback. Org AI BYOK/budget must resolve; source text is untrusted. Current structured-output compile errors block release; no actual score/model-quality execution evidenced. Status PARTIAL/BLOCKED.

### WF-08 Research to original native draft

Creator opens `/studio?itemId=` or generation action → POST `/competitors/items/:id/generate-draft` (S, `posts:create`) → generateDraftFromItem checks item/integrations/existing generatedPostId → AIModelProvider with org/user/brand/platform → optional media generation → PostsService → PostsRepository native Post → CompetitorsRepository item.generatedPostId. Service sets each draft pending via caught setDraftPending calls. Response includes draft ID/content/media; Studio populates canvas and toast, revalidates research. Force-regenerate creates explicit variants; Studio then save can duplicate the persisted draft. Query lookup only considers top25 scored research, so deep link outside slice is disconnected. Status PARTIAL/FAIL handoff; no runtime.

### WF-09 Create/edit/save in AI Studio

Creator edits local canvas/media → handleSaveNativeDraft → POST `/posts` (S, `posts:create`) → PostsController/PostsService native validation → PostsRepository → Post content/media/settings/brand/competitor link. Draft save has no publication provider call. It follows with POST `/posts/:id/submit-approval` requiring `posts:update`, but ignores HTTP failure and swallows network rejection. UI lastSavedPostId displays success and generic approvals link; subsequent Save again creates Post and does not update identity. Unsaved local state is lost on navigation. Status FAIL continuity/feedback; server persistence itself still needs runtime proof.

### WF-10 Creative and media production

Designer/AI Designer/provider studio user enters native `/media/*` or File Library, selected permissions/entitlements apply per media/files endpoint; exact provider-specific contract is delegated to AI/external registry. Design API → native design/render services/repositories → Design/DesignVersion; provider jobs/AI Designer use their own job/session models; output assets File and configured storage. Native render/provider worker updates progress/results; shared useMediaPicker returns chosen file to Composer/Studio. Provider keys are required only for corresponding generation. Manual editor decisions and asset selection remain. No rendered/export/provider/browser evidence; PARTIAL, valuable native reuse.

### WF-11 Campaign planning and strategy

Campaign author `/campaigns/:id` → native PlanningWorkspace and campaign components → `/campaigns` and `/campaigns/:id` controller route families under S + campaign action permissions/policies → campaign service/repository → Campaign/CampaignItem/CampaignNote and linked Post. Report routes read persisted campaign/analytics; publishing delegates native post jobs. UI planning/notes/report revalidate results. Exact all-tab endpoint mapping was not independently enumerated here; inventory/controller is authoritative. Studio omits campaignId, so research-to-campaign selection is a disconnected transition. No independent product/audience/pillar module is inferred. PARTIAL.

### WF-12 Submit draft for review

Editor → POST `/posts/:id/submit-approval` (S, `posts:update`) → PostsController → PostsService.setDraftPending → PostsRepository → Post.approvalStatus pending; no provider/worker. Approver reads GET `/posts/approvals?status=pending` (`posts:read`) in ApprovalsComponent. Studio's false success can leave draft outside expected pending list. Service submission exceptions are swallowed in generated-draft path as well. Status PARTIAL/FAIL feedback; runtime state transition unverified.

### WF-13 Approve or reject

Approver with `posts:manage` in ApprovalsComponent → POST `/posts/:id/approve|reject` under S → PostsService.approveDraft/rejectDraft → org/policy/self-approval checks → PostsRepository updates approvedById/approvedAt/status/reason and AuditService writes AuditLog. No external operation. Component checks response.ok, displays feedback, SWR mutate updates list. UI handles rejection reason. Multi-channel/root-child scope and concurrent decisions have no acceptance proof; current failing unit regressions apply. Status PARTIAL/BLOCKED.

### WF-14 Material revision invalidates approval

Editor/native Composer POST `/posts` → validateAndCreatePost/createPost → PostsRepository.createOrUpdatePost → Post content/image/settings/approval. Source-confirmed **FAIL**: PostsService ~1208 compares content/media only when `body.type === 'update'`; schedule/now validation ~1295 accepts first value ID of each channel if already approved, without comparing submitted material. Repository ~830–845 preserves approval when neither draft nor invalidateApproval. Thus changed content/media submitted as schedule/now can retain approved status and reach QUEUE; settings-only update is outside material comparison. Worker root-only guard does not repair this. No runtime exploit performed. `changePostStatus` also evaluates undeclared action ~1501. UI saved/scheduled feedback cannot establish approval integrity; release-blocking invariant.

### WF-15 Schedule and operate calendar

Publisher POST `/posts/:id/promote` (S, `posts:update`) → promoteApprovedDraft → Post state/date persistence → startWorkflow/Inngest; calendar PUT `/posts/:id/date` and native POST `/posts` use other scheduling paths. Post/Integration define target/time. Approval UI promote uses existing date, shows feedback and revalidates; generic Open Calendar link loses selected context and no date picker is present there. Publishing worker runs later, not proof from HTTP success. Status PARTIAL/BLOCKED by material bypass/undefined action/CI; policy flip and old scheduled content need runtime regression.

### WF-16 Publish to Facebook

Inngest event/schedule is the start; no browser cookie, so worker independently checks org/post/approval and integration. PostActivity → PostsService/IntegrationManager/ProviderResolutionService → ProviderKernel Facebook provider → Meta API → PostsRepository stores published state/release URL/id. Native calendar/post detail refetch eventual result. Authorized Page/token scopes and media-specific provider limits are required. No actual live Page call by review; host collector PoC does not prove this workflow. Status BLOCKED by mandatory gates, live UNKNOWN.

### WF-17 Publication result, failure and retry

Publisher/native detail POST `/posts/:id/retry` (S, `posts:update`) → PostsService retry/scheduling → Inngest/PostActivity/provider chain → Post persisted state/error/result. GET `/posts/:id/statistics` reads results; PUT `/posts/:id/release-id` corrects external identity. Native UI refetches details/calendar and error. Token reconnection/manual review may precede retry. Thread partial publication, duplicate retry, changed approval policy and compensation/recovery remain unexecuted; exact idempotency covered by jobs review. PARTIAL/BLOCKED; no external recovery proven.

### WF-18 Community distribution

Creator POST `/group-distribution/targets` (`posts:create`); publisher POST `/group-distribution/assign` (`posts:update`), then PUT `/group-distribution/queue/:id` (`posts:update`), all S. GroupDistributionService.assignPostToGroups calls PostsService org/policy checks and GroupDistributionRepository → GroupDistributionTarget/PostGroupDistribution. Optional AI captions fall back to original on failure. No automatic Group publishing worker/provider. Groups tab shows targets/status; human opens external group, shares and records URL/shared/skipped. No `/assign` call found in CompetitorsComponent; assignment surface needs reconciliation. Manual path is intentional, assignment discoverability disconnected; PARTIAL, live UNKNOWN.

### WF-19 Comments, engagement and replies

CommentInbox GET `/posts/inbox`; sync POST `/posts/inbox/sync` (`comments:update`), reply POST `/posts/:id/social-comments/:commentId/reply` (`comments:create`), read/assignment/likes/status mutations `comments:update`, under S. SocialCommentsController → SocialCommentsService → SocialCommentsRepository → SocialComment/PostCommentRead; integration/provider API performs sync/reply. UI paginates, refreshes, marks read and renders result. `/comments` redirects `/replies` preserving scalar query strings. Provider capability/account permission determines support; no actual sync/reply evidence. PARTIAL, not universal platform coverage.

### WF-20 Analytics and reports

Analyst opens native analytics/campaign report/share → native services; exact frontend-per-tab request mapping is UNKNOWN in this workstream. Known separate routes: public key `/public/v1/analytics` family and public report `/public/analytics-report`; token shares differ from session/RBAC. AnalyticsService/AnalyticsRepository and campaign services read AnalyticsSnapshot/PostAnalyticsSnapshot/Campaign; AnalyticsActivity synchronizes provider metrics. Native charts/report/download/share render results. Freshness/completeness/provider scopes and custom research feedback remain unverified. Native persisted analytics is existing value, not a demonstrated closed-loop custom optimizer. PARTIAL; route inventory supplies further endpoint coverage.

### WF-21 Recurring acquisition

AutomationCenter PUT `/competitors/sources/:id` (S, `posts:update`) persists autoSyncEnabled/syncIntervalMinutes in CompetitorSource. `createCompetitorSourceSyncSweep` UTC every30min → CompetitorAutomationActivity.getDueAutoSyncSources → repository → `competitor/sync-source` event org/source/time/random UUID. `createCompetitorSyncSource` limits concurrency1/sourceId and calls activity.syncSource → WF04 service/adapter. Source fields and CompetitorExecutionLog persist result; UI refetches history/status, no streaming guarantee. Restart/retry/revocation/direct-Run-Now concurrency not proven; PARTIAL/BLOCKED security gates.

### WF-22 Recurring content production

AutomationCenter POST `/competitors/automation-rules` (`autopost:create`), PUT `/:id` (`autopost:update`), POST `/:id/run` (`autopost:create`) under S → CompetitorsService/CompetitorsRepository → ContentAutomationRule. `createCompetitorAutomationSweep` hourly UTC fans active rules; `createCompetitorRunRule` concurrency1/ruleId → activity.runRule → runAutomationRule → eligible research/analyze/generate → native pending Post/CompetitorExecutionLog. Run Now returns summary and UI refetches; recurring result arrives on refresh. UI exposes score/count/daily/freshness/language/media, not complete scheduleCron/sourceIds editing. Persisted cron field alone does not prove schedule honored. Human review/final schedule remain distinct. PARTIAL; caps/restart/cost evidence absent.

### WF-23 Connections, keys and revocation

IntegrationCenter/native AddProvider OAuth and GET `/integrations/list` resolve channel selection through native services and Integration repository. Source verify POST `/competitors/sources/:id/verify` (`posts:read`), revoke POST `/:id/revoke-credentials` (`posts:manage`), authorization PUT `/:id/authorization` (`posts:manage`) under S → CompetitorsService → CompetitorsRepository/AuditService → encrypted credential/revision/source flags/AuditLog; external collector state purge is best effort. Mint POST `/competitors/clipper-keys` (`posts:create`) → ApiKeysService/ApiKeysRepository → ApiKey hash/scope, one-time plaintext in UI state. UI lists status but missing mint error feedback; extension local disconnect is not revocation. Scope rotation, member removal, in-flight collection/revocation and cache isolation need security gates. PARTIAL/BLOCKED.

See [frontend route and extension manifest](evidence/frontend-surface-manifest.md), [UI defects](05_UI_UX_REVIEW.md), and [security](08_ARCHITECTURE_DATA_SECURITY.md). No manual step, missing mapping or runtime uncertainty above is silently promoted to E2E completion.
