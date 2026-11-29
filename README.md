<div align="center">
  <img src="public/icon.svg" width="96" height="96" alt="Unkernel Linux icon">
  <h1>Unkernel Linux</h1>
  <p><strong>A real Linux kernel, running in your browser.</strong></p>
  <p>A pure-web GoDesk extension that boots a WebAssembly Linux kernel inside the plugin window — no host backend, no host API, no server-side process.</p>
  <p>
    <a href="https://github.com/EziosWJ/ext-unkernel/releases"><img src="https://img.shields.io/badge/release-v0.1-blue" alt="Latest release"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License"></a>
    <a href="manifest.json"><img src="https://img.shields.io/badge/Extension_Host-%3E%3D0.1.0-green" alt="Extension Host 0.1.0 or newer"></a>
    <a href="https://www.webassembly.org/"><img src="https://img.shields.io/badge/runtime-WebAssembly-654FF0?logo=webassembly&logoColor=white" alt="WebAssembly"></a>
  </p>
  <p>English · <a href="README.zh-CN.md">简体中文</a></p>
</div>

![Unkernel Linux idle launcher](docs/screenshots/overview.png)

Unkernel Linux runs a Linux guest entirely in the browser: the kernel compiled to WebAssembly, a BusyBox initramfs, an Alpine (or custom) root filesystem, PTY terminals, file and port panels, and an IndexedDB-backed `/data` disk. Nothing is executed on the managed host, and the plugin ships no Go or Lua backend.

> **Status — v0.1.0.** The V1 baseline and V1.1 refinements are implemented: on-demand distro images, multi-tab terminals with search and clipboard, file management with inline text editing, port preview, persistent disk backup/restore, Wisp networking and HTTP fetch routes, a redesigned workbench, and Chinese/English UI. Type checking and 269 unit tests pass; the package builds and passes `ext validate`. Browser-side manual verification of the latest workbench redesign is still pending.

## Features

- **Browser-only Linux VM** — Boots a Linux 7.x `aarch64` guest on a single-core Web Worker (`cpus: 1`) through the official `unkernel/web` SDK. No Go/Lua backend, no host API calls, no `SharedArrayBuffer`, and no COOP/COEP requirements on the host.
- **On-demand distro images** — Built-in Alpine 3.24 (~4 MiB) and a BusyBox base shell that needs no extra image download, fetched only when you press Boot and streamed with HTTP `Range` requests. Custom `.erofs`/`.ext4` images can be added by URL, probed for CORS + `206 Partial Content`, or imported from a `distros.json` mirror index. Nothing large is downloaded while the page is idle.
- **Lifecycle and boot feedback** — An interactive idle launcher with a local JSPI preflight, five boot stages (worker, download, compile, memory, boot), host log streaming, and a cancellable boot. Running instances expose Sync, a graceful poweroff, restart, and force stop.
- **Multi-tab terminal** — Up to eight `@wterm/dom` PTY shells, automatic resize, in-terminal search (`Ctrl+Shift+F`), copy/paste with an HTTP fallback and OSC 52, `Alt+T` / `Alt+W` / `Alt+1..9` tab shortcuts, and an optional WebGL2 renderer that falls back to DOM. Drag files onto the terminal to stream them into `~/Downloads`.
- **Files side panel** — Browse guest directories with breadcrumbs and a path bar, toggle dotfiles, create folders, rename, delete with confirmation, download one file or a multi-selection as `.tar.gz`, upload into the current directory, and edit small text files in place. Transfers show byte progress and can be cancelled.
- **Ports side panel** — Send HTTP requests to a guest service on `127.0.0.1:<port>` through `vm.connect(port)` and `fetchOver()`, inspect status, headers, and body, and preview HTML in a sandboxed `iframe srcdoc`. No root service worker is registered.
- **Persistent `/data` disk** — A writable ext4 data disk stored in IndexedDB, with a one-tab-at-a-time Web Lock (BroadcastChannel fallback on plain HTTP), a visible snapshot fallback when another tab owns it, storage quota and persistence controls, explicit Sync, and full disk export/import/reset as `.kwsparse.gz`.
- **Networking, off by default** — The guest has no network unless configured. A Wisp URL enables TCP with a real handshake probe; HTTP fetch routes map guest hostnames to base URLs and work with or without Wisp. Both are applied at the next boot.
- **Workbench layout and localization** — A 40 px top bar, 48 px activity rail, 260–560 px resizable side panels (overlay drawer below 760 px), a 26 px interactive status bar with memory and live network counters, and a five-category settings dialog. Full `zh-CN` / `en` interface.

![Unkernel Linux running Alpine with the files panel](docs/screenshots/workspace.png)

## Requirements

