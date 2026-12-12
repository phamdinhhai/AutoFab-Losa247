#!/usr/bin/env bash
set -euo pipefail

if [[ "${GITHUB_ACTIONS:-}" != true || -z "${RUNNER_TEMP:-}" ]]; then
  echo 'Restore rehearsal requires the ephemeral GitHub Actions candidate stack.' >&2
  exit 1
fi

export COMPOSE_FILE=docker/docker-compose.production.yaml
export ENV_FILE="$RUNNER_TEMP/.env.ci-prod"
export BACKUP_DIR="$RUNNER_TEMP/losa-backup-test"
export POSTGRES_USER=losa247
export POSTGRES_DB=losa247_prod
export TARGET_DB=losa247_restore_verify
compose=(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" -f docker/docker-compose.production-collector.yaml)

collect_fixture() {
  local database="$1"
  "${compose[@]}" exec -T postgres psql -X -Atq -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$database" <<'SQL'
SELECT jsonb_build_object(
  'draft', to_jsonb(draft),
  'brand', to_jsonb(brand),
  'review', to_jsonb(review),
  'revisions', (
    SELECT jsonb_agg(to_jsonb(version) ORDER BY version.revision)
    FROM "ContentDraftRevision" AS version
    WHERE version."draftId" = draft.id
  ),
  'files', (
    SELECT jsonb_agg(to_jsonb(original) ORDER BY original.id)
    FROM "ContentDraftFileReference" AS attachment
    JOIN "File" AS original ON original.id = attachment."fileId"
    WHERE attachment."draftId" = draft.id AND original."organizationId" = draft."organizationId"
  )
)
FROM "ContentDraftReview" AS review
JOIN "ContentDraft" AS draft
  ON draft.id = review."draftId" AND draft."organizationId" = review."organizationId"
JOIN "AIBrandProfile" AS brand
  ON brand.id = draft."brandId" AND brand."organizationId" = draft."organizationId"
WHERE review.receipt->>'url' = 'https://example.invalid/marketing/published-ci-fixture';
SQL
}

# Stop the synthetic writer and worker so the DB dump and original bytes share
# a recovery point. PostgreSQL and its isolated restore database stay online.
"${compose[@]}" stop inngest app
started=$(date +%s)
mkdir -p "$BACKUP_DIR"
collect_fixture "$POSTGRES_DB" > "$BACKUP_DIR/fixture-before.json"
bash tools/ops/backup-production.sh

shopt -s nullglob
database_archives=("$BACKUP_DIR"/losa247-*/losa247-pg-*.sql.gz)
upload_archives=("$BACKUP_DIR"/losa247-*/losa247-uploads-*.tar.gz)
test "${#database_archives[@]}" -eq 1
test "${#upload_archives[@]}" -eq 1
bash tools/ops/restore-postgres.sh "${database_archives[0]}"

archive="${upload_archives[0]}"
(
  cd "$(dirname "$archive")"
  sha256sum --check --strict "$(basename "$archive").sha256"
)
restore_dir=$(mktemp -d "$RUNNER_TEMP/losa-uploads-restore.XXXXXX")
tar -xzf "$archive" -C "$restore_dir" --no-same-owner --no-same-permissions
collect_fixture "$TARGET_DB" > "$BACKUP_DIR/fixture-after.json"
cmp "$BACKUP_DIR/fixture-before.json" "$BACKUP_DIR/fixture-after.json"
node tools/ci/verify-restored-marketing-fixture.mjs "$BACKUP_DIR/fixture-after.json" "$restore_dir"
printf 'synthetic_rehearsal_seconds=%s\n' "$(($(date +%s) - started))"
