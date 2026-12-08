#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
#
# Publishes the website to Codeberg Pages and SourceHut Pages.
# (GitHub Pages is deployed by .github/workflows/pages.yml on every push to main.)
#
#   npm run pages               # both
#   npm run pages -- codeberg   # https://erenkaplan.codeberg.page/unstagram/
#   npm run pages -- sourcehut  # https://erenkaplan.srht.site/unstagram/
#
# Codeberg serves the `pages` branch of the repository. Each run replaces that branch with
# a single new commit holding the built site (signed if your git config signs commits).
# SourceHut needs the `hut` CLI, logged in once with `hut init`.
set -euo pipefail
cd "$(dirname "$0")/.."

CODEBERG_REMOTE="${CODEBERG_REMOTE:-codeberg}"
SRHT_DOMAIN="${SRHT_DOMAIN:-erenkaplan.srht.site}"
SRHT_PATH="${SRHT_PATH:-/unstagram}"

targets=("$@")
[ ${#targets[@]} -eq 0 ] && targets=(codeberg sourcehut)

if [ -n "$(git status --porcelain)" ]; then
  echo "Working tree has uncommitted changes; commit them first so the site matches a commit." >&2
  exit 1
fi
rev="$(git rev-parse --short HEAD)"

npm run --silent build
rm -rf _site
mkdir -p _site
cp -R site/. _site/
cp dist/unstagram.js _site/unstagram.js

publish_codeberg() {
  local url tmp
  url="$(git remote get-url "$CODEBERG_REMOTE")"
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' RETURN
  cp -R _site/. "$tmp"/
  git -C "$tmp" init -q -b pages
  git -C "$tmp" add -A
  git -C "$tmp" commit -q -m "Deploy website from $rev"
  git -C "$tmp" push -q -f "$url" pages
  echo "Codeberg: https://erenkaplan.codeberg.page/unstagram/"
}

publish_sourcehut() {
  if ! command -v hut >/dev/null; then
    echo "SourceHut: the 'hut' CLI is not installed (https://sr.ht/~xenrox/hut/), skipping." >&2
    return 1
  fi
  tar -C _site -czf _site.tar.gz .
  hut pages publish -d "$SRHT_DOMAIN" -s "$SRHT_PATH" _site.tar.gz
  rm -f _site.tar.gz
  echo "SourceHut: https://$SRHT_DOMAIN$SRHT_PATH/"
}

status=0
for t in "${targets[@]}"; do
  case "$t" in
    codeberg) publish_codeberg || status=1 ;;
    sourcehut) publish_sourcehut || status=1 ;;
    *) echo "Unknown target: $t (use codeberg or sourcehut)" >&2; status=1 ;;
  esac
done
exit $status
