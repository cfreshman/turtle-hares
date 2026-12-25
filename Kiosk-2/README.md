# Kiosk 2

A standalone creative-coding gallery. It is independent of Kiosk (SVG) and Kiosk 3D. Its bundled artwork is the actual 3,606-byte Glimmer-generated Architectural shoal program, not a recreated image. A seeded Canvas renderer makes it possible to draw new variations without invoking the model.

## Open the viewer

From the repository root:

    node Kiosk-2/server.mjs

Open **http://127.0.0.1:18771/** in any Chromium-based browser. The artwork fills the black display with the entire landscape frame preserved. Move the mouse to show controls, or use Space/Right arrow for a new seed, Down arrow for the next artwork, F for fullscreen, R to toggle seed rotation, S for the current PNG. Initial seed 41647; seed 93281 is another verified variant. Open with ?seed=93281 or ?rotate=90 to select a seed or rotate cheaply every 90 seconds. No model is started by the viewer or rotation. The browser has its own offline drawing worker; source is never executed by the Node server.

Each displayed 1600 × 900 PNG (and verified original 1280 × 720 seed render), its exact JS source, seed, model/title and content hashes are archived independently; identical source/seed/render combinations deduplicate. Default archive on the Windows PC: D:\turtle-hares\kiosk2-archive (otherwise repository work/kiosk-2-archive). Set KIOSK2_ARCHIVE to use another location, or KIOSK2_PORT to change the loopback port. This never writes to the original Kiosk archive or changes TV playback.

## Create a new artwork manually

This is optional and never a background service. Pause Turtle's automation and let its current turn naturally finish first. The CLI checks the actual receiver, local work, speech, existing llama-server processes and PC headroom; in the idle approved workflow, it starts only an isolated copy of the existing Glimmer model with the current 131K context, 8-bit KV, 36 GPU layers and winning CPU/batch tuning. It stores only public generated source, then unloads its own model. No downloads, paid API, receiver restart or gallery mutation.

    node Kiosk-2/generate.mjs --run-idle-approved --effort=medium --title="Another world"

Optional --brief-file=path/to/art-brief.txt, --effort=high or --seed=41647. Without --run-idle-approved, the command just prints usage. Generation can take many minutes, and there is no elapsed-time cutoff. When the new JS program is archived, reload the viewer or press Down to read the updated catalogue. The original source and its prior seed renders remain untouched.

## Test without loading a model

    node --test Kiosk-2/tests/kiosk2.test.mjs

This exercises the isolated archive, actual bundled source with mock Canvas drawing operations, and local HTTP routes with a disposable test directory. There is no automatic startup or recurring inference job.
