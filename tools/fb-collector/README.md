# Postmill Facebook Competitor Collector (`tools/fb-collector`)

Lightweight Python CLI & hardened internal HTTP sidecar wrapping [`XD-MHLOO/facebook-gql-scraper==0.13.0`](https://github.com/XD-MHLOO/facebook-gql-scraper) (**MIT License**) for collecting authorized public/session-accessible Facebook Page posts, Group posts, and Ad Library creatives directly into Postmill's Competitor Intelligence module.

## Modes
- **HTTP Sidecar (`postmill-fb-collector`)**: packaged in `docker/docker-compose.internal.yaml` on internal `postmill-network` (`http://postmill-fb-collector:8091`, zero host port exposure, read-only rootfs, non-root `uid 10001`, 512MB RAM / 1 CPU limit).
- **CLI (Embedded Auxiliary Runtime)**: invoked directly by `FacebookGqlCollectorAdapter` via `stdin` JSON when `FB_COLLECTOR_URL` is unset.

## Security Controls
- **Mandatory Shared Secret**: `--serve` refuses to start without `FB_COLLECTOR_SECRET` (>= 16 chars) unless `--allow-insecure-local` is explicitly passed for local debugging. Verified with constant-time `hmac.compare_digest` on `/health`, `/collect`, `/verify`, and `/purge-state`.
- **Cross-Org State-Cache Isolation**: GraphQL `doc_id` and `fb_dtsg` caches are isolated per `(organizationId, authMode)` in mode-`0600` files inside `FB_COLLECTOR_STATE_DIR` (`state_<anon|auth>_<orgHash>.json`). Revoking source credentials triggers `POST /purge-state`.
- **Temp-File & Log Safety**: Optional session cookies JSON is passed via `stdin` or authenticated HTTP body only, written to a mode-`0600` temp file deleted in `finally` + `atexit` + `SIGTERM/SIGINT` handlers (plus startup sweep of stale temp files), and all errors are scrubbed by `redact_secrets`.
- **Input Validation & Limits**: Enforces Facebook host allowlist (`facebook.com`, `fb.com`, `fb.watch`), 2-letter ISO country code, 256 KiB payload cap, and bounded concurrency semaphore (`FB_COLLECTOR_MAX_CONCURRENCY`, default `2`).

## License Attribution
Uses `facebook-gql-scraper==0.13.0` under the MIT License. Upstream copyright and MIT license terms apply to the package; Postmill integration code remains under GNU AGPL-3.0.
