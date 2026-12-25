// src/tokens.ts
var TOKENS_PER_MESSAGE = 4;
var CJK_REGEX = /[\u4E00-\u9FFF\u3040-\u309F\u30A0-\u30FF\uAC00-\uD7AF\u3400-\u4DBF\uF900-\uFAFF]/g;
function defaultTokenEstimate(text) {
  const cjkMatches = text.match(CJK_REGEX);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const nonCjkLength = text.length - cjkCount;
  return Math.ceil(nonCjkLength / 4 + cjkCount * 1.5);
}
function extractText(value) {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return "";
  }
  if (Array.isArray(value)) {
    return value.map(extractText).join("");
  }
  if (value !== null && typeof value === "object") {
    const obj = value;
    const parts = [];
    for (const [key, val] of Object.entries(obj)) {
      if (key === "details" && obj["type"] === "tool_result") {
        continue;
      }
      parts.push(extractText(val));
    }
    return parts.join("");
  }
  return "";
}
function extractBlockText(block) {
  const parts = [];
  for (const [key, value] of Object.entries(block)) {
    if (key === "details" && block.type === "tool_result") {
      continue;
    }
    if (key === "type") {
      continue;
    }
    parts.push(extractText(value));
  }
  return parts.join("");
}
function estimateMessageTokens(message, tokenCounter) {
  let text;
  if (typeof message.content === "string") {
    text = message.content;
  } else if (Array.isArray(message.content)) {
    text = message.content.map(extractBlockText).join("");
  } else {
    text = "";
  }
  if (tokenCounter) {
    return tokenCounter(text) + TOKENS_PER_MESSAGE;
  }
  return defaultTokenEstimate(text) + TOKENS_PER_MESSAGE;
}
function estimateTokens(messages, tokenCounter) {
  let total = 0;
  for (const msg of messages) {
    total += estimateMessageTokens(msg, tokenCounter);
  }
  return total;
}

// src/chunking.ts
var BASE_CHUNK_RATIO = 0.4;
var MIN_CHUNK_RATIO = 0.15;
function chunkByMaxTokens(messages, maxTokens, safetyMargin, tokenCounter) {
  const effectiveMax = Math.floor(maxTokens / safetyMargin);
  if (effectiveMax <= 0) {
    return messages.map((m) => [m]);
  }
  const chunks = [];
  let currentChunk = [];
  let currentTokens = 0;
  for (const msg of messages) {
    const msgTokens = estimateMessageTokens(msg, tokenCounter);
    if (msgTokens > effectiveMax) {
      if (currentChunk.length > 0) {
        chunks.push(currentChunk);
        currentChunk = [];
        currentTokens = 0;
      }
      chunks.push([msg]);
      continue;
    }
    if (currentTokens + msgTokens > effectiveMax && currentChunk.length > 0) {
      chunks.push(currentChunk);
      currentChunk = [];
      currentTokens = 0;
    }
    currentChunk.push(msg);
    currentTokens += msgTokens;
  }
  if (currentChunk.length > 0) {
    chunks.push(currentChunk);
  }
  return chunks;
}
function splitIntoEqualParts(messages, parts, tokenCounter) {
  if (parts <= 1 || messages.length === 0) {
    return messages.length > 0 ? [messages] : [];
  }
  const totalTokens = estimateTokens(messages, tokenCounter);
  const targetPerPart = Math.ceil(totalTokens / parts);
  const result = [];
  let currentPart = [];
  let currentTokens = 0;
  for (const msg of messages) {
    const msgTokens = estimateMessageTokens(msg, tokenCounter);
    if (currentTokens + msgTokens > targetPerPart && currentPart.length > 0 && result.length < parts - 1) {
      result.push(currentPart);
      currentPart = [];
      currentTokens = 0;
    }
    currentPart.push(msg);
    currentTokens += msgTokens;
  }
  if (currentPart.length > 0) {
    result.push(currentPart);
  }
  return result;
}
function computeAdaptiveChunkRatio(messages, contextWindowTokens, safetyMargin = 1.2, tokenCounter) {
  if (messages.length === 0 || contextWindowTokens <= 0) {
    return BASE_CHUNK_RATIO;
  }
  const totalTokens = estimateTokens(messages, tokenCounter);
  const avgTokensPerMessage = totalTokens / messages.length;
  const avgRatio = avgTokensPerMessage * safetyMargin / contextWindowTokens;
  if (avgRatio > 0.1) {
    const reduction = Math.min(avgRatio * 2, BASE_CHUNK_RATIO - MIN_CHUNK_RATIO);
    return Math.max(MIN_CHUNK_RATIO, BASE_CHUNK_RATIO - reduction);
  }
  return BASE_CHUNK_RATIO;
}

