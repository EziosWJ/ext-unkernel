// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Pooya Parsa <pooya@pi0.io>
// Adapted from pithings/unkernel `web/src/upload.ts` (MIT) for ext-unkernel:
// the SDK type import replaces ./sdk.ts, the Wayland-only promptDir()/uriPaths()
// helpers are left out, and listDirectory()/parseDirectoryListing() add a
// POSIX/BusyBox compatible directory listing for the Guest file browser
// (spec 5.3). Only types are imported, so Node can run this module as it is.
//
// Files of the host put into the guest: each is streamed to a program's stdin
// (vm.spawn() on pipes), so a large one is never whole in page memory, and
// lands in ~/Downloads of the guest's default user, or in a given directory
// (the directory browser's current path), under its own name, or
// "name (2).ext" where that is taken: an upload never replaces a file. It is
// written to a hidden temporary file there first, checked for its size and
// linked to its name (renamed where the file system has no hard links), so a
// reader never sees a partial file; a failed or cut upload leaves nothing.
// readPaths() is the way back (a single file as it is, a folder or several as
// a .tar.gz).
import type { KernelHandle } from "unkernel/web";
import { t } from "../i18n/translate";

/** The longest name kept, UTF-8 bytes (ext4's limit is 255; " (999)" and the rest still fit). */
const NAME_MAX = 200;

/** Directory listings beyond this are refused instead of blowing up page memory. */
const MAX_LIST_BYTES = 8 * 1024 * 1024;

export const MAX_TEXT_EDIT_BYTES = 512 * 1024;

// Writes stdin ($2 bytes) as $1 into the directory $3 (default ~/Downloads, made), prints the path it got.
const UPLOAD_SH = `set -e
cd ~
if [ -z "$3" ]; then mkdir -p Downloads; fi
cd "\${3:-Downloads}"
t=$(mktemp ./.upload.XXXXXX)
trap 'rm -f "$t"' EXIT
trap 'exit 1' HUP INT TERM
cat > "$t"
size=$(stat -c %s "$t")
if [ "$size" != "$2" ]; then echo "got $size of $2 bytes" >&2; exit 1; fi
chmod 644 "$t"
case "$1" in
	?*.*) s=\${1%.*} e=.\${1##*.} ;;
	*) s=$1 e= ;;
esac
f=$1 n=1
until ln "$t" "./$f" 2>/dev/null; do
	if [ ! -e "./$f" ] && [ ! -L "./$f" ]; then mv "$t" "./$f"; break; fi
	if [ "$n" -ge 999 ]; then echo "$f (2) to ($n) exist" >&2; exit 1; fi
	n=$((n + 1))
	f="$s ($n)$e"
done
pwd=$(pwd)
printf '%s' "\${pwd%/}/$f"`;

const MKDIR_SH = 'mkdir -- "$1"';
const RENAME_SH = `src=$1 dst=$2
[ ! -e "$dst" ] && [ ! -L "$dst" ] || exit 2
mv -nT -- "$src" "$dst" || exit 1
[ ! -e "$src" ] && [ ! -L "$src" ] || exit 2`;
const REMOVE_SH = 'rm -rf -- "$@"';

const TEXT_SIZE_SH = `[ -f "$1" ] || exit 2
stat -L -c %s -- "$1" 2>/dev/null || wc -c < "$1"`;

const WRITE_TEXT_SH = `set -e
case "$1" in
	*/*) dir=\${1%/*}; dir=\${dir:-/} ;;
	*) dir=. ;;
esac
t=$(mktemp -- "\${dir%/}/.write.XXXXXX")
trap 'rm -f -- "$t"' EXIT
trap 'exit 1' HUP INT TERM
cat > "$t"
size=$(stat -c %s -- "$t" 2>/dev/null || wc -c < "$t")
[ "$size" -eq "$2" ]
if [ -e "$1" ] || [ -L "$1" ]; then
	[ -f "$1" ]
	mode=$(stat -L -c %a -- "$1")
	chmod -- "$mode" "$t"
fi
mv -fT -- "$t" "$1"`;

/** A host file's name as one path component of the guest. */
export function guestName(name: string): string {
	// No separators or control characters (a newline would split a uri-list or a pasted line).
	let s = name.replace(/[/\u0000-\u001f\u007f]/g, "_").trim();
	if (s === "" || s === "." || s === "..") s = "file";
	if (new TextEncoder().encode(s).length <= NAME_MAX) return s;
	const dot = s.lastIndexOf("."), ext = dot > 0 && s.length - dot <= 16 ? s.slice(dot) : "";
	let stem = ext ? s.slice(0, dot) : s;
	while (new TextEncoder().encode(stem + ext).length > NAME_MAX) stem = [...stem].slice(0, -1).join("");
	return stem + ext;
}

