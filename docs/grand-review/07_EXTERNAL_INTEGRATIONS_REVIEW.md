# External integrations and acquisition — AS-IS

Baseline `56bac3870037a3e07788c02594c631090f5bd366`; comparison upstream `21505377e1fdb4560b26856d86c9ab19465953c4`. Source verified; no external collection, publication, credential use or runtime was performed. “Official” and “unofficial” describe implementations, not acceptance decisions.

## Exhaustive registered provider inventory

[provider-registry.json](evidence/provider-registry.json) contains all **193 modules in 165 registered packages**: AI 31, auth 10, comms 5, contentpack 4, email 7, media 37, payments 4, shortlink 20, social 45, storage 14, VPN 16. Identities from `libraries/providers/PROVIDERS_INVENTORY.md` were independently reconciled against `apps/backend/src/providers.generated.ts` imports/spreads and source declarations: 182 literal manifests plus 11 `makeS3StorageModule` factory instances. The reproducible source-only extraction script is included. Each row records manifest source, lifecycle, registration, flags, literal credential field names/scopes and social capability flags. Empty literal fields do not prove a provider needs no credentials: inherited/dynamic fields require following its base class. This does not execute provider construction or prove individual APIs currently work.

Only Facebook auth/social and the shared Instagram family have provider implementation changes versus pinned upstream (`git diff 21505377 HEAD -- libraries/providers`); most breadth is valuable inherited code. Package-level tests exist for 140 of 165 packages per inventory, not current test-run evidence. Beta/verified badges default to verified and cannot establish L5.

Social read/publish/comment/analytics/media/refresh/watchlist differences are explicitly represented by `kernel/src/domains/social-capabilities.ts:PROVIDER_CAPABILITIES` and per-provider adapters; copied into the registry JSON. An analytics flag can mean post-only (Reddit) and should not be marketed as full account analytics. Account selection, OAuth scopes, webhook support and token behavior differ per provider; the common interface alone is insufficient proof of feature parity. All providers remain individually live-unverified.

Credentials resolve through `IntegrationManager.getClientInformation`: per-org encrypted channel configuration wins; request-time env application credentials are channels-only fallback. AI and short-link configuration must not acquire that fallback. Auth configuration is platform-read-only from the separate admin application. Email/payments are environment-selected. Storage includes local and S3-compatible providers; free-stock browsers are intentionally outside stored versioned config. VPN egress is optional and does not create authorization to access data.

## Facebook-first surface

`libraries/providers/facebook/src/v1/social.adapter.ts:FacebookProvider` implements managed Page selection, OAuth, posting, media (image/video variants), replies/comments, channel and post analytics. Scopes include pages_show_list, pages_manage_posts, pages_manage_engagement and pages_read_engagement; deprecated read_insights was removed. Business Login `configId` replaces scope in auth URL. `refreshToken` returns an empty refresh token; this is not proof of perpetual renewal. Token expiry/reconnect needs a live-account acceptance test.

Custom Meta compatibility defaults to Graph v25.0, permits env override, and handles invalid/deprecated insight metrics with fallbacks. Source code supports Facebook Pages publication; no inference of official Facebook personal-profile or Group publication is warranted. Community distribution is a separate business workflow and must not be conflated with successful Group scraping.

Review tests in `facebook/src/v1/social.adapter.spec.ts` cover Business Login, scope selection and analytics fallback, but are not actual Meta calls. App review, asset permissions, token revocation, accepted formats, quotas and API availability must be verified with the owner's authorized account before live release. No additional collector is needed merely because existing implementations are unofficial.

## Eight acquisition adapters, individually checked

All are actually constructed in `competitors/competitor-adapter.registry.ts:CompetitorAdapterRegistry`. Shared flow is org source → `CompetitorsService.syncSource` → adapter → `ingestNormalizedItems` → PostgreSQL. The source record, not the provider kernel, selects acquisition adapters; these are a separate acquisition registry, not replacement social providers.

