# Owner handoff

Infrastructure state is **HOST_VERIFIED — PHASE V1 INSTALLATION IN PROGRESS** on the replacement Bizfly Cloud VPS `14.225.44.225` (`ubuntu-4vcpu-8gb-1-0dehf`, 4 vCPU, 8 GB RAM + 4 GB swap, 100 GB ext4 HDD, Ubuntu 26.04 LTS). The previous VPS (`14.225.29.61`) was intentionally removed and is never accessed.

The Phase V verified baseline on `feat/marketing-core-transformation` is **`cb0f22633dd5101d496ad32c52c98153c574391a`**. Hosted Linux CI passed ESLint (`49134272715`), Boot Guard (`49134272734`), Build (`49134272814`), Test (`49134272771`), Production Candidate Image (`49134272752`, 40/40 Chromium E2E before & after fresh-DB reinstall), and Designer Browser (`49134272753`). Legacy workflow `Designer video acceptance` (`49134272816`) was `CANCELLED` at its 30-minute timeout and is recorded as **NOT_APPLICABLE_LEGACY** (`designer_edit` and `media_audio_video` are disabled by `PRODUCT_PROFILE=MARKETING_CORE`; never classified as PASS). Production Candidate Artifact **`16684588599`** (`1,012,932,791` bytes, ZIP SHA-256 `df78cce1f5159c603d1ef8e2033dc816abdb0ce9ff15bcd1211729f5bbf0db14`, Docker image ID `sha256:1c6a1fd43983271dc49392741f5540309e8750def0f6eb1d726c04ff597d4c00`, expires `2027-01-12T16:40:42Z`).

## Owner readiness register

| ID | Owner input | Blocked journey | Current status |
|---|---|---|---|
| O01 | New VPS address, capacity, OS and operator access | New-host deployment and live smoke | **HOST_VERIFIED** (`14.225.44.225`, `ubuntu-4vcpu-8gb-1-0dehf`, root & `losadev` strict SSH verified) |
| O02 | DNS/TLS authority for `autofa.losa247.vn` | Public HTTPS & OAuth callbacks | **ACTION REQUIRED** — DNS A-record currently still resolves to removed IP `14.225.29.61` (update to `14.225.44.225`) |
| O03 | Artifact transfer without Windows D: drive pressure | Artifact load & staging | **RESOLVED** — Direct VPS transfer of artifact `16684588599` (0 bytes on Windows D:) |
| O04 | Google Cloud web OAuth client, Drive API and Picker setup | Drive connection and Picker | **OWNER_READY** · Pending secure `.env.production` delivery & OAuth consent |
| O05 | Private Drive pilot account, root folder and organization ID | Managed uploads, snapshots and AI image custody | **OWNER_READY** · Pending OAuth + root probe on new VPS |
| O06 | OpenRouter credential and bounded spend approval | Live AI text/image (`L06`–`L07`) | **OWNER_READY** · Pending workspace entry & Stage C spend authorization |
| O07 | Meta App/Page and exact test-publish authorization | Native Page publish and analytics (`L09`–`L13`) | **OWNER_READY** · Pending workspace entry & Stage E publish authorization |
| O08 | Authorized research source credentials | Live multi-source research | Manual evidence imports & authorized sources |
| O09 | Pilot users and roles (distinct producer & reviewer) | Multi-user UAT | Pending pilot roster |
| O10 | Redacted UAT records and expected outcomes | Internal production UAT | Synthetic journeys on new VPS |
| O11 | Off-host encrypted backup destination & `age` recipient | New-data recovery gate (V6) | **ACTION REQUIRED** — Approve off-host private bucket/target & key custodian |
| O12 | Disposition of Claude worktree and uncommitted changes | Cleanup or merge | Frozen worktree preserved untouched |
| O13 | Durable private release registry (e.g., GHCR private) | Retention beyond `2027-01-12` | **ACTION REQUIRED** — Approve private GHCR/registry retention |

## Provider readiness state

