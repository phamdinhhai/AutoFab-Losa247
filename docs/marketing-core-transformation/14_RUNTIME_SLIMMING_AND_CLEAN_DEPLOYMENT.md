# Marketing Core runtime and clean deployment

## Phase IV infrastructure authority · 2026-12-13

The previous VPS is classified as `OWNER_PLANNED_REPROVISIONING`. The Owner has
removed it for infrastructure replacement. Do not SSH to it, probe its HTTP
endpoints, recover its files, or deploy to it. The observations below are
historical evidence from the removed host. New-host installation uses the exact
candidate artifact, fresh migrations and the new-data recovery policy.

**Current authority, 2026-12-12:** [Owner fresh-install decision and cleanup evidence](./OWNER-DECISION-20261212-FRESH-INSTALL.md) replaces historical old-data backup, restore and rollback gates below. Preserve infrastructure and use Fresh Installation Acceptance. New-data recovery policy remains required before important business use.

## Bizfly attestation and disk incident

Read-only host observations and approved reclaim ran on 2026-12-11 UTC (2026-12-12 UTC+7). Git OpenSSH retrieved the pinned ED25519 key. Its fingerprint and the existing known-hosts entry matched. Windows OpenSSH then authenticated as root through the existing SSH agent with strict checking and curve25519 key exchange.

| Metric | Observed |
|---|---|
| Production app identity | `feb1e902e12c577873af91716557e82afa3b0949`, container `2493ac3ea910`, OCI manifest `sha256:3a53c25cf5dfe3daa6bb12248ea282bb3dae46c32f1b41e9cf7d14859f10fe45` |
| PostgreSQL | 50 applied migrations and 0 unfinished. Latest applied `20261210100000_post_approval_material_hash`. Read-only counts were 1 organization, 0 posts, and 0 file rows. |
| Safety controls | Public registration disabled. Caddy TLS login, local liveness and local readiness returned 200. The running app's `PRODUCT_PROFILE` was unset. No migration or app restart occurred. |
| Worker and collector | Inngest upstream health 200 and unsigned app handler 401. Collector authenticated health 200 and unsigned access from the app network 401. The running app has a collector credential and an empty `FB_COLLECTOR_URL`. The exact candidate smoke verifies the sidecar URL from the production Compose override. |
| Resources at 19:20 UTC | 30,010,245,120-byte root filesystem, 100% used before reclaim, 21% inodes used. The sampled stack used 1,003.227 MiB container memory and 5.55% summed container CPU, including 803.1 MiB and 0.40% for app. A single sample gives neither idle averages nor peaks. |

Owner approved exactly the two redundant transfer copies in Option A. Immediately before reclaim, the operator checked path resolution, file type, inode, hard-link count, allocated bytes, use by processes and mounts, and SHA-256 of both copies and the preserved archive. The record and authorization scope are in [INCIDENT-DISK-001.md](./INCIDENT-DISK-001.md).

| UTC observation | Free before | Free after | Reclaimed bytes |
|---|---:|---:|---:|
| `incoming-c478e42b.kXIEXamy/candidate.zip` | 5,853,184 | 1,359,265,792 | 1,353,412,608 |
| `incoming-c478e42b.kXIEXamy/losa247-studio.tar.gz` | 1,359,261,696 | 2,712,670,208 | 1,353,408,512 |

Reclaim ended at 19:21:53 UTC. The exact two copies freed 2,706,821,120 bytes. Readiness returned 200 after each removal. The app image, canonical B0 archive and all five project volumes passed the identity checks. At 19:22:31 UTC, 2,712,469,504 bytes remained and root was 91% used. Incident status is **partially contained**. The 20% rollout reserve on this filesystem is 6,002,049,024 bytes before any additional rollout load. The 30% post-release target is 9,003,073,536 bytes.

At 00:49:02 UTC on 2026-12-12, pinned SSH confirmed the same production image and container, readiness and Inngest HTTP 200, and both existing DB and uploads archive checksums. Root had 2,618,228,736 bytes available at 92% used with 21% of inodes used. The sampled app used 1.135 GiB container memory. This sample leaves a 3,383,820,288-byte shortfall against the rollout reserve before adding any candidate layers.

## Runtime inventory and measurement

