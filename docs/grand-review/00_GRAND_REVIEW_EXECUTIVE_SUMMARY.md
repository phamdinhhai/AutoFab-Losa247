# Losa247 Studio — Grand Review executive summary

**Losa247 Studio is a substantial Postmill-based internal marketing workspace with custom competitor intelligence, research-to-draft automation, mandatory approvals, assisted community distribution and a new workflow shell. It is not currently release-ready.** The exact candidate fails frontend/backend build, lint and unit gates; source review also identifies approval, credential and acquisition authorization defects. The next phase should recover and prove existing functionality before expanding it.

This pack completes the feasible source/hosted-CI AS-IS review across the major product domains. It is **not** a completed runtime, penetration, live-provider or operational acceptance audit. Explicit unavailable evidence remains open in the [quality-gate ledger](evidence/REVIEW_QUALITY_GATES.md). No new feature wave, application fix, database change or runtime operation occurred.

## A. Product and maturity

The retained foundation already includes identity/SSO/sessions, organizations/RBAC, notifications/audits, keys/public API/OAuth, brand voice/knowledge/RAG, agents and content pipelines, creative Designer/AI Designer/media studios, files/storage, composer/calendar/repeats, campaigns/planning/reports, comments/replies, persisted analytics/watchlists, SDK/CLI/extension, portability/retention and Inngest operations. The new frontend does not replace these engines.

Custom functionality adds eight acquisition adapters, source authorization/revocation, normalized/deduplicated research, AI scoring, native draft generation, recurring acquisition/draft rules, scoped clipping, org approval policy and assisted Group queues. These implementations exist; usable end-to-end behavior is partly failing and otherwise unverified. All capability records conservatively remain L2 for current review evidence. No current L4/L5/L6 acceptance is supported.

## B. Repository and evidence baseline

Immutable target **`56bac3870037a3e07788c02594c631090f5bd366`**, tree `249ed92714ffbaa3dc82caec0ba955a1943da14d`. Upstream/merge-base **`21505377e1fdb4560b26856d86c9ab19465953c4`**. Repeated remote queries found no newer changes: origin `main` and `internal/pilot` both equal target; local `main` and upstream `main` equal foundation. Root worktree started clean; existing upstream secondary worktree preserved. Four custom commits change 99 files (+14,270/−535). Local inherited tags are distinct from the fork's sole advertised `baseline-upstream` tag. Full [baseline](evidence/BASELINE.md) and [machine snapshot](evidence/baseline.json).

GitHub independently confirms **11 push runs: one success, ten failures**. Shared-server suite: **8,404 passed, eight failed, 12 skipped; 463 files passed, four failed, one skipped**. Browser editing/brand/export jobs skipped after frontend build failure. Successful provider/helper tests, render jobs and Code Quality Analysis are useful bounded evidence, not whole-product approval. [Exact CI report](09_CI_TEST_RELEASE_READINESS.md) links each job and failure; e.g. [frontend build](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48097411873/job/147587203738), [backend build](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48097412525/job/147587204658), [unit failures](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48097411849/job/147587204113).

No Docker/services, migration, destructive cleanup, account collection or publication was performed. Local focused unit execution was blocked by missing Vitest; local Node22/pnpm9 also differs from declared Node24/pnpm10. Historical anonymous Page/Ad Library PoCs are reported history, not current candidate runtime or live acceptance.

## C. Capability map

The authoritative inventory contains **289 records: 96 capability families/UI facets plus 193 registered domain/provider/version details across 11 domains**. These overlapping records are not an additive completion denominator. All five apps and major shared packages were inventoried; the source census records 174 package manifests, 132 frontend pages, 78 controllers, 104 Prisma models, 49 migrations and 1,324 test files. All eight reported acquisition adapters are present, not just UI labels.

Origins, paths/symbols, routes, services/entities/jobs, credentials/authorization, flags, tests/runtime/live unknowns, blockers, value and dispositions are recorded in [03](03_CAPABILITY_INVENTORY.md), [JSON](capability-inventory.json) and [CSV](capability-inventory.csv). Presence is distinguished from operating configuration, vendor parity and accepted business use. FAIL identifies named source/CI failures; PARTIAL/UNKNOWN preserve untested functionality. No capability is declared working at runtime solely because its module exists.

## D. Business workflows

[04](04_BUSINESS_WORKFLOW_MAP.md) traces all 23 requested workflows through actual UI/API/auth/service/data/worker/result/feedback boundaries. **None has current-candidate end-to-end runtime acceptance evidence in this review.** Native post/media/campaign/inbox/analytics paths offer substantial source continuity. Custom research→AI→native draft is implemented but build-blocked; Studio creates duplicate draft identities and can falsely report approval submission. Approved-draft promotion throws. Manual Group distribution is implemented; no automatic Group publishing is demonstrated.

Startup does not require external AI/Meta credentials, but **fresh guided setup currently requires an active AI provider**. A key-free process start cannot be equated with a usable owner preview. Campaign attribution, RAG retrieval, draft identity, community assignment and automation history need targeted continuity work, not a fresh architecture.

## E. Critical findings

