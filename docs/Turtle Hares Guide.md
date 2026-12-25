# turtle-hares

Open [the local app](http://127.0.0.1:3210/). After a reboot, double-click **Start Turtle Hares.cmd**. **Stop Turtle Hares.cmd** closes the local server and releases its loaded model when no task is active.

## A five-minute trial

1. Open **Fix a failing test** in Recent chats. Expand the two test results. The first catches the rounding error, and the second records the corrected result.
2. Open **Workspace** and choose **demo/packing.test.js**. Select **Run in sandbox** to run the nine checks again. The implementation is in **demo/packing.js**.
3. For another coding task, select the implementation file in Workspace, choose a sandbox test, and select **Use in chat**. Ask for a focused edit. The model sees the initial failure and can make up to three attempts. Review the changes and use **Undo last change** if needed.
4. Try **Compare models** on a prompt of your own. The answers are generated separately. Selecting an answer makes it the one used for follow-up questions. Comparisons do not write files.

**A check based on your sites.** Double-click **Check agent guides.cmd** beside the launcher. It downloads the public `/llms.txt` guides for Greeter, Post Co, Indie Internet Index, Utopian Jobs and sculpt.tools. It asks the local Spark 4B worker to extract the recovery tool and checks each result against the December 18 reference. A CHECK flag means to review an answer or a changed document. The script makes no authenticated site requests, saves no answers to chat and never submits a write. It needs an internet connection to read the five public guides. Start it when the local engine is idle.

The saved **Two workers, one answer** example records an earlier run with Llama. Qwen4 integrated two drafts into a working function. Independent sandbox checks verified twelve nonnegative inputs and two invalid inputs. Run **demo/test_duration.py** to repeat them.

## How the models share the PC

Use the picker above the message box to choose who starts. New chats default to **Qwen4 35B-A3B** and its **1M** window. Turn on **Team** to choose a worker model, its context per request, and the maximum number of simultaneous requests.

| Worker | Suggested use | Context per worker |
| --- | --- | --- |
| Spark-X2.6 4B | Default for code, edits and reasoning | 64K, 32K or 16K |
| Spark-X2.6 1.7B | Short drafts and experiments | 32K, 64K or 128K |

For long inputs, use Spark 4B. Three simultaneous near-64K prompts all returned the correct reference. The smaller model returned only one of three references exactly at each tested size.

Each model can solve the request, transfer it, delegate individual pieces, ask for review, or report missing input. Three workers share the same model weights and get separate context windows. The scheduler unloads one model before starting another. The task board records assignments and results. The final owner is the only model that can commit file edits in a Team turn.

Workers route using a short assignment. When they do the work, the app also sends the original request and earlier exchanges that fit. It counts tokens with the receiving model. If the latest request and required work alone exceed a worker's window, split the source into smaller inputs or keep it on the lead model. The lead's 1M window is separate from the three worker windows.

Press the square stop button to pause. **Resume team** reuses the latest checkpoint and optional guidance entered in the composer. Work that was in progress may repeat. To bound accidental loops, each run has a limit of ten tasks and a routing budget of fourteen decisions before workers must finish.

For unattended tasks, use **Run in background**. The queue stays on disk. It runs with the browser closed while the PC is awake and turtle-hares is running. Start the app again after a reboot. [Local persistence](Controller.md#local-persistence) recovers interrupted computation from the last saved step. Deliberate pauses stay paused. Check the task before resuming if a previous write may have taken effect. Closing a browser tab during an ordinary chat can cancel that reply.

Qwen4 and three large Spark worker windows can each put the GPU under substantial load. The lower window choices leave more room for other applications. Use the memory readings at the bottom of the sidebar to see total usage across this PC. You can still use Llama and Bonsai for manual comparisons and older conversations.

## Context

Click the context meter above the message box to see token usage, inspect the saved summary and see excerpts selected from prior messages. Pin any dates, IDs, requirements or constraints that must remain verbatim. In the million-token profile the default threshold is **400,000**. Change it in Chat settings. Shorter chat profiles use 85%. The model's window includes prompts, prior messages and generated tokens.

The app counts the formatted prompt using the active tokenizer. It compacts complete older exchanges before a reply, preserving the latest request. A single large first prompt can exceed the compaction trigger. The app will flag an oversized request. Automatic summarization can lose details, so the full transcript remains available in that browser's IndexedDB. Export it from the chat menu before clearing browser data.

## Connecting Codex

The user-level MCP server is registered as **turtle_hares**. If the tools are missing, restart Codex and open a new chat. In turtle-hares, **Task queue → Connect a persistent Codex controller** contains copyable instructions for a 30-minute session. The installed Codex client currently lists GPT-6.3 Astra for [Persistent mode](https://learn.chatgpt.com/docs/long-running-work?surface=app). Select Standard speed and ∞. The controller uses its own account and usage limits. This app stores no cloud-model API key.

The controller can use `check_queue` to fetch only pending IDs and states, then `read_local_task` on individual items. It can rest between checks. The ∞ setting by itself does not start a queue monitor.

- **Ask Codex** opens a draft. Review or edit the text and choose **Send to queue** to share it. You can also type “Ask Codex to …” in a chat. Only the approved draft is sent. The controller can use `controller_inbox` and `reply_to_chat`. The reply appears in the original chat when the browser picks it up.
- **Ask for research** places the question in the shared inbox. A connected controller must pick it up. A local model does not browse by itself.
- Enable **Request Codex review** on a queued task to share its results, test output and changed-line previews for review. A controller can mark it ready, request another revision, or ask for input. Revisions are bounded. “Ready” leaves publication to you.
- Keep private material out of the shared queue. Connected clients can read it. Chat history outside the queue is separate. This installation has no automatic GitHub push, deployment or repo import.

## Files and execution

With **Files** off, Qwen4 and Spark can call `run_python` and `run_javascript` in ordinary chat. Ask for a calculation and look for a tool result. Standalone snippets get an isolated runtime with no workspace access. Enable **Files** to work on saved files and run a selected test. Compare mode disables interactive tools.

The **Workspace** folder is the editor's boundary. Changes are saved directly there, with previous text kept for undo. Use working copies. The editor rejects links, absolute paths, hidden paths and unsupported extensions. File access is controlled by **Files** in chat and by a separate checkbox for queued jobs.

Tests run on a read-only snapshot of the top-level project directory. Root files share a snapshot with other root files. Avoid putting secrets in a project. The supported runners are CPython on Wasmtime and synchronous CommonJS-style JavaScript on QuickJS WebAssembly. Only relative local imports are available in JavaScript. These runners have time, output and memory limits. They do not provide a native shell, arbitrary package installation, a browser, Node built-ins or network access. A pass is limited to the selected checks.

## Phone alerts

Open **Phone alerts**. Subscribe with the [ntfy phone app](https://docs.ntfy.sh/subscribe/phone/) and the topic shown on this PC. Android can scan the QR code. On iPhone use the topic on ntfy.sh. Select **Send test** and, once received, **Turn on**. A generic status goes to ntfy.sh when a queue task finishes or needs attention. The relay can see the topic, connection metadata and generic message. Anyone with the topic can read or publish to it. **New topic** revokes the app's use of the previous address.

## Local installation

The app and controller live in **C:\dev\turtle-hares**. The registered MCP command points to it. Node.js serves the app on **127.0.0.1:3210**. Model files, runner binaries, dependencies, cached settings, revision history and queue data are under **%LOCALAPPDATA%\OrbitLocal**. That internal folder retains the prototype name. Llama 3.2 uses the pre-existing GGUF on this PC. No Ollama service is required for chat. The new models run through local llama.cpp builds. This is a text and code setup.

The original launcher and source are included here. To unregister the bridge, the command is `codex mcp remove turtle_hares`. This leaves the app and its data in place.

