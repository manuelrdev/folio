#!/usr/bin/env bash
# Folio installer for Linux — installs (or updates) the latest release with your
# distribution's own package manager, so it can be removed the normal way later.
#
#   curl -fsSL https://raw.githubusercontent.com/manuelrdev/folio/main/scripts/install-linux.sh | bash
#
#   Arch, CachyOS, EndeavourOS, Manjaro  → builds the folio-bin package, installs it with pacman
#   Ubuntu, Debian, Mint, Pop!_OS…       → installs the .deb with apt
#   Fedora, Nobara, RHEL-likes           → installs the .rpm with dnf
#   openSUSE                             → installs the .rpm with zypper
#   anything else                        → AppImage in ~/.local/bin plus a menu entry
#
# Set FOLIO_APPIMAGE=1 to force the AppImage (no root needed).
set -euo pipefail

REPO="manuelrdev/folio"
LATEST="https://github.com/$REPO/releases/latest/download"

bold() { printf '\033[1m%s\033[0m\n' "$*"; }
info() { printf '\033[36m==>\033[0m %s\n' "$*"; }
die() { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = Linux ] || die "this installer is for Linux."
[ "$(uname -m)" = x86_64 ] || die "Folio for Linux is built for x86_64 only (this machine is $(uname -m))."

if command -v curl >/dev/null; then
  fetch() { curl -fL --progress-bar -o "$2" "$1"; }
elif command -v wget >/dev/null; then
  fetch() { wget -q --show-progress -O "$2" "$1"; }
else
  die "please install curl or wget first."
fi

if [ "$(id -u)" = 0 ]; then SUDO=""; else
  command -v sudo >/dev/null || die "sudo is required to install system packages (or set FOLIO_APPIMAGE=1)."
  SUDO="sudo"
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# --- detect the distribution family -------------------------------------------
ID="" ID_LIKE=""
# shellcheck disable=SC1091
[ -r /etc/os-release ] && . /etc/os-release
family="other"
for id in $ID $ID_LIKE; do
  case "$id" in
    arch|cachyos|endeavouros|manjaro|garuda|artix) family=arch; break ;;
    debian|ubuntu|linuxmint|pop|elementary|zorin|neon) family=debian; break ;;
    fedora|nobara|rhel|centos|rocky|almalinux|ultramarine) family=fedora; break ;;
    opensuse*|suse|sles) family=suse; break ;;
  esac
done
[ "${FOLIO_APPIMAGE:-}" = 1 ] && family=other

bold "Installing Folio for ${PRETTY_NAME:-Linux}"

case "$family" in
  arch)
    [ "$(id -u)" = 0 ] && die "makepkg can't run as root: run this installer as your normal user."
    info "Building the folio-bin package (repackages the official .deb — no compiling)"
    $SUDO pacman -S --needed --noconfirm base-devel
    fetch "$LATEST/PKGBUILD" "$tmp/PKGBUILD"
    (cd "$tmp" && makepkg -si --noconfirm --needed)
    ;;
  debian)
    info "Downloading the .deb"
    fetch "$LATEST/Folio-Linux-amd64.deb" "$tmp/folio.deb"
    chmod 644 "$tmp/folio.deb" && chmod 755 "$tmp"  # let apt's sandbox user read it
    $SUDO apt-get update -qq
    $SUDO apt-get install -y "$tmp/folio.deb"
    # AAC / M4B audiobooks
    $SUDO apt-get install -y gstreamer1.0-libav >/dev/null 2>&1 || true
    ;;
  fedora)
    info "Downloading the .rpm"
    fetch "$LATEST/Folio-Linux-x86_64.rpm" "$tmp/folio.rpm"
    $SUDO dnf install -y "$tmp/folio.rpm"
    # AAC / M4B audiobooks (Fedora's codec-limited build; RPM Fusion's gstreamer1-libav also works)
    $SUDO dnf install -y gstreamer1-plugin-libav >/dev/null 2>&1 || true
    ;;
  suse)
    info "Downloading the .rpm"
    fetch "$LATEST/Folio-Linux-x86_64.rpm" "$tmp/folio.rpm"
    $SUDO zypper --non-interactive install --allow-unsigned-rpm "$tmp/folio.rpm"
    ;;
  other)
    info "Installing the AppImage to ~/.local/bin (no root needed)"
    bin="$HOME/.local/bin"
    apps="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
    icons="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/128x128/apps"
    mkdir -p "$bin" "$apps" "$icons"
    fetch "$LATEST/Folio-Linux-x86_64.AppImage" "$tmp/Folio.AppImage"
    install -m 755 "$tmp/Folio.AppImage" "$bin/Folio.AppImage"
    fetch "https://raw.githubusercontent.com/$REPO/main/src-tauri/icons/128x128.png" "$icons/folio.png" || true
    cat >"$apps/folio.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Folio
Comment=Read eBooks, comics and listen to audiobooks
Exec=$bin/Folio.AppImage
Icon=folio
Categories=Office;Viewer;
Terminal=false
DESKTOP
    command -v update-desktop-database >/dev/null && update-desktop-database "$apps" >/dev/null 2>&1 || true
    if ! ldconfig -p 2>/dev/null | grep -q libfuse.so.2; then
      echo
      echo "Note: AppImages need FUSE 2 (libfuse2 / fuse2 / fuse-libs). Without it, run:"
      echo "  $bin/Folio.AppImage --appimage-extract-and-run"
    fi
    ;;
esac

echo
if [ "$family" = other ]; then
  bold "Folio is installed. Open it from your app menu, or run: ~/.local/bin/Folio.AppImage"
else
  bold "Folio is installed. Open it from your app menu, or run: folio"
fi
