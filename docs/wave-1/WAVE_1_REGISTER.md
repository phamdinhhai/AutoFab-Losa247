# Losa247 Studio — Wave 1 Remediation & Evidence Register

> **Directive:** Post-Grand-Review Execution Directive (Wave 1 — Foundation Recovery and Safety Closure)  
> **Upstream Foundation:** `https://github.com/postmill-ai/postmill-app` (pinned `21505377e1fdb4560b26856d86c9ab19465953c4`, AGPL-3.0 preserved)  
> **Internal Repository (`origin`):** `https://github.com/phamdinhhai/AutoFab-Losa247.git`  
> **Immutable Grand Review Baseline:** `56bac3870037a3e07788c02594c631090f5bd366` (`docs/grand-review/` preserved verbatim)  
> **Grand Review Provenance Commit:** `67e857e6` (`docs: preserve Grand Review evidence before Wave 1 recovery`, fingerprinted in `docs/wave-1/grand-review-provenance.json`)  
> **Working Branch:** `recovery/wave-1`  
> **Declared Toolchain Used:** Node `24.19.0`, pnpm `10.34.4` (portable official distributions recorded in `docs/wave-1/evidence/toolchain.json`; frozen-lockfile install in `docs/wave-1/evidence/install.log`)  
> **Runtime Pause Status:** **ACTIVE** — Docker was NOT started, images were NOT pulled, databases were NOT modified, and no external collection/publication or paid AI calls were executed.

---

## Status Taxonomy

- **FIXED IN SOURCE**: Code/config fix implemented on `recovery/wave-1`.
- **BUILD VERIFIED**: Compiled cleanly with declared Node 24.19.0 / pnpm 10.34.4.
- **TEST VERIFIED**: Automated unit/regression/security tests executed and passing on this candidate.
- **RUNTIME VERIFIED**: Executed against live PostgreSQL, Redis, backend, frontend, and browser runtime.
- **MODE DISABLED**: Explicitly fail-closed / disabled at application & collector boundaries pending safety/runtime acceptance.
- **BLOCKED**: Blocked on owner-controlled dependency (Docker runtime pause, external credentials, or explicit policy/upgrade decision).
- **NOT YET ACCEPTED**: Scheduled for Wave 2+ or awaits live runtime/browser acceptance.

---

## 1. Workstream Ownership & Execution Summary

| Lane | Scope | Key Changed Files | Status |
|---|---|---|---|
| **Lane A — Build Recovery** | GR-G01, GR-G02, compile failures from GR-G03/GR-G04 | `top.menu.tsx`, `approvals.component.tsx`, `use-competitors.ts`, `workspace.pulse.tsx`, `rss-feed.adapter.ts`, `ai-model.provider.ts`, `competitors.dto.ts`, `competitors.service.ts`, `run-wave1-check.mjs` | **BUILD VERIFIED** (backend, extension, frontend `tsc --noEmit` exit 0; Next.js `build` compiles all 135 routes with 0 TS errors then exits 1 on Next.js 16.4.2 `SecurityFatalError` advisory — see §4) |
| **Lane B — Quality Recovery** | GR-G04, GR-G28 (code/locales/tests) | `command-palette.tsx` + `.spec.tsx`, `layout.component.tsx`, `apps/frontend/vitest.config.ts`, `apps/backend/vitest.config.ts`, `competitors.controller.spec.ts`, 14 locale JSON files (`ar, de, es, fr, id, it, ja, ko, nl, pl, pt, ru, tr, zh`), updated approval/worker specs | **TEST VERIFIED** (ESLint 0 errors; 46/46 Vitest files / 538/538 tests PASS; 15/15 locales parity PASS; `openapi.yml` regeneration remains **BLOCKED** on DB/Redis runtime pause) |
| **Lane C — Approval Integrity** | GR-G03, GR-G05, safety portions of GR-G11, GR-G19 | `approval-material.ts` + `.spec.ts`, migration `20261210100000_post_approval_material_hash`, `schema.prisma`, `posts.repository.ts`, `posts.service.ts`, `post.activity.ts`, `post-publish.ts`, `group-distribution.repository.ts`, `group-distribution.service.ts` + 6 regression specs | **TEST VERIFIED** (material-bound SHA-256 approval hash, edit invalidation, API/worker/group-distribution enforcement verified by 142 tests; live multi-channel/thread/repeat dispatch remains **NOT YET ACCEPTED** until runtime) |
| **Lane D — Credential & API Key Security** | GR-G06, GR-G07 | `api-keys.controller.ts` + `.spec.ts`, `api-keys.repository.ts` + `.spec.ts`, `api-keys.service.ts` + `.spec.ts`, `public.auth.middleware.ts` + `.spec.ts` | **TEST VERIFIED** (scope-preserving rotation, `settings:manage` issuance gate, active membership check on key auth, explicit clipper allowlist verified by 71 tests) |
| **Lane E — Collector Security** | GR-G08, GR-G09, GR-G10, GR-G29, safety portions of GR-G23 | `competitors.controller.ts` + `.spec.ts`, `acquisition-adapter.interface.ts`, `facebook-gql-collector.adapter.ts` + `.spec.ts`, `competitors.repository.ts` + `.security.spec.ts`, `competitors.service.ts` + `.security.spec.ts`, `tools/fb-collector/collector.py`, `tools/fb-collector/test_collector_security.py`, `tools/fb-collector/README.md` | **TEST VERIFIED / MODE DISABLED** (`posts:manage` + authorization gate on `verifySource`; org/credential-revision/operation state isolation; revocation fencing; observable purge errors; authenticated & proxy modes **MODE DISABLED** at Node & Python boundaries — verified by 37 Vitest + 7 Python tests) |
| **Lane F — Release Engineering** | GR-G20, GR-G22 (preparation) | `docker/docker-compose.preview.yaml`, `docs/wave-1/STARTUP_ACCEPTANCE.md`, `tools/verification/run-wave1-check.mjs`, `.gitignore` | **FIXED IN SOURCE / RUNTIME BLOCKED** (exact-candidate loopback-only preview profile & additive migration checklist prepared; execution held by Docker pause) |

