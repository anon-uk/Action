# Action

**Action** is a browser-based and Chrome Extension non-linear video editor built around **Final Cut Pro's** exact spatial layout, **Magnetic Timeline**, and keyboard shortcuts — styled with **Google Material 3 Expressive**.

Designed so a Final Cut Pro veteran can sit down and immediately edit by muscle memory, while running 100% locally in the browser or as a standalone offline Chrome Extension.

---

## Features

- **Authentic 4-Pane Final Cut Pro Workspace**
  - **Browser**: Libraries → Smart Collections (All Video, Audio Only, Favorites) → Events → Keyword Collections → Projects, Filmstrip & List views, hover **Skimming** (red skimmer), yellow `I`/`O` range selection, Favorite (`F`) / Reject (`⌫`) / Unrate (`U`), drag-and-drop media import, and **Titles & Generators**.
  - **Viewer**: Real-time 60fps HTML5 `<canvas>` compositor, `J`/`K`/`L` shuttle, editable SMPTE timecode dashboard, on-screen Transform (`⇧T`) & Crop (`⇧C`) handles, Title/Action Safe Zones, live stereo WebAudio VU meters, and toggleable side-by-side **Video Scopes (`⌘7`)** (Luma Waveform, RGB Parade, Vectorscope).
  - **Inspector**: Tabbed **Video** (Compositing, Transform, Crop, Keyframe diamonds, Applied Effects), **Color** (interactive draggable Global/Shadows/Midtones/Highlights Color Wheels + presets), **Audio** (dB, Pan, Fade In/Out, Mute), **Title**, and **Info**.
  - **Magnetic Timeline**: Magnetic Primary Storyline with auto-ripple delete (`⌫`), Gap clip replacement (`⇧⌫` / Position tool `P`), live magnetic reorder beam, magnetic edge trimming, connected clips with visible connection stems, **Detach Audio (`⌃⇧S`)**, direct on-clip audio volume & fade handles, **Retime speed bar (`⌘R`)**, **Range Selection (`R`)**, right-click clip context menu, Markers (`M`), Transitions (`⌘T`), and collapsible **Effects & Transitions (`⌘5`)** drawer.
- **Google Material 3 Expressive UI**
  - Dynamic Material You color palettes (Pixel Indigo, Studio Coral, Botanical Sage, Golden Amber), spring physics, shape-morphing Play/Pause FAB, connected button groups, thick vertical pill-handle sliders, and floating action snackbars.
- **Wide Local Media Support & Real MP4 Export**
  - Supports `.mp4`, `.mov`, `.m4v`, `.webm`, `.mkv`, `.ogv`, `.avi`, `.3gp`, `.mp3`, `.wav`, `.m4a`, `.aac`, `.ogg`, `.opus`, `.flac`, `.aiff`, `.png`, `.jpg`, `.webp`, `.avif`, `.svg`, `.bmp`, and **animated `.gif` / `.webp`** (decoded frame-by-frame via `ImageDecoder`).
  - Exports real `.mp4` master files with **H.264 video + 48 kHz stereo AAC audio mixdown** via WebCodecs + `mp4-muxer` (with automatic `MediaRecorder` fallback).
- **Google Drive Cloud Sync & Portable Projects**
  - Optional Google Drive API v3 integration to save/load `.actionproj.json` projects and import media from Drive, plus instant offline snapshots and portable `.actionproj.json` import/export.
- **Chrome Web Store-Ready Manifest V3 Extension**
  - Zero desktop download required — runs offline in a full Chrome tab with minimal permissions and strict MV3 CSP. See [PRIVACY.md](./PRIVACY.md).

---

## Key Final Cut Pro Shortcuts

| Shortcut | Action |
| --- | --- |
| `Space` / `J` `K` `L` | Play/Pause & Reverse/Pause/Forward Shuttle (`1×`, `2×`, `4×`) |
| `Q` / `W` / `E` / `D` | Connect / Insert / Append / Overwrite |
| `A` `T` `P` `R` `B` `Z` `H` | Select / Trim / Position / Range / Blade / Zoom / Hand |
| `⌘B` / `⇧⌘B` | Blade Selected / Blade All Tracks at Playhead |
| `⌥[` / `⌥]` | Trim Start / Trim End to Playhead |
| `⌫` / `⇧⌫` | Magnetic Ripple Delete / Replace with Gap Clip |
| `⌃⇧S` | Detach Audio into Connected Audio Clip |
| `⌘C` / `⌘V` / `⇧⌘V` | Copy Clip / Paste Clip / Paste Attributes |
| `⌘T` / `M` / `V` | Cross Dissolve / Add Marker / Enable-Disable Clip |
| `S` / `N` / `⌥S` | Toggle Skimming / Snapping / Solo |
| `⌘4` / `⌘5` / `⌘7` | Toggle Inspector / Effects Drawer / Video Scopes |
| `⌘Z` / `⇧⌘Z` / `⌘E` | Undo / Redo / Share (Export Master File) |

---

## Getting Started

### Run as a Web App
```bash
npm install
npm run dev
```

### Build & Load as a Chrome Extension
```bash
npm install
npm run build:extension
```
1. Open `chrome://extensions` in Google Chrome.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select the generated `dist-extension/` folder.
4. Click the **Action** extension icon (or right-click any page → **Open Action Video Editor**) to launch the full editor in a Chrome tab.

---

## Project Structure

```text
├── chrome-extension/     # Manifest V3 Chrome Extension files (manifest, popup, service worker)
├── scripts/              # Extension build & icon packaging script (build-extension.mjs)
├── src/
│   ├── components/       # TopToolbar, BrowserPane, ViewerPane, VideoScopes, InspectorPane, TimelinePane, Modals
│   ├── engine/           # Canvas2D compositor, WebAudio mixer, WebCodecs MP4+AAC exporter, GIF decoder, Drive client
│   ├── store/            # Magnetic Timeline state reducer & Undo/Redo history
│   ├── types/            # TypeScript data models
│   └── utils/            # SMPTE timecode, effects/titles catalog, demo media & local importer
├── PRIVACY.md            # Chrome Web Store Privacy Policy
└── LICENSE               # MIT License
```

## License

MIT — see [LICENSE](./LICENSE).
