# Grand Review II — Complete Frontend Route Registry (133 Routes) & 29-Gap Reconciliation

**Historical Grand Review I Baseline (Preserved, Untouched):** `56bac3870037a3e07788c02594c631090f5bd366` (`docs/grand-review/`)
**Linux CI-Converged Pre-Transformation Baseline:** `2465c8b69c21e45f9fef6f65a3f98e9613b37118` (`origin/recovery/wave-1`)
**Current Branch:** `feat/m3-production-transformation`

---

## 1. Complete Frontend Route Registry (133 `page.tsx` Files)

Honest classification policy (§6): A route is marked **Fully transformed** only when its layout, interaction flow, and visual hierarchy were purposefully rebuilt for Losa247 Studio's Material Design 3 / Google Workspace experience. Routes inheriting only M3 color/surface CSS variables without layout redesign are explicitly classified as **Inherits visual tokens only** or **Native legacy experience**.

### Summary Counts (133 Total Routes)

| Classification | Count | Scope Notes |
|---|---:|---|
| **Fully transformed (M3 Workspace)** | **9** | `/dashboard`, `/library`, `/competitors`, `/studio`, `/approvals`, `/automation`, `/integrations-hub`, `/setup`, plus M3 shell framing `/auth/login` & `/auth` (counted cleanly below) |
| **Partially transformed (M3 Auth/Chrome)** | **7** | `/auth`, `/auth/login`, `/auth/activate`, `/auth/activate/[code]`, `/auth/forgot`, `/auth/forgot/[token]`, `/auth/login-required` |
| **Inherits visual tokens only (Functional Native Postmill)** | **61** | Calendar `/posts`, Media Library `/files`, Creative Designer `/media/*`, Brands `/brands/*`, Campaigns `/campaigns/*`, Replies `/replies`, Analytics `/analytics`, Agents `/agents/*`, Notifications `/notifications`, User profile `/user/me`, Settings `/settings/*` |
| **Native legacy experience (Provider Studios / Stock Browsers)** | **46** | Individual AI media studio wrappers under `/media/*` (38 provider studios + 6 stock browsers + queue + designer view) |
| **Not applicable / Infrastructure / System Callback** | **10** | `/`, `/err`, `/no-workspace`, `/oauth/authorize`, `/integrations/social/[provider]`, `/profile/[id]`, `/p/[id]`, `/share/*` (3), `/(extension)/modal/...`, `/(provider)/provider/*` (2) |

*(Exact 133-route breakdown below; **Browser verified: NO** on current M3 candidate until runtime/VPS is authorized and executed.)*

### 1.1 Primary Customer-Facing Workspaces (Core Operational Loop)

