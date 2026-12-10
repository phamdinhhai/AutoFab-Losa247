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

## 5. Hosted CI history before Wave 1.2

- Preserved baseline (`56bac387`) in `docs/wave-1/evidence/hosted-baseline.json` (11 push runs: 1 success, 10 failures across ESLint, Build, Test, Boot Guard, Designer Browser, Designer Video).
- Mandatory upstream CI workflows inspected: `build.yml`, `eslint.yml`, `test.yml` (includes `pnpm run test`, `test:coverage`, `test:int` + Postgres 17, migration drift check, destructive schema guard, descriptor drift gate), `boot-guard.yml` (lockfile drift + backend boot + `openapi.yml --check` + `/api/inngest`), `designer-browser.yml`, `designer-video-acceptance.yml`.
- The remote status and release verdict below supersede the handoff's local-only status.

---

## 6. Wave 1.2 takeover receipt

- Initial worktree `D:/AutoFab-Losa247` was on `main` at `adc854a5`, with seven tracked edits. A single linked worktree at `D:/AutoFab-Losa247-wave-1` tracks `origin/recovery/wave-1`. The original branch, edits and local stale tracking refs were preserved. Remote `main` and `internal/pilot` both reported `56bac3870037a3e07788c02594c631090f5bd366`.
- Takeover HEAD and fetched recovery ref were both `7a26740c0b7f6ad02a9785c1c8b9fa6b93794dbd`. The ancestry runs from pinned upstream through the Grand Review and its provenance to `0dfef0913c13b6dfb0d750a99599d2157517286a`, followed directly by `7a26740c`. The last commit changes only the Wave 1 register, startup document and evidence files. Application source, dependencies, migrations, deployment and test config are identical at `0dfef091` and `7a26740c`. The Grand Review directory tree is identical at provenance and takeover.
- The incoming verdict was **BUILD AND TARGETED SAFETY VERIFIED — FULL REGRESSION PARTIAL — REMOTE CI CONVERGENCE REQUIRED**. The existing hosted runs below add full Linux regression evidence.
- **Local candidate (excluding this documentation update): `ee99ad4bd642b26c630468f88ec104a8f717b876`.** Separate commits cover Windows local storage path expectations (`0382f6c7`), Designer crop fixture isolation (`834ef00a`), hosted gate convergence (`4df889c4`) and runtime upload directory ownership (`ee99ad4b`). The runtime upload change needs the image smoke test. The local descendant has had targeted verification and awaits its own hosted results. The remote still has the takeover SHA.

### Hosted Linux verification of `7a26740c0b7f6ad02a9785c1c8b9fa6b93794dbd`

