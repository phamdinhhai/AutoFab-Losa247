# Owner decision — fresh installation, 2026-12-12

The Owner accepts permanent loss of all prior Losa247 application accounts, drafts, media, integration configuration and credentials on Bizfly. This replaces prior old-production backup, off-host storage, age-key, old-image retention, data migration, restore and rollback gates. Do not request these as prerequisites for this installation.

Remove only verified Losa247 containers, application images, project volumes, artifacts, archives, backups and obsolete application files. Preserve Ubuntu, SSH, IP, domain, Caddy configuration, TLS certificates, firewall, Docker Engine and operational tools. Do not prune unrelated images, caches or system resources.

Continue Master Product Blueprint V2 on `feat/marketing-core-transformation`. Install only an integrated, accepted Marketing Core artifact at its exact verified SHA. Text and new images are the only generative outputs. Media custody, upload, preview and distribution remain; editing and video/audio generation remain excluded.

## Fresh Installation Acceptance

Apply the complete committed migration chain to an empty database with `prisma migrate deploy`. Verify secure Owner creation, authentication, tenant isolation/RBAC, retained business journeys, workers and durable receipts, actual image size, disk reserve, CPU/RAM and stable restart. Verify installation can be repeated from the checksum-verified artifact. `tools/ci/ci-fresh-install.sh` repeats browser acceptance after loading that artifact and recreating disposable CI volumes. Synthetic recovery tests for new data remain useful; restoring old production data is no longer a gate.

Rotate installation secrets. Keep registration disabled and prevent an unclaimed first-owner account from being exposed publicly. Owner email is requested separately; credentials belong in a private local file, never logs or committed artifacts.

## New-data recovery policy

Until business data is admitted, the verified artifact plus fresh installation is the recovery path. Before meaningful business use, configure scheduled database and original-file backups using `tools/ops/backup-production.sh`, restricted access, checksums, retention, monitoring and a tested restore. Host-local backups do not survive VPS loss. Record the accepted storage failure domain, RPO and RTO with the Owner before admitting important business data. This policy applies to new data; it does not require retaining the discarded installation.

## Cleanup evidence

Pinned SSH verified the ED25519 fingerprint. Docker labels, mounts and Compose files identified exactly five `losa247-production` containers and five volumes (database, Redis, Inngest, uploads, collector state). Canonical path and mount checks validated `/opt/losa247-studio/artifacts` and `/opt/losa247-studio/backups` before removal. The two `losa247-studio` image tags and obsolete project collector image were removed after containers stopped. Shared service images and unattributed build cache were retained.

Root free bytes before cleanup: **2,596,200,448**. After cleanup: **23,187,185,664**. Reclaimed: **20,590,985,216 bytes**. Root usage fell to 23%. Caddy, Docker and SSH remained active. No application container remains; production awaits an accepted candidate. Existing installation environment will be replaced with fresh secrets before deployment.

Record exact SHA/image/transfer size, migration results, journeys, workers, restart and deployment separately. Source implementation and CI success alone do not prove full product acceptance. Live provider/publishing lanes still require their specific authorization and evidence.
