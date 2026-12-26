# Loading Site

Production is a static site on Turtle Hares (`root@147.182.210.208`,
hostname `turtle-hares`, document root `/var/www/loading.freshman.dev`).
The PC uses the existing verified Kiosk-3D archive receipt and factual
caption. No visitor request reaches the PC.

Install the allowlisted frontend assets and first current publication:
`node KioskArchive/LoadingSite/publish.mjs --install --once`.
The PC's independent login launcher starts `publish.mjs --watch`, polling only
the local verified archive every 30 seconds with the existing pinned SSH
connection. On a changed SHA it uploads the immutable GLB and checks its
hash, then atomically replaces the tiny `current.json` manifest. A network
or archive interruption leaves the previous complete remote publication
readable indefinitely. No prompt, source image, private path, credential,
archive listing, or private receiver route is published.

The static browser polls `/current.json` every 30 seconds and preloads the
versioned GLB before swapping both model and caption in the same WebGL context. It renders each native browser animation frame with elapsed-time rotation; no fixed FPS cap or first-frame timeout. An embedded ImageBitmap decoding failure retries the same texture with the HTML image decoder. Widescreen displays
reproduce the TV layout; displays at 3:2 or narrower center the object
and its short name. Nginx should disable caching for current.json; immutable
GLB URLs may be cached. On nginx, explicitly serve `.mjs` as `application/javascript` (Ubuntu default MIME tables may omit it), and revalidate `/`, `index.html`, and module scripts. The browser module loader rejects `application/octet-stream`; keep versioned module URLs when correcting a cached MIME response. The dedicated localhost server is a developer preview
only; production does not run it.

Requires the existing pinned Three.js 0.184.0 dependency installed at
`work/station/node_modules/three`.
Tests: `node tests/loading-site.mjs` and
`node tests/loading-site-browser.mjs <preview-origin>` and `node tests/loading-site-rendering.mjs` (with at least two actual archived GLBs).