| Approach | Previous Bizfly production | Marketing Core candidate |
|---|---:|---|
| Sum of Docker Engine image history layer bytes | 5,120,438,272 | Exact candidate CI pending |
| OCI manifest layer descriptor bytes | 4,599,383,552 | Measure on isolated containerd load |
| Docker CLI reported image size | 9.72 GB | Measure with the same containerd engine |
| Compressed transfer archive | 1,353,106,804-byte GitHub ZIP containing the prior archive. Its raw gzip archive SHA-256 appears below. | Exact candidate CI `STORAGE_INFO` pending |
| Workspace COPY layer | 3,929,337,856 | Exact candidate CI pending |
| Operating-system dependency layer | 943,063,040 | Exact candidate CI pending |
| `/app/node_modules` apparent bytes | 2,921,937,522 | Exact candidate CI inventory pending |
| Next output and backend compiled output | 254,247,916 and 24,666,467 apparent bytes | Exact candidate CI inventory pending |
| Containerd physical content and snapshots | 9,288,339,456 and 10,855,321,600 bytes at the original incident observation, across both app revisions and the rest of the stack | Isolated load and rollout peak pending |

The previous exact source candidate `cb60781eaf216fdea58d7f75507ae63d41803678` reported a 4,255,008,396-byte Docker inspect size and a 1,353,277,392-byte transfer archive on GitHub CI. Docker inspect, OCI descriptor bytes, Engine history, CLI disk usage and a gzip transfer measure different quantities. Compare like measurements on the same engine and snapshotter. [Baseline candidate workflow](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48851118909)

The candidate workflow builds the root Dockerfile's `marketing-core` target. It omits system Chromium, FFmpeg and ffprobe. The retained `ffmpeg-static` executable supports the existing bounded thumbnail worker for uploaded videos. Native canvas libraries stay while boot-time imports require them. The collector keeps its independent Python image. Prisma Client, the migration chain, license and the original-file storage path stay available. The candidate workflow checks this inventory and starts it against isolated PostgreSQL 17, Redis and Inngest before browser and packaging checks.

The monorepo still ships the pruned production dependency graph and compiled app outputs. On the previous image, major apparent dependency footprints included `@mastra` at 230 MB, Next at 195 MB, `@google-cloud` at 150 MB and `googleapis` at 112 MB. Separate import tracing and boot evidence are needed before removing these dependencies. The image-size and peak resource acceptance tests remain open.

The old-image rehearsal and candidate build used the same GitHub `ubuntu-24.04` runner image version `20261129.29.1` and Docker Engine history API. The exact old app's history layers totaled 4,254,223,494 bytes. Candidate `31c0b52b8a79de7449d19a4c0979853b325d5357` totaled 3,445,421,672 bytes, a measured reduction of 808,801,822 bytes (19.0%). Its local CI image ID was `sha256:b03041029b260ceeec59d1b60d7ec0e9c454780c2500da003f7bddd324780e5c`. The app and Inngest reached readiness in 31 seconds, and app memory sampled at 1.043 GiB on the CI runner. The browser passed 27 of 28 checks and failed video selection in the manual handoff scenario, so this image did not reach packaging. The CI engine used overlay2. Bizfly's containerd load delta and peak capacity remain unmeasured. [Exact candidate inventory and browser run](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48908744672) · [Exact previous image measurement](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48907813083/job/150415182230)

For A38/A39, capture image inspect and layer history, OCI descriptor bytes, transfer size and allocated bytes, Docker image/image-layer sharing report, and physical containerd content/snapshot deltas on an isolated host with the same snapshotter. Measure a full image load and replacement with the actual transfer method and the old image present, recording lowest free space, WAL/log/upload allowance, startup time, and steady and peak CPU/RAM. Take the same samples for the previous and proposed rollout. Download the CI ZIP off Bizfly, verify the contained archive, and use a single verified transfer or registry pull per candidate.

### Transitional original uploads

With `DRIVE_MANAGED_UPLOAD_ENABLED=true`, Marketing Core blocks the retained multipart
upload routes before application staging and the legacy URL import before provider
calls for the exact workspace set in `DRIVE_MANAGED_PILOT_ORGANIZATION_ID`. Files links
to Studio for new media, and the shared Brand image/video picker
uses the managed upload path. Files reads and verified original downloads remain
available. With the flag off, the existing bounded multipart upload is available.
The flag-on path still needs current candidate and authorized Drive evidence.

The Marketing Core backend admits at most two simultaneous requests across
`/files/upload-server` and `/files/upload-simple` per process. Both paths
check combined projected disk use before staging; each writes the original
to a private request directory, applies multipart and existing MIME/size
validation, and removes the directory after success or a handled failure.
The Files browser uploader queues two at a time. Local Legacy retains its
normal upload behavior. These changes bound Nest's request staging. Proxy and
worker staging, restart cleanup after a hard process kill, concurrent
large-file behavior, and the exact Candidate Image's peak RAM/disk evidence
remain separate checks. The existing backend upload paths still write
persistent originals to the selected storage adapter.

