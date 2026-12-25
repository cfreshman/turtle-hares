# Local owner CLI

Use the same canonical MCP catalog on the PC:

    node controller.cjs tools
    node controller.cjs owner help talk
    node controller.cjs owner talk '{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","text":"Hello.","voice":"M5"}'

The example UUID is illustrative; use a new stable UUID for a real new Talk request. Reuse it only when checking/retrying that same request. The local owner mode is explicit; regular agent MCP calls retain their normal registered agent and job scopes. Commands that refer to an actual task or selected phone attachment still require the genuine request/attachment context. Ordinary owner Talk, timer, light, media, Station, library, profile, workspace and automation controls use the existing handlers and active phone pairing. Owner operations are attributed to PC owner CLI where the existing operation includes authorship.

This mode trusts the local PC's Windows account, as explicitly chosen by the owner. Any process with the existing localhost bridge access can intentionally invoke this mode. It is not a process sandbox, separate per-agent OS account, or a public/remote API. The existing service remains bound to loopback and its local authenticated bridge. It does not store or print separate credentials, impersonate an agent, or require synthetic assigned jobs. Do not expose the local bridge to other computers or the public network.
