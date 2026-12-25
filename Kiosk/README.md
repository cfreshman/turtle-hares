# Kiosk | Turtle Hares
Source-only, hash-verified snapshot from the Macbroke local TH deployment (which does not have Git metadata). No artwork, logs, credentials, keys, model weights, venv or archives are included.

- Root: original Puli local adapter and Gemma server/archive helpers.
- Gallery/: live raw SVG generation and display variants for Puli, IntroSVG and Neutrino, current preview courier and launchd examples. The generation prompt remains in its own source file. The Neutrino trial uses its isolated local adapter; each model keeps provenance in the canonical PC archive.
- Neutrino/: official-runtime adapter, standalone benchmark and launchd example.
- MusicVisualizer/: actual TV dark fullscreen MIT shader, numeric-only Rain feature relay and local viewer. It switches from the gallery to reactive art when the existing playback state says music is playing. No raw music capture, archival or playback is performed by this code.

Current deployment paths on Mac: Kiosk/ (base adapters), work/dot-introsvg-challenger/ (gallery and preview), work/dot-neutrino2/ (trial adapter), work/dot-kiosk-music-visualizer/ (TV wrapper/visualizer). Existing launchd files in the snapshot preserve device-specific runtime paths as examples; these files are documentation/source, not an instruction to deploy or restart. Keep exact originals on Mac until a deliberate migration to a shared Git checkout. Transport enrollment, private TLS materials, model resources and artwork history are managed separately. PC receiver and Station source: KioskArchive/ and Station/.

All 29 transferred source files were hash-checked against the Mac snapshot. Separate from generated/archive data; not committed or pushed yet.