- **GoDesk** with Extension Host `>= 0.1.0`, or a standalone Extension Host / static web server.
- A browser with **WebAssembly JSPI**: Chrome / Edge 137+, Firefox 153+, Safari 27+ on macOS, or any browser on iOS/iPadOS 27. Without JSPI the preflight explains what is missing and downloads nothing.
- **HTTPS or `localhost`** is recommended so Web Locks and persistent storage behave normally. Plain `http://` pages still work, but the disk lock falls back to a `BroadcastChannel` probe.
- For the bundled images, an HTTP server that supports **Range requests**. `ext dev` does; a plain `python3 -m http.server` does not, so it can render the idle screen but cannot boot the image.
- Nothing is required on the managed host: no shell commands, Docker, Node.js, or writable host paths. Node.js and pnpm are needed only to build the plugin.

## Installation

Build the extension archive from a checkout:

```sh
git clone https://github.com/EziosWJ/ext-unkernel.git
cd ext-unkernel
pnpm install
pnpm run fetch-assets   # download and verify the pinned kernel + Alpine image
pnpm typecheck
pnpm test
pnpm build              # build the static frontend into web/
pnpm run validate       # ext pkg + ext validate dist/de.jianwang.unkernel-0.1.0.zip
```

`pnpm run validate` writes `dist/de.jianwang.unkernel-0.1.0.zip`. The archive contains only runtime files — `manifest.json`, `web/`, and the pinned kernel/distro assets — while `docs/`, `src/`, and the README are excluded.

Install it in one of two ways:

- **GoDesk** — open the Extensions page, install the ZIP, then launch **Unkernel Linux**.
- **Standalone Extension Host** — run `ext dev` in the repository for a hot-reloading development instance, or serve the built `web/` directory with any Range-capable static server.

## Configuration

All settings live in this browser's `localStorage` under `ext-unkernel:v1:preferences`. There is no host configuration schema and no server-side state, so the plugin behaves identically in GoDesk, the standalone host, and a static preview.

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `selectedDistroId` | string | `"alpine"` | Selected image: `"alpine"`, `"none"` for the BusyBox base shell, or a custom distro id. |
| `customDistros` | array | `[]` | Remote images as `{ id, name, url, description? }`. |
| `memoryMiB` | number \| `null` | `null` | Kernel memory in MiB; `null` sizes it automatically to the browser. Minimum 64 MiB. |
| `persistData` | boolean | `true` | Attach the IndexedDB-backed `/data` disk; `false` uses a memory snapshot. |
| `wispUrl` | string | `""` | Wisp server (`ws://`, `wss://`, or a same-origin path such as `/wisp/`). Empty keeps the guest offline. |
| `fetchRoutes` | array | `[]` | HTTP routes as `{ id, host, targetUrl }`; forwards plain HTTP from the guest through the browser. |
| `terminalFontSize` | number | `13` | Terminal font size, 10–24 px. |
| `terminalRenderer` | `"dom"` \| `"webgl"` | `"dom"` | `@wterm/dom` renderer; WebGL2 falls back to DOM when unavailable. |
| `language` | `"auto"` \| `"zh-CN"` \| `"en"` | `"auto"` | Interface language; `auto` follows the browser. |

Memory, disk mode, networking, and custom images apply at the **next boot**. The running guest keeps the options it started with.

## Usage

- **Idle** — Pick a distro card or add a remote image, check the JSPI preflight, then boot. Advanced settings are one click away.
- **Running** — Use the activity rail for Files, Ports, and Storage. The top bar exposes Sync and a Power menu; terminal tabs live above the workspace.
- **Status bar** — Click the mode, memory, network, or disk segment to jump to the matching settings category or the storage panel. The language segment toggles Chinese and English.
- **Settings** — Five categories: General & Terminal, Distro Images, Network & Routes, Diagnostics, About. Everything saves immediately.

## Architecture

The plugin is a React + TypeScript front end with a single runtime boundary to the `unkernel/web` SDK. There is no backend process.

| Layer | Path | Responsibility |
| --- | --- | --- |
| Workbench shell | `src/App.tsx` | Kernel snapshot state, three-tier layout, side panels, terminal tabs, power and sync actions |
| UI components | `src/components/` | Top bar, idle launcher, activity rail, side panel, file browser, port preview, storage, settings, terminal |
| Kernel controller | `src/runtime/kernelController.ts` | `createKernel({ worker: true, cpus: 1, ... })`, boot stages, PTY shells, stats, sync and stop |
| Distro registry | `src/runtime/distros.ts` | Built-in images, custom entries, Range/CORS probe, `distros.json` index import |
| Guest files | `src/runtime/files.ts` | POSIX/BusyBox scripts, streaming upload/download, mkdir/rename/delete, text read/write, abort |
| Data disk | `src/runtime/storage.ts` | IndexedDB disk, Web Locks/BroadcastChannel lock, export, import, reset, persistence |
| Networking | `src/runtime/network.ts` | Wisp URL validation and handshake probe, `fetchRoutes` to `NetSpec` |
| Port preview | `src/runtime/portPreview.ts` | Guest HTTP through `vm.connect` + `fetchOver`, header/body parsing, 2 MiB cap |
| Preferences | `src/runtime/preferences.ts` | `localStorage` schema, defaults, sanitization |
| Preflight | `src/runtime/preflight.ts` | `checkSupport()`, secure context, cross-origin isolation, IndexedDB, SMP blocker |
| Localization | `src/i18n/` | Message catalogs and language resolution for `zh-CN` / `en` |
| Build assets | `scripts/fetch-assets.mjs` | Pinned upstream tag, SHA-256 verification, license extraction |

