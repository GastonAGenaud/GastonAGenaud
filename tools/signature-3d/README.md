# Signature 3D

Generates the animated header of the GitHub profile: the handwritten signature
from [gastongenaud.com](https://gastongenaud.com), extruded into a solid and
rotated on three axes, in the colors of the site's dark theme.

GitHub does not run JavaScript in a README, so the scene is rendered frame by
frame in headless Chromium and saved as an animated WebP.

```sh
npm ci
npx playwright-core install chromium-headless-shell
npm run render
```

This writes `assets/signature-3d.webp` and `assets/signature-3d-still.webp`
(shown to visitors who prefer reduced motion). It needs `ffmpeg` with libwebp.

For a quick look at a few poses: `node render.mjs --stills /tmp/poses`.

| File | Purpose |
| --- | --- |
| `signature-path.js` | Vector outline of the signature |
| `scene.js` | Geometry, materials, light shafts, code volume and rotation |
| `index.html` | Card layout and text; also plays the scene live when served |
| `render.mjs` | Frame capture and encoding |

Set `CHROMIUM_PATH` to use a Chromium that is already installed.
