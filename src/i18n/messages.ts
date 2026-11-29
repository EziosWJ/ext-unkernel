// Every user-visible string of the plugin, in English and Simplified Chinese.
// `en` is the source of truth: MessageKey is derived from it, and zhCN is
// checked against that key set at compile time. Values may use {name}
// placeholders (see translate()).

export const en = {
  // --- shared ---------------------------------------------------------------
  "common.close": "Close",
  "common.cancel": "Cancel",
  "common.closeDialog": "Close dialog",
  "common.dismissNotice": "Dismiss notice",
  "common.dismissMessage": "Dismiss message",
  "common.actions": "Actions",
  "common.name": "Name",
  "common.size": "Size",
  "common.modified": "Modified",
  "common.auto": "Auto",
  "common.yes": "Yes",
  "common.no": "No",
  "common.available": "available",
  "common.missing": "missing",
  "common.unavailable": "Unavailable",
  "common.reading": "Reading…",

  // --- status badges --------------------------------------------------------
  "status.idle": "Idle",
  "status.preflight": "Checking",
  "status.booting": "Booting",
  "status.running": "Running",
  "status.stopping": "Stopping",
  "status.stopped": "Stopped",
  "status.error": "Error",
  "status.unsupported": "Unsupported",

  // --- app shell ------------------------------------------------------------
  "app.snapshotModeTitle": "Snapshot mode.",
  "app.snapshotModeBody":
    "Writes to /data stay in memory and are lost when this instance stops. Close the other tab that holds the disk lock, then start again to persist.",
  "app.temporaryModeBody":
    "Temporary mode: no /data disk is attached, so anything written inside the guest disappears when it stops.",
  "app.memoryAllocated": "{mib} MiB allocated",
  "app.memoryRequested": "{mib} MiB requested",
  "app.diskSnapshot": "Snapshot (memory only)",
  "app.diskPersistent": "Persistent",
  "app.diskAttached": "Attached",
  "app.diskDisabled": "Disabled",
  "app.statusbarMode": "Mode",
  "app.statusbarModeTitle":
    "The kernel runs in one Web Worker; messages cross via postMessage.",
  "app.statusbarModeValue": "Single-core Web Worker",
  "app.statusbarMemory": "Memory",
  "app.statusbarNetwork": "Network",
  "app.statusbarDisk": "Disk",
  "app.statusbarOffline": "Offline",
  "app.wispValue": "Wisp · {host}",
  "app.statusHintUnsupported": "Unsupported browser — no VM can start here.",
  "app.statusHintError": "Boot failed — see the error card above.",
  "app.statusHintPreflight": "Preflight only — nothing is running yet.",
  "app.statusHintClosing":
    "Closing this window terminates the running browser VM; Sync or Poweroff first.",
  "app.statusHintIdle": "Idle — nothing is running.",
  "app.toastBootFailed": "Boot failed: {detail}",
  "app.toastPoweroffStuck": "The guest did not power off; use Force stop if it is stuck.",
  "app.toastSyncOk": "Guest file systems flushed to persistent storage.",
  "app.toastSyncNoConfirm": "The guest did not confirm a flush.",
  "app.toastSyncFailed": "Sync failed: {detail}",
  "app.toastRestartFailed": "Restart failed: {detail}",

  // --- top bar --------------------------------------------------------------
  "topbar.brandTitle": "Unkernel Linux — in-browser Linux VM",
  "topbar.distro": "Distro",
  "topbar.distroLockedTitle": "Stop the instance before changing the distro.",
  "topbar.distroChooseTitle": "Choose the image the next boot loads.",
  "topbar.distroAria": "Linux distro",
  "topbar.remoteSuffix": " (remote)",
  "topbar.lifecycleGroup": "Kernel lifecycle",
  "topbar.cancel": "Cancel",
  "topbar.cancelTitle": "Abort this boot; nothing keeps running.",
  "topbar.stopping": "Stopping…",
  "topbar.stoppingTitle": "Waiting for the guest to exit.",
  "topbar.restart": "Restart",
  "topbar.restartRunningTitle": "Power off cleanly, then boot the selected distro again.",
  "topbar.restartStoppedTitle": "Boot the selected distro again.",
  "topbar.retryBoot": "Retry boot",
  "topbar.retryBootTitle":
    "Check browser support again (nothing is downloaded before the check passes).",
  "topbar.boot": "Boot Linux",
  "topbar.bootTitle": "Download the kernel and distro on demand, then boot Linux.",
  "topbar.safePoweroff": "Safe poweroff",
  "topbar.safePoweroffTitleRunning":
    "Run the guest's poweroff and wait up to 8 s for a clean exit.",
  "topbar.safePoweroffTitleIdle": "Available while the guest is running.",
  "topbar.forceStop": "Force stop",
  "topbar.forceStopTitle": "Last-resort stop: one short sync, then terminate the worker.",
  "topbar.sync": "Sync",
  "topbar.syncing": "Syncing…",
  "topbar.syncTitleRunning": "Ask the guest to flush its file systems and persistent disks.",
  "topbar.syncTitleIdle": "Available while the guest is running.",
  "topbar.workspaceGroup": "Workspace actions",
  "topbar.newShell": "+ New shell",
  "topbar.newShellTitleIdle": "Start the Linux VM before opening a shell.",
  "topbar.newShellTitleLimit": "At most {max} shells can be open at once; close one first.",
  "topbar.newShellTitle": "Open a new PTY shell tab.",
  "topbar.files": "Files",
  "topbar.filesTitleRunning": "Browse the guest's directories, download and upload files.",
  "topbar.filesTitleIdle": "Start the Linux VM before browsing its files.",
  "topbar.storage": "Storage",
  "topbar.storageTitle": "Inspect local storage, sync, export, import or reset the data disk.",
  "topbar.settings": "Settings",
  "topbar.settingsTitle":
    "Image URLs, memory, Wisp networking, terminal font and diagnostics.",

  // --- boot splash ----------------------------------------------------------
  "boot.step.worker": "Worker",
  "boot.step.download": "Download",
  "boot.step.compile": "Compile",
  "boot.step.memory": "Memory",
  "boot.step.boot": "Boot",
  "boot.image.initramfsOnly": "Initramfs only (no distro image)",
  "boot.image.bundled": "Bundled · {url}",
  "boot.memory.auto": "Auto (sized to the browser)",
  "boot.memory.mib": "{mib} MiB",
  "boot.data.persistent": "Persistent /data · IndexedDB, one tab at a time",
  "boot.data.temporary": "Temporary session · no /data disk",
  "boot.network.wisp": "Wisp proxy · {host}",
  "boot.network.offline": "Offline · no eth0 in the guest",
  "boot.exit.lastRun": "Last run ended: {kind} (code {code}){reason}",
  "boot.unsupported.eyebrow": "Preflight failed",
  "boot.unsupported.title": "This browser cannot boot the kernel",
  "boot.unsupported.subtitle":
    "Nothing was downloaded: the support check stopped before the kernel bundle or the distro image was requested. Unkernel needs WebAssembly plus JSPI (JavaScript Promise Integration) to run a Linux kernel on the page's main thread stack.",
  "boot.check.wasm.detail": "Core WebAssembly support.",
  "boot.check.bigint.detail": "64-bit integer literals used by the kernel.",
  "boot.check.jspi.detail":
    "WebAssembly.Suspending / WebAssembly.promising stack switching.",
  "boot.guide.title": "Use a browser with JSPI",
  "boot.guide.chrome": "version 137 or newer (desktop and Android)",
  "boot.guide.firefox": "version 153 or newer",
  "boot.guide.safari": "version 27 or newer (macOS and iOS)",
  "boot.checkAgain": "Check again",
  "boot.openSettings": "Open settings",
  "boot.unsupported.note":
    "In an embedded GoDesk window, update the browser that hosts GoDesk; the plugin cannot add the missing WebAssembly feature.",
  "boot.progress.eyebrowPreflight": "Checking this browser",
  "boot.progress.eyebrowBooting": "Booting Linux",
  "boot.progress.titlePreflight": "Environment preflight",
  "boot.progress.titleStarting": "Starting {distro}",
  "boot.progress.stagesAria": "Boot stages",
  "boot.progress.aria": "Boot progress",
  "boot.progress.waitingForOutput": "Waiting for host output…",
  "boot.progress.working": "Working…",
  "boot.progress.hostLog": "Host log",
  "boot.progress.cancel": "Cancel boot",
  "boot.progress.cancelNote":
    "Cancelling aborts the download or the boot; the worker is thrown away.",
  "boot.stopping.eyebrow": "Shutting down",
  "boot.stopping.title": "Powering off the guest",
  "boot.stopping.detail":
    "{detail} Waiting up to 8 seconds for the guest to exit cleanly.",
  "boot.forceStop": "Force stop",
  "boot.stopping.note":
    "Force stop tries one short disk sync, then terminates the worker; unsaved guest changes may be lost.",
  "boot.error.eyebrow": "Boot failed",
  "boot.error.title": "The Linux VM did not start",
  "boot.error.problems": "Problems",
  "boot.error.retry": "Retry boot",
  "boot.error.note":
    "Retrying boots a fresh instance. If it repeats, check the network, the selected image URL, or give the kernel more memory in Settings.",
  "boot.error.hostLogLinesOne": "Host log (1 line)",
  "boot.error.hostLogLinesMany": "Host log ({count} lines)",
  "boot.welcome.eyebrow": "Browser Linux · WebAssembly",
  "boot.welcome.title": "A real Linux VM, in this tab",
  "boot.welcome.subtitle":
    "A Linux kernel and userland run inside a single-core Web Worker beside this page, with no host backend and no container on the GoDesk server. Nothing is downloaded until you press Boot.",
  "boot.tag.builtin": "built-in",
  "boot.tag.remote": "remote image",
  "boot.tag.rangeTitle": "Loaded on demand with HTTP Range requests",
  "boot.tag.range": "range-loaded",
  "boot.tag.noExtra": "0 MiB extra",
  "boot.meta.image": "Image",
  "boot.meta.memory": "Memory",
  "boot.meta.dataDisk": "Data disk",
  "boot.meta.network": "Network",
  "boot.welcome.boot": "Boot Linux",
  "boot.welcome.settings": "Settings",
  "boot.welcome.note":
    "Single-core Web Worker; window closing terminates the VM. Persisted changes live in the browser's IndexedDB — press Sync or power off cleanly before closing.",

  // --- distro descriptions --------------------------------------------------
  "distro.alpine.description": "Built-in Alpine 3.24 aarch64 (~4 MiB, Range-loaded)",
  "distro.none.description": "Built-in initramfs shell, zero extra download",

  // --- settings dialog ------------------------------------------------------
  "settings.title": "Settings & diagnostics",
  "settings.subtitle":
    "Everything here is stored in this browser tab's localStorage — no host API, no backend.",
  "settings.footNote": "Changes save immediately.",
  "settings.language.title": "Interface language",
  "settings.language.label": "Language",
  "settings.language.auto": "Follow browser language",
  "settings.language.zh": "简体中文",
  "settings.language.en": "English",
  "settings.language.hint":
    "Applied immediately and stored in this browser. Follow browser language uses Simplified Chinese when any browser language starts with zh, English otherwise.",
  "settings.distros.title": "Remote Distro Images",
  "settings.distros.hint":
    "Custom .erofs/.ext4 images are read on demand with HTTP Range requests; they are never copied into the plugin bundle. Test a URL before booting it.",
  "settings.distros.empty": "No custom images yet. Add one below.",
  "settings.distros.caption": "Custom remote distro images",
  "settings.distros.nameCol": "Name",
  "settings.distros.urlCol": "Image URL",
  "settings.distros.actionsCol": "Actions",
  "settings.distros.test": "Test Range & CORS",
  "settings.distros.testing": "Testing…",
  "settings.distros.testTitle":
    "Send one 64-byte Range request and check 206 + Content-Range",
  "settings.distros.testAria": "Test Range & CORS for {name}",
  "settings.distros.delete": "Delete",
  "settings.distros.deleteAria": "Delete {name}",
  "settings.distros.formName": "Name",
  "settings.distros.namePlaceholder": "Debian 13 (remote)",
  "settings.distros.formUrl": "Image URL",
  "settings.distros.description": "Description (optional)",
  "settings.distros.descriptionPlaceholder": "CORS + Range enabled",
  "settings.distros.add": "Add image",
  "settings.distros.required": "A display name and an image URL are required.",
  "settings.distros.badUrl":
    "That image URL cannot be resolved; use an absolute https:// URL or a ./relative path.",
  "settings.distros.added":
    'Added "{name}". Pick it in the Distro menu of the top bar.',
  "settings.distros.removed": 'Removed "{name}".',
  "settings.distros.probeSending": "Sending Range: bytes=0-63 and checking the response…",
  "settings.distros.probeFailed": "The probe failed: {detail}",
  "settings.distros.probeVerified":
    "Verified {size} ({bytes} bytes) total: HTTP 206 with a readable Content-Range.",
  "settings.distros.corsSummary": "CORS & HTTP Range requirements (Nginx / Caddy)",
  "settings.distros.corsP1":
    "The image host must answer Range: bytes=0-63 with 206 Partial Content, allow this page's origin, and expose the response headers JavaScript may read:",
  "settings.distros.corsP2":
    "An answer of HTTP 200 means Range is ignored (an image cannot be streamed). A 206 without a readable Content-Range means the header is missing from Access-Control-Expose-Headers.",
  "settings.runtime.title": "Runtime & Terminal",
  "settings.runtime.autoMemory": "Auto memory",
  "settings.runtime.memoryLabel": "Memory (MiB)",
  "settings.runtime.memoryPlaceholder": "auto",
  "settings.runtime.memoryHint":
    "Auto sizes the kernel to this browser{suggestion}. A manual value is at least {min} MiB.",
  "settings.runtime.memorySuggestion": " ({mib} MiB here: {why})",
  "settings.runtime.memoryAffected":
    "Applies to the next boot; the current guest keeps its memory.",
  "settings.runtime.persistLabel": "Persist /data in IndexedDB",
  "settings.runtime.persistTitleLocked": "Stop the VM before changing the /data disk.",
  "settings.runtime.persistTitle":
    "Attach the IndexedDB-backed /data disk at the next boot.",
  "settings.runtime.persistHintLocked":
    "Mounts the writable ext4 data disk at /data. One tab at a time may own it; another open plugin tab makes this instance fall back to a memory snapshot. Stop the VM first: the running guest keeps the disk it booted with, so this change applies only after a stop.",
  "settings.runtime.persistHint":
    "Mounts the writable ext4 data disk at /data. One tab at a time may own it; another open plugin tab makes this instance fall back to a memory snapshot. The choice is applied at the next boot.",
  "settings.runtime.font": "Terminal font size",
  "settings.runtime.renderer": "Terminal renderer",
  "settings.runtime.rendererDom": "DOM (default)",
  "settings.runtime.rendererWebgl": "WebGL2 (GPU, auto-fallback to DOM)",
  "settings.runtime.rendererHint": "Applies to new shells and to the console on the next boot.",
  "settings.wisp.title": "Wisp Network Proxy (Reserved)",
  "settings.wisp.label": "Wisp URL",
  "settings.wisp.placeholder": "wss://proxy.example/wisp — blank keeps the guest offline",
  "settings.wisp.valid": "Valid: the guest connects through {url}.",
  "settings.wisp.blank": "Blank: offline. The guest gets no eth0 at all.",
  "settings.wisp.privacyTitle": "Privacy:",
  "settings.wisp.privacy":
    "a Wisp proxy can see the guest's outbound TCP destinations and any unencrypted HTTP payload. HTTPS inside the proxy stays end-to-end encrypted, but the proxy still learns which hosts are contacted.",
  "settings.wisp.whitelistTitle": "Official origin whitelist:",
  "settings.wisp.whitelist":
    "the official wisp.unkernel.dev endpoint only accepts its own whitelisted official origins, not this plugin. Use a self-hosted or explicitly permitted Wisp server.",
  "settings.diag.title": "Environment Diagnostics",
  "settings.diag.recheck": "Re-check",
  "settings.diag.checking": "Checking…",
  "settings.diag.error":
    "Could not run the checks: {detail}. Nothing was downloaded; Boot will retry the preflight.",
  "settings.diag.loading":
    "Checking WebAssembly, BigInt, JSPI and the browser storage APIs…",
  "settings.diag.none": "No diagnostics yet. Use Re-check.",
  "settings.diag.cpuCount":
    "{count} logical CPU(s) reported by the browser; the guest still boots with cpus: 1.",
  "settings.diag.cpuUnknown": "The browser did not report a CPU count.",
  "settings.diag.wasmDetail": "The kernel itself runs as a WebAssembly module.",
  "settings.diag.bigintDetail":
    "64-bit integer literals the kernel's JS glue relies on.",
  "settings.diag.jspiDetail":
    "WebAssembly.Suspending / WebAssembly.promising stack switching. Hard requirement: without it the kernel cannot boot (nothing is downloaded first).",
  "settings.diag.secureLabel": "Secure Context",
  "settings.diag.coiLabel": "Cross-Origin Isolated",
  "settings.diag.secureDetailYes":
    "HTTPS or localhost; Web Locks and persistent storage work normally.",
  "settings.diag.secureDetailNo":
    "A plain http:// page. Web Locks is unavailable, so the disk lock falls back to a BroadcastChannel probe; two tabs opened in the same instant may both win.",
  "settings.diag.coiDetailYes": "COOP/COEP are set: SharedArrayBuffer is available.",
  "settings.diag.coiDetailNo":
    "COOP/COEP are absent (the usual same-origin GoDesk iframe). SharedArrayBuffer stays unavailable; single-core mode does not need it.",
  "settings.diag.indexeddbDetailYes":
    "Stores the persistent /data disk (database kwdisk:kwdata-v1).",
  "settings.diag.indexeddbDetailNo":
    "No IndexedDB: the /data disk can only live in memory, and nothing persists after a stop.",
  "settings.diag.smpLabel": "SMP / multi-core",
  "settings.diag.smpValueBlocked": "single-core",
  "settings.diag.smpDetailBlocked":
    "{reason} The plugin boots with cpus: 1: SMP needs SharedArrayBuffer, and a same-origin iframe without COOP/COEP (how GoDesk embeds plugins) is not cross-origin isolated.",
  "settings.diag.smpDetailOk":
    "A worker kernel could start CPU threads here, but the plugin still boots with cpus: 1 for consistent behavior and a smaller footprint.",
  "settings.about.title": "About & Licenses",
  "settings.about.plugin": "Plugin",
  "settings.about.runtime": "Runtime",
  "settings.about.mode": "Mode",
  "settings.about.pluginDesc":
    "Unkernel Linux {version} · de.jianwang.unkernel (entry.web only)",
  "settings.about.runtimeDesc":
    "Unkernel SDK {sdk} via unkernel/web (MIT SDK; the WebAssembly kernel bundle carries Linux 7.x / BusyBox under GPL-2.0)",
  "settings.about.modeDesc":
    "Single-core Web Worker (cpus: 1), no host API, no backend, fully browser-local.",
  "settings.about.thirdParty": "Third-party software & licenses (THIRD-PARTY.md)",
  "settings.about.thirdPartyTitle":
    "Opens the third-party notices and license texts",

  // --- storage dialog -------------------------------------------------------
  "storage.title": "Data disk & storage",
  "storage.subtitle":
    "The writable /data disk lives in this browser's IndexedDB — no host storage is touched.",
  "storage.footNote": "Close other plugin tabs before import, reset or export.",
  "storage.msg.persistUnsupported":
    "This browser has no navigator.storage.persist(), so persistence cannot be requested here.",
  "storage.msg.persistGranted":
    "Persistent storage granted: the data disk is exempt from best-effort eviction.",
  "storage.msg.persistDeclined":
    "The browser declined persistent storage; the data disk may be evicted under storage pressure.",
  "storage.msg.storageReadFailed": "Could not read storage state: {detail}",
  "storage.msg.syncOk":
    "Guest file systems flushed: everything committed to /data reached persistent storage.",
  "storage.msg.syncNoConfirm":
    "The guest did not confirm a flush. Wait a moment and sync again before closing the window.",
  "storage.msg.syncFailed": "Sync failed: {detail}",
  "storage.msg.exported":
    "Exported {name} ({size}, {blocks} blocks). Keep it to restore the disk later.",
  "storage.msg.exportFailed": "Export failed: {detail}",
  "storage.msg.importStopped":
    "Stop the VM first: importing replaces the stored disk and needs it closed.",
  "storage.msg.imported": "Imported {name}: {size}, {blocks} blocks.",
  "storage.msg.importedPersist": "The next boot starts from this disk.",
  "storage.msg.importedTemporary":
    "Enable Persist /data in Settings before the next boot to actually use it.",
  "storage.msg.importFailed": "Import failed: {detail}",
  "storage.msg.resetStopped":
    "Stop the VM first: resetting the disk needs it closed.",
  "storage.msg.resetDone":
    "The stored data disk was reset. The next boot starts again from the bundled template.",
  "storage.msg.resetFailed": "Reset failed: {detail}",
  "storage.mode.snapshot.label": "Snapshot (memory only)",
  "storage.mode.snapshot.detail":
    "Writes to /data stay in this instance's memory and are lost when it stops. Another tab holds the one-tab disk lock, or the lock could not be acquired, so the shared IndexedDB disk was not opened for writing.",
  "storage.mode.persistent.label": "Persistent",
  "storage.mode.persistent.detail":
    "Writes to /data are saved in the browser's IndexedDB (database kwdisk:kwdata-v1) and survive reloads and restarts. Sync flushes the guest's file systems into it.",
  "storage.mode.attached.label": "Attached",
  "storage.mode.attached.detail":
    "A /data disk is attached, but its persistence mode is not reported yet.",
  "storage.mode.enabled.detail":
    "The IndexedDB /data disk is enabled. No instance is running, so the disk is closed and opens again at the next boot.",
  "storage.mode.disabled.label": "Disabled",
  "storage.mode.disabled.detail":
    "Temporary mode: no /data disk is attached, so anything written inside the guest disappears when it stops. Enable Persist /data in Settings before the next boot to keep changes.",
  "storage.persisted.reading": "Reading…",
  "storage.persisted.unavailable": "Unavailable",
  "storage.quota.title": "Browser storage",
  "storage.quota.refresh": "Refresh estimate",
  "storage.quota.reading": "Reading…",
  "storage.quota.usage": "Usage",
  "storage.quota.usageDetail": "origin-wide, including the data disk",
  "storage.quota.quota": "Quota",
  "storage.quota.quotaDetail": "browser allowance for this origin",
  "storage.quota.persisted": "Persisted",
  "storage.quota.persistedDetailReading": "reading the estimate…",
  "storage.quota.persistedDetailGranted": "exempt from best-effort eviction",
  "storage.quota.persistedDetailUnavailable": "navigator.storage is unavailable",
  "storage.quota.persistedDetailEvictable": "may be evicted under pressure",
  "storage.quota.request": "Request persistent storage",
  "storage.quota.requestAlready": "This origin is already persistent.",
  "storage.quota.requestUnsupported":
    "This browser does not expose navigator.storage.persist().",
  "storage.quota.requestTitle":
    "Ask the browser to keep this origin's data without eviction.",
  "storage.quota.hint":
    "Persistence is a hint to the browser, not a guarantee. In private windows IndexedDB can be disabled entirely, and the guest then runs without a writable /data disk.",
  "storage.disk.title": "Runtime disk mode",
  "storage.disk.meta": "disk {index} · {size} · {blocks} overlay blocks",
  "storage.disk.none": "no /data disk attached",
  "storage.disk.sync": "Manual sync",
  "storage.disk.syncing": "Syncing…",
  "storage.disk.syncTitleRunning": "Flush the guest's file systems and persistent disks.",
  "storage.disk.syncTitleIdle": "Available while the VM runs.",
  "storage.disk.syncNotRunning": "Sync is available while the VM runs.",
  "storage.backup.title": "Backup & restore",
  "storage.backup.hint":
    "A backup is a .kwsparse.gz sparse archive of the whole /data disk. While the VM runs, export syncs first and reads the disk through the worker; while it is stopped, export opens the stored disk directly in this page.",
  "storage.backup.export": "Export .kwsparse.gz",
  "storage.backup.exporting": "Exporting…",
  "storage.backup.exportTitleWait":
    "Wait until the instance is running or fully stopped.",
  "storage.backup.exportTitleRunning":
    "Sync, then export the running /data disk as .kwsparse.gz.",
  "storage.backup.exportTitleStopped":
    "Open the stored /data disk and export it as .kwsparse.gz.",
  "storage.backup.import": "Import .kwsparse.gz",
  "storage.backup.importTitle":
    "Choose a .kwsparse.gz to replace the stored disk.",
  "storage.backup.reset": "Reset data disk",
  "storage.backup.resetTitle": "Delete the stored /data disk after confirming.",
  "storage.backup.stopFirst": "Stop the VM first.",
  "storage.backup.replaceHint":
    "Import and reset replace the stored disk, so both require the VM to be stopped and ask for confirmation first.",
  "storage.backup.stoppedShuttingDown":
    "Stop the VM first — the guest is still shutting down.",
  "storage.backup.stoppedBooting": "Stop the VM first — a boot is in progress.",
  "storage.backup.stoppedRunning": "Stop the VM first — a running guest owns the disk.",
  "storage.confirm.importGroup": "Confirm data disk import",
  "storage.confirm.importTitle": "Replace the stored /data disk with {name}?",
  "storage.confirm.importBody":
    "The current contents are discarded and cannot be recovered from this page. This cannot be undone.",
  "storage.confirm.importing": "Importing…",
  "storage.confirm.importAction": "Import and replace",
  "storage.confirm.resetGroup": "Confirm data disk reset",
  "storage.confirm.resetTitle": "Delete the stored /data disk?",
  "storage.confirm.resetBody":
    "Every file saved under /data is discarded; the next boot starts from the bundled template. Export a backup first if you may need the data.",
  "storage.confirm.resetting": "Resetting…",
  "storage.confirm.resetAction": "Reset stored disk",

  // --- guest file browser ---------------------------------------------------
  "files.title": "Guest file browser",
  "files.subtitleNoVm": "Browse, download and upload files inside the guest's file system.",
  "files.subtitle":
    "Paths are inside the guest (not this computer); downloads are streamed back to the browser.",
  "files.needsVmTitle": "The guest file browser needs a running VM.",
  "files.needsVmBody":
    "No Linux instance is running right now, so there is no file system to browse. Press Boot Linux in the top bar and open this dialog once the guest is up. Nothing is downloaded just by opening this dialog.",
  "files.breadcrumbsAria": "Current guest directory",
  "files.goTo": "Go to {path}",
  "files.parentTitle": "Go to the parent directory",
  "files.hiddenTitle": "Also list dot files and dot directories",
  "files.showHidden": "Show hidden files",
  "files.refresh": "Refresh",
  "files.refreshing": "Refreshing…",
  "files.refreshTitle": "Read this directory again",
  "files.upload": "Upload files",
  "files.uploadTitle": "Stream files into {dir}; existing files are never replaced",
  "files.pathLabel": "Guest path",
  "files.go": "Go",
  "files.progressAria": "Upload progress",
  "files.uploading": "uploading",
  "files.listing": "Reading {dir}…",
  "files.listErrorHint":
    "{error} You can edit the path above (for example /root or /) and press Go.",
  "files.downloaded": "Downloaded {name} ({size}).",
  "files.downloadFailed": "Download failed for {name}: {detail}",
  "files.uploadedOne": "1 file uploaded to {dir}.",
  "files.uploadedMany": "{count} files uploaded to {dir}.",
  "files.uploadFailedOne": "1 upload failed: {detail}",
  "files.uploadFailedMany": "{count} uploads failed: {details}",
  "files.emptyRoot": "The root directory is empty.",
  "files.emptyRootHidden": "The root directory is empty (or holds only hidden entries).",
  "files.emptyDir": "This directory is empty.",
  "files.emptyDirHidden": "This directory is empty (or holds only hidden entries).",
  "files.caption": "Entries of {dir}",
  "files.symlinkTitle": "Follow this symlink into its target directory",
  "files.dirTitle": "Open this directory",
  "files.downloadAria": "Download {name}",
  "files.downloadAriaDir": "Download {name} as a .tar.gz",
  "files.downloadDirTitle": "Pack this directory as a .tar.gz and download it",
  "files.downloadFileTitle": "Download this file as it is",
  "files.preparing": "Preparing…",
  "files.downloadTar": "Download .tar.gz",
  "files.download": "Download",
  "files.hint":
    "Uploads are streamed into {dir} and never replace an existing file (a \"name (2)\" copy is made instead). Everything is read through the guest, so the instance must stay running while a transfer is in progress.",

  // --- terminal workspace ---------------------------------------------------
  "terminal.tabsAria": "Terminal tabs",
  "terminal.actions": "Terminal actions",
  "terminal.copy": "Copy",
  "terminal.paste": "Paste",
  "terminal.find": "Find",
  "terminal.findShortcut": "Find (Ctrl+Shift+F)",
  "terminal.findQuery": "Find in terminal",
  "terminal.searchCase": "Match case",
  "terminal.searchPrevious": "Previous match (Shift+Enter)",
  "terminal.searchNext": "Next match (Enter)",
  "terminal.clipboardCopied": "Copied to the clipboard.",
  "terminal.clipboardCopyFailed": "Could not copy to the clipboard.",
  "terminal.clipboardSelectFirst": "Select text in the terminal first.",
  "terminal.clipboardPasteHint": "Paste here, then send the text to the terminal.",
  "terminal.clipboardPasteFailed": "Could not paste into the terminal. {detail}",
  "terminal.console": "Console",
  "terminal.consoleTitle": "Kernel console (cannot be closed)",
  "terminal.ptyTitle": "PTY shell — {label}",
  "terminal.opening": "opening",
  "terminal.closeTab": "Close {label}",
  "terminal.closeTabTitle": "Close {label} (SIGHUP)",
  "terminal.newShellAria": "New shell",
  "terminal.newShellTitle": "Open a new PTY shell (up to {max})",
  "terminal.newShellLimitTitle":
    "Shell limit reached ({max}) or the VM is not running.",
  "terminal.shellLimit": "shell limit",
  "terminal.shellLimitTitle": "At most {max} shells can be open at once.",
  "terminal.shellTitle": "Shell {number}",
  "terminal.paneAriaShell": "{label} terminal",
  "terminal.paneAriaConsole": "Kernel console terminal",
  "terminal.failedToStart": "Terminal failed to start.\n{detail}",
  "terminal.toastFailed": "{label}: terminal failed to start: {detail}",
  "terminal.uploadNeedsVm": "Start the Linux VM before uploading files.",
  "terminal.uploadInProgress":
    "An upload is already in progress; wait for it to finish.",
  "terminal.uploaded": "Uploaded {name} → {path}",
  "terminal.uploadFailed": "Upload failed: {detail}",
  "terminal.dropTitle": "Drop files to upload",
  "terminal.dropHint":
    "Streamed into ~/Downloads in the guest; existing files are never replaced.",
  "terminal.uploadAria": "Upload progress",
  "terminal.uploading": "uploading",
  "terminal.displayAria": "Guest graphics display",

  // --- kernel controller status, progress and notices -----------------------
  "kernel.initialDetail":
    "Not started. Press Start to download and boot the Linux kernel; nothing is downloaded before that.",
  "kernel.browserHint":
    "Update the browser to one with WebAssembly JSPI: Chrome or Edge 137+, Firefox 153+ or Safari 27+.",
  "kernel.stage.support": "checking browser support",
  "kernel.stage.download": "downloading the kernel",
  "kernel.stage.compile": "compiling the kernel",
  "kernel.stage.memory": "allocating kernel memory",
  "kernel.stage.boot": "starting the kernel",
  "kernel.bootCancelled": "Boot was cancelled.",
  "kernel.bootFailedWhile": "Boot failed while {stage}: {detail}",
  "kernel.bootFailed": "Boot failed: {detail}",
  "kernel.progress.workerJspi": "Kernel worker started; JSPI is available.",
  "kernel.progress.workerNoJspi":
    "Kernel worker started, but this browser has no JSPI; the kernel may fail to boot.",
  "kernel.progress.downloadKernel": "Downloading the kernel: {loaded} of {total}.",
  "kernel.progress.downloadInitrd": "Downloading the initrd: {loaded} of {total}.",
  "kernel.progress.downloadKernelUnknown": "Downloading the kernel…",
  "kernel.progress.downloadInitrdUnknown": "Downloading the initrd…",
  "kernel.progress.compile": "Compiling the kernel to WebAssembly…",
  "kernel.progress.compiled": "Kernel compiled in {ms} ms.",
  "kernel.progress.memory":
    "Allocating {mib} MiB of kernel memory{requested}{fallbacks}.",
  "kernel.progress.memoryRequested": " (requested {mib} MiB)",
  "kernel.progress.memoryFallbacks": "; {count} larger size(s) did not fit",
  "kernel.progress.instantiate": "Instantiating the kernel…",
  "kernel.progress.starting": "Starting the guest: {cmdline}",
  "kernel.progress.booting": "Booting…",
  "kernel.checkingSupport": "Checking WebAssembly, BigInt and JSPI support…",
  "kernel.supportCheckFailed": "Could not check browser support: {detail}",
  "kernel.unsupportedProblem":
    "This browser lacks a WebAssembly feature the kernel needs.",
  "kernel.unsupportedDetail":
    "This browser cannot boot the kernel, and nothing was downloaded. {hint}",
  "kernel.wispInvalid":
    "The Wisp proxy URL is not usable: {detail} Fix it in Settings, or clear it to stay offline.",
  "kernel.lockUnavailableNotice":
    "The one-tab disk lock could not be acquired, so this instance runs on a memory snapshot to keep the shared /data disk safe. Writes are not saved and are gone when it stops.",
  "kernel.lockHeldNotice":
    "The /data disk is already open in another tab or window (the one-tab lock is held via {how}). This instance runs on a memory snapshot: writes are not saved and are gone when it stops. Close the other tab, then start again to persist data.",
  "kernel.booting": "Booting {distro}…",
  "kernel.diskSaveError":
    "The disk at index {index} could not save to storage ({detail}). The guest keeps its writes in memory; use Sync or export the disk before stopping.",
  "kernel.bootErrorHint":
    "{detail} Check the browser console, the network, and the selected image, then try again.",
  "kernel.cancelling": "Cancelling the boot…",
  "kernel.cancelled": "Boot cancelled; nothing is running.",
  "kernel.running": "Running {distro} with {mib} MiB of memory.",
  "kernel.exitRestart": "The guest asked to restart. Press Start to boot it again.",
  "kernel.exitHalted": "The guest halted.",
  "kernel.exitPoweredOff": "The guest powered off.",
  "kernel.exitStopped": "Instance stopped.",
  "kernel.exitPanic":
    "The guest kernel panicked ({reason}). Start again; if it repeats, give it more memory or try another image.",
  "kernel.exitTrap":
    "The kernel trapped in WebAssembly ({reason}). Start again; if it repeats, use another image or less memory.",
  "kernel.exitFatal":
    "The kernel stopped unexpectedly ({reason}). Start again to boot a fresh instance.",
  "kernel.shellNeedsInstance": "Start the instance before opening a shell.",
  "kernel.shellLimit": "At most {max} shells can be open at once; close one first.",
  "kernel.shellClosedEarly": "The shell was closed before it opened.",
  "kernel.shellNotOpen": "Shell {id} is not open.",
  "kernel.poweringOff": "Asking the guest to power off…",
  "kernel.stillRunning": "The guest is still running.",
  "kernel.poweroffTimeout":
    "The guest did not power off within {seconds} s. Use Force Stop if it is stuck; unsaved changes in the running guest may be lost.",
  "kernel.forceStopping": "Force stopping…",
  "kernel.exportNeedsRunning":
    "Start the instance and let it finish booting before exporting the /data disk.",
  "kernel.exportNoDisk":
    "This instance runs without a /data disk (temporary mode), so there is nothing to export.",

  // --- runtime errors (Wisp, distro probe, storage, guest files) ------------
  "errors.wisp.relativeNonWs":
    'The relative path "{path}" resolves to {protocol}//..., which cannot carry a Wisp connection. Open the plugin over http(s), or enter an absolute ws:// or wss:// URL.',
  "errors.wisp.resolveFailed":
    'Could not resolve the relative Wisp path "{path}" against the page URL.',
  "errors.wisp.noScheme":
    '"{input}" has no scheme: use ws://..., wss://..., or a relative path starting with "/".',
  "errors.wisp.invalidUrl":
    '"{input}" is not a valid URL: use ws://..., wss://..., or a relative path starting with "/".',
  "errors.wisp.badScheme":
    "Wisp servers must use ws:// or wss://; {protocol}// is not supported.",
  "errors.distro.urlRequired": "Enter the URL of an .erofs or .ext4 image first.",
  "errors.distro.rangeHelp":
    "Serve it from a CORS-enabled host that supports HTTP Range and answers 206 Partial Content, with Access-Control-Allow-Origin for this page and Access-Control-Expose-Headers: Content-Range, ETag, Last-Modified.",
  "errors.distro.fetchFailed":
    'Could not fetch "{url}": {detail}. If the server is reachable it probably blocks this page by CORS: it must send Access-Control-Allow-Origin for this page and Access-Control-Expose-Headers: Content-Range, ETag, Last-Modified.',
  "errors.distro.http200":
    '"{url}" answered HTTP 200 instead of 206 Partial Content, so the server ignores HTTP Range requests and the image cannot be streamed. {help}',
  "errors.distro.httpStatus":
    '"{url}" answered HTTP {status}{statusText}; expected 206 Partial Content. {help}',
  "errors.distro.missingContentRange":
    "The 206 response did not expose a Content-Range header, so the image size is unknown. Add \"Content-Range\" to Access-Control-Expose-Headers (next to ETag and Last-Modified) in the server's CORS configuration.",
  "errors.distro.badContentRange":
    'The Content-Range header "{header}" does not end in "/<total size>", so the image size cannot be read. {help}',
  "errors.storage.noDocument":
    "downloadKwsparse() needs a browser document to start the download.",
  "errors.storage.noTemplate":
    "This kernel bundle has no unkernel.datadisk template, so the persistent /data disk cannot be opened.",
  "errors.storage.exportOpen":
    "Could not open the saved data disk for export ({detail}). If it belongs to another format or another image, reset the stored data disk first.",
  "errors.storage.notPersistent":
    "The data disk is not persistent ({notice}); there is nothing saved to export.",
  "errors.storage.badImportInput":
    "importDataDiskFile() expects a File, Blob, Uint8Array or ArrayBuffer.",
  "errors.files.listFailed": "Could not list {path}: {reason}",
  "errors.files.listSignal": "the listing script was killed by signal {signal}",
  "errors.files.listStatus": "the listing script exited with status {status}",
  "errors.files.uploadCannotRead": "it cannot be read (folders are not copied)",
  "errors.files.uploadEnded": "the guest's program ended",
  "errors.files.programFailed": "the guest's program failed",
  "errors.files.noPaths": "Select at least one Guest entry.",
  "errors.files.invalidName": "Enter a name other than . or .., without slashes or control characters.",
  "errors.files.nameTooLong": "The name must be at most 255 UTF-8 bytes.",
  "errors.files.invalidEntryPath": "Expected an absolute path to a Guest entry below /: {path}",
  "errors.files.mkdirFailed": "Could not create directory {path}: {reason}",
  "errors.files.renameExists": "An entry already exists at {path}.",
  "errors.files.renameFailed": "Could not rename {path}: {reason}",
  "errors.files.removeFailed": "Could not remove the selected entries: {reason}",
  "errors.files.textNotRegular": "This path does not point to a regular file: {path}",
  "errors.files.textTooLarge": "The text editor limit is {maxBytes} bytes.",
  "errors.files.textBinary": "Cannot open {path} as text because it contains a NUL byte.",
  "errors.files.textReadFailed": "Could not read {path}: {reason}",
  "errors.files.textWriteFailed": "Could not save {path}: {reason}"
} as const;

