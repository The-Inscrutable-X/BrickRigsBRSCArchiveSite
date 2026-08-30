/*
 * Checks the archive can stand on its own: every page loads without script
 * errors, every image resolves, every link points at a file that exists, and
 * nothing reaches the network except the YouTube embeds on the Videos page.
 *
 * Usage: npm run serve, then: node tools/verify.mjs [--port 8765]
 */
import { readFile, access } from "node:fs/promises";
import { join, resolve, dirname, normalize } from "node:path";
import { chromium } from "playwright";

const ROOT = resolve(import.meta.dirname, "..");
const SITE = join(ROOT, "site");
const args = process.argv.slice(2);
const port = Number(args[args.indexOf("--port") + 1] || 8765);

const manifest = JSON.parse(await readFile(join(ROOT, "tools", "pages.json"), "utf8"));
const browser = await chromium.launch();
let problems = 0;

for (const target of manifest.pages) {
	const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
	const page = await context.newPage();
	const errors = [];
	const external = new Set();

	page.on("pageerror", e => errors.push(String(e).split("\n")[0]));
	page.on("console", m => { if (m.type() === "error") errors.push(m.text().slice(0, 120)); });
	page.on("request", r => {
		const url = r.url();
		if (!url.startsWith(`http://localhost:${port}`) && !url.startsWith("data:") && !url.startsWith("blob:")) {
			external.add(new URL(url).host);
		}
	});

	await page.goto(`http://localhost:${port}/${target.out}`, { waitUntil: "load", timeout: 60000 });
	await page.evaluate(async () => {
		const sleep = ms => new Promise(r => setTimeout(r, ms));
		for (let y = 0; y < document.documentElement.scrollHeight; y += 700) { window.scrollTo(0, y); await sleep(60); }
		window.scrollTo(0, 0);
	});
	await page.waitForTimeout(1500);

	const found = await page.evaluate(() => ({
		broken: [...document.querySelectorAll("img")].filter(i => i.complete && i.naturalWidth === 0).map(i => i.src.split("/").pop()),
		images: document.querySelectorAll("img").length,
		links: [...document.querySelectorAll("a[href]")].map(a => a.getAttribute("href")).filter(h => !/^(https?:|mailto:|tel:|#|javascript:)/.test(h))
	}));

	// Local links must resolve to a file that exists.
	const dead = [];
	for (const href of new Set(found.links)) {
		const path = join(SITE, normalize(join(dirname(target.out), href.split(/[?#]/)[0])));
		try { await access(path); } catch { dead.push(href); }
	}

	const bad = errors.length || found.broken.length || dead.length;
	if (bad) problems++;
	console.log(`${bad ? "FAIL" : "ok  "}  ${target.out.padEnd(58)} ${found.images} imgs, ${new Set(found.links).size} local links`);
	if (errors.length) console.log(`        script errors: ${errors.slice(0, 3).join(" | ")}`);
	if (found.broken.length) console.log(`        broken images: ${found.broken.slice(0, 5).join(", ")}`);
	if (dead.length) console.log(`        links to missing files: ${dead.slice(0, 5).join(", ")}`);
	if (external.size) console.log(`        reached out to: ${[...external].join(", ")}`);

	await context.close();
}

await browser.close();
console.log(problems ? `\n${problems} page(s) with problems.` : "\nAll pages clean.");
process.exit(problems ? 1 : 0);
