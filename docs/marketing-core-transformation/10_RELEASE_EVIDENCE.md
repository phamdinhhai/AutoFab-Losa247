# Release evidence

## Phase V0–V2, V4–V6 replacement host activation · 2026-12-14 (UTC+7)

**Replacement VPS `14.225.44.225` is `HOST_VERIFIED`, `V1 INSTALLED`, and `V2 FOUNDATION_VERIFIED` behind an operator IP allowlist. Full `PRODUCTION_READY` remains `NO-GO` pending Owner bootstrap, Phase V3 credential onboarding, staged live acceptance (`L01`–`L13`), and off-host encrypted backup destination.**

### Exact deployed candidate & CI reconciliation
- **Deployed app source SHA:** `cb0f22633dd5101d496ad32c52c98153c574391a` (`feat/marketing-core-transformation`)
- **CI runs verified PASS on `cb0f2263`:** ESLint (`49134272715`), Boot Guard (`49134272734`), Build (`49134272814`), Test (`49134272771`), Production Candidate Image (`49134272752`, 40/40 Playwright Chromium E2E), Designer Browser (`49134272753`).
- **Cancelled workflow disposition:** `Designer video acceptance` (`49134272816`) was `CANCELLED` at its 30-minute timeout and is classified `NOT_APPLICABLE_LEGACY` (`designer_edit` & `media_audio_video` disabled by `PRODUCT_PROFILE=MARKETING_CORE`; never treated as PASS).
- **Candidate Artifact `16684588599`:** `1,012,932,791` bytes, ZIP SHA-256 `df78cce1f5159c603d1ef8e2033dc816abdb0ce9ff15bcd1211729f5bbf0db14` (bit-for-bit verified on VPS, 0 bytes written to Windows D:), `SHA256SUMS` (`losa247-studio.tar.gz`) `OK`, Docker config digest `sha256:1c6a1fd43983271dc49392741f5540309e8750def0f6eb1d726c04ff597d4c00` (exact match), Docker 29 containerd OCI manifest ID `sha256:02c4a1ccf2d7bfaca0337270d79cdc83856f0e53c7dac38baae457e5b1511c2d`, OCI label `org.opencontainers.image.revision=cb0f22633dd5101d496ad32c52c98153c574391a`.

### Phase V0–V2 live measurements on `14.225.44.225` (`ubuntu-4vcpu-8gb-1-0dehf`)
- **Host identity:** Ubuntu 26.04 LTS, Kernel `7.0.0-15-generic x86_64`, 4 vCPU (`Xeon Silver 4214`), `7.8 GiB` RAM + `4.0 GiB` swap (`/swapfile`), `96 GiB` ext4 HDD (`100G` `vda`), SSH ED25519 fingerprint `SHA256:mUA4nDI0T1vP+5YdkIY3UjuIKUnVnBcIhrjXDKTGJBA`. Strict SSH PASS for `root` and `losadev` (`uid=1000`, groups `losadev, users` — no sudo, no docker).
- **Runtime & firewall:** Docker `29.1.3` + Compose `v2.40.3` (log rotation `10m × 3`), Caddy `2.6.2`, UFW active (`22/tcp`, `80/tcp`, `443/tcp` ONLY; `4007` bound strictly to `127.0.0.1`; Postgres/Redis/Inngest private).
- **HTTPS & Operator Boundary:** `autofa.losa247.vn` resolves to `14.225.44.225`; Caddy issued valid Let's Encrypt TLS (`https://autofa.losa247.vn/api/health/ready` → `HTTP 200`, `{"status":"ok","dependencies":{"database":{"ok":true},"redis":{"ok":true}}}`). Operator IP allowlist (`1.55.18.189/32` + loopback) active on Caddy while `User` count = `0` to block public scanners (`403`) before Owner bootstrap.
- **Database, Inngest & Restart:** Fresh empty PostgreSQL 17 migrated cleanly (`64` applied migrations, `0` unfinished, `117` public tables). `REDIS=PONG`, `LIVE=200`, `READY=200`, `FRONTEND_AUTH_HTTP=200`, unsigned `POST/GET /api/inngest` → `401 Unauthorized`, authenticated event send `app → inngest` → `HTTP 200` (`01M9R9KW5GMBR7BTVAZ861V3SZ`), signed Inngest function executions `206/200`. Restarting `app` + `inngest` recovered to `READY=200`.
- **Full-stack resource headroom:** Total container RAM `~1.24 GiB` (`app` `1.146 GiB`, `inngest` `48.62 MiB`, `postgres` `40.94 MiB`, `redis` `4.13 MiB`); host available RAM `5.8 GiB / 7.8 GiB`; swap used `80 KiB / 4.0 GiB`; disk post-install `17 GiB / 96 GiB` (**18% used, `80 GiB` free** — peak during transfer+extract was 10%).
- **Phase V6 Isolated Backup & Encrypted Restore Rehearsal:** `backup-production.sh` captured PG17 dump (`2226e9dcbceb6e7cb7fda702bcd083d8026c28ec4fba99be2c743f21dfbc0451`) + uploads tarball + manifest; `restore-postgres.sh` verified SHA-256 and restored cleanly into isolated DB `losa247_restore_verify` (`64` migrations, `117` tables), then dropped the temp DB. Dedicated `age` encryption (`age1ms9nvhqn5w2qxkhyxmjnvctve9ntr7lmxrw36gk8x9llctwece9sdtw6t6`) verified round-trip identical SHA-256 for both `.env.production` (`env.production.age`) and PostgreSQL dump. Off-host transfer destination and key custodian handoff remain open for Owner approval.

