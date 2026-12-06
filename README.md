<div align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="Sub10 Logo" width="96" height="96" />
  <h1>Sub10</h1>
  <p>
    <strong>The open-source Medal.tv alternative: trim clips, shrink under Discord's 10 MB limit, and <code>Ctrl+V</code> straight into chat — in 3 seconds.</strong>
  </p>

  <p>
    <a href="https://github.com/Enchizavr/Sub10/releases/latest">
      <img src="https://img.shields.io/github/v/release/Enchizavr/Sub10?style=for-the-badge&color=6366f1" alt="Latest Release" />
    </a>
    <a href="https://github.com/Enchizavr/Sub10/actions/workflows/ci.yml">
      <img src="https://img.shields.io/github/actions/workflow/status/Enchizavr/Sub10/ci.yml?style=for-the-badge&label=CI" alt="CI Status" />
    </a>
    <a href="LICENSE">
      <img src="https://img.shields.io/badge/License-MIT-10b981?style=for-the-badge" alt="MIT License" />
    </a>
    <img src="https://img.shields.io/badge/Platform-Windows%2010%2F11-0ea5e9?style=for-the-badge" alt="Windows 10/11" />
    <img src="https://img.shields.io/badge/Built%20With-Rust%20%2B%20Tauri%20v2-f97316?style=for-the-badge" alt="Rust + Tauri v2" />
    <a href="https://www.donationalerts.com/r/enchizavr">
      <img src="https://img.shields.io/badge/Donate-DonationAlerts-f59e0b?style=for-the-badge" alt="Support on DonationAlerts" />
    </a>
  </p>

  <h3>
    <a href="https://github.com/Enchizavr/Sub10/releases/latest">⬇️ Download Sub10 for Windows</a>
  </h3>

  <br />

  <img src="docs/demo.gif" alt="Sub10 v0.3.0 Demo — Trim, Dual-Box 9:16, Batch Queue, Compress under 10 MB, Ctrl+V into Discord" width="860" />
  <p><sub>Trim → Dual-Box <code>9:16 Crop</code> or <code>16:9</code> → Batch Queue → Compress under 10 MB with NVENC → <code>Ctrl+V</code> into Discord</sub></p>
</div>

---

## Screenshots

<table>
  <tr>
    <td align="center" width="50%">
      <a href="docs/screenshot.png">
        <img src="docs/screenshot.png" alt="Sub10 v0.3.0 Main Workspace — Sub-10 MB Clipboard Ready" />
      </a>
      <br />
      <sub><b>Main Workspace:</b> Instant &lt;10 MB compression &amp; <code>Ctrl+V</code> clipboard</sub>
    </td>
    <td align="center" width="50%">
      <a href="docs/dualbox-preview.png">
        <img src="docs/dualbox-preview.png" alt="Sub10 v0.3.0 Interactive Dual-Box 9:16 Editor" />
      </a>
      <br />
      <sub><b>Dual-Box 9:16 Editor:</b> Draggable Gameplay + Cam/Minimap boxes</sub>
    </td>
  </tr>
</table>

---

## Why Sub10?

Gamers record hundreds of gigabytes of replays with **OBS Replay Buffer**, **NVIDIA ShadowPlay**, **AMD ReLive**, and **Steam Recording**. Sharing a 15-second clutch in Discord without Nitro hits a **10 MB wall** — forcing you to either open a heavy video editor, upload huge files to sketchy web compressors, or put up with Medal.tv's account walls, ads, and watermarks.

**Sub10** stays tiny in your Windows system tray, watches your capture folders, and turns raw multi-hundred-MB clips into Discord-ready `.mp4` files already sitting in your clipboard.

---

## Comparison

| Feature | **Sub10** | Medal.tv | LosslessCut | 8mb.video | DaVinci Resolve |
|---|:---:|:---:|:---:|:---:|:---:|
| No account / no ads / no watermark | ✅ | ❌ | ✅ | ⚠️ | ✅ |
| Auto-fit under **10 MB** (Discord) | ✅ | ⚠️ | ❌ | ✅ | ❌ |
| **`Ctrl+V` file directly into Discord** | ✅ | ❌ | ❌ | ❌ | ❌ |
| **OBS multi-track audio mixer** | ✅ | ⚠️ | ✅ | ❌ | ✅ |
| **9:16 TikTok / Shorts (Crop & Blur)** | ✅ | ✅ | ❌ | ❌ | ⚠️ |
| Background tray watcher + hotkey | ✅ | ✅ | ❌ | ❌ | ❌ |
| Lightweight native Rust + Tauri | ✅ | ❌ | ❌ | Web | ❌ |
| 100% Open Source (MIT) | ✅ | ❌ | ✅ | ❌ | ❌ |

---

## Key Features

