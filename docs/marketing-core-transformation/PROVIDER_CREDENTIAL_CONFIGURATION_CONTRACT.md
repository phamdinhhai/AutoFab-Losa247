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

The existing channel OAuth flow uses the organization channel configuration and
the provider adapter. App-level fallback configuration is limited to channels.

```text
FACEBOOK_APP_ID
FACEBOOK_APP_SECRET
FACEBOOK_CONFIG_ID (only for Facebook Login for Business when required)
```

The default callback is `<FRONTEND_URL>/integrations/social/facebook`. OAuth
and token data are encrypted by the existing channel credential infrastructure.
The Integration Center must verify the connected identity, token scopes, Page
binding and expiry before read-only sync. Publishing requires a separate
operation authorization and a current target-specific approval. User and Page
tokens must never appear in logs, client diagnostics or CI artifacts.

## Evidence requirements

Every live transition records organization, actor, provider, capability,
verification time, redacted status, expiration/reconnect state and the relevant
acceptance ID. Secrets are accepted only through the authenticated UI or a
restricted deployment secret store. They are never accepted through prompts,
source control, pull-request CI or unprotected files.
