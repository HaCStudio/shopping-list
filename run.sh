#!/usr/bin/env bash
set -euo pipefail

echo "[run.sh] Initializing Shufersal Shopping Bot container..."

mkdir -p /data/puppeteer-user-data

export DISPLAY=:99
export SHUFERSAL_MCP_PATH=/app/shufersal-mcp/dist/index.js
export PUPPETEER_USER_DATA_DIR=/data/puppeteer-user-data

# Clean up stale X11/Chrome locks after unclean shutdown
rm -f /tmp/.X99-lock /data/puppeteer-user-data/SingletonLock

echo "[run.sh] Starting Xvfb on :99..."
Xvfb :99 -screen 0 1280x800x24 -ac +extension GLX +render -noreset &
XVFB_PID=$!
sleep 1

echo "[run.sh] Starting x11vnc and noVNC on port 6080..."
x11vnc -display :99 -forever -shared -nopw -listen 127.0.0.1 -rfbport 5900 -quiet &
websockify --web=/usr/share/novnc/ 6080 127.0.0.1:5900 &

cleanup() {
  echo "[run.sh] Stopping services..."
  kill "$XVFB_PID" 2>/dev/null || true
}
trap cleanup EXIT

echo "[run.sh] Launching Node.js bot..."
exec node /app/dist/index.js