| Adapter / source in `libraries/nestjs-libraries/src/competitors/adapters/` | Implemented behavior | Credentials and authorization | Limits / status |
|---|---|---|---|
| MANUAL_IMPORT — manual-and-clip.adapters.ts | Push-based single or JSON/CSV bulk import in service; adapter fetch returns empty warning | No platform credential; operator must supply authorized content | L2/PARTIAL until app builds and import accepted |
| BROWSER_CLIP — manual-and-clip.adapters.ts | Push from MV3 extension/public clip API; no background pull | Scoped competitors:clip key; user-initiated browser access, not cookie harvesting | Browser DOM extraction is heuristic; scoped-key rotation defect in [08](08_ARCHITECTURE_DATA_SECURITY.md) |
| FACEBOOK_GRAPH_API — facebook-graph-api.adapter.ts | One `/posts` request, normalized text/media/engagement | Encrypted Meta token; managed Page/read permission or approved public-content access; source authorization | Limit 25; no pagination loop found; token/permission errors are classified |
| META_AD_LIBRARY — meta-ad-library.adapter.ts | One `/ads_archive` query by page/search, default country VN, active ads | Encrypted authorized Meta token; source authorization | Limit 25; identity/app/API access and coverage live-unverified |
| RSS_FEED — rss-feed.adapter.ts | safeFetch XML + rss-parser; title/text/media/date normalization | Public/operator-authorized feed; source authorization | Max 30 entries; RSS typing fails candidate build; feed payload size/timeout inherited from safeFetch |
| WEBSITE_URL — website-url.adapter.ts | safeFetch HTML; regex metadata/article/main/body extraction | Public/operator-authorized URL; source authorization | One page, no JavaScript rendering/crawl/login traversal; 10k text cap |
| FACEBOOK_GQL_BRIDGE — facebook-gql-bridge.adapter.ts | safeFetch operator JSON endpoint; top-level array/items/posts accepted | Optional encrypted Bearer; source authorization; private bridge CIDR requires explicit SSRF config | Max 50 items, ten media URLs/item; malformed fields can degrade; no external bridge installed by this review |
| FACEBOOK_GQL_COLLECTOR — facebook-gql-collector.adapter.ts | Python sidecar or CLI calls Page/Group/Ad Library modes; normalizes metrics/media | Anonymous or encrypted optional cookies; source authorization on sync | Limit 1–30, 180s backend timeout; state/revocation gates below |

`deduplication.util.ts` canonicalizes URLs, removes tracking parameters, normalizes Unicode text and computes SHA-256 hashes; structured CSV parser handles quoted fields. `ingestNormalizedItems` persists items, updates metrics for duplicates and records counts. These are useful existing native-draft bridges; dedup does not imply content ownership or permission. APIs include `/competitors/adapters`, sources CRUD/verify/sync/authorization/revoke, items import/analyze/generate, rules and history. Private APIs are RBAC-decorated; public clipping uses scoped keys. `verifySource` for non-collector adapters returns “ready” without any network test: that label proves configuration readiness only.

## Python collector and external repository

