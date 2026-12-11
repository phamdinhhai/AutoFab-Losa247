# Postmill Facebook Competitor Collector (`tools/fb-collector`)

Lightweight Python CLI & hardened internal HTTP sidecar wrapping [`XD-MHLOO/facebook-gql-scraper==0.13.0`](https://github.com/XD-MHLOO/facebook-gql-scraper) (**MIT License**) for collecting authorized public Facebook Page posts, public Group posts, and Ad Library creatives into Postmill's Competitor Intelligence module. Authenticated-session and proxy modes are currently disabled server-side.

## Modes
- **HTTP Sidecar (`postmill-fb-collector`)**: packaged in `docker/docker-compose.internal.yaml` on internal `postmill-network` (`http://postmill-fb-collector:8091`, zero host port exposure, read-only rootfs, non-root `uid 10001`, 512MB RAM / 1 CPU limit).
- **CLI (Embedded Auxiliary Runtime)**: invoked directly by `FacebookGqlCollectorAdapter` via `stdin` JSON when `FB_COLLECTOR_URL` is unset.

## Production Compose

Set a dedicated random `FB_COLLECTOR_SECRET` of at least 16 characters in the protected production env file. From the repository root, enable the collector with the production override:

```sh
docker compose --env-file .env.production \
  -f docker/docker-compose.production.yaml \
  -f docker/docker-compose.production-collector.yaml up -d --build
```

The override gives the app the collector URL and waits for the authenticated health check. Port 8091 is available only inside the Compose network. Verify and sync an active, authorized source from Competitor Sources after the services are healthy.

## Security Controls
- **Mandatory Shared Secret**: `--serve` refuses to start without `FB_COLLECTOR_SECRET` (>= 16 chars) unless `--allow-insecure-local` is explicitly passed for local debugging. Verified with constant-time `hmac.compare_digest` on `/health`, `/collect`, `/verify`, and `/purge-state`.
- **State isolation**: state identity includes organization, credential revision and a unique operation. Current anonymous operations use separate mode-`0600` files, removed before returning. No session state is reused across operations. Revocation cleanup works in both CLI `purge_state` and HTTP `/purge-state` modes; cleanup failure is reported.
- **Temp-File & Log Safety**: Anonymous operation state is created with mode `0600` and removed on completion and process shutdown. Cookie payloads are rejected before dependency access. Historical orphan cookie files are swept. Upstream errors and response content are withheld from CLI/HTTP errors.
- **Input Validation & Limits**: Enforces Facebook host allowlist (`facebook.com`, `fb.com`, `fb.watch`), 2-letter ISO country code, 256 KiB payload cap, and bounded concurrency semaphore (`FB_COLLECTOR_MAX_CONCURRENCY`, default `2`).

## License Attribution
Uses `facebook-gql-scraper==0.13.0` under the MIT License. Upstream copyright and MIT license terms apply to the package; Postmill integration code remains under GNU AGPL-3.0.

## Wave 1 operational boundary

Authenticated-cookie collection and `FB_COLLECTOR_PROXY` are **disabled in both backend and Python** pending authorized mode acceptance. The pinned package disables TLS verification in its proxy branch, so supplying proxy configuration fails before dependency network use. Anonymous target connectivity never proves an authenticated session or grants source access rights. Sources must be active, explicitly authorized and not revoked/expired before verification or collection. Target/credential/metadata changes require renewed source authorization.

Acquired results commit under a transactional source-revision fence. Revocation that commits first discards stale results; revocation waiting behind an already-committing batch takes effect after that batch. No external request is made inside the transaction. Real database interleaving and authorized platform acceptance remain separate runtime gates.

Offline checks: `python -m unittest discover -s tools/fb-collector -p test_collector_security.py -v`. These use a synthetic scraper module and do not install/import the upstream package, open a listener or access Facebook.
