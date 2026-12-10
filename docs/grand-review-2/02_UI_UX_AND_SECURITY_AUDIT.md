# Grand Review II — UI/UX Transformation & System/Security Audit

## 1. Material Design 3 / Google Workspace Transformation Scope

- **Design System Foundation:** Updated `apps/frontend/src/app/colors.scss` to M3 color roles (`#315ED4` primary, `#DCE6FC` primary container, `#F8FAFD` app canvas, `#FFFFFF` surface, `#EEF2F7` surface variant, `#DADCE0` outline, `#202124` on-surface, `#526070` secondary, `#137333` success, `#B06000` warning, `#B3261E` error) with full dark-mode parity.
- **Shared M3 Primitives & Workspace Shells:** `apps/frontend/src/components/ui/m3-primitives.tsx` (`M3FilterChip`, `M3FeedbackBanner`, `M3StatusDot`), `apps/frontend/src/components/ui/workspace-shells.tsx` (`LibraryWorkspaceShell`, `InboxWorkspaceShell`, `OperationsWorkspaceShell`), and M3 `kpi-card.tsx`.
- **Application Shell:** Updated `workspace-sidebar.tsx` and `top.menu.tsx` to a Google Workspace left rail with a tonal `+ Tạo mới` (`+ Create`) CTA button, pill active states, and `/library` (`Content Library`) entry.
- **Priority Workspaces Transformed (9 fully transformed + 7 auth chrome):**
  - `/dashboard` (`WorkspacePulse`): Action Center KPIs + `Cần bạn xử lý` attention list + AI Marketing Assistant launcher.
  - `/library` (`ContentLibraryComponent`): Unified Content Library (`Nội dung | Media | Nghiên cứu`) using `LibraryWorkspaceShell`, search, status filter chips, `Danh sách | Thẻ` switcher, real `GET /posts/approvals` + `GET /posts/list` merge, and 1-click `Mở trong AI Studio` (`/studio?postId=`).
  - `/competitors`: Discovery, Ad Research, Saved, Sources, History, and Community Distribution (including in-UI `Assign Approved Post to Group` closing `GR-G19`).
  - `/studio`: Document-centric Google Docs + Gemini 3-panel Studio with persistent draft identity, `?postId=` reopen, Save vs Submit, `POST /ai/refine` + Undo, and truthful error states.
  - `/approvals`: Gmail-style review inbox with live queue count, revision/channel preview, Edit in Studio link, and strict approval governance.
  - `/automation`: `OperationsWorkspaceShell` with recurring AI draft rules, authorized source auto-sync, execution logs, and truthful SWR error banners + Retry.
  - `/integrations-hub`: Platform-first search & intent-guided connection setup (`Page & Content Management` / `Market Intelligence` / `Performance Analytics` / `AI BYOK` / `Chrome Clipper`).
  - `/setup`: Key-free onboarding (`GR-G21`) with explicit non-AI reassurance notice and `Bỏ qua, thiết lập sau`.
  - `/auth/*` & Chrome Extension (`apps/extension/public/popup.html`, `src/popup.ts`): Harmonized with M3 surface tokens and Losa247 Studio branding while keeping minimal extension permissions (`activeTab`, `scripting`, `storage`, `cookies`, `alarms`).
- **Complete 133-Route Classification:** See `04_ROUTE_INVENTORY_AND_GAP_CLOSURE.md` (explicitly distinguishes 9 fully transformed, 7 partially transformed auth chrome, 61 token-inheriting native routes, 46 legacy media studio wrappers, and 10–14 system/callback routes). Live interactive browser & WCAG 2.2 AA verification awaits deployed runtime.

## 2. System & OWASP ASVS-Aligned Security Audit Summary