---

## 2. Gap-by-Gap Remediation Register (Linked to Grand Review IDs)

| Gap ID | Class | Wave | Current Status | Concrete Remediation & Evidence |
|---|---|---|---|---|
| **GR-G01** | G0 | Wave 1 | **BUILD VERIFIED** *(Next.js advisory noted)* | Fixed `WorkspaceNavGroup` typing in `top.menu.tsx`, TS7006 implicit-`any` callbacks in `approvals.component.tsx`, `use-competitors.ts`, `workspace.pulse.tsx`. `tsc --noEmit` exits 0; `next build` compiles & statically generates all 135 routes with 0 TS errors (final exit 1 strictly due to Next.js 16.4.2 `SecurityFatalError` upgrade advisory). |
| **GR-G02** | G0 | Wave 1 | **BUILD VERIFIED / TEST VERIFIED** | Fixed RSS `Item` typing (`rss-feed.adapter.ts`), typed structured `generateObject` output (`ai-model.provider.ts`, 94 tests PASS), removed duplicate `CreateClipperKeyDto` (`competitors.dto.ts`), fixed `CreationMethod` (`'WEB' \| 'AUTOPOST'`) in `competitors.service.ts`. `build-backend` PASS (exit 0); `build-extension` PASS (exit 0). |
| **GR-G03** | G0 | Wave 1 | **TEST VERIFIED** | Fixed undefined status transition variable in `posts.service.ts` and verified promote/approve/schedule transitions across `posts.service.spec.ts` (61), `posts.approval-enforcement.spec.ts` (10), `post-publish.spec.ts` (19). |
| **GR-G04** | G0 | Wave 1 | **TEST VERIFIED** | Fixed React hook effect in `command-palette.tsx` (fresh mount session + `command-palette.spec.tsx`); restored `<StreakComponent />` in `layout.component.tsx`; synced all 14 non-en/vi locales to full key parity (`i18n-guard.spec.ts` 5/5 PASS across 15 locales; semantic native-speaker QA remains **NOT YET ACCEPTED**); updated approval worker fixtures; ESLint `apps libraries tools` **0 errors** (exit 0). |
| **GR-G05** | G0 | Wave 1 | **TEST VERIFIED** | Added canonical material hash (`approval-material.ts`, 18 tests) + additive nullable column `Post.approvalMaterialHash` (`20261210100000_post_approval_material_hash`, schema guard exit 0). Material edits invalidate prior approval; API & Inngest workers re-verify hash before dispatch (`posts.repository.spec.ts` 24, `post.activity.spec.ts` 20, `post-publish.spec.ts` 19). |
| **GR-G06** | G0 | Wave 1 | **TEST VERIFIED** | Fixed `ApiKeysService.rotate` to preserve original key scopes atomically instead of resetting to full API scope (`api-keys.service.spec.ts` 29, `api-keys.repository.spec.ts` 8). |
| **GR-G07** | G0 | Wave 1 | **TEST VERIFIED** | Added `@RequirePermission('settings', 'manage')` on API key issuance/rotation/revocation (`api-keys.controller.ts` + `.spec.ts` 2), added active-membership check on key authentication so removed/disabled members are rejected immediately, and enforced explicit method/path allowlist on scoped clipper keys (`public.auth.middleware.spec.ts` 32). |
| **GR-G08** | G0 | Wave 1 | **TEST VERIFIED** | Hardened `verifySource` to require `posts:manage` (`competitors.controller.ts` + `.spec.ts` 2) and explicit source authorization before invoking external collector verification (`competitors.security.spec.ts` 10). |
| **GR-G09** | G0 | Wave 1 | **TEST VERIFIED / MODE DISABLED** | Keyed collector state paths by `org + credential_revision + operation_id` (`collector.py`, `test_collector_security.py` 7/7 PASS). Authenticated session mode remains **MODE DISABLED** at both Node and Python boundaries until live controlled acceptance. |
| **GR-G10** | G0 | Wave 1 | **TEST VERIFIED** | Added revocation fencing before persisting collected results (`competitors.repository.security.spec.ts` 4, `competitors.security.spec.ts` 10), unified CLI/sidecar purge mode, and made purge failures explicitly observable (`test_collector_security.py`). |
| **GR-G11** | G2 | Wave 1 (safety) / Wave 4 | **TEST VERIFIED (safety) / NOT YET ACCEPTED (live)** | Worker-side fresh approval + material-hash check enforced in `post.activity.ts` and `post-publish.ts`. Live multi-channel, thread/delayed-reply, and recurring publication execution remain **NOT YET ACCEPTED** pending Wave 4 runtime verification. |
| **GR-G19** | G2 | Wave 1 (safety) / Wave 4 | **TEST VERIFIED (safety) / NOT YET ACCEPTED (live)** | Enforced material approval validation on Group Distribution captions (`group-distribution.service.ts` + `.spec.ts` 4). Full human-assisted manual distribution UI/flow remains staged for Wave 4. Automatic Facebook Group posting is **NOT IMPLEMENTED / OUT OF SCOPE**. |
| **GR-G20** | G4 | Wave 1 (prep) / Wave 2 | **FIXED IN SOURCE / RUNTIME BLOCKED** | Added exact-candidate `docker/docker-compose.preview.yaml` (no upstream `latest`, loopback `127.0.0.1:4007`, isolated `losa247-preview` volumes, explicit CPU/RAM caps) and `docs/wave-1/STARTUP_ACCEPTANCE.md`. Actual container build/boot awaits owner Docker authorization. |
| **GR-G22** | G4 | Wave 1 (toolchain) / Wave 2+ | **TEST VERIFIED (local) / RUNTIME BLOCKED** | Recovered declared Node 24.19.0 / pnpm 10.34.4 toolchain and executed all 8 Vitest workspace suites (538/538 PASS) + Python security tests (7/7 PASS). Live DB migration, runtime boot, backup/restore, and browser E2E remain **BLOCKED** on Docker pause. |
| **GR-G23** | G4 | Wave 1 (safety) / Wave 4 | **TEST VERIFIED / MODE DISABLED** | Separated connectivity from authorization, ensured anonymous success never reports authenticated identity, and disabled authenticated session mode pending controlled verification (`facebook-gql-collector.adapter.spec.ts` 6, `test_collector_security.py` 7). |
| **GR-G28** | G4 | Wave 1 / Wave 2 | **PARTIAL / RUNTIME BLOCKED** | Studio descriptor generator checked: only CRLF-vs-LF difference on untouched `studio-descriptor-fields.generated.ts` on Windows (0 semantic drift). `openapi.yml` regeneration requires `AppModule` boot with PostgreSQL + Redis and remains **BLOCKED** until isolated preview runtime is authorized (per `AGENTS.md`, never hand-edited). |
| **GR-G29** | G0 | Wave 1 | **TEST VERIFIED / MODE DISABLED** | Blocked proxy-configured collector execution in both `facebook-gql-collector.adapter.ts` and `tools/fb-collector/collector.py` before upstream `FacebookContext` initialization (prevents upstream `session.verify=False` TLS downgrade). Verified by `facebook-gql-collector.adapter.spec.ts` and `test_collector_security.py`. |
| **GR-G21** | G1 | Wave 2 | **NOT YET ACCEPTED (Wave 2)** | Key-free preview onboarding (`completeSetup` requiring active AI provider) is scoped to Wave 2 Release 00 preview policy. |
| **GR-G12 – GR-G14, GR-G25** | G2/G3 | Wave 3 | **NOT YET ACCEPTED (Wave 3)** | Single persistent Studio draft identity, direct `itemId` lookup, rewrite-on-current-draft, honest HTTP error feedback, keyboard/a11y polish. |
| **GR-G15, GR-G16** | G2 | Wave 5 | **NOT YET ACCEPTED (Wave 5)** | Native RAG strategist integration and campaign planner continuity. |
| **GR-G17, GR-G18, GR-G24** | G4 | Wave 6 | **NOT YET ACCEPTED (Wave 6)** | Concurrency/atomic caps, durable recovery under overlap, diagnostic log redaction. |
| **GR-G26, GR-G27** | G5/G6 | Wave 7 / Deferred | **NOT YET ACCEPTED (Deferred)** | Performance-informed loop (G5) and SDK `_request` error check (G6, independent semver). |

