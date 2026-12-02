#!/usr/bin/env bash
# Sahifalarni yig'ib, serverga yuboriladigan bitta arxiv tayyorlaydi: dist/avtopark-web.tar.gz
set -euo pipefail
cd "$(dirname "$0")/.."
(cd web && npm ci && npx vite build)
(cd server && npm ci --omit=dev && npm test)
mkdir -p dist
tar -czf dist/avtopark-web.tar.gz -C server package.json package-lock.json src tool public node_modules
ls -lh dist/avtopark-web.tar.gz
