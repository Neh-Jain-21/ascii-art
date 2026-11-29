# living / portrait

A living ASCII portrait rendered live on `<canvas>`. No frameworks, no build step — just HTML, CSS, and JS.

- **Materializes on load** — characters fall into place top-to-bottom over about two seconds.
- **Hair sways** — flowing strands animate in soft, grouped waves, not random noise.
- **Breathes** — a faint brightness pulse keeps the face from feeling static.
- **Eye catchlight** — a soft twinkle pulses in the eye every few seconds.
- **Reacts to you** — move your mouse (or touch the screen) and nearby characters brighten and gently push away; click or tap sends a ripple of light across the whole portrait.

Pure black & white, monochrome — no color anywhere.

## Run locally

Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8000
```

## Files

- `index.html` — page shell
- `style.css` — layout and palette
- `data.js` — the portrait: a grid of characters, brightness, and per-region metadata (hair / face / eye)
- `app.js` — the animation engine and interaction logic

## Regenerating the portrait data

The grid in `data.js` is generated from a source photo with a small Python script (Pillow, grayscale + contrast shaping + hand-traced face/glasses regions). There isn't a checked-in generator script in this repo yet — ask if you'd like one added.