// src/repair.ts
function repairToolPairing(messages) {
  const toolUseIds = /* @__PURE__ */ new Set();
  for (const msg of messages) {
    if (typeof msg.content === "string") {
      continue;
    }
    if (Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (block.type === "tool_use" && typeof block.id === "string") {
          toolUseIds.add(block.id);
        }
      }
    }
  }
  let droppedOrphanCount = 0;
  const afterResultRepair = [];
  for (const msg of messages) {
    if (msg.role === "tool" && typeof msg.tool_use_id === "string") {
      if (!toolUseIds.has(msg.tool_use_id)) {
        droppedOrphanCount++;
        continue;
      }
      afterResultRepair.push(msg);
      continue;
    }
    if (Array.isArray(msg.content)) {
      const filteredBlocks = [];
      let dropped = false;
      for (const block of msg.content) {
        if (block.type === "tool_result" && typeof block.tool_use_id === "string" && !toolUseIds.has(block.tool_use_id)) {
          droppedOrphanCount++;
          dropped = true;
          continue;
        }
        filteredBlocks.push(block);
      }
      if (dropped) {
        if (filteredBlocks.length === 0) {
          continue;
        }
        afterResultRepair.push({ ...msg, content: filteredBlocks });
      } else {
        afterResultRepair.push(msg);
      }
      continue;
    }
    afterResultRepair.push(msg);
  }
  const toolResultIds = /* @__PURE__ */ new Set();
  for (const msg of afterResultRepair) {
    if (msg.role === "tool" && typeof msg.tool_use_id === "string") {
      toolResultIds.add(msg.tool_use_id);
    }
    if (Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (block.type === "tool_result" && typeof block.tool_use_id === "string") {
          toolResultIds.add(block.tool_use_id);
        }
      }
    }
  }
  let droppedOrphanUseCount = 0;
  const finalResult = [];
  for (const msg of afterResultRepair) {
    if (Array.isArray(msg.content)) {
      const hasToolUse = msg.content.some((b) => b.type === "tool_use");
      if (hasToolUse) {
        const filteredBlocks = [];
        for (const block of msg.content) {
          if (block.type === "tool_use" && typeof block.id === "string" && !toolResultIds.has(block.id)) {
            droppedOrphanUseCount++;
            continue;
          }
          filteredBlocks.push(block);
        }
        if (filteredBlocks.length === 0) {
          continue;
        }
        if (filteredBlocks.length !== msg.content.length) {
          finalResult.push({ ...msg, content: filteredBlocks });
        } else {
          finalResult.push(msg);
        }
        continue;
      }
    }
    finalResult.push(msg);
  }
  return {
    messages: finalResult,
    droppedOrphanCount,
    droppedOrphanUseCount
  };
}

// src/retry.ts
function isRetryableError(error) {
  if (error && typeof error === "object") {
    const e = error;
    const status = typeof e["status"] === "number" ? e["status"] : typeof e["statusCode"] === "number" ? e["statusCode"] : void 0;
    if (typeof status === "number") {
      if (status === 429) return true;
      if (status >= 400 && status < 500) return false;
      if (status >= 500) return true;
    }
  }
  return true;
}
async function retryWithBackoff(fn, options = {}) {
  const {
    attempts = 3,
    minDelayMs = 500,
    maxDelayMs = 5e3,
    signal
  } = options;
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt++) {
    signal?.throwIfAborted();
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (signal?.aborted) {
        throw error;
      }
      if (!isRetryableError(error)) {
        throw error;
      }
      if (attempt < attempts - 1) {
        const delay = Math.min(
          minDelayMs * Math.pow(2, attempt),
          maxDelayMs
        );
        await new Promise((resolve, reject) => {
          let onAbort;
          const timeout = setTimeout(() => {
            if (signal && onAbort) {
              signal.removeEventListener("abort", onAbort);
            }
            resolve();
          }, delay);
          if (signal) {
            onAbort = () => {
              clearTimeout(timeout);
              reject(signal.reason);
            };
            signal.addEventListener("abort", onAbort, { once: true });
          }
        });
      }
    }
  }
  throw lastError;
}

