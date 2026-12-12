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
command. The default flag is off until an approved My Drive test passes.

Uploads currently use marked, private direct children of the managed root.
Studio can attach acquired files and reads their verified bytes over the existing
private review path. Other ingestion paths and the default workspace storage
setting still need integration. Picker, pasted-link managed copies, full folder
hierarchy, video Range and signed publishing have separate acceptance gates.

References: [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), [OAuth web servers](https://developers.google.com/identity/protocols/oauth2/web-server), [Upload file data](https://developers.google.com/workspace/drive/api/guides/manage-uploads), [Download files](https://developers.google.com/workspace/drive/api/guides/manage-downloads).
