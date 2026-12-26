> **Independent Nimi adaptation** of [immich-app/immich](https://github.com/immich-app/immich)
>
> Nimi maintains this unofficial fork. No upstream endorsement is implied. [Report issues with this version to Nimi](https://github.com/nimiplatform/nimi/issues).
>
> Upstream maintainers are welcome to take over the integration. We honor requests to remove it even when the license allows continued use. [Adaptation policy](https://github.com/nimiplatform/nimi/blob/main/OPEN_SOURCE_ADAPTATIONS.md) · [ecosystem@nimi.ai](mailto:ecosystem@nimi.ai)

# Immich — Real Native Desktop Companion for Nimi

Native Electron companion (`carriers: [native]`, `app_id: io.github.nimiplatform.immich`, dev renderer port `4533`) connecting directly to a user's own self-hosted [Immich](https://github.com/immich-app/immich) server via the official Immich REST API (`x-api-key`).

## Upstream Provenance & License

- **Upstream repository**: `https://github.com/immich-app/immich`
- **Upstream baseline commit**: `1889c09` (`fix(web): clarify external domain setting expects a URL (#33744)`)
- **License**: GNU Affero General Public License v3.0 (AGPL-3.0) — preserved verbatim in [LICENSE](./LICENSE).

## Architecture

- **Scoped Main-Process Proxy (`src-electron/immich-proxy.ts`)**:
  - Persists user-configured server origin & API key inside `userData/immich-companion/` (`connection.json` and `proxy-allowlist.json`).
  - Strictly enforces the user-configured server origin allowlist (`403` on unconfigured hosts, cloud metadata, link-local, or `.invalid` origins).
  - Attaches `x-api-key` inside the Electron main process (never exposed to untrusted origins or renderer storage).
  - Strips `x-api-key`, `authorization`, and `cookie` on bodyless cross-origin redirects; fails closed (`403`, 0 bytes forwarded) on cross-origin redirects carrying a request body (`307`/`308`).
- **Live Cross-App Integration (`src-electron/immich-photos-companion.ts`)**:
  - Registers `io.github.nimiplatform.immich.photos.v1` via Nimi Electron Host bridge exposing live read operations `photos.list_albums` and `photos.search_metadata` (stripping exact GPS coordinates and never returning raw API keys).
- **Companion UI (`src/`)**:
  - **Connect to Your Immich Server** setup screen (Server URL + API Key + live Test Connection against `/api/server/ping`, `/api/server/version`, `/api/users/me`).
  - Timeline, Metadata Search (`POST /api/search/metadata`), Smart Search (`POST /api/search/smart`), Albums browser (`GET /api/albums`, `GET /api/albums/{id}`), real album creation & write-back (`POST /api/albums`, `PUT /api/albums/{id}/assets`), and EXIF Lightbox (`GET /api/assets/{id}`, `/thumbnail`, `/original`).
  - On-demand **Photo Curator** drawer (`Alt+I`) uses the `curator` slot (`text.generate`, `allowed_routes: [local, cloud]`). It strips GPS fields locally and requests confirmation before each cloud turn.

## Development & Verification

```bash
pnpm install
pnpm run typecheck
pnpm run test:app
pnpm run build
pnpm run build:electron
pnpm exec nimi-app check
```
