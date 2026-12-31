FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    chromium \
    git \
    novnc \
    websockify \
    x11vnc \
    xvfb \
    && rm -rf /var/lib/apt/lists/* \
    && printf '<!DOCTYPE html><html><head><script>const b=location.pathname.replace(/\/[^\/]*$/,"");const p=(b+"/websockify").replace(/^\//,"");location.replace("vnc.html?autoconnect=true&resize=scale&path="+encodeURIComponent(p));</script></head></html>\n' > /usr/share/novnc/index.html

WORKDIR /app

COPY scripts/patch-mcp.mjs scripts/cart-tools.ts scripts/open-shufersal.ts scripts/session-policy.ts /app/scripts/

# Clone, patch, and build shufersal-mcp
RUN git clone --depth=1 https://github.com/matipojo/shufersal-mcp.git /app/shufersal-mcp \
    && node /app/scripts/patch-mcp.mjs /app/shufersal-mcp \
    && cd /app/shufersal-mcp \
    && npm install \
    && npx tsc --rootDir src

# Install and build Telegram bot
COPY package*.json tsconfig.json ./
RUN npm install

COPY src ./src
RUN npm run build

COPY run.sh /app/run.sh
RUN chmod +x /app/run.sh

EXPOSE 6080

CMD ["/app/run.sh"]
