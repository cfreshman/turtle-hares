# Models and runtime selection

**Windows 11 · Ryzen 5 3600X · RTX 2080 SUPER (8 GiB, compute capability 7.5) · 16 GiB installed RAM · NVMe storage**  
Evaluated on this PC on December 18, 2026.

## Why this combination

**Qwen4-35B-A3B** is the primary model. It has the native context size requested, and its mixture-of-experts design lets the PC work with a subset of the weights per token. The “50-something” count includes about 20.5 billion additional table entries as parameters alongside the roughly 35 billion main parameters. The [architecture announcement](https://huggingface.co/blog/qwen4) and [Qwen model card](https://huggingface.co/Qwen/Qwen4-35B-A3B) describe the design and native 1,048,576-token window.

I chose [Ora's 2.6-bit build](https://huggingface.co/oracomputing/Qwen4-35B-A3B-Ora-GGUF). The model file is 11.87 GB and the separate lookup table is 11.52 GB. The 3.5-bit build needs 15.49 GB before the table and runtime overhead. It would put the active model over the memory normally free here. The smaller build loses some quality. The publisher's reported scores are benchmark-specific and cannot establish how it will perform on a particular project.

**Spark-X2.6** is the worker family. Both [4B](https://huggingface.co/XHToken/Spark-X2.6-4B-GGUF) and [1.7B](https://huggingface.co/XHToken/Spark-X2.6-1.7B-GGUF) were installed from the publisher's Q4_K_M builds and checked against the published SHA-256 hashes. The 4B is the default. Both use the same upstream CUDA build with a single shared copy of the selected weights.

**Worker context check.** Spark 4B handled three simultaneous prompts of 65,328, 65,327 and 65,327 tokens. All three returned their distinct starting references exactly. The smaller 1.7B loaded three 128K slots, but achieved only one exact answer out of three at each tested size of 128K, 64K and 32K. Its default is now 32K. All three sizes are marked experimental. The test uses repetitive filler and scores exact responses, so it combines retrieval and instruction following.

**Llama 3.2 3B and [Bonsai 2.5 27B](https://huggingface.co/prism-ml/Ternary-Bonsai-2.5-27B-GGUF)** remain available for comparisons and existing jobs. Neither is used for new automatic assignments. Llama is a pre-existing 2 GB GGUF. Bonsai uses 5.99 GB of ternary weights and [PrismML’s Windows CUDA runtime](https://github.com/PrismML-Eng/llama.cpp/releases/tag/prism-b12368-cefef7c).

## Three-worker trials

The same 36 synthetic tasks ran twice with different sampling seeds. The evaluator sent three concurrent requests at a time to three isolated slots on one loaded model. Each request used a 520-token output limit with reasoning disabled. Each model used its intended worker configuration. This compares usable configurations, so it includes differences in cache precision and context settings. No user repositories or conversations were in the tests.

| Configuration | Functions | Edits | Data and constraints | Routing | Total | Correct attempts per minute |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Spark 4B · 64K · Q4 cache | 16/24 | 6/18 | 4/18 | 12/12 | **38/72** | **58.2** |
| Spark 1.7B · 128K · Q8 cache | 6/24 | 2/18 | 8/18 | 7/12 | 23/72 | 57.2 |
| Llama 3.2 3B · 8K · Q8 cache | 3/24 | 0/18 | 0/18 | 10/12 | 13/72 | 29.9 |

The rate divides passes by elapsed batch inference time after warmup. It excludes switching, grading and retries. Spark 4B completed the 72 attempts in 39.2 seconds and 1.7B in 24.1 seconds. The larger model passed 18 of the 36 tasks on both tries, compared with nine for the smaller model. In a separate single pass with low reasoning and a 160-token thinking cap, 4B passed 22/36 and 1.7B passed 18/36.

Python and JavaScript answers had to pass execution checks in WebAssembly. An edit needed an exact, unique match and a passing result after replacement. Data and routing tasks required the correct JSON. All 36 reference answers passed the grader. Results only describe this small task set, which contains repeated examples. Independent checking remains worthwhile, particularly for patches.

## Alternatives considered

| Option | Assessment on this machine |
| --- | --- |
| [Meta Muse Glimmer 1.5 30B](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-GGUF) | Strong published results. The dense 15.69 GB text file alone exceeds the typical combined free physical memory measured at setup. Its memory access pattern makes disk spill unusually costly. It was not benchmarked here. |
| [Qwen3.5 9B](https://ollama.com/library/qwen3.5:9b) and [MiMo V2.6 Distill 9B](https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Distill-Qwen-9B) | Useful for smaller cards. Qwen4 is the better fit for the requested native window. The initial Qwen3.5 download was canceled and the partial files removed. |
| [Strata](https://github.com/0xra0/Strata) and [llamAmpere](https://github.com/JakeATX/llamAmpere) | Strata lists a 12 GB VRAM floor. llamAmpere targets Ampere. The RTX 2080 SUPER uses Turing. |
| [PolyStrata](https://github.com/simplexai-labs/PolyStrata/blob/main/docs/models/qwen4.md) | The December 17 Windows release successfully ran the same Ora weights with the direct SSD lookup option. Its fast 8K result is promising. I did not verify a 1M run on this backend. |
| Existing GPT-OSS 20B | The installed Ollama reader reported a tensor size overflow while reading the model metadata. Its existing files were left alone. |

## What “1M” costs

The 1M profile uses a local CUDA build targeting this exact GPU, derived from [llama.cpp experimental SSD cache changes](https://github.com/ggml-org/llama.cpp/pull/34111) at commit `c00ed713e2f2ba5f614e2d41372d978bca9a5c4f`. The patch was closed without being merged. The successor draft's Windows path was unavailable when checked. I made a local C++ overload explicit to compile the parser with the installed Visual Studio 2019 toolchain.

The engine keeps the sparse attention index on the GPU, uses a small fixed RAM cache, and backs older attention data with temporary files on the NVMe SSD. The embedding table is read on demand. The cache uses 4-bit keys and values. Long inputs increase processing time and disk traffic, and available memory changes with other apps. A million-token context is a capacity setting. It does not guarantee perfect recall. A desktop app or game using extra GPU memory can force slower operation or a failed load.

## Measurements on this PC

**Team with Spark 4B.** A live task requested separate checks for zero, 16 and 60 billable minutes. Qwen4 assigned the three cases, unloaded, and resumed after three Spark 4B worker calls completed. The finished Python function passed eight inputs in WebAssembly. End-to-end time was 163 seconds including loading, routing and reasoning. The user explicitly requested three subtasks for this check. Other prompts can take different paths.

**Compaction threshold.** A separate preview formatted and counted synthetic input with the active tokenizer. It kept 399,999 tokens, compacted at 400,000 and retained the test identifier and date. The latest request occupied most of that input, so the resulting prompt still used 399,559 tokens. The threshold is a trigger, not a guaranteed reduction to a fixed size.

These are individual tests with normal desktop applications open. Generation rate excludes loading and prompt processing. The inputs and sampling options varied across runs. Use the figures to estimate responsiveness. Quality depends on the task.

| Test | Observed result |
| --- | --- |
| Qwen4, experimental 1M configuration | 13.25 generated tokens per second on a short explanation. The app uses 34 expert layers on the CPU, 32-token microbatches and 128 MiB of RAM for the SSD cache. |
| Qwen4, [upstream build b13468](https://github.com/ggml-org/llama.cpp/releases/tag/b13468), 8K | 17.31 and 18.20 generated tokens per second on two warm requests. First use took several minutes including CUDA initialization. |
| Qwen4, PolyStrata v0.2.20-poly.16, 8K | 38.70 generated tokens per second on a 94-token run. This was an engine benchmark with a direct token prompt. It is not the application's 1M profile. |
| Bonsai 2.5, PrismML fork, 8K | Approximately 9 tokens per second on the six short prompts. |
| Llama 3.2 3B, 8K | Roughly 120–148 tokens per second in warm runs. In a live handoff, two simultaneous Llama tasks completed and Bonsai returned to finish the answer in 55 seconds end to end. |

**Long-context checks.** The runtime reported a 1,048,576-token slot, accepted an exact 1,000,000-token prompt and began processing it. I stopped that capacity check after the first 512 tokens. I did not run a full million-token retrieval benchmark. Separate synthetic prompts of 8,192 and 16,384 tokens were processed in full. Both returned the exact marker from the beginning. The latter took 123.61 seconds, with 157,003,776 bytes of backing files observed on disk. Diverse real documents may perform differently from repetitive test text. Full-window input can take hours and put heavy pressure on RAM and disk.

**Compaction checks.** The real Qwen4 tokenizer measured 399,999 tokens without triggering compaction. At exactly 400,000 tokens, the model summarized an older exchange and kept the code and deadline. The new prompt measured 399,559 tokens because nearly all the test text was in the latest message, which is kept intact. In a separate 8K test the prompt shrank from 7,391 to 2,216 tokens and both subsequent answers retained all four requested details. These tests do not establish equivalence to [OpenAI's compaction implementation](https://developers.openai.com/api/docs/guides/compaction). Local compaction uses [context-compact](https://github.com/HalfEmptyDrum/Context-Compactor) and [SQLite FTS5](https://www.sqlite.org/fts5.html) to recover relevant original excerpts.

## Where the idle PC helps

- Reproduce a reported bug in a small working copy, preserve the failing test, and have the model propose a change that passes it.
- Generate edge cases in parallel. Keep the ones that actually exercise different behavior.
- Turn a set of issue descriptions into acceptance tests, or compare two models on a tricky requirement.
- Draft a report overnight. Let the controller resolve dated claims from primary sources, review the results, and ask for targeted revisions before sending an alert.

The local runners can verify standalone Python and CommonJS examples. Larger projects that depend on npm packages, browsers, databases, or native binaries still need their normal build and review environment.

**End-to-end test.** Qwen4 chose two subtasks, switched to Llama for simultaneous drafts, and took ownership again to produce the final Python function. This took 86 seconds. The final code passed 14 independent checks in [Wasmtime](https://docs.wasmtime.dev/security.html). A second example used [QuickJS WebAssembly](https://github.com/justjake/quickjs-emscripten) to reproduce and fix a failing rounding test. The execution tests covered blocked host-file and network access, read-only files, rejection of Windows junctions and hard links by the editor, stale-write protection, undo and interruption of an infinite JavaScript loop. These are scoped functional checks, not a comprehensive security audit.
