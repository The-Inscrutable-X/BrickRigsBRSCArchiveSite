/*
 * The captured pages are a frozen snapshot: single-file strips all of Wix's
 * JavaScript, which is what makes the archive stable and self-contained, but it
 * also means widgets that needed scripting arrive inert. Every slide, caption
 * and image is present in the DOM — this file just gives the interactive parts
 * their behaviour back, in about a hundred lines instead of Wix's several MB.
 *
 * Nothing here talks to the network. Edit freely; it is the only hand-written
 * script in the archive.
 */
(function () {
	"use strict";

	/* --- Pro Gallery sliders ------------------------------------------------
	 * Wix lays the slides out edge to edge inside a horizontally scrolling
	 * container and moves it with JS. The container is still scrollable, so the
	 * arrows only need to page through it. The "next" arrow survives capture;
	 * the "previous" one does not, because it is hidden on the first slide, so
	 * we mirror the surviving button to get a pixel-identical twin.
	 */
	function reviveGalleries() {
		for (const scroller of document.querySelectorAll('[id^="gallery-horizontal-scroll"]')) {
			const frame = scroller.closest(".pro-gallery.slider") || scroller.parentElement;
			if (!frame || frame.dataset.revived) continue;
			frame.dataset.revived = "1";

			const next = frame.querySelector('[data-hook="nav-arrow-next"]');
			if (!next) continue;

			const prev = next.cloneNode(true);
			prev.setAttribute("data-hook", "nav-arrow-prev");
			prev.setAttribute("aria-label", "Previous Item");
			prev.style.right = "";
			prev.style.left = next.style.right || "23px";
			const glyph = prev.querySelector("svg");
			if (glyph) glyph.style.transform = "scaleX(-1) scale(1)";
			next.parentElement.insertBefore(prev, next);

			const page = () => scroller.clientWidth || 980;

			/*
			 * The track is a scroll-snap container, and Chrome silently drops
			 * `behavior: "smooth"` on those — the scroll simply never happens.
			 * Animating by hand sidesteps snapping and lands exactly on a slide
			 * boundary.
			 *
			 * Driven by a timer rather than requestAnimationFrame: rAF is
			 * throttled to a standstill in backgrounded and embedded contexts,
			 * where the arrows would then do nothing at all. The final position
			 * is assigned outright, so the slide arrives even if every
			 * intermediate tick is dropped.
			 */
			let animation = null;
			const slide = direction => {
				const step = page();
				const limit = scroller.scrollWidth - scroller.clientWidth;
				const from = scroller.scrollLeft;
				const to = Math.max(0, Math.min(limit, Math.round(from / step) * step + direction * step));
				if (to === from) return;

				clearInterval(animation);
				const DURATION = 380;
				const started = Date.now();
				animation = setInterval(() => {
					const t = Math.min(1, (Date.now() - started) / DURATION);
					const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
					scroller.scrollLeft = from + (to - from) * eased;
					if (t >= 1) {
						clearInterval(animation);
						scroller.scrollLeft = to;
						sync();
					}
				}, 16);
			};

			next.addEventListener("click", event => { event.preventDefault(); slide(1); });
			prev.addEventListener("click", event => { event.preventDefault(); slide(-1); });

			// Hide whichever arrow points at nothing, the way the live site did.
			function sync() {
				const max = scroller.scrollWidth - scroller.clientWidth;
				prev.style.visibility = scroller.scrollLeft > 4 ? "" : "hidden";
				next.style.visibility = scroller.scrollLeft < max - 4 ? "" : "hidden";
			}
			scroller.addEventListener("scroll", sync, { passive: true });
			sync();

			frame.tabIndex = frame.tabIndex < 0 ? 0 : frame.tabIndex;
			frame.addEventListener("keydown", event => {
				if (event.key === "ArrowRight") { event.preventDefault(); slide(1); }
				if (event.key === "ArrowLeft") { event.preventDefault(); slide(-1); }
			});
		}
	}

	/* --- Video playback ------------------------------------------------------
	 * The Videos page fronts a YouTube playlist, so the recordings themselves
	 * were never Wix's to lose. tools/prep.js stamped each tile with its video
	 * ID during capture; clicking one swaps a YouTube embed into the player,
	 * which is what the live widget did.
	 *
	 * This is the one part of the archive that reaches the network. If YouTube
	 * is unreachable — or those videos ever come down — the page still shows
	 * every thumbnail, title and description exactly as it looked.
	 */
	function playerFrame(id) {
		const frame = document.createElement("iframe");
		frame.src = `https://www.youtube-nocookie.com/embed/${id}?rel=0&autoplay=1`;
		frame.title = "YouTube video player";
		frame.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
		frame.allowFullscreen = true;
		frame.referrerPolicy = "strict-origin-when-cross-origin";
		frame.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0;background:#000";
		return frame;
	}

	function reviveVideos() {
		const stage = document.querySelector('[data-hook="player"]')
			|| document.querySelector("[data-archived-youtube]")?.closest('[data-hook="player-overlay"]');
		if (!stage) return;

		const play = id => {
			if (!id) return;

			/*
			 * The live player swaps the whole stage for the embed. Appending to
			 * it instead left the frozen thumbnail and its play-button overlay
			 * sitting on top of the video, so the first click only ever looked
			 * like it had done nothing. Pin the height first: once the poster is
			 * hidden there is nothing left to hold the stage open.
			 */
			const height = stage.getBoundingClientRect().height;
			if (height) stage.style.height = `${height}px`;
			if (getComputedStyle(stage).position === "static") stage.style.position = "relative";
			// Wix leaves its own empty <iframe> nested inside the stage; drop every
			// frame in there, not just the direct children, or it lingers behind
			// the embed and shadows it in the DOM.
			for (const frame of stage.querySelectorAll("iframe")) frame.remove();
			for (const child of [...stage.children]) child.style.display = "none";
			stage.appendChild(playerFrame(id));
		};

		const tiles = document.querySelectorAll("[data-archived-youtube]");
		for (const tile of tiles) {
			if (tile.dataset.revived) continue;
			tile.dataset.revived = "1";
			tile.style.cursor = "pointer";
			tile.addEventListener("click", event => {
				event.preventDefault();
				event.stopPropagation();
				play(tile.dataset.archivedYoutube);
			}, true);
		}

		// The big overlay button plays whatever the stage is showing.
		const featured = stage.dataset.archivedYoutube
			|| document.querySelector("[data-archived-youtube]")?.dataset.archivedYoutube;
		for (const button of document.querySelectorAll('[data-hook="overlay-play-button"]')) {
			if (button.dataset.revived) continue;
			button.dataset.revived = "1";
			button.addEventListener("click", event => {
				event.preventDefault();
				event.stopPropagation();
				play(button.closest("[data-archived-youtube]")?.dataset.archivedYoutube || featured);
			}, true);
		}
	}

	/* --- The video list's pager ---------------------------------------------
	 * tools/prep.js rebuilt the track so that every page of cards is present,
	 * rather than the two Wix happened to have mounted. Wix positioned those
	 * pages from JavaScript, so rather than try to preserve numbers that are no
	 * longer being recalculated, lay the track out here and move it a page at a
	 * time. The cards themselves keep Wix's own markup and styling.
	 */
	function reviveVideoList() {
		const viewport = document.querySelector('[data-hook="content-slider-content"]');
		const track = viewport && viewport.firstElementChild;
		if (!track || track.dataset.revived) return;

		const pages = [...track.querySelectorAll("[data-archived-page]")];
		if (pages.length < 2) return;
		track.dataset.revived = "1";

		const next = document.querySelector('[data-hook="nav-button-next"]');
		const prev = document.querySelector('[data-hook="nav-button-prev"]');

		/*
		 * Wix pages this slider by transforming the viewport itself, and the
		 * capture freezes whatever offset it was left on — prep.js has to page
		 * to the end to collect every card, so that offset is the *last* page.
		 * Clearing it puts the list back at the beginning; the track below is
		 * what we move from here on.
		 */
		viewport.style.transform = "none";
		viewport.style.overflow = "hidden";
		track.style.position = "relative";
		track.style.display = "flex";
		track.style.transform = "translateX(0)";
		track.style.transition = "transform .35s ease";
		for (const page of pages) {
			page.style.position = "static";
			page.style.left = "auto";
			page.style.flex = "0 0 auto";
		}

		let index = 0;
		const apply = () => {
			const step = pages[0].getBoundingClientRect().width || 940;
			track.style.transform = `translateX(${-index * step}px)`;
			if (prev) prev.style.visibility = index > 0 ? "" : "hidden";
			if (next) next.style.visibility = index < pages.length - 1 ? "" : "hidden";
		};

		if (next) next.addEventListener("click", event => {
			event.preventDefault();
			event.stopPropagation();
			if (index < pages.length - 1) { index++; apply(); }
		}, true);
		if (prev) prev.addEventListener("click", event => {
			event.preventDefault();
			event.stopPropagation();
			if (index > 0) { index--; apply(); }
		}, true);

		apply();
	}

	/* --- Links to things that no longer exist -------------------------------
	 * Member login, Wix chat and the Wix marketing links depended on Wix's
	 * servers. Rather than let them 404 or quietly send a visitor back to a
	 * live Wix page, they are made inert and explain themselves on click.
	 */
	const DEAD = [
		'a[href*="wix.com"]',
		'a[href*="/_api/"]',
		'a[href*="wixsite.com"][href*="login"]',
		'[data-testid="loginButton"]',
		'[data-testid="loginSectionContainer"]'
	];

	function markUnavailable() {
		for (const node of document.querySelectorAll(DEAD.join(","))) {
			if (node.dataset.archivedDead) continue;
			node.dataset.archivedDead = "1";
			node.setAttribute("title", "Not preserved: this depended on Wix's servers.");
			node.addEventListener("click", event => {
				event.preventDefault();
				event.stopPropagation();
				notify("This part of the site ran on Wix's servers and is not part of the archive.");
			}, true);
		}
	}

	let toast;
	function notify(message) {
		if (!toast) {
			toast = document.createElement("div");
			toast.setAttribute("role", "status");
			toast.style.cssText = [
				"position:fixed", "left:50%", "bottom:24px", "transform:translateX(-50%)",
				"background:rgba(20,20,20,.92)", "color:#fff", "padding:10px 16px",
				"border-radius:6px", "font:14px/1.4 system-ui,sans-serif", "z-index:2147483647",
				"max-width:min(90vw,420px)", "text-align:center", "opacity:0",
				"transition:opacity .18s", "pointer-events:none"
			].join(";");
			document.body.appendChild(toast);
		}
		toast.textContent = message;
		toast.style.opacity = "1";
		clearTimeout(notify.timer);
		notify.timer = setTimeout(() => { toast.style.opacity = "0"; }, 3200);
	}

	function start() {
		reviveGalleries();
		reviveVideos();
		reviveVideoList();
		markUnavailable();
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", start);
	} else {
		start();
	}
})();