/** Single-quoted for a shell where it needs to be (a path typed at a prompt). */
export const shellQuote = (s: string): string => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

export function createAbortError(message = "Aborted"): Error {
	const error = new Error(message);
	error.name = "AbortError";
	return error;
}

function checkAborted(signal?: AbortSignal): void {
	if (signal?.aborted) throw createAbortError();
}

async function withAbort<T>(signal: AbortSignal | undefined, run: () => Promise<T>, cancel?: () => void): Promise<T> {
	checkAborted(signal);
	if (!signal) return run();
	let onAbort!: () => void;
	const aborted = new Promise<never>((_, reject) => {
		onAbort = () => {
			cancel?.();
			reject(createAbortError());
		};
	});
	signal.addEventListener("abort", onAbort);
	try {
		return await Promise.race([run(), aborted]);
	} finally {
		signal.removeEventListener("abort", onAbort);
	}
}

function spawnFileProcess(vm: KernelHandle, program: string, args: string[]) {
	return vm.spawn(program, args, { pty: false });
}

type FileProcess = Awaited<ReturnType<typeof spawnFileProcess>>;

async function withFileProcess<T>(
	spawn: () => Promise<FileProcess>,
	signal: AbortSignal | undefined,
	run: (p: FileProcess) => Promise<T>,
): Promise<T> {
	let p: FileProcess | undefined;
	const close = () => {
		p?.close().catch(() => {});
		p = undefined;
	};
	return withAbort(signal, async () => {
		p = await spawn();
		try {
			checkAborted(signal);
			return await run(p);
		} catch (error) {
			close();
			throw error;
		}
	}, close);
}

async function sendInput(p: FileProcess, input: ReadableStream<Uint8Array>, signal?: AbortSignal) {
	const feeding = input.pipeTo(p.stdin, { signal }).then(() => null, (error: Error) => {
		// A browser file that cannot be read (for example a folder) leaves the guest waiting for input.
		if (!signal?.aborted) p.close().catch(() => {});
		return error;
	});
	const [out, err, fed] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), feeding]);
	const end = await p.ended.catch(() => null);
	return { out, err, fed, end };
}

async function readOutput(
	p: FileProcess,
	signal: AbortSignal | undefined,
	onChunk: (chunk: Uint8Array) => void,
): Promise<void> {
	const reader = p.stdout.getReader();
	const cancel = () => { reader.cancel().catch(() => {}); };
	signal?.addEventListener("abort", cancel);
	p.stdin.close().catch(() => {});
	try {
		const [err] = await Promise.all([new Response(p.stderr).text(), (async () => {
			while (true) {
				const { done, value } = await reader.read();
				checkAborted(signal);
				if (done) break;
				onChunk(value);
			}
		})()]);
		const end = await p.ended;
		if (end.type !== "exit" || end.code !== 0) {
			throw new Error(firstLine(err) || t("errors.files.programFailed"));
		}
	} finally {
		signal?.removeEventListener("abort", cancel);
		cancel();
		reader.releaseLock();
	}
}

function firstLine(text: string): string {
	return text.trim().split("\n")[0] ?? "";
}

/** Put one file into `dir` (absolute; default ~/Downloads: see the top); resolves its absolute path. `onBytes`: bytes sent so far. */
export async function uploadFile(vm: KernelHandle, file: File, opts: { dir?: string; onBytes?: (sent: number) => void; signal?: AbortSignal } = {}): Promise<string> {
	checkAborted(opts.signal);
	const name = guestName(file.name);
	return withFileProcess(
		() => spawnFileProcess(vm, "/bin/sh", ["-c", UPLOAD_SH, "sh", name, String(file.size), opts.dir ?? ""]),
		opts.signal,
		async (p) => {
			let sent = 0;
			const count = new TransformStream<Uint8Array, Uint8Array>({
				transform(chunk, controller) {
					sent += chunk.byteLength;
					controller.enqueue(chunk);
					opts.onBytes?.(sent);
				},
			});
			const { out, err, fed, end } = await sendInput(p, file.stream().pipeThrough(count), opts.signal);
			if (end?.type === "exit" && end.code === 0 && out) return out;
			const why = err.trim() || (fed?.name === "NotFoundError" || fed?.name === "NotReadableError" ? t("errors.files.uploadCannotRead") : fed?.message) || t("errors.files.uploadEnded");
			throw new Error(`${file.name}: ${why}`);
		},
	);
}

