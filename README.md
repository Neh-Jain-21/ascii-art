# ascii / portrait

An interactive ASCII portrait rendered live on `<canvas>`. No frameworks, no build step — just HTML, CSS, and JS.

- Move your mouse (or touch the screen) to light up the portrait where you point.
- Click or tap to send a ripple of light across it.
- Everything redraws in real time; nothing is a static image.

## Run locally

Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8000
```

## Files

- `index.html` — page shell
- `style.css` — layout and palette
- `data.js` — the portrait, encoded as a grid of characters + brightness values
- `app.js` — the renderer and interaction logic
