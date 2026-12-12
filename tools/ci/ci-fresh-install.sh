#!/usr/bin/env bash
# Reinstall the packaged candidate into empty disposable CI volumes.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test -n "${RUNNER_TEMP:-}"
test -n "${APP_REVISION:-}"
[[ "$APP_REVISION" =~ ^[0-9a-f]{40}$ ]]
config="$RUNNER_TEMP/.env.ci-prod"
test -f "$config"
directory="$RUNNER_TEMP/losa-candidate"
evidence="$RUNNER_TEMP/losa-browser-evidence/fresh-install"
mkdir -p "$evidence"
cd "$directory"
sha256sum --check --strict SHA256SUMS
docker image load -i losa247-studio.tar.gz
test "$(docker image inspect "$LOSA247_PRODUCTION_IMAGE" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')" = "$APP_REVISION"
cd "$GITHUB_WORKSPACE"
compose=(docker compose -p losa247-production --env-file "$config" -f docker/docker-compose.production.yaml -f docker/docker-compose.production-collector.yaml)
# This script requires the Actions environment and never accepts a production
# config or a caller-selected Compose project.
"${compose[@]}" down -v
"${compose[@]}" up -d --wait --wait-timeout 100 postgres redis
"${compose[@]}" exec -T postgres psql -X -Atq -v ON_ERROR_STOP=1 -U losa247 -d losa247_prod \
  -c "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'" | grep -Fx 0
"${compose[@]}" run --rm --no-deps --entrypoint /app/node_modules/.bin/prisma app \
  migrate deploy --schema ./libraries/nestjs-libraries/src/database/prisma/schema.prisma | tee "$evidence/migrations.log"
"${compose[@]}" up -d --wait --wait-timeout 150 app inngest fb-collector
BASE_URL=http://localhost:4007 OUT_DIR="$evidence" node tools/ci/ci-browser-acceptance.mjs
"${compose[@]}" restart app inngest
for attempt in $(seq 1 30); do
  if curl -fsS http://localhost:4007/api/health/ready > "$evidence/restart-ready.json"; then break; fi
  sleep 2
done
curl -fsS http://localhost:4007/api/health/ready > "$evidence/restart-ready.json"
"${compose[@]}" exec -T postgres psql -X -Atq -v ON_ERROR_STOP=1 -U losa247 -d losa247_prod \
  -c 'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL' | grep -Fx 0
"${compose[@]}" ps --format json > "$evidence/restarted-services.json"
docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}' \
  $("${compose[@]}" ps -q) > "$evidence/restarted-resources.txt"
printf 'revision=%s\nartifact_checksum=PASS\nempty_database=PASS\nreinstallation=PASS\nrestart_readiness=PASS\n' "$APP_REVISION" > "$evidence/result.txt"
