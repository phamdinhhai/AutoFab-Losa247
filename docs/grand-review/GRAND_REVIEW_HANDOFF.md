# Grand Review handoff — Losa247 Studio

Use this document to start the next owner-led product strategy session. Read the AS-IS evidence before proposing implementation. This handoff does not authorize fixes, service startup, live collection or publication. It preserves the owner's chosen Postmill foundation and internal-business direction.

## 1. Product identity and objectives

Losa247 Studio is an internal Facebook-first marketing workspace built on Postmill, aiming for rapid daily business usability through research, brand-informed content, human approval and publishing. It retains a broad multi-channel native platform. Reuse working implementations; preserve data and functionality; accept official/unofficial reuse when authorized, licensed and safe. Distinct workflow UI is allowed. Avoid duplicate engines or purity-driven replacement. Exact owner requirements and authority classifications: [01](01_PRODUCT_DEFINITION.md), [02](02_REQUIREMENTS_TRACEABILITY.md), [11](11_DECISION_REGISTER.md).

## 2. Exact repository baseline

Repository `https://github.com/phamdinhhai/AutoFab-Losa247.git`. Immutable review SHA **`56bac3870037a3e07788c02594c631090f5bd366`**; tree `249ed92714ffbaa3dc82caec0ba955a1943da14d`. Pinned upstream/merge-base **`21505377e1fdb4560b26856d86c9ab19465953c4`**. Both remote fork branches main/internal/pilot equal review SHA at repeated 2026-12-10 queries; local pilot tracks origin/main, local main stays on upstream. No newer remote change found. Clean initial root worktree; pre-existing upstream worktree untouched. Four custom commits bf596a28 → b9fe7f2d → adc854a5 → 56bac387, 99 changed files. [Baseline evidence](evidence/BASELINE.md) and [machine snapshot](evidence/baseline.json).

Do not treat mutable branch names as verification identity. Review additions live in docs/grand-review; application source was not repaired. A newer candidate requires exact delta review and new test evidence; do not transfer historical maturity automatically.

## 3. Current architecture

Five-app PNPM monorepo: Next.js frontend; thin Nest REST backend; extension; commands CLI; separately versioned SDK. Shared Nest services/repositories own domain logic and PostgreSQL/Prisma; Redis handles coordination/cache; Inngest runs durable jobs; ProviderResolutionService/ProviderKernel resolves eleven provider domains. Shared helper/React libraries support UI. Python collector is auxiliary acquisition through sidecar or CLI, not a second publishing engine. Storage is routed through existing adapters. [08](08_ARCHITECTURE_DATA_SECURITY.md), [source census](evidence/source-index.json), [deployment](evidence/DEPLOYMENT_OPERATIONS.md).

## 4. Settled decisions

Keep Postmill; internal product; rapid delivery and actual business use; Facebook-first; maximal reuse; permitted auxiliary languages/tools/unofficial repositories; preserve working behavior/data; respect licenses/privacy/platform access; incremental releases. REVIEW-FIRST prohibits uncontrolled implementation during this assessment. Provider kernel, no AI environment-key fallback, encrypted org config, repository layering, CSRF/RBAC/billing boundaries, safe outbound HTTP and Inngest remain technical invariants. No recommendation in this pack silently becomes owner-approved scope.

## 5–7. Capability summary, inherited value and customization

The authoritative [JSON](capability-inventory.json)/[CSV](capability-inventory.csv) contains **289 stable records**: 96 families/UI facets plus 193 provider identities. Facets overlap and are not independent feature-completion counts. The census covers five apps, 174 package manifests, 132 frontend pages, 78 controllers, 104 models, 49 migrations, 153 services, 54 repositories and 1,324 test files. Every method/branch was not exhaustively inspected; domain/mode limits are explicit.

Native: identity/SSO/sessions, workspace/team/RBAC, notification/audit, public API/OAuth/keys, composer/calendar/repeats, brand/knowledge/RAG, agents/pipelines, creative editors/media studios, files/storage, campaigns/planning/reports/shares, comments/replies, persisted analytics/watchlists, portability/retention/webhooks, SDK/CLI/extension and provider breadth. Do not rebuild these because the new sidebar does not expose every entry.

