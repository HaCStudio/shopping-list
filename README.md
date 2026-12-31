# Shufersal Shopping List Telegram Bot

Telegram bot that listens for shopping list messages, marks them with `👀`, adds items to your Shufersal cart via [`shufersal-mcp`](https://github.com/matipojo/shufersal-mcp), and replaces the reaction with `👍` on success, `🤝` if the item is already in the cart, or `👎` on error.

## Telegram shopping messages

- Send an item (or several items on separate lines) to add it to the cart. Products already present are skipped without changing their quantity. For a multi-item message, `👍` means at least one item changed; `🤝` means none changed.
- Reply to an item message with `הסר` or `מחק` to remove its product(s) from the cart.
- Reply with a new item name to replace the original product(s). You can also change quantity (e.g. reply `2 חלב` to `חלב`). New products are resolved and added before originals are removed. If a replacement is already present, it is not added twice.
- The bot saves selected product codes in its persistent browser data directory. Messages sent before this update use the current top search result, only if it is still in the cart. Reply to the latest item message after an edit. If the original is no longer present, the bot reports an error instead of adding an unrelated replacement.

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
