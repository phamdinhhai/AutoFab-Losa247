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
4. Start PostgreSQL and Redis with `docker compose -f docker/docker-compose.preview.yaml up -d --wait postgres redis`. Confirm the image contains Corepack and the app user can write to the preview uploads volume. The one-shot command overrides the production entrypoint, which otherwise ignores arguments and starts the product.

   ```sh
   docker compose -f docker/docker-compose.preview.yaml run --rm --no-deps --entrypoint /bin/sh app -ec 'test -w /uploads && command -v corepack'
   docker compose -f docker/docker-compose.preview.yaml run --rm --no-deps --entrypoint corepack app pnpm --version
   docker compose -f docker/docker-compose.preview.yaml run --rm --no-deps --entrypoint corepack app pnpm dlx prisma@6.5.0 migrate deploy --schema ./libraries/nestjs-libraries/src/database/prisma/schema.prisma
   ```

   The Docker builder installs pnpm and the runtime stage copies `/app`. Corepack runs the workspace-pinned pnpm and Prisma CLI directly. A cold run needs package and engine registry access. Confirm successful migration exit and apply the command only to the isolated preview database. The image prepares `/uploads` for a fresh named app volume. If the writable-volume check fails for an existing volume, preserve it and investigate ownership before proceeding.
5. Start the app with `docker compose -f docker/docker-compose.preview.yaml up -d app`. Check HTTP 200 at `http://localhost:4007/api/health/live` and `http://localhost:4007/api/health/ready`, then use Chromium to verify the document, redirects and asset requests at `http://localhost:4007`. Use that hostname consistently for the loopback secure-cookie check. Register a synthetic account and complete key-free setup. Verify Vietnamese, Brand Workspace, Media Library, manual research import, Native Composer, saved Studio draft reopen, approval and material edit invalidation, role/org denials, truthful error/disconnected states, Settings and Integration Center.
6. Capture actual screenshots and interactions of the authorized preview. Verify that AI, collector external modes and publishing are inactive. Confirm the candidate passed the OpenAPI check against isolated services before accepting Release 00.
7. Run `docker compose -f docker/docker-compose.preview.yaml stop` to retain preview data and uploads. An existing-data upgrade has its own backup, migration and rollback acceptance.

### Release 01 acceptance preparation

Use a new synthetic research item and an authorized isolated organization. Record the native draft ID from the first save and verify that edits, save, reload/reopen and submission use that same ID. Verify the current text and media are present on the reopened draft and bind to the human approval. Change material content and verify it requires a new review. Exercise the failed and disabled AI states without external credentials. Real AI analysis requires separate authorization for the organization, provider and budget. Record mock and live evidence independently.

## Runtime authorization scope when it becomes the remaining blocker

Required: isolated PostgreSQL17 (512MiB/1CPU), Redis7 (256MiB/0.5CPU), exact-candidate app (3GiB/2CPU), loopback4007 only; optional image build under a separately bounded builder. Expected data impact: a new preview database/uploads, additive migrations only, synthetic accounts/content; no owner database reset/move, no collector, no Inngest/recurrence, no external account access or paid AI. Verification: migration/boot/OpenAPI and Release00 browser/manual/API safety checks. Stop with volumes preserved. This is a prepared request, not granted authorization.

## Read-only host resource preflight (observed 2026-12-10, Docker paused)

- **Drive `C:\`:** `5.65 GB` free (`284.63 GB` used). **Risk:** Docker Desktop's default WSL2 `ext4.vhdx` lives on `C:\`; building the full monorepo container image + pulling `postgres:17-alpine` & `redis:7-alpine` typically needs `8–12 GB` free headroom. Recommend freeing space or confirming Docker storage location before starting container build.
- **Drive `D:\`:** `1.60 GB` free (`183.64 GB` used). Sufficient for local source/git operations; tight for additional large build caches.
- **Host RAM:** `15.73 GB` total; `3.96 GB` free at idle (observed dropping to `0.16 GB` free during parallel `next build`). Recommend closing heavy host apps or capping Docker Desktop memory to `<= 6 GB` during preview.
- **Loopback port `127.0.0.1:4007`:** `Port4007InUse=False` (available).
- **Existing owner volumes / DB:** Untouched; `docker/docker-compose.preview.yaml` uses distinct project `losa247-preview` and separate named volumes `preview-database` / `preview-uploads`.