---

## 3. Executed Build, Lint, Test & Guard Evidence

All checks below were executed on the Wave 1 candidate tree using Node `24.19.0` and pnpm `10.34.4` (no Docker started).

| Check | Result | Exact Metrics / Notes | Evidence File |
|---|---|---|---|
| **Backend Build** | **PASS (exit 0)** | 0 TS errors (3m40s) | `docs/wave-1/evidence/build-backend-2026-12-10T02-58-01-757Z.log` |
| **Extension Build** | **PASS (exit 0)** | `dist/background.js`, `dist/popup.js` | `docs/wave-1/evidence/build-extension-2026-12-10T02-59-06-858Z.log` |
| **Frontend Typecheck (`tsc --noEmit`)** | **PASS (exit 0)** | 0 TS errors | Executed directly via Node 24 / pnpm 10 |
| **Frontend Build (`next build`)** | **COMPILE PASS / ADVISORY EXIT 1** | Turbopack compiled, TS 0 errors, all **135 routes** statically generated; final exit `1` strictly due to Next.js `16.4.2` `SecurityFatalError` nudge (`next upgrade --agent=security`) | `docs/wave-1/evidence/build-frontend-2026-12-10T03-08-28-780Z.log` |
| **ESLint (`apps libraries tools`)** | **PASS (exit 0)** | **0 errors**, 269 pre-existing warnings (`--report-unused-disable-directives`; excluded unrelated `.claude/worktrees/`) | Executed via Node 24 ESLint 9 |
| **Vitest — `libraries/helpers`** | **PASS (exit 0)** | **10/10 files, 81/81 tests** | `docs/wave-1/evidence/unit-helpers-2026-12-10T03-10-32-037Z.log` |
| **Vitest — `libraries/providers`** | **PASS (exit 0)** | **2/2 files, 21/21 tests** (Meta Graph API `v25.0`) | `docs/wave-1/evidence/unit-providers-2026-12-10T03-07-52-021Z.log` |
| **Vitest — `libraries/nestjs-libraries`** | **PASS (exit 0)** | **15/15 files, 304/304 tests** (includes approval, RBAC/keys, collector security, AI provider, 15-locale i18n guard) | `docs/wave-1/evidence/unit-libraries-2026-12-10T03-07-28-073Z.log` |
| **Vitest — `apps/backend`** | **PASS (exit 0)** | **4/4 files, 55/55 tests** (`public.auth.middleware`, `post-publish`, `api-keys.controller`, `competitors.controller`) | `docs/wave-1/evidence/unit-backend-2026-12-10T03-06-22-176Z.log` |
| **Vitest — `apps/frontend`** | **PASS (exit 0)** | **6/6 files, 30/30 tests** (`layout.component`, `top.menu`, `bottom-tab-bar`, `dashboard.component`, `workspace-sidebar`, `command-palette`) | `docs/wave-1/evidence/unit-frontend-2026-12-10T03-09-14-414Z.log` |
| **Vitest — `apps/commands`** | **PASS (exit 0)** | **5/5 files, 22/22 tests** | `docs/wave-1/evidence/unit-commands-2026-12-10T03-13-08-291Z.log` |
| **Vitest — `apps/sdk`** | **PASS (exit 0)** | **1/1 file, 15/15 tests** | `docs/wave-1/evidence/unit-sdk-2026-12-10T03-13-51-477Z.log` |
| **Vitest — `apps/extension`** | **PASS (exit 0)** | **3/3 files, 10/10 tests** | `docs/wave-1/evidence/unit-extension-2026-12-10T02-59-19-010Z.log` |
| **Python Collector Security Suite** | **PASS (exit 0)** | **7/7 tests** (`unittest discover -s tools/fb-collector`) | `docs/wave-1/evidence/collector-python-tests.log` |
| **Schema Destructive Guard** | **PASS (exit 0)** | **5/5 `202612*` migrations clean** (including new `20261210100000_post_approval_material_hash`) | `docs/wave-1/evidence/schema-destructive-guard.log` |
| **Hosted CI Baseline (`56bac387`)** | **PRESERVED** | 11 push runs (1 success: Code Quality Analysis; 10 failures across ESLint, Build, Test, Boot Guard, Designer Browser, Designer Video); new hosted CI run awaits push/owner authorization | `docs/wave-1/evidence/hosted-baseline.json` |

