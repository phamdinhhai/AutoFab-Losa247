# Live Provider Acceptance Runbook (L01–L13)

This runbook defines the executable acceptance scenarios for live Google Drive, Google Picker, OpenRouter, and Meta Facebook verification on an authorized production deployment.

## Acceptance State Model

Every capability progresses strictly through five evidence-backed states:

`OWNER_READY` → `CONFIGURED` → `CONNECTION_VERIFIED` → `LIVE_JOURNEY_ACCEPTED` → `PRODUCTION_READY`

Synthetic fixtures, unit tests, and mocked CI runs prove contract correctness only; they **never** advance a capability past `CONFIGURED` into `CONNECTION_VERIFIED` or `LIVE_JOURNEY_ACCEPTED`.

## Executable Harness (Hardened Staged Execution — Phase V4)

Unrestricted single-command full-suite execution is disabled. Always run bounded stages (`A` through `F`) with an explicit `--org-id`, explicit `--meta-integration-id` (never implicit first-Page selection), stable operation keys (`--op-key-*`) to prevent duplicate charges or duplicate external posts on rerun, and a restricted `chmod 600` session file (`--session-file`) so cookies and CSRF tokens never enter shell history or reports:

```bash
# Stage A — Readiness and connection verification (zero mutations, zero spend)
node tools/ops/live-acceptance-suite.mjs \
  --stage=A \
  --base-url=https://autofa.losa247.vn \
  --org-id="<ORG_ID>" \
  --meta-integration-id="<FACEBOOK_INTEGRATION_ID>" \
  --session-file=/root/.losa247-session.json \
  --out=stage-a-readiness.json

# Stage B — L01–L05 real Google Drive workflows (requires --confirm-drive-write + stable op key)
node tools/ops/live-acceptance-suite.mjs \
  --stage=B --confirm-drive-write --op-key-drive-upload="pilot20261214" \
  --base-url=https://autofa.losa247.vn --org-id="<ORG_ID>" \
  --session-file=/root/.losa247-session.json --out=stage-b-drive.json

# Stage C — L06–L08 OpenRouter text & image + hybrid queues (requires Owner spend approval)
node tools/ops/live-acceptance-suite.mjs \
  --stage=C --confirm-paid --op-key-text="pilot20261214t1" --op-key-image="pilot20261214i1" \
  --base-url=https://autofa.losa247.vn --org-id="<ORG_ID>" \
  --session-file=/root/.losa247-session.json --out=stage-c-ai.json

# Stage D — L09–L10 Meta verification and read-only synchronization
node tools/ops/live-acceptance-suite.mjs \
  --stage=D --base-url=https://autofa.losa247.vn --org-id="<ORG_ID>" \
  --meta-integration-id="<FACEBOOK_INTEGRATION_ID>" \
  --session-file=/root/.losa247-session.json --out=stage-d-meta-ro.json

# Stage E — L11 controlled Facebook publishing (requires explicit Owner test-publish authorization)
node tools/ops/live-acceptance-suite.mjs \
  --stage=E --confirm-publish --op-key-publish="pilot20261214p1" \
  --base-url=https://autofa.losa247.vn --org-id="<ORG_ID>" \
  --meta-integration-id="<FACEBOOK_INTEGRATION_ID>" \
  --approved-draft-id="<DRAFT_ID>" --approved-review-id="<REVIEW_ID>" \
  --session-file=/root/.losa247-session.json --out=stage-e-publish.json

# Stage F — L12–L13 verified metrics and performance learning (L13 strictly fenced on L12 provenance)
node tools/ops/live-acceptance-suite.mjs \
  --stage=F --op-key-brief="pilot20261214b1" \
  --base-url=https://autofa.losa247.vn --org-id="<ORG_ID>" \
  --approved-draft-id="<DRAFT_ID>" --approved-review-id="<REVIEW_ID>" \
  --session-file=/root/.losa247-session.json --out=stage-f-learning.json
```