## Phase IV baseline and infrastructure · 2026-12-13

### Current hosted source checkpoint · `979b2f39`

The current branch adds the managed Google Drive Picker handoff and Integration Center readiness views. Picker is gated on a verified writable managed root, uses the existing Drive import ledger and reconciliation path, preserves resource keys, rejects stale or unavailable script loading, and exposes Picker configuration with `private, no-store`. Production CSP allows the Google Picker script, API connections and Picker frames. Focused frontend storage tests passed 8/8, Drive connection service tests passed 11/11, targeted ESLint passed, and the worktree is clean. This source is not live-provider acceptance. The latest SHA's Build, Test, ESLint, Boot Guard, Production Candidate Image and final-status runs were still in progress at report time.

The Owner intentionally removed the previous VPS. Infrastructure is
`OWNER_PLANNED_REPROVISIONING`. New-host installation awaits authorization,
measured capacity, authenticated smoke and an encrypted recovery rehearsal for
new business data. [New-host runbook](./09_RUNBOOK_OPERATIONS_AND_RECOVERY.md) · [Owner readiness register](./11_OWNER_HANDOFF.md)

The verified checkpoint `1a34cf9e760314ee208e01bc4552b43fe69f3c8e` is a
documentation-only descendant of runtime source `9dc0e8b4`. Build, Test, ESLint,
Boot Guard and Production Candidate Image passed. Chromium passed 40/40 before
and after checksum-verified hosted reinstall. The checkpoint image ID is
`sha256:2a1711f1a744cd75f0b12310c972c223ec06e4670c48007b6a2ba9557aaa613f`.
Artifact `16656604027` expires 2026-12-18 at 04:50:51 UTC.
[Checkpoint image](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49067399256) · [Checkpoint Test](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49067399289)

Source `0f58773c464406e9c1614f4bfac1fabf8b73cd37` passed 40/40 hosted
Chromium checks before and after reinstall with fresh PostgreSQL 17. The browser
created five replay-safe planning items, checked the producer queues and completed
independent review and manual handoff on one of those items. Candidate artifact
`16662127084` expires 2027-01-12 at 07:15:39 UTC. Image ID
`sha256:b2a965d86e031c567e9c7c0a54ea8c155ed38395e0844b7bf2a6c1cdb1341589`,
archive SHA-256 `3d61e3da4f6cf61f9019a5969d15d7fd8de67a5af7c3ff519ad8ed8e0b40d9cd`.
The separate Test workflow failed to load the new attachment regression because of
a duplicate fixture variable. The follow-up fixes the fixture and requires a fresh run.
[Hosted image and reinstall](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49079839179) · [Test failure](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49079839161)

## Execution realignment on 2026-12-13

