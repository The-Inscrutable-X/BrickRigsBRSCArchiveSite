/*
 * Post-processes the captured pages so the archive stands on its own:
 *
 *   1. Internal links that still point at wixsite.com are rewritten to the
 *      matching local file, so navigation works offline.
 *   2. Large base64 data: URIs inlined by single-file are lifted out into
 *      site/assets/ and deduplicated by content hash. The same logo, font and
 *      background image is embedded in all eleven pages; sharing them cuts the
 *      archive by roughly an order of magnitude and keeps git diffs readable.\n *   3. tools/revive.js is inlined into every page — see that file for what it\n *      restores, and why it cannot be a linked script.
 *
 * Usage: node tools/localize.mjs
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const SITE = join(ROOT, "site");
const ASSETS = join(SITE, "assets");

// Anything smaller than this stays inline: thousands of tiny icon files would
// cost more in filesystem overhead and noise than they save.
const MIN_EXTRACT_BYTES = 4096;

const EXT = {
	"image/png": "png", "image/jpeg": "jpg", "image/gif": "gif",
	"image/webp": "webp", "image/avif": "avif", "image/svg+xml": "svg",
	"image/x-icon": "ico", "image/vnd.microsoft.icon": "ico",
	"font/woff2": "woff2", "font/woff": "woff", "font/ttf": "ttf",
	"font/otf": "otf", "application/font-woff2": "woff2",
	"application/font-woff": "woff", "application/x-font-ttf": "ttf",
	"application/vnd.ms-fontobject": "eot", "video/mp4": "mp4",
	"video/webm": "webm", "audio/mpeg": "mp3", "text/css": "css"
};

const manifest = JSON.parse(await readFile(join(ROOT, "tools", "pages.json"), "utf8"));
const revive = await readFile(join(ROOT, "tools", "revive.js"), "utf8");
const repair = await readFile(join(ROOT, "tools", "repair.css"), "utf8");

// Map every form of the live URL onto the local file that replaces it.
const routes = new Map();
for (const page of manifest.pages) {
	const url = manifest.origin + page.path;
	for (const variant of [url, url + "/", url.replace("https://", "http://")]) {
		routes.set(variant, page.out);
	}
}

async function htmlFiles(dir) {
	const found = [];
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name !== "assets") found.push(...await htmlFiles(path));
		} else if (entry.name.endsWith(".html")) {
			found.push(path);
		}
	}
	return found;
}

await mkdir(ASSETS, { recursive: true });
const written = new Map();
const unmapped = new Map();
let extracted = 0;
let savedBytes = 0;

for (const file of await htmlFiles(SITE)) {
	let html = await readFile(file, "utf8");
	const before = html.length;
	const up = relative(dirname(file), SITE).replace(/\\/g, "/");
	const prefix = up ? up + "/" : "";

	// --- 1. lift out large data: URIs ---------------------------------------
	html = html.replace(
		/data:([\w.+-]+\/[\w.+-]+);base64,([A-Za-z0-9+/]+={0,2})/g,
		(match, mime, b64) => {
			if (match.length < MIN_EXTRACT_BYTES) return match;
			const buffer = Buffer.from(b64, "base64");
			const hash = createHash("sha256").update(buffer).digest("hex").slice(0, 16);
			const name = `${hash}.${EXT[mime.toLowerCase()] || "bin"}`;
			if (!written.has(name)) {
				written.set(name, buffer);
				extracted++;
			}
			savedBytes += match.length;
			return `${prefix}assets/${name}`;
		}
	);

	// --- 2. point internal links at the local copies -------------------------
	// single-file writes attributes unquoted wherever it can, so all three
	// quoting styles have to be recognised.
	const ATTR = /\b(href|src)=(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+))/g;
	html = html.replace(ATTR, (match, attr, dq, sq, bare) => {
		const url = dq ?? sq ?? bare ?? "";
		const target = routes.get(url) || routes.get(url.replace(/[?#].*$/, ""));
		if (target) return `${attr}="${prefix}${target}"`;
		if (url.startsWith(manifest.base)) {
			// An internal route we did not capture (member login, RSS feed...).
			unmapped.set(url, (unmapped.get(url) || 0) + 1);
		}
		return match;
	});

	// --- 3. hand the inert widgets their behaviour back ----------------------
	// single-file locks each page down with a strict CSP, which is worth
	// keeping: an archive should not be able to load code from anywhere. That
	// rules out a <script src>, so revive.js is inlined instead — 'unsafe-inline'
	// is already permitted, and it keeps every page self-contained.
	html = html.replace(/<style data-archive-repair>[\s\S]*?<\/style>/g, "");
	html = html.replace(/<script data-archive-revive>[\s\S]*?<\/script>/g, "");
	html += `<style data-archive-repair>${repair}</style>`;
	html += `<script data-archive-revive>${revive}</script>`;

	// The one hole punched in that CSP: YouTube frames, so the Videos page can
	// still play. Nothing else in the archive reaches the network.
	html = html.replace(/frame-src [^;"]*/g, "frame-src 'self' data: https://www.youtube-nocookie.com https://www.youtube.com");

	await writeFile(file, html);
	console.log(`  ${relative(SITE, file)}  ${(before / 1048576).toFixed(1)} -> ${(html.length / 1048576).toFixed(1)} MB`);
}

for (const [name, buffer] of written) {
	await writeFile(join(ASSETS, name), buffer);
}

console.log(`\n${extracted} unique assets written to site/assets/`);
console.log(`~${(savedBytes / 1048576).toFixed(0)} MB of inline base64 replaced by shared files.`);

if (unmapped.size) {
	console.log(`\nInternal links with no local page (${unmapped.size}):`);
	for (const [url, count] of [...unmapped].sort((a, b) => b[1] - a[1])) {
		console.log(`  ${count}x  ${url}`);
	}
}
