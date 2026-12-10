# Deployment and operations evidence

Target `56bac3870037a3e07788c02594c631090f5bd366`. Source inspected; runtime authorization was not inferred. No Docker commands, services, images, migrations, cleanup or volume operations executed.

## Existing deployment paths

| Asset | Actual behavior | Readiness implication |
|---|---|---|
| `Dockerfile` | Node 24.19.0 builder/runtime, pnpm 10.34.4, frozen install, frontend/backend build, prod prune; runtime nginx/chromium/ffmpeg/fonts; unprivileged app user; healthcheck `/api/health/live` | Good existing packaging, but candidate build failures prevent a proven candidate image. Native Node modules require Linux toolchain; no Python collector dependency in this image. |
| `docker/entrypoint.sh` | Rewrites baked backend URL, starts backend + Next.js + nginx, exits when first child exits, forwards stop signals | One container process supervisor; no migration deployment on boot. Test URL substitution, writable .next and stop/restart before acceptance. |
| `docker/nginx.prod.conf` | Front proxy for application/API/uploads | Existing path for unified origin; published host port is 4007 in root compose. |
| `docker-compose.yaml` | Uses upstream `ghcr.io/postmill-ai/postmill-app:latest`, PostgreSQL 17 volume, external REDIS_URL, optional-looking but unprofiled Spotlight service; no Inngest service or USE_INNGEST setting | Running root quick-start would not demonstrate custom Losa247 candidate. Supply built exact candidate image and configure jobs before calling it operational. Do not silently rename volume project. |
| `docker/docker-compose.dev.yaml` | PostgreSQL 17, Redis 7; optional Inngest dev server profile and pgAdmin profile | Core local editing needs only DB/Redis. Published development DB/Redis ports are not an internal-production security profile. Inngest image is `latest`; pin for reproducibility. |
| `docker/docker-compose.internal.yaml` | Overlay adds bind-mounted dev-live image and collector; app command is `mkdir -p /uploads && tail -f /dev/null` | A container being up here does **not** mean backend/frontend are running. Separate install/generate/migrate/start procedure is required. It always depends on collector and requires secret even for a core preview; native dev path can avoid collector. |
| Internal collector container | Build from tools/fb-collector; read-only root, no-new-privileges, 512 MiB/1 CPU, tmpfs, private network, persistent state | Useful hardening. State can contain session information; backup/access/rotation/purge acceptance is still needed. See integration review. |
| `apps/backend/src/api/routes/health.controller.ts`, `services/health.service.ts` | `/health/live` is cheap process check; `/ready` checks DB/Redis; general health includes wider dependencies | Liveness does not establish jobs, providers or business readiness. |
| `tools/db/postmill-migrate.sh` | Explicit migrate deploy inside running named app container | Apply image-contained migrations before candidate use; backup and inspect status first. No apply performed. |
| `tools/db/migrate-deploy-safe.mjs` | Legacy db-push adoption helper | Not a universal automatic repair for unknown old databases. No down migrations; use forward repair. |
| `docker/Containerfile.render` and video-render service | Optional isolated video render worker image; local Chromium/ffmpeg fallback exists | Rendering is not necessary for basic startup or text publishing. Do not require a second heavy runtime for Release 00. |

The root package engine is Node >=24,<25. Python is auxiliary to direct Facebook collection; AI and Meta credentials are optional to basic authentication, workspace, local media and draft editing. Database, Redis, application URLs and required encryption/JWT configuration are distinct from external provider credentials. AI deliberately stays off without an active per-org provider. Jobs depend on USE_INNGEST and a reachable engine/signing configuration; merely setting a boolean creates no executor.

Source caveat: `OrganizationService.completeSetup` requires an active LLM provider before marking setup complete. Key-free process startup is therefore distinct from fully usable key-free guided onboarding; Release 00 needs runtime verification of the setup route and navigation without an AI provider. The statement above describes subsystem startup dependency, not completed onboarding acceptance.

## Minimum practical owner deployment, proposed after CI recovery

1. Preserve database/uploads/config and record exact image/commit, environment variable **names**, migration status and volume identity.
2. Run candidate backend/frontend against PostgreSQL and Redis with local storage. Configure matching browser/API URLs, production NODE_ENV and stable secrets. Disable unneeded optional subsystems using existing development flags where appropriate to preview mode.
3. Apply committed migrations explicitly using migrate deploy. Do not reset/db-push an existing owner database.
4. Add Inngest for scheduling, refresh, recurring collection, analytics and notifications. Verify function registration and signed reachability before scheduling business posts.
5. Configure one authorized Facebook channel only when ready for live publishing; add org AI only for AI workflows. Add collector only when authorized collection is needed.

These are a sequence recommendation, not executed installation instructions or owner approval to resume paused runtime.

## Operational assets and unverified areas

`docs/operations-guide/backup-and-retention.md` contains pg_dump, upload archive, secret retention and restore procedures. `retention-purge` removes configured classes of aged state through `libraries/nestjs-libraries/src/database/prisma/retention/`; `org-portability` offers encrypted organization archive export/import, with background jobs and expiry. These are valuable existing capabilities and do not constitute proof that a current owner backup exists or can restore.

Preserve DB + uploads/object storage + stable encryption/JWT material together under appropriate restricted controls. Collector state and a running self-hosted Inngest engine need their own explicit lifecycle; the inherited statement that Redis is “cache only” should be read cautiously because throttling, idempotency and short-lived locks also live there. Losing these can change replay/concurrency behavior even when canonical data survives.

Sentry, OpenTelemetry, request IDs, health endpoints, Inngest run ledger and competitor execution logs provide existing observability surfaces. No dashboard, alert delivery, retention sweep, log redaction run, disaster recovery, load test, memory measurement or restart recovery was executed. No measured capacity or uptime claim is supported.

## Incremental gates

| Release | Minimum target | Current blocker / verification still required |
|---|---|---|
| 00 Local Product Preview | Login, org navigation, static workflows, draft/media editing without external keys | Candidate frontend/backend build and critical smoke tests; authorized runtime; migrations on preserved local data. No live Facebook/AI required. |
| 01 Internal Content Alpha | Daily research/import→brand-grounded draft→human approval→scheduled authorized Facebook post | Release 00 + approval integrity and key scope gates, one controlled full workflow, live provider permission/token validation, jobs and retry evidence. |
| 02 Internal Operational Beta | Recurring sync/production, team roles, logs, recovery, multi-day internal use | Atomic/concurrent limits, revocation/in-flight behavior, backup/restore drill, data/credential isolation tests, monitored recurring jobs. |
| 03 Internal Stable | Repeatable operations, documented support, restore/rollback, accepted business workflow | Sustained owner acceptance, verified resource limits, recoverability and release traceability; no open critical invariant failures. |

No release is certified by this source review. Runtime access is a later verification dependency, not a reason to stop source assessment or add infrastructure.