// src/security.ts
var DEFAULT_STRIP_FIELDS = /* @__PURE__ */ new Set([
  "details",
  "raw_response",
  "stderr",
  "debug_info",
  "raw_output"
]);
var PROTECTED_FIELDS = /* @__PURE__ */ new Set([
  "type",
  "content",
  "role",
  "id",
  "tool_use_id",
  "name",
  "text",
  "source"
]);
function stripSensitiveFields(block, fieldsToStrip) {
  if (block.type === "tool_result") {
    const cleaned = {};
    for (const [key, val] of Object.entries(block)) {
      if (fieldsToStrip.has(key)) continue;
      cleaned[key] = val;
    }
    if (Array.isArray(cleaned["content"])) {
      cleaned["content"] = cleaned["content"].map(
        (b) => stripSensitiveFields(b, fieldsToStrip)
      );
    }
    return cleaned;
  }
  if (Array.isArray(block.content)) {
    return {
      ...block,
      content: block.content.map(
        (b) => stripSensitiveFields(b, fieldsToStrip)
      )
    };
  }
  return block;
}
function stripToolResultDetails(messages, customFields) {
  const fieldsToStrip = /* @__PURE__ */ new Set([
    ...DEFAULT_STRIP_FIELDS,
    ...customFields ?? []
  ]);
  return messages.map((msg) => {
    if (msg.role === "tool") {
      const cleaned = {};
      for (const [key, val] of Object.entries(msg)) {
        if (fieldsToStrip.has(key) && !PROTECTED_FIELDS.has(key)) continue;
        cleaned[key] = val;
      }
      if (Array.isArray(cleaned["content"])) {
        cleaned["content"] = cleaned["content"].map(
          (b) => stripSensitiveFields(b, fieldsToStrip)
        );
      }
      return cleaned;
    }
    if (typeof msg.content === "string") {
      return msg;
    }
    if (!Array.isArray(msg.content)) {
      return msg;
    }
    const hasToolResult = msg.content.some(
      (block) => block.type === "tool_result"
    );
    if (!hasToolResult) {
      return msg;
    }
    return {
      ...msg,
      content: msg.content.map((b) => stripSensitiveFields(b, fieldsToStrip))
    };
  });
}

