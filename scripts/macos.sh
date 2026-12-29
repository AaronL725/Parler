#!/bin/bash
set -euo pipefail

if [[ $(uname -sm) != 'Darwin arm64' || -n "${GITHUB_ACTIONS:-}" ]]; then
  echo 'Run this command locally on Apple Silicon.' >&2
  exit 1
fi

pnpm test
(
  cd src-tauri
  cargo fmt --all -- --check
  cargo clippy --locked --all-targets -- -D warnings
  cargo test --locked
)

if [[ "${1:-}" != release ]]; then
  exec pnpm build
fi

version=$(jq -er '.version' src-tauri/tauri.conf.json)
[[ $version == "$(jq -er '.version' package.json)" ]]
[[ $version == "$(cargo metadata --no-deps --locked --format-version 1 --manifest-path src-tauri/Cargo.toml | jq -er '.packages[] | select(.name == "parler").version')" ]]
export APPLE_SIGNING_IDENTITY="${APPLE_SIGNING_IDENTITY:--}"
export TAURI_SIGNING_PRIVATE_KEY="${TAURI_SIGNING_PRIVATE_KEY:-$HOME/.tauri/AaronL725-Parler/updater.key}"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}"
pnpm tauri build --ci --target aarch64-apple-darwin --bundles app,dmg -- --locked

bundle=src-tauri/target/aarch64-apple-darwin/release/bundle
app="$bundle/macos/Parler.app"
[[ $(lipo -archs "$app/Contents/MacOS/parler") == arm64 ]]
[[ $(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist") == "$version" ]]
codesign --verify --deep --strict "$app"

out="src-tauri/target/releases/v$version"
mkdir -p "$out"
archive=Parler-macOS-arm64.app.tar.gz
dmg=Parler-macOS-arm64.dmg
cp "$bundle/dmg/Parler_${version}_aarch64.dmg" "$out/$dmg"
cp "$app.tar.gz" "$out/$archive"
cp "$app.tar.gz.sig" "$out/$archive.sig"
cd "$out"
hdiutil verify -quiet "$dmg"
jq -en --arg version "$version" --arg date "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --arg url "https://github.com/AaronL725/Parler/releases/download/v$version/$archive" \
  --rawfile signature "$archive.sig" '
    {url: $url, signature: ($signature | rtrimstr("\n"))} as $app
    | select($app.signature != "")
    | {version: $version, pub_date: $date,
       platforms: {"darwin-aarch64": $app, "darwin-aarch64-app": $app}}
  ' > latest.json
shasum -a 256 "$dmg" "$archive" "$archive.sig" latest.json > SHA256SUMS
pwd
