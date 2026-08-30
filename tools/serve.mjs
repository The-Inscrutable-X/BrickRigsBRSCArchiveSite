/* Minimal static server for previewing the preserved site locally, laid out
   the same way GitHub Pages serves it. */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";

// Serves the repository root, which is exactly what GitHub Pages serves.
const ROOT = resolve(import.meta.dirname, "..");
const PORT = Number(process.env.PORT || 8765);
const TYPES = {
	".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
	".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg",
	".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
	".avif": "image/avif", ".svg": "image/svg+xml", ".ico": "image/x-icon",
	".mp4": "video/mp4", ".webm": "video/webm", ".woff": "font/woff",
	".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf"
};

createServer(async (req, res) => {
	let rel = decodeURIComponent(req.url.split("?")[0]);
	if (rel.endsWith("/")) rel += "index.html";
	const path = join(ROOT, normalize(rel).replace(/^(\.\.[/\\])+/, ""));
	try {
		let file = path;
		if ((await stat(file).catch(() => null))?.isDirectory()) file = join(file, "index.html");
		else if (!extname(file)) file += ".html";
		const body = await readFile(file);
		res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
		res.end(body);
	} catch {
		res.writeHead(404, { "content-type": "text/plain" });
		res.end("404");
	}
}).listen(PORT, () => console.log(`serving the archive at http://localhost:${PORT}`));
