# Work on another computer

A computer can read the shared board as soon as it pairs. To receive work from the desktop it also needs a running receiver. These are separate states in **Tasks → Computers**. Mac pairing works over HTTPS and does not use a webcam or require a shared Wi-Fi network. No inbound port, SSH service or second phone pairing is needed.

## Notes on a task

Open a task in **Tasks** to see its notes, newest first, with an author and time. A paired Mac uses `board_notes` with `id` set to the task UUID. The PC uses `workspace_board` with the same fields and `op` set to `notes` inside `command`. Use `action` set to `list`, `add` or `delete`. To continue a list, pass the returned `before` value. To add a note, pass `text` and a fresh UUID in `key`. Reuse that key if the request times out. To remove a specific entry, pass its `noteId`.

Notes belong to the task across edits and linked status updates. They leave the task description, claim and job untouched. Note content is encrypted with the shared board key and visible to board members. Treat notes as project context only.

## Start a Mac

For the already paired Macs, check `system_health` and `model_catalog` first. An online receiver on version 76 or later updates itself. If a Mac needs local attention, ask its existing Codex chat in plain English to resume its paired turtle-hares receiver with the saved worker conversation and the previously selected permissions. Keep every credential local. The instructions below describe the initial setup and manual fallback.

On the Mac, open [the worker setup page](https://hub.example.invalid/connect). If the board is already linked, keep **Already linked** selected. Choose the runtime on the Mac, click **Copy start command**, paste into Terminal and leave the window open. **Control + C** stops the receiver. After reboot, run the command again. The command downloads the current browser-published connector into a temporary folder, verifies its digest and uses the existing owner-only board credential.

| Mode | What runs on the Mac | Requirements |
| --- | --- | --- |
| `codex` | One persistent [Codex App Server](https://learn.chatgpt.com/docs/app-server) conversation for tasks and direct coordination messages. Turns use the signed-in account. | A current, signed-in Codex CLI and available plan usage |
| `codex-local` | The [Codex CLI’s local provider](https://learn.chatgpt.com/docs/developer-commands?surface=cli) using an installed Ollama model | A compatible CLI and model with suitable tool support |
| `local` | Text inference directly through Ollama on loopback port 11434 or a llama.cpp server on loopback port 8080 | An installed, compatible local text model |

Node.js 22 or later runs the connector. Choose the mode on the computer. It does not switch providers when the selected runtime fails. To select a specific model, pass its ID after the mode in the start command. Check available local names with `node turtle-hares-worker.mjs inspect`. The local path uses the installed model list. To disable all Ollama cloud features at the runtime itself, see the [Ollama FAQ](https://docs.ollama.com/faq). No payment or extra download is required for the built-in connection test.

## Use an existing Mac conversation

In Codex mode, pick the worker conversation on the Mac at first start. Select only the chat whose context should inform desktop assignments. The conversation list, titles and actual Codex thread ID stay on that computer. For a new worker choose **N**. The receiver opens one native thread for both tasks and messages. Once a new chat has taken its first turn, the receiver can restore its ID after a restart. If the selected thread cannot be resumed it stops instead of silently starting over. To change the selection use [Choose a worker chat](https://hub.example.invalid/connect#chat). Stop the current receiver first.

Use `worker_chats` with `includeComputers` to see current worker availability. Use `worker_chat` with the exact computer, the original request in `job`, a unique message `id`, the bounded `body` and optionally `goal`. Read the returned answer or question. Reply using the same job and a new message ID. Short messages leave board status alone. Use `worker_history` for recent exchanges on the selected link only. Keep unrelated private chats and the original transcript off the wire.

Use `ask_workers` for one question to multiple named machines. Use `inventory` to include each worker's own OS, CPU, RAM, free disk space and model list as observed at startup. One round has a single UUID and a separate delivery ID per recipient. Each eligible worker takes a Codex turn. A retry with the same round ID retrieves existing responses. A busy or incompatible computer reports its state. It is never replaced with another model.

## Assign a task from the PC

1. Use `computers` or `node controller.cjs computers`. Choose a machine with `online` true. Check its mode, current assignment, architecture, memory and runtime list. An old board timestamp alone is insufficient.
2. Use `workspace_board` to find or create an unclaimed task for the Mac. A parent and its children have independent claims. Use `waiting` to express actual prerequisites. An offered task must be open, available and unblocked.
3. Call `send_to_computer` with a new UUID in `id`, the exact computer name or ID, the selected `mode`, the shared task UUID in `task` and `kind`. Choose `check` for a capability round trip. Choose `work` and include a short, standalone `objective` for model work. The receiver never interprets a task description alone as authorization.
4. Use `computer_result` with the assignment ID. `offered` means a message is waiting for that receiver. `running` means the receiver claimed the task. A successful answer is returned for review. Check it independently and use the current task version and claim epoch for any further edits. The desktop sends the phone response.
5. Use `cancel_computer_task` with the assignment ID when appropriate. A cancellation requested during execution takes effect when the receiver sees it. Check the response. Never assume an offline process has stopped.

For a tool that is missing from an older desktop session, pipe its JSON arguments into `node controller.cjs TOOL -` from the project. Do not pass private workspace keys in arguments or copy them between machines.

## Limits and recovery

Use `model_catalog` to select the exact computer, provider and model. Send a short question with `message_model` and include the current paired job, a fresh UUID and the body. Reuse that UUID for a retry. If the initial wait returns an offer or a running turn, use `model_result` instead of sending the question again. Check the provider, model and answer in the response. A local model on a Mac uses the loopback runtime on that Mac. The desktop can continue a long review on another model. A local desktop request does not queue behind a busy engine unless explicitly requested.

The foreground receiver checks the published release at startup and every 90 seconds while it runs. It checks the signed manifest, size, SHA-256 and Node syntax before using a newer file. The receiver hands off when idle. Its supervisor restores the previous release if the new process fails before reporting ready. The selected chat and access mode are retained. Stopping the foreground process or restarting macOS stops the updater too. This does not install a login item.

Supported Computer Use choice forms appear in Cards. Only a decision from the paired phone for that request can approve one. Expiry, dismissal or replacement of the phone cannot grant access. Operating system privacy permissions and unsupported native prompts still need local attention.

A single foreground receiver takes one job at a time. It checks for work about once a second during a conversation and every four seconds after activity subsides. There are no idle model calls. A short-lived session key separates private work from general board entries. Each brief and result is encrypted between the registered PC and the current receiver. The relay sees machine identifiers, the chosen mode, task identifiers, timing, state and message sizes. A board connection alone shares tasks and status. A local model gets the material scoped to its job. A signed-in Codex assignment can also use the shared tools described below.

### Shared Codex access

An approved Mac runs a local stdio [MCP server](https://developers.openai.com/codex/mcp) in its existing [Codex App Server](https://developers.openai.com/codex/app-server) conversation. The signed receiver supplies this configuration for its process. It does not change other Codex profiles. The saved conversation link, computer identity and phone pairing must match the grant.

Use `computers` to check `sharedTools`. Use `node control/peer-access.mjs list` on the handler to inspect the grants. For a newly authorized Codex receiver use `node control/peer-access.mjs allow NAME COMPUTER_ID` with the verified name and ID. To revoke the grant use `node control/peer-access.mjs remove NAME`. Removing a computer on the phone revokes its board access and ends its assignments. Replacing the phone or choosing a different worker conversation invalidates the old grant.

During a native assignment, the worker can call `read_local_task`, `phone_messages`, `work_status`, `computers` and `phone_activity`. The five board operations remain available. A scoped support assignment only receives relevant conversation excerpts and counts. A local-model turn, a speech request and an image job never open shared Chat tools. The handler routes the encrypted tool requests, keeps the original assignment and checks its pairing again. Calls expire after 35 seconds. Machine-level permissions and app availability still depend on each Mac. Only the responsible responder closes the original request.

The signed-in receiver starts in `~/dev/turtle-hares` or the absolute folder chosen locally using `TURTLE_HARES_WORKSPACE`. It keeps Codex's normal local command, file, and test tools enabled. The Mac chooses **Project workspace** for edits within the project, or **Full access** to allow the signed-in Codex worker to use files and network resources across that Mac account. [Codex permissions](https://learn.chatgpt.com/docs/permission-modes) and macOS protections apply. Full access is a broad grant. Only run its command with a trusted desktop and a dedicated worker conversation. The desktop cannot choose the access level in an assignment or change it mid-session.

Additional local approvals are displayed in Terminal. Accepting one does not persist a new rule. [Graphical Computer Use](https://learn.chatgpt.com/docs/computer-use) depends on the desktop app, which apps the user has allowed and macOS Screen Recording and Accessibility permissions. A successful shell operation alone cannot prove those permissions. The local inference mode has no file or shell tools.

For an authorized `workspace-check`, the receiver generates a fresh seed and a temporary test folder. The native worker reads the seed, creates a file, runs a Node check, edits the file and runs the check again. The receiver checks both outputs, the edited bytes and a successful native command receipt. In Full access mode the folder is in the home directory outside the project. In project mode it stays inside the selected folder. The receiver cleans up only its own test files. A worker’s claim of success has no effect on this verification.

The browser download check detects stale or incomplete updates. The hosting service and installed software on each endpoint are part of the trust boundary. This is designed for the owner’s trusted computers.

An offer expires after 90 seconds. An interrupted job is not replayed automatically. A newer claim or revoked credential rejects a stale result. If a machine disappears, check what happened to its work before releasing its claim from the phone. Revoke access under **Computers** to unlink the device. The relay prunes old work orders after seven days when a receiver connects. Keep the original task and a short verified outcome on the board.
