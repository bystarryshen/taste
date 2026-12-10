#!/usr/bin/env bash
# Builds Taste for GitHub Pages and copies the public source into a folder.
# Local only: it publishes nothing. publish.sh calls it; you can also run it to see what would be published.
#   app/scripts/export-public.sh <source-out-dir> <site-out-dir>
# <source-out-dir> gets the public source (app/, site/, README.md, run.sh); <site-out-dir> gets the built site (app/dist).
# Private material (BRIEF.md, docs/, design/, marketing/, pinterest/, app/.env) is never copied.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SRC_OUT="${1:?usage: export-public.sh <source-out-dir> <site-out-dir>}"
SITE_OUT="${2:?usage: export-public.sh <source-out-dir> <site-out-dir>}"

cd "$ROOT/app"
echo "→ Installing dependencies"
pnpm install --frozen-lockfile >/dev/null
echo "→ Type-checking and running tests"
pnpm -s typecheck
pnpm -s test >/dev/null
echo "→ Building the site and app for GitHub Pages"
pnpm -s build:pages >/dev/null

mkdir -p "$SRC_OUT" "$SITE_OUT"
echo "→ Copying public source to $SRC_OUT"
rsync -a --delete \
  --exclude node_modules --exclude dist --exclude .wrangler --exclude .DS_Store \
  --exclude '.env' --exclude '.env.local' --exclude '.env.*.local' --exclude '.dev.vars' \
  "$ROOT/app/" "$SRC_OUT/app/"
rsync -a --delete --exclude .DS_Store "$ROOT/site/" "$SRC_OUT/site/"
cp "$ROOT/run.sh" "$SRC_OUT/run.sh"
cp "$ROOT/app/README.md" "$SRC_OUT/README.md"
printf 'node_modules/\ndist/\n.env\n.env.local\n.wrangler/\n.dev.vars\n.DS_Store\n' > "$SRC_OUT/.gitignore"

echo "→ Copying the built site to $SITE_OUT"
rsync -a --delete --exclude .DS_Store "$ROOT/app/dist/" "$SITE_OUT/"

echo "→ Checking for secrets"
if grep -rEn --binary-files=without-match \
    -e 'pina_[A-Za-z0-9_-]{20,}' -e 'pinr_[A-Za-z0-9_-]{20,}' \
    -e 'PINTEREST_APP_SECRET *= *"?[A-Za-z0-9]' -e 'SESSION_SECRET *= *"?[A-Za-z0-9]' \
    "$SRC_OUT" "$SITE_OUT"; then
  echo "✗ Something that looks like a secret is in the export. Nothing was published." >&2
  exit 1
fi
for f in privacy/index.html terms/index.html index.html app/index.html .nojekyll CNAME; do
  [ -e "$SITE_OUT/$f" ] || { echo "✗ The built site is missing $f." >&2; exit 1; }
done
echo "✓ Export ready: $(find "$SRC_OUT" -type f | wc -l | tr -d ' ') source files, $(find "$SITE_OUT" -type f | wc -l | tr -d ' ') site files."
