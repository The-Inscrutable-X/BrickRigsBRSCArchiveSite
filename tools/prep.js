/*
 * Injected into the page (and every frame) before load by single-file's
 * --browser-script. Strips Wix platform chrome that is not part of the site
 * itself, and nudges lazy content into the DOM before capture.
 */
(function () {
	"use strict";

	/*
	 * The Wix promo banner is deliberately left in place *during* capture and
	 * hidden afterwards by repair.css. It occupies 50px at the top of the
	 * window, and Wix sizes its full-bleed background images from the space
	 * that leaves: remove it here and every page is archived holding a photo
	 * cropped to the wrong aspect ratio.
	 */
	const KILL = [
		'iframe[src*="chat-widget-server"]',
		'div[data-testid="wix-ads"]'
	];

	function sweep() {
		// Provenance, and a check capture.mjs reads back: the viewport the page
		// was actually laid out at, which is not the same as the window size.
		if (window.top === window && document.documentElement) {
			document.documentElement.setAttribute(
				"data-archived-viewport",
				`${window.innerWidth}x${window.innerHeight}`
			);
		}
		stampYouTubeIds();
		for (const selector of KILL) {
			for (const node of document.querySelectorAll(selector)) {
				node.remove();
			}
		}
		// The chat bubble lives in a positioned wrapper that survives the
		// iframe removal and would otherwise leave an empty floating box.
		for (const frame of document.querySelectorAll("iframe")) {
			if ((frame.src || "").includes("chat-widget-server")) {
				(frame.closest('[id^="comp-"]') || frame).remove();
			}
		}
	}

	/*
	 * The Videos page is a Wix Video widget fronting a YouTube playlist. Its
	 * thumbnails are ordinary <img>/background images pointing at i.ytimg.com,
	 * which single-file will inline as base64 — taking the video ID with them.
	 * Stamping the ID onto the card before capture is what lets the archived
	 * page still know which video each tile is, so playback can be restored.
	 */
	const YT_THUMB = /i\.ytimg\.com\/vi\/([A-Za-z0-9_-]{11})\//;

	function stampYouTubeIds() {
		for (const node of document.querySelectorAll("*")) {
			if (node.dataset && node.dataset.archivedYoutube) continue;
			const candidates = [
				node.currentSrc,
				node.src,
				node.style && node.style.backgroundImage,
				node.getAttribute && node.getAttribute("style")
			];
			let id = null;
			for (const value of candidates) {
				const match = value && String(value).match(YT_THUMB);
				if (match) { id = match[1]; break; }
			}
			if (!id) continue;
			// Walk up to the clickable tile so the archived page has one
			// element per video rather than one per nested image layer.
			const card = node.closest('[data-hook="video-list-item"], [role="listitem"], li, [data-hook="player"]') || node;
			card.dataset.archivedYoutube = id;
			node.dataset.archivedYoutube = id;
		}
	}

	/*
	 * Several widgets — the blog's comment threads above all — only start
	 * loading once they are scrolled into view, and a headless capture never
	 * scrolls. Without this, posts were archived with their comments missing
	 * entirely; on the 9th competition post that meant losing a reader's
	 * comment and the screenshot attached to it.
	 *
	 * Two passes, because the page grows as the first pass fills it in.
	 */
	const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

	async function scrollEverythingIntoView() {
		for (let pass = 0; pass < 2; pass++) {
			const stride = Math.max(400, window.innerHeight * 0.75);
			for (let y = 0; y < document.documentElement.scrollHeight; y += stride) {
				window.scrollTo(0, y);
				await sleep(120);
			}
			window.scrollTo(0, document.documentElement.scrollHeight);
			await sleep(2500);
		}
		/*
		 * Return to the top and let it settle. Wix drives its parallax
		 * backgrounds from scroll events, and single-file serialises whatever
		 * transform is on the element at capture time — cut this short and every
		 * page is archived with its background frozen mid-scroll.
		 */
		window.scrollTo(0, 0);
		await sleep(3000);
		window.scrollTo(0, 0);
		await sleep(1500);
	}

	// Wix hydrates progressively, so one pass is not enough.
	const timer = setInterval(sweep, 250);
	setTimeout(() => clearInterval(timer), 60000);
	document.addEventListener("DOMContentLoaded", sweep);
	window.addEventListener("load", () => {
		sweep();
		// Only the top document scrolls; widget frames scroll with it.
		if (window.top === window) scrollEverythingIntoView();
	});
})();
