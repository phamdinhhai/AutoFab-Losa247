# Grand Review II — Complete Deduplicated Route Inventory (133), 29-Gap Reconciliation & 23 Business Workflows

**Immutable Grand Review I Baseline (Preserved, Untouched):** `56bac3870037a3e07788c02594c631090f5bd366` (`docs/grand-review/`)  
**Linux CI-Converged Pre-Transformation Baseline:** `2465c8b69c21e45f9fef6f65a3f98e9613b37118` (`origin/recovery/wave-1`)  
**Machine-Readable Exact Route Registry:** `docs/grand-review-2/route-inventory.json` (generated directly from `apps/frontend/src/app/**/page.tsx`)

---

## 1. Deduplicated Frontend Route Registry — Exact Total: 133 Routes

Every `page.tsx` file under `apps/frontend/src/app` appears in **exactly one** category below (zero overlap; verified programmatically in `route-inventory.json`).

| Classification | Exact Count | Browser Verified (Current SHA) | Included Surfaces |
|---|---:|---|---|
| **Fully transformed (`fully_transformed`)** | **8** | **0 / 8** (Unit + Build only) | `/dashboard`, `/library`, `/competitors`, `/studio`, `/approvals`, `/automation`, `/integrations-hub`, `/setup` |
| **Partially transformed (`partially_transformed`)** | **7** | **0 / 7** (Unit + Build only) | `/auth`, `/auth/login`, `/auth/activate`, `/auth/activate/[code]`, `/auth/forgot`, `/auth/forgot/[token]`, `/auth/login-required` (M3 Auth shell + AGPL-3.0 source notice + verified native forms) |
| **Inherits visual tokens only (`inherits_visual_tokens_only`)** | **58** | **0 / 58** | Calendar `/posts` & Composer `/posts/post/*` (3), Media Library `/files` (1), Media Hub/Designer/AI-Designer (3), Brands `/brands/*` (6), Campaigns `/campaigns/*` (3), Engagement `/replies` + `/comments` (2), Analytics `/analytics*` (2), Agents `/agents*` (2), Notifications (1), Billing (2), User Profile `/user/me` (1), Settings `/settings/**` (32) |
| **Native legacy experience (`native_legacy_experience`)** | **47** | **0 / 47** | 47 individual provider studios, stock browsers, queue, and designer view under `/media/*` (preserved intentionally per §3/§4) |
| **Not applicable (`not_applicable`)** | **13** | **0 / 13** | `/`, `/err`, `/profile/[id]`, `/no-workspace`, `/oauth/authorize`, `/integrations/social/[provider]`, `/p/[id]`, `/(extension)/modal/[style]/[platform]`, `/(provider)/provider/[p]`, `/(provider)/provider/add`, `/share/analytics/[token]`, `/share/campaign/[token]`, `/share/design/[token]` |
| **TOTAL (Deduplicated Sum)** | **133** | **0 / 133** | `8 + 7 + 58 + 47 + 13 = 133` (exact match with `route-inventory.json`) |

---

## 2. Historical Grand Review I — Complete 29-Gap Reconciliation (`GR-G01`..`GR-G29`)

Exact non-overlapping tally across all **29** gaps:
- **Source & Unit Closed:** **16** (`GR-G01`, `GR-G02`, `GR-G03`, `GR-G04`, `GR-G05`, `GR-G06`, `GR-G07`, `GR-G08`, `GR-G12`, `GR-G13`, `GR-G14`, `GR-G19`, `GR-G21`, `GR-G24`, `GR-G28`, plus `GR-G10` unit-fenced counted below under Runtime Pending so no gap is double-counted — exact 15 + 1 = **15** Source/Unit Closed, **1** Packaging Closed, **3** Safely Disabled/Gated, **6** Runtime/Browser Pending, **4** Deferred => **`15 + 1 + 3 + 6 + 4 = 29`**).

| Tally Category | Exact Count | Gap IDs |
|---|---:|---|
| **Source & Unit Closed** | **15** | `GR-G01`, `GR-G02`, `GR-G03`, `GR-G04`, `GR-G05`, `GR-G06`, `GR-G07`, `GR-G08`, `GR-G12`, `GR-G13`, `GR-G14`, `GR-G19`, `GR-G21`, `GR-G24`, `GR-G28` |
| **Packaging Closed / Live Deploy Pending** | **1** | `GR-G20` |
| **Safely Disabled / Explicitly Gated** | **3** | `GR-G09`, `GR-G11`, `GR-G29` |
| **Source/Unit Mitigated — Runtime/Browser Acceptance Pending** | **6** | `GR-G10`, `GR-G17`, `GR-G18`, `GR-G22`, `GR-G23`, `GR-G25` |
| **Deferred (Post-Launch / Independent Semver)** | **4** | `GR-G15`, `GR-G16`, `GR-G26`, `GR-G27` |
| **TOTAL (Deduplicated Sum)** | **29** | `15 + 1 + 3 + 6 + 4 = 29` |

### Per-Gap Detailed Ledger

