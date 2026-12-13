# Provider credential configuration contract

This contract records the single credential path for the Phase IV live
integrations. `OWNER_READY` means the Owner has prepared the required input.
It does not mean the provider is configured, verified or accepted live.

## State model

```text
OWNER_READY → CONFIGURED → CONNECTION_VERIFIED → LIVE_JOURNEY_ACCEPTED → PRODUCTION_READY
```

Each transition requires evidence in PostgreSQL/audit records or a redacted
live acceptance record. A fixture or recorded provider response cannot advance a
live state.

## Google Drive and Picker

Deployment configuration uses the existing environment contract.

```text
GOOGLE_DRIVE_OAUTH_CLIENT_ID
GOOGLE_DRIVE_OAUTH_CLIENT_SECRET
GOOGLE_DRIVE_PICKER_API_KEY
GOOGLE_DRIVE_PICKER_APP_ID
DRIVE_MANAGED_PILOT_ORGANIZATION_ID
DRIVE_MANAGED_UPLOAD_ENABLED=false|true
```

`GOOGLE_DRIVE_OAUTH_CLIENT_SECRET` remains server-only. The OAuth callback is
`<FRONTEND_URL>/settings/storage/drive/callback`. The backend stores the
encrypted refresh grant in the organization-scoped `StorageProviderConfig`.
Redis stores the one-use OAuth verifier for 600 seconds. The UI never receives
the refresh token.

`DRIVE_MANAGED_PILOT_ORGANIZATION_ID` is the Losa247 organization ID, including
when the connected Google account is a personal My Drive account. The managed
upload flag is enabled only after the root probe returns `WRITABLE`.

Picker configuration is requested from the authenticated
`GET /settings/storage/drive/picker/config` route. The response contains a
short-lived access token, the browser-restricted Picker developer key, project
number and verified root ID. It never contains a refresh token. The selected
file IDs must be passed to the existing Drive import and verification path. A
Picker selection alone does not create a managed File or grant publication
readiness.

## OpenRouter

OpenRouter is configured only through the authenticated organization AI settings
routes.

```text
GET    /settings/ai/providers
GET    /settings/ai/config
PUT    /settings/ai/config/:identifier
POST   /settings/ai/config/:identifier/test
DELETE /settings/ai/config/:identifier
GET    /settings/ai/budget
PUT    /settings/ai/budget
```

The API key is entered through the UI and encrypted into `AIOrgProviderConfig`.
There is no OpenRouter environment fallback. The operator selects verified text
and image models, sets a bounded budget and runs the provider test before a
live call. `AIExecution` is the only usage ledger. Provider receipts and Drive
storage receipts remain separate. A storage failure never repeats a paid
provider request automatically.

## Meta/Facebook

The Integration Center supports both OAuth channel connection and an admin-only
verified manual token flow (`@RequirePermission('channels', 'manage')`, CSRF +
throttle protected, `Cache-Control: private, no-store`). App-level fallback
configuration is limited to channels.

```text
FACEBOOK_APP_ID
FACEBOOK_APP_SECRET
FACEBOOK_CONFIG_ID (only for Facebook Login for Business when required)
```

Admin token and channel verification routes (redacted diagnostics only — raw
tokens are never echoed, logged, or stored in audit details):

```text
POST /integrations/meta/token/verify
POST /integrations/meta/token/connect
POST /integrations/meta/:id/verify
POST /integrations/meta/:id/read-only-sync
POST /integrations/meta/drafts/:draftId/reviews/:reviewId/publish
POST /integrations/meta/drafts/:draftId/reviews/:reviewId/metrics/sync
```

The default OAuth callback is `<FRONTEND_URL>/integrations/social/facebook`.
OAuth and manual Page tokens are encrypted at rest through the existing native
`IntegrationRepository` encryption path. Publishing requires an approved final
package review at the current draft revision, exact SHA-256 verified attachment
bytes streamed directly to Meta Graph API (never public Drive links), and
explicit `confirmPublish: true` confirmation.

## Google Drive Operations

```text
GET    /settings/storage/drive/connection
POST   /settings/storage/drive/oauth/start
POST   /settings/storage/drive/oauth/complete
POST   /settings/storage/drive/root/prepare
POST   /settings/storage/drive/root/select
POST   /settings/storage/drive/folders/initialize
DELETE /settings/storage/drive/connection
GET    /settings/storage/drive/picker/config
```

Disconnecting revokes the stored OAuth grant from `StorageProviderConfig` and
marks the connection `DRIVE_DISCONNECTED` without deleting customer Drive
files. Existing file references stay protected and inaccessible until reconnect.

## OpenRouter Studio Operations

```text
GET  /content-drafts/ai-models
GET  /content-drafts/ai-models/catalog
PUT  /content-drafts/ai-models
GET  /content-drafts/ai-executions
POST /content-drafts/ai-executions/:id/reconcile-org
```

`POST /settings/ai/config/openrouter/test` inspects `/api/v1/key` and returns
redacted `boundedKeyReady`, `limitUsd`, `limitRemainingUsd`, and
`isManagementKey` diagnostics alongside connectivity status.

## Evidence requirements

Every live transition records organization, actor, provider, capability,
verification time, redacted status, expiration/reconnect state and the relevant
acceptance ID. Secrets are accepted only through the authenticated UI or a
restricted deployment secret store. They are never accepted through prompts,
source control, pull-request CI or unprotected files.
