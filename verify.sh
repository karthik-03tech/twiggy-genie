#!/usr/bin/env bash
set -eu
export PORT=39127 DB_FILE=:memory:
export BASE_URL=http://127.0.0.1:$PORT
node --test test.js
node local.js &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for attempt in {1..30}; do
  if curl -fsS "$BASE_URL/health" >/dev/null 2>&1; then break; fi
  sleep 0.3
done
node integration.js "$BASE_URL"
python client.py "$BASE_URL"
node eval.js