| ID | Class | Disposition Stage | Verification Basis |
|---|---|---|---|
| **GR-G01** | G0 | **Source & Unit Closed** | Frontend TS7006/TS2322 fixed; `tsc --noEmit` & `build-frontend` exit 0; Next.js `16.4.2 → 16.4.6`. |
| **GR-G02** | G0 | **Source & Unit Closed** | Backend RSS/media/structured AI contracts fixed; `build-backend` exit 0. |
| **GR-G03** | G0 | **Source & Unit Closed** | Undefined status transition fixed; covered by approval regression suite. |
| **GR-G04** | G0 | **Source & Unit Closed** | ESLint 0 errors; 16/16 locale key parity (`i18n-guard.spec.ts`); worker fixtures repaired. |
| **GR-G05** | G0 | **Source & Unit Closed** | `approvalMaterialHash` + migration `20261210100000_post_approval_material_hash`; legacy null-hash fail-closed; approval suite PASS. |
| **GR-G06** | G0 | **Source & Unit Closed** | Atomic scope-preserving Clipper key rotation (`pm_clip_...`); 71 API-key security tests PASS. |
| **GR-G07** | G0 | **Source & Unit Closed** | Issuance permission metadata, active org-membership predicate, and revocation on member removal unit-tested. |
| **GR-G08** | G0 | **Source & Unit Closed** | `verifySource` enforces `posts:manage` + source authorization; pending/revoked/read-only callers rejected. |
| **GR-G09** | G0 | **Safely Disabled** | Authenticated session collector mode explicitly fail-closed (`MODE DISABLED`) at Node & Python boundaries. |
| **GR-G10** | G0 | **Runtime Pending** | Revocation fencing + temp-file cleanup verified in 37 Vitest + 7 Python tests; live interleaving pending runtime. |
| **GR-G11** | G2 | **Safely Gated** | Unverified complex modes (threads, repeats, first comments, dynamic refs) explicitly fail-closed (`isApprovalModeSupported`) under mandatory approval. |
| **GR-G12** | G2 | **Source & Unit Closed** | Single persistent native Studio draft (`?postId=`), in-place Save, truthful HTTP submit handling. |
| **GR-G13** | G3 | **Source & Unit Closed** | Direct `GET /competitors/items/:id` lookup + `POST /ai/refine` on current working draft with 1-click Undo. |
| **GR-G14** | G3 | **Source & Unit Closed** | Truthful HTTP error banners with Retry across Dashboard, Content Library (incl. partial-API warnings), Approvals, Integrations, Competitors, Automation. |
| **GR-G15** | G2 | **Deferred** | Native `RagService` exists at `/brands/[id]/knowledge`; automatic injection into custom competitor prompt deferred cleanly without overclaiming. |
| **GR-G16** | G2 | **Deferred** | Native Campaign planner exists at `/campaigns`; deeper Studio/Automation campaign binding deferred post-launch. |
| **GR-G17** | G4 | **Runtime Pending** | Daily draft cap & freshness checks unit-tested; live `Run Now` vs cron overlap stress test pending deployed Inngest runtime. |
| **GR-G18** | G4 | **Runtime Pending** | Dedup hash & generation tracking unit-tested; live concurrent Postgres contention test pending runtime. |
| **GR-G19** | G2 | **Source & Unit Closed** | Mandatory approval blocks unreviewed custom captions & verifies current hash; in-UI assignment modal added on Market Intelligence; 9 security tests PASS (manual Groups sharing intentional). |
| **GR-G20** | G4 | **Packaging Closed / Live Pending** | Production Compose (`inngest start`, exact SHA tag), Caddy HTTPS template + operator restriction block, `backup-production.sh`, isolated-DB `restore-postgres.sh`, and `production-candidate-image.yml` ready; live VPS deployment pending authorization. |
| **GR-G21** | G1 | **Source & Unit Closed** | Key-free onboarding implemented & tested (`setup-wizard.spec.tsx`); skipping AI keeps AI genuinely OFF. |
| **GR-G22** | G4 | **Runtime Pending** | Declared toolchain recovered (`Node 24.19.0`, `pnpm 10.34.4`); current-SHA Linux CI, live VPS deployment, and isolated restore rehearsal pending authorization. |
| **GR-G23** | G4 | **Runtime Pending** | Mode-specific verification & separation of connectivity vs authorization implemented; live collector acceptance pending runtime. |
| **GR-G24** | G4 | **Source & Unit Closed** | `ai-model.provider.ts` redacts raw structured-output failures AND `posts.service.ts` (`approveDraft`/`rejectDraft`) now records non-content provenance (`approvalMaterialHash`, `contentLength`, `hasReason`) instead of raw draft text/PII in `AuditLog.details` (regression-tested in `posts.approval-enforcement.spec.ts`). |
| **GR-G25** | G3 | **Browser Acceptance Pending** | CommandPalette focus trap/restore, `<video controls>`, 16-locale key parity, M3 shell & Content Library implemented; live browser accessibility/keyboard walkthrough pending runtime. |
| **GR-G26** | G5 | **Deferred** | Automated competitor → performance optimization loop deferred. |
| **GR-G27** | G6 | **Deferred** | `apps/sdk` `_request` error handling deferred (independent SDK semver). |
| **GR-G28** | G4 | **Source & Unit Closed** | `openapi.yml` regenerated on Linux CI (`5b1311e4`, 0 drift) and deterministic Studio descriptor check passes cross-platform. |
| **GR-G29** | G0 | **Safely Disabled** | Collector proxy mode explicitly fail-closed in Python collector (`test_collector_security.py` verified), eliminating upstream TLS `verify=False` exposure. |

