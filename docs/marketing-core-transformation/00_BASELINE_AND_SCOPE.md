# Marketing Core baseline

B0 is c478e42b1e86d1970d3417ab5e8b6561b51eda3c, confirmed against origin/feat/m3-production-transformation after fetch. The execution branch feat/marketing-core-transformation starts at B0 in a sibling worktree. The original checkout has five pre-existing Studio, competitor and posts repository edits and was excluded from candidate checks.

B0 contains 133 tracked frontend page files, matching the historical total. This count does not certify that all historical classifications still apply. Scope and dependencies are tracked in the companion CSVs. RC6-specific source material was not identified in this repository. The directive supplies the RC6 business contracts for this checkpoint.

## Bizfly host observation

UTC observation window 2026-12-11 18:11?18:14. Verified strict ED25519 host key against the Owner-supplied fingerprint before authenticating. Host identity matched the handoff. The probes below used SSH, Docker metadata, read-only PostgreSQL aggregates and HTTPS.

| Item | Status | Evidence |
|---|---|---|
| Deployed revision and image | VERIFIED | Running app OCI revision and tag agree on feb1e902e12c577873af91716557e82afa3b0949. Image ID sha256:3a53c25cf5dfe3daa6bb12248ea282bb3dae46c32f1b41e9cf7d14859f10fe45. Docker reports losa247-studio@sha256:3a53c25cf5dfe3daa6bb12248ea282bb3dae46c32f1b41e9cf7d14859f10fe45 locally. Remote registry availability UNKNOWN. |
| Compose and volumes | VERIFIED | Project losa247-production runs app, postgres, redis, inngest and collector. Main and collector compose files are active. Five project volumes enumerated. App uploads volume mounted and local listener on 127.0.0.1:4007. |
| TLS and readiness | VERIFIED | Local and public readiness 200 with database and Redis healthy. HTTPS verification succeeded. Caddy active. Public registration false. |
| Operator policy | PARTIAL | Root redirected, /auth returned 200 from the observation client. Effective Caddy allowlist/auth policy still needs a redacted operator attestation. |
| Capacity | VERIFIED / RELEASE BLOCKED | 28 GiB root filesystem at 100%, about 22 MiB available, 21% inodes used. 4.2 GiB RAM available out of 5.8 GiB. Docker reports 20.14 GB of images and 179.7 MB of volumes. The non-running B0 app image and current app image are both present. No cleanup performed. |
| Database | VERIFIED | PostgreSQL read-only transaction counted 50 applied migrations and 0 unresolved. Aggregate inventory returned 1 organization, 0 file rows and 0 post rows. |
| Inngest | PARTIAL | Internal health 200 and restart count 0. InngestFunctionRun contains 8 latest function states completed, 0 failed and 0 running, latest completion 2026-12-11 18:13:02 UTC. Signed registration inventory and business-event execution UNKNOWN. No events sent. |
| Backup | PARTIAL | Bundle stamped 2026-12-11 01:54:53 UTC contains a DB archive, uploads archive and manifest. Both SHA-256 checks passed. Upload archive is 93 bytes. Restore of representative business data and off-host copy UNKNOWN. |
| Rollback | BLOCKED | Local running image and another app image are present. Schema compatibility rehearsal remains pending. Insufficient disk headroom for release operations. |
| OpenRouter | PARTIAL | One org-scoped OpenRouter configuration is active, enabled and has a saved credential, verified by aggregate count. Balance, model readiness and live tool execution UNKNOWN. No paid calls made. |

No deployment, backup creation, restore, restart, migration or cleanup ran during observation.

The release verdict is NO-GO. See 10_RELEASE_EVIDENCE.md.
