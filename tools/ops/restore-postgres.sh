#!/usr/bin/env bash
# Verified PostgreSQL restore for Losa247 Studio production Compose.
# Requires checksum verification and explicit target DB confirmation to prevent accidental overwrites.
# Usage:
#   CONFIRM_RESTORE_TARGET=losa247_prod ./tools/ops/restore-postgres.sh /var/backups/losa247/losa247-pg-YYYYMMDDTHHMMSSZ.sql.gz
set -euo pipefail

BACKUP_FILE="${1:-}"
COMPOSE_FILE="${COMPOSE_FILE:-docker/docker-compose.production.yaml}"
POSTGRES_USER="${POSTGRES_USER:-losa247}"
POSTGRES_DB="${POSTGRES_DB:-losa247_prod}"

if [[ -z "${BACKUP_FILE}" || ! -f "${BACKUP_FILE}" ]]; then
  echo "Usage: CONFIRM_RESTORE_TARGET=${POSTGRES_DB} $0 <path-to-backup.sql.gz>" >&2
  exit 1
fi

if [[ "${CONFIRM_RESTORE_TARGET:-}" != "${POSTGRES_DB}" ]]; then
  echo "Refusing to restore without CONFIRM_RESTORE_TARGET=${POSTGRES_DB}" >&2
  exit 1
fi

if [[ -f "${BACKUP_FILE}.sha256" ]]; then
  echo "Verifying SHA-256 checksum..."
  (cd "$(dirname "${BACKUP_FILE}")" && sha256sum -c "$(basename "${BACKUP_FILE}.sha256")")
else
  echo "Warning: checksum file ${BACKUP_FILE}.sha256 not found; refusing unverified restore." >&2
  exit 1
fi

echo "Restoring ${BACKUP_FILE} into ${POSTGRES_DB} via ${COMPOSE_FILE}..."
gunzip -c "${BACKUP_FILE}" | docker compose -f "${COMPOSE_FILE}" exec -T postgres \
  psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER}" -d "${POSTGRES_DB}"

echo "Restore completed successfully for database ${POSTGRES_DB}."
