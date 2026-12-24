# Immich — Self-Hosted Photo Library Companion

Immich is a native desktop companion for your own self-hosted [Immich](https://immich.app) photo and video server. Connect directly to a local, LAN (`http://`), or remote (`https://`) Immich server using your Immich API key (`x-api-key`) to browse your chronological photo library, run metadata and Immich Smart Search queries, inspect full camera EXIF details in a Lightbox, create albums and add photos back to your server, invoke an on-device **Photo Curator** (`Alt+I`), and share privacy-safe photo metadata with other Nimi apps.

This app is a **companion client** — it does not bundle PostgreSQL, Redis, or an Immich ML server, and it includes no fake demo photos.

## First Steps

1. **Generate an Immich API key** — Sign in to your own self-hosted Immich server in a web browser, open **Account Settings → API Keys**, and create a key with permissions for albums, assets, search, server info, and user info.
2. **Connect your server** — Launch Immich in Nimi, enter your server URL (for example `http://192.168.1.50:2283` or `https://photos.example.com`) and your API key, then click **Test Connection** to verify `/api/server/ping`, `/api/server/version`, and `/api/users/me` before clicking **Connect**.
3. **Browse, search, and organize** — Explore your live Timeline, switch between **Metadata Search** (city, country, camera make/model, date range, favorites) and **Smart Search** (powered by your Immich server's ML search), inspect high-resolution previews and EXIF metadata in the Lightbox, download original files, create real albums (`POST /api/albums`), and add selected assets to existing albums (`PUT /api/albums/{id}/assets`).
4. **Disconnect or switch servers anytime** — Use **Disconnect** in the sidebar to clear your saved server configuration and proxy allowlist on this PC.

## On-Device Photo Curator (Nimi Runtime)

Press **`Alt+I`** or click **Photo Curator** in the toolbar whenever you want on-demand curation grounded in the real EXIF, location, date, and album metadata currently loaded from your connected Immich server:

- **Strict `local_only: true` Routing** — The `curator` AI slot (`text.generate`) declares `local_only: true` and `allowed_routes: [local]`. Nimi Runtime enforces that personal photo metadata prompts run strictly on a local on-device model and never route to cloud LLM endpoints.
- **Pre-Prompt GPS Stripping** — Exact latitude and longitude coordinates are removed before building prompts; only safe metadata (filenames, capture dates, city/country names, camera/lens info, descriptions, and album titles) is included.
- **Three Grounded Modes** — Generate trip or event album stories, draft memory captions and journal entries, or generate concrete Immich metadata/smart search filter suggestions that you can apply with one click.

Browsing, searching, viewing photos, and managing albums on your Immich server all work directly without Nimi sign-in. Connecting Nimi Runtime is only prompted on demand when you invoke the Photo Curator or register cross-app integrations.

## Cross-App Photo Library Integration

When connected to Nimi Runtime, Immich registers the read-only integration `io.github.nimiplatform.immich.photos.v1` backed live by your connected Immich server:

- `photos.list_albums`: lists real album summaries (`id`, `albumName`, `description`, `assetCount`, date spans, and thumbnail asset ID) from `GET /api/albums`.
- `photos.search_metadata`: queries `POST /api/search/metadata` by city, country, camera make/model, lens, date range, favorite status, or asset type and returns sanitized EXIF summaries with exact GPS latitude/longitude stripped.

Both operations fail closed when no Immich server is connected or when invalid arguments are supplied, and they never expose your Immich API key.

## Data Handling & Security

- **Scoped Main-Process Proxy** — All Immich API requests, thumbnails, previews, and original downloads flow through a main-process proxy restricted strictly to your configured Immich server origin and base path (`403` for any unconfigured host, subpath escape, photo upload/bulk deletion, or cloud metadata address; `401` when disconnected). The proxy attaches `x-api-key` solely inside the desktop main process (renderer-supplied `x-api-key`, `Authorization`, and `Cookie` headers are never forwarded), strips credential headers (`x-api-key`, `Authorization`, `Cookie`) and credential query parameters on bodyless cross-origin redirects, and rejects cross-origin redirects carrying a request body (`403`).
- **Local Storage on This PC** — Your server origin, verified user summary, allowlist, and API key are stored only inside the Nimi Host profile under `userData/immich-companion/` (`connection.json` and `proxy-allowlist.json`), using atomic owner-only (`0600`) writes with the API key encrypted via OS `safeStorage`. The API key is never written to disk in plaintext; if OS encryption is unavailable, it stays in memory for the current session only and requires reconnecting on next launch. Any legacy plaintext credential is automatically purged on load or disconnect.
- **Zero Publisher Telemetry** — This companion connects solely to the self-hosted Immich server you configure and collects no analytics, ads, or crash telemetry.

## Limitations

- Requires an already running self-hosted Immich server (v1.118+ / v2.x REST API) reachable from this PC.
- **Smart Search** depends on your Immich server having Immich Machine Learning enabled; if unavailable, **Metadata Search** remains fully functional.
- Upload of new photo files and server administration tasks should be performed in your Immich web dashboard or mobile backup client.
- **Photo Curator** requires a local text-generation model configured in Nimi Runtime.

## Help & Upstream Project

- Immich Nimi companion issues & support: [Nimi Issues](https://github.com/nimiplatform/nimi/issues)
- Upstream Immich project (AGPL-3.0 License): https://github.com/immich-app/immich
- Immich official documentation: https://immich.app/docs
