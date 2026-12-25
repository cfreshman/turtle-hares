# Hand off a local task in one call

Use a local worker for a longer scoped search, repetitive edits or a checkable transformation. A small fix that already fits the controller’s context usually takes less work to do directly.

## Start with the request

1. Read and acknowledge the original paired request. Preserve the user’s exact goal. Check whether there is already a local job or candidate for it.
2. Save the next step with `work_checkpoint`. A local assignment remains tied to that open phone request and its active pairing.
3. Choose the authorized source files and the paths that may change. The local CLI builds the snapshot itself. Sending filenames avoids a second copy of the source in the Codex conversation.

Run `node controller.cjs delegate -` in the project directory with a JSON object on standard input. Use the actual job UUID and a unique stable request key. A manifest file uses the directory containing the manifest as the base for its root.

```json
{
  "sourceRequest": "ORIGINAL_PHONE_JOB_UUID",
  "requestKey": "example.multiplier.01",
  "root": ".",
  "title": "Correct the multiplier",
  "edit": ["example.cjs"],
  "checks": ["checks.cjs"],
  "seconds": 120
}
```

The CLI automatically includes the current request. Add up to 15 relevant owner message IDs with `contextMessages`. An optional short `objective` can clarify the assigned part. Do not put secrets in a brief or note. Use `read` for existing read-only source, `edit` for existing writable files and `create` for new candidate paths. List each path once. The selected checks are readable and immutable. All writes apply to the candidate. The worker has no host shell.

The worker can read the scoped request, inspect the queue, list files, search text, page through source, replace a unique passage, write a candidate file, run the selected checks in WebAssembly and finish with evidence. A file search distinguishes literal matches from related lines. Reading the same file again without a line number advances to the next page.

## Review a result

The default is to return immediately. A positive `seconds` waits locally for that one task. A timeout leaves the task active. Retry an uncertain submission with the same request key and unchanged inputs. For a known task use `node controller.cjs wait TASK_ID 300`. Check `task_summary`, inspect the changed lines and repeat the assigned checks using `candidate_verify` at the same revision. Approval never merges or pushes files.

The receipt includes the local model’s reported prompt and completion tokens when available. Prompt counts can include repeated context across tool calls. `localUsage` covers the most recent run. `earlierLocalUsage` adds previous attempts with recorded counters and flags an interrupted run as partial. These counters cannot measure Codex billing. Compare setup, intervention, verification and integration with direct work before making a savings claim.

## Findings worth sending

Start with a current user outcome. Confirm that the app is still relevant and the issue affects the current version. Show the behavior, the smallest useful change, how to reproduce it and the check that would demonstrate improvement. A quick source observation can be a hypothesis. Mark the uncertainty and leave out speculative priorities. Avoid producing a set of reports just because a queue finished.

Use `node tests/delegate.mjs`, `node tests/local-reader.mjs` and `node tests/source-search.mjs` for the isolated checks. The tests simulate the model calls and use the real file and WebAssembly paths where applicable.
