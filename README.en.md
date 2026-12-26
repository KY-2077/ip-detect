# IP Detect — Multi-Source IP Purity Checker & Visual Aggregator

<p align="left">
  <a href="./README.md">简体中文</a> | <strong>English</strong>
</p>

> [!IMPORTANT]
> **Non-Commercial Use & Anti-Resale Notice**: This project is released under a **Non-Commercial Open-Source License ([LICENSE](./LICENSE))** and is intended **solely for personal learning, technical research, and non-profit network self-checks**. **Any commercial use, resale, paid redistribution, or bundled sale of this project (including source code and compiled `.exe` binaries) is strictly prohibited.**

**IP Detect** is a local desktop and web utility (distributed as Windows x64 `.exe` installers/portables and a local Web app) that checks either your **local exit IP** or **any specified IPv4/IPv6 address** across **14 major IP risk, purity, and geolocation sites** concurrently. It automatically extracts structured risk summaries, captures crisp page screenshots, and generates an overview table along with shareable single-file offline HTML reports.

---

## Key Features

- **14-Site Symmetric Matrix**: Concurrently queries `IP.net.coffee`, `IPinfo.io`, `Ping0.cc`, `Scamalytics`, `IPPure`, `IP.SB`, `IPLeak.net`, `IPQualityScore`, `IP2Location`, `BGP.he.net`, `IP-API.com`, `IPFinal`, `CleanIP.io`, and `IPKK.com` — all unified to inspect the exact same target IP in both Local Exit and Custom IP modes.
- **Structured Summary Table + Dual Screenshot Views**: Quickly scan risk scores, ASN/ISP info, residential/datacenter tags, and latency in one screen; click **Locate** to jump smoothly to any site's screenshot, switch between **Symmetric Grid** and **Split Reader** views, or inspect full-resolution captures in the lightbox.
- **Human-in-the-Loop Challenge Handling**: Automatically detects Cloudflare / Turnstile security challenges and lets you click **Manual Verify** to pop up a visible browser window, complete verification once (persisting cookies locally), and resume automatic capture.
- **Full Proxy Environment Compatibility**:
  - Automatically detects and syncs Windows system proxy settings in real time (with instant window-focus sync and manual refresh);
  - Supports custom **HTTP / SOCKS5** proxies (including authenticated SOCKS5 via local bridge forwarding) and built-in connectivity testing;
  - Offers both **Standard Mode** and **AI Split-Routing Exit Priority** exit-IP detection strategies.
- **Lightweight Footprint & Local History Comparison**:
  - Closes worker browser processes immediately after each scan to free memory, and rotates the latest 5 compressed reports locally for before/after node comparison;
  - Closing the desktop window cleanly terminates all background processes;
  - Portable edition stores data alongside the executable in `data/`; Setup edition supports custom installation paths and clean uninstallation.
- **Offline HTML Export & Seamless In-App Updates**:
  - Exports a clean, light-themed single-file `.html` report with embedded summary table and screenshots, plus one-click plain-text summary copy;
  - Built-in dual-channel rate-limit-resilient update checker with background download progress and silent in-place upgrades.

---

## Download & Usage (Windows Desktop)

Download the latest release from the **[Releases](../../releases)** page:
- **`IP-Detect-Portable-x.x.x-x64.exe`**: Standalone portable build (no installation required; stores data in a local `data/` folder next to the `.exe`).
- **`IP-Detect-Setup-x.x.x-x64.exe`**: Standard Windows installer (supports custom install directory, Start Menu / Desktop shortcuts, silent in-app updates, and clean uninstall).

> [!NOTE]
> **Prerequisites & Windows SmartScreen Notice**
> 1. **Browser Engine**: IP Detect uses your locally installed **Google Chrome** or **Microsoft Edge** (Edge ships pre-installed on Windows 10/11 for out-of-the-box use).
> 2. **SmartScreen Prompt**: Because this open-source project does not use a paid commercial code-signing certificate, Windows may show a "Windows protected your PC" prompt on first launch. Click **More info → Run anyway** to proceed, or build directly from source below.

---

## Run & Build from Source

Requirements: **Node.js >= 20**, **npm >= 10**.

```bash
# 1. Install workspace dependencies (skip Playwright's 300MB bundled browser download)
set PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
npm install

# 2. Start in development mode (backend + Vite HMR frontend)
npm run dev

# 3. Build and run production local Web edition (http://127.0.0.1:3876)
#    Stop the server via top-right "⋯ → Stop Background Server" or stop.bat
npm run build
npm start

# 4. Build Windows x64 desktop binaries (output in release/)
npm --prefix electron install
npm run dist:win
```

---

## Disclaimer

- This tool acts purely as a local browser-automation aggregator; all scores and lookup data are fetched in real time from their respective public third-party websites.
- Do not use this tool for high-frequency scraping, abuse, or any activity that violates the terms of service of third-party sites.
- See [LICENSE](./LICENSE) for full licensing terms.
