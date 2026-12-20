#!/usr/bin/env bash
# Builds the static export and copies it to /var/www/stepay, which nginx serves at /stepay/.
# Run from the repository root on the web server: web/deploy/publish.sh
set -euo pipefail

target=/var/www/stepay
cd "$(dirname "$0")/../.."

npm run build:static -w web
test -f web/out/index.html

mkdir -p "$target"
# --delete drops files of older builds; Next.js names static assets by content hash.
rsync -a --delete web/out/ "$target/"
echo "published to $target"
