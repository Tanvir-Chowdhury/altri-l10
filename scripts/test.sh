#!/usr/bin/env bash
# Run every test unattended: rule + API tests (pytest) and the two-browser E2E (Playwright).
# Needs Docker and Node. Starts the stack if it is not running.
set -euo pipefail
cd "$(dirname "$0")/.."

docker compose up -d --build --wait

echo "== Rule and API tests (pytest, frozen clock, fresh seed per test)"
docker compose exec -T api pytest -q

echo "== End-to-end (Playwright, two browsers)"
cd frontend
[ -d node_modules ] || npm ci
npx playwright install --no-shell chromium  # tests use full Chromium (channel: "chromium")
npx playwright test
