# Migration and compatibility

This checkpoint adds no migration or API change. Future draft, evidence or job identity changes need additive migrations rehearsed on PostgreSQL 17 with representative records and media. Verify pre-existing approval hashes, relationships, migration status and publish reconciliation before and after forward migration and image rollback. Apply shared migrations through prisma migrate deploy only. If the prior image cannot safely read new records, require a reviewed restore plan with an explicit recovery point before promotion.
