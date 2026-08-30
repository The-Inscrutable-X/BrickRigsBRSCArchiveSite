# PreserveBRSC

An offline, self-hosting copy of **Brick Rigs Scrappen Competitions**
(`theinscrutableengi.wixsite.com/brsc`), captured from the live Wix site so the
pages survive the platform they were built on.

Every page is a single self-contained HTML file: markup, stylesheets, fonts and
images all travel together. Open one in any browser, with no server, no network
and no build step, and it renders the way the live site did.

## Why it works this way

Wix has no site export. There is no HTML to download from the dashboard — a Wix
page is a React application that assembles itself in the browser from data on
Wix's servers, so "the site" only exists once a browser has run it.

So this archive renders each page in headless Chromium and freezes the finished
result. What gets committed is the DOM as a visitor actually sees it, with the
several megabytes of Wix runtime stripped out. That is what makes the copy
stable: nothing here depends on Wix continuing to serve anything.

## What's preserved

| | |
|---|---|
| All 5 pages, all 6 blog posts, the author profile | full text, layout, fonts, images |
| Glory Hall gallery | all 17 slides, captions, working arrows and keyboard |
| Videos page | all 9 videos, their pager, and playback |
| Navigation | rewritten to the local files; works offline |
| Visual proof | `archive/screenshots/live/` — the real site, as it looked |

Each page keeps the strict content-security policy single-file applies, so an
archived page cannot load code or trackers from anywhere. The single exception
is a `frame-src` entry for YouTube, added so the Videos page can still play.

## What is not preserved, and why

These were never files — they were services running on Wix's servers, and no
form of capture can carry them across:

- **Member login / accounts.** The Log In button is left in place, because
  removing it would change the layout, but it is inert and says so when clicked.
- **Wix Chat.** The chat bubble is removed entirely.
- **Blog search, comments and likes.** The posts are preserved; the live
  database behind them is not.
- **Wix's own promo banner** at the top of every page. Deliberately dropped — it
  was Wix's, not the site's.

**Videos are the one thing that still reaches the network.** The Videos page
fronts a YouTube playlist, so the recordings were never Wix-hosted. Clicking a
video loads it from YouTube. If YouTube is unreachable or the videos come down,
the page still shows every thumbnail, title and description as it looked. To
make the archive fully self-contained, download the six videos into
`site/assets/video/` and point `tools/revive.js` at the local files.

## Worth doing while the Wix account still exists

This archive preserves the site *as rendered*, which means the images in
`site/assets/` are Wix's optimised variants — resized, re-encoded, cropped to
the slots they sit in at 1920px. They are what a visitor saw, but they are not
the files that were uploaded.

The originals are still in the Wix dashboard under Media Manager, and they are
the one thing here that no amount of capturing can recover. Downloading them
into `archive/originals/` costs one afternoon and makes this a preservation copy
rather than only a faithful screenshot of one.

## A note on width

Pages are captured at a 1920×1080 viewport. A frozen page cannot re-run Wix's
layout code, so it does not reflow to phone widths the way the live site did —
this is a desktop archive. It renders correctly across ordinary desktop window
sizes; below roughly 1000px the fixed Wix canvas simply scrolls.

## Viewing it

```bash
npm install
npm run serve       # then open http://localhost:8765
```

It is also published with GitHub Pages, straight from `main`. The pages live at
the repository root rather than in a subdirectory because that is where Pages
looks when it serves a branch — put them in `site/` and Pages serves the README
instead. `.nojekyll` stops Pages trying to process the archive as a Jekyll site.

`npm run serve` deliberately serves the same root, so local preview and the
published site are the same thing.

## How close is it?

`npm run shoot` screenshots every page from the live site and from the archive at
1920px and reports the fraction of pixels that differ, writing both images and a
diff to `archive/screenshots/`. Run it after any change to the capture.

As of the last run, **ten of the twelve pages are pixel-identical to the live
site** — 0.00% differing. The other two are 0.02% (Videos) and 0.33% (Main),
both from Wix's own animations landing a frame apart between the two shots.
Every page matches the live site's height exactly.

`npm run verify` is the other half: it loads each archived page and checks that
nothing errors, no image is broken, no link points at a missing file, and no
page reaches the network. All twelve pass, and none of them make a single
outbound request until you press play on a video.

Two mistakes are worth knowing about, because both looked fine until measured:

- **Blog comments mount on scroll.** A headless capture never scrolls, so an
  early version of this archive dropped every comment thread — including a
  reader's comment, and the screenshot attached to it, on the 9th competition
  post. `tools/prep.js` now scrolls each page end to end before capture.
- **The video list only mounts two pages at a time.** It shows the playlist
  three across and tears the earlier cards out of the DOM as you page, so
  freezing the page captured 6 of the 9 videos and left the "Next videos"
  button dead. `prep.js` now pages through the whole list during capture,
  cloning each page of cards, and rebuilds the track with all of them.
- **`--browser-height` is the window, not the viewport.** At `1920x1080` pages
  were really laid out at `1920x993`. Wix picks which crop of a background photo
  to download from the element's height, so the archive was inlining a 1600x828
  crop where the live site serves 1600x900 — the same photo, framed differently,
  across the full width of every page. `capture.mjs` corrects for this and
  verifies the viewport it actually got, warning if the correction ever stops
  being right.

## Re-capturing

Only needed if the live Wix site is still up and has changed.

```bash
npm run capture     # render every page and freeze it       (~15 min)
npm run localize    # rewrite links, extract shared assets, inline the fixes
npm run verify      # load every page: errors, broken images, dead links
npm run shoot       # screenshot live vs. archived, report pixel differences
```

`capture` and `localize` are the build. `verify` and `shoot` only check it, and
both need `npm run serve` running in another terminal.

`tools/capture.mjs` deliberately turns off single-file's pruning of "unused"
CSS, fonts and image variants. The defaults optimise for small files; this
archive optimises for looking identical, and Wix's stylesheets reach for things
static analysis cannot see.

## Layout

```
site/                 the archive — this is what you publish
  *.html              one self-contained file per page
  post/*.html         blog posts
  assets/             images and fonts shared across pages, by content hash
  tools/revive.js    the only hand-written script; restores the gallery
                      arrows, video playback, and marks dead links
tools/
  pages.json          every URL captured, and the file it becomes
  capture.mjs         headless render + freeze
  prep.js             injected before capture: strips Wix chrome, records
                      YouTube IDs before they are inlined away
  revive.js           the only hand-written script; inlined into every page
                      by localize.mjs to restore the gallery arrows and video
                      playback, and to mark dead links
  repair.css          layout Wix used to compute in JavaScript; applied both
                      during capture and in the finished pages
  localize.mjs        link rewriting, asset de-duplication, inlining the fixes
  verify.mjs          loads every page and checks it stands alone
  shoot.mjs           visual regression check against the live site
  serve.mjs           local preview server
archive/screenshots/  live/ — how the real Wix site looked on the capture
                      date, the one artefact here that cannot be regenerated.
                      report.json holds the last comparison; the archive's own
                      renders and diffs are git-ignored, rebuild with `shoot`
```

## Provenance

Captured from `https://theinscrutableengi.wixsite.com/brsc` on 2026-08-29 at a
1920×1080 viewport. Each file carries a single-file comment in its header
recording the source URL and capture time.