| Workflow | Result and jobs |
|---|---|
| [Build](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48500507435) | Frontend and backend production build passed. [build](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48500507435/job/148993396711) |
| [Test](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48500507508) | Root ESLint, all eight unit roots, six coverage roots, 15 PostgreSQL integration tests, migrations, schema drift, destructive guard and descriptor drift passed. [lint](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48500507508/job/148993397463) · [test](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48500507508/job/148993397875) |
| [Boot Guard](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48500507445) | Frozen lockfile and re-resolution passed. In backend-boot, committed migrations applied on ephemeral PostgreSQL and the backend built. The real generator completed but the check reported `DRIFT: openapi.yml does not match the controllers.` The workflow skipped the HTTP boot step. [lockfile-drift](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48500507445/job/148993397514) · [backend-boot](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48500507445/job/148993397215) |
| [Designer Video](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48500507382) | 24 production frontend browser cases and 12 render integration tests passed. [browser](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48500507382/job/148993396840) · [render](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48500507382/job/148993396543) |
| Standalone ESLint and Designer Browser | Recovery push excluded at takeover. [Workflow definitions](#workflow-triggers-and-outputs) |

| Unit root | Files passed | Tests passed | Files/tests skipped |
|---|---:|---:|---:|
| helpers | 10 | 81 | 0/0 |
| providers | 215 | 3,941 | 2/10 |
| nestjs-libraries | 471 | 8,497 | 1/12 |
| backend | 112 | 1,297 | 0/0 |
| frontend | 455 | 4,018 | 0/0 |
| commands | 5 | 22 | 0/0 |
| SDK | 1 | 15 | 0/0 |
| extension | 3 | 10 | 0/0 |

The prior Windows production extension build, typecheck, 16-locale parity, and targeted approval (159), API-key/membership (71), competitor/collector (37 Vitest + 7 Python), and Meta (39) results remain tied to `0dfef091` and its identical application tree at takeover. The Linux Test logs are the source for the Linux totals. PostgreSQL CI applied 50 migrations to a fresh database and reported zero schema drift and zero destructive statements. An existing-data upgrade remains unverified.

### Windows failure resolution

- Storage spec and adapter are unchanged between pinned upstream and takeover. Linux passed all 18 cases. The five Windows failures compared native absolute paths to POSIX literals or substrings. The spec now checks full native paths for the same URL, rollback, stream and delete cases; all 18 passed on Windows. The adapter is unchanged.
- Designer canvas spec, store and component are unchanged between pinned upstream and takeover. Linux passed all 18 cases in the unit and coverage runs. A bounded Windows run reproduced the extra center focal point after Escape. Clicking Escape coincided with the image insertion fixture's asynchronous detection; the placeholder image can hit the one-second fallback. The revised fixture opens an existing image and keeps the same document identity and history assertions. All 18 cases passed on Windows. The UI and store are unchanged.
- Linux ran the complete NestJS unit suite, including all 93 design-service cases. Windows terminated with `0xC0000005` during the previous full run after that spec reported passing. A one-worker isolated Windows rerun of the design-service spec passed all 93 cases and exited normally. The native teardown cause is still unconfirmed without a crash stack; the Linux suite used its normal test selection.
- The Windows diagnostic runs reused the existing dependency installation through a temporary link and Node `26.14.0` / pnpm `10.34.4`. The production verification remains tied to the pinned Node 24 Linux run. Changed-spec ESLint, actionlint for the three workflow files and `bash -n docker/entrypoint.sh` passed.

### Workflow triggers and outputs

| Workflow | Takeover triggers and resource profile |
|---|---|
| Build | Push, PR, merge group; Ubuntu, 30 minutes, native canvas packages, Node 24/pnpm 10. Logs only. |
| ESLint | Main push, PR, merge group; Ubuntu, 30 minutes. GitHub code-scanning SARIF upload uses repository token permissions. Local workflow change adds recovery pushes. |
| Test | Push, PR, merge group; Ubuntu, 30-minute lint and 45-minute test, native canvas, ephemeral PostgreSQL 17 with dedicated CI credentials. Logs only. |
| Boot Guard | Push, PR, merge group; Ubuntu, 30-minute lockfile and 45-minute boot job, native canvas, ephemeral PostgreSQL 17 and Redis 7, synthetic JWT secret and service credentials. Boot failure log only at takeover. Local change runs the HTTP gate independently after a successful build and uploads real generated OpenAPI on recovery drift while keeping the drift gate red. |
| Designer Browser | Main push and PR with paths, merge group; Ubuntu 24.04, 35–45-minute jobs, Chromium and mocked APIs. One-day frontend-only build plus browser failure artifacts. Local change adds recovery pushes and retains the path filter. |
| Designer Video | Path-filtered push and PR, merge group; Ubuntu 24.04, 30-minute jobs, Chromium and FFmpeg, mocked browser APIs and real local rendering. Failure artifacts. |

The six workflows have no manual dispatch and need no live provider credentials. Normal recovery pushes do not match application or SDK publication tags. Container release, Chrome Web Store publication and live provider runs are outside the verification path. Hosted results after the owner approved pushing to `origin/recovery/wave-1` are recorded in Section 7.

### Preview decision and Release 00 verdict

- Takeover host had **60.5 GiB free on C:** and **49.1 GiB on D:**, **7.68 GiB usable RAM**, with **1.54–2.63 GiB available** in read-only samples. Port **4007** had no listener. The earlier resource record in the startup document describes a different snapshot.
- Route A uses the existing exact-candidate Docker Compose after successful Boot Guard and runtime authorization. The runbook now overrides the entrypoint for the one-shot migration, checks upload permissions and names both backend health endpoints. The current host's available RAM is below the full preview service caps. Prefer an independently verified prebuilt candidate on a host with measured headroom over building the image on this workstation.
- Route B has no verified matching local backend/frontend pair. Existing Windows output is from the older main checkout. The remote Build stores no paired executable, and the Designer artifact is frontend-only, Linux-built with mocked test configuration, and expires after a day. Reuse would require verified matching dependencies, compatible builds and isolated services.
- Route C uses the same Compose on an owner-authorized adequately sized remote host if local constraints persist. The observed runs have no usable application image artifact. Candidate image digest, registry access, download/storage size and cost must be recorded before selecting a prebuilt image or remote host. The upstream release image does not identify this candidate.
- At takeover, Release 00 was on hold pending OpenAPI, HTTP boot, candidate image and product browser acceptance. See Section 7 for the subsequent results. Key-free preview scope does not require live AI, Meta or external collection.

## 7. Wave 1.2 hosted convergence after owner approval

The branch was pushed with fast-forwards only. Remote `main` and `internal/pilot` stayed at the Grand Review baseline. The linked worktree kept the seven edits in the original worktree intact.

### Contract and boot

- The first pushed recovery descendant, `1430546724e7704ef4d66dda5ee8b0f39c3cba19`, passed the independent HTTP boot step even though the OpenAPI gate still reported drift. The live backend returned 401 for the unauthenticated route and all six large media bodies and returned 200 on the Inngest development route. The workflow generated a replacement using the real NestJS generator on isolated services. [Boot job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48516218507/job/149046864605) · [Generated artifact](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48516218507/artifacts/16390550721)
- The downloaded archive matched GitHub's SHA-256 `39e01dec9cf08774965776bb10349e8bced6a1431032627770c129531a6a4724`. The generated document added 38 paths and 21 schemas, extended `CreatePostDto`, and kept every existing path and the existing security scheme definitions. Its exact bytes were committed in `5b1311e4458b63be8fa98f2aa2cda93ac5c75288`. That OpenAPI-only commit passed [Boot Guard](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48516949056/job/149049402036), [Build](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48516949094/job/149049401964), and [standalone ESLint and SARIF](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48516949036/job/149049401622). The generator reported `No OpenAPI drift`. The same run reapplied migrations successfully on a fresh PostgreSQL database.

### Designer browser remediation

- On `14305467`, Designer Video passed. Designer Browser built the production frontend and passed Export and Brand Studio, then reported 44 passed and 3 failed in editing. Grand Review's Designer Browser never reached editing because the frontend build failed, so it supplies no run-time baseline for those three cases. [Designer Video](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48516218398) · [Editing job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48516218477/job/149049082117) · [Failure traces and screenshots](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48516218477/artifacts/16389503114)
- Trace and screenshot review showed that the workspace overlay intercepted the cross-format paste target and covered the end of the mixed-media selection drag. Commit `11b31f28` closes the panel before the gestures, waits for fit-to-screen and uses canvas-scoped grouping. The text preset test lost hover after the fill scrolled the editor. Commit `2e5e7d9e` renames with keyboard input and non-scrolling focus while the pointer stays over the preview. Existing save, reload, Undo and export assertions are preserved. The changes since `5b1311e4` are confined to the Designer editing spec.
- The first Designer rerun at `2e5e7d9e9872fe82d7e99256f8507201d0afb89c` passed both canvas gesture cases. The text preset still lost hover and the Dutch mobile Layers menu detached during the pointer click after reload. The three other Designer Browser jobs and Designer Video passed. [Editing job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48519004837/job/149058013562) · [Failure traces](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48519004837/artifacts/16392610496)
- Commit `939b0a0f` re-enters the text preview after the rename and verifies it is hovered during the save. Commit `05e00f52` waits for the mobile Inspector control after reload and activates the localized Layers menu item via the keyboard. The exact candidate for the final hosted rerun is `05e00f52cfa7008c8be1ca061252488fb280fbaf`. All changes since the OpenAPI-only commit are confined to the editing spec.
- Seven offline Python collector tests passed on both `2e5e7d9e` and `05e00f52`, including both fail-closed modes.

### Candidate CI on `05e00f52cfa7008c8be1ca061252488fb280fbaf`

| Workflow | Exact run evidence |
|---|---|
| [Build](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269847) | Production frontend and backend build passed. [build job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269847/job/149064321269) |
| [ESLint](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269873) | Standalone scanner and SARIF upload passed. [eslint job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269873/job/149064321686) |
| [Boot Guard](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269724) | Frozen lockfile, migrations, generated OpenAPI comparison and backend HTTP checks passed. [lockfile job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269724/job/149064320026) · [backend boot job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269724/job/149064320838) |
| [Designer Browser](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269854) | Production frontend bundle, 6 export tests, 6 Brand Studio tests and all 47 editing/sharing tests passed. [frontend job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269854/job/149064320669) · [export job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269854/job/149066396439) · [Brand Studio job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269854/job/149066396365) · [editing job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269854/job/149066396455) |
| [Designer Video](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269771) | 24 Chromium tests and 12 real Chromium/FFmpeg renders passed. [browser job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269771/job/149064321734) · [render job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269771/job/149064321340) |
| [Test](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269815) | Root lint, full eight-workspace Linux regression, all six coverage gates, 15 PostgreSQL integration cases, 50 committed migrations, migration drift, destructive schema guard and generated descriptor verification passed. [lint job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269815/job/149064321873) · [test job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48521269815/job/149064321296) |

The final Linux unit totals match the eight rows in Section 6. The run passed 17,881 tests, with the configured 22 skips. The local-storage and Designer canvas specs each passed 18 cases. NestJS libraries passed 8,497 cases with 12 configured skips. The PostgreSQL check reported zero drift and the destructive guard found zero destructive statements.

### Resource and deployment check

- The read-only follow-up found port 4007 available, 60.48 GiB free on C:, 49.10 GiB on D:, and 0.78–1.81 GiB host RAM available in measured samples. The already-running Docker Desktop Linux engine reported 3.67 GiB assigned and had local PostgreSQL 17 Alpine (439 MB) and Redis 7 Alpine (58.5 MB) images. It had no exact candidate app image or resources labeled for the preview project. The inventory did not change Docker state.
- Local `docker compose config` validation with synthetic inputs confirmed the `2e5e7d9e` app tag and `pull_policy: never`, the single `127.0.0.1:4007` port binding, unexposed PostgreSQL and Redis, isolated database and upload volumes, and disabled AI and Inngest flags. Compose is unchanged at `05e00f52`. It did not run the image or migrations.
- Designer Browser's frontend artifact at `14305467` is 76,084,798 bytes, scoped to production-build tests and retained for one day. The Build workflow has no application artifact. Use the existing preview Compose with a verified candidate image and a host with adequate memory. Record the image's revision label, digest, transfer size and access, and run the migration/boot/browser checks with preview-only data.
- **Release 00 HOLD — remote Linux CI converged on `05e00f52`.** The next gate is building or acquiring the exact application image, then verifying the Compose entrypoint, image-side migration command, readiness and end-to-end product checklist under separate runtime authorization. The browser workflows above use mocked product dependencies and establish Designer behavior. There is no running product URL, login evidence or product preview screenshot at this stage. Existing-data upgrades and live external providers remain unverified.
