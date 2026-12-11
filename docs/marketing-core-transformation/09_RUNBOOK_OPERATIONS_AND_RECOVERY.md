# Recovery and release gates

Observe the running Bizfly image ID and digest through approved host access, then record migrations, resource usage, registration policy, scheduler registration and last-good backup without printing environment secrets. Measure headroom before loading either candidate or rollback image. Preserve the current operator gate and keep retention report-only.

Use tools/ops/backup-production.sh with the operator runbook and rehearse in an isolated PostgreSQL and storage namespace. Validate manifests, checksum and restore of representative brands, drafts, linked media, approvals and receipt records. Record measured recovery point and recovery time. For provider outcomes with uncertain results, keep the held operation and reconcile from its original receipt before considering a retry.

## Storage preflight for a candidate

Read STORAGE_INFO, IMAGE_INFO and SHA256SUMS from the exact CI artifact on the operator workstation. The image-plus-two-archives figure models a staging path where a ZIP and extracted archive coexist with a new image whose layers are unavailable locally. Docker image size is logical and ZIP overhead, extraction temporary files, host layer sharing and allocated blocks affect observed usage. Verify a realistic peak on an isolated host before transfer. The incremental peak must fit on the target filesystem with active and rollback images retained, migration/WAL, upload/backup and logging allowance, plus a reserve of at least max(5 GiB, 20% filesystem capacity). Keep the transfer ZIP off Bizfly whenever possible. Verify loaded image ID and OCI revision before deleting a redundant transfer copy.
