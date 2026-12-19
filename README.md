# Immich (Nimi Strict Local-Only Adaptation)

Privacy-first, strictly `local_only` Nimi v2 adaptation of [Immich](https://github.com/immich-app/immich) (`managed-web` + `web` carriers, dev port `4533`, `app_id: io.github.nimiplatform.immich`).

## Upstream Provenance & License

- **Upstream repository**: `https://github.com/immich-app/immich`
- **Upstream baseline commit**: `1889c09` (`fix(web): clarify external domain setting expects a URL (#33744)`)
- **License**: GNU Affero General Public License v3.0 (AGPL-3.0) — preserved verbatim in [LICENSE](./LICENSE).

## Key Features

- **Chronological Masonry Timeline & Scrubber (`src/components/TimelineView.tsx`)**: Date-grouped photo gallery with interactive year/month scrubber, 12 preloaded atmospheric procedural photographic scenes (`src/core/scenes.ts`), drag-and-drop local photo upload with pure TypeScript binary JPEG EXIF & dimension extraction (`src/core/exif.ts`), instant search (location, camera, lens, caption, tag, person), Favorites/Archive/Trash views, and multi-select batch album assignment.
- **Full-Screen Lightbox & EXIF Inspector (`src/components/LightboxModal.tsx`)**: Keyboard-accessible viewing stage with camera body, lens, exposure badges (`f/1.8`, `1/500s`, ISO), 5-swatch dominant color palette, editable captions/tags, people tags, and album picker.
- **Albums, People & World Photo Map (`src/components/AlbumsLibraryView.tsx`)**: Curated albums with collage covers, renameable People face-cluster cards, interactive SVG World Photo Map with clickable geotagged pin clusters, and `.immich-library.json` metadata backup export/import with default GPS coordinate stripping.
- **Strict `local_only` Nimi v2 Integration (`src/nimi/`)**:
  - `local_photo_curator` AI slot pinned to `local_only: true`, `allowed_routes: [local]`, `required: false`.
  - On-demand Album Curator & Memory Captioner drawer (`src/components/CuratorDrawer.tsx`) hosting `<nimi-model-pill slot-id="local_photo_curator">`, stripping exact GPS lat/lng before prompting, parsing structured/malformed small-model JSON resiliently, and saving curated albums + memory captions in 1 click.
  - Passive lifecycle (`src/nimi/runtime.ts`) retaining all local state across transient disconnects.
  - Read-only cross-app integration provider `io.github.nimiplatform.immich.library.v1` (`library.list_albums`, `library.get_stats`) that never exposes raw GPS coordinates.

## Development & Verification

```bash
pnpm install
pnpm exec nimi-app sync
pnpm exec tsc --noEmit
pnpm test
pnpm run build
pnpm run build:web
pnpm exec nimi-app check --json
pnpm exec nimi-app pack --target desktop-universal --json
```
