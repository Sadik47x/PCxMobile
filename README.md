# PCxMobile

A zero-internet, local-network file and media transfer bridge between a Windows PC host and mobile browsers over Wi-Fi or hotspot.

## Design Goals

- **Zero external runtime dependencies:** Fonts (`@fontsource/fredoka`, `@fontsource/nunito`), inline SVG icons, Web Audio synth chimes, and QR code rendering are served locally from the host process.
- **No mobile app required:** Devices pair via QR code and communicate over standard HTTP streaming and WebSockets in Chrome or Safari.
- **Bounded memory for multi-GB transfers:** File uploads and downloads stream directly to and from disk using 1 MB buffered `stream.promises.pipeline` chains rather than buffering payloads in memory.
- **Resilience on unstable Wi-Fi:** Large uploads use an offset-verified resumable chunk protocol (`4 MB` chunks matched by file fingerprint and tracked via `.meta` / `.part` disk state).

## Architecture

```
  [ Mobile Browser ]                        [ PC Browser (127.0.0.1) ]
    (Chrome/Safari)                           (Host Transfer Studio)
          |                                             |
          | HTTP Chunked / Range + WS                   | HTTP + WS (Loopback Only)
          v                                             v
  +-------------------------------------------------------------------+
  |                    Node.js Express + ws Server                    |
  |  - src/app.js       HTTP routes, security headers, WS heartbeat   |
  |  - src/files.js     1 MB disk streams, HTTP 206, ZipArchive       |
  |  - src/approval.js  Signed device cookies & Allow/Block gate      |
  |  - src/pin.js       Optional 4-digit PIN (HMAC-SHA256 + cooldown) |
  |  - src/network.js   IPv4 adapter ranking (Wi-Fi/Hotspot priority) |
  |  - src/browser.js   Host-only drive & directory navigator         |
  +-------------------------------------------------------------------+
```

## Key Capabilities

- **Three-Page Web Interface:** Overview (`/`), Transfer Studio (`/transfer`), and Setup Guide & Reference (`/guide`), with theme switching (Buttercream, Matcha Mint, Strawberry Milk, Night Cocoa).
- **Direct Drive Linking:** Share multi-GB files or entire directories straight from PC drives without duplicating data; folders stream on the fly as `.zip` archives.
- **Media Preview & Browser Downloads:** Image thumbnails and an in-page preview modal for images, audio, PDFs, text, and HTTP `206` range-seekable video; received files route straight to each browser's default Downloads directory.
- **Connection Hygiene & Security:**
  - Host administrative actions are restricted strictly to loopback socket addresses (`127.0.0.1` / `::1`).
  - Device Approval is enabled by default (`Allow` / `Block` pop-up on PC).
  - Optional 4-digit PIN uses `crypto.timingSafeEqual`, HMAC-signed `HttpOnly` cookies, and brute-force cooldowns.
  - `2.5s` WebSocket Ping/Pong heartbeats paired with `navigator.sendBeacon` on `pagehide` clear closed mobile tabs promptly, and both sides expose manual Disconnect controls.

## Quick Start

```bash
npm install
npm test
npm run open
```

On Windows, you can also launch directly via:

- `PCxMobile-Silent.vbs` — Starts the server in the background with no console window and opens the browser.
- `start.bat` — Starts the server with console logging.
- `Create-Desktop-Shortcut.bat` — Creates a Desktop shortcut pointing to `PCxMobile-Silent.vbs`.
- `Stop-Silent-Server.bat` — Stops the silent background `PCxMobile` server process.

> Allow Node.js through Windows Defender Firewall when prompted on first launch so devices on the same Wi-Fi/hotspot can reach the transfer URL.

## Testing

```bash
npm test
```

Runs the built-in `node:test` unit and integration suite in `tests/app.test.js` covering security controls, resumable chunked uploads, HTTP `206` range downloads, streaming ZIP bundles, WebSocket sync, and disconnect/deduplication flows.

## Deployment Note

Because `PCxMobile` serves files directly from your local filesystem over your LAN without internet, it runs on the host PC itself rather than a remote cloud server. To distribute it to other users, share the repository or package it as a standalone desktop executable (for example via Node Single Executable Applications or Electron) with a static download page hosted on GitHub Pages or Vercel.

## License

[MIT](LICENSE) — Copyright (c) 2026 Sadik