## Recovery and release gates

| Recovery object | Status |
|---|---|
| Previous app image | Running manifest maps to config `sha256:13b855ccb2d1d839eaf4f95fe3fd0fa40ca07996c92cad99ef0a78fc12ba9e32`. CI artifact 16481532233 contains the exact config and archive SHA-256 `43f7fcaaec8eaaf05451373caf58b0b69486e17033147610f8d131fcf042cbec` per the package record. Artifact metadata is available until 2026-12-16 02:51:21 UTC. [Prior candidate package](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48700267465/artifacts/16481532233) |
| Exact-image rehearsal | Passed for schema at `5f45af5981a4448b8d561628c352923445de8d6e` on 2026-12-12 UTC. The isolated job retrieved and verified the old archive and config SHA-256, loaded the image, ran the prior app before and after both ContentDraft migrations on PostgreSQL 17, and recovered the synthetic legacy Post material and approval hash through the prior image's Prisma Client. The parallel candidate image job failed to compile and has separate status. Run with `rehearse_rollback=true` after any further candidate schema change. [Exact rollback CI job](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48907813083/job/150415182230) |
| Production DB and assets | Host-local bundle from 2026-12-11 01:54:53 UTC was observed. Off-host encrypted storage and representative recovery of production DB, assets, and config are pending. Configure an operator-approved private destination and key custody. The public GitHub repo's CI artifacts serve source-built images and synthetic evidence. |
| B0 and canonical archive | Unreferenced B0 app image and its retained canonical archive are outside Option A. Keep present pending their own verified recovery and approved removal decision. |

The proposed encrypted recovery path uses the operator's trusted workstation as a streaming relay and an off-host private, versioned storage prefix approved by the Owner. Generate a dedicated `age` recipient and keep the private identity in Owner-controlled custody with a recovery copy. Use separate upload and restore authorizations for the off-host destination. Agree on retention and, where supported, enable tested write-once retention for specific backup object versions. Record ciphertext SHA-256 and version IDs outside Bizfly. [age documentation](https://github.com/FiloSottile/age) · [S3 Object Lock reference](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html)

Rehearse the streaming path with synthetic data. In an approved recovery window, pause upload, publication and acquisition admission and fence in-flight jobs before capturing the matched PostgreSQL 17 custom dump and assets archive over pinned SSH. PostgreSQL's dump is internally consistent. The pause keeps asset bytes and DB file records aligned across separate streams. Encrypt directly to the dedicated recipient and stage only ciphertext off-host. Package application configuration and secrets under separate controlled access. Include application digest, migrations, cutoff time, archive checksums and asset manifest in recovery evidence. Retrieve and decrypt in an isolated restore environment, verify representative records and file hashes, and measure recovery point and elapsed restore time. [PostgreSQL 17 pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html)

Before any app replacement, close the shared product CI, manual journey, approval, scope, and migration gates. Confirm the operator-approved window, recovery point and recovery time, and the exact candidate digest. Verify an off-host encrypted DB, assets and separately protected config bundle by checksums and representative isolated restore. Rehearse the exact old application image against the upgraded schema. Escalate to the operator if the previous image needs a data restore and an explicit recovery point.

Measure and approve a deployment manifest for the exact named containers, images and staging files. Preserve OS, SSH, Caddy, TLS, firewall, database, Redis, Inngest, collector, uploads and encryption keys. Pause new work and resolve pending and ambiguous job outcomes under the existing receipt policy before switching the image. Apply only the committed migrations with Prisma `migrate deploy`. Verify the running image identity, registration policy, storage and worker receipt evidence, then complete an authenticated manual journey on the accepted release. Confirm free space and handled staging files after rollout. Roll back to the attested prior image if a release gate fails.

**Current rollout verdict NO-GO.** Reclaim preserved availability. Candidate CI, off-host recovery, measured peak capacity and authenticated production smoke still have open gates.


## Development workspace on Bizfly

The development PostgreSQL and Redis containers listen on loopback. An operator
manages those containers. The losadev account owns the source checkout and has
no Docker group membership. The source-transfer bundle directory is restricted
to root. Production Candidate Image builds and packages the candidate in hosted
CI. Use the exact archive and image identity for an approved fresh install.
Measure remaining host storage before transferring the archive and loading its
layers.