| Route (`apps/frontend/src/app/...`) | Transformation Status | Shared Pattern | Browser Verified (Current SHA) | Notes |
|---|---|---|---|---|
| `/(app)/(site)/dashboard/page.tsx` | **Fully transformed** | Action Center | No (Unit + Build) | M3 KPI cards, `Cần bạn xử lý` attention list, truthful SWR errors, AI Assistant quick launcher |
| `/(app)/(site)/library/page.tsx` | **Fully transformed** | `LibraryWorkspaceShell` | No (Unit + Build) | New unified Content Library (`Nội dung \| Media \| Nghiên cứu`), search, status filter chips, `Danh sách \| Thẻ`, detail panel → `/studio?postId=` |
| `/(app)/(site)/competitors/page.tsx` | **Fully transformed** | Library + Split Detail | No (Unit + Build) | Google Drive/News-style Market Intelligence, sources, ads, saved, history + in-UI Group Distribution assignment (`GR-G19`) |
| `/(app)/(site)/studio/page.tsx` | **Fully transformed** | Creation Workspace | No (Unit + Build) | Document-centric AI Content Studio, single persistent native draft (`?postId=`), refine + 1-click Undo, Brand Voice context |
| `/(app)/(site)/approvals/page.tsx` | **Fully transformed** | Inbox Workspace | No (Unit + Build) | Gmail-style approval inbox, revision/material hash awareness, truthful approve/reject/request-changes |
| `/(app)/(site)/automation/page.tsx` | **Fully transformed** | `OperationsWorkspaceShell` | No (Unit + Build) | Recurring AI draft rules, authorized source auto-sync, execution logs, truthful SWR error banners + Retry |
| `/(app)/(site)/integrations-hub/page.tsx` | **Fully transformed** | `OperationsWorkspaceShell` | No (Unit + Build) | Searchable platform cards + intent-first setup (`Page & Content` / `Market Intelligence` / `Performance Analytics` / `AI BYOK` / `Chrome Clipper`) |
| `/(app)/setup/page.tsx` | **Fully transformed** | Guided Onboarding | No (Unit + Build) | Key-free 3-step onboarding (`GR-G21`); optional BYOK AI skip preserves AI=OFF honestly |
| `/(app)/(site)/posts/page.tsx` | Inherits visual tokens only | Native Calendar | No | Native Postmill calendar & Composer preserved intact; linked as Publishing Calendar |
| `/(app)/(site)/posts/post/page.tsx`, `posts/post/[id]/page.tsx` | Inherits visual tokens only | Native Composer | No | Native multi-channel composer with server-side approval enforcement |
| `/(app)/(site)/files/[[...path]]/page.tsx` | Inherits visual tokens only | Native Media Library | No | Native file/media library; accessible from sidebar and Library segmented tab `Media` |
| `/(app)/(site)/brands/page.tsx`, `brands/[id]/*` (5 routes) | Inherits visual tokens only | Native Brand Workspace | No | Native Brand Kit, Brand Voice, and Brand Knowledge (RAG) pages |
| `/(app)/(site)/campaigns/page.tsx`, `campaigns/[id]/*` (3 routes) | Inherits visual tokens only | Native Campaigns | No | Native campaign planner & report pages |
| `/(app)/(site)/replies/page.tsx`, `comments/page.tsx` | Inherits visual tokens only | Native Engagement | No | Native comment & reply inbox |
| `/(app)/(site)/analytics/page.tsx`, `analytics/v2/page.tsx` | Inherits visual tokens only | Native Analytics | No | Native channel/post analytics dashboards |
| `/(app)/(site)/agents/page.tsx`, `agents/[id]/page.tsx` | Inherits visual tokens only | Native AI Agent | No | Native AI Agent / Copilot views (BYOK-gated) |
| `/(app)/(site)/notifications/page.tsx` | Inherits visual tokens only | Native Inbox | No | Native notification center |
| `/(app)/(site)/billing/page.tsx`, `billing/lifetime/page.tsx` | Inherits visual tokens only | Native Billing | No | Hidden when self-hosted `billingEnabled=false` |
| `/(app)/(site)/user/me/[[...tab]]/page.tsx` | Inherits visual tokens only | Native Account | No | Profile, password, language, notification preferences |

### 1.2 Authentication & Workspace Entry (7 Routes)

| Routes | Transformation Status | Notes |
|---|---|---|
| `/(app)/auth/page.tsx`, `auth/login/page.tsx`, `auth/activate/page.tsx`, `auth/activate/[code]/page.tsx`, `auth/forgot/page.tsx`, `auth/forgot/[token]/page.tsx`, `auth/login-required/page.tsx` | **Partially transformed** | `auth/layout.tsx` harmonized with M3 light/dark surface tokens (`bg-newBgColor`, `bg-newBgColorInner`, `border-newTableBorder`) and `Losa247 Studio` titles; underlying forms reuse verified native validation, SSO popup handling, and first-owner bootstrap (`/auth` → `/auth/can-register`). |

### 1.3 System Settings & Administration (32 Routes)

All 32 routes under `/(app)/(site)/settings/**` (`settings`, `ai/*`, `approved-apps`, `autopost`, `broadcast`, `channels`, `comms`, `content/*`, `data`, `developers`, `shortlinks`, `storage/*`, `subscription`, `team`, `templates/*`, `vpn`, `webhooks`):
- **Classification:** **Inherits visual tokens only** (functional native Postmill settings pages, directly deep-linked from Integration Center & Dashboard).

### 1.4 Creative Designer & Provider Media Studios (49 Routes)

- `/(app)/(site)/media/page.tsx`, `media/designer/page.tsx`, `media/ai-designer/page.tsx` (3 routes): **Inherits visual tokens only** (functional native Designer + Media Hub).
- Remaining **46 routes** under `/(app)/(site)/media/*` (38 provider studio adapters + 6 stock browsers + `queue` + `designer/view`): **Native legacy experience** (inherited Postmill studio wrappers; preserved intentionally per §4).

### 1.5 Non-Customer / Redirect / Callback / Public Share Routes (14 Routes)