/** The guest's `paths` as one file for the host: a single file as it is, under its name; a folder or several as a .tar.gz. */
export async function readPaths(
	vm: KernelHandle,
	paths: readonly string[],
	opts: { onBytes?: (received: number) => void; signal?: AbortSignal } = {},
): Promise<{ name: string; blob: Blob }> {
	checkAborted(opts.signal);
	if (paths.length === 0) throw new Error(t("errors.files.noPaths"));
	const first = paths[0]!;
	const testArgs = ["-f", first];
	const single = paths.length === 1 && (await withAbort(opts.signal,
		() => opts.signal ? vm.exec("test", testArgs, { signal: opts.signal }) : vm.exec("test", testArgs),
	)).exitCode === 0;
	const same = paths.every((path) => parentPath(path) === parentPath(first));
	const chunks: Uint8Array<ArrayBuffer>[] = [];
	let received = 0;
	await withFileProcess(
		() => single
			? spawnFileProcess(vm, "cat", ["--", first])
			: spawnFileProcess(vm, "tar", ["-czf", "-", "-C", same ? parentPath(first) : "/", ...paths.map((path) => `./${same ? entryBase(path) : path.slice(1)}`)]),
		opts.signal,
		(p) => readOutput(p, opts.signal, (chunk) => {
			chunks.push(new Uint8Array(chunk));
			received += chunk.byteLength;
			opts.onBytes?.(received);
		}),
	);
	const base = entryBase(first) || "root";
	return { name: single ? base : paths.length === 1 ? `${base}.tar.gz` : "files.tar.gz", blob: new Blob(chunks) };
}

function entryBase(path: string): string {
	return path.slice(path.lastIndexOf("/") + 1);
}

function parentPath(path: string): string {
	return path.slice(0, path.lastIndexOf("/")) || "/";
}

export function validateEntryName(name: string): string {
	const trimmed = name.trim();
	if (!trimmed || trimmed === "." || trimmed === ".." || /[/\u0000-\u001f\u007f]/.test(trimmed)) {
		throw new Error(t("errors.files.invalidName"));
	}
	if (new TextEncoder().encode(trimmed).byteLength > 255) {
		throw new Error(t("errors.files.nameTooLong"));
	}
	return trimmed;
}

function nonRootPath(path: string): string {
	const trimmed = path.replace(/\/+$/, "");
	const name = entryBase(trimmed);
	if (!trimmed.startsWith("/") || name === "." || name === ".." || trimmed.includes("\0")) {
		throw new Error(t("errors.files.invalidEntryPath", { path }));
	}
	return trimmed;
}

export async function createDirectory(vm: KernelHandle, parentDir: string, name: string): Promise<string> {
	const target = joinGuestPath(parentDir, validateEntryName(name));
	const result = await vm.exec("/bin/sh", ["-c", MKDIR_SH, "sh", target]);
	if (result.exitCode !== 0) {
		throw new Error(t("errors.files.mkdirFailed", { path: target, reason: firstLine(result.stderr) || t("errors.files.programFailed") }));
	}
	return target;
}

export async function renameEntry(vm: KernelHandle, oldPath: string, newName: string): Promise<string> {
	const src = nonRootPath(oldPath);
	const name = validateEntryName(newName);
	if (name === entryBase(src)) return oldPath;
	const dst = joinGuestPath(parentPath(src), name);
	const result = await vm.exec("/bin/sh", ["-c", RENAME_SH, "sh", src, dst]);
	if (result.exitCode === 2) throw new Error(t("errors.files.renameExists", { path: dst }));
	if (result.exitCode !== 0) {
		throw new Error(t("errors.files.renameFailed", { path: src, reason: firstLine(result.stderr) || t("errors.files.programFailed") }));
	}
	return dst;
}

export async function removeEntries(vm: KernelHandle, paths: readonly string[]): Promise<void> {
	if (paths.length === 0) throw new Error(t("errors.files.noPaths"));
	const result = await vm.exec("/bin/sh", ["-c", REMOVE_SH, "sh", ...paths.map(nonRootPath)]);
	if (result.exitCode !== 0) {
		throw new Error(t("errors.files.removeFailed", { reason: firstLine(result.stderr) || t("errors.files.programFailed") }));
	}
}

function textSizeError(maxBytes: number): Error {
	return new Error(t("errors.files.textTooLarge", { maxBytes }));
}

