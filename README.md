<div align="center">

<img src="docs/logo.png" width="128" height="128" alt="Folio logo" />

# Folio

**Your whole library — eBooks, comics & manga, and audiobooks — in one beautiful, fast, local-first desktop app.**

[![Download for Windows](https://img.shields.io/badge/Download-Windows%2011-0078D4?style=for-the-badge&logo=windows11&logoColor=white)](https://github.com/manuelrdev/folio/releases/latest/download/Folio-Windows-x64-Setup.exe)
[![Download for macOS](https://img.shields.io/badge/Download-macOS-000000?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/manuelrdev/folio/releases/latest/download/Folio-macOS-Universal.dmg)

[![Latest release](https://img.shields.io/github/v/release/manuelrdev/folio?label=latest&color=10d9a8)](https://github.com/manuelrdev/folio/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Build](https://github.com/manuelrdev/folio/actions/workflows/build.yml/badge.svg)](https://github.com/manuelrdev/folio/actions/workflows/build.yml)

<img src="docs/screenshots/dashboard.jpg" alt="Folio dashboard" width="100%" />

</div>

---

## Introduction

Folio turns the folders of books already on your computer into a library that's a pleasure to browse. Point it at a folder and it finds your EPUBs, PDFs, comics and audiobooks, pulls out covers and metadata, and keeps everything in sync as files come and go.

There's **no server, no account and no cloud**: everything runs on your machine and your files are never modified. Folio is **free and open source** under the MIT license.

**Highlights**

- 📚 **Every format in one place.** EPUB, PDF, MOBI/AZW3, FB2, CBZ/CB7 comics and image folders, plus M4B/MP3/M4A/OPUS/OGG/FLAC audiobooks. Editions of the same title are grouped together.
- 🎨 **A library that matches your books.** Each cover's colours are extracted automatically. Open a book and the whole app (accents, glow, the animated background) shifts to match it.
- 🌌 **Ambient backdrops.** Galaxy, starfield, aurora, or a picture of your own. They pause when you're reading or the window is in the background, so your battery doesn't pay for it.
- 📖 **Readers that get out of the way.** Two-page book spreads, manga right-to-left, webtoon scrolling, PDF dark mode, and an audiobook player with chapters, speed control, sleep timer and your keyboard's media keys.
- 📈 **Your reading life at a glance.** Streaks, yearly goals, a "Reading DNA" profile, highlights, history and achievements.
- 🔄 **Updates itself.** Use *Check for Updates* in the app; no reinstalling needed.

---

## Download

| Platform | Installer | Notes |
| --- | --- | --- |
| **Windows 10 / 11** (64-bit) | [**Folio-Windows-x64-Setup.exe**](https://github.com/manuelrdev/folio/releases/latest/download/Folio-Windows-x64-Setup.exe) · [.msi](https://github.com/manuelrdev/folio/releases/latest/download/Folio-Windows-x64.msi) | Installs per-user with Start-menu & desktop shortcuts |
| **macOS 11+** (Apple Silicon & Intel) | [**Folio-macOS-Universal.dmg**](https://github.com/manuelrdev/folio/releases/latest/download/Folio-macOS-Universal.dmg) | Open the DMG and drag Folio to Applications |

All versions and release notes: **[Releases](https://github.com/manuelrdev/folio/releases)**.

> **First launch:** the installers aren't code-signed yet, so the operating system will be cautious.
> - **Windows:** if SmartScreen appears, click **More info → Run anyway**.
> - **macOS:** right-click Folio in Applications → **Open** → **Open**. If macOS says the app "is damaged", run `xattr -cr /Applications/Folio.app` in Terminal, then open it again.

**Getting started:** open **Settings → Library Folders → Add folder**, choose where your books live, and Folio does the rest.

---

## Screenshots

| | |
| --- | --- |
| <img src="docs/screenshots/book-detail.jpg" alt="Book detail page with colours matched to the cover" /> **Book details** — the page takes on the cover's colours, with your reading analytics, review and metadata. | <img src="docs/screenshots/player.jpg" alt="Full-screen audiobook player" /> **Audiobook player** — chapters, 0.5×–4× speed, sleep timer, bookmarks and OS media controls. |
| <img src="docs/screenshots/library.jpg" alt="Library grid" /> **Library** — fast, virtualised cover grid with filters and sorting. | <img src="docs/screenshots/stats.jpg" alt="Statistics" /> **Statistics** — activity heat-map, time of day, genres and your Reading DNA. |
| <img src="docs/screenshots/explore.jpg" alt="Explore authors" /> **Explore** — browse by author, genre or series. | <img src="docs/screenshots/dashboard.jpg" alt="Dashboard" /> **Dashboard** — streaks, goals, highlights and what to read next. |

<sub>Screenshots use made-up sample books.</sub>

---

## Features

| Area | Details |
| --- | --- |
| **Formats** | EPUB 2/3, PDF, MOBI, AZW3, FB2 · CBZ, CB7, image folders (and `.cbr` files that are ZIP/7z inside) · M4B with embedded chapters, MP3, M4A, OPUS, OGG, FLAC, folders of tracks |
| **Library** | Multi-folder scanning, live file watching, incremental re-indexing, automatic multi-format grouping, embedded metadata & covers, optional lookup from Open Library / Google Books |
| **Organisation** | Audiobooks / Books / Comics & Manga / Multi-Format libraries, Authors, Genres, Series, Collections, rule-based **Smart Scopes**, `Ctrl/⌘ + K` command palette |
| **EPUB reader** | Two-page spread, single page or continuous scroll · font, size, spacing, margins, alignment · Paper, Sepia, Slate and OLED themes · contents, search, highlights & notes, footnote pop-ups, bookmarks |
| **Comic & manga reader** | Manga (right-to-left), Comic (left-to-right), Webtoon, Double-page with cover offset · fit width/height/original, zoom & pan · next pages pre-loaded |
| **PDF reader** | Smooth rendering with text selection, zoom, outline and dark-mode inversion |
| **Audiobooks** | Mini player while browsing + full-screen player · chapters, ±15/30 s, 0.5×–4× with pitch preservation, sleep timer, bookmarks, Windows/macOS media controls |
| **Insights** | Reading streak, yearly goal, monthly challenge, Reading DNA, daily highlight, forgotten gems, reading rhythm, history and achievements |
| **Personalisation** | Galaxy / Starfield / Aurora / picture backdrops (or your own image), accent colour, Eco Mode, 5 interface languages |
| **Privacy** | Fully offline. Your library database lives in your OS app-data folder; online metadata lookup happens only when you press *Fetch online* |

---

## Building from source

Folio is built with **[Tauri v2](https://v2.tauri.app)** (Rust + the system WebView), **React 19**, TypeScript, Vite, Tailwind CSS v4, Zustand and SQLite.

**Prerequisites:** Node.js 20+, Rust (stable, via <https://rustup.rs>) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS (Windows: *Microsoft C++ Build Tools*; macOS: `xcode-select --install`).

```bash
git clone https://github.com/manuelrdev/folio.git
cd folio
npm install
npm run tauri dev          # run the app
```

```bash
cd src-tauri && cargo test # Rust unit tests
```

`npm run dev` on its own serves the UI in a browser with sample data, which is handy for design work.

### Installers

```bash
# Windows (run on Windows): NSIS .exe + .msi
npm run tauri build -- --bundles nsis,msi

# macOS (run on a Mac): universal .dmg
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run tauri build -- --target universal-apple-darwin
```

Local builds also try to sign updater bundles. Without the private key, add `--config '{"bundle":{"createUpdaterArtifacts":false}}'`.

### Releasing (maintainers)

1. `node scripts/bump-version.mjs 0.2.0` updates the version in all three manifests.
2. `git commit -am "Release v0.2.0" && git tag v0.2.0 && git push && git push --tags`
3. [`release.yml`](.github/workflows/release.yml) builds Windows and macOS installers, signs the update bundles, publishes the GitHub Release with `latest.json`, and attaches the fixed-name installers linked above.

**Update signing:** updates are verified with a minisign key. The public key is in `src-tauri/tauri.conf.json`. The private key is stored only as the `TAURI_SIGNING_PRIVATE_KEY` repository secret (plus `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` if it has one) and must never be committed. To make your own: `npx tauri signer generate -w ~/.tauri/folio.key`.

Every push to `main` also runs [`build.yml`](.github/workflows/build.yml), which runs the tests and uploads an unsigned Windows installer as a workflow artifact.

### Project layout

```
src/                     React app (pages, readers, components, Zustand stores)
src-tauri/src/           Rust: SQLite schema, scanner & watcher, metadata, covers & palettes, comic page server
scripts/                 Backdrop generator, version bump
docs/                    Logo and screenshots for this README
```

---

## Contributing

Bug reports and pull requests are welcome. Please open an [issue](https://github.com/manuelrdev/folio/issues) describing what happened, your OS, and the file format involved.

## License

Folio is released under the **[MIT License](LICENSE)**. You're free to use, modify and redistribute it.

### Third-party software & assets

Folio is built on open-source components, each under its own permissive license (MIT, Apache-2.0, BSD, ISC, Zlib or similar). Notable ones:

- [Tauri](https://tauri.app) (MIT/Apache-2.0)
- [React](https://react.dev) (MIT)
- [epub.js](https://github.com/futurepress/epub.js) (BSD-2-Clause)
- [PDF.js](https://mozilla.github.io/pdf.js/) (Apache-2.0)
- [Lucide icons](https://lucide.dev) (ISC)
- [Motion](https://motion.dev) (MIT)
- [SQLite](https://sqlite.org) (public domain) via rusqlite (MIT)
- [image-rs](https://github.com/image-rs/image) (MIT/Apache-2.0)
- [libwebp](https://chromium.googlesource.com/webm/libwebp) (BSD)
- [lofty](https://github.com/Serial-ATA/lofty-rs) and [mp4ameta](https://github.com/Saecki/mp4ameta) (MIT/Apache-2.0)
- [mobi-rs](https://github.com/vv9k/mobi-rs) (MIT)
- [sevenz-rust](https://github.com/dyz1990/sevenz-rust) (Apache-2.0)

Full license texts ship with each package (`node_modules/*/LICENSE`, `cargo metadata`).

RAR-compressed comics aren't supported because no open-source RAR decoder exists. Convert them to CBZ with any archive tool.

The bundled background images are original, procedurally generated artwork ([`scripts/generate-assets.mjs`](scripts/generate-assets.mjs)) released with the project under MIT. No fonts are bundled; Folio uses your system's fonts.

UI ideas were inspired by [BookOrbit](https://github.com/bookorbit/bookorbit). Folio is an independent project and contains no BookOrbit code or assets.
