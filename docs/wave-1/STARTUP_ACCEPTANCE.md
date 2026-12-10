# Exact-candidate startup preparation

Prepared under the Post-Grand-Review execution directive. **Not executed; Docker remains paused.** This procedure does not authorize a pull, service start, data apply, paid operation, collection or publication. Wave1 evidence and candidate identity are in WAVE_1_REGISTER.md.

## Build/test environment

Use package.json's Node24.19.0 and pnpm10.34.4, a frozen lockfile and the repository's existing build/test scripts. This execution uses verified portable official distributions outside the repository; it does not replace the owner's global Node22/pnpm9 installation. Set PUPPETEER_SKIP_DOWNLOAD=true and PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 for source/build verification. No browser is needed for unit tests. Do not install dependencies with npm/yarn.

Run frontend/backend/extension builds separately with `pnpm --filter ./apps/frontend run build`, `pnpm --filter ./apps/backend run build`, `pnpm --filter ./apps/extension run build`. These avoid root scripts' POSIX `rm` on Windows. Run root ESLint and the existing Vitest package roots. `prisma generate` updates only the local client; it does not apply schema. The new approval hash migration must be explicitly deployed later before starting its candidate against a database.

The existing OpenAPI generator constructs AppModule and requires database/Redis initialization. Do not hand-edit openapi.yml or replace the real generator with a mock document. Generate and check it only after the backend build and access to authorized isolated services. This remains a release gate if the pause prevents execution.

## Existing deployment risks and selected path

- Root docker-compose.yaml uses the upstream latest image; running it does not prove a Losa247 remediation candidate. It is retained for existing upstream self-hosters rather than silently changing their project/volume identities.
- docker/docker-compose.internal.yaml is a development workspace overlay whose app command tails indefinitely. Its container-up state does not establish a running product; it also requires collector credentials. Retain it for its original purpose.
- New docker/docker-compose.preview.yaml reuses the existing production image/entrypoint and PostgreSQL/Redis components. It requires an exact locally built candidate image, has no pull fallback, binds only loopback4007, has explicit resource limits and uses separate losa247-preview volumes. It has no collector, external AI/Meta credentials, video service or Inngest executor. Scheduling execution/AI/live generation are not accepted in this preview profile.

## Procedure after explicit runtime authorization

1. Record candidate SHA, image revision label/digest, environment variable names, existing deployment identity and any existing volume names without printing secrets. Preserve the owner's original database/uploads/config. Never point the fresh-preview procedure at existing owner storage by accident.
2. Build from the exact clean candidate using the root Dockerfile: `docker build --label org.opencontainers.image.revision=<SHA> -t losa247-studio:<SHA> .`. Do not substitute upstream latest. Builds/pulls can be resource intensive and are included in the authorization request.
3. Set LOSA247_PREVIEW_IMAGE to that local SHA tag and stable preview-only JWT/database secrets through restricted local configuration. The example variable names are not real values. For a new database, URI-encode any reserved password characters in DATABASE_URL or choose a generated URL-safe secret.
4. Start only postgres/redis in the preview file after authorization. Apply **committed** migrations with the exact candidate image: `docker compose -f docker/docker-compose.preview.yaml run --rm --no-deps app pnpm run prisma-migrate-deploy`. This is a data-changing step against the newly isolated preview database; do not run db-push/reset or blindly baseline an existing database.
5. Start app with the same preview file. Its inherited production entrypoint starts actual nginx/backend/frontend; no idle-tail command. Verify liveness/readiness, login, setup, roles/navigation, Vietnamese, brand/files/manual research/composer/calendar/approval/settings and truthful configuration-required states.
6. Capture actual screenshots/interactions after authorization. Check HTTP failures, AI-off behavior, cross-org/role denials, exact edited-material reapproval and disabled modes. Preview onboarding without AI is approved scope for Wave2; its current implementation gate must be resolved and tested before calling Release00 usable.
7. Generate/check OpenAPI with authorized isolated DB/Redis, then preserve the generated contract in a new candidate and rebuild/retest its delta. Do not invent generated output while services are inaccessible.
8. Stop services without deleting named volumes. Preserve receipts/logs without secrets. Restore/rollback on existing data requires a separate verified backup/migration compatibility plan; swapping an image is not a reverse migration.

## Runtime authorization scope when it becomes the remaining blocker

Required: isolated PostgreSQL17 (512MiB/1CPU), Redis7 (256MiB/0.5CPU), exact-candidate app (3GiB/2CPU), loopback4007 only; optional image build under a separately bounded builder. Expected data impact: a new preview database/uploads, additive migrations only, synthetic accounts/content; no owner database reset/move, no collector, no Inngest/recurrence, no external account access or paid AI. Verification: migration/boot/OpenAPI and Release00 browser/manual/API safety checks. Stop with volumes preserved. This is a prepared request, not granted authorization.

## Read-only host resource preflight (observed 2026-12-10, Docker paused)

- **Drive `C:\`:** `5.65 GB` free (`284.63 GB` used). **Risk:** Docker Desktop's default WSL2 `ext4.vhdx` lives on `C:\`; building the full monorepo container image + pulling `postgres:17-alpine` & `redis:7-alpine` typically needs `8–12 GB` free headroom. Recommend freeing space or confirming Docker storage location before starting container build.
- **Drive `D:\`:** `1.60 GB` free (`183.64 GB` used). Sufficient for local source/git operations; tight for additional large build caches.
- **Host RAM:** `15.73 GB` total; `3.96 GB` free at idle (observed dropping to `0.16 GB` free during parallel `next build`). Recommend closing heavy host apps or capping Docker Desktop memory to `<= 6 GB` during preview.
- **Loopback port `127.0.0.1:4007`:** `Port4007InUse=False` (available).
- **Existing owner volumes / DB:** Untouched; `docker/docker-compose.preview.yaml` uses distinct project `losa247-preview` and separate named volumes `preview-database` / `preview-uploads`.
