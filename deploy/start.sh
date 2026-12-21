#!/usr/bin/env bash
# Start the API privately, wait for it, then start the public web app.
# If either one stops, the container stops too, so the host restarts it.
set -u

cd /app/backend
python -m uvicorn app:app --host 127.0.0.1 --port 8000 &
api=$!

for _ in $(seq 1 90); do
  if python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)" 2>/dev/null; then
    break
  fi
  if ! kill -0 "$api" 2>/dev/null; then
    echo "The API stopped while starting; see the error above." >&2
    exit 1
  fi
  sleep 1
done

cd /app
PORT="${PORT:-10000}" node node_modules/@react-router/serve/bin.cjs ./build/server/index.js &
web=$!

trap 'kill "$api" "$web" 2>/dev/null' TERM INT
wait -n "$api" "$web"
status=$?
kill "$api" "$web" 2>/dev/null
exit "$status"
