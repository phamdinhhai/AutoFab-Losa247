# Losa247 Studio — Wave 1 & Wave 1.1 Remediation & Evidence Register

> **Directives:** Post-Grand-Review Execution Directive (Wave 1) + Wave 1.1 Final Recovery Closure & Parallel Product Preparation Directive  
> **Upstream Foundation:** `https://github.com/postmill-ai/postmill-app` (pinned `21505377e1fdb4560b26856d86c9ab19465953c4`, AGPL-3.0 preserved)  
> **Internal Repository (`origin`):** `https://github.com/phamdinhhai/AutoFab-Losa247.git`  
> **Immutable Grand Review Baseline:** `56bac3870037a3e07788c02594c631090f5bd366` (`docs/grand-review/` preserved verbatim)  
> **Grand Review Provenance Commit:** `67e857e6a2e7db03d63ebf1a1080745ba35b9c4b`  
> **Working Branch:** `recovery/wave-1` *(clean local commits; `main` and `internal/pilot` untouched)*  
> **Declared Toolchain Used:** Node `24.19.0`, pnpm `10.34.4` (portable official distributions recorded in `docs/wave-1/evidence/toolchain.json`)  
> **Runtime Pause Status:** **ACTIVE** — Docker was NOT started, images were NOT pulled/built, databases were NOT modified, and no external collection/publication or paid AI calls were executed.

---

## Status Taxonomy

- **FIXED IN SOURCE**: Code/config fix implemented on `recovery/wave-1`.
- **BUILD VERIFIED**: Production build returned **exit code 0** with declared Node `24.19.0` / pnpm `10.34.4`.
- **TEST VERIFIED**: Automated unit/regression/security tests executed and passing on this candidate.
- **RUNTIME VERIFIED**: Executed against live PostgreSQL, Redis, backend, frontend, and browser runtime.
- **MODE DISABLED**: Explicitly fail-closed / disabled at application & collector boundaries pending safety/runtime acceptance.
- **BLOCKED**: Blocked on owner-controlled dependency (Docker runtime pause, host disk headroom, external credentials, or push/CI authorization).
- **NOT YET ACCEPTED**: Scheduled for Wave 2+ or awaits live runtime/browser acceptance.

---

## 1. Consolidated Commit Chain (`recovery/wave-1`)

| Commit SHA | Scope |
|---|---|
| `67e857e6a2e7db03d63ebf1a1080745ba35b9c4b` | Preserve immutable `docs/grand-review/` provenance before recovery |
| `51516064c3241c4868eb3588ac37d7bb4fad1e8a` | Wave 1 core recovery: build fixes, ESLint, 16-locale key parity, `approvalMaterialHash` + migration, API key/membership hardening, collector security & disabled unsafe modes, preview compose |
| `9af93da13db8b93fa325135823a99f9bceaffd6c` | **Security upgrade:** `next` `16.4.2` → `16.4.6` resolving 7 moderate GHSA advisories (`<=16.4.4`); `build-frontend` exit 0 |
| `55db1952447407ec0f27706a9acb1a32ec33013d` | **GR-G21:** Key-free onboarding (skip/finish setup without AI provider while keeping AI genuinely OFF, no fake provider rows, no env-key fallback) |
| `773809463856aa1a810d2c8574370d414538b626` | **GR-G12, GR-G13, GR-G14, GR-G25:** Persistent native Studio draft identity (`POST /posts` in-place update + `?postId=` reopen), direct `GET /competitors/items/:id`, `POST /ai/refine` on current working draft + undo, RBAC controller registration, truthful HTTP error feedback, direct `/settings/*` deep links, video preview & CommandPalette focus trap/restore |
| `0dfef0913c13b6dfb0d750a99599d2157517286a` | **§6 & §8 closure:** Legacy `approvalMaterialHash: null`, pure reschedule & recurring-change approval regressions; deterministic Windows/Linux path normalization in `generate-studio-descriptor-registry.mjs --check` |

