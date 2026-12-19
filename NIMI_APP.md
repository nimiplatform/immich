# Immich — Local Photo & Memory Library Studio

Immich is a privacy-first, strictly local-only Photo & Memory Library Studio inspired by the open-source self-hosted Immich photo backup platform. Browse chronological date-grouped masonry timelines with a live year/month scrubber, upload real local photos with client-side JPEG EXIF inspection, organize curated albums and renameable people face-clusters, explore geotagged pin clusters on an interactive world map, export or import `.immich-library.json` metadata backups with optional GPS stripping, and optionally invoke a **strictly on-device (`local_only: true`) Album Curator & Memory Captioner** with zero cloud upload.

## First Steps

1. **Explore the Masonry Timeline immediately** — Immich opens straight into a preloaded local library of 12 curated atmospheric photographic scenes spanning 2024–2026 with realistic camera EXIF metadata, color palettes, people clusters, and geographic locations. No account, remote server, or Nimi sign-in is required to browse, search, filter, favorite, archive, or manage albums.
2. **Upload real local photos** — Drag and drop JPEG, PNG, or WebP images directly onto the timeline or click **Upload** in the top bar. Immich reads image dimensions and parses standard JPEG EXIF metadata (camera body, lens, aperture, shutter speed, ISO, capture timestamp, and GPS coordinates) entirely inside your browser.
3. **Inspect EXIF & organize memories** — Click any photo to open the full-screen Lightbox with keyboard navigation (`←`/`→`/`Esc`), editable captions and tags, dominant 5-color palette swatches, and complete EXIF details. Use multi-select checkboxes on the timeline to batch-add photos to albums, mark favorites, archive, or move items to trash.
4. **Browse Albums, People, Map & Backups** — Switch to **Albums** to manage curated collections, rename client-side People face-clusters, click geotagged pin clusters on the interactive SVG World Photo Map, or export and import `.immich-library.json` library backups with GPS coordinate stripping enabled by default.

## Configuration & Strictly Local-Only Album Curator (Nimi Runtime)

Click **Album Curator** in the top header whenever you want on-demand album curation and memory captions generated strictly by a local model on your connected Nimi device:

- **Strict `local_only: true` Routing** — The optional `local_photo_curator` AI slot declares `local_only: true` and `allowed_routes: [local]`. Nimi Runtime enforces that inference runs solely on a local on-device model and never routes photo metadata or prompts to cloud APIs.
- **Pre-Prompt GPS Stripping** — Before building the prompt, Immich strips all exact GPS latitude and longitude coordinates from every photo record, passing only safe metadata (photo IDs, titles, general city/country names, dates, camera gear, and tags). You can inspect the exact stripped JSON payload inside the drawer.
- **One-Click Album & Caption Creation** — Click **Create Curated Album & Captions** to save the proposed album into your local library and write the drafted memory captions directly onto the matching photos.

If Nimi is disconnected or no local model is assigned to `local_photo_curator`, invoking the curator opens contextual Nimi guidance while keeping all local photos, albums, captions, and filters completely intact.

## Privacy-Safe Cross-App Library Integration

When connected to Nimi Runtime, Immich passively registers the read-only local integration `io.github.nimiplatform.immich.library.v1` exposing:

- `library.list_albums`: returns local album titles, descriptions, photo counts, and date spans — never raw GPS coordinates.
- `library.get_stats`: returns aggregate photo library statistics (active/favorite/archived/trash counts, album and people counts, top camera bodies, and unique countries) — never raw GPS latitude or longitude.

## Data Handling & Privacy

- All local photos, captions, EXIF metadata, albums, people cluster names, and preferences are persisted locally in browser storage (`localStorage`) on your device.
- Immich makes zero direct external network requests and collects zero analytics or telemetry.
- `.immich-library.json` backups enable GPS coordinate stripping by default so shared or archived metadata never leaks precise home or travel coordinates unless you explicitly opt in.

## Limitations

- This standalone local web studio stores uploaded image previews inside browser storage (`localStorage`), which is subject to browser quota limits; very large original photo files are automatically scaled into compact local gallery previews when stored.
- Client-side People clusters are local manual/metadata groupings rather than a background Python facial-recognition server daemon.
- On-device Album Curator generation requires a local text-generation model configured in Nimi Runtime.

## Help & Upstream Project

- Immich Nimi adaptation & issue tracker: https://github.com/nimiplatform/immich/issues
- Upstream Immich project (AGPL-3.0 License): https://github.com/immich-app/immich
- Immich documentation: https://immich.app/docs
