# Google Drive custody for Marketing Core

V3 governs new media and text projections. PostgreSQL retains drafts, revisions, plans, decisions and receipts. A storage connection belongs to one organization and keeps its encrypted grant in `StorageProviderConfig`. The kernel adapter must expose private object identity and streaming through `FileService`. The existing folder resolver must not redirect an already stored original to a different account when a folder moves or the default changes. Bind each managed object to its verified connection and Drive file ID.

Use the Google web authorization code flow with PKCE and one-use state bound to the initiating user and organization. Request offline access and `drive.file`. A successful OAuth exchange establishes a grant. Activate the default root only after checking identity and permissions and verifying a write and read against an isolated probe. Picker grants apply to selected resources. Customer files and managed files remain private. Reconnect requires verifying the same account and root or explicitly migrating.

The provider package contains the first read-side implementation. It converts supported links into opaque file IDs, checks Google metadata with a caller-supplied access token, hashes a bounded stream and checks the Drive version again. The source verification result describes that read. A final review or dispatch must bind actual managed bytes and must pin or reverify them before delivery. Google native documents, folders and shortcuts are outside the media reader.

For managed writes, record an intent and expected Drive object ID before upload. Keep business state, asset references and upload receipts in PostgreSQL. A lost response triggers reconciliation against the expected object and finalization checks. The same command with a different request hash conflicts. Stream resumable uploads with bounded memory and retain the original. Validate MIME signatures, size and usage during finalization. Record 404 as inaccessible until reconciled. Never delete an imported source. Write text snapshots as retryable projections of canonical revisions. A failed projection preserves the draft and can block dispatch according to the workspace policy.

Settings can authorize one Drive account per organization. The OAuth code verifier is bound to
the initiating account and organization and consumed atomically. The grant is encrypted in
`StorageProviderConfig`. Reconnecting with a different Google account is denied. The folder
setup action reserves the Google file ID in that row before creating the private folder so a
repeat after an uncertain response checks the same ID.

The production redirect is `<FRONTEND_URL>/settings/storage/drive/callback`. Configure
`GOOGLE_DRIVE_OAUTH_CLIENT_ID` and `GOOGLE_DRIVE_OAUTH_CLIENT_SECRET` through server deployment
settings. Enable Drive API and consent for the deployment in Google Cloud.

The folder check requires a private My Drive root and verifies create, streamed SHA-256 readback, and cleanup in
`.losa247-storage-checks` under the managed root. The encrypted connection records the test
folder and pending file identities before Drive writes. Retries look up those IDs. The
service deletes only its own marked test file under that folder and requires Drive to
confirm the delete. If deletion is uncertain (including an inaccessible file after a lost
delete response), the pending identity is retained for reconciliation, and the root remains
unverified. A readable folder without write permission is shown as read-only. A successful
probe verifies the root for setup only. The internal kernel preview supports reading pinned originals through `FileService`.
An explicit organization-scoped connection and a successful root probe are required.
This first capability only accepts direct children stamped with the managed root ID.
The opaque locator pins Drive ID, version, size and SHA-256. The reader verifies the
stream and rechecks provider metadata before returning EOF. Review/download must use
the existing verified staging boundary.

With the managed upload flag enabled in Marketing Core, the Studio file picker
streams 4 MiB chunks to the server. The browser hashes the file in slices before
sending the command. The PostgreSQL MultipartUpload row pins the command,
organization, actor, root and expected Drive file ID. The server persists the
encrypted resumable session and uncertain state before side effects. It confirms
the provider's range before continuing. A File row is committed only after a
streamed readback verifies MIME, byte length and SHA-256. Progress never exposes
a resumable session URL. Unknown results must be reconciled using the same
command. Set `DRIVE_MANAGED_PILOT_ORGANIZATION_ID` to the exact workspace ID and
`DRIVE_MANAGED_UPLOAD_ENABLED=true` for an authorized isolated test. The deployment
defaults to disabled.

Uploads currently use marked, private direct children of the managed root.
Studio can attach acquired files and reads their verified bytes over the existing
private review path. Studio can import a pasted Google Drive link when the pilot
connection can download and copy the source. The import checks the source before
commit and writes a private managed copy against the same resumable command. If
access is lost or the original changes during import, the file is held out of the
library. Picker selection now uses the same verified-copy path and carries a
resource key when Google returns one. Live Picker authorization, the full folder
hierarchy, video Range and signed publishing have separate acceptance gates.

The Inngest worker writes UTF-8 caption snapshots for saved, submitted, approved
and manually reported revisions under the private managed root. Each operation uses
the existing upload ledger and stores its Drive receipt against the canonical draft
revision. Snapshot exports do not appear in the media library. An outage leaves
the draft in PostgreSQL and Studio shows the state of the saved revision. The pilot
queues saved revisions before connection and the worker waits for a verified writable
root before claiming them. A workspace policy to enforce required Drive snapshots at
dispatch remains open.

In the pilot, image generation checks the root, writable grant and configured upload
capacity before paid dispatch. The existing AI execution ledger settles provider cost
before a bounded image buffer enters the managed upload flow. The application records
the verified File separately against the same execution and upload command. Where Drive
cannot confirm the write, reconciliation checks the existing object and session. If
the result bytes have been lost and Drive confirms the upload is incomplete, a user
can explicitly run a new generation at a new cost.

References: [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), [OAuth web servers](https://developers.google.com/identity/protocols/oauth2/web-server), [Upload file data](https://developers.google.com/workspace/drive/api/guides/manage-uploads), [Download files](https://developers.google.com/workspace/drive/api/guides/manage-downloads).
