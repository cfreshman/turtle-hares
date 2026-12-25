// Keep the durable queue and status paths indexed even as completed dictionary
// jobs accumulate. All expressions match the existing queries exactly; no rows
// are deleted, rewritten, or reclassified.
export const jobQueryIndexes=Object.freeze([
  "CREATE INDEX IF NOT EXISTS jobs_status_modified ON jobs(json_extract(data,'$.status'),modified)",
  "CREATE INDEX IF NOT EXISTS jobs_coordinator_origin ON jobs(json_extract(data,'$.phone.device'),json_extract(data,'$.desktop.threadId'),modified DESC) WHERE json_extract(data,'$.desktop.role')='orchestrator'",
  "CREATE INDEX IF NOT EXISTS jobs_undelivered_local ON jobs(json_extract(data,'$.status')) WHERE json_extract(data,'$.phone.message') IS NOT NULL AND json_extract(data,'$.type')='local' AND json_extract(data,'$.phone.sent') IS NULL AND json_extract(data,'$.status') IN ('completed','failed')",
  "CREATE INDEX IF NOT EXISTS jobs_modified ON jobs(modified)",
]);
export function ensureJobQueryIndexes(db){for(const sql of jobQueryIndexes)db.exec(sql)}
