# Migration and compatibility

C4 adds ContentDraft in 20261212100000_content_draft_identity. The new table is additive and keeps native Post and its required integration unchanged. Prisma migrate deploy upgraded an isolated PostgreSQL 17 database from B0 after seeding a synthetic legacy Post, channel and approval hash. Schema drift was zero. SQL checks verified a channel-free row, organization-scoped create command uniqueness and the revision compare-and-set predicate. Prisma Client generated in a temporary output without changing the original checkout dependency tree. Application rollback, browser persistence and concurrent requests remain unverified. No API was added. Future draft, evidence or job identity changes need additive migrations rehearsed on PostgreSQL 17 with representative records and media. Verify pre-existing approval hashes, relationships, migration status and publish reconciliation before and after forward migration and image rollback. Apply shared migrations through prisma migrate deploy only. If the prior image cannot safely read new records, require a reviewed restore plan with an explicit recovery point before promotion.
## V3 additive changes under design

Keep the native Post integration requirement. Once the Drive adapter supports managed writes,
add the storage enum through a dedicated Prisma migration. Bind managed files to the storage
configuration that wrote them. Existing files keep their current locator until an explicit migration.
Use additive relationships from CampaignItem to production slots and from ContentDraftReview to
component decisions. Existing drafts and reviews must remain readable. The Drive source reader
does not require a schema change.

Migration `20261212140000_pin_file_storage_config` adds nullable `File.storageConfigId`.
Marketing Core server uploads to a mounted provider record its ID. Reads of a bound file use
the organization-scoped connection and fail closed if it is unavailable. Current rows have
no backfill and retain their existing folder-based resolution.
