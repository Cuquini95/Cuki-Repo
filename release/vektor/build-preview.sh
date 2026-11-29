#!/usr/bin/env bash
set -euo pipefail
case "${1:-preview}" in
  preview) read_only=1 ;;
  production) read_only=0 ;;
  *) echo "Uso: $0 [preview|production]" >&2; exit 2 ;;
esac
release_dir="$(cd "$(dirname "$0")" && pwd)"
deploy_dir="$PWD"
candidate_dir="$(mktemp -d)"
trap 'rm -rf -- "$candidate_dir"' EXIT
node "$release_dir/prepare.mjs" "$deploy_dir/app-source.tgz" "$candidate_dir"
cp "$deploy_dir/.env.production" "$candidate_dir/.env.production"
cp "$deploy_dir/fiscal-check.ts" "$deploy_dir/unit-check.ts" "$candidate_dir/"
cd "$candidate_dir"
# Use the lock format supported by this project's existing Vercel Bun runtime.
sed -i 's/"lockfileVersion": 2/"lockfileVersion": 1/' bun.lock
bun install --frozen-lockfile
npm run build:shift-desk
npm run build:capture
node --input-type=module - "$release_dir/manifest.json" <<'JS'
import fs from 'node:fs';
import crypto from 'node:crypto';
const manifest = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
for (const file of manifest.generated) {
  const sum = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  if (sum !== manifest.files[file]) throw Error('No coincide '+file);
}
JS
bun fiscal-check.ts
bun unit-check.ts
# The deployment wrapper supplies runtime fixtures with deliberately partial legacy records.
# Remove the temporary copies after their checks so tsc sees only the application project.
rm fiscal-check.ts unit-check.ts
npm run lint
npm test
VITE_VEKTOR_READ_ONLY="$read_only" npm run build
if [[ "$read_only" == 1 ]]; then
node --input-type=module - <<'JS'
import fs from 'node:fs';
fs.writeFileSync('dist/inspection-offline.html', '<!doctype html><html lang="es"><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=/"><title>Vektor Flota</title><a href="/">Abrir la vista previa de consulta</a></html>');
JS
else
  node --input-type=module - <<'JS'
import { readFileSync } from 'node:fs';
for (const name of ['inspection-offline.html', 'inspection-editor.js', 'inspection-offline-sw.js']) {
  if (!readFileSync('public/' + name).equals(readFileSync('dist/' + name))) {
    throw Error('El archivo de inspección no coincide: ' + name);
  }
}
JS
fi
if [[ -e "$deploy_dir/dist" ]]; then
  mv "$deploy_dir/dist" "$candidate_dir/previous-dist"
fi
mv dist "$deploy_dir/dist"
