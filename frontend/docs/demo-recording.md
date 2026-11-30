# Recording the SCRIBE presentation

Two ways. Use the frame-exact one for the final video.

## 1. Frame-exact MP4 (recommended)

The presentation can be driven by an outside clock. With `?capture=1` nothing in the page moves on its own: no
animation frame loop, no timers, no CSS transitions. The page exposes `window.__scribeDemo` and `seek(ms)` puts the whole
UI (state and everything drawn) at exactly that time, forwards or backwards.

### Setup

1. In `frontend/`: `pnpm install` then `pnpm build` then `pnpm start -p 3100`. The backend is not needed.
2. Open this address in Chrome (or drive it over the DevTools protocol, below):
   `http://localhost:3100/demo/presentation?capture=1&chrome=0&theme=light`
3. Window (viewport) **1920 x 1080**, device scale factor 1. The stage is a fixed 16:9 box of 1600 x 900 CSS pixels that
   the page scales to the window, so at 1920 x 1080 it is scaled exactly 1.2 and fills the frame with no bars.
4. `chrome=0` hides the controller. Captions are on by default; add `&captions=0` to record without them (for example
   when you add your own subtitles). `theme=dark` gives the dark look. `t=ms` starts at a given time (capture mode).

### The capture API (only with `?capture=1`)

```js
window.__scribeDemo = {
  ready,      // Promise: resolves after the first paint and fonts
  duration,   // 150000 (ms)
  steps,      // [{ step, id, title, start, duration, caption, narration }] x 12
  seek(ms),   // Promise<void>: UI is at time ms two painted frames after the commit. Idempotent.
}
```

`seek` pauses the clock, puts the UI in the exact state for that time, and resolves after two painted frames (with a
160 ms timer behind it, so a hidden tab cannot hang it). Seeking to the same time twice gives the same page. Seeking
backwards works: the state at time t is always computed from the start, never from where it was.

### A render loop (Chrome DevTools protocol; the tool of your choice may differ)

```js
// pseudo-code: 30 fps for 150 s = 4500 frames
await page.goto("http://localhost:3100/demo/presentation?capture=1&chrome=0")
await page.evaluate(() => window.__scribeDemo.ready)
for (let n = 0; n < 4500; n++) {
  await page.evaluate((ms) => window.__scribeDemo.seek(ms), (n * 1000) / 30)
  await page.screenshot({ path: `frames/${String(n).padStart(5, "0")}.png` })   // 1920 x 1080
}
```

Then: `ffmpeg -framerate 30 -i frames/%05d.png -c:v libx264 -pix_fmt yuv420p -crf 14 scribe-demo.mp4`

Measured while building this: a `seek` to each of 151 times (every second) took 33 ms on average and 146 ms at most on
the author's machine, with no console errors. The MP4 of 30 Nov 2026 was made by seeking every 100 ms (1500 captures, about 4 minutes) and holding each screen at 30 fps.

### Voice-over

The narration is in `docs/demo-narration.md` and in the timeline data (`narration` per step). Record it separately and
lay it over the MP4. The video has no sound: nothing in the demo plays audio on its own.

## 2. Real-time screen recording

`http://localhost:3100/demo/presentation?autoplay=1&chrome=0` plays at 1x from the start. Record the browser window at
1920 x 1080 with a screen recorder. Timing then depends on your machine, so prefer the frame-exact way. Speed can be set
with `&speed=0.75|1|1.25|1.5`.

## Controller options (for rehearsal, not for the recording)

Without `chrome=0` a bar at the bottom has: previous, play or pause, next, restart, speed (0.75, 1, 1.25, 1.5),
"Autoplay across steps" (off: stop at the end of each step), a step list, a position slider, captions on or off, exit.
Keys: Right and Left (next and previous step), Space (play or pause), R (restart), Home and End (first and last step),
Escape (exit to `/demo`). The presentation remembers its position across a refresh (its own sessionStorage key).

## Checklist before you record

- [ ] `pnpm test`, `pnpm typecheck` and `pnpm build` are green. The test `tests/scribe-core.test.ts` fails if
      `lib/scribe-core/core.generated.js` is out of date with `web/src/core`; if it does, run `pnpm run build:core`.
- [ ] Viewport is exactly 1920 x 1080 and zoom is 100 percent. No browser toolbars in the frame (headless is best).
- [ ] The backend is stopped (to prove the demo does not need it) and the network is off if you like: nothing is fetched.
- [ ] `window.__scribeDemo` exists after load. `seek(0)` shows "Step 1 of 12 · Introduction".
- [ ] Step through at 10 s, 34 s, 58 s, 77 s, 123 s and 149.9 s and look at each: nothing is cut off at the bottom of
      the stage, the caption is readable, no text overlaps.
- [ ] The Tamil label is visible in step 9: "Predefined sample translation, not machine translated live; needs review by a
      Tamil physics teacher". Do not say or caption that a teacher reviewed it: no one has.
- [ ] Voice-over matches `docs/demo-narration.md`; do not add claims that are not in it.
- [ ] Rendered file is 150 s long (4500 frames at 30 fps) and plays smoothly with no repeated or dropped frames.

## Known limits of the recording

- The orange ring that shows which control is being operated is part of the picture. It is data in the timeline
  (`spot` actions); remove those entries from `lib/demo/timeline.ts` for a version without it.
- Tamil text uses the system's Tamil font (no web font is loaded, so nothing is fetched). On a machine without a Tamil
  font the glyphs will differ; check step 9 on the recording machine.
- The page has not been rendered to MP4 here; only the seeks, the screenshots and the checks were run.
