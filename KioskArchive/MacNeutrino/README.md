# Neutrino on macOS

The model runs on the Mac. The Pi session and tools run on the PC, connected through the existing mutually authenticated Kiosk archive link. The model's weights, certificates, key files, machine addresses, and local configuration stay outside Git.

`neutrino-server.py` and `neutrino-relay.py` mirror the deployed Mac scripts with machine-specific values supplied by environment variables. The relay closes the upstream connection when the PC cancels a request. The model runs on loopback; the PC-side relay uses the existing authenticated archive service.

For the launchd templates, create a private shell configuration at `~/.config/turtle-hares/neutrino.env` with these values:

- `TH_TURTLE_HARES_REPO`: path to this checkout on the Mac.
- `TH_NEUTRINO_HOME`: local working directory containing the model's virtual environment, caches, and `pi-server-auth` key file.
- `TH_NEUTRINO_PYTHON`: Python executable from that virtual environment.
- `TH_NEUTRINO_TLS_DIR`: local directory containing the archive's `server.crt`, `client.crt`, and `client.key`.
- `TH_NEUTRINO_PC_URL`: HTTPS URL of the enrolled PC archive service.

Optional `TH_NEUTRINO_PORT` and `TH_NEUTRINO_CONTEXT` change the local server port and context. If the port changes, set `TH_NEUTRINO_MODEL_URL` to its loopback URL as well. The defaults match the current 131,072-token setup.

The templates are examples; the current Mac may already have running launchd jobs. Do not load a second pair on top of those jobs. Local configuration and keys should never be committed.