| Capability | Owner state | Engineering state | Target Next State |
|---|---|---|---|
| Google credential preparation | OWNER_READY | Ready for `.env.production` onboarding on `14.225.44.225` | `CONFIGURED` → `CONNECTION_VERIFIED` (Stage A/B) |
| Google Picker preparation | OWNER_READY | Ready for `.env.production` onboarding (`GOOGLE_DRIVE_PICKER_API_KEY`, `GOOGLE_DRIVE_PICKER_APP_ID`) | `CONFIGURED` → `LIVE_JOURNEY_ACCEPTED` (L02) |
| Meta credential preparation | OWNER_READY | OAuth + Admin manual User/Page token verify & bind + read-only sync + controlled multi-Page/scheduled publish ready | `CONFIGURED` → `CONNECTION_VERIFIED` (Stage D) |
| Meta User Token | AVAILABLE | Ready for live verification in Integration Center | `CONNECTION_VERIFIED` (L09–L10) |
| Meta Page Token | AVAILABLE | Ready for live verification & Stage E controlled publish | `CONNECTION_VERIFIED` → `LIVE_JOURNEY_ACCEPTED` (L09–L12) |
| OpenRouter credential preparation | OWNER_READY | Ready for workspace AI configuration (no env fallback) + Stage C bounded execution | `CONFIGURED` → `CONNECTION_VERIFIED` (Stage C) |
| Live provider verification (L01–L13) | PENDING_EXECUTION | Hardened staged runner (`--stage=A..F`, `--session-file`, `--org-id`, explicit `--meta-integration-id`, stable `--op-key-*`) ready at `tools/ops/live-acceptance-suite.mjs` | `LIVE_JOURNEY_ACCEPTED` |
| Previous VPS (`14.225.29.61`) | REMOVED_BY_OWNER | No recovery action | — |
| Replacement VPS (`14.225.44.225`) | OWNER_PROVISIONED | **HOST_VERIFIED** · Docker 29.1.3 + Caddy 2.6.2 + 4G swap + UFW (22/80/443) installed | `V1 INSTALLED` → `V2 FOUNDATION_VERIFIED` |

For Google Drive, enable the Drive API and configure consent and a Web OAuth client for the approved HTTPS origin. Register `https://<approved-hostname>/settings/storage/drive/callback`, derived from `FRONTEND_URL`. Supply `GOOGLE_DRIVE_OAUTH_CLIENT_ID` and `GOOGLE_DRIVE_OAUTH_CLIENT_SECRET` through `.env.production`. Authorize the pilot account in the app, verify the private managed root and match `DRIVE_MANAGED_PILOT_ORGANIZATION_ID` to the pilot workspace before setting `DRIVE_MANAGED_UPLOAD_ENABLED=true`. Current Drive OAuth requests the `drive.file` scope. The Picker path is implemented and requires `GOOGLE_DRIVE_PICKER_API_KEY` plus the Google Cloud project number in `GOOGLE_DRIVE_PICKER_APP_ID`. The UI only opens Picker after a writable managed root probe and imports selected files through the existing verified managed-copy pipeline. Live Picker authorization remains pending.

For Facebook Page authorization, the default channel OAuth redirect is `https://<approved-hostname>/integrations/social/facebook`. A saved per-org `redirectUri` takes precedence. Configure the app through the organization channel settings or the deployment fallback `FACEBOOK_APP_ID` and `FACEBOOK_APP_SECRET`. Research collection has independent authorization and requires `FB_COLLECTOR_SECRET` when enabled. Configure OpenRouter through the workspace AI provider settings and supply a budget ceiling and authorized operations for live acceptance. [Provider contract](./07_PROVIDER_CAPABILITY_MATRIX.csv)

Credentials must be entered through the restricted deployment secret path. The Owner should provide scopes, identities, host access and budgets through secure channels. Raw secrets do not belong in chat, Git or logs.

The Owner waives backup or recovery of the removed host because it contained no
important business data. Before meaningful new business use, establish encrypted
off-host PostgreSQL and asset recovery with recorded RPO/RTO, retention and an
isolated restore. Keep public registration disabled and retain the operator access
boundary through bootstrap and internal UAT. Production remains **NO-GO** until
the replacement host and these gates have evidence. Use
[PHASE_IV_OWNER_INPUT_TEMPLATE.env.example](./PHASE_IV_OWNER_INPUT_TEMPLATE.env.example)
for the non-secret input checklist.
