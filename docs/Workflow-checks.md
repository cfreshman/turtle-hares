# Workflow check, December 19, 2026

Cyrus’s paired request `00000000-0000-4000-8000-000000000000` asks for the first five minutes to identify friction and the rest of a half hour to fix it. Keep Qwen4’s repository work intact. The purpose of the pass is to spend more time improving software and less time maintaining the harness.

| Friction observed | What counts as fixed |
| --- | --- |
| The original Mac receiver only checks its download once. Every code change requires another visit to Terminal. | Both active Macs can take a signed update, while idle, with no pairing or repeated manual start. The same worker chats remain attached. |
| A computer and its default Codex conversation are addressable, but a specific local or cloud model is not. | One catalog and one message tool resolve a named computer, provider, model and effort. Verify the answering model. Missing models and busy machines are explicit. |
| Some user instructions were read by the coordinator and never reached a worker. | The coordinator sees a quoted card’s source, relevant unassigned requests and earlier context. The original message shows independent delivery and acknowledgement. Named workers, linked cards and clear Jev matches can skip a coordinator turn. A last speaker alone never selects the next worker. |
| A local result was cut short yet marked complete. The long review has a real token count. | Expose truncated output, retry only eligible read-only computation with original scope, and keep active work alive. Do not equate a quiet terminal with an idle model. |
| Both Macs demonstrated commands and file edits. Graphical approval was unavailable on one, and the other reported a service startup error. | Carry supported, explicit per-app requests to Cards. Never manufacture an approval or present shell access as proof of desktop control. Surface genuine OS limitations. |
| Diagnosing a stall currently requires checking several services and reading too much content. | One compact status call identifies the coordinator, model jobs, unresolved handoffs, connected worker versions and next action without reporting chat contents. |

## Acceptance before moving on

Use real enrolled computers for the rollout, send short model-specific checks, verify the live Site and run the phone and controller regressions. A simulated reply tests a path. A live receipt proves a specific device answered. Keep those two results separate.

## Results from the enrolled machines

Both Macs retained their selected chats and Full access across updates. The first manual handoff on macbroke failed to locate Codex under the new Terminal environment. Cyrus restored it using local Codex. The next release added an executable and conversation check before releasing an older worker. The M1 Pro then picked up 77 automatically. The Intel Mac transferred to 77, recalled the setup details from its previous turn, and picked up 78 automatically. Both reached 80.

On macbroke, a direct local Qwen3 8B request returned both arithmetic values correctly in 14.763 s. The cloud target on that same machine also answered. A Ming-Image 0.2 Design render used the standalone Phosphene 5.2.15 runner, Standard, 12 steps and full streaming. The first 1024 × 1024 image measured 2,234,670 bytes with a 238.435 s worker interval and 4.469 GiB peak MLX allocation. The phone returned its display receipt.

The original GUI test on macbroke reached the phone and returned an approval. A retry showed Calculator at 0 and denied input. On macold the Computer Use service reported a startup error. It runs 13.7.8 and [the current desktop app requires macOS 14](https://help.openai.com/en/articles/9275200-downloading-the-chatgpt-macos-app). The separate shell and file tests succeeded outside the project on both Macs. Do not equate these results with graphical control.

## Chat reload measurement

The Playwright fixture in `tests/reload-browser.mjs` uses 960 synthetic encrypted messages and 192 photos. It adds 110 ms to each message request and 165 ms per photo. On one WebKit reload the first readable text and the first visible photo took 21.099 and 21.329 seconds on the release 78 checkout. With the published release 79 assets those times were 0.738 and 0.801 seconds. The equivalent Chromium times were 4.506 and 4.825 seconds before, 0.280 and 0.307 seconds after. The new client requested the latest page first and reused the encrypted photo cache. These measurements do not represent the owner’s physical phone or a production network.

## Follow-up on December 20

- Production receivers on both Macs kept their original conversation links. With release 87, each Codex worker ran five tools, no commands and no file edits to check the shared request, most recent message, queue, connected computers and ready tasks. I matched the returned message identifiers, work counts and versions against the handler. This proves shared context access during the assignments. Graphical input and OS permissions are separate checks.
- The local phone path returned 42 for the built-in arithmetic fixture in 34.468 seconds on the first call and 1.347 seconds on the next. Those times exclude transport from the user’s phone. An isolated routing replay verified that a named worker, a linked card and a clear active subject each required one worker delivery and zero coordinator turns. The twelve approved synthetic Jev samples are recorded for offline replay.
- The first [one-call handoff](Local-work.md) on a real read-only task exposed two failures. Qwen advanced 40 characters after receiving 5,400 characters, then a later attempt repeated empty searches. The file reader now advances automatically. Search separates literal matches from related lines, rejects repeats and switches away from unproductive searches.
- On the same assignment Qwen then identified a real contradiction between the controller guide and direct Qwen routing. I confirmed the handler and dispatcher conditions and corrected the guide. The successful attempt used 13 tool turns and took 284.9 seconds. The local runtime reported 54,277 prompt tokens across calls and 563 completion tokens for this attempt. Another attempt used 23,640 prompt tokens and 335 completion tokens. The initial interrupted run was unmetered. These figures do not cover cloud work, and there was no equivalent direct-run baseline.
- The isolated edit fixture changed one expression beyond the first source page. The immutable check passed on the candidate and on an independent rerun. Reissuing the same request returned the same task ID. The original file stayed byte-identical. The fixture uses scripted tool choices. Use it to verify the handoff, not to rank model quality.
