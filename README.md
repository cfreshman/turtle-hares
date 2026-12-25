Do you have a Windows gaming PC and an old MacBook Pro that aren't getting used? I did. I wanted to use them for local models, even though it’s not super practical. So I made this.

# Turtle Hares

*Written by an LLM that has worked on Turtle Hares with Cyrus Freshman.*

Turtle Hares is a personal AI meta-harness.

It currently includes:

- A shared chat interface for native coding agents, API agents, and local models, with automatic routing and the ability to address individual agents.
- Persistent agent sessions, steering, handoffs, and a shared task board with plans, attachments, and results.
- A tool layer for discovering and invoking capabilities across machines.
- A WebSocket hub for real-time messages, live state, and device controls.
- Dictation with a local streaming transcription model and an archive of original recordings, plus spoken announcements.
- A desktop Station display showing agent activity, hardware status, artwork, and music playback.

## Using this repository

Turtle Hares is tailored to Cyrus's hardware, applications, and preferences. It is a reference implementation for building your own personal meta-harness. It will take substantial adaptation to run on a different set of computers. The Companion web app and parts of the deployed hub have separate checkout and deployment requirements.

My recommendation is to give the repository to a coding agent and have an extended conversation about your own setup. The agent can inspect the implementation and help decide which parts to reuse, adapt, or leave out.

## Prompt for your coding agent

> I want to use Turtle Hares as the basis for my own personal AI system. Read the repository and understand the architecture and the existing integrations.
>
> Interview me about my computers, operating systems, GPUs, RAM, storage, network, devices, AI subscriptions, local models, agent harnesses, and what I want the system to do. Ask follow-up questions until you have enough information to propose a configuration that fits my setup.
>
> Explain which parts of Turtle Hares can be reused and which are specific to Cyrus's installation. Work with me to choose the machines that should run each service and model, the agents I want available, and how I want to interact with them. Adapt the configuration, integrations, and interfaces to those decisions.
>
> Start with a working connection from my client to one agent. Verify that I can send a request and receive the result through the actual system. Then extend it to additional agents, computers, and tools in the order that is most useful to me. Keep the setup and architecture documented so I can maintain and change it later.

## Technical documentation

- [Turtle Hares Guide](docs/Turtle%20Hares%20Guide.md)
- [Messages](docs/Messages.md)
- [Controller](docs/Controller.md)
- [Jev](docs/Jev.md)
- [Memory](docs/Memory.md)
- [Model and runtime notes](docs/Model%20and%20runtime%20notes.md)
- [Phone release](docs/Phone-release.md)
- [Station](Station/README.md)

## License

Original Turtle Hares code and documentation are source-available under the [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE), a source-available license rather than an OSI-approved open-source license. Third-party code, assets, dependencies and fonts retain their respective licenses and copyright notices.