**Hosted baseline passed. Production remains NO-GO.** The documentation checkpoint
`fefb44edf9876efafa87d5a43e84b8a4661f6799` rebuilt the preceding source.
Build, ESLint, Boot Guard and Test passed. PostgreSQL 17 passed 25 integration
files with no migration drift. Drive-off Chromium passed 38/38 before and after the
checksum-verified reinstall. The image ID was
`sha256:87d815913422e563a0376b00705b9f09f97b14d2e52da300de14bfc229e50f71`,
at 3,453,074,607 bytes. The archive was 1,012,091,831 bytes. App and Inngest
reached readiness in 31 seconds. Idle app memory was 1.045 GiB.
[Candidate](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49057154002) · [Test](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49057153969)

Source `470845cba4cc2c108bda1189ec3ce2cf037e04d8` restores the link from a saved
brief to its original Research evidence, adds assignee and review status to the
campaign work views, and recovers a lost Drive session-creation response using
the reserved object ID. Focused frontend tests passed 7/7 and backend tests
passed 26/26. Hosted Build, ESLint and Boot Guard passed. Chromium passed the
38 existing checks. The new Research check failed at an assertion that treated
Playwright's `status()` method as a value. That candidate stopped before
packaging and reinstall. The follow-up fixes the assertion, adds two independently
authenticated production assignees, includes immutable brief evidence in bounded
AI text context and handles an AI image upload interrupted before the first chunk.
[Candidate](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49063755767) · [Test](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49063755810)

The current `9dc0e8b41614e79909ad623be2d3de880d0cb7c7` candidate passed Build, ESLint, Boot Guard, Test, Production Candidate Image and Designer Browser. Its 40/40 browser checks passed before and after fresh-install reinstallation with zero page errors and zero HTTP 5xx. The image ID is `sha256:30d87af0f730e510a10cb7da46d082e4808bad4b5f322ed311ce676d02c58743`, image bytes are 3,453,121,254 and transfer archive bytes are 1,012,088,650. App and Inngest readiness was 35 seconds. Research → Brief → Studio and two-account assigned production queues passed in both runs. [Candidate](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49064580787) · [Test](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49064580783)

The V2 and V3 registers cover F01–F72, J01–J15, A01–A40 and all 28 V3 test IDs.
The manual draft and review have isolated browser evidence. Drive readiness,
live image regeneration, the complete hybrid package, native dispatch and
performance-to-learning remain open. The Owner selected hosted CI and fixtures
while the previous VPS is OWNER_PLANNED_REPROVISIONING and the authorized Drive root is being prepared.
[V2 functions](./12_PRODUCT_FUNCTION_CATALOG.csv) · [Journeys](./13_JOURNEY_ACCEPTANCE.md) · [V2 tests](./08_ACCEPTANCE_MATRIX.csv) · [V3 tests](./V3_FUNCTIONAL_TRACEABILITY.csv)

### Worktree and session register

| Checkout or session | Ownership and state |
|---|---|
| `Postmill-marketing-core` | Leader owns integration and CI on `feat/marketing-core-transformation`. Scope Evidence, Research and Production Assignments have closed. Their changes and checks were reconciled in the shared checkout. No local agent-owned processes or additional worktrees remain. |
| `Postmill` | M3 at `c478e42b`. Five tracked modifications and one untracked amendment preserved. The legacy regenerate path sends an empty media array when generation returns text only. Claude aligned the UI to the replaced Post, so retaining attachments would require a change to the write contract as well. The changes have stayed on M3. |
| `Postmill/.claude/worktrees/agent-a72b33df94e5eec6f` | At `21505377`. Thirteen tracked modifications, one migration and two untracked DTOs preserved. `node_modules` totals about 2.90 GB logical size. Cleanup remains pending. |
| Claude project session `b6aa2059-40b6-40db-8757-aadbea739222` | December 12 local time. The transcript records copying uncommitted source to Bizfly, starting development services, multiple backend builds and stopping a frontend build to recover VPS resources. The previous host is now retired by Owner decision, so no further causation or recovery work is planned. |

Drive D had approximately 236 MB free. Work used existing dependencies and no new
worktree. New-host capacity, installation and new-data recovery still
gate deployment. The fresh-install authorization applies to identified old app
data. [Owner decision](./OWNER-DECISION-20261212-FRESH-INSTALL.md) · [Operating runbook](./14_RUNTIME_SLIMMING_AND_CLEAN_DEPLOYMENT.md)

