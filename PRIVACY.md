# Privacy Policy — Action Video Editor

**Effective Date:** December 2026

Action ("the Extension" and "the Web App") is designed with a **local-first, zero-telemetry** architecture.

## 1. Local Media Processing
- All video, GIF, image, and audio files you import into Action are processed **100% locally inside your browser** using standard Web APIs (Canvas, WebAudio, ImageDecoder, and WebCodecs).
- Your media files are **never** uploaded to, stored on, or analyzed by any developer-operated server.

## 2. Optional Google Drive Integration
- Google Drive Cloud Sync is **strictly optional** and only activated if you explicitly click **Drive → Connect**.
- When enabled, Action communicates directly between your browser and Google's official Drive API (`https://www.googleapis.com`) using only the minimal `drive.file` scope to save/load `.actionproj.json` project files in your `Action Video Projects` folder and import media you select.
- No OAuth tokens or Drive files are ever transmitted to any third party.

## 3. Local Storage
- Action uses your browser's `localStorage` solely to store user-initiated project snapshots and UI preferences (such as your Material You theme selection). You can clear this data at any time via Chrome's site/extension storage settings.

## 4. Permissions Justification (Chrome Web Store)
- **`contextMenus`**: Adds a single "Open Action Video Editor" right-click shortcut to launch the editor in a new tab.
- **`identity` (Optional)** & **`https://www.googleapis.com/*` (Optional Host)**: Requested only when you opt in to Google Drive Cloud Sync.
- Action does **not** inject content scripts into websites, does **not** track browsing history, and does **not** collect personal data.
