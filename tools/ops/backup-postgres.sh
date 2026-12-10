#!/usr/bin/env bash
# Non-destructive PostgreSQL backup for Losa247 Studio production Compose.
# Usage: BACKUP_DIR=/var/backups/losa247 ./tools/ops/backup-postgres.sh
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
COMPOSE_FILE="${COMPOSE_FILE:-docker/docker-compose.production.yaml}"
POSTGRES_USER="${POSTGRES_USER:-losa247}"
POSTGRES_DB="${POSTGRES_DB:-losa247_prod}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/losa247-pg-${STAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"
docker compose -f "${COMPOSE_FILE}" exec -T postgres \
  pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" --clean --if-exists \
  | gzip -9 > "${OUT_FILE}"

sha256sum "${OUT_FILE}" > "${OUT_FILE}.sha256"
echo "Backup written: ${OUT_FILE}"
