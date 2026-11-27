#!/usr/bin/env bash
# Deploy ulang LMS ke hosting Rumahweb (cPanel + CloudLinux Node.js App "lms-bilingual").
#
#   bash scripts/deploy-rumahweb.sh
#
# Yang dilakukan:
#   1. next build (output standalone) di komputer ini.
#   2. Menyusun paket bersih: server.js, .next, public, data, node_modules (tanpa .env, database, materi2).
#   3. Mengunggah lewat SSH ke ~/lms-release, memindahkan database produksi (prisma/prod.db), folder materi2
#      dan biner better-sqlite3 Linux dari versi yang sedang berjalan, lalu menukar folder (versi lama disimpan
#      sebagai ~/lms-bilingual-prev untuk rollback) dan me-restart aplikasi.
#
# Database produksi TIDAK ditimpa. Catatan: bila skema Prisma (prisma/schema.prisma) berubah, struktur
# database produksi perlu diperbarui terpisah sebelum/bersamaan deploy (skrip ini tidak mengubah skema).
set -euo pipefail

SSH_HOST="${SSH_HOST:-spkkparungpanjang.my.id}"
SSH_PORT="${SSH_PORT:-2223}"
SSH_USER="${SSH_USER:-spkj9977}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/rumahweb_lms}"
APP_URL="${APP_URL:-https://lms.smpitalmadany.sch.id}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STAGE="$(mktemp -d)"
ssh_run() { ssh -i "$SSH_KEY" -p "$SSH_PORT" -o BatchMode=yes -o ServerAliveInterval=30 "$SSH_USER@$SSH_HOST" "$@"; }

echo "▶ 1/4 Build produksi"
cd "$ROOT"
if [ "${SKIP_BUILD:-0}" != 1 ]; then
  npx tsc --noEmit -p .
  npx next build > "$STAGE/build.log" 2>&1 || { tail -40 "$STAGE/build.log"; exit 1; }
fi
S="$ROOT/.next/standalone"

echo "▶ 2/4 Menyusun paket"
B="$STAGE/bundle"; mkdir -p "$B/.next"
cp "$S/server.js" "$S/package.json" "$B/"
cp -r "$S/public" "$S/data" "$B/"
LOCK_SHA="$(sha256sum "$ROOT/package-lock.json" | cut -d' ' -f1)"
REMOTE_SHA="$(ssh_run 'cat ~/lms-bilingual/.package-lock.sha 2>/dev/null' || true)"
if [ "${REUSE_NODE_MODULES:-auto}" = 1 ] || { [ "${REUSE_NODE_MODULES:-auto}" = auto ] && [ "$LOCK_SHA" = "$REMOTE_SHA" ]; }; then
  REUSE=1; echo "  node_modules dipakai ulang dari server (package-lock.json tidak berubah)"
else
  REUSE=0; cp -r "$S/node_modules" "$B/"
fi
echo "$LOCK_SHA" > "$B/.package-lock.sha"
(cd "$S/.next" && for f in *; do [ "$f" != node_modules ] && cp -r "$f" "$B/.next/"; done)
cp -r "$ROOT/.next/static" "$B/.next/static"
rm -rf "$B/node_modules/better-sqlite3/build" 2>/dev/null || true   # biner Windows; versi Linux diambil dari server
# Rujukan modul eksternal Turbopack (.next/node_modules/<nama>-<hash>) dibuat ulang di server secara relatif
LINKS=""
for l in "$S/.next/node_modules"/* "$S/.next/node_modules"/@*/*; do
  [ -L "$l" ] || continue
  rel="${l#"$S/.next/node_modules/"}"; target="$(readlink "$l")"; pkg="${target#*standalone/node_modules/}"
  LINKS+="$rel|$pkg;"
done
[ -n "$LINKS" ] || { echo "Rujukan modul tidak ditemukan"; exit 1; }
find "$B" -maxdepth 2 \( -name ".env*" -o -name "*.db" \) -print -exec rm -f {} \;

echo "▶ 3/4 Mengunggah ($(du -sh "$B" | cut -f1))"
tar -czf "$STAGE/bundle.tgz" -C "$B" .
mkdir -p "$STAGE/parts" && (cd "$STAGE/parts" && split -b 1M -d -a 4 ../bundle.tgz part.)
PARTS=("$STAGE"/parts/part.*); echo "  ${#PARTS[@]} potongan @1 MB"
ssh_run 'rm -rf ~/lms-upload && mkdir -p ~/lms-upload'
for f in "${PARTS[@]}"; do   # koneksi bisa putus-sambung: tiap potongan diulang sampai 5 kali
  name="$(basename "$f")"; size="$(stat -c %s "$f")"
  for attempt in 1 2 3 4 5; do
    got="$(ssh_run "cat > ~/lms-upload/$name && stat -c %s ~/lms-upload/$name" < "$f" 2>/dev/null || true)"
    [ "$got" = "$size" ] && break
    [ "$attempt" = 5 ] && { echo "Upload $name gagal; versi online tidak berubah."; exit 1; }
    sleep 5
  done
  printf '.'
done; echo
ssh_run 'set -e; rm -rf ~/lms-release && mkdir -p ~/lms-release && cat ~/lms-upload/part.* | tar -xzf - -C ~/lms-release && test -f ~/lms-release/server.js && rm -rf ~/lms-upload'

echo "▶ 4/4 Menukar versi & restart"
ssh_run "LINKS='$LINKS' REUSE='$REUSE' bash -s" <<'REMOTE'
set -euo pipefail
cd ~
NEW=~/lms-release; CUR=~/lms-bilingual
mkdir -p "$NEW/prisma" "$NEW/tmp"
if [ "$REUSE" = 1 ]; then cp -a "$CUR/node_modules" "$NEW/node_modules"; fi
mkdir -p "$NEW/node_modules/better-sqlite3/build/Release"
cp "$CUR/node_modules/better-sqlite3/build/Release/better_sqlite3.node" "$NEW/node_modules/better-sqlite3/build/Release/"
IFS=';' read -ra items <<< "$LINKS"
for it in "${items[@]}"; do
  [ -n "$it" ] || continue
  rel="${it%%|*}"; pkg="${it#*|}"; dir="$(dirname "$NEW/.next/node_modules/$rel")"
  mkdir -p "$dir"
  # .next/node_modules/<rel>: naik 2 tingkat (+1 per sub-folder di <rel>, mis. @prisma/...) ke akar aplikasi
  up="../../"; sub="$rel"; while [[ "$sub" == */* ]]; do up="../$up"; sub="${sub#*/}"; done
  up="${up}node_modules/$pkg"
  ln -sfn "$up" "$NEW/.next/node_modules/$rel"
done
# Data produksi dipindahkan (bukan disalin) agar tidak ada yang tertinggal
mv "$CUR/prisma/prod.db" "$NEW/prisma/prod.db"
[ -e "$CUR/prisma/prod.db-journal" ] && mv "$CUR/prisma/prod.db-journal" "$NEW/prisma/" || true
mv "$CUR/materi2" "$NEW/materi2"
rm -rf ~/lms-bilingual-prev
mv "$CUR" ~/lms-bilingual-prev
mv "$NEW" "$CUR"
touch "$CUR/tmp/restart.txt"
echo "OK: versi baru aktif, versi lama di ~/lms-bilingual-prev"
REMOTE

code=$(curl -s -o /dev/null -m 60 -w '%{http_code}' "$APP_URL/login" || true)
echo "✔ Selesai. $APP_URL/login → HTTP $code"
rm -rf "$STAGE"