- **Instant `<10 MB` Discord Compression:** Computes exact video & audio bitrates for your trimmed duration, automatically scales resolution/FPS when needed so long clips stay sharp instead of turning into pixel soup, and runs a **size-guard retry** if hardware VBR ever overshoots `9.95 MB`.
- **Zero-Friction `Ctrl+V` Clipboard:** Writes the exported `.mp4` straight to the Windows clipboard (`CF_HDROP`) — just hit `Ctrl+V` in Discord, Telegram, or Explorer.
- **Interactive Dual-Box 9:16 Editor (TikTok / YouTube Shorts):**
  - **9:16 Crop:** Drag & resize the main **Gameplay** crop box plus an optional second **Cam / Minimap** box (`Top` or `Bottom` split stack) with 1-click corner presets (`Facecam BL`, `Minimap TL`, `Minimap BR`).
  - **9:16 Blur:** Keeps the full 16:9 gameplay frame centered over a smooth blurred background (with optional **Cam / Minimap** overlay).
- **Flexible Size Presets:** `Discord <10 MB` (Free), `25 MB` (Basic), `50 MB` (Nitro), `100 MB` (Max), **`Custom MB`** (`1`–`500 MB`), and `Lossless Trim`.
- **Export History & Multi-Clip Batch Queue:** Queue multiple clips/trims and encode them sequentially, or switch to the **History** tab to re-copy any past export (`Ctrl+V`) in one click.
- **One-Click Update Installer & Tray Auto-Start:** Checks GitHub Releases, downloads & launches the new installer directly from **About**, and can launch minimized to the tray on Windows startup.
- **OBS Multi-Track Audio Mixer:** Detects every embedded audio stream (`Track 1 Game`, `Track 2 Mic`, etc.) and mixes selected tracks via `amix` with `normalize=0` so nobody's voice gets quieted.
- **GPU Hardware Acceleration:** Automatically benchmarks and uses NVIDIA `h264_nvenc`, AMD `h264_amf`, or Intel `h264_qsv` (with automatic `libx264` CPU fallback).
- **Handles `.mkv`, `HEVC`, and `AV1`:** Instant lossless `.mkv` → `.mp4` remux for preview scrubbing plus automatic proxy fallback if WebView2 cannot decode a codec natively.
- **Reclaim Disk Space:** One click moves the bloated original recording to the Windows Recycle Bin right after exporting.
- **Zero Setup Hassle:** If FFmpeg isn't on your system, Sub10 downloads it cleanly into `%LOCALAPPDATA%\Sub10\bin\` in one click.

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+Shift+S` *(global)* | Summon Sub10 from tray & load your newest clip |
| `Space` | Play / Pause (auto-loops trimmed selection) |
| `I` / `O` | Set Trim **In** / **Out** at playhead |
| `←` / `→` | Seek `-1s` / `+1s` (hold `Shift` for `±5s`) |
| `Enter` | Compress & Copy to Clipboard |

---

## Tech Stack

- **Desktop & Backend:** Rust + [Tauri v2](https://tauri.app/) + Windows `CF_HDROP` WinAPI
- **Frontend:** React 19 + TypeScript + Tailwind CSS v4 + Vite
- **Media Engine:** FFmpeg / FFprobe + embedded `tokio` HTTP Range streaming server (`127.0.0.1`)

---

## Development Setup (Windows)

### Prerequisites

- Node.js 20+ & `pnpm`
- Rust (`rustup` stable MSVC **or** `stable-x86_64-pc-windows-gnu` + WinLibs MinGW toolchain)
- FFmpeg & FFprobe (optional at build time — Sub10 downloads FFmpeg automatically on first run if missing)

### Commands

```powershell
pnpm install
pnpm tauri dev
```

Run checks & tests:

```powershell
pnpm exec tsc --noEmit
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml -- --nocapture
```

Build release installer (`.exe` / `.msi`):

```powershell
pnpm tauri build
```

---

## Roadmap

- [x] **v0.1.0:** Tray + folder watcher (`OBS`, `ShadowPlay`, `ReLive`, `Steam`, `Medal`), `<10 MB` / `25 MB` / `50 MB` / `Lossless` presets, OBS multi-track audio mixer, `9:16 Crop` & `9:16 Blur`, `CF_HDROP` clipboard paste, Recycle Bin cleanup.
- [x] **v0.2.0:** Interactive dual-box `9:16` editor (draggable gameplay crop + separate webcam/minimap overlay box), `100 MB` & `Custom MB` presets, built-in update checker, DonationAlerts support.
- [x] **v0.3.0:** Export history tab, multi-clip batch queue, one-click in-app update installer, and Windows startup in tray.

---

## Contributing & Support

Contributions, bug reports, and feature ideas are very welcome!
If **Sub10** saves you time and hard drive space:
- Give the repo a **⭐ Star** on GitHub so more gamers can find it.
- Support development on [DonationAlerts](https://www.donationalerts.com/r/enchizavr).
