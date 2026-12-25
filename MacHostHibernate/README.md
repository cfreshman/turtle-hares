# Mac host lifecycle

Hibernate controls only these existing Turtle Hares model LaunchAgents. It does not sleep the operating system, terminate unrelated processes, delete model weights, or make model requests. The management channel remains small and separately authenticated.

## Macbroke / Neutrino

The existing pinned Kiosk archive mTLS link exposes a dedicated management poll through the Neutrino relay. It is separate from model health and keeps polling while the model service is unloaded. The receiver writes desired revision and accepts only a matching, recent acknowledgment. Model admission remains unavailable until Wake readiness is acknowledged.

Use the existing local model LaunchAgent label, not a second one. For the installed sample label use `org.turtlehares.neutrino-server`; an existing installation may use its original configured label. Add the following to the host-local Neutrino env file:

- `TH_NEUTRINO_LAUNCH_LABEL`: the exact already configured model LaunchAgent label.
- `TH_NEUTRINO_HIBERNATE_STATE`: a local private state file (defaults to `TH_NEUTRINO_HOME/hibernate-state.json`).

Both the existing server and the relay must read the same state file. The new server start gate reads it before importing the heavyweight model runtime. The tiny relay launches its own local management poll thread before polling model health. Keep its launchd job running.

## Macold / Nemotron

The existing decoder's one pinned mTLS socket remains on 20163; it eagerly loads the model and thus cannot be the lightweight management listener. A separate management service binds only the configured private Macold LAN address on 20164, with the **same existing pinned decoder identity, CA, and PC source address**. It accepts only revision and desired mode. There is no general command or path input over the network. Configure the new management template using the host-local `~/.config/turtle-hares/macold-hibernate.env`:

- `TH_TURTLE_HARES_REPO`, `TH_MACOLD_MANAGEMENT_PYTHON`
- `TH_MACOLD_TLS_DIR`: the existing directory with `macold-cert.pem`, `macold-key.pem`, `pc-cert.pem`.
- `TH_MACOLD_ADDRESS`, `TH_MACOLD_OWNER_PC_ADDRESS`: existing pinned private addresses.
- `TH_MACOLD_HIBERNATE_STATE`: private saved revision file.

The already installed `com.turtle-hares.nemotron-decoder` LaunchAgent remains the only heavy service. Its locally configured ProgramArguments must be wrapped by `guarded_model_start.py` before enabling management, so on login the guard checks the same durable desired mode *before* executing the original command. The wrapper accepts a local state path and the original full executable/argument list from the trusted local plist. Do not add a second decoder service or change its port.

Example fixed local argument order: management Python, guarded_model_start.py, absolute local state path, original Python, original script, original options. Preserve the original LaunchAgent label and all other settings; its loaded process need not restart just to stage its next-launch configuration.

## Required release ordering

1. Stage the exact startup guards, helper code and local private settings; validate the existing LaunchAgent label and paths. Keep the current engines running until owner authorizes drain.
2. Load only the new small Macold management LaunchAgent and reload the existing Neutrino relay once its generation is idle. Update the existing archive relay listener code with its new management module while idle. Do not load duplicate servers.
3. Have the central receiver drain all active model/dictation work (including closing the Macold warm speech connection), then publish the owner's desired revision. The management agents persist mode before disabling/booting out only the configured LaunchAgent. Wake enables/bootstraps the same plist; the actual model PID must be absent/ready before acknowledging.
4. Verify each real host acknowledgment. Offline/missing management service stays offline/pending, never inferred hibernated. A previously stopped or user-disabled service is not started on Wake. The initial active revision is observational, never a model launch.

The private state files, launch configuration, model weights and TLS certificate/key files are not committed. Tests in this stage use only disposable loopback/mocked services; actual launchd lifecycle and private-network availability require the owner-authorized live transition test.