Extended/custom: Meta v25 compatibility; mandatory org approval/rejection/material-edit handling; competitor source/item/rule/history models; eight acquisition adapters; Chrome clipping; AI analysis/native drafts; four acquisition/automation Inngest functions; source authorization/revocation; manual community distribution; Losa shell/palette/Studio/approval/automation/integration hubs. External: pinned facebook-gql-scraper 0.13.0 through tools/fb-collector, exact MIT wheel/hash inspected without installation/execution. [03](03_CAPABILITY_INVENTORY.md), [provider details](evidence/provider-registry.json), [37 tools](evidence/agent-tools.json).

## 8. Business workflow status

[04](04_BUSINESS_WORKFLOW_MAP.md) traces all 23 requested workflows with roles, API/auth/service/repository/entity/worker/result/UI transitions. **Zero current-candidate end-to-end runtime acceptances were established.** This is an evidence count, not proof that every unexecuted path is broken.

Research/import/clip → normalization → scoring → native drafts exists but current backend does not build. Studio can create a second draft after generation, lose draft identity and report approval success without checking HTTP status. Approval promotion fails on undefined action. Material writes via schedule/now can retain stale approval. Community distribution is assisted manual queue/status tracking; no automatic Group publisher was found. Native composer/media/campaign/inbox/analytics workflows are reusable, platform-dependent and runtime-unverified.

## 9. UI/UX status

New grouped shell, sidebar, topbar/palette, pulse dashboard and workflow hubs coexist with inherited screens. Real APIs back major custom surfaces; several integration cards redirect to existing settings. Source defects: false healthy/empty states after failed API responses, top25-only research deep links, regenerate-labelled-as-refine semantics, video as image preview, no durable canvas identity, missing palette focus trap/restore, partial localization/action feedback. No screenshots, rendered accessibility, responsive or Vietnamese-copy acceptance was performed. [05](05_UI_UX_REVIEW.md), [all route surfaces](evidence/frontend-surface-manifest.md).

## 10. AI and automation maturity

Existing gateway routes models/scopes with org encrypted credentials, guardrails, structured parsing, budgets/usage, provider fallback and health. No active org AI provider means AI off. Native voice/brand profiles connect to custom generation; custom competitor analysis/draft **does not retrieve RAG**. The native strategist does, offering direct reuse. Thirty-seven chat tools, four specialists plus supervisor, four content-pipeline agents and six Designer agents exist.

Recurring source sweep/sync and rule sweep/run are registered with event-unique identities. Manual Run Now bypasses per-rule job concurrency; daily caps depend on after-run logs and swallowed history writes; crash/retry/claims need acceptance. No automatic performance-learning loop was found. Configured guardrails and budgets are not demonstrated immunity or strict distributed reservation. [06](06_AI_AUTOMATION_REVIEW.md).

## 11. External integration status

All eight are present: MANUAL_IMPORT, BROWSER_CLIP, FACEBOOK_GRAPH_API, META_AD_LIBRARY, RSS_FEED, WEBSITE_URL, FACEBOOK_GQL_BRIDGE, FACEBOOK_GQL_COLLECTOR. Registry counts: AI31/auth10/comms5/contentpack4/email7/media37/payments4/shortlink20/social45/storage14/VPN16. These are registered modules, not 193 live-verified integrations or identical feature support. Six free-stock browsers are separately configured outside versioned config.

Facebook managed Page OAuth/publishing/media/comments/analytics is implemented, including v25 fallback handling; no personal-profile/Group publishing parity inferred. Anonymous Page, Ad Library, public Group, authenticated session, app integration and scheduled sync are separate acceptance targets. All current live/operational states remain unknown. Collector gates: credential-unbound cache; in-flight revoke/purge weaknesses; verify operation skips source authorization; optional expired cookie behavior; CONNECTED can overstate authenticated identity; optional proxy disables dependency TLS verification. [07](07_EXTERNAL_INTEGRATIONS_REVIEW.md).

## 12. CI and runtime status

GitHub: **11 candidate push runs, one success and ten failures**. Frontend TS7006/TS2322; backend RSS Item typing, missing AiMediaService import, unknown structured fields and undefined action; hook lint; missing locale keys; stale worker mocks and real approval transition regressions. Shared-server suite 8,404 pass/eight fail/12 skipped. Later package test roots and browser acceptance are not assumed run. Designer render jobs passed independently. [09](09_CI_TEST_RELEASE_READINESS.md), [runs](evidence/ci-runs.json), [jobs](evidence/ci-job-matrix.json).

Local focused Vitest failed before execution because executable absent; Node22/pnpm9 differs from declared Node24/pnpm10. No install/build/runtime/DB apply/cleanup was done. Runtime pause constraint was respected. External AI/Meta keys are not process-startup requirements; **guided setup completion currently requires active AI**, a Release00 usability gap. Root Compose uses upstream latest; internal overlay can sit idle with tail. Exact candidate startup and applied migrations remain unproven.