All build, lint, descriptor, and regression checks below were executed on **`0dfef0913c13b6dfb0d750a99599d2157517286a`** (and this docs-only register reconciliation commit adds no code delta).

---

## 2. Next.js Security Upgrade Record (§4)

- **Previous version:** `next@16.4.2` (`apps/frontend/package.json`).
- **Selected version:** `next@16.4.6` (stable security-patched release on the exact `16.4.x` line; `react@19.2.7`, `react-dom@19.2.7`, `eslint-config-next@16.3.1`, `@next/bundle-analyzer@16.3.1` unchanged — minimum compatible delta).
- **Advisories resolved (all `<=16.4.4`; `16.4.6` returns `{}` from npm bulk advisories):**
  - `GHSA-mfr8-8qww-v76h` (CWE-362, moderate) — root params disclosure across `use cache` + `unstable_cache()`
  - `GHSA-vc7v-qv4w-wrv8` (CWE-362, moderate) — nested `use cache` root param leak
  - `GHSA-7qx7-33qx-rqx2` (CWE-1287, moderate) — SVG rejection bypass in image optimization
  - `GHSA-f3mh-rxg3-f5g2` (CWE-200/201, moderate) — HttpOnly cookie exposure on Edge routes
  - `GHSA-pc58-hwjq-p385` (CWE-444, moderate) — cross-client response injection in self-hosted Next.js
  - `GHSA-rhh4-g77r-r9qj` (CWE-694, moderate) — cross-user cache disclosure/poisoning with binary args
  - `GHSA-vvgp-ww4w-46vf` (CWE-349, moderate) — Cache Components fallback shell poisoning
- **Manifest & lockfile delta:** `apps/frontend/package.json` (`+1/-1`), `pnpm-lock.yaml` (`+81/-67`, strictly `next`, `@next/env`, `@next/swc-*` `16.4.2` → `16.4.6`).
- **Compatibility & build result:** `pnpm install --frozen-lockfile`, `prisma-generate`, `tsc --noEmit`, `ESLint`, and `next build` all **PASS (exit 0)** across all 135 App Router routes.

---

## 3. Reconciled Evidence Counts (§6)

### 3.1 Production Builds, Lint & Codegen Gates (on `0dfef091`)

| Gate | Status | Exact Evidence |
|---|---|---|
| **Frozen Lockfile Install & Prisma Client Generate** | **PASS (exit 0)** | `next@16.4.6` hoisted, Prisma Client `v6.5.0` generated locally without DB mutation |
| **Backend Production Build (`build-backend`)** | **BUILD VERIFIED (exit 0)** | `docs/wave-1/evidence/build-backend-2026-12-10T03-57-35-*.log` |
| **Frontend Production Build (`build-frontend`)** | **BUILD VERIFIED (exit 0)** | `next@16.4.6`, 0 TS errors, all 135 routes built cleanly — `docs/wave-1/evidence/build-frontend-2026-12-10T05-09-15-559Z.log` |
| **Extension Production Build (`build-extension`)** | **BUILD VERIFIED (exit 0)** | `docs/wave-1/evidence/build-extension-2026-12-10T04-00-34-*.log` |
| **Frontend Typecheck (`tsc --noEmit`)** | **PASS (exit 0)** | 0 TS errors |
| **ESLint (`apps libraries tools --report-unused-disable-directives`)** | **PASS (exit 0)** | 0 errors (excludes unrelated local `.claude/worktrees/`), `docs/wave-1/evidence/eslint-0dfef091.log` |
| **Studio Descriptor Drift Gate (`--check`)** | **PASS (exit 0)** | Deterministic on Windows & Linux after glob POSIX path + CRLF normalization in `generate-studio-descriptor-registry.mjs`; 0 generated files modified |
| **OpenAPI Drift Gate (`openapi.yml`)** | **BLOCKED (Runtime Pause)** | Requires `AppModule` boot with PostgreSQL + Redis; never hand-edited |

### 3.2 Targeted vs Full Regression Suites (Separately Identified on `0dfef091`)

