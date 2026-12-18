#!/usr/bin/env bash
set -euo pipefail

REPO="SrDouglax/Endash-One"
RELEASES="${ENDASH_RELEASES:-https://github.com/$REPO/releases/latest/download}"
ICON_URL="${ENDASH_ICON:-https://raw.githubusercontent.com/$REPO/main/apps/desktop/resources/icons/512x512.png}"
DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
APP_DIR="$DATA/endash-one"
APP="$APP_DIR/Endash-One.AppImage"
ENTRY="$DATA/applications/endash-one.desktop"
ICON="$DATA/icons/hicolor/512x512/apps/endash-one.png"
LINK="$HOME/.local/bin/endash-one"

say() { printf '%s\n' "$*"; }
fail() { printf 'Endash One could not be installed. %s\n' "$*" >&2; exit 1; }

refresh_menu() {
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q "$DATA/applications" 2>/dev/null || true
  command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q -t "$DATA/icons/hicolor" 2>/dev/null || true
}

uninstall() {
  rm -f "$APP" "$ENTRY" "$ICON"
  [ -L "$LINK" ] && rm -f "$LINK"
  rmdir "$APP_DIR" 2>/dev/null || true
  refresh_menu
  say "Endash One was removed. Your agents and history are still in ~/.endash."
}

digest() {
  if command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha512 -binary "$1" | base64 -w0
  elif command -v xxd >/dev/null 2>&1; then
    sha512sum "$1" | cut -d' ' -f1 | xxd -r -p | base64 -w0
  else
    fail "Install openssl or xxd so the download can be verified."
  fi
}

install_app() {
  [ "$(uname -s)" = Linux ] || fail "It runs on Linux only."
  [ "$(uname -m)" = x86_64 ] || fail "Only x86_64 builds exist for now."
  command -v curl >/dev/null 2>&1 || fail "Install curl and run this again."

  WORK="$(mktemp -d)"
  trap 'rm -rf "$WORK"' EXIT

  curl -fsSL "$RELEASES/latest-linux.yml" -o "$WORK/latest.yml" || fail "No release was found on GitHub yet."
  local file sha version
  file="$(sed -n 's/^path: *//p' "$WORK/latest.yml" | tr -d "\"'")"
  sha="$(sed -n 's/^sha512: *//p' "$WORK/latest.yml" | tr -d "\"'")"
  version="$(sed -n 's/^version: *//p' "$WORK/latest.yml" | tr -d "\"'")"
  [ -n "$file" ] && [ -n "$sha" ] || fail "The release description is incomplete."

  say "Downloading Endash One $version"
  curl -fL --progress-bar "$RELEASES/$file" -o "$WORK/app" || fail "The download did not finish."
  [ "$(digest "$WORK/app")" = "$sha" ] || fail "The download does not match the release checksum."

  mkdir -p "$APP_DIR" "$(dirname "$ENTRY")" "$(dirname "$ICON")" "$(dirname "$LINK")"
  install -m 755 "$WORK/app" "$APP"
  curl -fsSL "$ICON_URL" -o "$WORK/icon.png" && install -m 644 "$WORK/icon.png" "$ICON" || say "The icon could not be downloaded, the shortcut uses a generic one."
  ln -sf "$APP" "$LINK"

  cat > "$ENTRY" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Endash One
Comment=A canvas for teams of AI agents
Exec="$APP" --no-sandbox %U
Icon=endash-one
Terminal=false
Categories=Development;
StartupWMClass=endash-one
DESKTOP
  refresh_menu

  say "Endash One $version is installed. Open it from your app menu, or run endash-one."
  if ! ldconfig -p 2>/dev/null | grep 'libfuse.so.2' >/dev/null; then
    say "AppImages need FUSE 2. On Ubuntu and similar, install it with sudo apt install libfuse2t64 (or libfuse2 on older releases)."
  fi
  case ":$PATH:" in
    *":$HOME/.local/bin:"*) ;;
    *) say "Add ~/.local/bin to your PATH to use the endash-one command." ;;
  esac
}

case "${1:-}" in
  --uninstall) uninstall ;;
  "") install_app ;;
  *) fail "Unknown option $1. Use --uninstall to remove it." ;;
esac
