# Project memory

AGENTS.md contains project instructions. The PC keeps two additional layers of user-approved, sourced notes in the th_memory table of its existing OrbitLocal coordination database. They survive a service restart. They do not change a model's permissions. Old notes may be wrong. Check sources, honor corrections and replace obsolete notes by name.

Core is a small set of durable facts, limited to 5,000 serialized characters. New desktop phone wakes receive coreMemory in read_local_task. The local router, chat and scheduled local tasks receive it at inference time. A separate desktop chat should call memory_core when entering this project. No automatic archive of ordinary browser conversations is created.

Context is searchable on demand. Use concise notes, with a source such as a paired message ID or a dated decision. Never include secrets, raw repository files, private reasoning or entire transcripts. Semantic memory search runs entirely on the PC with its installed quantized all-MiniLM-L6-v2 ONNX model (384 dimensions, CPU). It embeds all tokens in overlapping chunks and ranks by closest chunk similarity. Cached vectors are tagged with the exact model and tokenizer fingerprint and encoding version; old remote embeddings are replaced lazily. Query, note text, core memory, provenance and chats never leave the PC on this search path. Missing local weights or runtime failure produces a labeled keyword result, not a simulated semantic match. Use semantic:false for exact keyword search without loading the model.

The controller accepts these MCP tools. In PowerShell, use stdin for JSON. Run from the repository root.

```powershell
node controller.cjs memory_core
node controller.cjs memory_list
'{"query":"voice recording","limit":3,"semantic":false}' | node controller.cjs memory_search -
'{"query":"How does dictation signal readiness?"}' | node controller.cjs memory_search -
```

Use memory_put with name, layer (core or context), note and source to save or replace an entry. Use memory_forget with its exact name to remove that row and cached embedding. The tool does not rewrite prior chat messages or historical task results. Contextual memory needs no API key. Separate tool catalog discovery retains its existing optional project-specific embedding API, unchanged.

## Agent appearances

The old suggestion overlay remains retired. Dreaming uses the current phone pairing and regular Chat. Release 124 replaces the separate image and speech choices with a local creative plan. The selected Ollama writer on macbroke decides whether a theme is worth developing. An active piece keeps its original writer through interruptions. A rejected plan leaves a short reason in the local checkpoint. It can write a premise and spoken parts, direct the artwork, select stock speech and timing, and choose a quiet mix or the existing Webcast bed. The PC assembles the performance and art into one illustrated voice note with phrase captions and an MP4. There is no standalone picture fallback.

The PC keeps a sealed checkpoint. The local writer receives filtered excerpts of recent assistant outcomes, excluding inbound requests, live work updates, quotes, attachments, private-looking strings and earlier Dreams. The active paired worker uses the installed Gemma 4 on macbroke. The December 21 matched trial is summarized in `work/mac-writer-comparison-af62.json`. The original Qwen3 8B remains available for rollback. Ming on macbroke renders the original picture directly. Supertonic on macold performs the spoken parts. Personal voice samples stay in the owner-directed speech workflow. The writer has no paid fallback or general tool access. Foreground jobs take priority on each computer. An interruption retries the unfinished stage with the same concept. A verified image remains available during a speech retry.

The automatic worker checks the paired conversation about once per minute while idle. Only fresh conversation can start a new piece, and the local writer can skip a turn. The encrypted outbox uses one stable key across restarts. Check the current phase and last receipt with `node control/dream-state.mjs status` on the PC. Use `node control/dream-state.mjs writer qwen3:8b` on the PC to restore the original writer when idle. Local `enable` and `disable` commands apply to this pairing only. A replacement phone requires fresh authorization.

The app background belongs to Cyrus. The former global color tool was retired. Each registered native chat can choose its own identifying color in Agents with `agent_appearance`. A desktop worker can also request a square Ming portrait, replace its portrait by the verified image ID, or clear one. The generated portrait stays out of Chat. The PC stores the small encrypted thumbnail with its agent and pairing. Nothing in the appearance controls changes the theme.
