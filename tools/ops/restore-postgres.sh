#!/usr/bin/env bash
# Verified PostgreSQL restore & isolated restore-rehearsal script for Losa247 Studio.
#
# SAFE DEFAULT (§19): restores into an ISOLATED rehearsal database (`losa247_restore_verify`)
# so routine restore verification NEVER mutates the live production database.
#
# Usage (isolated restore rehearsal — recommended):
#   ENV_FILE=.env.production ./tools/ops/restore-postgres.sh /var/backups/losa247/losa247-pg-YYYYMMDDTHHMMSSZ.sql.gz
#
# Usage (emergency live production restore — explicit double confirmation required):
#   ALLOW_LIVE_DB_RESTORE=true CONFIRM_RESTORE_TARGET=losa247_prod \
#     TARGET_DB=losa247_prod ENV_FILE=.env.production ./tools/ops/restore-postgres.sh <backup.sql.gz>
set -euo pipefail

BACKUP_FILE="${1:-}"
COMPOSE_FILE="${COMPOSE_FILE:-docker/docker-compose.production.yaml}"
ENV_FILE="${ENV_FILE:-}"
POSTGRES_USER="${POSTGRES_USER:-losa247}"
POSTGRES_DB="${POSTGRES_DB:-losa247_prod}"
TARGET_DB="${TARGET_DB:-losa247_restore_verify}"

if [[ -z "${BACKUP_FILE}" || ! -f "${BACKUP_FILE}" ]]; then
  echo "Usage: $0 <path-to-backup.sql.gz>" >&2
  exit 1
fi

if [[ "${TARGET_DB}" == "${POSTGRES_DB}" ]]; then
  if [[ "${ALLOW_LIVE_DB_RESTORE:-false}" != "true" || "${CONFIRM_RESTORE_TARGET:-}" != "${POSTGRES_DB}" ]]; then
    echo "Refusing to overwrite live production database '${POSTGRES_DB}'." >&2
    echo "Use default isolated rehearsal DB (losa247_restore_verify) or pass:" >&2
    echo "  ALLOW_LIVE_DB_RESTORE=true CONFIRM_RESTORE_TARGET=${POSTGRES_DB} TARGET_DB=${POSTGRES_DB}" >&2
    exit 1
  fi
fi

if [[ -f "${BACKUP_FILE}.sha256" ]]; then
  echo "Verifying SHA-256 checksum..."
  (cd "$(dirname "${BACKUP_FILE}")" && sha256sum -c "$(basename "${BACKUP_FILE}.sha256")")
else
  echo "Refusing unverified restore: missing checksum file ${BACKUP_FILE}.sha256" >&2
  exit 1
fi

COMPOSE_ARGS=()
if [[ -n "${ENV_FILE}" ]]; then
  COMPOSE_ARGS+=(--env-file "${ENV_FILE}")
fi
COMPOSE_ARGS+=(-f "${COMPOSE_FILE}")

if [[ "${TARGET_DB}" != "${POSTGRES_DB}" ]]; then
  echo "Preparing isolated restore rehearsal database '${TARGET_DB}'..."
  docker compose "${COMPOSE_ARGS[@]}" exec -T postgres \
    psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER}" -d postgres \
    -c "DROP DATABASE IF EXISTS \"${TARGET_DB}\";" \
    -c "CREATE DATABASE \"${TARGET_DB}\";"
fi

echo "Restoring ${BACKUP_FILE} into database '${TARGET_DB}' via ${COMPOSE_FILE}..."
gunzip -c "${BACKUP_FILE}" | docker compose "${COMPOSE_ARGS[@]}" exec -T postgres \
  psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER}" -d "${TARGET_DB}" > /dev/null

echo "Verifying restored schema, Prisma migrations, and persisted tenant data..."
docker compose "${COMPOSE_ARGS[@]}" exec -T postgres \
  psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER}" -d "${TARGET_DB}" \
  -c "SELECT count(*) AS applied_migrations FROM \"_prisma_migrations\" WHERE finished_at IS NOT NULL;" \
  -c "SELECT count(*) AS public_tables FROM information_schema.tables WHERE table_schema = 'public';" \
  -c "SELECT count(*) AS restored_orgs FROM \"Organization\";" \
  -c "SELECT count(*) AS restored_users FROM \"User\";"

echo "Restore and integrity check completed cleanly on database '${TARGET_DB}'."
