# 🦅 Falcon — WhatsApp Command Tool

[![Developer: ABDO DEVELOPER](https://img.shields.io/badge/Developer-ABDO%20DEVELOPER-f3a10f?style=for-the-badge&logo=telegram)](https://t.me/abdoyuy)
[![Telegram Channel](https://img.shields.io/badge/Telegram-Join%20Channel-229ED9?style=for-the-badge&logo=telegram)](https://t.me/abdofiles)

> Developed by **ABDO DEVELOPER** — Telegram: [@abdoyuy](https://t.me/abdoyuy) · Channel: [@abdofiles](https://t.me/abdofiles)

**Falcon** is a Node.js tool (Baileys v7) that links your WhatsApp account as a companion device with a pairing code and runs commands you type in **any chat** from your own number.

## Quick Install from GitHub (Termux)

Copy these commands into Termux:

```bash
pkg update && pkg install -y git nodejs-lts
git clone https://github.com/abdofayd001-svg/falcon-wa.git ~/falcon-wa
cd ~/falcon-wa
bash install.sh
bash start.sh
```

Or all in one line:

```bash
pkg update && pkg install -y git nodejs-lts && git clone https://github.com/abdofayd001-svg/falcon-wa.git ~/falcon-wa && cd ~/falcon-wa && bash install.sh && bash start.sh
```

- `install.sh` installs `pnpm` if missing, then runs `pnpm install` (and applies the Baileys patch automatically).
- `start.sh` starts the bot and the **control panel**. It keeps a Termux wake lock, restarts Falcon automatically if it crashes, and reconnects accounts automatically when the connection drops. Press `Ctrl+C` to stop it completely.
- You will see a line with the port, usually `http://localhost:3000` — open it in your phone browser.
- First time: tap **Link new number** in the panel, enter your number, then enter the pairing code in WhatsApp.
- To update the tool: `cd ~/falcon-wa && git pull && bash install.sh && bash start.sh`.
- To open the panel from another device on the same network:
  `WA_WEB_HOST=0.0.0.0 node index.js` (prints the network address too).
- You can change the port with `WA_WEB_PORT=8080`.
- Root (KernelSU/Magisk) is optional: it enables view-once, deleted, and edited message recovery from WhatsApp memory.

## Control Panel

The Falcon panel has 3 pages:

1. **Home:** quick overview of connected numbers, stats, system status, root status, and commands.
2. **Linked Numbers:** add a new number, show/copy its pairing code, unlink one number, or **Unlink All**.
3. **Tool Maker:** the `ABDO DEVELOPER` page with contact buttons and the Telegram channel.

How to link a number from the panel:

1. Open the **Linked Numbers** page.
2. Enter the number (international or local) and choose the account type: **Auto** (default), **Personal**, or **Business**.
3. Tap **Link number**.
4. The code appears in the list — copy it and enter it in:
   WhatsApp → Settings → **Linked Devices** → Link a Device → **Link with phone number**.
5. If you picked the wrong app type, change it from the dropdown next to the number (or click **Request code** again) — no need to delete and re-add the number.

> ⚠️ If WhatsApp shows **“Use the same app on both devices / Download WhatsApp on your other device, or open WhatsApp Business on this device”**, the account type does not match the app on your phone. Open that number in the **same app** (Personal WhatsApp or WhatsApp Business) and request a new code, or switch the account type between **Personal** and **Business**. With **Auto**, Falcon also retries the other identity automatically after one failed pairing attempt.

> ⚠️ WhatsApp rate-limits pairing requests. Each number gets one code at a time; there is no instant bulk code generation — the tool respects WhatsApp limits and gives you a new-code button if the code expires or is rate-limited.

- Sessions are stored in `data/accounts/<id>/`; each account is independent.
- The panel listens locally by default (`127.0.0.1`). To open it from another device use `WA_WEB_HOST=0.0.0.0`; anyone on that network will be able to open it.

The panel and the bot support **Arabic and English**. On first visit the panel detects your device language and switches both the panel and the WhatsApp bot messages/commands to it (you can toggle between 🇪🇬🇵🇸 Arabic and 🇺🇸 English from the header).

Optional environment variables:

| Variable | Meaning |
|---|---|
| `WA_PHONE` | Your number without being asked in the terminal |
| `WA_COUNTRY` | Country code for local numbers (default `20` Egypt) |
| `WA_EXTRA_OWNERS` | Extra numbers allowed to use commands, comma-separated |
| `WA_SEND_CONCURRENCY` | Parallel workers for the `send` command (default `2`) |
| `WA_SEND_INTERVAL_MS` | Minimum gap between messages in ms (default `250`) |
| `WA_SEND_MAX_ATTEMPTS` | Retries per message on failure (default `6`, exponential backoff) |
| `WA_SEND_ABORT_AFTER` | Consecutive permanently-failed messages before stopping (default `5`) |
| `WA_ACCOUNT` | Optional: `smb` or `personal` to force the account type; default is automatic detection |
| `WA_ROOT_PACKAGES` | Optional: WhatsApp packages for root recovery; default detects all installed WhatsApp variants |
| `WA_WEB_PORT` | Control panel port (default `3000`) |
| `WA_WEB_HOST` | Panel host (default `127.0.0.1`; use `0.0.0.0` for network access) |

## Commands

All commands are typed from your own number in any chat (private or group), with an optional prefix dot (e.g. `.profile`). Every command has both Arabic and English aliases.

### 1) `profile` / `بروفايل` — Profile photo

| Form | Result |
|---|---|
| Reply to a person's message with `profile` | That person's profile photo + name + about |
| `profile 01012345678` | Same for any number |
| Type `profile` in a private chat | The other party's profile |

- If the photo is hidden by privacy settings or missing, the bot tells you and does not fail.
- The photo is sent in the same chat where you typed the command.

### 2) `viewonce` / `عرض` — View-once photo/video/voice

| Form | Result |
|---|---|
| Reply to a view-once message with `viewonce` | The original media is sent as a normal message in the chat |
| `viewonce 01012345678` | The latest view-once media from that number |
| Type `viewonce` in the chat | The latest view-once media in that chat |

- The tool records any view-once image/video/voice as soon as it arrives and downloads it in the background (`data/viewonce/`), so the command works even after the original link expires (kept for 14 days / last 500 messages).
- Works on new messages that arrive while the tool is running.
- **WhatsApp variant discovery:** the tool scans all installed WhatsApp variants that have `databases/msgstore.db` — official, Business, GB, VS, Yo, FM, etc. — and uses them for root recovery. If a modded variant uses a different path, add it to `WA_ROOT_PACKAGES`.
- **Recovering missed messages (root — optional):** if root is available (`su`) and `viewonce` cannot find the message in the tool cache, it searches WhatsApp's own data on the phone: it reads a temporary read-only copy of `msgstore.db` (deleted after the query), grabs the media file from `files/ViewOnce`, and copies it to the tool cache. This works as a reply to the message (by ID), or `viewonce` in the chat, or `viewonce <number>` (latest view-once message). It will not recover media that WhatsApp itself already erased from the phone.

> **Important — device identity:** since November 2026, WhatsApp blocks view-once media for linked devices that identify as web/desktop (Baileys issue #2930). Therefore the tool links itself as an **Android companion** (`['Chrome', 'Android', '15']`) and uses a small patch on Baileys in `patches/` (registered in `pnpm-workspace.yaml`):
> - Fixes the device-name order in the pairing code: `Chrome (Android)` instead of `Android (Chrome)` (the wrong order returns bad-request).
> - Sends `device: 'Android'` in the user agent.
>
> This means you **must link again from scratch** after updating. If you want to go back to the web identity: `WA_BROWSER=web` (but `viewonce` will not work then).
>
> **WhatsApp Business accounts:** Falcon detects the installed WhatsApp variant and the account type automatically (it reads each variant's own number from `lacrima.xml`, `migration_export.xml`, and registration preferences with root) and uses the `SMB_ANDROID` identity for Business accounts. Without root, Auto mode retries the other identity once if pairing fails. You can also pick **Personal** / **Business** in the panel when adding a number or from the account dropdown. To force the type manually: `WA_ACCOUNT=smb WA_PHONE=<number> node index.js`. The patch sends `SMB_ANDROID` + `webInfo` + `companion_platform_id = CHROME` together (required for Business pairing, and view-once media also arrives fully).
> **Stability:** connections use a 20s keep-alive, a startup watchdog, and automatic reconnection with backoff; `start.sh` restarts the process if it crashes and holds a Termux wake lock so Android does not suspend it. For best results, also disable battery optimization for Termux in Android settings.
> If requesting a pairing code returns `bad-request` or `rate-overlimit`: WhatsApp is throttling the number — wait a few minutes and click **Request code** again; the tool pauses automatic pairing after a rate-limit error to avoid making the block worse.

### 3) `send` / `ارسال` — Send a message/media many times (interactive)

1. Type `.send` in the chat.
2. The tool asks you to send the message (text / image / video / voice / sticker / file).
3. Send the message; it then asks for the count — type a positive integer.
4. It starts sending the same message the requested number of times with paced delivery (default: 2 workers, 250 ms gap) and automatic retries with exponential backoff when WhatsApp throttles or drops the connection, then reports `sent/count`.

- At any step type `cancel` / `الغاء` to cancel.
- Once sending starts: type `.stop` / `.ايقاف` to stop the running job.
- **Warning:** sending in large volumes/at high speed may get your number blocked by WhatsApp — use responsibly.

### 4) `block` / `بلوك` — Block a number

| Form | Result |
|---|---|
| `block <number>` | Blocks the number on WhatsApp |
| Reply to a person's message with `block` | Blocks the sender |
| Type `block` in a private chat | Blocks the other party |

### 5) `delete` / `حذف` — Recover deleted messages

The tool records messages that arrive in chats (text/images/video/voice/sticker/files) so it can bring them back if the sender deletes them (kept for 14 days, last 300 messages per chat).

| Form | Result |
|---|---|
| Type `delete` | List of deleted messages in the chat, numbered newest-first (1 = newest deleted message) |
| `delete 5` | Fetches message #5 (the 5th newest deleted message) and all newer ones in chronological order — i.e. the last 5 deleted messages |
| Reply to a deleted message with `delete` | Fetches the original message content |
| Reply to a normal message with `delete` | Fetches the original version stored by the tool |

- If the message contains media (image/video/voice/file), the tool downloads and sends it, and downloads it in the background as soon as the message is deleted if it is under 64 MB.
- **If the bot was offline when the message was deleted (root — optional):** when `delete` cannot find the message in the tool history, it tries to read a temporary copy of `msgstore.db` + WAL on the phone (via `su`) and extracts the old version from SQLite pages before WhatsApp checkpoints. This works for text and for media if its file still exists.
- **Root recovery limits:** WhatsApp erases message content from its database on deletion, and the old version stays in SQLite/WAL pages for a limited time until a checkpoint or the app rewrites the page. So very recent deletions usually recover, but older ones or messages WhatsApp already checkpointed may not. If the content is gone, the tool tells you so instead of pretending it recovered it.

### 6) `edit` / `معدل` — Show edited messages

The tool watches message edits that arrive afterwards and keeps the original and edited versions.

| Form | Result |
|---|---|
| Reply to an edited message with `edit` | Original version (before) + edited version (after) |
| Type `edit` in the chat | The latest edited message in that chat |
| Reply to an unedited message with `edit` | Tells you it was not edited |

- **If the bot was offline when the edit happened (root — optional):** the tool tries to read a temporary copy of `msgstore.db` + WAL and extracts the original version from SQLite pages by looking it up in `message_edit_info` using `original_key_id`. If found, it shows "before" and "after". Same limits as `delete`: recent edits usually recover, but if WhatsApp checkpointed or erased the old version, the tool says the original is unavailable.

### 7) `info` / `معلومات` — Full account report

| Form | Result |
|---|---|
| Reply to a person's message with `info` | A structured report about their account |
| `info <number>` | Same report for any number |
| Type `info` in a private chat | Report about the other party |

- Shows: number, username (if set), name, about, account type, business details (description/address/website/email/hours if available), and profile photo status.
- The photo is sent with the report if available; otherwise the report is sent as text.
- The username is fetched from WhatsApp via USync; if the person has no username it tells you, and if the query itself fails it says "unavailable".

### 8) `ping` / `بنج` — Bot status

Type `ping` in any chat. It shows:

- Connection status, number, name, and device identity (Android / Android Business / Web).
- Bot start time and uptime, connection time and duration, and reconnect count.
- Messages seen, commands executed, last message/last command.
- View-once cache and message history stats (record count, file count, and size).
- Memory, PID, Node version, whether root is available, and whether the session is saved.

### 9) `help` / `اوامر` — Command list

Type `help` (or `اوامر` / `الأوامر`) to see all commands grouped into categories: Account, Media, Messages, Sending, Admin, and Tool — with a description and aliases under each command.

## Project Structure

```
index.js                 starts the account manager + control panel server
src/accounts.js          multi-account WhatsApp manager + pairing codes + command routing
src/config.js            settings and paths
src/branding.js          tool name “Falcon” and emoji
src/util.js              Arabic normalization, command parsing, numbers, JIDs
src/i18n.js              bot language (Arabic/English) and message localization
web/server.js            panel server and API
web/public/              panel pages (index / numbers / maker) + CSS/JS + i18n + fonts
src/store.js             view-once cache + contact names + downloads
src/history.js           message history (deleted/edited) and deleted media downloads
src/root-history.js      deleted/edited recovery from WhatsApp SQLite/WAL (root)
src/root-fallback.js     view-once recovery from WhatsApp data (root)
src/root-status.js       live root status check for the panel
src/whatsapp-apps.js     WhatsApp variant discovery + automatic account-type detection
src/runtime.js           in-memory bot state (uptime/connection/stats) for ping
src/sendflow.js          interactive send command + fast sending
src/commands/index.js    command registry
src/commands/profile.js  profile command
src/commands/info.js     info command
src/commands/viewonce.js viewonce command
src/commands/send.js     send command
src/commands/stop.js     stop command
src/commands/block.js    block command
src/commands/delete.js   delete command
src/commands/edit.js     edit command
src/commands/ping.js     ping command
src/commands/help.js     help command
data/                    saved sessions and media (not committed to git)
auth_info/               legacy WhatsApp session (migrated automatically)
```

## Adding a New Command

1. Create a file in `src/commands/` exporting `{ name, aliases, category, description, usage, run(ctx) }`.
   - `ctx` contains: `sock`, `msg`, `chatJid`, `phone` (if the command has a number), `arg` (raw text for commands with `allowRawArg: true`), `reply` (details of the replied-to message), `send(payload, options)`, and `commands` (all registered commands).
   - `category` and `description` are used by the `help` command.
   - For English output, add a proper entry to `COMMAND_EN` in `src/i18n.js` and translate generated messages there.
2. Add it to the `commands` array in `src/commands/index.js`.

## Notes

- Commands run only from your own account (`fromMe`) — if anyone else types `profile`, nothing happens.
- The tool's own messages never trigger commands again (loop protection).
- It does not mark your messages as read (`markOnlineOnConnect: false`) to avoid notification issues.

## Developer

**ABDO DEVELOPER** — creator and maintainer of Falcon.

- Telegram: [t.me/abdoyuy](https://t.me/abdoyuy)
- Telegram channel: [t.me/abdofiles](https://t.me/abdofiles)

## License

MIT © ABDO DEVELOPER — see [LICENSE](LICENSE).