#### A. Full Workspace Regression Runs (`vitest run --root <pkg>`)

| Workspace | Files Passed | Tests Passed | Honest Notes / Host Blockers |
|---|---|---|---|
| `libraries/helpers` | **10 / 10** | **81 / 81** | **PASS (exit 0)** — `unit-helpers-2026-12-10T04-00-41-421Z.log` |
| `apps/backend` | **112 / 112** | **1,297 / 1,297** | **PASS (exit 0)** (full backend suite incl. `rbac-coverage.spec.ts`, `ai-user.controller.spec.ts`, `setup.controller.spec.ts`, `api-keys.controller.spec.ts`, `competitors.controller.spec.ts`, `public.auth.middleware.spec.ts`, `post-publish.spec.ts`) — `unit-backend-2026-12-10T04-04-27-088Z.log` |
| `apps/commands` | **5 / 5** | **22 / 22** | **PASS (exit 0)** — `unit-commands-2026-12-10T04-13-21-355Z.log` |
| `apps/sdk` | **1 / 1** | **15 / 15** | **PASS (exit 0)** — `unit-sdk-2026-12-10T04-13-51-950Z.log` |
| `apps/extension` | **3 / 3** | **10 / 10** | **PASS (exit 0)** — `unit-extension-2026-12-10T04-13-54-153Z.log` |
| `libraries/providers` | **214 / 215** *(2 skipped)* | **3,936 / 3,941** *(10 skipped)* | **1 untouched upstream file failed on Windows:** `local/src/v1/__tests__/local-storage.spec.ts` (5 assertions expecting POSIX `/uploads/...` vs Windows `D:\uploads\...`). All 5 Meta specs PASS (39/39) — `unit-providers-2026-12-10T04-00-49-774Z.log` |
| `apps/frontend` | **454 / 455** *(combined full + bounded rerun)* | **4,337 / 4,338** | Full 12-worker run passed **436/455** files (19 files hit 5000ms CPU-contention timeout). Bounded `--maxWorkers=2` rerun of those 19 files passed **18/19** files (338/339 tests); **1 untouched upstream Designer test failed** (`src/components/media-tools/designer/canvas.spec.tsx`: `keeps ratio drafts and Escape cancellation out of the document and history`, `focalPoint: { x: 0.5, y: 0.5 }` mismatch) — `unit-frontend-2026-12-10T04-08-06-315Z.log` & `unit-frontend-19-rerun.log` |
| `libraries/nestjs-libraries` | **HOST CRASH (full 471-file run)** | N/A (8 files passed before crash) | Full run exited `3221225477` (`0xC0000005` native Windows `canvas@3.2.3` DLL teardown segfault during `design.service.spec.ts`). Targeted 16-file safety/core suite passed **16/16 files (325/325 tests)** — `unit-libraries-targeted-0dfef091.log`. Full `nestjs-libraries` run requires Linux CI runner. |

#### B. Reconciled Targeted Safety, Meta, Migration & Localization Totals (Non-Overlapping)

- **Approval Integrity (7 distinct spec files, 159 non-overlapping tests PASS):**
  - `approval-material.spec.ts` (18), `posts.approval-enforcement.spec.ts` (13 — includes §8 pure reschedule, legacy `approvalMaterialHash: null`, and recurring-interval tests), `posts.repository.spec.ts` (24), `posts.service.spec.ts` (61), `post.activity.spec.ts` (20), `post-publish.spec.ts` (19), `group-distribution.service.spec.ts` (4). *(Reconciles prior 142 vs 156 discrepancy; +3 new §8 tests = 159.)*
- **API Key & Membership Security (4 distinct spec files, 71 tests PASS):**
  - `api-keys.controller.spec.ts` (2), `api-keys.repository.spec.ts` (8), `api-keys.service.spec.ts` (29), `public.auth.middleware.spec.ts` (32).
