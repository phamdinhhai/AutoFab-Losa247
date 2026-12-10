# Losa247 Studio: AS-IS product definition

Review target: `56bac3870037a3e07788c02594c631090f5bd366`; upstream comparison: `21505377e1fdb4560b26856d86c9ab19465953c4`. Read the baseline manifest and CI report before interpreting verification claims. This document records source inspection, not runtime acceptance.

## Identity and intended use

The owner defines Losa247 Studio as an internal business product built on Postmill, with Facebook-first operations, rapid delivery, reuse of existing working functionality, and a distinct workflow-oriented experience. The current implementation is a broad multi-channel publishing/creative platform with a custom competitor-research, generation, approval and automation layer. It is not yet evidenced as a daily operational system at this candidate.

The target roles are workspace owner/administrator (connections, policy, brand and sources), creator/editor (research and draft production), approver with `posts:manage`, publisher with post update rights, and observer/viewer. These are business personas mapped onto existing configurable RBAC; they are not five new hardcoded role definitions. `AppRole`, `Permission`, `UserOrganization.roleId`, `usePermissions()` and backend `@RequirePermission` provide the technical vocabulary.

The intended operational loop is authorized source collection → normalization/deduplication → AI analysis → original brand-informed draft → human review → scheduling → publication → engagement/analytics. The first six transitions have custom source connections. Native calendar, provider publishing, media, brands, campaigns, agent tools, analytics and replies remain valuable product surfaces. Community distribution is a manual task queue, not demonstrated Facebook Group auto-posting.

## Reconstructed history and authority

| Source | What it supports | Authority and limitation |
|---|---|---|
| Current Grand Review owner directive §§1–26 | Internal identity, settled decisions, Facebook-first, review-first, release stages, evidence gates | OWNER APPROVED for this review; exact conversation is the source, not a repository document |
| `AGENTS.md`, `ARCHITECTURE.md`, `agents/*` | Inherited implementation conventions and security invariants | Technical guidance; does not approve new Losa product scope |
| `README.md`, human docs | Inherited Postmill product surface | Historical product description; broader SaaS language is not the current owner business model |
| `bf596a28ef158d82a9a50fe4a628a52c318f8357` | Meta update, mandatory approval changes, competitor intelligence, automation, extension, community queue | Implementation evidence; commit authorship is not owner acceptance of every behavior |
| `b9fe7f2d`, `adc854a5` | Collector integration and security convergence | Implementation history, not live production proof |
| `56bac387` | Workspace shell, AI Studio, approval inbox, automation and integration center | Frontend implementation; wave naming is not evidence of functional acceptance |

Tracked Markdown filename inventory did not reveal a separate Losa owner-directive archive, accepted backlog, or signed runtime acceptance report. Such material may exist outside this checkout. It is explicitly unavailable to this workstream. No acceptance is inferred from agent-generated plans, comments, commit messages or tests merely existing.

## Accepted scope versus deferred scope

The owner authorizes review of the full inherited and customized product and preservation of its data/functionality. Existing code is accepted review scope, not automatically an accepted release. Additional collectors, agent frameworks, infrastructure replacement and feature-development waves are outside this review. Roadmap options remain proposals. Product release stages are Local Product Preview, Internal Content Alpha, Internal Operational Beta and Internal Stable; each needs its own gates, not a single all-or-nothing credential prerequisite.

## Nonfunctional requirements

Preserve organization isolation, encrypted credentials, authorization distinct from authentication, approval enforcement at API and worker, CSRF and DTO validation, bounded automation, auditable source changes and provider-safe outbound HTTP. Preserve migrations and existing user data. Build/lint/unit/browser evidence must be attached to the actual candidate. Vietnamese-first custom surfaces coexist with inherited multi-locale UI; translation key completeness and usability need separate verification. Runtime, accessibility, responsive rendering and actual external-platform behavior remain unverified by this source-only workstream.

## Product questions genuinely still open

Which internal roles and teams pilot first? Which minimum daily workflow defines Alpha acceptance? Which sources and Facebook accounts are authorized? Which languages besides Vietnamese and English are required at release? What daily draft/AI budget and review SLA apply? Which campaign/strategy functions are necessary now? These questions refine scope without reopening the Postmill foundation or internal-product decision.

See [requirements](02_REQUIREMENTS_TRACEABILITY.md), [workflows](04_BUSINESS_WORKFLOW_MAP.md), [UI review](05_UI_UX_REVIEW.md), and [decision register](11_DECISION_REGISTER.md).