## V3 status on 2026-12-13 at 09:32 UTC+7

**Hosted candidate passed. New-host release remains NO-GO.** The checked source is
`06d4293a5194889814af067495b739ea47c29c02` on `feat/marketing-core-transformation`.
Local and remote HEAD matched at the time of the report. Build, ESLint, Boot Guard,
Designer Browser and Test passed. PostgreSQL passed all 25 integration test files,
including scoped AI caption feedback and managed AI image receipts. Migration
drift reported no difference. [Commit](https://github.com/phamdinhhai/AutoFab-Losa247/commit/06d4293a5194889814af067495b739ea47c29c02) · [Test](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49052786095) · [Boot Guard](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49052785999)

Chromium passed 38/38 before and after checksum-verified installation into empty
PostgreSQL, with zero page errors and zero HTTP 5xx responses. The hosted handoff
walkthrough exercised planning before draft creation, targeted caption feedback,
independent review, ordered media download with exact bytes and idempotent
recording of a manual receipt. The artifact also verified app and Inngest readiness
after restart. [Candidate and browser artifacts](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49052786020)

The image ID is
`sha256:c670d65dca1deb62a6a1656b333c7d9315b4fb49f50ec1948eccccab220a4668`.
Docker image size was 3,453,074,722 bytes and the transfer archive was 1,012,090,759
bytes. App and Inngest reached readiness in 34 seconds. Idle app memory was
1.046 GiB. With managed Drive disabled, the hosted probe uploaded two originals
of 33,560,968 and 67,115,400 bytes concurrently. Authenticated downloads matched
SHA-256, temporary spool cleanup passed and there were no added OOM kills. The
peak sampled app cgroup memory was 1,687,511,040 bytes and the peak sampled upload
spool was 67,115,400 bytes. [Runtime and resource evidence](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49052786020)

V3 source now supports resumable managed uploads and pasted Drive links within the
configured pilot workspace. PostgreSQL retains canonical caption revisions, and
Inngest projects UTF-8 snapshots to Drive. AI caption rework reuses the selected
slot feedback and requires independent review. The managed AI image path settles
the provider charge before storing the verified File. PostgreSQL and fixture tests
cover these contracts. Authorized live runs for Drive and OpenRouter remain pending,
along with Picker, managed subfolder hierarchy, slot-specific image regeneration,
the complete hybrid workflow, and native Meta dispatch and analytics. [V3 requirement status](./V3_FUNCTIONAL_TRACEABILITY.csv)

The previous host returned HTTP 502 and SSH timed out at a historical checkpoint. The Owner subsequently removed that host. No further host recovery is planned.
Deployment of this candidate, host headroom and off-host recovery for new business
data remain open. Verify replacement host capacity and rehearse new-data recovery before onboarding business data. An authorized pilot root
and account are needed for the Drive walkthrough. Live paid AI and Meta execution
have separate authorization. [Fresh installation decision](./OWNER-DECISION-20261212-FRESH-INSTALL.md) · [Runtime runbook](./14_RUNTIME_SLIMMING_AND_CLEAN_DEPLOYMENT.md)

The latest local Claude session on 2026-12-12 used the M3 branch. Its transcript
records a webpack build stopped to free VPS resources. The remaining Claude
worktree dates to 2026-12-08 and still has 16 uncommitted items. Execution policy
blocked recursive deletion of its dependency directory. The Marketing Core work
used the existing checkout, with no additional worktrees. Drive D had about
239 MB free during this check.

## Historical evidence

[Owner decision, 2026-12-12](./OWNER-DECISION-20261212-FRESH-INSTALL.md) supersedes historical old-production backup/restore/rollback blockers. Exact-SHA product and Fresh Installation Acceptance gates remain. Earlier observations below describe their recorded revision and time.

## B0 GitHub Actions

Build 48713426959, ESLint 48713427076, Boot Guard 48713426981, Test 48713427037 and Production Candidate Image 48713426989 passed at B0. Designer Browser 48713427059 failed. Error-context artifacts 16487666953 and 16487461212 show that six export/sell and five Brand Studio tests expected English controls rendered in Vietnamese. The export tests stopped before renderer assertions. Shared Brand Studio and legacy export acceptance remain pending. Editing timed out at 45 minutes, and Designer video 48713426948 was cancelled overall. No suite has been removed.

- [Designer Browser B0](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48713427059)
- [Candidate image B0](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48713426989)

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

## Candidate local checks

Studio and Library Vitest suites passed 10 tests, including pending-save overlap. Frontend TypeScript passed with no emit. Targeted ESLint reported zero errors and two pre-existing media warnings. Checks used the existing checkout's dependency installation because a fresh dependency install ran out of local disk. These results are focused frontend evidence. Browser, PostgreSQL integration, full build and exact-image checks are separate gates.

## Verdict

NO-GO. Exact candidate CI, the channel-free authenticated journey and operational gates are pending.

## Checkpoint C2

C1 efb88155ada1ff7eedb997a6d34fc09ce0e38c61 remains historical. Its Test run 48838875296 failed on a stale layout mock. Its Designer Browser run 48838875425 passed Brand Studio and Export, then failed one Editing assertion that sampled light style twice. The C2 fixture sets and verifies dark mode before asserting the color difference; no assertion was removed.

C2 ce5157fb06fad74bdd11d5fe05434f7cfbaf9e69 ran 21 focused shell/sidebar/mobile unit tests and validated CI healthcheck identity on a disposable PostgreSQL 17 instance. Exact C2 Actions: [Build](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48844623251), [ESLint](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48844623290), [Boot Guard](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48844623499), [Test](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48844623258), [Designer Browser](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48844623233), [Designer Video](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48844623170), [Candidate image](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48844623494). Workflow completion is independent of source progress.

The first C3 admission cut blocks branded studio generation at both the API and library service when PRODUCT_PROFILE=MARKETING_CORE. Controller and service suites passed 34 tests locally. This is a partial admission cut. Designer direct routes, AI Designer, agent and MCP tools, standalone media paths and other job producers still require disposition-specific gates.

## C4 database foundation

On isolated PostgreSQL 17, B0 migrations applied, a synthetic legacy Post with an integration and approval hash was seeded, and the additive ContentDraft migration applied. The database-to-Prisma diff was empty. The legacy Post and approval hash were preserved. SQL exercised a channel-free row, scoped command uniqueness and stale revision predicate. The destructive guard passed and Prisma Client generated into temporary output. No production migration ran. Browser editing, authorized API idempotency, concurrent requests, review and media handoff remain open.

## Checkpoint 02 engineering

The C5 repository text-draft integration test passed on migrated isolated PostgreSQL 17 with an isolated generated Prisma client. It exercises concurrent same-key creation, replay with same material, key reuse with different material or actor, a two-writer revision race, and cross-org draft/brand/campaign access. HTTP RBAC, editor, attachment snapshots, review and handoff remain open. No new migration is included.

Backend scheduler and provider-studio controller tests passed 8/8. Source sync occurrence is stable in Inngest and evaluated in UTC. A durable PostgreSQL claim remains open. The OpenRouter recorded HTTP suite passed 12/12 including authoritative model/prompt and inline media MIME handling. Budget reservation and UNKNOWN reconciliation remain open. No paid provider calls made.

C4 dd48645bf87c4ad1223ddd81599f4ce782fb6391 Build, ESLint, Boot Guard, Designer Browser and Production Candidate Image passed. Full Test was in progress at the checkpoint observation. [Test C4](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48846371318) and [Image C4](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48846372201).

## Integrated text draft checkpoint

- Product Simplification IMPLEMENTED in part. Designer Bulk Create and synchronous bulk preview reject new work under the server profile. First-hop worker dispatch and old batch processing retain their existing contracts. Backend controller 80/80 and focused service 4/4 pass. An existing greater-than-128-MB archive test hit local disk ENOSPC in the full service suite. Broad admission and browser acceptance remain open.
- Unified Content Production INTEGRATED for text create, permalink reopen and revision update. The Studio-only contract is POST /content-drafts and GET/PUT /content-drafts/:id, registered in the authenticated/CSRF controller set with posts permissions. Local unit tests cover replay after response loss in the same editor and edits kept after a stale revision. Real browser CI now creates a channel-free draft and tests a two-editor conflict against the migrated ephemeral database. Results are pending. The Marketing Core Library now merges text drafts and native posts and opens canonical draft IDs in the same Studio editor. Its component test passed. Media, approval and distribution remain separate unaccepted requirements.
- AI Consolidation IMPLEMENTED in part. OpenRouter Media verifies a key with GET /api/v1/key. Recorded HTTP tests pass 18/18. Budget reservation, UNKNOWN reconciliation and live execution remain open.
- Marketing Intelligence IMPLEMENTED in part. Marketing Core content rules consume collected data only and default paused. Focused tests pass 30/30. Durable acquisition claim and evidence-backed workflow remain open.
- Production Operations AUDITED for INCIDENT-DISK-001. At 18:41:33 UTC on 2026-12-11, root had 15,388,672 bytes available, readiness 200. The scoped reclaim manifest awaits explicit approval. No production changes.

Delivery states in 08_ACCEPTANCE_MATRIX.csv track implementation progress separately from test results. INTEGRATED indicates that product layers are wired. ACCEPTED requires the scenario's specified runtime evidence; DEPLOYED requires the exact artifact on Bizfly. No new end-to-end requirement is claimed accepted or deployed at this checkpoint.


## V3 candidate with managed upload disabled

GitHub Actions candidate 37fe9c20520f1b2860efd8559d2fc276a8b242d6 built image
sha256:008632eeed5ae253fa63c99f53923d9c387ada61f04aefb2397896777b7b12ba.
The image was 3,452,364,772 bytes on the runner and the gzip archive was
1,011,888,875 bytes. The app and Inngest became ready in 30 seconds and the
app used 1.055 GiB in the idle sample. The browser passed all 36 checks on
the first run and after reinstalling the checksum-verified artifact from an
empty PostgreSQL database. App and Inngest restarted successfully. Covered
journeys include planning before a draft exists, revision conflict, original
file handoff with independent approval, and the settings state without Drive
credentials. [Exact candidate and fresh-install evidence](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/48999377501)

The isolated PostgreSQL 17 run after that checkpoint applied 61 migrations
and reported no schema drift. It exercised per-slot submission, targeted
feedback, independent approval, preservation of unchanged sibling decisions,
and invalidation of obsolete release material. Hosted CI for those changes
and a Drive-authorized browser run are separate acceptance gates. Bizfly
deployment and new-data recovery approval remain open.

Candidate `274f80f01e9e7d205c348aaef6aea5d35d9064fb` packaged image
`sha256:156473be163c923da0a2511bf1523318f95cb5d01e26562a8fd02293676b8224`.
Hosted Chromium passed 37 checks before and after a checksum-verified install
on empty PostgreSQL, including the planned caption correction and resubmission.
App and Inngest reached readiness in 29 seconds. The app used 1.064 GiB idle and
the image totaled 3,452,972,769 uncompressed bytes. The separate Test workflow
failed one outdated controller field assertion. This candidate used the
transitional Drive-off path. [Browser and reinstall](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49000975857) · [Test](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49000976011)

Candidate `7e71fb4722d2b3bf05ec937b7163c7426bc70bdb` passed Build, ESLint,
Boot Guard, Test with PostgreSQL, and image acceptance. Chromium passed 38/38
before and after checksum-verified reinstallation into empty PostgreSQL.
The planned handoff ran under separate creator and reviewer sessions, with
targeted caption rework, exact ordered media bytes and an idempotent manual
receipt. The image ID was
`sha256:e19089e35cf0e8c8c476709267de61f7ecf7fa27c537a255ef8f52b537014d1e`,
image size 3,452,952,824 bytes and transfer archive 1,012,057,854 bytes. App
and worker readiness took 35 seconds. App idle memory was 1.043 GiB.

The Drive-off probe concurrently uploaded originals of 33,560,968 and
67,115,400 bytes and compared each authenticated download by size and SHA-256.
It measured an application cgroup peak sample of 1,687,560,192 bytes and a
peak temporary upload spool sample of 66,060,288 bytes. It observed both
uploads in flight, no added OOM kills and temporary file cleanup. These are
hosted results. New-host capacity, crash cleanup on the transitional upload route,
and authorized Drive operation remain open. [Candidate and artifacts](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49007296743) · [Test](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49007296810)
