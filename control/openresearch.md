# OpenResearch integration

Turtle Hares uses the complete upstream [OpenResearch](https://github.com/alphaXiv/OpenResearch) CLI/dashboard distribution as-is. No research or experiment logic is copied into Turtle Hares. On Windows, obtain the official release ZIP and verify its SHA-256 from the release metadata before extracting it in a machine-local installation directory.

The existing Pi and desktop MCP catalog offers one tool, openresearch, that invokes every official native CLI command directly on the PC by argument vector, without a shell. All existing Turtle Hares agents, including those using a remote inference engine, share this interface. Use {"args":["skill"]} for the exact upstream bundled skill, {"args":["skill","orx-lit-review"]} for a module, and {"args":["--help"]} for the command catalog. The result includes native stdout, stderr, exitCode and signal. Its ordinary project, run, paper, experiment, compute, logging, metrics and other interfaces are unchanged. This integration does not establish a separate OpenResearch agent identity or change Turtle Hares routing.

Configure the local executable in the ignored config/local/openresearch.json, as an absolute executable path:

    {"executable":"D:/tools/OpenResearch/v0.3.0/orx.exe"}

The dashboard is the actual upstream app. To start a local dashboard without launching a separate coding agent, use orx up --no-agent --no-browser, then open the loopback URL printed by orx. Local CLI paper retrieval and project reads do not require an account; managed compute and account services remain upstream features with their own login and billing requirements.

See upstream Windows documentation:
https://github.com/alphaXiv/OpenResearch/blob/main/docs/windows.md