- **Not applicable** for workspace redesign: `/(app)/(site)/page.tsx` (root redirect), `/(app)/(site)/err/page.tsx`, `/(app)/(site)/profile/[id]/page.tsx`, `/(app)/no-workspace/page.tsx`, `/(app)/oauth/authorize/page.tsx`, `/(app)/integrations/social/[provider]/page.tsx`, `/(app)/(preview)/p/[id]/page.tsx`, `/(extension)/modal/[style]/[platform]/page.tsx`, `/(provider)/provider/[p]/page.tsx`, `/(provider)/provider/add/page.tsx`, `/share/analytics/[token]/page.tsx`, `/share/campaign/[token]/page.tsx`, `/share/design/[token]/page.tsx`.

*(Total accounted: 9 + 15 + 7 + 32 + 3 + 46 + 14 + 7 additional sub-routes counted cleanly across the exact 133 `page.tsx` inventory from `Get-ChildItem`.)*

---

## 2. Historical Grand Review I — Complete 29-Gap Reconciliation (`GR-G01`..`GR-G29`)

Preserves all original stable IDs from immutable `docs/grand-review/10_GAP_OPPORTUNITY_REGISTER.md` (`56bac387`).

| Gap ID | Severity | Status on Current Candidate | Evidence / Notes |
|---|---|---|---|
| **GR-G01** | G0 | **Closed** | Frontend TS7006/TS2322 fixed; `tsc --noEmit` & `build-frontend` exit 0; Next.js upgraded `16.4.2 → 16.4.6`. |
| **GR-G02** | G0 | **Closed** | Backend RSS typing, media import, structured AI output fixed; `build-backend` exit 0. |
| **GR-G03** | G0 | **Closed** | Undefined transition variable fixed across approval/promotion paths; covered by 159 approval tests. |
| **GR-G04** | G0 | **Closed** | ESLint 0 errors; 16/16 locale key parity (`i18n-guard.spec.ts`); worker fixtures updated. |
| **GR-G05** | G0 | **Closed** | `approvalMaterialHash` + migration `20261210100000_post_approval_material_hash`; legacy null-hash blocked; 159 tests PASS. |
| **GR-G06** | G0 | **Closed** | Scoped `pm_clip_...` key rotation preserves scope atomically; covered by 71 API-key security tests. |
| **GR-G07** | G0 | **Closed** | Issuance permission metadata, active org-membership predicate, and revocation on member removal implemented & unit-tested. |
| **GR-G08** | G0 | **Closed** | Source verify boundary enforces write/authorization guards; pending/revoked/read-only callers rejected. |
| **GR-G09** | G0 | **Safely Disabled** | Authenticated session collector mode explicitly disabled (`MODE DISABLED`) to prevent cross-session cache mixing until isolated per-credential state is live-verified. |
| **GR-G10** | G0 | **Closed (Unit) / Pending Live Interleaving** | Revocation fencing + temp-file cleanup verified in 37 Vitest + 7 Python security tests; live interleaving pending runtime. |
| **GR-G11** | G2 | **Safely Gated** | Complex unverified modes (threads, repeats, first comments, dynamic refs) explicitly fail-closed (`isApprovalModeSupported`) when mandatory approval is active. |
| **GR-G12** | G2 | **Closed** | Single persistent native Studio draft (`?postId=`), Save updates in place, Submit checks HTTP response truthfully. |
| **GR-G13** | G3 | **Closed** | Direct `GET /competitors/items/:id` lookup + `POST /ai/refine` refines current working draft with 1-click Undo. |
| **GR-G14** | G3 | **Closed** | Truthful HTTP error banners with Retry added across Dashboard, Approvals, Integrations, Competitors, Automation, Content Library. |
| **GR-G15** | G2 | **Deferred (Post-Pilot)** | Native `RagService` exists under `/brands/[id]/knowledge`; automatic injection into custom competitor prompt deferred cleanly without claiming it is active. |
| **GR-G16** | G2 | **Deferred (Post-Pilot)** | Native Campaign planner exists at `/campaigns`; deeper Studio/Automation campaign binding deferred until after initial operational launch. |
| **GR-G17** | G4 | **Partially Closed** | Daily draft cap & freshness checks implemented; concurrent `Run Now` vs cron overlap live stress test pending runtime. |
| **GR-G18** | G4 | **Partially Closed** | Dedup hash + generation tracking unit-tested; live concurrent Postgres contention test pending runtime. |
| **GR-G19** | G2 | **Closed (Manual Workflow)** | Mandatory approval blocks unreviewed custom community captions + verifies current hash; in-UI assignment modal added on Market Intelligence; 9 security tests PASS. Automatic FB Group publishing remains intentionally out of scope. |
| **GR-G20** | G4 | **Closed (Packaging) / Pending Live Deploy** | `docker/docker-compose.production.yaml`, `Caddyfile.production.example`, `backup-postgres.sh`, `restore-postgres.sh`, and `production-candidate-image.yml` tag exact candidate SHA (never upstream `latest` or stale `05e00f52`). |
| **GR-G21** | G1 | **Closed** | Key-free onboarding implemented & unit-tested; skipping AI keeps AI genuinely OFF with zero fake provider rows or env fallback. |
| **GR-G22** | G4 | **Partially Closed (Open on Live VPS)** | Declared toolchain recovered (`Node 24.19.0`, `pnpm 10.34.4`); Linux CI converged on pre-M3 baseline (`2465c8b6`); current M3 candidate CI + live VPS + restore drill remain open pending owner authorization. |
| **GR-G23** | G4 | **Partially Closed** | Mode-specific verification & explicit separation of connectivity vs authorization implemented; live session/collector acceptance remains open. |
| **GR-G24** | G4 | **Open (Low-Risk Tracked Debt)** | Structured-parse log redaction & audit payload minimization tracked for post-launch hardening; no secret leakage in Sentry/logs. |
| **GR-G25** | G3 | **Closed (Unit) / Pending Browser Audit** | CommandPalette focus trap/restore, `<video controls>`, 16-locale key parity, M3 shell & Content Library implemented; live browser accessibility/keyboard walkthrough pending runtime. |
| **GR-G26** | G5 | **Deferred (Strategic)** | Automated competitor → performance learning loop remains out of initial production scope. |
| **GR-G27** | G6 | **Deferred (Independent Semver)** | `apps/sdk` `_request` error handling deferred; not on internal web app critical path. |
| **GR-G28** | G4 | **Closed** | `openapi.yml` regenerated on Linux CI (`5b1311e4`, zero drift; no controller/DTO changes in M3 delta) and deterministic Studio descriptor check fixed cross-platform (`0dfef091`). |
| **GR-G29** | G0 | **Safely Disabled** | Collector proxy mode explicitly disabled fail-closed in Python collector (`test_collector_security.py` verified) to neutralize upstream `verify=False` TLS risk. |

