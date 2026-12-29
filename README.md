<div align="center">

<img src="docs/logo.png" width="128" height="128" alt="Folio logo" />

# Folio

**Your whole library — eBooks, comics & manga, and audiobooks — in one beautiful, fast, local-first desktop app for Windows, macOS and Linux.**

[![Download for Windows](https://img.shields.io/badge/Download-Windows%2011-0078D4?style=for-the-badge&logo=windows11&logoColor=white)](https://github.com/manuelrdev/folio/releases/latest/download/Folio-Windows-x64-Setup.exe)
[![Download for macOS](https://img.shields.io/badge/Download-macOS-000000?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/manuelrdev/folio/releases/latest/download/Folio-macOS-Universal.dmg)
[![Download for Linux](https://img.shields.io/badge/Download-Linux-FCC624?style=for-the-badge&logo=linux&logoColor=black)](#linux)

[![Latest release](https://img.shields.io/github/v/release/manuelrdev/folio?label=latest&color=10d9a8)](https://github.com/manuelrdev/folio/releases/latest)

<img src="docs/screenshots/dashboard.jpg" alt="Folio dashboard" width="100%" />

</div>

---

## Introduction

Folio turns the folders of books already on your computer into a library that's a pleasure to browse. Point it at a folder and it finds your EPUBs, PDFs, comics and audiobooks, pulls out covers and metadata, and keeps everything in sync as files come and go.

There's **no server, no account and no cloud**: everything runs on your machine and your files are never modified. Folio is **free**.

**Highlights**

- 📚 **Every format in one place.** EPUB, PDF, MOBI/AZW3, FB2, CBZ/CB7 comics and image folders, plus M4B/MP3/M4A/OPUS/OGG/FLAC audiobooks. Editions of the same title are grouped together.
- 🎨 **A library that matches your books.** Each cover's colours are extracted automatically. Open a book and the whole app (accents, glow, the animated background) shifts to match it.
- 🌌 **Ambient backdrops.** A cozy fireside, a rainy window, galaxy, starfield, aurora, or a picture of your own. They run on one frame-capped clock and stop completely when you're reading, listening full-screen or the window is in the background, so your battery and GPU don't pay for it.
- 🖍️ **A real highlighter.** Pick one of six colours and mark text as you read. Slipped? Erase it, undo it, or remove it from the notes list.
- 📖 **Readers that get out of the way.** Two-page book spreads whose pages really turn, manga right-to-left, webtoon scrolling, PDF dark mode, and an audiobook player with chapters, speed control, sleep timer and your keyboard's media keys.
- 📈 **Your reading life at a glance.** Streaks, yearly goals, a "Reading DNA" profile, highlights, history and achievements.
- ✍️ **Write on the page.** Apple Pencil, pen tablet or mouse: notes in the margins of PDFs *and* EPUBs, with pen, marker and eraser.
- 📱 **On your iPad too.** The same library and readers, made for touch: turn pages with your finger, draw highlights, add books from Files.
- 🔄 **Updates itself.** Use *Check for Updates* in the app; no reinstalling needed.

---

## Download

| Platform | Installer | Notes |
| --- | --- | --- |
| **Windows 10 / 11** (64-bit) | [**Folio-Windows-x64-Setup.exe**](https://github.com/manuelrdev/folio/releases/latest/download/Folio-Windows-x64-Setup.exe) · [.msi](https://github.com/manuelrdev/folio/releases/latest/download/Folio-Windows-x64.msi) | Installs per-user with Start-menu & desktop shortcuts |
| **macOS 11+** (Apple Silicon & Intel) | [**Folio-macOS-Universal.dmg**](https://github.com/manuelrdev/folio/releases/latest/download/Folio-macOS-Universal.dmg) | Open the DMG and drag Folio to Applications |
| **Linux** (x86_64) — CachyOS / Arch, Ubuntu / Debian, Fedora and more | [.deb](https://github.com/manuelrdev/folio/releases/latest/download/Folio-Linux-amd64.deb) · [.rpm](https://github.com/manuelrdev/folio/releases/latest/download/Folio-Linux-x86_64.rpm) · [AppImage](https://github.com/manuelrdev/folio/releases/latest/download/Folio-Linux-x86_64.AppImage) · [PKGBUILD](https://github.com/manuelrdev/folio/releases/latest/download/PKGBUILD) | One-line installer and per-distro guide below ⬇ |

All versions and release notes: **[Releases](https://github.com/manuelrdev/folio/releases)**.

> **First launch:** the installers aren't code-signed yet, so the operating system will be cautious.
> - **Windows:** if SmartScreen appears, click **More info → Run anyway**.
> - **macOS:** right-click Folio in Applications → **Open** → **Open**. If macOS says the app "is damaged", run `xattr -cr /Applications/Folio.app` in Terminal, then open it again.

**Getting started:** open **Settings → Library Folders → Add folder**, choose where your books live, and Folio does the rest.

---

## Linux

Folio runs natively on Linux (x86_64) with the system WebKitGTK, so it's light on RAM and starts fast. Pick your distribution below, or use the installer that does it for you.

### One-line install (any distribution)

```bash
curl -fsSL https://raw.githubusercontent.com/manuelrdev/folio/main/scripts/install-linux.sh | bash
```

The [script](scripts/install-linux.sh) reads `/etc/os-release` and installs the latest release with your own package manager: **pacman** on CachyOS / Arch / EndeavourOS / Manjaro, **apt** on Ubuntu / Debian / Mint / Pop!_OS, **dnf** on Fedora / Nobara, **zypper** on openSUSE, and the **AppImage** (no root needed) anywhere else. Run it again any time to update. Prefer to see what it does first? Download it, read it, then run `bash install-linux.sh`.

<details open>
<summary><b>🐧 CachyOS / Arch Linux (and EndeavourOS, Manjaro)</b></summary>

Each release ships a `PKGBUILD` for a `folio-bin` package. It repackages the official `.deb`, so nothing is compiled and it installs in seconds:

```bash
sudo pacman -S --needed base-devel
mkdir -p ~/folio-pkg && cd ~/folio-pkg
curl -fsSLO https://github.com/manuelrdev/folio/releases/latest/download/PKGBUILD
makepkg -si
```

For AAC / M4B audiobooks also install `sudo pacman -S gst-libav` (CachyOS usually has it already).
**Updating:** repeat the steps above, or re-run the one-line installer. Folio tells you when a new version is out, and pacman stays in charge of the files.
**Removing:** `sudo pacman -R folio-bin`

</details>

<details>
<summary><b>🟠 Ubuntu / Debian (and Linux Mint, Pop!_OS, Zorin, elementary)</b></summary>

Needs Ubuntu 22.04+ or Debian 12+.

```bash
cd /tmp
wget https://github.com/manuelrdev/folio/releases/latest/download/Folio-Linux-amd64.deb
sudo apt install ./Folio-Linux-amd64.deb
sudo apt install gstreamer1.0-libav   # AAC / M4B audiobooks
```

Or double-click the downloaded `.deb` to open it in the App Center.
**Updating:** *Settings → About & Updates → Check for Updates* installs the new `.deb` for you (it asks for your password).
**Removing:** `sudo apt remove folio`

</details>

<details>
<summary><b>🔵 Fedora (and Nobara, Ultramarine)</b></summary>

Needs Fedora 39+.

```bash
sudo dnf install https://github.com/manuelrdev/folio/releases/latest/download/Folio-Linux-x86_64.rpm
sudo dnf install gstreamer1-plugin-libav   # AAC / M4B audiobooks
```

`gstreamer1-plugin-libav` is Fedora's own codec package. With [RPM Fusion](https://rpmfusion.org/Configuration) enabled, `gstreamer1-libav` covers more formats.
**Updating:** *Settings → About & Updates → Check for Updates* (asks for your password), or run the `dnf install` line again.
**Removing:** `sudo dnf remove folio`

</details>

<details>
<summary><b>📦 Any other distribution: AppImage</b></summary>

```bash
mkdir -p ~/.local/bin
wget -O ~/.local/bin/Folio.AppImage https://github.com/manuelrdev/folio/releases/latest/download/Folio-Linux-x86_64.AppImage
chmod +x ~/.local/bin/Folio.AppImage
~/.local/bin/Folio.AppImage
```

The AppImage carries its own audio codecs and updates itself from *Settings → About & Updates*. It needs FUSE 2 (`libfuse2`, `fuse2` or `fuse-libs`); without it, start it with `--appimage-extract-and-run`. The one-line installer also adds a menu entry for you.

</details>

<details>
<summary><b>🛠️ Linux troubleshooting</b></summary>

- **Blank or black window on NVIDIA.** Folio already turns off WebKitGTK's DMA-BUF renderer when it detects the proprietary NVIDIA driver. On other setups that show a blank window, start it with `WEBKIT_DISABLE_DMABUF_RENDERER=1 folio`. If your NVIDIA driver handles DMA-BUF fine, `FOLIO_KEEP_DMABUF=1 folio` keeps the faster path.
- **Audiobooks won't play or have no sound.** Install the GStreamer codecs: `gst-libav` (Arch / CachyOS), `gstreamer1.0-libav` (Ubuntu / Debian), `gstreamer1-plugin-libav` (Fedora).
- **"No system keyring is available" when connecting GitHub sync.** The token is kept in the freedesktop Secret Service. GNOME and KDE provide one; on other desktops install `gnome-keyring` (or use KeePassXC's Secret Service integration). Shared-folder sync needs no keyring.
- **Folders on external or network drives.** Folders under `/media`, `/run/media` and `/mnt`, and on NFS / SMB / FUSE mounts, are re-scanned every 5 minutes instead of watched, because Linux can't report changes made by other machines. *Settings → Library Folders → Rescan now* picks up changes right away.
- **Smoother on older GPUs.** On Linux, translucent panels skip the background blur, which WebKitGTK renders slowly. *Settings → Eco Mode* also pauses the animated backdrop.
- **Where are my data?** Library database and metadata are in `~/.local/share/app.folio.reader`, covers and caches in `~/.cache/app.folio.reader`. Your book folders are never modified.

</details>

---

## Screenshots

| | |
| --- | --- |
| <img src="docs/screenshots/reader.jpg" alt="EPUB reader with coloured highlights, the highlighter bar and the notes outline" /> **Reader & highlighter** — six colours, eraser, undo, and every highlight listed beside the page. | <img src="docs/screenshots/rainy-window.jpg" alt="Dashboard with the Rainy Window backdrop" /> **Rainy Window** — one of the two cozy backdrops; the other, Fireside, is in the picture at the top. |
| <img src="docs/screenshots/book-detail.jpg" alt="Book detail page with colours matched to the cover" /> **Book details** — the page takes on the cover's colours, with your reading analytics, review and metadata. | <img src="docs/screenshots/player.jpg" alt="Full-screen audiobook player" /> **Audiobook player** — chapters, 0.5×–4× speed, sleep timer, bookmarks and OS media controls. |
| <img src="docs/screenshots/library.jpg" alt="Library grid" /> **Library** — fast, virtualised cover grid with filters and sorting. | <img src="docs/screenshots/stats.jpg" alt="Statistics" /> **Statistics** — activity heat-map, time of day, genres and your Reading DNA. |
| <img src="docs/screenshots/explore.jpg" alt="Explore authors" /> **Explore** — browse by author, genre or series. | <img src="docs/screenshots/dashboard.jpg" alt="Dashboard" /> **Dashboard** — streaks, goals, highlights and what to read next. |

<sub>Screenshots use made-up sample books.</sub>

---

## Features

| Area | Details |
| --- | --- |
| **Formats** | EPUB 2/3, PDF, MOBI, AZW3, FB2 · CBZ, CB7, image folders (and `.cbr` files that are ZIP/7z inside) · M4B with embedded chapters, MP3, M4A, OPUS, OGG, FLAC, folders of tracks |
| **Library** | Multi-folder scanning, live file watching (periodic checks for external/network drives), incremental re-indexing, automatic multi-format grouping, embedded metadata & covers, smart file-name parsing (`Title -- Author -- Year -- Publisher -- isbn13 …`, `Author - Title (Year)`, `[Author] Title`) |
| **Book info** | Automatic lookup on **Open Library**, **Apple Books** and **Google Books** (ISBN first, then title + author). Textbooks are matched to **your edition**, using the edition and copyright year printed in the file, so a 15th edition gets the 15th edition's details and cover: clean title, authors, publisher, date, language, page count, subjects, synopsis and a high-resolution cover. Results are cached as JSON in the app-data `metadata/` folder. One-click *Fetch Book Info* per book and *Enrich Missing Metadata* in Settings |
| **Organisation** | Audiobooks / Books / Comics & Manga / Multi-Format libraries, Authors, Genres, Series, Collections, rule-based **Smart Scopes**, `Ctrl/⌘ + K` command palette |
| **EPUB reader** | Two-page spread, single page or continuous scroll · pages that turn like paper (switch it off under *Typography*; off by default on Linux) · font, size, spacing, margins, alignment · Paper, Sepia, Slate and OLED themes · contents, search, footnote pop-ups, bookmarks |
| **Study highlights** | In EPUB, PDF, MOBI, AZW3 and FB2: select text → 6 highlight colours, *Add note*, *Copy*. Or take the **highlighter** in hand (toolbar or `H`) and everything you select is marked in the chosen colour. **To remove a highlight:** click it and choose *Remove* (or press `Delete`), use the highlighter's *Erase* mode, undo the last one with `Ctrl/⌘ + Z`, or use the bin in the **Highlights & Notes** outline. The outline is grouped by page/chapter, with colour filter and search, and jumps straight to any highlight. PDFs need real text: scanned pages can't be highlighted |
| **Handwriting** | Write in PDFs and EPUBs with an Apple Pencil, a pen or the mouse (toolbar or `W`): pen, marker, eraser, undo. On an iPad the Pencil writes straight away while your fingers turn the pages. In a PDF notes stay on their page; in an EPUB they stay next to the words you wrote them by, also when the text size changes |
| **Keyboard** | `←` `→` / `Page Up` `Page Down` turn pages · `↑` `↓` turn pages, or scroll when the page is taller than the window · `H` highlighter · `W` write · `Esc` closes the menu, then the highlighter, then the book |
| **Comic & manga reader** | Manga (right-to-left), Comic (left-to-right), Webtoon, Double-page with cover offset · fit width/height/original, zoom & pan · next pages pre-loaded |
| **PDF reader** | **Single page** (fit width / fit page / zoom %), **two-page spread** sized to fill the window (with optional separate cover page) and **continuous scroll** · selectable text, outline, dark-mode inversion · page 1 becomes the cover when there is no better one |
| **Sync** | Reading progress, status, rating, highlights, handwriting and notes between your devices (Mac, Windows, Linux and iPad), matched by ISBN / file fingerprint (never by path). Either a **shared folder** (iCloud Drive, OneDrive, Dropbox, Google Drive, NAS) or a **private GitHub Gist** (iPad: Gist only). Books you're reading on the other computer appear on the Dashboard with a *Locate File* button |
| **Audiobooks** | Mini player while browsing + full-screen player · chapters, ±15/30 s, 0.5×–4× with pitch preservation, sleep timer, bookmarks, system media controls (Windows, macOS, and Linux where WebKitGTK exposes them) |
| **Insights** | Reading streak, yearly goal, monthly challenge, Reading DNA, daily highlight, forgotten gems, reading rhythm, history and achievements |
| **Personalisation** | Cozy Fireside / Rainy Window (with a matching warm colour scheme) / Galaxy / Starfield / Aurora / picture backdrops (or your own image), accent colour that can follow the backdrop, customisable dashboard widgets, Eco Mode (pauses the backdrop and turns off translucency blur), 5 interface languages |
| **Privacy** | Your library database, covers and metadata cache live in the OS app-data folders (`%APPDATA%` / `%LOCALAPPDATA%` on Windows, `~/Library` on macOS, `~/.local/share` / `~/.cache` on Linux), never in Documents or your book folders. Book info lookups send only a book's ISBN or title/author to Open Library, Apple Books and Google Books, and can be turned off in Settings → Book Info. Sync is off until you choose a method; a GitHub token is kept in the macOS Keychain / Windows Credential Manager / Linux Secret Service (GNOME Keyring, KWallet) |

---

## Help and ideas

Found a problem, or want to suggest something? [Open an issue](https://github.com/manuelrdev/folio/issues).

## License

The released app is covered by the [license](LICENSE) included here.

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

The bundled background images are original, procedurally generated artwork. No fonts are bundled; Folio uses your system's fonts.

UI ideas were inspired by [BookOrbit](https://github.com/bookorbit/bookorbit). Folio is an independent project and contains no BookOrbit code or assets.
