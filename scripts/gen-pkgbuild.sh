#!/usr/bin/env bash
# Prints the Arch Linux / CachyOS PKGBUILD for a release. It repackages the
# release's .deb, so it needs no compiler and installs in seconds.
# Usage: scripts/gen-pkgbuild.sh <version> <deb sha256> <LICENSE sha256> [local]
#   local: take Folio_<version>_amd64.deb and LICENSE from the PKGBUILD's folder (CI)
set -euo pipefail
version=$1 deb_sum=$2 license_sum=$3 mode=${4:-release}
repo="https://github.com/manuelrdev/folio"
if [ "$mode" = local ]; then
  deb_src="Folio_\${_ver}_amd64.deb"
  license_src="LICENSE"
else
  deb_src="Folio_\${_ver}_amd64.deb::$repo/releases/download/v\${_ver}/Folio_\${_ver}_amd64.deb"
  license_src="LICENSE::https://raw.githubusercontent.com/manuelrdev/folio/v\${_ver}/LICENSE"
fi
cat <<PKGBUILD
# Maintainer: Folio contributors
pkgname=folio-bin
pkgver=${version//-/_}
_ver=$version
pkgrel=1
pkgdesc="Local-first reader for eBooks, comics & manga and audiobooks"
arch=('x86_64')
url="$repo"
license=('MIT')
depends=('webkit2gtk-4.1' 'gtk3' 'gst-plugins-base' 'gst-plugins-good' 'dbus' 'hicolor-icon-theme')
optdepends=('gst-libav: AAC / M4B audiobooks'
            'gst-plugins-bad: more audio formats'
            'gnome-keyring: keep the GitHub sync token (or any Secret Service provider, e.g. KWallet)')
provides=('folio')
conflicts=('folio')
options=('!strip' '!debug')
source=("$deb_src"
        "$license_src")
sha256sums=('$deb_sum'
            '$license_sum')

package() {
  bsdtar -xf "\$srcdir"/data.tar.* -C "\$pkgdir"
  install -Dm644 "\$srcdir/LICENSE" "\$pkgdir/usr/share/licenses/\$pkgname/LICENSE"
}
PKGBUILD
