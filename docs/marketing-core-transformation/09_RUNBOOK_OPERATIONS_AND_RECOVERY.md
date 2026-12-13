# New-host installation and recovery

Infrastructure is `OWNER_PLANNED_REPROVISIONING`. The Owner removed the previous
VPS. This procedure applies to a separately authorized replacement host. Use
the [Owner readiness register](./11_OWNER_HANDOFF.md) to track inputs.

## Verify the release and host

Retrieve the approved hosted candidate on authorized staging storage with enough
space for the ZIP, extracted archive and image. Verify the Actions artifact
digest, then run `sha256sum --check --strict SHA256SUMS` in the extracted
directory. Keep `STORAGE_INFO`, `IMAGE_INFO` and the checksums with the release
record. Use the Compose and proxy files from the image's recorded source SHA.
An exact-source rebuild must pass the same candidate workflow and carry its own
image ID, checksum and acceptance record.

| Hosted baseline from run `49067399256` | Recorded value |
|---|---|
| OCI revision | `1a34cf9e760314ee208e01bc4552b43fe69f3c8e` |
| Docker image ID | `sha256:2a1711f1a744cd75f0b12310c972c223ec06e4670c48007b6a2ba9557aaa613f` |
| Actions candidate ZIP digest | `sha256:67f95691eb49cfd6d7d0182bf90bd46515c00d31df59086e52d12cb0dfa3abd2` |
| Extracted `losa247-studio.tar.gz` SHA-256 | `8079f817df1716a451c047c7b3343bba465e885281f25d8c8c481160730bc7e8` |

[Baseline artifact and packaging log](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49067399256)

On the authorized host, record architecture, CPU/RAM, `df -B1`, `df -i`,
Docker root and containerd storage, and project volume locations before transfer.
Budget physical peak for any staged archive, loaded and extracted layers, WAL,
uploads, backup workspace and logs. Retain at least the greater of 5 GiB and
20% available after rollout. Capture actual free space, memory, CPU and worker
readiness during load and smoke. [Capacity evidence and methodology](./14_RUNTIME_SLIMMING_AND_CLEAN_DEPLOYMENT.md)

## Ports, volumes and configuration

- Allow operator SSH through the approved network path and public HTTP/HTTPS
  on TCP 80/443 for Caddy and TLS. App container port 5000 maps to loopback
  `127.0.0.1:${LOSA247_PORT:-4007}`. Caddy proxies to that loopback port.
  PostgreSQL 5432, Redis 6379 and Inngest 8288 stay on the Compose network.
- Compose project `losa247-production` owns `prod-database`, `prod-redis`,
  `prod-inngest` and `prod-uploads`. The last volume backs `/uploads` for
  retained local originals and transitional paths. The optional research
  collector uses internal port 8091 and `prod-fb-collector-state`.
- In mode 0600 `.env.production`, set `LOSA247_PRODUCTION_IMAGE` to the
  loaded `losa247-studio:<full-source-SHA>` tag. Set `MAIN_URL` and
  `FRONTEND_URL` to the approved HTTPS origin and `NEXT_PUBLIC_BACKEND_URL`
  to that origin plus `/api`. Set `DISABLE_REGISTRATION=true`.
- Generate independent 64-character hexadecimal values for
  `JWT_SECRET`, `POSTGRES_PASSWORD`, `INNGEST_EVENT_KEY` and
  `INNGEST_SIGNING_KEY`. The hex password is safe in the Compose database URL.
  Default identity is `POSTGRES_USER=losa247` and
  `POSTGRES_DB=losa247_prod`. Keep the JWT secret in encrypted recovery custody
  because the app derives credential encryption and signing from it.
- Add `docker/docker-compose.production-collector.yaml` only for an authorized
  research scope with its own `FB_COLLECTOR_SECRET`. The override declares a
  collector build. Provision a hosted-built collector image and a matching
  override before enabling that service on the VPS.

## Fresh install and authenticated checks

1. In the staging directory run `docker image load -i losa247-studio.tar.gz`.
   Inspect the loaded tag with `docker image inspect` and compare the image ID,
   size and OCI `org.opencontainers.image.revision` label against `IMAGE_INFO`.
2. Stage the Caddy configuration using
   `docker/Caddyfile.production.example`. Replace the hostname and enable the
   operator allowlist or Basic Auth before the app becomes reachable. Validate
   with `caddy validate --config /etc/caddy/Caddyfile` before loading it.
3. From the exact checkout, apply migrations to the empty database.

   ```bash
   set -euo pipefail
   compose=(docker compose --env-file .env.production -f docker/docker-compose.production.yaml)
   "${compose[@]}" up -d --wait --wait-timeout 100 postgres redis
   "${compose[@]}" exec -T postgres sh -c '
     psql -X -Atq -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"
   ' <<'SQL' | grep -Fx 0
   SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';
   SQL
   "${compose[@]}" run --rm --no-deps --entrypoint /app/node_modules/.bin/prisma app \
     migrate deploy --schema ./libraries/nestjs-libraries/src/database/prisma/schema.prisma
   "${compose[@]}" up -d --wait --wait-timeout 150 app inngest
   ```

4. Verify the app on loopback at `/api/health/ready` and via the protected HTTPS
   origin. Check registered Inngest functions through the internal worker and
   execute the approved smoke job. Under the proxy gate, claim the first Owner
   through `/auth` and verify public registration stays closed once claimed.
5. Run authenticated smoke with independent author and reviewer accounts.
   Create and reopen a draft, assign work, review selected material, and verify
   ordered original downloads and a manual receipt. Record the migration
   state, exercised role checks and workflow receipt. Restart app and Inngest,
   confirm readiness and check that persisted records and worker state survive.

## Off-host encrypted recovery for new data

Pause new writes and reconcile in-flight jobs for a matched capture.
`ENV_FILE=.env.production BACKUP_DIR=<restricted-staging> bash tools/ops/backup-production.sh`
captures PostgreSQL, local uploads, SHA-256 files and an operational manifest.
Export the actual `POSTGRES_USER` and `POSTGRES_DB` explicitly if defaults
were overridden. Restrict the staging directory and use `umask 077`.
Encrypt with the approved recovery recipient and transfer to the private,
versioned destination. Store ciphertext checksums and object version IDs
off-host. Preserve the matching configuration and secrets separately in the
encrypted secret store. Record Drive root, asset versions and checksums for
reconnection or restore, including representative originals under an approved
media recovery policy. PostgreSQL needs its own off-host backup.

Use `tools/ops/restore-postgres.sh` with a disposable `TARGET_DB` and isolated
Compose/storage environment. Verify archive checksums before extraction and
restore local originals into a fresh uploads volume. Restore the matching
secret/configuration version through the custodian. Validate representative
brands, drafts, linked originals, approvals and receipts and exercise one
worker restart. Record measured RPO/RTO and the scheduled backup, retention
and alert policy before admitting meaningful business data.

Production stays **NO-GO** until the Owner authorizes the replacement
environment and exact artifact, capacity, migration, authentication, restart
and recovery gates have new-host evidence. Live Drive, OpenRouter and Meta
require separate scoped authorization and receipts.
