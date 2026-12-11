# INCIDENT-DISK-001 · Bizfly root filesystem

Status P0 OPEN, remediation awaiting Owner authorization. Ops owner is the storage incident lane. Observations were made over strict-host-key SSH on 2026-12-11 18:30–18:34 UTC. No host files, Docker objects, volumes, services, or cloud resources were changed.

## Cause and production impact

- `/dev/vda` is 32,212,254,720 bytes. Root is ext4 on `/dev/vda1`, with 30,010,245,120 filesystem bytes. At 18:30:24 UTC, 29,975,269,376 bytes were used and 18,198,528 bytes were available. At 18:33:27 UTC, only 17,412,096 bytes (16.61 MiB) were available. At the final 18:34 UTC sample, 17,158,144 bytes (16.36 MiB) remained. All samples were at 100% utilization. Inode usage was 21%.
- `/var/lib/containerd` used 20,145,070,080 bytes (18.76 GiB). The content store used 9,288,339,456 bytes and extracted overlay snapshots used 10,855,321,600 bytes. These are disjoint parts of the same total. Docker uses the containerd overlayfs snapshotter. A single product has two loaded Studio image revisions, each reported at approximately 9.72 GB, including the active production image and the unreferenced B0 candidate. Two loaded revisions account for most of the storage consumed.
- `/opt/losa247-studio/artifacts` used 4,060,409,856 bytes (3.78 GiB). It contains a GitHub Actions ZIP and two copies of the same extracted B0 image archive. All three are separate regular files with a hard-link count of 1. The paths and compression format show storage duplication during transfer or staging. The exact step that left the duplicate files behind has not been proven.
- `/var/lib/docker` used 238,174,208 bytes, including 181,710,848 bytes of named volumes and 56,156,160 bytes in container metadata and logs. Host logs were about 91 MB and APT cache about 219 MB. The large deleted-open mapping reported by PostgreSQL was one inode on device `0,1`, distinct from the ext4 root device `253,1`. It is not root-disk reclaim. Business DB, logs, backups and the build cache do not explain the incident.
- Five containers were running, with no stopped containers. Both readiness endpoints returned HTTP 200. A bounded last-hour check returned zero ENOSPC matches in the sampled system and PostgreSQL logs. Free space this low can interrupt new PostgreSQL WAL, logs, writes, or image operations even while readiness is green.

## Exact approval manifest · option A

Approve only the two named transfer copies below. Use the same SSH identity. Immediately before execution, confirm each path resolves exactly, refers to the same regular file metadata and SHA-256, and has no open processes or mounts. Confirm the canonical tar hash, active image ID, and five volume names. Compare measured free space and abort on any changed identity or dependency.

| Exact path | Allocated bytes | SHA-256 and recovery evidence |
|---|---:|---|
| `/opt/losa247-studio/artifacts/incoming-c478e42b.kXIEXamy/candidate.zip` | 1,353,412,608 | `12c34cec9bce37615a9941fe1dc9854aaea1171d5c4a009d3c4c01830cb7945a`. Exact match to GitHub Actions artifact 16486907063, 1,353,404,538 payload bytes, available when queried, expiry 2026-12-16 04:36:43 UTC. |
| `/opt/losa247-studio/artifacts/incoming-c478e42b.kXIEXamy/losa247-studio.tar.gz` | 1,353,408,512 | `ebb79ac93e191d790ed26ef57e9ef696e15b0a623d66365bb594db9b069f9078`. Exact match to the preserved canonical tar and the CI package checksum. |

Expected reclaim **2,706,821,120 bytes (2.521 GiB)**. Based on the 18:34 sample, expected available space is roughly 2.54 GiB before continuing writes. This falls short of the 5 GiB containment target and does not clear any release gate. Read-only `lsof` found no open references to the three files. Docker mounts were named volumes. Preserve the folder, metadata, canonical archive `/opt/losa247-studio/artifacts/cand-c478e42b1e86d1970d3417ab5e8b6561b51eda3c/losa247-studio.tar.gz`, both app images, and all data.