## 13–15. Mandatory gates, critical defects and business gaps

Do not release affected modes until build/tests, exact material approval, least-scope key lifecycle, source access authorization, credential/state isolation, revocation and TLS are verified. Existing encryption/query scoping/CSRF/validation/RBAC/billing/safeFetch/worker checks are useful defenses; sampled positives do not override named defects. API-key issuance/removal concerns are inherited; do not attribute all issues to customization. Race hypotheses require interleaving tests, not unsupported exploit claims.

Business gaps include persistent Studio draft/context, truthful errors, key-free preview setup policy, retrieval and campaign continuity, community assignment/caption approval boundaries and bounded automated production. Deployment/recovery/backup/restore/live credential behavior is unaccepted. Original failing evidence remains identifiable. [29-item gap register](10_GAP_OPPORTUNITY_REGISTER.md), [structured details](gap-opportunity-register.json), [security source findings](08_ARCHITECTURE_DATA_SECURITY.md).

## 16–17. High-value improvements and reuse

Recover existing types/imports/status guard, locale parity and realistic fixtures. Preserve key scope and enforce verify authorization. Fix draft update/submission/error/deep-link behavior using native APIs. Use existing RAG-enabled strategist, campaigns, media service and analytics/tools before new infrastructure. Keep all eight adapters; accept safe modes independently. New collectors/frameworks are not justified by current evidence.

## 18. Open product questions

First pilot team and daily acceptance path; preview AI-setup policy; authorized Page/source/mode ownership; materiality across channels/threads/settings/community captions; manual Group queue sufficiency; budgets/draft caps/review SLA; supported locales; campaign/retrieval versus analytics-feedback priority. These refine scope without reopening foundation/internal-product decisions. Historical owner conversations not supplied in tracked evidence were not invented; agent proposals are not owner approval.

## 19–20. Alternatives and recommended next actions

A rapid release; B workflow completion; C intelligence expansion; D integrated phases. **Proposed: D, starting with A.** Preserve baseline → separate CI/safety remediation candidate → authorized preserved-data Release00 preview → human-controlled Alpha daily workflow → bounded, monitored Beta with per-mode acceptance → Stable after sustained use/restore/rollback proof. [12](12_NEXT_ROADMAP_OPTIONS.md) specifies dependencies, sequence, effort, reuse, risks and deferred scope. No subsequent implementation started.

The [assessment](evidence/PRODUCT_ASSESSMENT.md) uses 28 explicit criteria and owner weights. Implementation rubric [65.625,70.625]/100 and verification [10,90]/100 are evidence indices with unknowns, not completion percentages; broad verification uncertainty prevents a readiness percentage. Mandatory gates override aggregate score.

## 21. Supporting artifacts and continuation protocol

[00 summary](00_GRAND_REVIEW_EXECUTIVE_SUMMARY.md) · [01 definition](01_PRODUCT_DEFINITION.md) · [02 requirements](02_REQUIREMENTS_TRACEABILITY.md) · [03 capabilities](03_CAPABILITY_INVENTORY.md) · [04 workflows](04_BUSINESS_WORKFLOW_MAP.md) · [05 UX](05_UI_UX_REVIEW.md) · [06 AI](06_AI_AUTOMATION_REVIEW.md) · [07 integrations](07_EXTERNAL_INTEGRATIONS_REVIEW.md) · [08 architecture/security](08_ARCHITECTURE_DATA_SECURITY.md) · [09 CI/releases](09_CI_TEST_RELEASE_READINESS.md) · [10 gaps](10_GAP_OPPORTUNITY_REGISTER.md) · [11 decisions](11_DECISION_REGISTER.md) · [12 options](12_NEXT_ROADMAP_OPTIONS.md) · [quality gates/limits](evidence/REVIEW_QUALITY_GATES.md).

Future agent: independently inspect current worktree/remotes before work; compare exact new SHA with this baseline; retain original findings and record remediation evidence separately; do not assume Docker/live/paid authorization; do not mutate existing owner data to get a green demo. Capability JSON is the single authoritative inventory; reviewer shards and source censuses are provenance. `inventory-generator.cjs` is superseded and must not overwrite stable IDs. Existing agents/ documentation governs any later code work. Ask owner only for genuinely missing product decisions, credentials or runtime/destructive authorization when that step becomes necessary.
