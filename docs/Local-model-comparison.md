# Local model trial on the Windows PC

December 19, 2026

Keep Qwen4 as the current general worker. Muse Glimmer 1.5 ran locally on this PC and gave the right answers to both short questions. Its memory margin was extremely small. This comparison does not establish which model is smarter.

## Conditions

The PC had a Ryzen 5 3600X, an RTX 2080 SUPER with 8 GB of VRAM and 16 GB of physical memory. Windows reported two 8 GB DDR4 modules at 2133 MT/s. Neither model ran alongside the other. The scheduler waited for a boundary in the existing reviews, reserved the local engine and resumed queued work on release. The original inputs and scopes of all 16 reviews were rechecked.

The engine used the installed llama.cpp server, one 4,096-token slot, six CPU threads, a 288-token output limit, temperature zero, seed 7241 and the low reasoning level on both models. Qwen4 used the installed 35B-A3B Ora 2.6-bit weights with 31 MoE layers on CPU. Glimmer used the [official 1.5 30B GGUF](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-GGUF) text model with 21 layers requested on GPU. There was no vision encoder, speculative draft model or runtime patch. The app’s normal long-context settings were unchanged. These measurements do not demonstrate a full million-token session.

## Results

| Measurement | Glimmer 1.5 | Qwen4 |
| --- | ---: | ---: |
| Server startup | 81.46 s | 114.00 s |
| First prompt through final answer | 75.59 s | 163.39 s |
| Total through first answer | 157.05 s | 277.39 s |
| First prompt decode | 2.02 tokens/s | 9.72 tokens/s |
| Second prompt through final answer | 49.92 s | 9.63 s |
| Second prompt decode | 2.35 tokens/s | 17.79 tokens/s |
| Peak model process working set | 8,960 MiB | 8,478 MiB |
| Peak total GPU use | 7,567 MiB | 5,555 MiB |
| Lowest available system RAM | 72 MiB | 602 MiB |
| Correct values | 2 of 2 | 2 of 2 |
| Exact plain-integer format | 2 of 2 | 1 of 2 |

The first task asked for the value of a JavaScript filter and reduction. Both returned 10. The second asked for the critical path through four dependent tasks. Both gave 14. Qwen4 added Markdown bold formatting to that second integer. The benchmark scorer counted that as a formatting miss.

Glimmer was faster from a cold launch. Qwen4 spent 161.22 seconds in prompt processing on its first request. Its second request completed about 5.2 times faster than Glimmer’s second request. These are individual observations with different native tokenizers and different OS cache states. Available RAM at startup was 9,107 MiB for Glimmer and 10,092 MiB for Qwen4. Peak GPU use includes the desktop. The recorded working set does not include all memory mapped on disk.

Earlier attempts included a timeout on longer tasks, a generation limit too short for Glimmer, incompatible Qwen template options and a Glimmer stop under sustained low memory while other browser checks were running. Those failures explain why the final prompts were short and run separately from the browser checks. Retain the safety cutoff. The successful runs used the same prompts and generation settings. Qwen4 measurements are in `work/glimmer-trial/comparison-third.json` and the isolated Glimmer run is in `work/glimmer-trial/comparison.json`.

## Hardware choice

A matched 2×32 GB DDR4-3200 kit would leave room for desktop work, larger prompts and additional testing. A matched 2×16 GB kit is the lower-cost capacity upgrade. The [motherboard specifications](https://www.asus.com/motherboards-components/motherboards/prime/prime-x570-p/techspec/) list four slots and up to 128 GB. Check the exact kit against the board’s compatibility list. [G.SKILL](https://www.gskill.com/faq/1502180912/DRAM-Memory) cautions about combining kits. Extra system memory cannot increase the GPU's VRAM. No parts were bought and no firmware settings were changed.