`tools/fb-collector/requirements.txt` pins `facebook-gql-scraper==0.13.0`; collector image is Python 3.12 slim, non-root UID 10001. Integration code imports the package; the auxiliary repository is not vendored. Read-only network inspection of [PyPI 0.13.0 metadata](https://pypi.org/pypi/facebook-gql-scraper/0.13.0/json) returned Python >=3.10 and dependencies iso4217parse, mini-racer, price-parser, pydantic and requests with minimum-version bounds. The direct package is pinned, transitives/image digest are not; reproducible supply-chain locking remains incomplete. [Upstream main LICENSE](https://raw.githubusercontent.com/XD-MHLOO/facebook-gql-scraper/main/LICENSE) says MIT. The 74,653-byte exact 0.13.0 wheel was subsequently inspected in memory, without installation, imports or execution. Its SHA-256 matches PyPI (`da9bbf6cece36bebc6bb851e3c6f67326b7661cbadd0650d0e27ec3352fa71e7`) and its bundled LICENSE is MIT. See [dependency metadata](evidence/collector-dependency-metadata.json) and [wheel inspection](evidence/collector-wheel-inspection.json). Transitive audit remains incomplete; preserve license attribution. Unofficial status is not a rejection criterion.

`collector.py:run_collection` constructs `FacebookContext` with state file and optional temporary cookie JSON; calls Profile/Group/SearchEngine APIs and normalizes outputs. Anonymous Page, Ad Library, public Group and authenticated session are separate implementation branches. Source supports all four; this reviewer has no live results for any. Reported earlier host PoCs are historical evidence only until tied to exact host/dependency/candidate and authorized fixtures. They do not establish app integration, scheduled sync or L6 acceptance.

Positive static controls: sidecar shared secret >=16 characters, constant-time compare, authenticated health/mutations, no host port in internal Compose, request-size cap 256KiB, concurrency semaphore (default 2, max 8), allowlisted target hosts, operator-only proxy, redaction, temporary cookie cleanup, org/auth-mode cache buckets, and best-effort chmod. CLI sends secrets via stdin, not argv. `--allow-insecure-local` is an explicit bypass and defaults to listening on 0.0.0.0; it must remain confined to operator-controlled local debugging. POSIX chmod is not proof of Windows ACL isolation.

### Security and correctness findings

| Finding | Evidence | Impact / required gate |
|---|---|---|
| Optional proxy disables TLS verification | Exact 0.13.0 wheel `facebook_gql_scraper/facebookGraphql.py:FacebookContext.__init__` line 104 sets `self.session.verify = False` in the proxy branch; wrapper passes operator `FB_COLLECTOR_PROXY` | Session cookies/collected data can be exposed to interception when proxy enabled. FIX before authenticated proxy deployment; keep verification enabled and test invalid certificates. |
| Credential identity absent from cache key | `collector.py:resolve_isolated_state_file` hashes auth bucket + organization only; `FacebookGqlCollectorAdapter.buildPayload` sends no credential fingerprint; exact wheel `facebookGraphql.py` lines 165?180 loads/saves fb_dtsg without credential binding | Same-org different sessions share fb_dtsg/auth-related state. FIX before authenticated multi-credential collection; test two identities, rotation and concurrent sources. |
| Incomplete revoke cleanup and in-flight fencing | `purgeOrgAuthState` is sidecar-only and swallows errors; Python purge removes one file without lock; collection can recreate it in finally/context close; service does not re-check authorization before ingest | DB token removal is implemented, but completion after revoke and regenerated cache remain possible. FIX or explicitly disable authenticated/scheduled collection until proven safe. |
| Verify bypasses source authorization | `CompetitorsController.verifySource` requires posts:read; service `verifySource` decrypts/calls adapter without authorization-status check | Read-only member can initiate authenticated external metadata operation for pending/revoked-access source. Authentication is not data-access authorization. Apply operation-appropriate permission and authorization before external access; test deny path. |
| Optional-session expiry is not enforced before collector call | syncSource checks `tokenExpiresAt` only when adapter.requiresCredentials; collector sets false to support anonymous mode | Optional supplied expired cookies can be used until external failure. Split anonymous eligibility from validity of supplied session. |
| Revoked credential source may fall back to anonymous manually | revocation disables autoSync but clears token; manual sync does not reject REVOKED authStatus or inactive source | Decide and enforce whether revoke means credential-only vs all collection; current UI must not imply universal access cancellation. Source authorization revoke blocks new sync, but not already running calls. |
| Collection success overstates auth verification | verifyConnection reports CONNECTED whenever cookies were supplied and result.ok | Page metadata availability can succeed anonymously; no proof that supplied session was accepted. Separate transport success, target access and authenticated identity validation. |

The env-owned sidecar URL uses bare fetch intentionally for the trusted internal service; user-influenced URL adapters use safeFetch. This is not itself evidence of user-controlled SSRF. Only targeted state handling and proxy initialization were inspected in the exact dependency wheel; redirect/network behavior elsewhere remains unexamined. Per-source retries, rate limiting and cross-process cache-file write safety remain unknown beyond backend timeout and semaphore.

## Acquisition acceptance matrix

| Target | Static | Candidate build | Current app runtime | Live authorized collection | Operational acceptance |
|---|---|---|---|---|---|
| Anonymous Page | implemented | blocked by backend compile defects | unknown | unverified | not accepted |
| Ad Library technical path | implemented | blocked | unknown | unverified | not accepted |
| Public Group | implemented branch | blocked | unknown | unverified | not accepted |
| Authenticated session | implemented with isolation gaps | blocked | unknown | unverified | blocked pending gates |
| Scheduled source synchronization | four registrations traced | blocked | unknown executor | unverified | not accepted |
| Native Postmill ingestion/drafts | direct service calls traced | blocked | unknown | N/A until acquisition | not accepted |

## Disposition

KEEP the eight adapters and existing normalization/native-draft integration. Start a preview with manual import/clipping only after scoped-key and approval safety are fixed and runtime passes. ENABLE official APIs when authorized credentials and permissions exist; do not make them startup dependencies. Improve collector isolation/revoke behavior before session or recurring acceptance. No demonstrated capability gap currently justifies introducing a second collector engine. Treat native comment/analytics/agent/media/SDK/CLI/MCP breadth as an existing integration asset requiring selective operational verification.