**Combined Automated Test Totals:** **46/46 Vitest files (538/538 tests) + 7/7 Python security tests = 545/545 PASS (0 failures, 0 skipped assertions).**

---

## 4. Explicitly Disabled Modes, Remaining Blockers & Owner Decisions

1. **Docker Runtime Pause (BLOCKER for Wave 2 / Release 00):** Local container build, `prisma migrate deploy`, `openapi.yml` regeneration, backend/frontend boot verification, and real browser screenshots are ready to execute via `docs/wave-1/STARTUP_ACCEPTANCE.md` and `docker/docker-compose.preview.yaml`, pending explicit owner runtime authorization.
2. **Next.js `16.4.2` Security Advisory (BLOCKER for clean exit-0 `next build`):** `next build` succeeded on Turbopack compilation, TypeScript (0 errors), and all 135 routes, then exited `1` because Next.js 16.4.2 enforces a `SecurityFatalError` advisory (`next upgrade --agent=security`). Not bypassed; escalated to owner for approval before bumping Next.js.
3. **Explicitly Disabled Collector Modes (`MODE DISABLED`):**
   - `FACEBOOK_GQL_COLLECTOR` **authenticated session cookie mode** (GR-G09 / GR-G23).
   - `FACEBOOK_GQL_COLLECTOR` **proxy egress mode** (GR-G29 — upstream `FacebookContext` sets `session.verify=False`).
