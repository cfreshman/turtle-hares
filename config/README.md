# Installation configuration

Copy `machines.example.json` to `local.json` and fill it with your own machine addresses, local directories, Companion hub origin, and Station weather sources. The local file is intentionally ignored. Keep credentials in the operating system's existing credential stores and environment-specific deployment settings, never these examples. Browser-facing settings live separately in `messages/site/deployment.local.json`; follow that directory's deployment instructions.

The `templates/` directory contains examples of installation-specific host scripts, macOS launch agents, and coordinator/worker guidance. Adapt them and install them at the corresponding paths only on the intended machines. Those installed copies are ignored so an update does not overwrite a working local installation. The current installation's private files remain in place.

`messages/public/keys.mjs` retains the original historical device-key derivation namespace: it is a protocol label, not a configurable network destination. Existing encrypted recordings and voice profiles also retain their historical identity semantics. Do not casually change these constants or re-pair existing devices. For a new installation, configure its own identities and follow the pairing workflow.

The active Station source is captured in `Station/runtime/` and `Station/experimental/`. It is separate from the original standalone Station sample. Both use the same root control/receiver modules and installation settings. The optional local solar visualization assets and generated artwork/screenshots are not source dependencies distributed here; configure your own media assets as needed. Current installations may still run a local deployed copy.

Optional `modelWeightsRoot` is an absolute local weight store with `llm/`, `speech/`, `dream/`, `tts/`, and `ollama/` subdirectories. Leave null to retain legacy locations. On Windows, set your user `OLLAMA_MODELS` to the matching `ollama` subdirectory as documented by Ollama. This setting only moves weights and companion model files; runtime executables, databases, and recordings remain at the existing paths.
