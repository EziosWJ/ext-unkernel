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

/** Put one file into `dir` (absolute; default ~/Downloads: see the top); resolves its absolute path. `onBytes`: bytes sent so far. */
export async function uploadFile(vm: KernelHandle, file: File, opts: { dir?: string; onBytes?: (sent: number) => void } = {}): Promise<string> {
	const name = guestName(file.name);
	const p = await vm.spawn("/bin/sh", ["-c", UPLOAD_SH, "sh", name, String(file.size), opts.dir ?? ""], { pty: false });
	let sent = 0;
	const count = new TransformStream<Uint8Array, Uint8Array>({
		transform(chunk, c) { sent += chunk.length; c.enqueue(chunk); opts.onBytes?.(sent); },
	});
	const feeding = file.stream().pipeThrough(count).pipeTo(p.stdin).then(() => null, (e: unknown) => {
		// A file that cannot be read (a folder): the script would wait for the rest.
		p.close().catch(() => {});
		return e as Error;
	});
	const [out, err, fed] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), feeding]);
	const end = await p.ended.catch(() => null);
	if (end?.type === "exit" && end.code === 0 && out) return out;
	const why = err.trim() || (fed?.name === "NotFoundError" || fed?.name === "NotReadableError" ? t("errors.files.uploadCannotRead") : fed?.message) || t("errors.files.uploadEnded");
	throw new Error(`${file.name}: ${why}`);
}

/** The guest's `paths` as one file for the host: a single file as it is, under its name; a folder or several as a .tar.gz. */
export async function readPaths(vm: KernelHandle, paths: readonly string[]): Promise<{ name: string; blob: Blob }> {
	const base = (p: string) => p.slice(p.lastIndexOf("/") + 1) || "root";
	const dir = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";
	const first = paths[0]!;
	const single = paths.length === 1 && (await vm.exec("test", ["-f", first])).exitCode === 0;
	const same = paths.every((p) => dir(p) === dir(first));
	const p = single
		? await vm.spawn("cat", ["--", first], { pty: false })
		: await vm.spawn("tar", ["-czf", "-", "-C", same ? dir(first) : "/", ...paths.map((f) => `./${same ? f.slice(f.lastIndexOf("/") + 1) : f.slice(1)}`)], { pty: false });
	p.stdin.close().catch(() => {});
	const [blob, err] = await Promise.all([new Response(p.stdout).blob(), new Response(p.stderr).text()]);
	const end = await p.ended;
	if (end.type !== "exit" || end.code !== 0) throw new Error(err.trim().split("\n")[0] || t("errors.files.programFailed"));
	return { name: single ? base(first) : paths.length === 1 ? `${base(first)}.tar.gz` : "files.tar.gz", blob };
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
