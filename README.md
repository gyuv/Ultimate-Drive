<p align="center">
  <img src="assets/icon.png" width="128" alt="Ultimate Drive icon">
</p>

<h1 align="center">Ultimate Drive</h1>

<p align="center">
  <b>Turn your Telegram account into an unlimited cloud drive — on every device.</b><br>
  A real drive in Explorer, Finder and your Linux file manager, plus an installable web app for Android and iPhone.
</p>

<p align="center">
  <a href="https://github.com/gyuv/Ultimate-Drive/releases/latest"><img src="https://img.shields.io/github/v/release/gyuv/Ultimate-Drive?style=for-the-badge&color=2AABEE&label=release" alt="Latest release"></a>
  <a href="https://github.com/gyuv/Ultimate-Drive/actions/workflows/release.yml"><img src="https://img.shields.io/github/actions/workflow/status/gyuv/Ultimate-Drive/release.yml?style=for-the-badge&label=build" alt="Build status"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?style=for-the-badge&logo=windows" alt="Windows">
  <img src="https://img.shields.io/badge/macOS-11%2B%20(Intel%20%2B%20Apple%20Silicon)-000000?style=for-the-badge&logo=apple" alt="macOS">
  <img src="https://img.shields.io/badge/Linux-AppImage%20%7C%20deb-FCC624?style=for-the-badge&logo=linux&logoColor=black" alt="Linux">
  <img src="https://img.shields.io/badge/Android%20%7C%20iOS-PWA%20%2B%20WebDAV-3DDC84?style=for-the-badge&logo=android&logoColor=white" alt="Android and iOS">
  <img src="https://img.shields.io/badge/Docker-amd64%20%7C%20arm64-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker">
</p>

<p align="center">
  <a href="#-download">Download</a> ·
  <a href="#-quick-start">Quick start</a> ·
  <a href="#-features">Features</a> ·
  <a href="#-every-platform-in-detail">Platforms</a> ·
  <a href="#-phones--tablets-android--ios">Phones</a> ·
  <a href="#-headless-server--docker--nas">Server / Docker</a> ·
  <a href="#-configuration-reference">Configuration</a> ·
  <a href="#-security-model">Security</a> ·
  <a href="#-faq--troubleshooting">FAQ</a> ·
  <a href="#-build-from-source">Build</a>
</p>

> [!WARNING]
> **Beta software.** Only store files you also keep somewhere else. Telegram is not a backup
> service and this project is not affiliated with Telegram.

---

## ✨ What it is

Ultimate Drive stores your files as messages in a **private channel of your own Telegram
account** and shows them to you as an ordinary drive:

| Where you are | What you get |
|---|---|
| **Windows** | a drive letter (`T:`) in File Explorer — WinFsp + rclone, installer included |
| **macOS** | a volume in Finder (`~/UltimateDrive`) — works **without macFUSE** (built-in NFS), or with macFUSE / FUSE-T |
| **Linux** | a folder mounted with FUSE (`~/UltimateDrive`) — AppImage or `.deb` |
| **Android / iPhone / iPad / ChromeOS** | an installable **web app (PWA)**: browse, upload, download, stream video & audio, preview photos & PDFs, rename, delete, search |
| **Any other device or app** | a password-protected **WebDAV** endpoint: “Map network drive”, Finder “Connect to Server”, Kodi, VLC, Infuse, Solid Explorer, Documents by Readdle… |
| **Home server / NAS / Raspberry Pi / VPS** | a **headless server** (`node server.js` or Docker) that runs 24/7 and serves the web app + WebDAV to your whole household |

Telegram does not limit total storage, only single files (2 GB, 4 GB with Premium). Ultimate
Drive splits larger files into parts automatically, so for you it is **unlimited space with no
file-size limit**.

```
 Windows Explorer ─┐                                             ┌─ Android / iOS web app (PWA)
 macOS Finder ─────┼─ rclone (WinFsp / FUSE / NFS) ─┐       ┌────┼─ WebDAV clients (LAN / VPN)
 Linux Files ──────┘                                ▼       ▼    └─ any browser
                                   local WebDAV server ◄── web gateway (password, cookies, Basic auth)
                                   (127.0.0.1, random port + token)
                                              │  index: folders/files → messages
                                              ▼
                              Telegram — private channel "Ultimate Drive" (MTProto / GramJS)
```

