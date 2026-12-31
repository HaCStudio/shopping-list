# Shufersal Shopping List Telegram Bot

Telegram bot that listens for shopping list messages, marks them with `👀`, adds items to your Shufersal cart via [`shufersal-mcp`](https://github.com/matipojo/shufersal-mcp), and replaces the reaction with `👍` (or `👎` on error).

## Home Assistant OS Installation (x86_64)

1. In Home Assistant, go to **Settings → Add-ons → Add-on Store** (or **Settings → Apps → App Store**).
2. Click the **⋮** menu (top right) → **Repositories**, and add:
   ```
   https://github.com/HaCStudio/shopping-list
   ```
3. Refresh the store, find **Shufersal Shopping Bot**, and click **Install** (pulls the pre-built image from `ghcr.io/hacstudio/shufersal-shopping-bot`).
4. Open the **Configuration** tab, set `telegram_bot_token` and `allowed_chat_ids`, and **Start** the add-on.
5. Click **Open Web UI** (or **Shufersal Browser** in the sidebar) to log into Shufersal once via noVNC.

## Local Testing

```bash
npm install
bash scripts/setup-mcp.sh
npm run test:mcp -- --query="חלב" --add
```
