# Folio

A fast, local-first desktop library for **eBooks, PDFs, comics/manga and audiobooks** — for **Windows 11** and **macOS** (Apple Silicon & Intel). No server, no Docker, no account: point it at your folders and read.

Built with **Tauri v2** (Rust + the OS WebView), **React 19**, TypeScript, Vite, Tailwind CSS v4, Zustand and SQLite.

---

## Features

| Area | What you get |
| --- | --- |
| **Formats** | EPUB 2/3, PDF, MOBI, AZW3, FB2 · CBZ, CBR, CB7, image folders · M4B (with embedded chapters), MP3, M4A, OPUS, OGG, FLAC, and folders of tracks |
| **Library engine** | Multi-folder Rust scanner, incremental re-indexing, live file watching, automatic grouping of multiple formats of the same work, embedded metadata + cover extraction |
| **Covers & colour** | Covers decoded on background threads into a WebP cache (320px / 640px). A median-cut extractor stores a 5-colour palette per book, with a WCAG-AA-safe accent |
| **Adaptive theming** | Opening a book, its player, or hovering a cover smoothly re-tints the app (600ms CSS-variable morph) |
| **Backdrops** | Galaxy / Event Horizon, Starfield & Constellations, Aurora Mesh, and atmospheric pictures (5 bundled + your own). One 30fps-capped canvas; everything pauses when the window is unfocused, minimised, a reader is open, or Eco Mode is on |
| **Dashboard** | Reading streak, currently reading, yearly goal ring, Reading DNA, monthly challenge, daily highlight, forgotten gems, reading rhythm — reorderable/hideable |
| **Organisation** | Libraries (Audiobooks / Books / Comics & Manga / Multi-Format), Authors, Genres, Series, Collections, rule-based Smart Scopes, `Ctrl/⌘ + K` command palette |
| **Book detail** | Cover glow, rating, status, review, reading analytics (sessions, time, sparkline), editable metadata with Open Library / Google Books lookup, formats, similar books |
| **EPUB reader** | Two-page spread / single page / continuous scroll, typography controls, 4 themes (Paper, Sepia, Slate, OLED), TOC, search, highlights & notes, footnote pop-ups, bookmarks |
| **Comic reader** | Manga (RTL), Comic (LTR), Webtoon, Double-page with cover offset; fit width/height/original, zoom & pan; next 3 pages pre-fetched in Rust |
| **PDF reader** | pdf.js canvas rendering with text selection, zoom, outline, dark-mode smart inversion |
| **Audiobooks** | Persistent mini player + full-screen player, chapters, 0.5×–4× with pitch preservation, ±15/30s, sleep timer, bookmarks, OS media controls (Windows SMTC / macOS Now Playing via the Media Session API) |
| **Stats** | Heat-map, time-of-day, monthly finishes, genres, history, achievements |
| **Updates** | Built-in **Check for Updates** (Settings → About & Updates, and the version badge in the sidebar), optional check on startup, signed in-place updates |

All data lives in a SQLite database (WAL mode) in the OS app-data folder; your book files are never modified.

---

## Development

### Prerequisites

- **Node.js 20+** and npm
- **Rust** (stable) — <https://rustup.rs>
- Platform tooling for Tauri: <https://v2.tauri.app/start/prerequisites/>
  - **Windows 11:** Microsoft C++ Build Tools ("Desktop development with C++") — WebView2 is already part of Windows 11
  - **macOS:** Xcode Command Line Tools (`xcode-select --install`)

### Run

```bash
npm install
npm run tauri dev
```

`npm run dev` alone serves the UI in a browser with mock data — handy for styling work.

### Test

```bash
cd src-tauri && cargo test
```

### Regenerate artwork

The app icon and bundled backdrops are rendered procedurally (no third-party images). Requires `cwebp` (libwebp):

```bash
npm run assets
npx tauri icon src-tauri/icons/app-icon.png
```

---

## Building installers locally

```bash
# Windows → NSIS .exe + .msi   (run on Windows)
npm run tauri build -- --bundles nsis,msi

# macOS → universal .dmg + .app (run on a Mac)
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run tauri build -- --target universal-apple-darwin
```

Output lands in `src-tauri/target/**/release/bundle/`.

- The Windows installer embeds the WebView2 bootstrapper, creates Start-menu/Desktop shortcuts and a clean uninstaller.
- The DMG uses the drag-to-Applications layout.