| Domain | Status | Evidence & Controls |
|---|---|---|
| **Authentication & Sessions** | **VERIFIED** | HS256 JWT pinning with mandatory `exp`, refresh-token rotation with reuse revocation (`Session` model), CSRF enforced on cookie-authenticated routes. |
| **Authorization & Tenant Isolation** | **VERIFIED** | Global `OrgRbacGuard`, `rbac-coverage.spec.ts` passing across all org-resource controllers (incl. `CompetitorsController`, `GroupDistributionController`, `AiUserController.refineDraft`), org-scoped Prisma queries. |
| **Approval Material Integrity & Audit Redaction (GR-G24)** | **VERIFIED (165 tests)** | SHA-256 `approvalMaterialHash`, four-eyes policy, material edit invalidation, legacy null-hash blocked, worker-side `PostActivity` & `post-publish.ts` verification, Group Distribution cross-org/null-hash/stale-hash/self-approval/caption gates (`group-distribution.service.spec.ts` 9 tests), AND `GR-G24` closed: `ai-model.provider.ts` redacts raw structured output on parse failure and `posts.service.ts` (`approveDraft`/`rejectDraft`) logs non-content provenance (`approvalMaterialHash`, `contentLength`, `hasReason`) instead of raw draft copy/PII into `AuditLog.details`. |
| **API Key Lifecycle** | **VERIFIED (71 tests)** | `settings:manage` issuance/rotation gate, atomic scope-preserving rotation (`pm_clip_...` never escalates), active membership check rejects removed/disabled members immediately, explicit clipper method/path allowlist. |
| **Collector & Transport Safety** | **VERIFIED / MODE DISABLED** | `verifySource` requires `posts:manage` + source authorization; state caches isolated by `org + credential_revision + operation_id`; revocation fencing; observable purge failures; authenticated session & proxy modes fail-closed disabled at Node & Python boundaries (preventing upstream TLS `verify=False`). |
| **AI Governance & Secrets** | **VERIFIED** | Per-org encrypted `AIOrgProviderConfig` (`EncryptionService` AES-GCM), zero env-key fallback, AI genuinely OFF until configured, `safeFetch` SSRF protection on user URLs. |
| **Dependency & Build Security** | **VERIFIED** | `next` upgraded `16.4.2` → `16.4.6` resolving all 7 moderate GHSA advisories; `npm` bulk advisory check returns `{}` for `next@16.4.6`. |
| **AGPL-3.0 Compliance (§13)** | **UI NOTICE ADDED / VERIFY PUBLIC REPO ACCESS** | Upstream `LICENSE` preserved AND clickable `AGPL-3.0 Source` corresponding-source links (`NEXT_PUBLIC_SOURCE_CODE_URL`, defaulting to repository URL) added to both unauthenticated Auth shell (`auth/layout.tsx`) and authenticated workspace sidebar footer (`workspace-sidebar.tsx`). Confirm target repository/tarball is accessible to remote users before granting external customer access. |

## 3. Chrome Extension Permissions Audit (`apps/extension/manifest.json` — §18)

| Permission / Host | Required By | Purpose & Security Boundary |
|---|---|---|
| `activeTab` | Competitor Clipper (`popup.ts`) | Grants temporary, user-initiated read access to the **currently active tab only** when the user clicks the extension icon. Zero background browsing history access. |
| `scripting` | Competitor Clipper (`popup.ts`) | Injects the on-demand DOM text/OpenGraph extraction function strictly into the active tab upon user click. |
| `storage` | Clipper + Native Cookie Sync | Persists non-password Clipper config (`backendUrl`, scoped `pm_clip_...` key, `lang`, last 10 clip summaries) and native Skool refresh handles in `chrome.storage.local`. |
| `cookies` | Inherited Native Postmill `skool.provider.ts` (`background.ts`) | Used **solely** by `background.ts` when an allowlisted origin (`localhost` / `*.postmill.ai`) explicitly requests cookies for registered `CookieProvider` (`skool.com`). Competitor Clipper **never** reads, stores, or transmits Facebook cookies or passwords. |
| `alarms` | Inherited Native Postmill `background.ts` | Schedules 24-hour refresh alarm strictly when a user has registered a Skool `refreshEntry`; cleared automatically when empty. |
| `host_permissions`: `*://*.skool.com/*` | Inherited Native `skool.provider.ts` | Narrowly scoped to Skool only (does NOT request `<all_urls>` or `*://*.facebook.com/*`). |
| `externally_connectable` | Inherited Native `background.ts` | Restricted to `localhost` and `*.postmill.ai` (enforced by `ALLOWED_ORIGIN_PATTERNS` in `background.ts`). |
