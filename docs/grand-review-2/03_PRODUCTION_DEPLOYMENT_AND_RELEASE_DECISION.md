# Grand Review II — Production Deployment Plan & Release Decision

## 1. Release Gate Assessment (G1 – G8)

| Gate | Name | Status | Evidence / Blocker |
|---|---|---|---|
| **G1** | Source & Build Integrity | **PASS (LOCAL) / CURRENT-SHA CI PENDING PUSH** | Pre-M3 baseline `2465c8b6` passed 7/7 Linux CI workflows (`openapi.yml` clean, 17,881 tests). Current M3 candidate on `feat/m3-production-transformation` verified locally (`tsc`, `ESLint`, descriptor check, `i18n-guard` 16/16, `build-backend`, `build-frontend`, `build-extension`). Current-SHA Linux CI & candidate image build await owner push authorization. |
| **G2** | Product Experience | **PARTIAL (SOURCE + UNIT VERIFIED / BROWSER PENDING)** | M3 Design System, shared shells (`LibraryWorkspaceShell`, `InboxWorkspaceShell`, `OperationsWorkspaceShell`), Dashboard, Content Library (`/library`), Market Intelligence, AI Studio, Approvals, Automation, Intent-First Integrations, Onboarding, Auth chrome, Extension refresh implemented. Live browser walkthrough & WCAG audit await deployed runtime. |
| **G3** | Functional Acceptance | **PARTIAL (UNIT VERIFIED / LIVE PENDING)** | All 14 original domains & 29 historical gaps reconciled (`04_ROUTE_INVENTORY_AND_GAP_CLOSURE.md`); live external execution awaits production server + credentials. |
| **G4** | Security & Data Integrity | **PASS (UNIT + NEGATIVE TESTS VERIFIED)** | Zero unresolved release-critical security defects; approval, Group Distribution cross-org/hash/self-approval, API key, RBAC, and Python collector tests PASS; unsafe collector modes fail-closed disabled. |
| **G5** | Quality Assurance | **PARTIAL (LOCAL SUITE PASS / CURRENT-SHA LINUX CI PENDING)** | Full 17,881-test Linux CI passed on pre-M3 ancestor `2465c8b6`; current M3 delta verified locally + `.github/workflows/production-candidate-image.yml`, `eslint.yml`, `designer-browser.yml` wired for `feat/m3-production-transformation`. |
| **G6** | Live Operations | **BLOCKED (OWNER CREDENTIALS)** | Requires authorized org AI API key (OpenAI/Gemini) and Meta App + test Facebook Page credentials. |
| **G7** | Production Infrastructure | **BLOCKED (OWNER VPS & DOMAIN)** | Production assets hardened: `docker/docker-compose.production.yaml` (production `inngest start` v1.12.2 + CSPRNG signing/event keys, internal-only DB/Redis/Inngest, exact SHA image), `docker/Caddyfile.production.example` (HTTPS + HSTS + pre-release operator restriction block), `tools/ops/backup-production.sh` (DB + uploads + manifest), `tools/ops/restore-postgres.sh` (isolated rehearsal DB default `losa247_restore_verify` + SHA-256 + schema verification), `.github/workflows/production-candidate-image.yml` (exact-SHA image + runtime `NEXT_PUBLIC_BACKEND_URL` substitution verified in `Dockerfile`/`entrypoint.sh`). Must deploy exact M3 candidate image, never stale `05e00f52`. Requires authorized Linux VPS (`≥4 vCPU / 8 GB RAM / 40 GB SSD` recommended) and HTTPS domain. |
| **G8** | Customer Access | **BLOCKED (DEPENDS ON G7)** | No live production HTTPS URL yet. Verified first-owner bootstrap: `DISABLE_REGISTRATION=true` permits creating the **very first organization/owner** via `/auth` (`AuthService.canRegister` allows `orgCount === 0` and `/auth/page.tsx` queries `/auth/can-register`), then blocks subsequent public signups (while `/auth/register` redirects to `/auth/login`). |

## 2. Production Deployment & First-Owner Bootstrap Procedure (Linux VPS x86_64)

1. Push `feat/m3-production-transformation` (with owner authorization) so GitHub Actions executes full Linux CI and `.github/workflows/production-candidate-image.yml` builds, migrates, smoke-checks, and publishes `losa247-candidate-<EXACT_M3_SHA>` (`losa247-studio.tar.gz` + `SHA256SUMS`).
2. Provision Ubuntu 24.04 x86_64 VPS (`4 vCPU / 8 GB RAM / 40 GB SSD` recommended) with Docker Engine, Docker Compose plugin, and Caddy v2.
3. Verify `sha256sum -c SHA256SUMS`, then load the exact M3 candidate image (`docker load < losa247-studio.tar.gz`) — do **not** deploy pre-M3 image `05e00f52`.
4. Create restricted `.env.production` (`chmod 600`) with CSPRNG `JWT_SECRET`, URL-safe `POSTGRES_PASSWORD`, `MAIN_URL`/`FRONTEND_URL`/`NEXT_PUBLIC_BACKEND_URL`, `LOSA247_PRODUCTION_IMAGE=losa247-studio:<EXACT_M3_SHA>`, `DISABLE_REGISTRATION=true`, and `DEV_DISABLE_AI=false`.
5. Start PostgreSQL & Redis, apply committed migrations:
   ```bash
   docker compose --env-file .env.production -f docker/docker-compose.production.yaml up -d --wait postgres redis
   docker compose --env-file .env.production -f docker/docker-compose.production.yaml run --rm --no-deps --entrypoint /app/node_modules/.bin/prisma app migrate deploy --schema ./libraries/nestjs-libraries/src/database/prisma/schema.prisma
   ```
6. Start application & Inngest (`up -d --wait app inngest`), verify `http://127.0.0.1:4007/api/health/ready`, configure Caddy HTTPS from `docker/Caddyfile.production.example`.
7. **First-Owner Bootstrap (verified with `DISABLE_REGISTRATION=true`):** Navigate to `https://<your-domain>/auth` to create the initial Owner workspace (`AuthService.canRegister` permits the first org, then automatically locks subsequent public local registrations). Add internal teammates via `/settings/team` invitations.
8. Rehearse full backup & isolated restore (`tools/ops/backup-production.sh` + `tools/ops/restore-postgres.sh <backup.sql.gz>` into isolated DB `losa247_restore_verify` — never overwriting live DB during routine rehearsal), verify AGPL-3.0 §13 corresponding source access, and execute live browser + external provider walkthrough before removing the Caddy operator restriction block.

## 3. Final Release Decision

**Current Verdict:** **`PRODUCTION NO-GO`** *(strictly enforced: current-SHA Linux CI, exact-SHA M3 container image build, live VPS deployment, HTTPS, migrations, restore rehearsal, browser verification, and live AI/Meta verification have not yet been executed).*  
**Immediate Path to `PRODUCTION CONDITIONAL GO`:** Authorize pushing `feat/m3-production-transformation` to run Linux CI + build `losa247-studio:<EXACT_M3_SHA>`, supply authorized Linux VPS + HTTPS domain + `.env.production` secrets (and optional AI/Meta credentials), deploy, and complete the live smoke & browser walkthrough.