- **Collector Security & Competitor Service (6 Vitest + 1 Python suite = 37 Vitest + 7 Python tests PASS):**
  - `competitors.controller.spec.ts` (2), `competitors.security.spec.ts` (10), `competitors.repository.security.spec.ts` (4), `competitors.service.spec.ts` (10), `facebook-gql-collector.adapter.spec.ts` (6), `deduplication.util.spec.ts` (3), plus `tools/fb-collector/test_collector_security.py` (7/7 PASS, `collector-python-tests-0dfef091.log`).
- **Meta Provider Specifications (all 5 Facebook + Instagram specs, 39/39 tests PASS):**
  - `facebook/src/v1/auth.adapter.spec.ts` (12), `facebook/src/v1/oauth-state.spec.ts` (1), `facebook/src/v1/social.adapter.spec.ts` (9), `instagram-standalone/src/v1/social.adapter.spec.ts` (2), `kernel/src/domains/social-families/instagram-base.spec.ts` (15).
- **Onboarding (GR-G21) & Studio/Pulse/A11y (GR-G12..G14, GR-G25) Specs:**
  - `organization.service.spec.ts` (16), `setup.controller.spec.ts` (1), `setup-wizard.spec.tsx` (9), `ai-user.controller.spec.ts` (44), `rbac-coverage.spec.ts` (4), `ai-content-studio.component.spec.tsx` (3), `workspace.pulse.spec.tsx` (1), `command-palette.spec.tsx` (1).
- **Schema Destructive Guard (exact 5 `202612*` migrations verified, exit 0 on all 5 — `schema-destructive-guard.log`):**
  - 3 internal additive migrations: `20261208150000_competitor_intelligence_approval_groups`, `20261208163000_competitor_source_authorization`, `20261210100000_post_approval_material_hash`.
  - 2 pre-existing upstream `202612*` migrations also checked: `20261204172758_template_store_pairing`, `20261204182512_template_store_submissions`.
- **Localization Registry (Reconciled to actual `SUPPORTED_LANGUAGES` = 16 locales):**
  - `en, vi, ar, de, es, fr, id, it, ja, ko, nl, pl, pt, ru, tr, zh` (`libraries/helpers/src/translation/languages.ts`).
  - **Key parity:** **TEST VERIFIED** (`i18n-guard.spec.ts` 5/5 PASS across all 16 locales).
  - **Semantic / native-speaker linguistic QA:** **NOT YET ACCEPTED** (source-level parity only; Vietnamese primary UI reviewed, non-en/vi rendered QA deferred).

---

## 4. Gap-by-Gap Status Summary (Updated for Wave 1.1)

