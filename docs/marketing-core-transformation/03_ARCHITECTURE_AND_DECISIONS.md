# Decisions

## Navigation preview

The explicit NEXT_PUBLIC_PRODUCT_PROFILE=MARKETING_CORE build setting enables the shell preview. Existing menu permissions and per-path hiding still apply. Sidebar and command navigation share the workspace selection, and shell post creation points to Studio. Under V2 the shell reads the authenticated runtime profile. The build flag serves the historical preview and fixture fallback.

## Draft identity ? additive pre-distribution record

Choose an additive channel-independent content record with explicit distribution lineage to native Post. The canonical ID exists before a destination is selected. Keep Post.integration required for native distribution. Reuse the Studio editor and material normalization. Library combines editable canonical entries and legacy drafts through a read model. Existing IDs and routes retain their meaning.

| Existing consumer | Evidence | Impact of nullable Post.integration |
|---|---|---|
| Studio and native composer | persistNativeDraft requires a channel and sends integration settings; PostsService.createPost resolves each integration | Every composer path would need a new no-channel branch and compatible DTO |
| Calendar, Library and API | posts.repository.ts selects integration metadata for post reads; /posts and SDK represent destination-backed records | Existing callers may interpret a destination-less Post as schedulable |
| Approval | approval-material.ts hashes integration ID; PostsService prepares material before promotion | Nullable target would alter the existing material and promotion invariant |
| Dispatch and analytics | post-publish.ts dereferences integration; PostsService analytics resolves provider identifier/version; campaigns.repository.ts aggregates native posts | Every event/analytics reader would need a guard or suppression |
| Manual group distribution, search and export | Group Distribution relations reference Post; existing search/read/export surface uses persisted Post and file links | A second set of semantics would spread through current state and read contracts |

A separate pre-distribution record protects the required relation and preserves legacy clients at the cost of a new additive persistence model, a library projection and explicit handoff. A legacy Post should continue to use its current path. Target-specific posts derived from a canonical draft must carry a deterministic lineage mapping, and the canonical editor remains the write entry point for that draft. Require target-specific reapproval before automatic publication where the reviewed material differs.

The additive ContentDraft schema is the first C4 increment. The application persistence layer still needs a tenant-scoped create command with request hash and unique key, revision compare-and-set for each write, same-org reference checks inside the write transaction and an ordered immutable attachment snapshot. Submit must bind the expected persisted revision and material under the same lock. Prove same-command replay, mismatched reuse, two-writer conflict and cross-org rejection against PostgreSQL before wiring browser persistence. Retain the current editor's in-process save/submit guard as UX protection.

## Server product profile

The backend resolves \`PRODUCT_PROFILE\` before boot and exposes the effective value in authenticated \`GET /user/self\`. Missing production configuration selects \`MARKETING_CORE\`. Invalid values and explicit production \`LEGACY\` stop boot. The browser build flag supports the earlier preview when its fixture omits the runtime field.

Under V2, Designer writes, rendering and poster changes, branded studios, stock licensing, template marketplace, MCP and standalone agents close at admission. Existing authorized original-files access and external media-job reconciliation remain available. The old text and image entry points, native automatic publication, and interpreted social replies stay closed pending live-lane authorization and the necessary durable guards. The OpenRouter adapter remains available for an independently budgeted contextual workflow. Boot Guard exercises direct routes with a real isolated session, database, and Redis.

The existing Designer Browser workflow still runs its export, sale intake, and editing assertions as legacy compatibility fixtures. The separate Brand Studio browser job remains a shared-core check. Designer video browser assertions cover legacy stock/vector placement, timeline tools, edits and poster replacement, and the renderer suite covers Chromium/FFmpeg output, transforms, and encoding. These suites retain their assertions in CI and fall outside V2 product acceptance. The Marketing Core HTTP smoke and retained file-custody journey cover admission and original-file handling for A03/A09/A40. Their execution status is recorded against the candidate SHA.

## Research and AI

Claims and receipts should use PostgreSQL and span all admission paths. For source sync, extend the existing execution log additively with nullable command identity, explicit dispatch state, source revision and bounded receipt. Claim under the existing source-row lock before provider I/O. Fence writes and finalize the receipt atomically with item changes. Schedule keys derive from the triggering UTC interval; manual keys identify the user's command. Preserve the legacy UTC interpretation. A crash after dispatch intent requires reconciliation before any further pull.

For OpenRouter media and text, reserve only with an authoritative quote and under a common transactional organization lock. Persist a unique command fingerprint, provider/model/prompt snapshot and dispatch intent. Settle each operation to at most one linked spend record. An uncertain external result continues holding the reservation, including across a budget period boundary. Test last-budget races, replay, stale claim, config changes and late receipts with isolated PostgreSQL and synthetic provider fixtures. Current operations must be brought under the same reservation path before relying on it for a shared cap.
