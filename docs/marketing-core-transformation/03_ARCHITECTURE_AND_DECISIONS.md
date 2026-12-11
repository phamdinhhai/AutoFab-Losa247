# Decisions

## Navigation preview

The explicit NEXT_PUBLIC_PRODUCT_PROFILE=MARKETING_CORE build setting enables the shell preview. Existing menu permissions and per-path hiding still apply. Sidebar and command navigation share the workspace selection, and shell post creation points to Studio. The setting is a UI preview until a runtime profile contract covers API, tools and workers. Leave it unset in production until those gates and the manual draft path have acceptance evidence.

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

PRODUCT_PROFILE is evaluated on the API/server. The browser navigation preview flag only controls presentation. The first admission cut covers branded studio generation, with a 403 PRODUCT_CAPABILITY_DISABLED before Redis claim or provider work. Existing reads and reconciliation remain scoped by their original permissions. Review other entry points and instrument old runs before broad enablement.

## Research and AI

Claims and receipts should use PostgreSQL and span all admission paths. For source sync, extend the existing execution log additively with nullable command identity, explicit dispatch state, source revision and bounded receipt. Claim under the existing source-row lock before provider I/O. Fence writes and finalize the receipt atomically with item changes. Schedule keys derive from the triggering UTC interval; manual keys identify the user's command. Preserve the legacy UTC interpretation. A crash after dispatch intent requires reconciliation before any further pull.

For OpenRouter media and text, reserve only with an authoritative quote and under a common transactional organization lock. Persist a unique command fingerprint, provider/model/prompt snapshot and dispatch intent. Settle each operation to at most one linked spend record. An uncertain external result continues holding the reservation, including across a budget period boundary. Test last-budget races, replay, stale claim, config changes and late receipts with isolated PostgreSQL and synthetic provider fixtures. Current operations must be brought under the same reservation path before relying on it for a shared cap.