Pass `--require-accepted` to enforce a non-zero exit code whenever any mandatory journey scenario in the stage is not `ACCEPTED` (`READINESS_ONLY`, `SKIPPED`, `BLOCKED`, or `FAILED`).

## Scenario Matrix (L01–L13)

| ID | Scenario | Endpoints / UI Surfaces | Safety Gate | Current Engineering State |
|---|---|---|---|---|
| **L01** | Google OAuth connection | `POST /settings/storage/drive/oauth/start`, `oauth/complete`, `root/prepare`, `root/select`, `folders/initialize`, Integration Center & Drive Settings | Authorized pilot account & private My Drive root | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L02** | Google Picker and authorized Drive import | `GET /settings/storage/drive/picker/config`, `POST /files/drive-uploads/imports`, `PUT .../advance` (Settings + Studio Media Selector) | Verified writable root + Picker API Key + Project Number | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L03** | Original image and video upload to managed Drive | `POST /files/drive-uploads`, `PUT /files/drive-uploads/:commandId/chunk` | `DRIVE_MANAGED_UPLOAD_ENABLED=true` for pilot org | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L04** | Private preview, byte verification and download | `GET /files/drive-uploads/originals/:id`, `GET /content-drafts/:id/attachments/:fileId` | Authenticated org member + SHA-256 readback match | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L05** | Drive revoke, reconnect and failure reconciliation | `DELETE /settings/storage/drive/connection`, `POST .../oauth/start`, `PUT /files/drive-uploads/:commandId/reconcile` | Preserves customer Drive files; references stay fenced until reconnect | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L06** | OpenRouter text generation with verified context | `PUT /settings/ai/config/openrouter`, `POST .../test`, `PUT /settings/ai/budget`, `POST /content-drafts/:id/ai-suggestions` | Bounded OpenRouter key + org budget cap + `--confirm-paid` | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L07** | OpenRouter text-to-image with managed Drive storage | `POST /content-drafts/ai-images`, `POST /content-drafts/ai-executions/:id/reconcile-org` | Bounded key + verified Drive root + `--confirm-paid` | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L08** | Human, AI and hybrid production workflows | `GET /content-drafts/reviews?queue=ALL\|HUMAN\|AI\|HYBRID\|PACKAGE\|CHANGES_REQUESTED`, Studio component slots (TEXT + AI IMAGE) | Independent four-eyes reviewer enforcement | Hosted PG/browser verified (Drive-off); Live Drive+AI pending |
| **L09** | Meta User Token and Page Token verification | `POST /integrations/meta/token/verify`, `POST /integrations/meta/token/connect`, `POST /integrations/meta/:id/verify` | Admin `channels:manage`; redacted diagnostics only (zero raw token echo) | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L10** | Authorized Page discovery and read-only synchronization | `POST /integrations/meta/:id/read-only-sync` | Read-only Graph API v25.0 GET calls only; zero Page mutations | `OWNER_READY` · Implementation complete · Live pending new VPS |
| **L11** | Target-approved Facebook Page publishing | `POST /integrations/meta/drafts/:draftId/reviews/:reviewId/publish` | Approved final package + current revision + verified binary byte stream + `confirmPublish: true` + `--confirm-publish` | `OWNER_READY` · Implementation complete · Live pending explicit publish authorization |
| **L12** | Remote publication receipt and performance metrics | `POST /integrations/meta/drafts/:draftId/reviews/:reviewId/metrics/sync` | `PROVIDER_VERIFIED` receipt required; distinguishes `null` unavailable from `0` | `OWNER_READY` · Implementation complete · Live pending L11 |
| **L13** | Performance-to-learning-to-brief workflow | `POST /content-briefs` (`reviewIds` + `performanceNotes`), `POST /content-briefs/:id/draft` | Verified published receipt in same org | Implementation complete · Live pending L12 |
