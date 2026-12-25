# Local model fleet

Initial inventory, December 19, 2026

## Verified December 20

Both Macs rejoined on signed receiver 87 with their saved Codex conversations. In separate assignments each used five MCP tools to confirm the original message ID, latest shared message ID, queue counts, receiver versions and available work. These checks took zero shell calls on the Macs. See [shared Codex access](Computer-workers.md#shared-codex-access). Local model turns stay scoped.

macbroke runs the [Ming renderer](Direct-images.md) and reports drawing progress. macold runs [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) locally using CPU ONNX Runtime. Voice notes are available through `phone_send_voice`. The ten preset voices are F1 through F5 and M1 through M5. The receiver accepts up to eight spoken parts and 1,000 characters. Each part can set speed from 0.75 to 1.35 and a pause of 0–3,000 ms before the next part. The supported expression tags are `<breath>`, `<sigh>` and `<laugh>`. Keep them out of the transcript. The stock voice request does not accept voice samples or custom model paths.

For named voices, use `phone_send_animated` with `voice` set to `owner` and the selected profile. The PC reads the chosen encrypted sample, then encrypts a temporary copy for macold’s current receiver. The Mac checks its digest and removes the transfer before calling its fixed local renderer under `~/dev/turtle-hares-voice`. Only the named computer runs personal speech synthesis. The PC checks the receipt against the profile, sample, text and output audio before it prepares the captioned note and MP4. A retry with the original ID collects the original result.

The Intel Mac produced the 7.77 s F3 and 7.51 s M1 samples in 3.91 s and 4.22 s of synthesis. I verified the paired downloads against both originals. A second test generated and transferred 6.57 s of speech in 5.41 s, including a 510 ms pause and two speeds. This was a small pilot. Speed varies with length and worker load.

## Initial plan

Keep desktop coordination in one native conversation. Use a separate worker for each independent job. Run a local model for high-volume work when it can return an answer that is cheap to verify. Merely connecting another computer to Codex does not move inference onto that computer. A signed-in Codex turn still uses the account. The worker mode is visible through `computers`.

## Inventory and recommendation

| Computer | Reported hardware | Initial local choice | Role |
| --- | --- | --- | --- |
| Windows desktop | Ryzen 5 3600X, six cores, 16 GiB DDR4, 8 GiB RTX 2080 SUPER | Qwen4 35B-A3B in its installed Ora 2.6-bit configuration. Switch to the existing Spark-X2.6 4B worker profile for small independent batches. | Long-context reading, code reviews, and local synthesis |
| macbroke | Apple M1 Pro, ten logical CPUs, 16 GiB unified memory, 445 GiB of disk space free at startup, macOS 26.4.1 | First quality trial with Ming-Image 0.2 Design, Standard in Phosphene. Test the existing Gemma 4 separately for understanding. | One high-quality image at a time, with image understanding as a possible second role |
| macold | Intel Core i5-7360U, four logical CPUs, 16 GiB RAM, 207 GiB disk free at startup, macOS 13.7.8 | Keep the current Codex connection. If local CPU inference is useful, test a compatible llama.cpp build with Qwen2.5-Coder 1.5B Q4_K_M first. | Bounded diagnostics, log summaries and small verification jobs |

The desktop reported a 1,048,576-token option for [Qwen4](https://huggingface.co/Qwen/Qwen4-35B-A3B). The local app defaults to compaction at 400,000 tokens. Those settings do not prove the PC can sustain a fully occupied context. The installed Spark worker supports up to three concurrent slots in the local team configuration. Running the heavy model and running the worker team are alternate uses of the same GPU. See [the measured desktop comparison](Local-model-comparison.md).

## What actually ran

Both named Codex workers took separate subtasks of one assessment request. Each returned the correct earlier desktop request ID and its own unique check code without being given either again. The Mac receivers reported 8.5 seconds and 9.2 seconds for their respective task turns. Windows checked the answers, the recorded owners and the transition through Review. These timings are for the cloud-backed Codex workers. An independent direct request to local Qwen3 8B on macbroke returned both arithmetic answers correctly in 14.8 seconds end to end. This measure includes loading and dispatch.

## macbroke

When asked specifically about the earlier assignment, the selected Mac conversation returned this excerpt from Cyrus.

> Um, I would look into making this an image generation node. So we only need to generate one image at a time and it needs to be as high quality as possible

It also returned “Possibly image generation and image understanding, like basically a multimodal.” Treat the second role as a possibility. The following choices are recommendations.

The Mac worker suggested [Ming-Image 0.2 Design](https://huggingface.co/inclusionAI/Ming-Image-0.2-Design) through Phosphene. I would test it first. [Phosphene’s documentation](https://phosphene.video/docs/images/) describes Standard at one megapixel with automatic layer streaming at 16 GB. Its [16 GB benchmark guide](https://phosphene.video/benchmarks/16gb/) lists the higher four-megapixel setting for machines with at least 24 GB. The [Artificial Analysis open-weight image leaderboard](https://artificialanalysis.ai/image/leaderboard/text-to-image/open-weights) ranked Ming first at the time of this check. That quality signal does not measure the streamed implementation on this Mac.

The original Mac reply, message `00000000-0000-4000-8000-000000000000`, picked Ming-Image 0.2 Design and named SDXL in Draw Things as its fallback. Z-Image Turbo was a later desktop suggestion based on CLI availability. Its setup was cancelled after checking [Phosphene’s standalone entry point](https://github.com/mrbizarro/Phosphene/blob/v5.2.15/scripts/ming_image/run.py). Use Ming for the first real image. Ask before switching to a different generator.

Use one render at a time. The [Phosphene 5.2.15 runner](https://github.com/mrbizarro/Phosphene/tree/v5.2.15/scripts/ming_image) supports the 16 GB profile directly. Use the standard 12 steps with full layer streaming and the generation-only manifest. Keep the Mac’s image-understanding workload separate. See [Direct images](Direct-images.md) for the request, result and verification path.

The authenticated inventory returned six Ollama entries. These are model-file sizes. Runtime memory also depends on the context, cached state and operating system.

| Installed tag | File size |
| --- | ---: |
| `dolphin3:latest` | 4,693 MiB |
| `qwen3:8b` | 4,983 MiB |
| `deepseek-coder-v2:lite` | 8,493 MiB |
| `qwen3:14b` | 8,846 MiB |
| `gemma4:latest` | 9,163 MiB |
| `gpt-oss:20b` | 13,154 MiB |

A subsequent local shell check on macbroke confirmed Ollama 0.21.0 and an installed `gemma4:latest` with digest prefix `c6eb396dbd59`, 8.0B parameters and Q4_K_M quantization. It advertises completion, vision, audio, tools and thinking. The [current registry](https://ollama.com/library/gemma4/tags) maps the floating tag to a different digest. Use the installed details for this Mac. Neither Phosphene nor Draw Things was in the system or user Applications folder. Image understanding should be tested with the existing model before considering another download. Qwen3 8B is a smaller installed text option. The 20B file alone takes roughly 12.8 GiB of a 16 GiB system, leaving little room for the OS and model state.

If the existing models underperform, the first new candidates I would compare are [Qwen3.5 9B](https://ollama.com/library/qwen3.5:9b) and [Gemma 4 12B](https://blog.google/innovation-and-ai/technology/developers-tools/introducing-gemma-4-12B/). Google's 16 GB target makes the latter worth testing, with limited headroom. [Artificial Analysis](https://artificialanalysis.ai/articles/qwen3-5-small-models) reports improvements from the Qwen3 generation along with high reasoning-token costs for some small models. A local comparison should measure total time and verified accuracy for the intended job.

## macold

No installed text model was visible through the loopback Ollama or llama.cpp endpoints during the initial inventory. That observation does not rule out model files elsewhere. [Ollama’s macOS requirements](https://docs.ollama.com/macos) specify macOS 14 or later and CPU-only inference on x86. The current [llama.cpp release workflow](https://github.com/ggml-org/llama.cpp/blob/master/.github/workflows/release.yml) targets Apple silicon for macOS. Do not assume a downloaded Mac binary will run on this Intel host.

The Mac worker proposed [Qwen2.5-Coder 1.5B Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF/tree/main), a 1.12 GB file, as a compatibility and throughput check. Its age is a reason to keep this test narrow. It has a modest footprint and a well-established model family. Check the compiler and CPU support for a [CPU build](https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md). A newer candidate, if the build supports it, is [Spark-X2.6 1.7B](https://huggingface.co/XHToken/Spark-X2.6-1.7B-GGUF). Free memory from one startup snapshot on macOS does not establish sustained memory pressure. No upgrade, model installation or operating system change was performed on this machine.

## Repeating the assessment

Use `worker_chats` with `includeComputers` to check availability, then `ask_workers` with the original job ID, a fresh round UUID, the selected computer names, the question and `inventory` enabled. For a tracked comparison, provide one distinct task ID per computer in the same order. Each worker receives its own inventory. One failed or offline machine does not block the other answers. Check recommendations against the inventory, current runtime documentation and a common test. No answer on the board authorizes a purchase or installation.