- **Release CI:** frontend implicit-any/navigation types; backend RSS typing, nonexistent media import, untyped structured output and undeclared `action`; synchronous effect lint; incomplete locale catalogs; stale worker mocks plus genuine approval-transition regressions.
- **Approval integrity:** now/schedule may write changed material under an existing approved ID; first-root/snapshot checks leave thread/settings/channel/race questions. Keep existing guards and close every material-write path.
- **Credential authorization:** rotating a scoped clipper key defaults to full scope. Inherited key issuance/membership-removal semantics need explicit guards and negative tests.
- **Acquisition:** verification can perform authenticated collection without source authorization; cache omits credential identity; revoke does not fence in-flight results/cache recreation. Optional collector proxy disables TLS verification in the exact pinned dependency. These are applicable-mode release gates, not reasons to reject unofficial reuse wholesale.
- **Automation/operations:** manual runs bypass job concurrency and cap accounting depends on post-run logs; root Compose deploys upstream latest while internal overlay can remain idle. Applied DB state, recovery and backup restoration are unknown.
- **UX:** unchecked HTTP results can become submitted/healthy/empty states; research deep links search only top25; presets regenerate rather than rewrite canvas; video uses image preview; keyboard/localization/responsive acceptance remains open.

Findings are reconciled as **29 gaps/opportunities** with severity, cause/uncertainty, dependencies, options and required evidence in [10](10_GAP_OPPORTUNITY_REGISTER.md) and [machine register](gap-opportunity-register.json). Confirmed source defects are separated from unexecuted race hypotheses and optional expansion. [08](08_ARCHITECTURE_DATA_SECURITY.md) records positive controls as well as limits; this is not a blanket security attestation.

## F. Hidden value and reuse

Reuse the native RAG-enabled strategist and four-agent content pipeline before building another research engine; the custom scoring/draft path currently uses brand voice without retrieval. Reuse 37 registered agent tools, four specialists plus supervisor, six AI Designer agents, prompt/model/budget routing and media jobs. Preserve native campaign planner/report sharing, persisted analytics/comment inbox, storage audit/portability/retention, SDK/CLI and 45 social modules. Provider-module count, UI studio count and fully supported live-account modes are different denominators.

## G. Opportunities

Highest-value small changes are typed contract recovery, correct status guard, least-scope rotation, verification authorization, truthful UI errors/submission, direct settings/research links and one persistent Studio draft. Larger safety work includes exact revision approval, source/credential revocation fencing and bounded automation concurrency. Knowledge/campaign integration and performance feedback are potential differentiation, not automatically mandatory scope. No additional repository was integrated during review; the exact 0.13.0 wheel's MIT license/hash was inspected without execution.

## H. Roadmap alternatives

Option A rapidly recovers CI/security and proves daily internal use. B completes workflow links and usability. C expands intelligence using existing RAG/agents/acquisition/analytics. D phases A, selected B and evidence-led C. **Proposed recommendation: D with A first.** Release 00 preview → 01 human-controlled Content Alpha → 02 bounded Operational Beta → 03 accepted Stable. Every phase has independent safety, verification and operational gates. [12](12_NEXT_ROADMAP_OPTIONS.md) details sequence, dependencies, effort, reuse, risks and deferred scope; no option is owner-approved by this review.

## I. Decision agenda and assessment

Owner questions: first team/daily acceptance workflow; AI-free setup policy; authorized Pages/sources and collector modes; materiality across captions/settings/threads/channels; manual Group queue sufficiency; AI/draft budgets and review ownership; supported languages; retrieval/campaign versus performance-feedback priority. Foundation/internal/Facebook-first decisions remain settled. [11](11_DECISION_REGISTER.md) distinguishes owner decisions, technical facts, proposals, superseded guidance and assumptions.

[Assessment rubric](evidence/PRODUCT_ASSESSMENT.md) uses 28 explicit criteria and the requested weights: workflow25, readiness20, AI15, UX15, integration10, operations10, architecture5. Implementation evidence index **65.625–70.625 /100**; target-verification evidence interval **10–90 /100** because runtime/live evidence is mostly unknown. These are transparent reviewer rubric points, **not product completion percentages or release approval**. Confidence is high for identity/diagnostics/source defects, medium for static workflow judgments and low/unknown for runtime/live/usability/operations. Mandatory security and approval gates override every score.

## J. Knowledge pack and handoff

Start the next strategy session from [GRAND_REVIEW_HANDOFF.md](GRAND_REVIEW_HANDOFF.md). Detailed artifacts: [01 product](01_PRODUCT_DEFINITION.md), [02 requirements](02_REQUIREMENTS_TRACEABILITY.md), [03 capabilities](03_CAPABILITY_INVENTORY.md), [04 workflows](04_BUSINESS_WORKFLOW_MAP.md), [05 UX](05_UI_UX_REVIEW.md), [06 AI/automation](06_AI_AUTOMATION_REVIEW.md), [07 integrations](07_EXTERNAL_INTEGRATIONS_REVIEW.md), [08 architecture/security](08_ARCHITECTURE_DATA_SECURITY.md), [09 CI/releases](09_CI_TEST_RELEASE_READINESS.md), [10 gaps](10_GAP_OPPORTUNITY_REGISTER.md), [11 decisions](11_DECISION_REGISTER.md), [12 options](12_NEXT_ROADMAP_OPTIONS.md). Evidence is held alongside the reports, without secret values or owner account data. New source changes require a new evidence target and explicit delta review; do not silently transfer this pack's verification to a newer SHA.
