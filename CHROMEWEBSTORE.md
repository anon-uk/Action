# Chrome Web Store Listing — Action — Pro Magnetic Timeline Video Editor

> Last Updated: 2026-12-06

## Store Listing

**Extension Name** [REQUIRED]
Action — Pro Magnetic Timeline Video Editor

**Short Description** [REQUIRED]
Edit videos, GIFs, and audio locally in Chrome with a Final Cut Pro-style Magnetic Timeline, Color Wheels, and MP4 export.

**Detailed Description** [REQUIRED]
Action brings a full-featured, Final Cut Pro-style Magnetic Timeline video editor directly into a Chrome tab with no desktop software download required.

Key features:
Magnetic Primary Storyline with auto-ripple editing, gap clips, connected B-roll and audio lanes, blade cutting, range selection, and frame-accurate trimming.
Instant hover skimming across clips and the timeline with familiar J/K/L shuttle playback, SMPTE timecode navigation, and classic Q/W/E/D edit commands.
Color Wheels (Global, Shadows, Midtones, Highlights), real-time Video Scopes (Luma Waveform, RGB Parade, Vectorscope), Transform, Crop, Keyframes, Retime speed controls, Transitions, Titles, and Audio volume/fade controls.
Wide local media support including MP4, MOV, WebM, MKV, MP3, WAV, FLAC, PNG, JPG, WebP, and animated GIFs, with high-quality MP4 video and stereo audio export.
Optional Google Drive cloud sync to save and reopen projects across computers or import media directly from your Drive.

How to use:
1. Click the Action toolbar icon and select "Open Full Editor Tab" (or right-click any page and choose "Open Action Video Editor").
2. Drag and drop your local videos, GIFs, images, or audio files into the Browser, or experiment immediately with the built-in sample project.
3. Edit on the Magnetic Timeline using the toolbar or keyboard shortcuts (press ? anytime to view the shortcut guide).
4. Click Share to export a finished MP4 video directly to your computer, or click Drive to optionally save your project to Google Drive.

Privacy first:
All video, GIF, image, and audio editing happens 100% locally on your computer. Action does not inject scripts into websites, does not track browsing activity, and never sends your media to any third-party server. Google Drive access is completely optional and only requested if you choose to connect your Drive account.

Support and feedback:
Report issues or request features at https://github.com/anon-uk/Action/issues.

**Category** [REQUIRED]
Photos

**Single Purpose** [REQUIRED]
Provides an offline-capable, browser-based video, GIF, and audio editor with a Magnetic Timeline directly inside a Chrome tab.

**Primary Language** [REQUIRED]
English

---

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `store-assets/store-icon-128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 PNG | ✅ Ready | `store-assets/screenshot-1-workspace-1280x800.png` |
| Screenshot 2 [RECOMMENDED] | 1280×800 PNG | ✅ Ready | `store-assets/screenshot-2-scopes-retime-1280x800.png` |
| Small Promo Tile [RECOMMENDED] | 440×280 PNG | ✅ Ready | `store-assets/small-promo-440x280.png` |
| Marquee Promo Tile | 1400×560 PNG | ✅ Ready | `store-assets/marquee-promo-1400x560.png` |

### Screenshot Notes
- **Screenshot 1**: Full 4-pane Magnetic Timeline workspace showing Browser filmstrips, Viewer canvas, Video Inspector, Material You theme switcher, and multi-lane timeline with connected clips and transitions.
- **Screenshot 2**: Side-by-side live Video Scopes (Luma Waveform), green `Fast 200%` Retime bar with magnetic ripple, and on-clip audio volume/fade handles.

---

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `contextMenus` | permissions | Adds a single "Open Action Video Editor" item to the browser right-click menu so users can open the editor tab from anywhere in Chrome. |
| `identity` | optional_permissions | Requested only when the user explicitly clicks "Drive → Chrome Auth" to sign in to their own Google Drive account for saving/loading project files and importing their own Drive media. |
| `https://www.googleapis.com/*` | optional_host_permissions | Requested only when the user opts in to Google Drive Cloud Sync, to list and download the user's selected project and media files directly from Google Drive. |
| `https://www.googleapis.com/upload/drive/*` | optional_host_permissions | Requested only when the user opts in to Google Drive Cloud Sync, to upload saved `.actionproj.json` project files directly to the user's `Action Video Projects` folder in Google Drive. |

---

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** No

All media editing, rendering, and MP4 export run locally inside the user's browser. No telemetry, analytics, or user files are collected by the developer. Optional Google Drive sync communicates directly between the user's browser and Google's official Drive API using the user's own OAuth token.

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

---

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
`https://github.com/anon-uk/Action/blob/main/PRIVACY.md`

---

## Distribution

**Visibility**: Public
**Regions**: All regions

## Developer Info

**Publisher Name** [REQUIRED]
anon-uk

**Contact Email** [REQUIRED]
<!-- Add your public Chrome Web Store developer contact email before submission -->

**Support URL / Email** [RECOMMENDED]
https://github.com/anon-uk/Action/issues

**Homepage URL** [RECOMMENDED]
https://github.com/anon-uk/Action

---

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 1.1.1 | 2026-12-06 | Fixed button press border-radius snap (smooth pill press), added vertical resize handles for Browser/Viewer/Inspector panes, and added editable manual numeric inputs beside every slider in Inspector and Settings. | Draft |
| 1.1.0 | 2026-12-06 | High-res FCP Canvas audio waveforms (480 peaks + RMS + clipping highlights), interactive visual Help Guide with SVG diagrams, full 4-category Settings panel (⌘,), Google Drive OAuth 2.0 sign-in + direct MP4 upload, automatic local save, Ctrl/Cmd+Wheel timeline zoom, and visual studio polish. | Published |
| 1.0.0 | 2026-12-06 | Initial release: Final Cut Pro-style Magnetic Timeline editor, Material 3 Expressive UI, Color Wheels, Video Scopes, Retime, animated GIF/wide media support, MP4+AAC export, and optional Google Drive Cloud Sync. | Published |

---

## Review Notes

### Known Issues / Limitations
- **OAuth Extension ID Notice**: After publishing to the Chrome Web Store, update the Google Cloud OAuth 2.0 Chrome Extension client with the store-assigned extension ID (and add the `oauth2` client_id block to `chrome-extension/manifest.json` if enabling one-click `chrome.identity` sign-in for store users).
- **Packaging**: Run `npm run build:extension` to produce `dist-extension/` cleanly without `.git/`, `node_modules/`, `.env`, or `CHROMEWEBSTORE.md`.

### Rejection History
None yet.
