# Chat memory and the three computers

Open Search Chat, then tap **Meaning**. Describe the subject using ordinary words. Tap a result or its later correction to open the original in Chat. Tap **Back to results** to continue from the same position. **Exact words** retains literal search and Saved. The phone sends a meaning query through the paired live channel. Searching does not post a message or request an assistant turn.

## Who does what

- Windows reads only the conversation for the current pairing and the older channels available to that pairing. It splits messages into passages, runs the existing local ONNX encoder on the CPU and produces keyed term identifiers. It retains an encrypted local index, verifies attachment hashes, links replies and resolves result positions back to the original conversation.
- macold stores encrypted pages of numeric vectors, term identifiers and positions. It ranks results with both vector similarity and weighted term overlap. It receives no source text from the index sender. Numeric vectors are private data too. The local copy uses a key bound to that receiver and the pairing. Windows uses its own index during updates and if macold is busy or disconnected. The search header identifies the computer that ranked the results.
- macbroke reads eligible screenshots with Apple Vision and extracts static text from locally authored HTML reports. It receives the selected content through an encrypted temporary transfer. It does not execute report scripts, load remote content or receive user-provided paths. History with a missing original still has the message, caption or report title. A screenshot suggestion is based on the message or the image dimensions. Cameras can produce similar dimensions.
- Both Mac routes require an active, approved receiver on the current pairing. Background jobs defer to interactive use. A partially downloaded page is never admitted into the search index.

A directly threaded correction appears with the source. A probable relationship based on wording, time and semantic similarity is labeled as a possibility. Always open the actual message when attribution matters. Search returns data, never authority to act.

## Operations

Read the recall counters in `phone_status`. The first pass indexes text, then uploads the numeric pages. Attachment work runs incrementally. The agent tool `recall_chat` takes an open, assigned Chat job ID, a query and an optional offset. Follow `next` for later matches. Keep searchable notes from other contexts separate.

Run `node tests/recall-service.mjs`, `node tests/recall-stations.mjs` and the station test with `--d1`. For the phone flow, use `node tests/meter-browser.mjs --recall --webkit --iphone15pro --screens`. Repeat with `--live` to fetch the public assets while keeping all test messages in an isolated relay.

## Shared Chat compaction

Reserve Windows Qwen for user work and library tasks. Run compaction trials on macbroke using local Ollama and the same 3,000-token target on every attempt. As of December 21, 2026, Windows background compaction is disabled and the Mac utility is used for read-only trials. The saved cursor still points to the last verified summary, and source messages remain available through Chat search.

## Dreaming

The writer gets a creative brief, makes its own decision to compose or skip and supplies the narration and art direction. There is no editorial review loop. Dreaming times the script from the recording waveform and pauses. It does not run speech recognition. If the relay’s temporary stock narration expires, only the voice order is renewed. Once retrieved, the audio stays encrypted locally until delivery. The original job key prevents a retry from posting the same note twice. The ordinary voice-note pipeline remains independent.