<p align="center">
  <img src="docs/screenshots/desktop-files.jpg" width="66%" alt="Ultimate Drive file manager (grid view, dark theme)">
  &nbsp;
  <img src="docs/screenshots/mobile-files.jpg" width="22%" alt="Ultimate Drive web app on an iPhone">
</p>
<p align="center">
  <img src="docs/screenshots/desktop-gallery.jpg" width="32%" alt="Gallery view">
  <img src="docs/screenshots/desktop-list-light.jpg" width="32%" alt="List view, light theme">
  <img src="docs/screenshots/desktop-dashboard.jpg" width="32%" alt="Drive dashboard">
</p>

---

## 📦 Download

Grab everything from the [**latest release**](https://github.com/gyuv/Ultimate-Drive/releases/latest):

| Platform | File | Notes |
|---|---|---|
| Windows 10/11 x64 | `UltimateDrive-<ver>-windows-x64-setup.exe` | Installer; also installs **WinFsp** (needed for files > 50 MB) |
| Windows 10/11 x64 | `UltimateDrive-<ver>-windows-x64-portable.exe` | No install; data kept in `UltimateDrive-data` next to the `.exe` |
| macOS Apple Silicon | `UltimateDrive-<ver>-macos-arm64.dmg` / `.zip` | M1/M2/M3/M4 |
| macOS Intel | `UltimateDrive-<ver>-macos-x64.dmg` / `.zip` | |
| Linux x64 | `UltimateDrive-<ver>-linux-x86_64.AppImage` | Any distro; needs `fuse3` to mount |
| Debian / Ubuntu / Mint | `UltimateDrive-<ver>-linux-amd64.deb` | Pulls in `fuse3` automatically |
| Linux (manual) | `UltimateDrive-<ver>-linux-x64.tar.gz` | Unpack and run `ultimate-drive` |
| Server (any OS with Node 20+) | `UltimateDrive-server-<ver>.tar.gz` / `.zip` | Headless web app + WebDAV |
| Docker | `ghcr.io/gyuv/ultimate-drive:latest` | `linux/amd64` and `linux/arm64` (Raspberry Pi 4/5) |
| Checksums | `SHA256SUMS.txt` | `sha256sum -c SHA256SUMS.txt` |

Every desktop build bundles **rclone**; the Windows build also bundles **WinFsp**.

> [!NOTE]
> The builds are not code-signed (that needs paid certificates).
> **Windows:** “Windows protected your PC” → *More info* → *Run anyway*.
> **macOS:** right-click the app → *Open* → *Open* (first launch only), or run
> `xattr -dr com.apple.quarantine "/Applications/Ultimate Drive.app"`.

---

## 🚀 Quick start

1. **Get a Telegram app key (free, 2 minutes).** Go to [my.telegram.org](https://my.telegram.org)
   → *API development tools* → create an app. Copy the `api_id` and `api_hash`.
   *(Why? See [Telegram app key](#-telegram-app-key-api_id--api_hash).)*
2. **Install & open Ultimate Drive** on your computer and paste the two values.
3. **Sign in** by scanning the QR code with Telegram on your phone
   (*Settings → Devices → Link Desktop Device*) — or use your phone number + code.
4. The private channel **Ultimate Drive** is created and the drive is **mounted automatically**.
   Copy files to it like a USB stick.
5. **Want it on your phone?** *Options → Remote access* → tick *Enable*, set a password, *Save*.
   Open the shown address (e.g. `http://192.168.1.20:8090`) on your phone and choose
   **Add to Home Screen**.

---

## 🧰 Features

### Drive & files
- **Native drive on all desktops** — drive letter on Windows, mount folder on macOS and Linux, mounted automatically after sign-in (can be turned off).
- **Unlimited size** — files above 1.9 GB are split into parts and joined transparently.
- **Streaming reads** — opening a video or seeking in it downloads only the needed range; thumbnails read only the beginning of the file.
- **Direct upload (default)** — bytes go straight to Telegram while you copy, nothing is stored on your system disk.
- **Disk cache mode (optional)** — fast copies and in-place editing; pick the cache size (GB) and folder (any disk).
- **Read cache for previews** — off … 10 GB, so folders with photos/videos open instantly.
- **Instant move / rename / copy** — only the index changes; nothing is re-uploaded.
- **Background thumbnails (Windows)** — icons and thumbnails for photos, videos, PDFs, Office files and programs are pre-generated.

### Telegram integration
- **QR code or phone sign-in**, two-step verification supported, session saved and restored after reboots, automatic reconnection when offline.
- **Folders = private channels** — every top-level folder becomes its own private channel and every private channel you create in Telegram shows up as a folder (two-way, renames included).
- **Import from Telegram** — pull existing files from Saved Messages, groups and channels into categorized folders (Photos, Videos, Music, Documents, Programs, Archives, Other) without using extra space.
- **Sync schedule** — every 5 min … daily, or every day at a fixed time.
- **Many computers, one drive** — sign in on several machines; indexes are merged three-way, never overwritten.
- **Index backup** — the index is kept locally and pinned in the channel, restored on new devices.

### Privacy & security
- **Optional end-to-end encryption** — AES-256-CTR per file with a random master key wrapped by your password (scrypt + AES-256-GCM). Telegram only sees scrambled data with random names. Seeking still works.
- **Secrets protected by the OS keychain** — Windows DPAPI, macOS Keychain, Linux libsecret/kwallet (AES-256-GCM key file fallback on the headless server).
- **Remote access is off by default**, always password-protected, with brute-force lockout, HttpOnly + SameSite=Strict cookies, CSRF guard and optional HTTPS.

### Every device
- **Installable web app (PWA)** for Android, iOS/iPadOS, ChromeOS and any browser, with the full dashboard (mount, sync, options, encryption, log) and a real file manager:
  - **Three views** — *Grid* (photo thumbnails), *List* (sortable Name / Kind / Size / Modified columns) and *Gallery* (photo-first masonry). The choice is remembered.
  - **Organise fast** — type filters (Folders, Photos, Videos, Audio, Documents, Archives), *Recent files*, sort by name/date/size/kind, folders-first toggle, whole-drive search.
  - **Multi-select** — tap ☑ or long-press on phones; Ctrl/⌘-click and Shift-click ranges on desktop; bulk download, move, copy and delete.
  - **Move & copy** with a folder picker, or drag items onto a folder or the path bar. Right-click / ⋯ menu on every item.
  - **Upload queue** — one file at a time, with speed, time left, cancel, retry, automatic retries after a dropped connection, and a screen wake-lock so a phone does not sleep mid-upload. Name clashes become `image (2).jpg` instead of replacing a file (iPhones name every camera shot `image.jpg`).
  - **Viewer** — photos, video, audio, PDF and text/code; ← → or swipe to the next file, swipe down to close.
  - **Navigation** — breadcrumb, Back/Backspace goes up (the browser's back button and the iPhone edge swipe too), deep links per folder, dark/light theme.
  - **Keyboard** — `/` search · `G` `L` `M` views · `N` new folder · `U` upload · `R` refresh · `F2` rename · `Del` delete · `Ctrl/⌘+A` select all · arrows + Enter.
- **LAN WebDAV** to map the drive natively on other computers, TVs and media players.
- **Headless server + Docker** (amd64/arm64) for NAS, Raspberry Pi and VPS.
- **Tray / menu-bar app** — closing the window keeps the drive mounted; start at login (Windows, macOS).
- **Automatic updates (desktop)** — a new release is downloaded in the background, checked against the release's `SHA256SUMS.txt` and installed with one click on **Restart now** (or when you quit). The drive remounts by itself. No reinstalling and no code signing needed: Windows installer & portable, macOS (Intel and Apple Silicon, straight in `/Applications`), Linux AppImage and `.deb`. Web/phone versions update when the page reloads.
- **Log** tab and `registro.log` in the data folder for troubleshooting.

---

## 🖥 Every platform in detail

### Windows
- Install with the **setup** (recommended) or use the **portable** `.exe`.
- The installer adds **WinFsp**. Without it the app falls back to Windows’ native WebDAV client, which is limited to 50 MB per file — the app shows an *Install WinFsp* button in that case.
- Pick the **drive letter** on the Drive tab. *Options → Start when I sign in* launches it minimized to the tray.

### macOS (Intel & Apple Silicon)
- Open the `.dmg`, drag **Ultimate Drive** to Applications, first launch with right-click → *Open*.
- **No kernel extension needed:** without macFUSE, Ultimate Drive uses `rclone nfsmount` (macOS’ built-in NFS client). If [macFUSE](https://osxfuse.github.io/) or [FUSE-T](https://www.fuse-t.org/) is installed, regular FUSE mounting is used.
- Default mount folder: `~/UltimateDrive` (change it on the Drive tab). It appears in Finder’s sidebar under *Locations*.

### Linux
- **AppImage:** `chmod +x UltimateDrive-*.AppImage && ./UltimateDrive-*.AppImage`
  (AppImages themselves need `libfuse2`: `sudo apt install libfuse2` on Ubuntu 22.04+).
- **Debian/Ubuntu:** `sudo apt install ./UltimateDrive-*-linux-amd64.deb`
- Mounting needs **FUSE 3**: `sudo apt install fuse3` · `sudo dnf install fuse3` · `sudo pacman -S fuse3`.
- Default mount folder: `~/UltimateDrive`. Unmount from the app or with `fusermount3 -u ~/UltimateDrive`.
- Tray icon works on GNOME with the *AppIndicator* extension, KDE, XFCE, Cinnamon, etc.

---

## 📱 Phones & tablets (Android & iOS)

Telegram’s API cannot run as a background file-system on a phone, so phones connect to an
Ultimate Drive that runs on **your computer** (desktop app with Remote access) or on a
**[headless server](#-headless-server--docker--nas)** (NAS, Raspberry Pi, Docker, VPS).

### Option A — the web app (recommended)
1. On the computer/server: *Options → Remote access* → **Enable**, set a user and password → *Save*.
   The card lists the addresses, e.g. `http://192.168.1.20:8090/`.
2. On the phone (same Wi-Fi, or via VPN — see below) open that address and sign in.
3. Install it:
   - **Android (Chrome/Edge/Samsung Internet):** menu ⋮ → *Install app* / *Add to Home screen*.
   - **iPhone/iPad (Safari):** Share ↑ → *Add to Home Screen*.
4. Use the **Files** tab: tap folders, tap a photo/video/song/PDF to preview or stream, the round **Upload** button (camera roll, Files app, Google Drive picker…), ⋯ on any item for download / rename / move / copy / delete, long-press to select several, and switch between grid, list and gallery.

### Option B — map it as a drive with WebDAV
Use the **WebDAV** address from the same card (`http://<ip>:8091/`, same user & password):

| App | Where |
|---|---|
| **Android:** Solid Explorer, CX File Explorer, Material Files, Total Commander (WebDAV plugin) | *Add storage → WebDAV* |
| **iOS/iPadOS:** Documents by Readdle, FE File Explorer, Owlfiles, Infuse, VLC | *Add connection → WebDAV* |
| **Kodi / VLC / Infuse / nPlayer** | add a WebDAV network source to stream videos |
| **Windows (other PC)** | Explorer → *This PC* → *Map network drive* → `http://<ip>:8091/` |
| **macOS (other Mac)** | Finder → *Go → Connect to Server…* → `http://<ip>:8091/` |
| **Linux (other PC)** | Files → *Other Locations* → `dav://<ip>:8091/` (or `davs://` with HTTPS) |

### Outside your home network
Do **not** port-forward the plain HTTP ports to the internet. Use one of:
- **[Tailscale](https://tailscale.com/) / ZeroTier / WireGuard** (easiest): install on the server and phone, then use the VPN IP.
- **Reverse proxy with HTTPS** (Caddy, Nginx Proxy Manager, Traefik, Cloudflare Tunnel) in front of port 8090/8091.
- **Built-in HTTPS:** set the certificate and key files in *Options → Remote access → HTTPS* (or `--tls-cert/--tls-key`).

---

## 🗄 Headless server / Docker / NAS

The server runs the complete engine without a desktop and serves the web app + WebDAV.

### Docker (recommended)
```bash
docker run -d --name ultimate-drive --restart unless-stopped \
  -p 8090:8090 -p 8091:8091 \
  -e UD_PASSWORD='choose-a-long-password' \
  -v ./ud-data:/data \
  ghcr.io/gyuv/ultimate-drive:latest
```
or `docker compose up -d` with the included [`docker-compose.yml`](docker-compose.yml).
Then open `http://<server-ip>:8090`, paste your Telegram app key, scan the QR code — done.

To **also FUSE-mount inside the container** (e.g. to share it via Samba or Plex), add
`--device /dev/fuse --cap-add SYS_ADMIN --security-opt apparmor:unconfined -e UD_MOUNT=/mnt/ud`.

### Node.js (any OS)
```bash
tar -xzf UltimateDrive-server-<ver>.tar.gz && cd UltimateDrive-server-<ver>
node server.js --password 'choose-a-long-password'
```
or from a clone: `npm install --omit=dev && npm run server -- --password '...'`.
On first start without `--password`, a random password is generated and printed.

### systemd (Linux, Raspberry Pi)
A ready unit is in [`deploy/ultimate-drive.service`](deploy/ultimate-drive.service).

### Server options

| Flag | Env var | Default | Meaning |
|---|---|---|---|
| `--data DIR` | `UD_DATA` | OS data dir (`~/.local/share/ultimate-drive`, …) | settings, index, session, caches |
| `--host IP` | `UD_HOST` | `0.0.0.0` | interface to listen on (`127.0.0.1` = this machine only) |
| `--port N` | `UD_PORT` | `8090` | web app port |
| `--dav-port N` | `UD_DAV_PORT` | `8091` | WebDAV port |
| `--no-dav` | `UD_NO_DAV=1` | off | disable WebDAV |
| `--user NAME` | `UD_USER` | `admin` | user for web app & WebDAV |
| `--password PW` | `UD_PASSWORD` | generated | password (≥ 8 chars), stored encrypted |
| `--mount [DIR]` | `UD_MOUNT` | off | also mount locally with rclone/FUSE |
| `--tls-cert F --tls-key F` | `UD_TLS_CERT`, `UD_TLS_KEY` | off | serve HTTPS |
| — | `TELEDISCO_API_ID`, `TELEDISCO_API_HASH` | — | provide the Telegram app key via env instead of the UI |
| — | `RCLONE_PATH` | auto | path to a specific rclone binary |
| `--version`, `--help` | | | |

---

## ⚙️ Configuration reference

Everything is configurable in the app (desktop *and* web app):

| Screen | Option | What it does |
|---|---|---|
| **Drive** | Letter / Mount folder | where the drive appears (`T:` on Windows, `~/UltimateDrive` elsewhere) |
| | Mount / Unmount / Open folder | manual control (auto-mount is on by default) |
| **Files** *(web app)* | browser | upload, download, preview, stream, rename, delete, search |
| **Sync** | Sync now / automatically | at an interval (5 min … 24 h) or daily at a time |
| | Folders (channels) | re-activate or forget folders linked to private channels |
| | Chats to import | choose Saved Messages, groups and channels to import into categorized folders |
| **Options** | Mount automatically on startup | auto-mount after sign-in |
| | Start at login | start minimized to tray (Windows, macOS) |
| | Upload mode | *Direct* (no local disk use) or *With cache* (fast copy, editing in place) + cache size |
| | Read cache | 0 … 10 GB of file beginnings for instant thumbnails |
| | Cache folder | move caches to another disk |
| | Icons & thumbnails | background thumbnail generation (Windows) |
| | Encryption | turn on, unlock on this device, change password, encrypt next uploads |
| | Remote access | enable, LAN/local only, ports, user, password, HTTPS cert/key, WebDAV on/off |
| | Telegram app key | use your own `api_id`/`api_hash` or the one built into a custom build |
| | Storage | save index to Telegram now, open data folder, check for updates, sign out |
| **Log** | | live engine log (`registro.log` / `server.log` in the data folder) |

**Data folders**

| | Location |
|---|---|
| Windows (installed) | `%APPDATA%\Ultimate Drive\dados` |
| Windows (portable) | `UltimateDrive-data\` next to the `.exe` |
| macOS | `~/Library/Application Support/Ultimate Drive/dados` |
| Linux | `~/.config/Ultimate Drive/dados` |
| Server | see `--data` |

---

## 🔐 Security model

- Files live only in **your** Telegram account (private channels, no public links). There is no Ultimate Drive cloud.
- The internal WebDAV server listens on **127.0.0.1 only**, on a random port, with a random token regenerated every mount.
- **Remote access** is opt-in and:
  - refuses to listen on a network address without a password (≥ 8 characters);
  - uses constant-time password checks and locks an IP out after 5 failures (exponential back-off);
  - uses 256-bit random session cookies (`HttpOnly`, `SameSite=Strict`, `Secure` with HTTPS), requires JSON for API calls (CSRF), sends `X-Frame-Options: DENY`, strict CSP and blocks path traversal;
  - can serve HTTPS directly; for internet access use a VPN or HTTPS reverse proxy.
- Secrets in `config.json` (`api_hash`, session, encryption key, remote password) are encrypted with the OS keychain, or AES-256-GCM with a `0600` key file on the server.
- Optional **file encryption** means even Telegram cannot read your files. **If you forget the encryption password nobody can recover the files.**

---

## 🔑 Telegram app key (api_id / api_hash)

Ultimate Drive talks to the official Telegram API (MTProto via [GramJS](https://github.com/gram-js/gramjs)).
Every application using that API must be registered at [my.telegram.org](https://my.telegram.org),
which gives an `api_id` (number) and `api_hash` (secret). Telegram’s terms require the hash to
stay secret, so **release builds ship without a key** and ask for yours on first run; it is stored
encrypted on that device only. Changing the key signs you out (a session belongs to its `api_id`).

If you build for yourself you can bake a key in: `node build/definir-chave.js <api_id> <api_hash>`
(writes `src/chave-api.dat`, which is git-ignored). Never use the keys of official Telegram apps.

---

## ❓ FAQ & troubleshooting

<details><summary><b>Is it free? Do I need Telegram Premium?</b></summary>
Yes, it is free, and no Premium is needed. Space comes from your own Telegram account.
</details>

<details><summary><b>Can I use it directly on my phone without a computer?</b></summary>
Phones cannot host a Telegram-backed file system in the background, so the phone connects to an
Ultimate Drive running on a computer or a small server (a Raspberry Pi or a free VPS is enough).
The phone then gets the full web app and/or WebDAV access.
</details>

<details><summary><b>Do I have to reinstall for every new version?</b></summary>
No — from v1.1.0 on, the desktop app updates itself. When a release is published it downloads in
the background (checked against its SHA-256), the banner says <i>Version X is ready</i>, and
<b>Restart now</b> installs it and brings the drive back. If you ignore it, it installs when you
quit. Exception: a copy run from a mounted DMG, from the <code>.tar.gz</code>, or from source shows a
download link instead. Updating <b>to</b> v1.1.0 from v1.0.x still needs one last manual install.
</details>

<details><summary><b>Uploads from my iPhone failed — what changed?</b></summary>
Fixed in v1.1.0. The stand-alone web app (GitHub Pages / phone packages) sent uploads to a
place that did not exist and read the whole file into memory, so uploads failed and big videos
crashed Safari. Uploads now stream in 512 KB pieces with automatic retries, keep the screen
awake, and never overwrite another photo called <code>image.jpg</code>. Keep Safari open on the
page until the upload tray says it is done: iOS pauses pages that are in the background.
</details>

<details><summary><b>If I uninstall, do I lose my files?</b></summary>
No. Everything stays in your Telegram. Install again, sign in with the same account, and the drive
(index included) comes back.
</details>

<details><summary><b>Windows: files over 50 MB fail</b></summary>
WinFsp is missing. Click <i>Install WinFsp</i> on the Drive tab (or reinstall with the setup).
</details>

<details><summary><b>Linux: “FUSE is not available” / mount fails</b></summary>
<code>sudo apt install fuse3</code> (or your distro’s package). If you run inside a container, it needs
<code>/dev/fuse</code> and <code>SYS_ADMIN</code>. The web app and WebDAV work without FUSE.
</details>

<details><summary><b>macOS: the volume does not appear</b></summary>
Allow the app in <i>System Settings → Privacy &amp; Security</i> if prompted. Without macFUSE the NFS
mode is used; check the Log tab for rclone messages. Unmount stuck mounts with
<code>umount ~/UltimateDrive</code>.
</details>

<details><summary><b>Phone cannot reach the web app</b></summary>
Same Wi-Fi? Listening on <i>All networks</i>? Firewall allows ports 8090/8091? (Windows asks the
first time — allow on private networks.) For use outside the home, use Tailscale.
</details>

<details><summary><b>Copying is slower than my internet speed suggests</b></summary>
In <i>Direct upload</i> mode the copy dialog shows the real Telegram upload speed. Switch to
<i>With cache</i> for instant copies that upload in the background.
</details>

<details><summary><b>What is it bad at?</b></summary>
Files that change constantly (databases, game installs, VM disks). Use it to store and read:
photos, videos, documents, installers, courses, backups.
</details>

---

## 🛠 Build from source

Requirements: **Node.js 20+**, git. Desktop packaging for a platform must run on that platform
(the GitHub workflow does all three).

```bash
git clone https://github.com/gyuv/Ultimate-Drive.git
cd Ultimate-Drive
npm install
npm run fetch:rclone          # downloads rclone (+ WinFsp on Windows) into vendor/
npm start                     # desktop app in development mode
npm run server -- --password devpassword   # headless server + web app on :8090
npm test                      # unit + integration tests (real FUSE mount test on Linux if available)
```

| Command | Output |
|---|---|
| `npm run dist:win` | `dist/*-windows-x64-setup.exe`, `*-portable.exe` |
| `npm run dist:mac` | `dist/*-macos-{x64,arm64}.dmg` / `.zip` |
| `npm run dist:linux` | `dist/*.AppImage`, `*.deb`, `*.tar.gz` |
| `npm run dist:server` | `release/UltimateDrive-server-<ver>.tar.gz` / `.zip` |
| `docker build -t ultimate-drive .` | server image |
| `node build/check-wiring.js` | static check that every UI element/action is wired on desktop and web |

### Releasing
Push a tag and GitHub Actions does the rest — tests on Windows/macOS/Linux, desktop builds for all
three, server packages, multi-arch Docker image on GHCR, checksums and the GitHub Release:
```bash
npm version 1.0.1 --no-git-tag-version && git commit -am "Release 1.0.1"
git tag v1.0.1 && git push origin v1.0.1
```
Release notes are taken from `docs/releases/<tag>.md` when present.

### Project layout
```
main.js               Electron main process (window, tray, IPC → src/api.js)
preload.js            safe bridge for the desktop UI
server.js             headless server (web app + WebDAV, no Electron)
renderer/             UI shared by desktop and web: index.html, app.js, files.js,
                      web-api.js (HTTP bridge), login.html, manifest.webmanifest, sw.js
src/engine.js         ties Telegram + index + local server + mount together
src/telegram.js       MTProto client: upload/download in parts, channels, encryption
src/webdav.js         local WebDAV server over the index
src/index-store.js    folder/file tree ↔ Telegram messages
src/mount.js          rclone mount: WinFsp (Windows), FUSE/NFS (macOS), FUSE (Linux)
src/web-gateway.js    remote access: web app, file API, LAN WebDAV, auth
src/api.js            one action table used by desktop IPC and the web app
src/config-store.js   config with keychain-encrypted secrets
src/sync.js, pastas.js, cifra.js, previas.js, miniaturas.js, atualizacao.js
build/                packaging helpers (fetch-rclone, pack-server, checks)
deploy/               systemd unit
```

---

## 📜 Credits & license

Ultimate Drive is a cross-platform evolution of
[**Tele2Drive**](https://github.com/dimzfrantic/Tele2Drive) by **dimzfrantic**, itself an English
fork of [**Xerife TeleDisco**](https://github.com/XerifeTech-code/xerife-teledisco) — **Created by**
**Xerife Tech** — all credit for the original program goes to them. It is free and distributed
under the same terms ([LICENSE](LICENSE); the Portuguese [LICENCA.txt](LICENCA.txt) is
authoritative): free to use and share, **may not be sold**, and modified versions must not be
presented as the original.

Third-party components: [rclone](https://rclone.org) (MIT), [WinFsp](https://winfsp.dev) (GPLv3 with
FLOSS exception), [GramJS](https://github.com/gram-js/gramjs) (MIT), [Electron](https://electronjs.org) (MIT).
Not affiliated with Telegram. Provided “as is”, without warranty — keep copies of anything irreplaceable.
