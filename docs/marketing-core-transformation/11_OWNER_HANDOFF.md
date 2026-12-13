# Owner handoff

Infrastructure state is **OWNER_PLANNED_REPROVISIONING**. The previous VPS was intentionally removed. Its old SSH, HTTP, disk and container observations are historical evidence only. Follow the [new-host runbook](./09_RUNBOOK_OPERATIONS_AND_RECOVERY.md) after the replacement environment is supplied.

The Phase IV baseline on `feat/marketing-core-transformation` is runtime source candidate `9dc0e8b41614e79909ad623be2d3de880d0cb7c7` and documentation checkpoint `1a34cf9e760314ee208e01bc4552b43fe69f3c8e`. The hosted rebuild at the documentation checkpoint passed 40/40 browser checks before and after fresh install. Its artifact `16656604027` expires on 2026-12-18 at 04:50:51 UTC. Stage the verified bytes in approved off-host storage before expiry or run the exact-source rebuild path and record the resulting image identity and evidence. Use hosted or authorized staging storage for the 1 GB transfer. [Candidate and checksums](https://github.com/phamdinhhai/AutoFab-Losa247/actions/runs/49067399256)

## Owner readiness register

| ID | Owner input | Blocked journey | Work that continues |
|---|---|---|---|
| O01 | New VPS address, capacity, OS and operator access | New-host deployment and live smoke | Hosted candidate and fixtures |
| O02 | DNS/TLS authority for the approved hostname | Public HTTPS and OAuth callback | Private acceptance origin |
| O03 | Local disk recovery or approved staging storage | Artifact load and backup staging | Keep bytes in hosted CI, rebuild later |
| O04 | Google Cloud web OAuth client, Drive API and Picker setup | Drive connection and Picker | **OWNER_READY** · Live connection verification pending execution |
| O05 | Private Drive pilot account, root folder and organization ID | Managed uploads, snapshots and AI image custody | **OWNER_READY** · Root connection and probe pending execution |
| O06 | OpenRouter credential and spend ceiling | Live AI text/image | **OWNER_READY** · Provider verification and bounded execution pending |
| O07 | Meta App/Page and operation-specific authorization | Native Page publish and analytics | **OWNER_READY** · Token/Page verification and live operation pending |
| O08 | Authorized research source credentials | Live multi-source research | Manual evidence imports |
| O09 | Pilot users and roles | Multi-user UAT | Two-account hosted assignment |
| O10 | Redacted UAT records and expected outcomes | Internal production UAT | Synthetic journeys |
| O11 | Private backup destination, encryption recipient and custodian | New-data recovery gate | Synthetic restore rehearsal |
| O12 | Disposition of Claude worktree and uncommitted changes | Cleanup or merge | Preserve frozen worktree |
| O13 | Artifact retention or exact rebuild decision | Installation after artifact expiry | Hosted exact rebuild |

## Provider readiness state

| Capability | Owner state | Engineering state | Target Next State |
|---|---|---|---|
| Google credential preparation | OWNER_READY | Implementation complete (OAuth, root select/probe, 6 managed folders, quota, disconnect, Studio+Settings Picker) · Not yet `CONFIGURED` on new VPS | `CONFIGURED` → `CONNECTION_VERIFIED` (L01–L05) |
| Google Picker preparation | OWNER_READY | Implementation complete (Settings + Studio Media Selector, `private, no-store`, CSP enabled) · Not yet `CONFIGURED` on new VPS | `CONFIGURED` → `LIVE_JOURNEY_ACCEPTED` (L02) |
| Meta credential preparation | OWNER_READY | Implementation complete (OAuth + Admin manual User/Page token verify & bind + read-only sync + controlled binary Page publish + metrics sync) · Not yet `CONFIGURED` on new VPS | `CONFIGURED` → `CONNECTION_VERIFIED` (L09–L12) |
| Meta User Token | AVAILABLE | Admin token verification & Page discovery endpoint/UI ready; live check pending execution | `CONNECTION_VERIFIED` (L09–L10) |
| Meta Page Token | AVAILABLE | Admin token binding, read-only sync & controlled publish admission ready; live check pending execution | `CONNECTION_VERIFIED` → `LIVE_JOURNEY_ACCEPTED` (L09–L12) |
| OpenRouter credential preparation | OWNER_READY | Implementation complete (bounded-key test, verified text/image model catalog, budget cap, usage receipts, org reconciliation, `useAiActive` fix) · Not yet `CONFIGURED` on new VPS | `CONFIGURED` → `CONNECTION_VERIFIED` (L06–L07) |
| Live provider verification (L01–L13) | PENDING_EXECUTION | Executable harness ready at `tools/ops/live-acceptance-suite.mjs` & [LIVE_ACCEPTANCE_L01_L13.md](./LIVE_ACCEPTANCE_L01_L13.md) · Not `LIVE_JOURNEY_ACCEPTED` | `LIVE_JOURNEY_ACCEPTED` |
| Previous VPS | REMOVED_BY_OWNER | No recovery action | — |
| New production VPS | PENDING_PROVISIONING | Production deployment blocked · Verdict remains `NO-GO` (`PRODUCTION_READY` not met) | Provision VPS + HTTPS + Off-host backup |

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