export type MessageKey = keyof typeof en;

export type TranslateParams = Record<string, string | number>;

/** Every English key with its Simplified Chinese counterpart. */
export const zhCN = {
  // --- shared ---------------------------------------------------------------
  "common.close": "关闭",
  "common.cancel": "取消",
  "common.closeDialog": "关闭对话框",
  "common.dismissNotice": "关闭提示",
  "common.dismissMessage": "关闭消息",
  "common.actions": "操作",
  "common.name": "名称",
  "common.size": "大小",
  "common.modified": "修改时间",
  "common.auto": "自动",
  "common.yes": "是",
  "common.no": "否",
  "common.available": "可用",
  "common.missing": "缺失",
  "common.unavailable": "不可用",
  "common.reading": "读取中…",

  // --- status badges --------------------------------------------------------
  "status.idle": "空闲",
  "status.preflight": "检查中",
  "status.booting": "启动中",
  "status.running": "运行中",
  "status.stopping": "停止中",
  "status.stopped": "已停止",
  "status.error": "错误",
  "status.unsupported": "不支持",

  // --- app shell ------------------------------------------------------------
  "app.snapshotModeTitle": "快照模式。",
  "app.snapshotModeBody":
    "对 /data 的写入仅保留在内存中，实例停止后会丢失。请关闭持有磁盘锁的另一个标签页，然后重新启动以持久化。",
  "app.temporaryModeBody":
    "临时模式：未挂载 /data 磁盘，因此 Guest 内写入的任何内容都会在停止后消失。",
  "app.memoryAllocated": "{mib} MiB 已分配",
  "app.memoryRequested": "{mib} MiB 已请求",
  "app.diskSnapshot": "快照（仅内存）",
  "app.diskPersistent": "持久化",
  "app.diskAttached": "已挂载",
  "app.diskDisabled": "已禁用",
  "app.statusbarMode": "模式",
  "app.statusbarModeTitle": "内核运行在单个 Web Worker 中；消息通过 postMessage 传递。",
  "app.statusbarModeValue": "单核 Web Worker",
  "app.statusbarMemory": "内存",
  "app.statusbarNetwork": "网络",
  "app.statusbarDisk": "磁盘",
  "app.statusbarOffline": "离线",
  "app.wispValue": "Wisp · {host}",
  "app.statusHintUnsupported": "浏览器不受支持——无法在此启动虚拟机。",
  "app.statusHintError": "启动失败——请查看上方的错误卡片。",
  "app.statusHintPreflight": "仅预检——尚未运行任何内容。",
  "app.statusHintClosing":
    "关闭此窗口将终止正在运行的浏览器虚拟机；请先同步或安全关机。",
  "app.statusHintIdle": "空闲——尚未运行任何内容。",
  "app.toastBootFailed": "启动失败：{detail}",
  "app.toastPoweroffStuck": "Guest 未能关机；如已卡住，请使用强制停止。",
  "app.toastSyncOk": "Guest 文件系统已刷写到持久化存储。",
  "app.toastSyncNoConfirm": "Guest 未确认刷写。",
  "app.toastSyncFailed": "同步失败：{detail}",
  "app.toastRestartFailed": "重启失败：{detail}",

  // --- top bar --------------------------------------------------------------
  "topbar.brandTitle": "Unkernel Linux——浏览器内 Linux 虚拟机",
  "topbar.distro": "发行版",
  "topbar.distroLockedTitle": "请先停止实例再更改发行版。",
  "topbar.distroChooseTitle": "选择下次启动加载的镜像。",
  "topbar.distroAria": "Linux 发行版",
  "topbar.remoteSuffix": "（远程）",
  "topbar.lifecycleGroup": "内核生命周期",
  "topbar.cancel": "取消",
  "topbar.cancelTitle": "中止本次启动；不会留下任何运行内容。",
  "topbar.stopping": "停止中…",
  "topbar.stoppingTitle": "正在等待 Guest 退出。",
  "topbar.restart": "重启",
  "topbar.restartRunningTitle": "先干净关机，然后再次启动所选发行版。",
  "topbar.restartStoppedTitle": "再次启动所选发行版。",
  "topbar.retryBoot": "重试启动",
  "topbar.retryBootTitle": "再次检查浏览器支持（检查通过前不会下载任何内容）。",
  "topbar.boot": "启动 Linux",
  "topbar.bootTitle": "按需下载内核与发行版，然后启动 Linux。",
  "topbar.safePoweroff": "安全关机",
  "topbar.safePoweroffTitleRunning":
    "执行 Guest 的 poweroff，并最多等待 8 秒以干净退出。",
  "topbar.safePoweroffTitleIdle": "Guest 运行期间可用。",
  "topbar.forceStop": "强制停止",
  "topbar.forceStopTitle": "最后手段：短暂同步一次，然后终止 Worker。",
  "topbar.sync": "同步",
  "topbar.syncing": "同步中…",
  "topbar.syncTitleRunning": "请求 Guest 刷写文件系统与持久化磁盘。",
  "topbar.syncTitleIdle": "Guest 运行期间可用。",
  "topbar.workspaceGroup": "工作区操作",
  "topbar.newShell": "+ 新终端",
  "topbar.newShellTitleIdle": "请先启动 Linux 虚拟机再打开终端。",
  "topbar.newShellTitleLimit": "最多可同时打开 {max} 个终端；请先关闭一个。",
  "topbar.newShellTitle": "打开新的 PTY 终端标签页。",
  "topbar.files": "文件",
  "topbar.filesTitleRunning": "浏览 Guest 目录，下载和上传文件。",
  "topbar.filesTitleIdle": "请先启动 Linux 虚拟机再浏览其文件。",
  "topbar.storage": "存储",
  "topbar.storageTitle": "查看本地存储，同步、导出、导入或重置数据盘。",
  "topbar.settings": "设置",
  "topbar.settingsTitle": "镜像 URL、内存、Wisp 网络、终端字体与诊断。",

  // --- boot splash ----------------------------------------------------------
  "boot.step.worker": "Worker",
  "boot.step.download": "下载",
  "boot.step.compile": "编译",
  "boot.step.memory": "内存",
  "boot.step.boot": "引导",
  "boot.image.initramfsOnly": "仅 initramfs（无发行版镜像）",
  "boot.image.bundled": "内置 · {url}",
  "boot.memory.auto": "自动（按浏览器调整）",
  "boot.memory.mib": "{mib} MiB",
  "boot.data.persistent": "持久化 /data · IndexedDB，同一时间仅一个标签页",
  "boot.data.temporary": "临时会话 · 无 /data 磁盘",
  "boot.network.wisp": "Wisp 代理 · {host}",
  "boot.network.offline": "离线 · Guest 内无 eth0",
  "boot.exit.lastRun": "上次运行结束：{kind}（代码 {code}）{reason}",
  "boot.unsupported.eyebrow": "预检失败",
  "boot.unsupported.title": "此浏览器无法启动内核",
  "boot.unsupported.subtitle":
    "未下载任何内容：支持检查在请求内核包或发行版镜像之前就已停止。Unkernel 需要 WebAssembly 与 JSPI（JavaScript Promise Integration），才能在此页面的主线程栈上运行 Linux 内核。",
  "boot.check.wasm.detail": "核心 WebAssembly 支持。",
  "boot.check.bigint.detail": "内核使用的 64 位整数字面量。",
  "boot.check.jspi.detail": "WebAssembly.Suspending / WebAssembly.promising 栈切换。",
  "boot.guide.title": "请使用支持 JSPI 的浏览器",
  "boot.guide.chrome": "版本 137 或更高（桌面与 Android）",
  "boot.guide.firefox": "版本 153 或更高",
  "boot.guide.safari": "版本 27 或更高（macOS 与 iOS）",
  "boot.checkAgain": "重新检查",
  "boot.openSettings": "打开设置",
  "boot.unsupported.note":
    "在嵌入的 GoDesk 窗口中，请升级承载 GoDesk 的浏览器；插件无法补充缺失的 WebAssembly 特性。",
  "boot.progress.eyebrowPreflight": "正在检查此浏览器",
  "boot.progress.eyebrowBooting": "正在启动 Linux",
  "boot.progress.titlePreflight": "环境预检",
  "boot.progress.titleStarting": "正在启动 {distro}",
  "boot.progress.stagesAria": "启动阶段",
  "boot.progress.aria": "启动进度",
  "boot.progress.waitingForOutput": "正在等待宿主输出…",
  "boot.progress.working": "处理中…",
  "boot.progress.hostLog": "宿主日志",
  "boot.progress.cancel": "取消启动",
  "boot.progress.cancelNote": "取消将中止下载或启动；Worker 会被丢弃。",
  "boot.stopping.eyebrow": "正在关机",
  "boot.stopping.title": "正在关闭 Guest",
  "boot.stopping.detail": "{detail} 正在等待最多 8 秒，以便 Guest 干净退出。",
  "boot.forceStop": "强制停止",
  "boot.stopping.note":
    "强制停止会尝试短暂同步一次磁盘，然后终止 Worker；Guest 中未保存的更改可能丢失。",
  "boot.error.eyebrow": "启动失败",
  "boot.error.title": "Linux 虚拟机未能启动",
  "boot.error.problems": "问题",
  "boot.error.retry": "重试启动",
  "boot.error.note":
    "重试会启动一个全新实例。若问题重复出现，请检查网络、所选镜像 URL，或在设置中为内核分配更多内存。",
  "boot.error.hostLogLinesOne": "宿主日志（1 行）",
  "boot.error.hostLogLinesMany": "宿主日志（{count} 行）",
  "boot.welcome.eyebrow": "浏览器 Linux · WebAssembly",
  "boot.welcome.title": "这个标签页里的真实 Linux 虚拟机",
  "boot.welcome.subtitle":
    "Linux 内核与用户态在此页面旁的单核 Web Worker 中运行，无需宿主后端，也不会在 GoDesk 服务器上创建容器。按下“启动”之前不会下载任何内容。",
  "boot.tag.builtin": "内置",
  "boot.tag.remote": "远程镜像",
  "boot.tag.rangeTitle": "按需通过 HTTP Range 请求加载",
  "boot.tag.range": "Range 按需加载",
  "boot.tag.noExtra": "额外 0 MiB",
  "boot.meta.image": "镜像",
  "boot.meta.memory": "内存",
  "boot.meta.dataDisk": "数据盘",
  "boot.meta.network": "网络",
  "boot.welcome.boot": "启动 Linux",
  "boot.welcome.settings": "设置",
  "boot.welcome.note":
    "单核 Web Worker；关闭窗口会终止虚拟机。持久化更改保存在浏览器的 IndexedDB 中——关闭前请先同步或干净关机。",

  // --- distro descriptions --------------------------------------------------
  "distro.alpine.description": "内置 Alpine 3.24 aarch64（约 4 MiB，Range 按需加载）",
  "distro.none.description": "内置 initramfs shell，无额外下载",

  // --- settings dialog ------------------------------------------------------
  "settings.title": "设置与诊断",
  "settings.subtitle":
    "此处所有内容都保存在当前浏览器标签页的 localStorage 中——无 Host API、无后端。",
  "settings.footNote": "更改会立即保存。",
  "settings.language.title": "界面语言",
  "settings.language.label": "语言",
  "settings.language.auto": "跟随浏览器语言",
  "settings.language.zh": "简体中文",
  "settings.language.en": "English",
  "settings.language.hint":
    "立即生效并保存在此浏览器中。跟随浏览器语言时，只要浏览器语言列表中任一语言以 zh 开头就使用简体中文，否则使用 English。",
  "settings.distros.title": "远程发行版镜像",
  "settings.distros.hint":
    "自定义 .erofs/.ext4 镜像通过 HTTP Range 请求按需读取，绝不会复制进插件包。启动前请先测试 URL。",
  "settings.distros.empty": "尚无自定义镜像。请在下方添加。",
  "settings.distros.caption": "自定义远程发行版镜像",
  "settings.distros.nameCol": "名称",
  "settings.distros.urlCol": "镜像 URL",
  "settings.distros.actionsCol": "操作",
  "settings.distros.test": "测试 Range 与 CORS",
  "settings.distros.testing": "测试中…",
  "settings.distros.testTitle": "发送一个 64 字节的 Range 请求并检查 206 + Content-Range",
  "settings.distros.testAria": "测试 {name} 的 Range 与 CORS",
  "settings.distros.delete": "删除",
  "settings.distros.deleteAria": "删除 {name}",
  "settings.distros.formName": "名称",
  "settings.distros.namePlaceholder": "Debian 13（远程）",
  "settings.distros.formUrl": "镜像 URL",
  "settings.distros.description": "描述（可选）",
  "settings.distros.descriptionPlaceholder": "已启用 CORS + Range",
  "settings.distros.add": "添加镜像",
  "settings.distros.required": "显示名称与镜像 URL 为必填项。",
  "settings.distros.badUrl":
    "该镜像 URL 无法解析；请使用绝对 https:// URL 或以 ./ 开头的相对路径。",
  "settings.distros.added": "已添加“{name}”。请在顶部栏的发行版菜单中选择它。",
  "settings.distros.removed": "已删除“{name}”。",
  "settings.distros.probeSending": "正在发送 Range: bytes=0-63 并检查响应…",
  "settings.distros.probeFailed": "探测失败：{detail}",
  "settings.distros.probeVerified":
    "已验证总大小 {size}（{bytes} 字节）：HTTP 206，Content-Range 可读。",
  "settings.distros.corsSummary": "CORS 与 HTTP Range 要求（Nginx / Caddy）",
  "settings.distros.corsP1":
    "镜像主机必须回应 Range: bytes=0-63 并返回 206 Partial Content，允许本页面来源（Origin），并暴露 JavaScript 可读取的响应头：",
  "settings.distros.corsP2":
    "返回 HTTP 200 意味着 Range 被忽略（镜像无法流式读取）。返回 206 但无法读取 Content-Range，意味着 Access-Control-Expose-Headers 中缺少该响应头。",
  "settings.runtime.title": "运行时与终端",
  "settings.runtime.autoMemory": "自动内存",
  "settings.runtime.memoryLabel": "内存（MiB）",
  "settings.runtime.memoryPlaceholder": "auto",
  "settings.runtime.memoryHint":
    "自动模式会按此浏览器调整内核内存{suggestion}。手动值至少为 {min} MiB。",
  "settings.runtime.memorySuggestion": "（此处为 {mib} MiB：{why}）",
  "settings.runtime.memoryAffected": "将在下次启动时生效；当前 Guest 保留其内存。",
  "settings.runtime.persistLabel": "在 IndexedDB 中持久化 /data",
  "settings.runtime.persistTitleLocked": "请先停止虚拟机再更改 /data 磁盘。",
  "settings.runtime.persistTitle":
    "下次启动时挂载由 IndexedDB 支持的 /data 磁盘。",
  "settings.runtime.persistHintLocked":
    "将可写的 ext4 数据盘挂载到 /data。同一时间仅允许一个标签页持有它；若另一个插件标签页已打开，本实例会回退到内存快照。请先停止虚拟机：运行中的 Guest 会保留启动时的磁盘，因此此更改仅在停止后生效。",
  "settings.runtime.persistHint":
    "将可写的 ext4 数据盘挂载到 /data。同一时间仅允许一个标签页持有它；若另一个插件标签页已打开，本实例会回退到内存快照。该选择将在下次启动时生效。",
  "settings.runtime.font": "终端字体大小",
  "settings.runtime.renderer": "终端渲染器",
  "settings.runtime.rendererDom": "DOM（默认）",
  "settings.runtime.rendererWebgl": "WebGL2（GPU 加速，自动回退到 DOM）",
  "settings.runtime.rendererHint": "适用于新建终端，也会在下次启动时应用到控制台。",
  "settings.wisp.title": "Wisp 网络代理（预留）",
  "settings.wisp.label": "Wisp URL",
  "settings.wisp.placeholder": "wss://proxy.example/wisp——留空则 Guest 保持离线",
  "settings.wisp.valid": "有效：Guest 将通过 {url} 连接。",
  "settings.wisp.blank": "留空：离线。Guest 完全不会获得 eth0。",
  "settings.wisp.privacyTitle": "隐私：",
  "settings.wisp.privacy":
    "Wisp 代理可以看到 Guest 的出站 TCP 目标以及任何未加密的 HTTP 载荷。代理内的 HTTPS 仍保持端到端加密，但代理仍会得知访问了哪些主机。",
  "settings.wisp.whitelistTitle": "官方来源白名单：",
  "settings.wisp.whitelist":
    "官方 wisp.unkernel.dev 端点仅接受其白名单内的官方来源，不接受本插件。请使用自建或明确获准使用的 Wisp 服务器。",
  "settings.diag.title": "环境诊断",
  "settings.diag.recheck": "重新检查",
  "settings.diag.checking": "检查中…",
  "settings.diag.error":
    "无法运行检查：{detail}。未下载任何内容；启动时会重新执行预检。",
  "settings.diag.loading": "正在检查 WebAssembly、BigInt、JSPI 与浏览器存储 API…",
  "settings.diag.none": "尚无诊断结果。请使用“重新检查”。",
  "settings.diag.cpuCount":
    "浏览器报告了 {count} 个逻辑 CPU；Guest 仍以 cpus: 1 启动。",
  "settings.diag.cpuUnknown": "浏览器未报告 CPU 数量。",
  "settings.diag.wasmDetail": "内核本身以 WebAssembly 模块运行。",
  "settings.diag.bigintDetail": "内核 JS 胶水代码依赖的 64 位整数字面量。",
  "settings.diag.jspiDetail":
    "WebAssembly.Suspending / WebAssembly.promising 栈切换。硬性要求：缺少它内核无法启动（不会先下载任何内容）。",
  "settings.diag.secureLabel": "安全上下文",
  "settings.diag.coiLabel": "跨源隔离",
  "settings.diag.secureDetailYes": "HTTPS 或 localhost；Web Locks 与持久化存储可正常工作。",
  "settings.diag.secureDetailNo":
    "纯 http:// 页面。Web Locks 不可用，因此磁盘锁回退为 BroadcastChannel 探测；同一瞬间打开的两个标签页可能都会获得锁。",
  "settings.diag.coiDetailYes": "已设置 COOP/COEP：SharedArrayBuffer 可用。",
  "settings.diag.coiDetailNo":
    "未设置 COOP/COEP（常见的同源 GoDesk iframe）。SharedArrayBuffer 不可用；单核模式不需要它。",
  "settings.diag.indexeddbDetailYes": "存储持久化 /data 磁盘（数据库 kwdisk:kwdata-v1）。",
  "settings.diag.indexeddbDetailNo":
    "无 IndexedDB：/data 磁盘只能存在于内存中，停止后不会保留任何内容。",
  "settings.diag.smpLabel": "SMP / 多核",
  "settings.diag.smpValueBlocked": "单核",
  "settings.diag.smpDetailBlocked":
    "{reason} 插件以 cpus: 1 启动：SMP 需要 SharedArrayBuffer，而未启用 COOP/COEP 的同源 iframe（GoDesk 嵌入插件的方式）不是跨源隔离的。",
  "settings.diag.smpDetailOk":
    "此处的 Worker 内核可以启动 CPU 线程，但插件仍以 cpus: 1 启动，以保持一致的行为和更小的开销。",
  "settings.about.title": "关于与许可证",
  "settings.about.plugin": "插件",
  "settings.about.runtime": "运行时",
  "settings.about.mode": "模式",
  "settings.about.pluginDesc":
    "Unkernel Linux {version} · de.jianwang.unkernel（仅 entry.web）",
  "settings.about.runtimeDesc":
    "通过 unkernel/web 使用 Unkernel SDK {sdk}（MIT SDK；WebAssembly 内核包在 GPL-2.0 下包含 Linux 7.x / BusyBox）",
  "settings.about.modeDesc":
    "单核 Web Worker（cpus: 1），无 Host API、无后端，完全在浏览器本地运行。",
  "settings.about.thirdParty": "第三方软件与许可证（THIRD-PARTY.md）",
  "settings.about.thirdPartyTitle": "在新窗口打开第三方声明与许可证文本",

  // --- storage dialog -------------------------------------------------------
  "storage.title": "数据盘与存储",
  "storage.subtitle":
    "可写的 /data 磁盘保存在此浏览器的 IndexedDB 中——不会触碰宿主存储。",
  "storage.footNote": "导入、重置或导出前，请关闭其他插件标签页。",
  "storage.msg.persistUnsupported":
    "此浏览器没有 navigator.storage.persist()，因此无法在此申请持久化。",
  "storage.msg.persistGranted": "已获得持久化存储：数据盘不会被按最佳努力策略清除。",
  "storage.msg.persistDeclined": "浏览器拒绝了持久化存储；在存储压力下数据盘可能被清除。",
  "storage.msg.storageReadFailed": "无法读取存储状态：{detail}",
  "storage.msg.syncOk": "Guest 文件系统已刷写：所有提交到 /data 的内容均已到达持久化存储。",
  "storage.msg.syncNoConfirm":
    "Guest 未确认刷写。请稍等片刻并再次同步，然后再关闭窗口。",
  "storage.msg.syncFailed": "同步失败：{detail}",
  "storage.msg.exported":
    "已导出 {name}（{size}，{blocks} 个块）。请保留它以便之后恢复磁盘。",
  "storage.msg.exportFailed": "导出失败：{detail}",
  "storage.msg.importStopped":
    "请先停止虚拟机：导入会替换已存储的磁盘，需要先关闭它。",
  "storage.msg.imported": "已导入 {name}：{size}，{blocks} 个块。",
  "storage.msg.importedPersist": "下次启动将从此磁盘开始。",
  "storage.msg.importedTemporary":
    "请先在设置中启用“持久化 /data”，下次启动才能真正使用它。",
  "storage.msg.importFailed": "导入失败：{detail}",
  "storage.msg.resetStopped": "请先停止虚拟机：重置磁盘需要先关闭它。",
  "storage.msg.resetDone": "已重置存储的数据盘。下次启动将再次从内置模板开始。",
  "storage.msg.resetFailed": "重置失败：{detail}",
  "storage.mode.snapshot.label": "快照（仅内存）",
  "storage.mode.snapshot.detail":
    "对 /data 的写入保留在本实例的内存中，停止后会丢失。另一个标签页持有单标签页磁盘锁，或无法获取该锁，因此共享的 IndexedDB 磁盘未以写入方式打开。",
  "storage.mode.persistent.label": "持久化",
  "storage.mode.persistent.detail":
    "对 /data 的写入保存在浏览器的 IndexedDB 中（数据库 kwdisk:kwdata-v1），可在刷新与重启后保留。同步会将 Guest 的文件系统刷写进去。",
  "storage.mode.attached.label": "已挂载",
  "storage.mode.attached.detail": "已挂载 /data 磁盘，但尚未报告其持久化模式。",
  "storage.mode.enabled.detail":
    "已启用 IndexedDB /data 磁盘。当前没有实例运行，因此磁盘已关闭，将在下次启动时重新打开。",
  "storage.mode.disabled.label": "已禁用",
  "storage.mode.disabled.detail":
    "临时模式：未挂载 /data 磁盘，因此 Guest 内写入的任何内容都会在停止后消失。要在下次启动时保留更改，请在设置中启用“持久化 /data”。",
  "storage.persisted.reading": "读取中…",
  "storage.persisted.unavailable": "不可用",
  "storage.quota.title": "浏览器存储",
  "storage.quota.refresh": "刷新估算",
  "storage.quota.reading": "读取中…",
  "storage.quota.usage": "占用",
  "storage.quota.usageDetail": "整个来源（Origin），包括数据盘",
  "storage.quota.quota": "配额",
  "storage.quota.quotaDetail": "浏览器为此来源分配的额度",
  "storage.quota.persisted": "持久化",
  "storage.quota.persistedDetailReading": "正在读取估算…",
  "storage.quota.persistedDetailGranted": "不会被按最佳努力策略清除",
  "storage.quota.persistedDetailUnavailable": "navigator.storage 不可用",
  "storage.quota.persistedDetailEvictable": "在存储压力下可能被清除",
  "storage.quota.request": "申请持久化存储",
  "storage.quota.requestAlready": "此来源已是持久化状态。",
  "storage.quota.requestUnsupported": "此浏览器未提供 navigator.storage.persist()。",
  "storage.quota.requestTitle": "请求浏览器在不被清除的情况下保留此来源的数据。",
  "storage.quota.hint":
    "持久化只是对浏览器的提示，而非保证。在隐私窗口中，IndexedDB 可能被完全禁用，此时 Guest 将在没有可写 /data 磁盘的情况下运行。",
  "storage.disk.title": "运行时磁盘模式",
  "storage.disk.meta": "磁盘 {index} · {size} · {blocks} 个 overlay 块",
  "storage.disk.none": "未挂载 /data 磁盘",
  "storage.disk.sync": "手动同步",
  "storage.disk.syncing": "同步中…",
  "storage.disk.syncTitleRunning": "刷写 Guest 的文件系统与持久化磁盘。",
  "storage.disk.syncTitleIdle": "虚拟机运行时可用。",
  "storage.disk.syncNotRunning": "虚拟机运行时才能同步。",
  "storage.backup.title": "备份与恢复",
  "storage.backup.hint":
    "备份是整个 /data 磁盘的 .kwsparse.gz 稀疏归档。虚拟机运行时，导出会先同步并通过 Worker 读取磁盘；停止时，导出会直接在此页面打开已存储的磁盘。",
  "storage.backup.export": "导出 .kwsparse.gz",
  "storage.backup.exporting": "导出中…",
  "storage.backup.exportTitleWait": "请等待实例进入运行状态或完全停止。",
  "storage.backup.exportTitleRunning":
    "先同步，然后将运行中的 /data 磁盘导出为 .kwsparse.gz。",
  "storage.backup.exportTitleStopped":
    "打开已存储的 /data 磁盘并将其导出为 .kwsparse.gz。",
  "storage.backup.import": "导入 .kwsparse.gz",
  "storage.backup.importTitle": "选择一个 .kwsparse.gz 来替换已存储的磁盘。",
  "storage.backup.reset": "重置数据盘",
  "storage.backup.resetTitle": "确认后删除已存储的 /data 磁盘。",
  "storage.backup.stopFirst": "请先停止虚拟机。",
  "storage.backup.replaceHint":
    "导入和重置会替换已存储的磁盘，因此都要求虚拟机已停止，并会先请求确认。",
  "storage.backup.stoppedShuttingDown": "请先停止虚拟机——Guest 仍在关机中。",
  "storage.backup.stoppedBooting": "请先停止虚拟机——正在启动。",
  "storage.backup.stoppedRunning": "请先停止虚拟机——运行中的 Guest 持有该磁盘。",
  "storage.confirm.importGroup": "确认导入数据盘",
  "storage.confirm.importTitle": "要用 {name} 替换已存储的 /data 磁盘吗？",
  "storage.confirm.importBody":
    "当前内容将被丢弃，且无法从此页面恢复。此操作不可撤销。",
  "storage.confirm.importing": "导入中…",
  "storage.confirm.importAction": "导入并替换",
  "storage.confirm.resetGroup": "确认重置数据盘",
  "storage.confirm.resetTitle": "删除已存储的 /data 磁盘？",
  "storage.confirm.resetBody":
    "/data 下保存的所有文件都将被丢弃；下次启动将从内置模板开始。如可能需要这些数据，请先导出备份。",
  "storage.confirm.resetting": "重置中…",
  "storage.confirm.resetAction": "重置已存储磁盘",

  // --- guest file browser ---------------------------------------------------
  "files.title": "Guest 文件浏览器",
  "files.subtitleNoVm": "浏览、下载并上传 Guest 文件系统中的文件。",
  "files.subtitle": "路径位于 Guest 内（并非本机）；下载内容会流式传回浏览器。",
  "files.needsVmTitle": "Guest 文件浏览器需要运行中的虚拟机。",
  "files.needsVmBody":
    "当前没有运行中的 Linux 实例，因此没有可浏览的文件系统。请点击顶部栏的“启动 Linux”，待 Guest 启动后再打开此对话框。仅打开此对话框不会下载任何内容。",
  "files.breadcrumbsAria": "当前 Guest 目录",
  "files.goTo": "转到 {path}",
  "files.parentTitle": "转到上级目录",
  "files.hiddenTitle": "同时列出点文件与点目录",
  "files.showHidden": "显示隐藏文件",
  "files.refresh": "刷新",
  "files.refreshing": "刷新中…",
  "files.refreshTitle": "重新读取此目录",
  "files.upload": "上传文件",
  "files.uploadTitle": "将文件流式写入 {dir}；不会替换已有文件",
  "files.pathLabel": "Guest 路径",
  "files.go": "跳转",
  "files.progressAria": "上传进度",
  "files.uploading": "上传中",
  "files.listing": "正在读取 {dir}…",
  "files.listErrorHint":
    "{error} 你可以编辑上方路径（例如 /root 或 /），然后点击“跳转”。",
  "files.downloaded": "已下载 {name}（{size}）。",
  "files.downloadFailed": "{name} 下载失败：{detail}",
  "files.uploadedOne": "已将 1 个文件上传到 {dir}。",
  "files.uploadedMany": "已将 {count} 个文件上传到 {dir}。",
  "files.uploadFailedOne": "1 个上传失败：{detail}",
  "files.uploadFailedMany": "{count} 个上传失败：{details}",
  "files.emptyRoot": "根目录为空。",
  "files.emptyRootHidden": "根目录为空（或仅包含隐藏条目）。",
  "files.emptyDir": "此目录为空。",
  "files.emptyDirHidden": "此目录为空（或仅包含隐藏条目）。",
  "files.caption": "{dir} 的条目",
  "files.symlinkTitle": "跟随此符号链接进入其目标目录",
  "files.dirTitle": "打开此目录",
  "files.downloadAria": "下载 {name}",
  "files.downloadAriaDir": "将 {name} 下载为 .tar.gz",
  "files.downloadDirTitle": "将此目录打包为 .tar.gz 并下载",
  "files.downloadFileTitle": "按原样下载此文件",
  "files.preparing": "准备中…",
  "files.downloadTar": "下载 .tar.gz",
  "files.download": "下载",
  "files.hint":
    "上传内容会流式写入 {dir}，且绝不会替换已有文件（而是创建“名称 (2)”副本）。所有操作均通过 Guest 读取，因此传输期间实例必须保持运行。",

  // --- terminal workspace ---------------------------------------------------
  "terminal.tabsAria": "终端标签页",
  "terminal.actions": "终端操作",
  "terminal.copy": "复制",
  "terminal.paste": "粘贴",
  "terminal.find": "查找",
  "terminal.findShortcut": "查找（Ctrl+Shift+F）",
  "terminal.findQuery": "在终端中查找",
  "terminal.searchCase": "区分大小写",
  "terminal.searchPrevious": "上一个匹配项（Shift+Enter）",
  "terminal.searchNext": "下一个匹配项（Enter）",
  "terminal.clipboardCopied": "已复制到剪贴板。",
  "terminal.clipboardCopyFailed": "无法复制到剪贴板。",
  "terminal.clipboardSelectFirst": "请先在终端中选中文本。",
  "terminal.clipboardPasteHint": "在此粘贴文本，然后发送到终端。",
  "terminal.clipboardPasteFailed": "无法将文本粘贴到终端。{detail}",
  "terminal.console": "控制台",
  "terminal.consoleTitle": "内核控制台（无法关闭）",
  "terminal.ptyTitle": "PTY 终端——{label}",
  "terminal.opening": "正在打开",
  "terminal.closeTab": "关闭 {label}",
  "terminal.closeTabTitle": "关闭 {label}（SIGHUP）",
  "terminal.newShellAria": "新建终端",
  "terminal.newShellTitle": "打开新的 PTY 终端（最多 {max} 个）",
  "terminal.newShellLimitTitle": "已达到终端上限（{max}）或虚拟机未运行。",
  "terminal.shellLimit": "终端上限",
  "terminal.shellLimitTitle": "最多可同时打开 {max} 个终端。",
  "terminal.shellTitle": "终端 {number}",
  "terminal.paneAriaShell": "{label} 终端",
  "terminal.paneAriaConsole": "内核控制台终端",
  "terminal.failedToStart": "终端启动失败。\n{detail}",
  "terminal.toastFailed": "{label}：终端启动失败：{detail}",
  "terminal.uploadNeedsVm": "请先启动 Linux 虚拟机再上传文件。",
  "terminal.uploadInProgress": "已有上传正在进行；请等待其完成。",
  "terminal.uploaded": "已上传 {name} → {path}",
  "terminal.uploadFailed": "上传失败：{detail}",
  "terminal.dropTitle": "拖放文件以上传",
  "terminal.dropHint": "将流式写入 Guest 内的 ~/Downloads；不会替换已有文件。",
  "terminal.uploadAria": "上传进度",
  "terminal.uploading": "上传中",
  "terminal.displayAria": "Guest 图形显示",

  // --- kernel controller status, progress and notices -----------------------
  "kernel.initialDetail":
    "尚未启动。点击“启动”以下载并引导 Linux 内核；在此之前不会下载任何内容。",
  "kernel.browserHint":
    "请将浏览器升级到支持 WebAssembly JSPI 的版本：Chrome 或 Edge 137+、Firefox 153+ 或 Safari 27+。",
  "kernel.stage.support": "检查浏览器支持时",
  "kernel.stage.download": "下载内核时",
  "kernel.stage.compile": "编译内核时",
  "kernel.stage.memory": "分配内核内存时",
  "kernel.stage.boot": "启动内核时",
  "kernel.bootCancelled": "启动已取消。",
  "kernel.bootFailedWhile": "启动失败（{stage}）：{detail}",
  "kernel.bootFailed": "启动失败：{detail}",
  "kernel.progress.workerJspi": "内核 Worker 已启动；JSPI 可用。",
  "kernel.progress.workerNoJspi":
    "内核 Worker 已启动，但此浏览器没有 JSPI；内核可能无法启动。",
  "kernel.progress.downloadKernel": "正在下载内核：{loaded} / {total}。",
  "kernel.progress.downloadInitrd": "正在下载 initrd：{loaded} / {total}。",
  "kernel.progress.downloadKernelUnknown": "正在下载内核…",
  "kernel.progress.downloadInitrdUnknown": "正在下载 initrd…",
  "kernel.progress.compile": "正在将内核编译为 WebAssembly…",
  "kernel.progress.compiled": "内核已在 {ms} 毫秒内编译完成。",
  "kernel.progress.memory": "正在分配 {mib} MiB 内核内存{requested}{fallbacks}。",
  "kernel.progress.memoryRequested": "（请求 {mib} MiB）",
  "kernel.progress.memoryFallbacks": "；{count} 个更大的尺寸未能容纳",
  "kernel.progress.instantiate": "正在实例化内核…",
  "kernel.progress.starting": "正在启动 Guest：{cmdline}",
  "kernel.progress.booting": "正在启动…",
  "kernel.checkingSupport": "正在检查 WebAssembly、BigInt 与 JSPI 支持…",
  "kernel.supportCheckFailed": "无法检查浏览器支持：{detail}",
  "kernel.unsupportedProblem": "此浏览器缺少内核所需的 WebAssembly 特性。",
  "kernel.unsupportedDetail": "此浏览器无法启动内核，且未下载任何内容。{hint}",
  "kernel.wispInvalid":
    "Wisp 代理 URL 不可用：{detail} 请在设置中修复，或清空以保持离线。",
  "kernel.lockUnavailableNotice":
    "无法获取单标签页磁盘锁，因此本实例以内存快照运行，以保护共享的 /data 磁盘。写入不会被保存，并会在停止后丢失。",
  "kernel.lockHeldNotice":
    "/data 磁盘已在另一个标签页或窗口中打开（单标签页锁通过 {how} 持有）。本实例以内存快照运行：写入不会被保存，并会在停止后丢失。请关闭另一个标签页，然后重新启动以持久化数据。",
  "kernel.booting": "正在启动 {distro}…",
  "kernel.diskSaveError":
    "索引为 {index} 的磁盘无法保存到存储（{detail}）。Guest 会将写入保留在内存中；停止前请同步或导出磁盘。",
  "kernel.bootErrorHint":
    "{detail} 请检查浏览器控制台、网络与所选镜像，然后重试。",
  "kernel.cancelling": "正在取消启动…",
  "kernel.cancelled": "启动已取消；未运行任何内容。",
  "kernel.running": "{distro} 正在运行，内存 {mib} MiB。",
  "kernel.exitRestart": "Guest 请求重启。点击“启动”再次引导它。",
  "kernel.exitHalted": "Guest 已停止运行。",
  "kernel.exitPoweredOff": "Guest 已关机。",
  "kernel.exitStopped": "实例已停止。",
  "kernel.exitPanic":
    "Guest 内核发生 panic（{reason}）。请重新启动；若重复出现，请分配更多内存或尝试其他镜像。",
  "kernel.exitTrap":
    "内核在 WebAssembly 中触发 trap（{reason}）。请重新启动；若重复出现，请更换镜像或减少内存。",
  "kernel.exitFatal": "内核意外停止（{reason}）。请重新启动以引导全新实例。",
  "kernel.shellNeedsInstance": "请先启动实例再打开终端。",
  "kernel.shellLimit": "最多可同时打开 {max} 个终端；请先关闭一个。",
  "kernel.shellClosedEarly": "终端在打开前已被关闭。",
  "kernel.shellNotOpen": "终端 {id} 未打开。",
  "kernel.poweringOff": "正在请求 Guest 关机…",
  "kernel.stillRunning": "Guest 仍在运行。",
  "kernel.poweroffTimeout":
    "Guest 未在 {seconds} 秒内关机。如已卡住，请使用强制停止；运行中 Guest 内未保存的更改可能丢失。",
  "kernel.forceStopping": "正在强制停止…",
  "kernel.exportNeedsRunning":
    "请先启动实例并等待启动完成，再导出 /data 磁盘。",
  "kernel.exportNoDisk":
    "本实例未使用 /data 磁盘运行（临时模式），因此没有可导出的内容。",

  // --- runtime errors (Wisp, distro probe, storage, guest files) ------------
  "errors.wisp.relativeNonWs":
    "相对路径“{path}”解析为 {protocol}//...，无法承载 Wisp 连接。请通过 http(s) 打开插件，或输入绝对的 ws:// 或 wss:// URL。",
  "errors.wisp.resolveFailed": "无法将相对 Wisp 路径“{path}”解析到页面 URL。",
  "errors.wisp.noScheme":
    "“{input}”缺少协议：请使用 ws://...、wss://...，或以“/”开头的相对路径。",
  "errors.wisp.invalidUrl":
    "“{input}”不是有效的 URL：请使用 ws://...、wss://...，或以“/”开头的相对路径。",
  "errors.wisp.badScheme": "Wisp 服务器必须使用 ws:// 或 wss://；不支持 {protocol}//。",
  "errors.distro.urlRequired": "请先输入 .erofs 或 .ext4 镜像的 URL。",
  "errors.distro.rangeHelp":
    "请通过支持 CORS 的主机提供该镜像，该主机需支持 HTTP Range 并返回 206 Partial Content，为当前页面发送 Access-Control-Allow-Origin，并设置 Access-Control-Expose-Headers: Content-Range, ETag, Last-Modified。",
  "errors.distro.fetchFailed":
    "无法获取“{url}”：{detail}。如果服务器可访问，很可能是 CORS 阻止了此页面：服务器必须为当前页面发送 Access-Control-Allow-Origin，并设置 Access-Control-Expose-Headers: Content-Range, ETag, Last-Modified。",
  "errors.distro.http200":
    "“{url}”返回了 HTTP 200 而非 206 Partial Content，说明服务器忽略了 HTTP Range 请求，镜像无法流式读取。{help}",
  "errors.distro.httpStatus":
    "“{url}”返回 HTTP {status}{statusText}；期望 206 Partial Content。{help}",
  "errors.distro.missingContentRange":
    "206 响应未暴露 Content-Range 响应头，因此无法确定镜像大小。请在服务器的 CORS 配置中将“Content-Range”加入 Access-Control-Expose-Headers（与 ETag、Last-Modified 并列）。",
  "errors.distro.badContentRange":
    "Content-Range 响应头“{header}”不以“/<总大小>”结尾，因此无法读取镜像大小。{help}",
  "errors.storage.noDocument": "downloadKwsparse() 需要浏览器 document 才能开始下载。",
  "errors.storage.noTemplate":
    "此内核包没有 unkernel.datadisk 模板，因此无法打开持久化 /data 磁盘。",
  "errors.storage.exportOpen":
    "无法打开已保存的数据盘以进行导出（{detail}）。如果它属于其他格式或其他镜像，请先重置已存储的数据盘。",
  "errors.storage.notPersistent":
    "数据盘不是持久化的（{notice}）；没有可导出的已保存内容。",
  "errors.storage.badImportInput":
    "importDataDiskFile() 需要 File、Blob、Uint8Array 或 ArrayBuffer。",
  "errors.files.listFailed": "无法列出 {path}：{reason}",
  "errors.files.listSignal": "目录列表脚本被信号 {signal} 终止",
  "errors.files.listStatus": "目录列表脚本以状态 {status} 退出",
  "errors.files.uploadCannotRead": "无法读取（不会复制文件夹）",
  "errors.files.uploadEnded": "Guest 程序已结束",
  "errors.files.programFailed": "Guest 程序执行失败",
  "errors.files.noPaths": "请至少选择一个 Guest 条目。",
  "errors.files.invalidName": "请输入不含斜杠或控制字符的名称，且名称不能为 . 或 ..。",
  "errors.files.nameTooLong": "名称的 UTF-8 长度不得超过 255 字节。",
  "errors.files.invalidEntryPath": "需要指向 Guest 根目录下某个条目的绝对路径：{path}",
  "errors.files.mkdirFailed": "无法创建目录 {path}：{reason}",
  "errors.files.renameExists": "{path} 处已有条目。",
  "errors.files.renameFailed": "无法重命名 {path}：{reason}",
  "errors.files.removeFailed": "无法删除所选条目：{reason}",
  "errors.files.textNotRegular": "此路径未指向普通文件：{path}",
  "errors.files.textTooLarge": "文本编辑器的大小上限为 {maxBytes} 字节。",
  "errors.files.textBinary": "{path} 含有 NUL 字节，无法作为文本打开。",
  "errors.files.textReadFailed": "无法读取 {path}：{reason}",
  "errors.files.textWriteFailed": "无法保存 {path}：{reason}"
} satisfies Record<MessageKey, string>;
