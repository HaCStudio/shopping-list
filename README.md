# Shufersal Shopping List Telegram Bot

Telegram bot that listens for shopping list messages, marks them with `👀`, adds items to your Shufersal cart via [`shufersal-mcp`](https://github.com/matipojo/shufersal-mcp), and replaces the reaction with `👍` on success, `🤝` if the item is already in the cart and no quantity increase is needed, or `👎` on error.

## Telegram shopping messages

- Send an item (or several items on separate lines) to add it to the cart. Products already present are skipped unless an explicit quantity is higher than the current cart quantity. For example, if `חלב` has quantity 2, sending `3 חלב` (or `חלב x3`) sets the quantity to 3 and reacts `👍`. Sending `חלב`, `1 חלב`, or `2 חלב` before the increase leaves the quantity unchanged and reacts `🤝`. Repeated product lines use the highest explicitly requested quantity. For a multi-item message, `👍` means at least one item changed; `🤝` means none changed.
- Reply to an item message with `הסר` or `מחק` to remove its product(s) from the cart.
- Reply with a new item name to replace the original product(s). You can also change quantity (e.g. reply `2 חלב` to `חלב`). New products are resolved and added before originals are removed. If a replacement is already present, it is not added twice.
- The bot saves selected product codes in its persistent browser data directory. Messages sent before this update use the current top search result, only if it is still in the cart. Reply to the latest item message after an edit. If the original is no longer present, the bot reports an error instead of adding an unrelated replacement.

## Telegram rate limits and message failures

Shopping messages are processed in arrival order using a single cart queue. A failed message is marked 👎 and the bot continues with the next message; a failure to send a reaction or reply does not stop cart processing or Telegram polling.

Outgoing Telegram API calls that return HTTP 429 are retried up to three times (four attempts total), waiting for Telegram's `retry_after` before each retry. If the final reaction still fails, the bot attempts to reply with "Try again in X minutes" using the latest retry interval, rounded up. Telegram can also rate-limit that reply; if delivery ultimately fails, the error is logged in the add-on logs. Cart modifications are not repeated because a reaction failed. Telegram feedback may arrive later than cart processing during a rate limit.

## Home Assistant OS Installation (x86_64)

1. In Home Assistant, go to **Settings → Add-ons → Add-on Store** (or **Settings → Apps → App Store**).
2. Click the **⋮** menu (top right) → **Repositories**, and add:
   ```
   https://github.com/HaCStudio/shopping-list
   ```
3. Refresh the store, find **Shufersal Shopping Bot**, and click **Install** (pulls the pre-built image from `ghcr.io/hacstudio/shufersal-shopping-bot`).
4. Open the **Configuration** tab, set `telegram_bot_token` and `allowed_chat_ids`.
5. For automatic login, enter your Shufersal account email in `shufersal_email` and password in `shufersal_password`, then **Save** and **Start** or restart the add-on. These options are passed to the MCP server as `SHUFERSAL_EMAIL` and `SHUFERSAL_PASSWORD`.
6. If you prefer manual login, leave both credential options empty and use **Open Web UI** (or **Shufersal Browser** in the sidebar) to log in via noVNC.

## Automatic session recovery

The add-on verifies the current authenticated Shufersal session at startup and before each shopping operation. It reuses valid browser cookies and logs in with the configured credentials only when the session has expired. A failed operation is retried once if a new session is established; an ambiguous add is checked against the cart before retrying. Login attempts are rate-limited to one per minute to avoid hammering the login form. Authentication failures are shown in the Telegram reply or startup log without printing the credentials. If login is unsuccessful, check your credentials or open the Web UI. Use `/status` in Telegram to verify authentication.

For local/Docker use, set `SHUFERSAL_EMAIL` and `SHUFERSAL_PASSWORD` as environment variables (or in the local `.env` file). Keep credentials private; do not commit them.

## Local Testing

```bash
npm install
bash scripts/setup-mcp.sh
npm run test:mcp -- --query="חלב" --add
```
