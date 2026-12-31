#!/usr/bin/env bash
set -euo pipefail

if [ ! -d "shufersal-mcp" ]; then
  echo "Cloning matipojo/shufersal-mcp..."
  git clone --depth=1 https://github.com/matipojo/shufersal-mcp.git shufersal-mcp
fi

node scripts/patch-mcp.mjs ./shufersal-mcp
cd shufersal-mcp
npm install
npx tsc --rootDir src
echo "shufersal-mcp built successfully at $(pwd)/dist/index.js"
