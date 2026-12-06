#!/usr/bin/env bash
# Launches a tiny local HTTP server (needed because browsers block module/GLTF
# loading over file://) and opens the game in the default browser.

cd "$(dirname "$0")"

PORT=8642

# serve.py is python's http.server with caching turned off, so the browser
# always loads the current files after you update the game.
if command -v python3 >/dev/null 2>&1; then
  SERVE_CMD="python3 serve.py $PORT"
elif command -v python >/dev/null 2>&1 && python -c 'import sys; sys.exit(sys.version_info[0] < 3)'; then
  SERVE_CMD="python serve.py $PORT"
elif command -v npx >/dev/null 2>&1; then
  SERVE_CMD="npx --yes http-server -c-1 -p $PORT"
else
  echo "No python3, python, or npx found. Install one of these to run the local server."
  exit 1
fi

echo "Starting local server on http://localhost:$PORT ..."
$SERVE_CMD &
SERVER_PID=$!

sleep 1

URL="http://localhost:$PORT/index.html"
if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$URL" >/dev/null 2>&1
elif command -v gio >/dev/null 2>&1; then
  gio open "$URL" >/dev/null 2>&1
else
  echo "Open this in your browser: $URL"
fi

echo "Press Ctrl+C to stop the server."
wait $SERVER_PID
