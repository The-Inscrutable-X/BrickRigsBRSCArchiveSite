/*
 * Renders every page of the live Wix site in headless Chromium and freezes the
 * result — DOM, CSS, fonts, images — into one self-contained HTML file per page.
 *
 * Usage: node tools/capture.mjs [--width 1920] [--only <substring>]
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { chromium } from "playwright";

const run = promisify(execFile);
const ROOT = resolve(import.meta.dirname, "..");
const TOOLS = join(ROOT, "tools");
// The archive is the repository root: GitHub Pages serves a branch's root
// directly, so the pages have to sit where Pages looks for them.
const SITE = ROOT;

const args = process.argv.slice(2);
const flag = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	return i === -1 ? fallback : args[i + 1];
};

const width = flag("width", "1920");
const height = flag("height", "1080");

/*
 * --browser-width/--browser-height size the browser *window*, not the viewport:
 * at 1920x1080 the page is actually laid out at 1920x993. That matters more
 * than it sounds. Wix picks which crop of a background photo to download from
 * the element's height, so a 993px viewport had the archive inlining a 1600x828
 * crop where the live site serves 1600x900 — the same photo, framed differently
 * across the full width of every page. Each capture verifies the viewport it
 * actually got and warns if this correction ever stops being right.
 */
const WINDOW_CHROME_HEIGHT = 87;
const windowHeight = String(Number(height) + WINDOW_CHROME_HEIGHT);
const only = flag("only", null);
const ATTEMPTS = Number(flag("attempts", 3));

// A real page comes out at several MB. Anything much smaller means the capture
// ran before Wix finished rendering and should not be kept.
const MIN_PAGE_BYTES = 500 * 1024;

const manifest = JSON.parse(await readFile(join(TOOLS, "pages.json"), "utf8"));
const singleFile = join(ROOT, "node_modules", ".bin", "single-file");

// single-file looks for a system Chrome; point it at the one Playwright manages
// so the capture is reproducible on any machine that ran `npm install`.
const executablePath = chromium.executablePath();

// Wrap repair.css in a script so it can be injected at document start; there is
// no "stylesheet before load" option, only "script before load".
const INJECTOR = join(TOOLS, ".repair-inject.js");
await writeFile(INJECTOR, `(function () {
	const css = ${JSON.stringify(await readFile(join(TOOLS, "repair.css"), "utf8"))};
	function inject() {
		if (document.getElementById("archive-repair")) return;
		const style = document.createElement("style");
		style.id = "archive-repair";
		style.textContent = css;
		(document.head || document.documentElement).appendChild(style);
	}
	inject();
	document.addEventListener("readystatechange", inject);
	document.addEventListener("DOMContentLoaded", inject);
})();`);

const targets = manifest.pages.filter(p => !only || p.path.includes(only));
console.log(`Capturing ${targets.length} page(s) at ${width}x${height}\n`);

let failures = 0;
let viewportMismatch = false;
for (const page of targets) {
	const url = manifest.origin + page.path;
	const out = join(SITE, page.out);
	await mkdir(dirname(out), { recursive: true });

	const options = [
		url,
		out,
		`--browser-executable-path=${executablePath}`,
		`--browser-width=${width}`,
		`--browser-height=${windowHeight}`,
		"--browser-wait-until=networkIdle",
		// Long enough for tools/prep.js to scroll the page, page through the
		// video list collecting every card, and let it all settle.
		"--browser-wait-delay=38000",
		"--browser-load-max-time=120000",
		"--browser-capture-max-time=180000",
		`--browser-script=${join(TOOLS, "prep.js")}`,
		// repair.css, injected before the page loads rather than after. Wix picks
		// which crop of a background photo to download from the element's height at
		// first layout: applying the fix afterwards left the archive holding a
		// 1600x828 crop where the live site serves 1600x900, and object-fit then
		// framed the photo differently.
		`--browser-script=${INJECTOR}`,
		// Fidelity: keep everything Wix's stylesheets might reach for. The
		// defaults prune aggressively, which is wrong when the goal is an
		// exact visual copy rather than a small file.
		"--self-extracting-archive=false",
		"--remove-hidden-elements=false",
		"--remove-unused-styles=false",
		"--remove-unused-fonts=false",
		"--remove-alternative-fonts=false",
		"--remove-alternative-medias=false",
		"--remove-alternative-images=false",
		"--remove-no-script-tags=false",
		"--block-videos=false",
		"--block-audios=false",
		"--load-deferred-images=true",
		"--load-deferred-images-dispatch-scroll-event=true",
		"--load-deferred-images-max-idle-time=6000",
		"--group-duplicate-images=true",
		"--errors-traces-disabled=true",
		// Without this, re-running the capture writes "page (2).html" instead of
		// refreshing the existing snapshot.
		"--filename-conflict-action=overwrite"
	];

	process.stdout.write(`  ${page.path} -> site/${page.out} ... `);

	// single-file occasionally exits 0 without writing anything when Wix is slow
	// to settle, so treat a missing file as a failure and try again.
	let lastError = null;
	let bytes = 0;
	for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
		try {
			await run(singleFile, options, {
				cwd: ROOT,
				maxBuffer: 256 * 1024 * 1024,
				timeout: 300000
			});
			bytes = (await readFile(out)).length;
			if (bytes > MIN_PAGE_BYTES) break;
			lastError = new Error(`only ${bytes} bytes written`);
		} catch (error) {
			lastError = error;
		}
		bytes = 0;
		if (attempt < ATTEMPTS) {
			process.stdout.write(`retry ${attempt} ... `);
			await new Promise(resolve => setTimeout(resolve, 5000 * attempt));
		}
	}

	if (bytes) {
		const html = await readFile(out, "utf8");
		const seen = html.match(/data-archived-viewport="?(\d+x\d+)/)?.[1];
		const wanted = `${width}x${height}`;
		console.log(`${(bytes / 1024 / 1024).toFixed(1)} MB${seen === wanted ? "" : `  [viewport ${seen}, wanted ${wanted}]`}`);
		if (seen && seen !== wanted) viewportMismatch = true;
	} else {
		failures++;
		console.log("FAILED");
		console.log(`    ${(lastError?.stderr || lastError?.message || "unknown").trim().split("\n").slice(0, 3).join("\n    ")}`);
	}
}

console.log(`\nDone. ${targets.length - failures}/${targets.length} captured.`);
if (viewportMismatch) {
	console.log(`\nWARNING: pages were laid out at a viewport other than ${width}x${height}.`);
	console.log(`Adjust WINDOW_CHROME_HEIGHT in this file and re-capture.`);
}
process.exit(failures ? 1 : 0);
