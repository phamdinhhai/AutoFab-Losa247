# Grand Review II — Production Deployment Plan & Release Decision

## 1. Release Gate Assessment (G1 – G8)

| Gate | Name | Status | Evidence / Blocker |
|---|---|---|---|
| **G1** | Source & Build Integrity | **PASS (local) / CI PENDING NEW BRANCH** | `2465c8b6` passed 7/7 Linux CI workflows (`openapi.yml` clean, 17,881 tests). New M3 delta on `feat/m3-production-transformation` verified locally (`tsc`, `ESLint`, targeted Vitest, `build-frontend`). |
| **G2** | Product Experience | **PARTIAL (SOURCE VERIFIED / BROWSER PENDING)** | M3 Design System, Workspace shell, Dashboard, Studio, Approvals, Integrations, Onboarding, Group Assign implemented. Live production browser screenshots & WCAG keyboard walkthrough await deployment. |
| **G3** | Functional Acceptance | **PARTIAL (UNIT VERIFIED / LIVE PENDING)** | All 14 original domains mapped and unit/integration verified; live external execution awaits production server + credentials. |
| **G4** | Security & Data Integrity | **PASS (TEST VERIFIED)** | Zero unresolved release-critical security defects; all approval, API key, RBAC, and collector negative tests PASS; unsafe collector modes fail-closed disabled. |
| **G5** | Quality Assurance | **PASS (LINUX CI ON `2465c8b6`)** | 17,881 unit tests, 15 Postgres integration tests, 50 migrations, 59+24 Designer browser tests, 12 FFmpeg renders PASS on Linux CI. |
| **G6** | Live Operations | **BLOCKED (OWNER CREDENTIALS)** | Requires authorized org AI API key (OpenAI/Gemini) and Meta App + test Facebook Page credentials. |
| **G7** | Production Infrastructure | **BLOCKED (OWNER VPS & DOMAIN)** | Production assets ready (`docker/docker-compose.production.yaml`, `docker/Caddyfile.production.example`, `tools/ops/backup-postgres.sh`), plus prebuilt CI image `losa247-preview-05e00f52...` (1,290 MB). Requires authorized Linux VPS (≥4 vCPU / 8 GB RAM / 40 GB SSD recommended; minimum 2 vCPU / 4 GB RAM + 2 GB swap / 25 GB SSD x86_64) and HTTPS domain. |
| **G8** | Customer Access | **BLOCKED (DEPENDS ON G7)** | No live production HTTPS URL yet; `DISABLE_REGISTRATION=true` default in production compose to prevent unauthorized public signups. |

## 2. Production Deployment Procedure (Linux VPS x86_64)

1. Provision Ubuntu 24.04 x86_64 VPS (`4 vCPU / 8 GB RAM / 40 GB SSD` recommended) with Docker Engine, Docker Compose plugin, and Caddy v2.
2. Load exact verified candidate image (`docker load < losa247-studio.tar.gz`) — either the already smoke-tested CI artifact `losa247-preview-05e00f52cfa7008c8be1ca061252488fb280fbaf` (fastest path for Dec 11) or a newly CI-built image from `feat/m3-production-transformation` after push.
3. Create restricted `.env.production` (`chmod 600`) with CSPRNG `JWT_SECRET`, URL-safe `POSTGRES_PASSWORD`, `MAIN_URL`/`FRONTEND_URL`/`NEXT_PUBLIC_BACKEND_URL`, `LOSA247_PRODUCTION_IMAGE`, and `DEV_DISABLE_AI=false`.
4. Start PostgreSQL & Redis, apply committed migrations:
   ```bash
   docker compose --env-file .env.production -f docker/docker-compose.production.yaml up -d --wait postgres redis
   docker compose --env-file .env.production -f docker/docker-compose.production.yaml run --rm --no-deps --entrypoint /app/node_modules/.bin/prisma app migrate deploy --schema ./libraries/nestjs-libraries/src/database/prisma/schema.prisma
   ```
5. Start application & Inngest (`up -d --wait app inngest`), verify `http://127.0.0.1:4007/api/health/ready`, configure Caddy HTTPS from `docker/Caddyfile.production.example`, run `tools/ops/backup-postgres.sh`, and execute live browser smoke walkthrough.

## 3. Final Release Decision

**Current Verdict:** **`PRODUCTION NO-GO`** *(strictly because Gates G6, G7, G8 — live VPS, HTTPS domain, and authorized AI/Meta credentials — have not yet been supplied/executed).*  
**Immediate Path to `PRODUCTION CONDITIONAL GO` (December 11, 2026):** Once the owner provides an authorized Linux VPS + HTTPS domain (and optional AI/Meta test credentials), deploying the exact CI-verified image with `docker-compose.production.yaml` and completing the live browser smoke walkthrough upgrades the release directly to **`PRODUCTION CONDITIONAL GO`** (with authenticated/proxy collector modes explicitly disabled and AGPL-3.0 source notice preserved).