After explicit approval and successful revalidation, the proposed actions are individual `rm -- "<exact approved file path>"` operations. After each one, recheck `df -B1 /`, current app image ID and volume identities. Stop on any unexpected result. Check readiness, migration state, Inngest, collector and Caddy after remediation. Preserve the proof and report actual bytes regained. [GitHub B0 artifact](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48713426989/artifacts/16486907063) · [B0 build and package run](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48713426989)

## Objects excluded from this approval

| Object | Reference, reclaim and recovery status |
|---|---|
| B0 image `losa247-studio:c478e42b1e86d1970d3417ab5e8b6561b51eda3c`, host manifest digest `sha256:64a79f9a8dd267d2f183393892aed822dfdc95937bfb691888b535319d9345b0` | No running or stopped references. Docker estimates **9.473 GB unique**. The host manifest points to config `sha256:211b5472262f9efc65cdc693a090e5cf81898807f4bcaece68f584db06a0794d`, matching CI `IMAGE_INFO`. Canonical local tar and matching off-host artifact exist. Independent retrieval, load/start smoke and durable off-host retention are unverified. Preserve until separate approval and rollback disposition. |
| Active app `losa247-studio:feb1e902e12c577873af91716557e82afa3b0949`, host manifest `sha256:3a53c25cf5dfe3daa6bb12248ea282bb3dae46c32f1b41e9cf7d14859f10fe45` | Referenced by running app `2493ac3ea910`. Preserve as production and rollback anchor. |
| Collector `sha256:b8640b4d64da5402cd71381b50e340e31744d16784ccb77da1a043486d6d68eb` | Tag `losa247-production-fb-collector:latest`, zero current references and ~96.35 MB unique. Running collector references a different untagged image, `9bdc7f487d6c`. Tagged image may be the next-start/rollback source and recovery is unverified. Preserve both. |
| `python:3.12-slim` and `alpine:3.21` | No active/stopped references. Unique estimates ~45.44 MB and ~12.18 MB. Pull-by-digest recovery and dependency on a local build or backup operation remain unverified. Preserve. |
| Docker build cache, APT cache, system and container logs | Docker build cache 43.39 MB, mostly shared. APT cache and logs are much smaller than the rollback/storage deficit. No package/cache/log object is entered for deletion. |
| Local backups, named volumes, deployed configuration and credentials | Preserve. Current backup checksums passed in prior observation. Representative off-host restore and rollback compatibility remain separate release blockers. |

## Option B · preferred containment

Owner/operator verifies pricing, quota, snapshot options and online expansion eligibility in Bizfly for this root disk. Planning target is 60–80 GiB. If approved, verify both cloud block device and actual mounted ext4 capacity afterward. Existing partition layout includes separate `/boot` and EFI partitions. Choose a filesystem operation only after rechecking the exact partition sequence and provider procedure. This option keeps every image and backup in place. [Bizfly root-disk expansion guidance](https://bizflycloud.vn/docs/cloud_server/howtos/resize_volume/)

## Rollout gate

A release must fit the incremental peak for retained current and rollback images, incoming transfer, extracted layers, WAL, uploads, backups and logs, with a reserve of at least the larger of 5 GiB or 20% of the filesystem. Existing staging consumed about 4.06 GB and a second Studio image accounts for about 9.47 GB of unique Docker-reported storage. Counting a comparable additional image and the observed staging pattern alone would imply roughly 13.53 GB of incremental use, before WAL, backup and safety reserve. This is a planning estimate based on B0, not a measured current-candidate peak.

Keep the rollout **NO-GO** until capacity is recovered, exact candidate CI and business acceptance pass, and off-host recovery and rollback are demonstrated. No new artifact downloads, deploys or migrations ran during this observation.
