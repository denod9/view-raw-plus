# ViewRaw+

A **Revenge / Bunny / Vendetta** plugin that lets you inspect the raw JSON and raw text content of **both regular messages and ephemeral ("Only you can see this") messages** on Discord mobile.

## Features
- **Works on regular & ephemeral messages** (`flags & 64`, `isEphemeral`, `isLocal`, and Clyde/local system messages)
- **Broad action sheet support**: Hooks `ActionSheet.openLazy` (and `ActionSheet.open`) across `MessageLongPressActionSheet` and fallback message action sheets, supporting `ActionSheetRow`, `TableRow`, and `ButtonRow`
- **Raw payload capture**: Subscribes to `FluxDispatcher` (`MESSAGE_CREATE`, `MESSAGE_UPDATE`, `LOCAL_MESSAGE_CREATE`, `EPHEMERAL_MESSAGE_CREATE`, `SEND_BOT_MESSAGE`) in a bounded in-memory buffer so ephemeral message payloads can be inspected even after Discord normalizes or strips fields
- **Fallback Ephemeral Inspector**: Open the plugin's Settings page to browse and inspect recently captured ephemeral messages — useful on Discord versions where long-pressing a Clyde/local message does not open an action sheet
- **Rich viewer modal**:
  - Ephemeral / Regular badge + decoded `flags` bitmask + message/channel/author IDs
  - Tabs for **Full JSON**, **Raw Payload** (when captured), and **Content**
  - **Copy Raw JSON** / **Copy Raw Payload** and **Copy Content** buttons
  - Selectable monospace codeblock
- **Safe serialization**: Handles `BigInt`, circular references, `Map`/`Set`, `MessageRecord` prototype getters, and strips sensitive personal author fields (`email`, `phone`, `mfaEnabled`, `hasBouncedEmail`, `token`)

## Build
No external dependencies required (uses built-in Node.js):
```bash
node build.mjs
```
This outputs:
- `dist/index.js`
- `dist/manifest.json` (with the matching SHA-256 `hash`)

## Install in Revenge / Bunny / Vendetta
1. Host the contents of `dist/` (`index.js` and `manifest.json`) on a static host such as **GitHub Pages** or **Codeberg Pages**.
   - Example: push `dist/` to your repo's `gh-pages` branch so the URL is `https://<username>.github.io/<repo>/`.
2. In Discord with Revenge / Bunny / Vendetta installed, go to **Settings → Plugins**.
3. Tap **+** / **Install Plugin** and paste the hosted URL (pointing to the folder containing `manifest.json` and `index.js`).
4. Enable **ViewRaw+**.
