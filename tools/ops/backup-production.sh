#!/usr/bin/env bash
# Full production backup for Losa247 Studio:
#   1. PostgreSQL dump + SHA-256 checksum
#   2. Media/uploads volume archive + SHA-256 checksum
#   3. Non-secret operational manifest (compose file, image revision, timestamp)
# Usage: BACKUP_DIR=/var/backups/losa247 ./tools/ops/backup-production.sh
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
COMPOSE_FILE="${COMPOSE_FILE:-docker/docker-compose.production.yaml}"
UPLOADS_VOLUME="${UPLOADS_VOLUME:-losa247-production_prod-uploads}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BUNDLE_DIR="${BACKUP_DIR}/losa247-${STAMP}"

mkdir -p "${BUNDLE_DIR}"

echo "[1/3] Backing up PostgreSQL..."
BACKUP_DIR="${BUNDLE_DIR}" COMPOSE_FILE="${COMPOSE_FILE}" ENV_FILE="${ENV_FILE:-}" bash "$(dirname "$0")/backup-postgres.sh"

echo "[2/3] Backing up uploads volume (${UPLOADS_VOLUME})..."
UPLOADS_ARCHIVE="${BUNDLE_DIR}/losa247-uploads-${STAMP}.tar.gz"
docker run --rm \
  -v "${UPLOADS_VOLUME}:/uploads:ro" \
  -v "$(cd "${BUNDLE_DIR}" && pwd):/backup" \
  alpine:3.21 \
  tar -czf "/backup/$(basename "${UPLOADS_ARCHIVE}")" -C /uploads .
(cd "${BUNDLE_DIR}" && sha256sum "$(basename "${UPLOADS_ARCHIVE}")" > "$(basename "${UPLOADS_ARCHIVE}").sha256")

echo "[3/3] Writing non-secret operational manifest..."
compose=(docker compose -f "$COMPOSE_FILE")
if [[ -n "${ENV_FILE:-}" ]]; then
  compose+=(--env-file "$ENV_FILE")
fi
image=$("${compose[@]}" images app --format json)
cat > "${BUNDLE_DIR}/MANIFEST.txt" <<EOF
timestamp_utc=${STAMP}
compose_file=${COMPOSE_FILE}
uploads_volume=${UPLOADS_VOLUME}
app_image=$image
note=Secrets (.env.production) must be backed up separately in an encrypted secrets manager.
EOF

echo "Full backup bundle completed: ${BUNDLE_DIR}"