// src/summarize.ts
var IDENTIFIER_INSTRUCTIONS = `Preserve all opaque identifiers exactly as written (no shortening or reconstruction),
including UUIDs, hashes, IDs, tokens, API keys, hostnames, IPs, ports, URLs, and file names.`;
var MERGE_INSTRUCTIONS = `Merge these partial summaries into a single cohesive summary.
MUST PRESERVE:
- Active tasks and their current status (in-progress, blocked, pending)
- Batch operation progress (e.g., '5/17 items completed')
- The last thing the user requested and what was being done about it
- Decisions made and their rationale
- TODOs, open questions, and constraints
- Any commitments or follow-ups promised
PRIORITIZE recent context over older history. The agent needs to know
what it was doing, not just what was discussed.`;
function resolveInternalOptions(options) {
  return {
    safetyMargin: options.safetyMargin ?? 1.2,
    maxChunkTokens: options.maxChunkTokens ?? Math.floor(options.contextWindowTokens * 0.4),
    contextWindowTokens: options.contextWindowTokens,
    signal: options.signal,
    tokenCounter: options.tokenCounter,
    stripFields: options.stripFields,
    retryAttempts: options.retryAttempts ?? 3,
    retryMinDelayMs: options.retryMinDelayMs ?? 500,
    retryMaxDelayMs: options.retryMaxDelayMs ?? 5e3,
    onProgress: options.onProgress
  };
}
function buildInstructions(options) {
  const parts = [
    "Summarize the following conversation history concisely. Focus on key decisions, outcomes, and context needed for continuity."
  ];
  const policy = options.identifierPolicy ?? "strict";
  if (policy === "strict") {
    parts.push(IDENTIFIER_INSTRUCTIONS);
  } else if (policy === "custom" && options.identifierInstructions) {
    parts.push(options.identifierInstructions);
  }
  if (options.customInstructions) {
    parts.push(options.customInstructions);
  }
  return parts.join("\n\n");
}
async function summarizeChunks(messages, summarize, instructions, opts) {
  const sanitized = stripToolResultDetails(messages, opts.stripFields);
  const chunks = chunkByMaxTokens(
    sanitized,
    opts.maxChunkTokens,
    opts.safetyMargin,
    opts.tokenCounter
  );
  let summary;
  for (let i = 0; i < chunks.length; i++) {
    opts.signal?.throwIfAborted();
    opts.onProgress?.("summarizing", i + 1, chunks.length);
    summary = await retryWithBackoff(
      () => summarize(chunks[i], instructions, summary),
      {
        attempts: opts.retryAttempts,
        minDelayMs: opts.retryMinDelayMs,
        maxDelayMs: opts.retryMaxDelayMs,
        signal: opts.signal
      }
    );
  }
  return summary ?? "No prior history.";
}
async function summarizeWithFallback(messages, summarize, instructions, opts) {
  try {
    return await summarizeChunks(messages, summarize, instructions, opts);
  } catch (error) {
    if (opts.signal?.aborted) {
      throw error;
    }
    const oversizeThreshold = opts.contextWindowTokens * 0.5;
    const smallMessages = [];
    const oversizedNotes = [];
    for (const msg of messages) {
      const tokens = estimateMessageTokens(msg, opts.tokenCounter);
      if (tokens > oversizeThreshold) {
        const approxK = Math.round(tokens / 1e3);
        oversizedNotes.push(
          `[Large message (~${approxK}k tokens) omitted]`
        );
      } else {
        smallMessages.push(msg);
      }
    }
    if (smallMessages.length > 0) {
      try {
        const partial = await summarizeChunks(
          smallMessages,
          summarize,
          instructions,
          opts
        );
        if (oversizedNotes.length > 0) {
          return partial + "\n\n" + oversizedNotes.join("\n");
        }
        return partial;
      } catch (innerError) {
        if (opts.signal?.aborted) {
          throw innerError;
        }
      }
    }
    return `Context contained ${messages.length} messages. Summary unavailable due to size limits.`;
  }
}
async function summarizeInStages(messages, summarize, options) {
  const opts = resolveInternalOptions(options);
  const parts = options.parts ?? 2;
  const instructions = buildInstructions(options);
  const totalTokens = estimateTokens(messages, opts.tokenCounter);
  if (parts <= 1 || totalTokens <= opts.maxChunkTokens) {
    return summarizeWithFallback(messages, summarize, instructions, opts);
  }
  const splits = splitIntoEqualParts(messages, parts, opts.tokenCounter).filter(
    (c) => c.length > 0
  );
  if (splits.length <= 1) {
    return summarizeWithFallback(messages, summarize, instructions, opts);
  }
  opts.onProgress?.("splitting", 0, splits.length);
  const partialSummaries = await Promise.all(
    splits.map(
      (s) => summarizeWithFallback(s, summarize, instructions, opts)
    )
  );
  opts.onProgress?.("merging", 0, 1);
  const mergeMessages = partialSummaries.map((s) => ({
    role: "user",
    content: s
  }));
  const mergeInstructions = [MERGE_INSTRUCTIONS];
  const policy = options.identifierPolicy ?? "strict";
  if (policy === "strict") {
    mergeInstructions.push(IDENTIFIER_INSTRUCTIONS);
  } else if (policy === "custom" && options.identifierInstructions) {
    mergeInstructions.push(options.identifierInstructions);
  }
  return summarizeWithFallback(
    mergeMessages,
    summarize,
    mergeInstructions.join("\n\n"),
    opts
  );
}

