# Jev in turtle-hares

## Phone messages

Production decisions use `jev-1.16.0`. TypeSafe’s [model table](https://docs.typesafe.ai/models) mapped `jev-latest` to 1.14.0 on December 20. Each stored reading keeps the version returned by the service. New requests can include eight independent highlight judgments in the same call as the scores. Select at most four, without reserving any trait. If none stand out, the message menu still opens the full chart. User scores are always hidden, including older readings.

With Jev scores enabled, TypeSafe can analyze eligible new Auto and Cloud messages and assistant text, including standalone posts. The original question is optional for a separate coverage estimate. For an unnamed follow-up, the PC can include up to five recent eligible text turns with their speakers in that same request. Jev can choose among all available Agents profiles. It receives their display names, visible role and computer, and stable short references. The PC keeps the actual request IDs, device IDs and connection details local and checks the original receipts before handing off work. The current message and each of five recent turns retain up to 5,000 characters apiece. The PC checks the complete input before shortening oversized text, keeping both ends. The latest public progress line can accompany its active request. An authenticated voice-note post can be represented by its speaker and a generic marker without audio or a transcript. A direct quotation of a distinctive clause from a single verified reply can identify the speaker locally. For inferred routes, the local receipt records the recipient and exchange votes and why a fallback was used. It omits attachment contents, direct agent conversations, private text, opted-out turns and local-only work from that context. Choose **Rate with Jev** to request scoring of one earlier assistant message. Local turns are excluded. Sensitive text filters are imperfect. Turn scores off when appropriate.

With Jev message scores enabled, a message and all its attached images form a single scoring request. The same rule applies to owner messages, standalone assistant posts, linked replies and image-only posts. Local turns stay out. The PC strips image metadata, fits the [image requirements](https://docs.typesafe.ai/images), and checks that the entire album is present before scoring. The phone has no second image switch. The content of each attachment is part of the request to TypeSafe.

The PC honors explicit destinations and authenticated replies first. It can use one combined intent, subject and trait judgment for the remaining text. A weak match, timeout or missing result leaves the ordinary route available. The handler checks that the same job and owner are still active. A name or explicit card can reach the owner even when scoring is off.

The inline readings are subjective. Tap a percentage to see the trait definitions, a radar chart and recent trends. A rating is the estimated strength of that trait. Confidence describes the concentration of Jev’s rating. Coverage is a separate estimate of whether individual parts were addressed. None of these verifies factual accuracy. See [TypeSafe confidence](https://docs.typesafe.ai/confidence) and [Choice](https://docs.typesafe.ai/primitives/choice).

Use the recorded synthetic cases in tests/jev-sample.json for offline checks. The approved text calibration run was limited to twelve calls. A separate approval covered one synthetic red-square request on 1.16. Both budgets have been used. Ask before running another paid test.

## Explicit PC judgments

The local lead or a light worker can consult TypeSafe for one bounded judgment per response. The local model receives the result as tool data and owns the answer. Jev cannot invoke another tool or take an action. Memory writes remain independent.

In an interactive PC chat ask “Use Jev” followed by the specific question. Local API callers can set `allowJev: true` for an authorized non-sensitive turn or a text-only `submit_local_task`. Set it to false to disable. File, project, trial, preview and comparison work stay outside the tool. Installing the TypeSafe Codex skill does not grant access to any project data.

* `predicate` returns the probability of yes. Above 0.7 means true, below 0.3 means false, and the middle returns null. The displayed confidence is the larger of the two probabilities.
* `choice` returns one of the caller's alternatives and its zero-based index.
* `score` returns a fractional position on the supplied ordered levels starting at zero. Choice and score report the provider's confidence. This indicates concentration of the model's prediction and does not guarantee correctness.

Keep explicit PC calls to a short question, focused anonymous facts and optional alternatives. Never send private notes, chat histories, credentials or code. Filters reject some common secrets and copied passages but cannot identify every sensitive fact. Keep sensitive work local. An invalid result or unavailable service returns an error. There is no fallback to another provider.

For a user-approved PNG or JPEG, the authenticated local chat API can supply a single prepared base64 image as `jevImage` alongside `allowJev: true`. Strip metadata first. A model cannot choose a file path or URL. Only that request opts in to TypeSafe's experimental image feature. The phone uses its own message scoring setting. Use a concrete predicate such as “Is a bicycle visible?” and retain Codex for open-ended descriptions. Confirm consequential or uncertain conclusions independently.

The server reads only the Turtle Hares project entry `TYPESAFE_API_KEY` from the ignored .env.local. No key belongs in any UI bundle or chat. Use `node tests/jev.mjs` offline. The optional `--live` switch uses the project key for four paid synthetic judgments, including a generated red-square fixture, without sending personal material.

See [TypeSafe questions](https://docs.typesafe.ai/primitives), [experimental image limits](https://docs.typesafe.ai/images) and [pricing](https://typesafe.ai/pricing).