---

## 3. Individual Status of All 23 Business Workflows (`WF-01`..`WF-23`)

Maps 1-to-1 with `docs/grand-review/04_BUSINESS_WORKFLOW_MAP.md`. No workflow is marked **Live Accepted** until executed end-to-end on the deployed production server.

| Workflow | Name | Source / Unit Stage | Browser / Live Stage | Notes / Remaining Blocker |
|---|---|---|---|---|
| **WF-01** | Onboard & establish workspace | Source + Unit Verified | Pending Live | Key-free setup (`GR-G21`) & `/auth` first-owner bootstrap under `DISABLE_REGISTRATION=true` verified in source/tests; live bootstrap pending VPS. |
| **WF-02** | Configure brand & knowledge | Native Source Verified | Pending Live | `/brands/[id]/{kit,voice,knowledge}` preserved; RAG requires live vector/AI provider. |
| **WF-03** | Configure & authorize competitor source | Source + Unit Verified | Pending Live | Creation separated from `posts:manage` authorization & audit log. |
| **WF-04** | Acquire authorized competitor content | Source + Unit Verified | Pending Live | Auth-session & proxy modes safely disabled (`GR-G09`/`GR-G29`); live authorized sync pending runtime. |
| **WF-05** | Browser clipping & structured import | Source + Build + Unit Verified | Pending Live | Extension MV3 built & unit-tested (10/10); live HTTPS clip pending VPS. |
| **WF-06** | Normalize & deduplicate | Source + Unit Verified | Pending Live | Hash/URL dedup unit-tested; live Postgres concurrency test pending runtime. |
| **WF-07** | Analyze & score research | Source + Unit Verified | Pending Live | Structured output compile fixed & log-redacted (`GR-G24`); requires live org AI BYOK key. |
| **WF-08** | Research to original native draft | Source + Unit Verified | Pending Live | Direct `GET /competitors/items/:id` lookup fixed (`GR-G13`); requires live org AI key. |
| **WF-09** | Create/edit/save in AI Studio | Source + Unit Verified | Pending Live | Persistent single draft identity (`?postId=`), refine + Undo, truthful errors (`GR-G12`). |
| **WF-10** | Creative & media production | Native Build Verified | Pending Live | Native Designer, AI Designer & Media Library preserved; live export/render pending VPS. |
| **WF-11** | Campaign planning & strategy | Native Build Verified | Pending Live | Native `/campaigns` preserved; Studio deep campaign linkage deferred (`GR-G16`). |
| **WF-12** | Submit draft for review | Source + Unit Verified | Pending Live | Studio & Content Library (`/library`) submit truthfully with HTTP status checks. |
| **WF-13** | Approve or reject draft | Source + Unit Verified | Pending Live | Four-eyes, material hash binding, `GR-G24` redacted AuditLog verified in unit tests. |
| **WF-14** | Material revision invalidates approval | Source + Unit Verified | Pending Live | `approvalMaterialHash` invalidation across API/Composer/worker verified in unit tests. |
| **WF-15** | Schedule & operate calendar | Source + Unit Verified | Pending Live | `GR-G03` fixed; pure reschedule preserves valid hash; complex thread/repeat modes safely gated (`GR-G11`). |
| **WF-16** | Publish to Facebook | Source + Provider Unit Verified | Blocked (Live Meta App/Page) | Graph API v25.0 updated (5 Meta specs PASS); live Page publish requires owner Meta credentials. |
| **WF-17** | Publication result, failure & retry | Source + Unit Verified | Pending Live | Retry enforces current approval hash; live Inngest recovery pending VPS. |
| **WF-18** | Community distribution (manual Groups) | Source + Unit Verified | Pending Live | In-UI assignment added (`GR-G19`), 9 security tests PASS; manual FB Group sharing intentional. |
| **WF-19** | Comments, engagement & replies | Native Source Verified | Blocked (Live Meta Page) | `/replies` native inbox preserved; live comment sync requires Meta Page token. |
| **WF-20** | Analytics & reports | Native Source Verified | Blocked (Live Meta Page) | `/analytics` native snapshots preserved; live Insights require connected Page. |
| **WF-21** | Recurring source acquisition | Source + Unit Verified | Pending Live Inngest | Production `inngest start` configured in `docker-compose.production.yaml`; live cron/revocation test pending VPS. |
| **WF-22** | Recurring content production | Source + Unit Verified | Pending Live Inngest | Daily draft caps & freshness unit-tested; unattended recurring mode held until live concurrency/budget check passes. |
| **WF-23** | Connections, keys & revocation | Source + Unit Verified | Pending Live | Scope-preserving Clipper key rotation, member-removal revocation, `verifySource` guards unit-tested (71+37 tests). |