> Local builds also try to sign the updater bundles. Without the private key set you'll see a signing error at the very end — either export the key (below) or pass `--config '{"bundle":{"createUpdaterArtifacts":false}}'`.

---

## Auto-updates

Folio uses `tauri-plugin-updater`. Each release publishes a `latest.json` plus signed bundles to GitHub Releases; the app reads

```
https://github.com/manuelrdev/folio/releases/latest/download/latest.json
```

> **The repository must be public** (or the endpoint pointed at a public host) for installed apps to reach `latest.json` — GitHub doesn't serve release assets of private repos anonymously.

### Signing keys

Update bundles are signed with a minisign keypair. The **public** key is in `src-tauri/tauri.conf.json → plugins.updater.pubkey`. The **private** key must never be committed.

To create a new pair (e.g. if you fork):

```bash
npx tauri signer generate -w ~/.tauri/folio.key
```

1. Put the contents of `~/.tauri/folio.key.pub` into `plugins.updater.pubkey`.
2. Add repository secrets (GitHub → Settings → Secrets and variables → Actions):
   - `TAURI_SIGNING_PRIVATE_KEY` — contents of `~/.tauri/folio.key`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` — the password you chose (empty if none)
3. Back up the private key. If it's lost, existing installs can't verify future updates.

For a local signed build:

```bash
export TAURI_SIGNING_PRIVATE_KEY="$(cat ~/.tauri/folio.key)"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""
npm run tauri build
```

---

## Releasing

1. Bump the version everywhere:
   ```bash
   node scripts/bump-version.mjs 0.2.0
   ```
2. Commit and tag:
   ```bash
   git commit -am "Release v0.2.0"
   git tag v0.2.0
   git push && git push --tags
   ```
3. `.github/workflows/release.yml` builds Windows (NSIS + MSI) and macOS (universal DMG) with `tauri-apps/tauri-action`, signs the update bundles and publishes the release with `latest.json`. Installed copies will offer the update via **Check for Updates**.

`.github/workflows/build.yml` runs on every push to `main`: it compiles, runs the Rust tests, and uploads an unsigned Windows installer as a workflow artifact (Actions → Build → *folio-windows-installers*) for quick testing.

### Code signing (optional)

Builds are unsigned by default:

- **Windows:** SmartScreen may warn on first run → *More info → Run anyway*.
- **macOS:** Gatekeeper will block an unsigned, un-notarised app downloaded from the internet. Right-click → **Open**, or run `xattr -cr /Applications/Folio.app`.

To sign/notarise macOS builds, add the `APPLE_*` secrets referenced in `release.yml` (see the [Tauri macOS signing guide](https://v2.tauri.app/distribute/sign/macos/)). For Windows signing see the [Tauri Windows signing guide](https://v2.tauri.app/distribute/sign/windows/).

---

## Project layout

```
src/                      React app
  components/backdrop/    AmbientBackdrop + capped-FPS star canvas
  components/shell/       Sidebar, command palette, audio player, update modal, editors
  components/widgets/     Dashboard widgets
  pages/                  Dashboard, library views, book detail, stats, settings…
  readers/                EPUB, PDF, comic, MOBI/FB2 readers
  store/                  Zustand stores (library, settings, theme, player, updater…)
  lib/                    API bindings, mock backend, stats, scopes, colour utils
src-tauri/src/
  db.rs                   SQLite schema & migrations (WAL)
  scanner.rs              Folder discovery, incremental indexing, grouping, watcher
  meta/                   EPUB, MOBI/AZW3, FB2, comic and audio metadata
  covers.rs, palette.rs   WebP thumbnail cache, median-cut palette + WCAG accent
  pages.rs                folio:// comic page server with LRU + prefetch
  commands.rs             Tauri commands
scripts/                  Asset generator, version bump
```

## Keyboard shortcuts

| Where | Keys |
| --- | --- |
| Anywhere | `Ctrl/⌘ + K` command palette · `Ctrl/⌘ + Space` play/pause audiobook |
| EPUB / MOBI / FB2 | `←/→`, `Space`, `PageUp/PageDown` · `Esc` close |
| Comics | `←/→` (direction-aware), `Space`, `Home/End`, `+/-/0` zoom, `f` fit, `m` mode |
| PDF | `←/→`, `Ctrl/⌘ + =/-/0` zoom |

## Credits

UI/UX and feature set inspired by [BookOrbit](https://github.com/bookorbit/bookorbit). Folio is an independent project.