// src/compact.ts
function shouldCompact(params) {
  const {
    messages,
    contextWindowTokens,
    triggerRatio = 0.85,
    keepRatio = 0.5,
    options = {}
  } = params;
  validateParams(contextWindowTokens, triggerRatio, keepRatio);
  const safetyMargin = options.safetyMargin ?? 1.2;
  const tokenCounter = options.tokenCounter;
  const totalTokens = estimateTokens(messages, tokenCounter);
  const threshold = Math.floor(contextWindowTokens * triggerRatio);
  const wouldTrigger = Math.ceil(totalTokens * safetyMargin) >= threshold;
  const keepFrom = computeKeepFrom(messages, totalTokens, keepRatio, tokenCounter);
  return {
    shouldCompact: wouldTrigger && keepFrom > 0,
    estimatedTokens: totalTokens,
    threshold,
    messagesTotal: messages.length,
    estimatedKeepFrom: keepFrom
  };
}
async function compactIfNeeded(params) {
  const {
    messages,
    contextWindowTokens,
    triggerRatio = 0.85,
    keepRatio = 0.5,
    summarize,
    options = {}
  } = params;
  validateParams(contextWindowTokens, triggerRatio, keepRatio);
  const safetyMargin = options.safetyMargin ?? 1.2;
  const tokenCounter = options.tokenCounter;
  const totalTokens = estimateTokens(messages, tokenCounter);
  const threshold = Math.floor(contextWindowTokens * triggerRatio);
  options.onProgress?.("estimating", 1, 1);
  if (Math.ceil(totalTokens * safetyMargin) < threshold) {
    return {
      compacted: false,
      messages,
      summary: "",
      stats: {
        tokensBefore: totalTokens,
        tokensAfter: totalTokens,
        messagesCompressed: 0,
        messagesKept: messages.length
      }
    };
  }
  const keepFrom = computeKeepFrom(messages, totalTokens, keepRatio, tokenCounter);
  if (keepFrom === 0) {
    return {
      compacted: false,
      messages,
      summary: "",
      stats: {
        tokensBefore: totalTokens,
        tokensAfter: totalTokens,
        messagesCompressed: 0,
        messagesKept: messages.length
      }
    };
  }
  const effectiveKeepFrom = Math.min(keepFrom, messages.length - 1);
  const toSummarize = messages.slice(0, effectiveKeepFrom);
  const toKeep = messages.slice(effectiveKeepFrom);
  options.onProgress?.("splitting", 1, 1);
  return compact({
    toSummarize,
    toKeep,
    summarize,
    options: {
      ...options,
      maxChunkTokens: options.maxChunkTokens ?? Math.floor(
        contextWindowTokens * computeAdaptiveChunkRatio(messages, contextWindowTokens, safetyMargin, tokenCounter)
      )
    },
    contextWindowTokens
  });
}
async function compact(params) {
  const {
    toSummarize,
    toKeep,
    summarize,
    options = {},
    contextWindowTokens
  } = params;
  const safetyMargin = options.safetyMargin ?? 1.2;
  const tokenCounter = options.tokenCounter;
  const maxChunkTokens = options.maxChunkTokens ?? Math.floor(
    contextWindowTokens * computeAdaptiveChunkRatio(toSummarize, contextWindowTokens, safetyMargin, tokenCounter)
  );
  const tokensBefore = estimateTokens([...toSummarize, ...toKeep], tokenCounter);
  const summary = await summarizeInStages(toSummarize, summarize, {
    ...options,
    maxChunkTokens,
    contextWindowTokens
  });
  let summaryRole = "user";
  if (toKeep.length > 0 && toKeep[0].role === "user") {
    summaryRole = "assistant";
  }
  const summaryMessage = {
    role: summaryRole,
    content: `[Previous conversation summary]

${summary}`,
    _meta: { synthetic: true }
  };
  const combined = [summaryMessage, ...toKeep];
  const { messages: repairedMessages, droppedOrphanCount, droppedOrphanUseCount } = repairToolPairing(combined);
  const tokensAfter = estimateTokens(repairedMessages, tokenCounter);
  return {
    compacted: true,
    messages: repairedMessages,
    summary,
    stats: {
      tokensBefore,
      tokensAfter,
      messagesCompressed: toSummarize.length,
      messagesKept: toKeep.length,
      droppedOrphanResults: droppedOrphanCount,
      droppedOrphanUses: droppedOrphanUseCount
    }
  };
}
function validateParams(contextWindowTokens, triggerRatio, keepRatio) {
  if (contextWindowTokens <= 0) {
    throw new Error(
      `contextWindowTokens must be positive, got ${contextWindowTokens}`
    );
  }
  if (triggerRatio < 0 || triggerRatio > 1) {
    throw new Error(
      `triggerRatio must be between 0 and 1, got ${triggerRatio}`
    );
  }
  if (keepRatio < 0 || keepRatio > 1) {
    throw new Error(
      `keepRatio must be between 0 and 1, got ${keepRatio}`
    );
  }
}
function computeKeepFrom(messages, totalTokens, keepRatio, tokenCounter) {
  const keepTokenTarget = Math.floor(totalTokens * keepRatio);
  let keepFrom = messages.length;
  let keepTokens = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msgTokens = estimateTokens([messages[i]], tokenCounter);
    if (keepTokens + msgTokens > keepTokenTarget && keepFrom < messages.length) {
      break;
    }
    keepTokens += msgTokens;
    keepFrom = i;
  }
  return keepFrom;
}
export {
  compact,
  compactIfNeeded,
  estimateTokens,
  repairToolPairing,
  shouldCompact
};
//# sourceMappingURL=index.js.map