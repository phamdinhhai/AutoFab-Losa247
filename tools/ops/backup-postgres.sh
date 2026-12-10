#!/usr/bin/env bash
# Non-destructive PostgreSQL backup for Losa247 Studio production Compose.
# Usage: ENV_FILE=.env.production BACKUP_DIR=/var/backups/losa247 ./tools/ops/backup-postgres.sh
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
COMPOSE_FILE="${COMPOSE_FILE:-docker/docker-compose.production.yaml}"
ENV_FILE="${ENV_FILE:-}"
POSTGRES_USER="${POSTGRES_USER:-losa247}"
POSTGRES_DB="${POSTGRES_DB:-losa247_prod}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/losa247-pg-${STAMP}.sql.gz"

COMPOSE_ARGS=()
if [[ -n "${ENV_FILE}" ]]; then
  COMPOSE_ARGS+=(--env-file "${ENV_FILE}")
fi
COMPOSE_ARGS+=(-f "${COMPOSE_FILE}")

mkdir -p "${BACKUP_DIR}"
docker compose "${COMPOSE_ARGS[@]}" exec -T postgres \
  pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" --clean --if-exists \
  | gzip -9 > "${OUT_FILE}"

(cd "${BACKUP_DIR}" && sha256sum "$(basename "${OUT_FILE}")" > "$(basename "${OUT_FILE}").sha256")
echo "Backup written: ${OUT_FILE}"
