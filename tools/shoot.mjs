/*
 * Proof that the archive matches the original.
 *
 * Screenshots every page twice — once from the live Wix site, once from the
 * local copy — and reports the fraction of pixels that differ. Output lands in
 * archive/screenshots/{live,archive,diff}/ so a regression is visible, not just
 * a number.
 *
 * Usage: node tools/shoot.mjs [--width 1920] [--port 8765]
 *   (start the local server first: npm run serve)
 *   --only <substring> limits the run to matching pages.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { chromium } from "playwright";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";

const ROOT = resolve(import.meta.dirname, "..");
const SHOTS = join(ROOT, "archive", "screenshots");

const args = process.argv.slice(2);
const flag = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	return i === -1 ? fallback : args[i + 1];
};
const width = Number(flag("width", 1920));
const port = Number(flag("port", 8765));
const only = flag("only", null);

const manifest = JSON.parse(await readFile(join(ROOT, "tools", "pages.json"), "utf8"));
const browser = await chromium.launch();

async function shoot(url, file, hideWixChrome) {
	const context = await browser.newContext({ viewport: { width, height: 1080 } });
	const page = await context.newPage();
	// Wix pages poll in the background forever, so "networkidle" never fires and
	// waiting for it just burns the timeout. Wait for load, then settle.
	try {
		await page.goto(url, { waitUntil: "load", timeout: 60000 });
	} catch {
		await page.waitForTimeout(5000);
	}
	await page.waitForTimeout(2000);
	if (hideWixChrome) {
		// The live site carries Wix's promo banner and chat bubble; the archive
		// deliberately drops them, so hide them here to compare like with like.
		await page.addStyleTag({
			content: '#WIX_ADS, iframe[src*="chat-widget-server"] { display: none !important; }'
		});
	}
	// Mirror tools/prep.js: two scroll passes, so lazily-mounted widgets (blog
	// comments especially) are present in both shots and the comparison is fair.
	await page.evaluate(async () => {
		const sleep = ms => new Promise(r => setTimeout(r, ms));
		for (let pass = 0; pass < 2; pass++) {
			const stride = Math.max(400, window.innerHeight * 0.75);
			for (let y = 0; y < document.documentElement.scrollHeight; y += stride) {
				window.scrollTo(0, y);
				await sleep(120);
			}
			window.scrollTo(0, document.documentElement.scrollHeight);
			await sleep(2500);
		}
		window.scrollTo(0, 0);
	});
	await page.waitForTimeout(3000);
	await mkdir(dirname(file), { recursive: true });
	await page.screenshot({ path: file, fullPage: true });
	await context.close();
}

const targets = manifest.pages.filter(p => !only || p.path.includes(only));
console.log(`Comparing ${targets.length} page(s) at ${width}px wide\n`);

// Merge with any previous run so a filtered pass tops up the report rather
// than replacing it.
const reportPath = join(SHOTS, "report.json");
const previous = JSON.parse(await readFile(reportPath, "utf8").catch(() => "[]"));
const rows = previous.filter(r => !targets.some(t => t.out === r.page));

for (const p of targets) {
	const name = p.out.replace(/\//g, "__").replace(/\.html$/, "") + ".png";
	const live = join(SHOTS, "live", name);
	const copy = join(SHOTS, "archive", name);

	await shoot(manifest.origin + p.path, live, true);
	await shoot(`http://localhost:${port}/${p.out}`, copy, false);

	const a = PNG.sync.read(await readFile(live));
	const b = PNG.sync.read(await readFile(copy));
	const w = Math.min(a.width, b.width);
	const h = Math.min(a.height, b.height);

	const crop = (png) => {
		const out = new PNG({ width: w, height: h });
		PNG.bitblt(png, out, 0, 0, w, h, 0, 0);
		return out;
	};
	const ca = crop(a);
	const cb = crop(b);
	const diff = new PNG({ width: w, height: h });
	const changed = pixelmatch(ca.data, cb.data, diff.data, w, h, { threshold: 0.12 });

	await mkdir(join(SHOTS, "diff"), { recursive: true });
	await writeFile(join(SHOTS, "diff", name), PNG.sync.write(diff));

	const pct = (changed / (w * h)) * 100;
	rows.push({ page: p.out, live: `${a.width}x${a.height}`, copy: `${b.width}x${b.height}`, pct });
	console.log(`  ${p.out.padEnd(58)} ${pct.toFixed(2)}% differing  (live ${a.height}px / archive ${b.height}px tall)`);
}

await browser.close();
rows.sort((a, b) => a.page.localeCompare(b.page));
await writeFile(reportPath, JSON.stringify(rows, null, 2));
const worst = rows.reduce((m, r) => Math.max(m, r.pct), 0);
console.log(`\nWorst page: ${worst.toFixed(2)}% differing pixels. Report: archive/screenshots/report.json`);