4. **Deferred / Unaccepted Operational Modes (`NOT YET ACCEPTED`):**
   - Key-free preview onboarding (`GR-G21`, Wave 2).
   - Live Facebook OAuth/publishing, multi-channel/thread/repeat dispatch, manual Group distribution UI acceptance (Wave 4).
   - OpenAPI spec regeneration (`openapi.yml`, requires DB+Redis) and hosted GitHub Actions verification on the new commit.

---

## 5. Release 00 Readiness Verdict

**Verdict: `WAVE 1 SOURCE & TEST RECOVERY COMPLETE — RELEASE 00 READY TO ENTER RUNTIME PREVIEW UPON OWNER AUTHORIZATION`**

- All Wave 1 build errors, ESLint errors, locale-parity failures, approval-integrity bypasses, API-key privilege-escalation/rotation defects, and collector security boundaries are **FIXED IN SOURCE** and **TEST VERIFIED** (545/545 tests PASS, 0 ESLint errors, 0 TypeScript errors).
- **Release 00 is NOT YET OPERATIONAL / NOT RUNTIME VERIFIED** until:
  1. Owner authorizes the bounded preview runtime in `docs/wave-1/STARTUP_ACCEPTANCE.md` (`docker/docker-compose.preview.yaml`, isolated `losa247-preview` volumes, loopback `127.0.0.1:4007`).
  2. Owner decides on the Next.js 16.4.2 security upgrade (`next upgrade --agent=security`).
  3. Wave 2 resolves `GR-G21` (key-free preview onboarding) and executes live browser acceptance + `openapi.yml` regeneration.
