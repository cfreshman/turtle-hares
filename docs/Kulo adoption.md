# Kulo adoption audit for Turtle Hares

Reviewed upstream revision `2a0079c57baf25ef7ea4947ddc45153825ee2e7b` (22 Dec 2026). [Repository](https://github.com/moonoops/Kulo). Source package inventory: 11 packages, 1,032 tracked package files. This is a package-level audit and a closer inspection of the task, conversation, memory, UI and delivery modules, not a line-by-line security audit or a claim that Kulo has been run.

## Highest-value change: stable goals, not message-jobs

Kulo separates chat submissions, conversation topics, worker tickets, work boards and scheduled check-ins. A chat can have many turns without creating a ticket. A ticket includes a title, goal, scope, acceptance criteria, assignment, status, report, origin topic and optional board reference. Task boards retain decisions, verified facts, constraints, handoffs, and corrections. See `packages/protocol/src/tickets.ts`, `packages/hub/src/chat-submissions.ts`, `packages/hub/src/task-boards.ts`, `packages/hub/src/ongoing-tasks.ts` and `packages/web/src/features/tasks/task-model.ts`.

TH already has standalone encrypted plan/card records, notes, parent links and dependencies in `messages/site/public/board-data.mjs` and `control/board.mjs`. The automatic task list is currently derived from `jobs` and linked one job to one message (`cloud_tickets.source UNIQUE`; `phone_receipts(device,message)` has one job). Don't replace the working board or reuse its edits as an execution mechanism. Instead, make a stable user-visible task separate from chat and its execution attempts, preserving the existing permission boundary.

Suggested user-visible behavior:
- Ordinary conversation, questions, acknowledgments and status requests only produce chat, not another task card.
- A genuinely new deliverable can be recorded as a new card, with a concise objective and what counts as done.
- A clarification, correction or follow-up about that deliverable attaches to the existing card and updates its latest notes/timeline, rather than creating a duplicate card.
- Multiple related work items may appear under one card or plan; keep execution attempts and user-visible task progress distinct. Explicit user direction and existing per-action approvals remain authoritative.
- Finished/blocked/needs-decision states should reflect verified work and actual blockers, not merely the end of a turn. One card can retain many messages and outcomes.

## Jev and task identification

The existing `control/handler-intelligence.mjs` already judges message intent and whether it continues an open task, selecting a subject from a small candidate set. TypeSafe supports independent Noul probabilities (`answers[id].noul`) in one bundled request. Add questions about whether a message is requesting a new durable deliverable, continuing an existing durable goal, or merely discussing/reporting/asking status. Use deterministic decisions in code; start at 0.70 for strong positive judgments in line with TypeSafe guidance, with ambiguity handled separately. A generative model can draft a short task title, goal, acceptance criteria and evidence references when a new task or meaningful revision is justified, but should not turn every turn into a new task. The previously staged per-recipient probability experiment is not deployed; actual multi-recipient delivery is a separate issue requiring independently attributable receipts. No threshold experiment or live model test has been approved.

## Source-derived adoption priorities

1. **Adopt:** data separation (chat / goal / run / plan). Kulo `tickets.ts`, `task-boards.ts`; TH already has independent card primitives. Add structured task history rather than copying the full Kulo backend.
2. **Adopt:** task detail timeline with evidence and output links, including status, owner, elapsed time, meaningful updates and decisions. Kulo `task-card-view.ts`, `task-timeline.tsx`, `task-model.ts`, `task-deliverables.ts`. Reuse TH's existing card detail UI and theme, not Kulo's whole frontend.
3. **Adopt:** concise source-linked summaries and corrections on the same goal. Kulo `task-boards.ts` supports correction and supersession; TH task notes already exist. Do not treat a worker's unverified claim as verified evidence.
4. **Adopt selectively:** durable conversation context and privacy-aware retrieval. Kulo `conversation-history.ts`, `living-summary.ts`, `memory-lifecycle.ts`, `context-compaction.ts` explicitly separate topic context and memory. TH's Pi/Durable migration is in progress elsewhere; avoid overlapping it or automatically copying private conversation history between agents.
5. **Adopt selectively:** result-attention distinctions, not merely a green completed flag. Kulo `ticket-card-view.ts` and UI separate unread results, decisions, failure, waiting, and closure. TH already has review lanes; improve evidence and state labeling rather than adding a second board.
6. **Consider later:** scheduled work/monitors as distinct records, surfaced in the same Tasks view, with an explicit user-defined purpose and cancellation. Kulo `ongoing-tasks.ts`, `ongoing-task-list.ts`, `main-checkin-scheduler.ts`; TH already has local schedules and user-specific timers. Do not add duplicate schedulers or unapproved periodic agent actions.
7. **Consider later:** consumption and session visibility. Kulo task rail displays context usage, provider/model and paused quota; TH already measures per-agent usage. Prefer actual measured data and one simple chart.
8. **Skip for now:** clone all eleven packages, import Kulo's setup, change TH's auth/device transport, duplicate tools, replicate its mobile clients, or replace Pi/Durable. These are high-churn changes not justified by the task defect. Also do not copy authorization relaxation or grant agents new privileges. TH's purpose is personal and has custom local hardware, voice, music and table workflows worth preserving.

## Code reuse policy

The user confirmed TH is personal-use and requested the upstream AGPL license. `vendor/Kulo-AGPL-3.0.txt` and `vendor/Kulo-NOTICE.md` preserve provenance. Copy small applicable modules where they fit, retaining notices and recording changes. Kulo's core is AGPLv3, with some edge/relay packages Apache-2.0: check per package. Do not infer that private use grants permission to redistribute without fulfilling license terms. See license section 13 for remote user corresponding-source access.

## Source links
- [Kulo tickets](https://github.com/moonoops/Kulo/blob/2a0079c57baf25ef7ea4947ddc45153825ee2e7b/packages/protocol/src/tickets.ts)
- [Kulo task boards](https://github.com/moonoops/Kulo/blob/2a0079c57baf25ef7ea4947ddc45153825ee2e7b/packages/hub/src/task-boards.ts)
- [Kulo task UI](https://github.com/moonoops/Kulo/tree/2a0079c57baf25ef7ea4947ddc45153825ee2e7b/packages/web/src/features/tasks)
- [Kulo ongoing tasks](https://github.com/moonoops/Kulo/blob/2a0079c57baf25ef7ea4947ddc45153825ee2e7b/packages/hub/src/ongoing-task-list.ts)
- [Kulo reliable chat receipts](https://github.com/moonoops/Kulo/blob/2a0079c57baf25ef7ea4947ddc45153825ee2e7b/packages/hub/src/delivery-receipts.ts)
- [Kulo license](https://github.com/moonoops/Kulo/blob/2a0079c57baf25ef7ea4947ddc45153825ee2e7b/LICENSE)