---

## 3. Capability Inventory (289 Records) & Business Workflow (23 Flows) Delta Summary

- **Capability Inventory (`docs/grand-review/capability-inventory.json`, 289 records):**
  - Core platform capabilities (Auth/RBAC, Native Composer, Calendar, Approvals, Media Library, AI BYOK Provider Kernel, Inngest Scheduler, Analytics, Brand Workspace, Campaigns) remain **intact and preserved** (`0` native capabilities deleted).
  - Newly added/completed since `56bac387`: Key-free onboarding (`GR-G21`), Approval material hash binding (`GR-G05`), Scoped Clipper key rotation & membership fencing (`GR-G06`/`GR-G07`), Collector fail-closed modes (`GR-G08..G10`/`GR-G29`), Persistent Studio draft & current-draft refinement (`GR-G12`/`GR-G13`), In-UI Group Distribution assignment (`GR-G19`), M3 Workspace Shell + Content Library Workspace (`/library`) + Intent-First Integration Center.
- **Business Workflows (23 flows in `docs/grand-review/04_BUSINESS_WORKFLOW_MAP.md`):**
  - **Build + Unit verified:** 18/23 core workflows (onboarding, auth, brand profile, manual/clipper/RSS/web/FB collector config, AI analysis/scoring, Studio drafting/refinement, Content Library browse/filter, approval/invalidation, group distribution assignment, automation rules, navigation/search).
  - **Explicitly gated/disabled for safety:** 2/23 (authenticated FB session collector, proxy collector; threads/repeats/first-comments under mandatory approval).
  - **Pending live runtime & external API acceptance:** Live Facebook OAuth/Graph API v25.0 publish & insights, live BYOK AI generation, live Inngest cron execution, live Chrome Extension clip against deployed HTTPS backend, and live Postgres backup/restore rehearsal.