export async function readTextFile(
	vm: KernelHandle,
	path: string,
	{ maxBytes = MAX_TEXT_EDIT_BYTES, signal }: { maxBytes?: number; signal?: AbortSignal } = {},
): Promise<{ text: string; size: number }> {
	const result = await withAbort(signal, () => vm.exec("/bin/sh", ["-c", TEXT_SIZE_SH, "sh", path], { maxBuffer: 4096, signal }));
	if (result.exitCode === 2) throw new Error(t("errors.files.textNotRegular", { path }));
	const size = Number(result.stdout.trim());
	if (result.exitCode !== 0 || !/^\d+$/.test(result.stdout.trim())) {
		throw new Error(t("errors.files.textReadFailed", { path, reason: firstLine(result.stderr) || t("errors.files.programFailed") }));
	}
	if (size > maxBytes) throw textSizeError(maxBytes);

	const chunks: Uint8Array[] = [];
	let received = 0;
	await withFileProcess(
		() => spawnFileProcess(vm, "cat", ["--", path]),
		signal,
		(p) => readOutput(p, signal, (chunk) => {
			received += chunk.byteLength;
			if (received > maxBytes) throw textSizeError(maxBytes);
			if (chunk.includes(0)) throw new Error(t("errors.files.textBinary", { path }));
			chunks.push(chunk);
		}),
	);
	const bytes = new Uint8Array(received);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return { text: new TextDecoder("utf-8", { ignoreBOM: false }).decode(bytes), size: bytes.byteLength };
}

export async function writeTextFile(
	vm: KernelHandle,
	path: string,
	text: string,
	{ maxBytes = MAX_TEXT_EDIT_BYTES, signal }: { maxBytes?: number; signal?: AbortSignal } = {},
): Promise<{ size: number }> {
	checkAborted(signal);
	const bytes = new TextEncoder().encode(text);
	const size = bytes.byteLength;
	if (size > maxBytes) throw textSizeError(maxBytes);

	return withFileProcess(
		() => spawnFileProcess(vm, "/bin/sh", ["-c", WRITE_TEXT_SH, "sh", path, String(size)]),
		signal,
		async (p) => {
			const { err, fed, end } = await sendInput(p, new Blob([bytes]).stream(), signal);
			if (fed || end?.type !== "exit" || end.code !== 0) {
				throw new Error(t("errors.files.textWriteFailed", { path, reason: firstLine(err) || fed?.message || t("errors.files.programFailed") }));
			}
			return { size };
		},
	);
}

/** One entry of a guest directory, as the file browser shows it. */
export interface DirectoryEntry {
	/** The last path component (never "." or ".."). */
	name: string;
	/** Its absolute guest path (dir + name). */
	path: string;
	kind: "file" | "dir" | "symlink" | "other";
	/** Bytes (0 when the guest cannot tell; directories report their own size). */
	size: number;
	/** Modification time, epoch seconds (UTC) as `stat %Y` prints it; null when unknown. */
	mtime: number | null;
}

export interface ListDirectoryOptions {
	/** Include dot files (and dot directories). Default false, as `ls` without -a. */
	showHidden?: boolean;
}

// Prints one "kind<TAB>size<TAB>mtime<TAB>name" line per directory entry.
// POSIX sh and BusyBox only: no GNU-only flags and no parsing of localised
// `ls -l` text. `stat -c` (GNU coreutils and BusyBox both have it) gives size
// and mtime in one call; where it is missing or rejects the format, the
// fallback uses `wc -c` and `date -r` instead (size 0 for non-regular files).
// `$1` is the directory, `$2` "1" to include dot files. Paths are always
// passed as "$d"/… so a name starting with "-" is not read as an option, and
// every name is quoted, so spaces, globs and quotes arrive intact.
// Limitation: a name containing a newline cannot be one line; the reader
// drops such a line instead of showing a wrong entry.
const LIST_DIR_SH = `set -u
d=$1
hidden=\${2:-0}
[ -d "$d" ] || { echo "not a directory: $d" >&2; exit 1; }

if stat -c '%s %Y' "$d" >/dev/null 2>&1; then stat_ok=1; else stat_ok=0; fi

show() {
	f=$1
	n=\${f##*/}
	case $n in '' | . | ..) return 0 ;; esac
	if [ -h "$f" ]; then k=symlink
	elif [ -d "$f" ]; then k=dir
	elif [ -f "$f" ]; then k=file
	else k=other
	fi
	size='' mtime=''
	if [ "$stat_ok" = 1 ]; then
		m=$(stat -c '%s %Y' "$f" 2>/dev/null) || m=''
		if [ -n "$m" ]; then
			set -- $m
			size=\${1:-} mtime=\${2:-}
		fi
	else
		if [ "$k" = file ]; then size=$(wc -c <"$f" 2>/dev/null); else size=0; fi
		size=$(printf '%s' "\${size:-0}" | tr -cd '0-9')
		mtime=$(date -r "$f" +%s 2>/dev/null) || mtime=''
	fi
	printf '%s\\t%s\\t%s\\t%s\\n' "$k" "\${size:-0}" "\${mtime:-}" "$n"
}

for f in "$d"/*; do
	[ -e "$f" ] || [ -h "$f" ] || continue
	show "$f"
done
if [ "$hidden" = 1 ]; then
	for f in "$d"/.[!.]* "$d"/..?*; do
		[ -e "$f" ] || [ -h "$f" ] || continue
		show "$f"
	done
fi
exit 0`;

