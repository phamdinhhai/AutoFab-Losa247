# Postmill Facebook Competitor Collector (`tools/fb-collector`)

Lightweight Python CLI & HTTP sidecar wrapping [`XD-MHLOO/facebook-gql-scraper`](https://github.com/XD-MHLOO/facebook-gql-scraper) (**MIT License**) for collecting authorized public/session-accessible Facebook Page posts, Group posts, and Ad Library creatives directly into Postmill's Competitor Intelligence module.

## Modes
- **CLI (Embedded Auxiliary Runtime)**: invoked directly by `FacebookGqlCollectorAdapter` via `stdin` JSON (no extra container needed when Python 3.10+ with `requirements.txt` is available).
- **HTTP Sidecar (`postmill-fb-collector`)**: packaged in `docker/docker-compose.internal.yaml` on internal `postmill-network` (`http://postmill-fb-collector:8091`, zero host port exposure required).

## License Attribution
Uses `facebook-gql-scraper` under the MIT License. Upstream copyright and MIT license terms apply to the package; Postmill integration code remains under GNU AGPL-3.0.