The controller passes the selected image, memory, disk, and network options to `createKernel()`. The SDK runs the guest in a Web Worker; the page owns only the terminal, panels, and browser persistence. `DisplaySlot` plus the `DisplayAdapter` interface remain a V2 mount point for a framebuffer canvas, `evdev`, audio, GL/Vulkan, and multi-core SMP when the host is cross-origin isolated.

## Limitations and security

- **Single-core by design.** GoDesk embeds plugins in a same-origin iframe without COOP/COEP, so the page is not cross-origin isolated and `SharedArrayBuffer` is unavailable. The guest always boots with `cpus: 1`.
- **Browser-local lifecycle.** Closing the window terminates the VM. Persisted changes reach IndexedDB only after a guest sync or a clean poweroff; the UI warns while an instance is running. The browser may still evict storage under pressure, so grant persistent storage when offered.
- **One tab at a time.** A Web Lock protects the data disk. If another tab owns it, this instance falls back to a memory-only snapshot and shows a banner.
- **No host filesystem bridge.** Files move in and out through browser upload/download only; the managed host's directories are never mounted.
- **Networking is opt-in.** With Wisp, the proxy can see outbound destinations and unencrypted HTTP payloads (HTTPS stays end-to-end encrypted). The official `wisp.unkernel.dev` endpoint accepts only its own whitelisted origins, so use a self-hosted or explicitly permitted Wisp server. `fetchRoutes` are plain HTTP and depend on the target's CORS policy.
- **Remote images must stream.** Image hosts have to answer `Range: bytes=0-63` with `206 Partial Content`, allow this page's origin, and expose `Content-Range`. A `200` response means the image cannot be booted.
- **Bounded resources.** Port preview responses are capped at 2 MiB, the inline text editor at 512 KiB (binary/NUL content is refused), and terminals at eight shells. No root `/vm-sw.js` service worker is registered.
- **Third-party licensing.** The plugin code is MIT. The bundled kernel and BusyBox are GPL-2.0, and Alpine packages keep their own licenses; notices ship in `web/licenses/` and `web/THIRD-PARTY.md`.

## Development and verification

```sh
pnpm install
pnpm run fetch-assets   # pinned unkernel.wasm.gz + alpine.erofs, SHA-256 checked
pnpm typecheck
pnpm test               # Vitest, 269 tests in 9 files
pnpm build
pnpm run validate       # ext pkg + ext validate
pnpm run pack           # ext pkg only
```

`scripts/fetch-assets.mjs` pins the upstream release tag, file names, and SHA-256 hashes, and writes the upstream `LICENSE`, `LICENSE-MIT`, and `THIRD-PARTY.md` into `public/`. Large binaries are intentionally not committed to Git.

Verification is unit-level plus a manual browser checklist; the repository deliberately does not ship a Playwright E2E suite. The manual checklist covers same-tab restart persistence, cross-tab disk locking, clipboard fallbacks, terminal search and shortcuts, file transfer cancellation, text editing limits, Wisp handshake, fetch routes, and port preview.

## Documentation

- [Product and technical specification](docs/specs/ext-unkernel.md) — scope, state machine, subsystem contracts, packaging, acceptance criteria.
- [Feasibility assessment](docs/feasibility-assessment.md) — SDK-vs-fork route comparison, JSPI/Worker/Range/storage compatibility matrix, risks.
- [UI redesign plan](docs/ui-redesign-plan.md) — workbench layout, responsive breakpoints, panel and settings structure.
- [Glossary](GLOSSARY.md) — host, browser sandbox, distro source, data disk, transfer modes.
- [Architecture decision records](docs/adr/) — SDK shell, hybrid asset delivery, single-core Worker, browser-local persistence.
- [Third-party notices](public/THIRD-PARTY.md) — bundled licenses.

## License

[MIT](LICENSE) © 2026 Jian Wang. Bundled third-party components are covered by their own licenses; see [public/THIRD-PARTY.md](public/THIRD-PARTY.md).