const KIND_ORDER: Record<DirectoryEntry["kind"], number> = { dir: 0, file: 1, symlink: 1, other: 1 };

/** "a.txt" before "B.txt" without depending on the page's locale, then by raw bytes. */
function compareNames(a: string, b: string): number {
	const al = a.toLowerCase();
	const bl = b.toLowerCase();
	if (al !== bl) return al < bl ? -1 : 1;
	return a < b ? -1 : a > b ? 1 : 0;
}

/** Absolute guest path of `name` inside `dir` (no trailing slash kept, "/" handled). */
function joinGuestPath(dir: string, name: string): string {
	if (dir === "/") return `/${name}`;
	return `${dir.replace(/\/+$/, "")}/${name}`;
}

/** The path the listing script gets: trimmed, without trailing slashes (except "/"). */
function guestDir(dir: string): string {
	const trimmed = typeof dir === "string" ? dir.trim() : "";
	if (!trimmed) throw new TypeError("listDirectory() needs a guest directory path.");
	if (trimmed === "/") return "/";
	return trimmed.replace(/\/+$/, "");
}

/**
 * Parse the output of LIST_DIR_SH into entries: dirs first, then the rest,
 * each group alphabetical (case-insensitive). Malformed lines (a partial
 * line, an unknown kind, a "/" or ".." in the name) are skipped, and a
 * repeated name keeps only its first entry.
 */
export function parseDirectoryListing(stdout: string, dir: string): DirectoryEntry[] {
	const target = dir === "/" ? "/" : dir.replace(/\/+$/, "");
	const entries: DirectoryEntry[] = [];
	const seen = new Set<string>();
	for (const raw of stdout.split("\n")) {
		const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
		if (!line) continue;
		const first = line.indexOf("\t");
		if (first < 0) continue;
		const second = line.indexOf("\t", first + 1);
		if (second < 0) continue;
		const third = line.indexOf("\t", second + 1);
		if (third < 0) continue;
		const rawKind = line.slice(0, first);
		const sizeText = line.slice(first + 1, second);
		const mtimeText = line.slice(second + 1, third);
		const name = line.slice(third + 1); // tabs inside the name stay
		if (!name || name === "." || name === ".." || name.includes("/")) continue;
		if (rawKind !== "file" && rawKind !== "dir" && rawKind !== "symlink" && rawKind !== "other") continue;
		const path = joinGuestPath(target, name);
		if (seen.has(path)) continue;
		seen.add(path);
		const size = Number.parseInt(sizeText, 10);
		const mtime = Number.parseInt(mtimeText, 10);
		entries.push({
			name,
			path,
			kind: rawKind,
			size: Number.isFinite(size) && size >= 0 ? size : 0,
			mtime: Number.isFinite(mtime) ? mtime : null,
		});
	}
	entries.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || compareNames(a.name, b.name));
	return entries;
}

/**
 * List a guest directory (absolute, or relative to the default user's home)
 * through one `vm.exec` shell script: structured lines, no `ls -l` parsing,
 * safe for spaces, tabs and quotes in names. Throws with the guest's message
 * when the directory cannot be read.
 */
export async function listDirectory(vm: KernelHandle, dir: string, opts: ListDirectoryOptions = {}): Promise<DirectoryEntry[]> {
	const target = guestDir(dir);
	const result = await vm.exec(
		"/bin/sh",
		["-c", LIST_DIR_SH, "sh", target, opts.showHidden ? "1" : "0"],
		{ maxBuffer: MAX_LIST_BYTES },
	);
	if (result.exitCode !== 0) {
		const why =
			result.stderr.trim().split("\n")[0] ||
			(result.signal !== null
				? t("errors.files.listSignal", { signal: String(result.signal) })
				: t("errors.files.listStatus", { status: String(result.exitCode) }));
		throw new Error(t("errors.files.listFailed", { path: target, reason: why }));
	}
	return parseDirectoryListing(result.stdout, target);
}
