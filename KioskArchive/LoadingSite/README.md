# Loading Site

The public read-only loading screen uses the existing verified Kiosk-3D archive
receipt, factual caption and normalized Three.js viewer. On Windows run
`powershell -NoProfile -File KioskArchive/LoadingSite/start.ps1` after the
Station runtime has installed its pinned Three.js 0.184.0 dependency at
`work/station/node_modules/three`. The listener binds only
`127.0.0.1:18785`; an independently configured public hostname/TLS reverse
proxy must point exactly to this listener, not Station or the receiver.

The browser polls `/current.json` every 30 seconds. The server projects the
current acknowledged archive into just `sha256`, `bytes`, verified `name` and `caption`;
immutable verified GLB bytes are served at `/model/<sha256>.glb`. The browser
preloads the next model and swaps its caption after the first frame. A
transient missing next archive doesn't replace the last completed model.
Widescreen displays reproduce the TV caption layout; displays at 3:2 or narrower center the object and show only its centered display name. No archive listing, prompts, original images, filesystem paths, credentials,
private receiver endpoint, or mutation route is exposed.

Tests on the PC:
- `node tests/loading-site.mjs` (fixture route, publication and rejection checks)
- `node tests/loading-site-browser.mjs` (live desktop/tablet/phone rendering).
