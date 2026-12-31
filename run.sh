#!/usr/bin/env bash
set -euo pipefail

mkdir -p /data/puppeteer-user-data

export DISPLAY=:99
export SHUFERSAL_MCP_PATH=/app/shufersal-mcp/dist/index.js
export PUPPETEER_USER_DATA_DIR=/data/puppeteer-user-data

# Clean up stale X11/Chrome locks after unclean shutdown
rm -f /tmp/.X99-lock /data/puppeteer-user-data/SingletonLock

# Start virtual display
Xvfb :99 -screen 0 1280x800x24 -ac +extension GLX +render -noreset &
XVFB_PID=$!

# Start VNC server & noVNC web interface (accessible via HA Ingress on 6080)
x11vnc -display :99 -forever -shared -nopw -rfbport 5900 -quiet &
websockify --web=/usr/share/novnc/ 6080 localhost:5900 &

cleanup() {
  echo "Stopping services..."
  kill "$XVFB_PID" 2>/dev/null || true
}
trap cleanup EXIT

exec node /app/dist/index.js