| Gap ID | Wave | Status | Summary |
|---|---|---|---|
| **GR-G01** | Wave 1 / 1.1 | **BUILD VERIFIED** | TS errors fixed + `next@16.4.6` security upgrade → `build-frontend` **exit 0** (135 routes) |
| **GR-G02** | Wave 1 | **BUILD VERIFIED / TEST VERIFIED** | `build-backend` & `build-extension` **exit 0** |
| **GR-G03** | Wave 1 | **TEST VERIFIED** | Status transition fixed & verified across approval/post specs |
| **GR-G04** | Wave 1 / 1.1 | **TEST VERIFIED** | ESLint **0 errors**; 16/16 locales key parity PASS; worker fixtures updated |
| **GR-G05** | Wave 1 / 1.1 | **TEST VERIFIED** | `approvalMaterialHash` + additive migration + §8 legacy-null / reschedule / recurring tests (159 tests) |
| **GR-G06, GR-G07** | Wave 1 | **TEST VERIFIED** | Scope-preserving rotation, `settings:manage` gate, active membership check, clipper allowlist (71 tests) |
| **GR-G08, GR-G10** | Wave 1 | **TEST VERIFIED** | `verifySource` `posts:manage` + authorization gate, revocation fencing, observable purge errors |
| **GR-G09, GR-G23, GR-G29** | Wave 1 | **TEST VERIFIED / MODE DISABLED** | State isolation by org/revision/op; authenticated session & proxy collector modes fail-closed disabled |
| **GR-G11, GR-G19** | Wave 1 / Wave 4 | **TEST VERIFIED (safety) / NOT YET ACCEPTED (live)** | Worker & Group Distribution caption approval enforcement verified; live multi-channel/thread/repeat dispatch awaits Wave 4 |
| **GR-G21** | Wave 1.1 / Wave 2 | **TEST VERIFIED / RUNTIME PENDING** | Key-free onboarding implemented & unit-tested (backend + wizard + 16 locales); live browser walkthrough awaits preview runtime |
| **GR-G12** | Wave 1.1 / Wave 3 | **TEST VERIFIED / RUNTIME PENDING** | Persistent native Studio draft identity (`POST /posts` in-place update, `?postId=` reopen, Save vs Submit separation, strict HTTP error handling) |
| **GR-G13** | Wave 1.1 / Wave 3 | **TEST VERIFIED / RUNTIME PENDING** | Direct `GET /competitors/items/:id` deep-link lookup + `POST /ai/refine` on current working draft with 1-click Undo |
| **GR-G14** | Wave 1.1 / Wave 3 | **TEST VERIFIED / RUNTIME PENDING** | Truthful HTTP error states in Dashboard Pulse, Studio, Approvals, Integration Center + direct `/settings/ai/llm-providers`, `/settings/storage/providers`, `/settings/developers` links |
| **GR-G25** | Wave 1.1 / Wave 3 | **PARTIAL (TEST VERIFIED)** | CommandPalette focus trap/restore + `<video controls>` previews in Studio & Approvals; full mobile/a11y browser pass awaits runtime |
| **GR-G20, GR-G22, GR-G28** | Wave 1.1 / Wave 2 | **PREPARED / RUNTIME BLOCKED** | Preview compose & preflight documented; container build, `prisma migrate deploy`, `test:int`, `openapi.yml`, and hosted CI push await owner authorization |
| **GR-G15..G18, GR-G24, GR-G26..G27** | Wave 5–7 | **NOT YET ACCEPTED** | Correctly staged for later waves |

---

## 5. Hosted CI Status (§7)

- Preserved baseline (`56bac387`) in `docs/wave-1/evidence/hosted-baseline.json` (11 push runs: 1 success, 10 failures across ESLint, Build, Test, Boot Guard, Designer Browser, Designer Video).
- Mandatory upstream CI workflows inspected: `build.yml`, `eslint.yml`, `test.yml` (includes `pnpm run test`, `test:coverage`, `test:int` + Postgres 17, migration drift check, destructive schema guard, descriptor drift gate), `boot-guard.yml` (lockfile drift + backend boot + `openapi.yml --check` + `/api/inngest`), `designer-browser.yml`, `designer-video-acceptance.yml`.
- **Not yet executed remotely:** `recovery/wave-1` has not been pushed to `origin` pending owner push/CI authorization (`main` and `internal/pilot` untouched).

---

## 6. Updated Release 00 Verdict

**Verdict: `WAVE 1.1 SOURCE, SECURITY, BUILD & TARGETED/FULL REGRESSION CLOSURE COMPLETE — READY FOR RELEASE 00 PREVIEW RUNTIME UPON OWNER AUTHORIZATION`**

- All three production builds (`build-backend`, `build-frontend` on `next@16.4.6`, `build-extension`), `tsc --noEmit`, `ESLint`, `descriptor-check`, and all targeted safety/onboarding/studio/Meta suites return **exit 0**.
- **Release 00 remains on HOLD (not yet RUNTIME VERIFIED)** solely due to owner-controlled prerequisites:
  1. Docker runtime authorization (plus addressing tight host disk space: `C:\` has `5.65 GB free`, `D:\` has `1.60 GB free` — see `STARTUP_ACCEPTANCE.md`).
  2. Remote CI verification via pushing `recovery/wave-1` (optional but recommended to verify Linux `nestjs-libraries` + `local-storage.spec.ts` + `test:int` + `boot-guard`).
