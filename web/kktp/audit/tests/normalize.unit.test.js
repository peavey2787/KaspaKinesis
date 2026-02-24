/**
 * Unit tests for audit/cheating/normalize.js
 */

import {
  normalizeAuditInput,
  normalizeChain,
  normalizeMoveHistory,
} from "../cheating/normalize.js";

export async function runTests() {
  let passed = true;
  const details = [];

  try {
    // 1. normalizeChain: null/undefined
    if (normalizeChain(null) !== null || normalizeChain(undefined) !== null) {
      passed = false;
      details.push("normalizeChain(null): expected null");
    }

    // 2. normalizeChain: array
    const arr = [{ txId: "a" }, { txId: "b" }];
    if (normalizeChain(arr) !== arr) {
      passed = false;
      details.push("normalizeChain(array): expected same array");
    }

    // 3. normalizeChain: input.chain
    if (JSON.stringify(normalizeChain({ chain: arr })) !== JSON.stringify(arr)) {
      passed = false;
      details.push("normalizeChain({ chain }) expected chain");
    }

    // 4. normalizeChain: input.anchorChain.chain
    if (JSON.stringify(normalizeChain({ anchorChain: { chain: arr } })) !== JSON.stringify(arr)) {
      passed = false;
      details.push("normalizeChain({ anchorChain: { chain } }) expected chain");
    }

    // 5. normalizeAuditInput: chain from input.chain
    const out1 = normalizeAuditInput({ chain: arr });
    if (!out1.chain || out1.chain !== arr) {
      passed = false;
      details.push("normalizeAuditInput: chain from input.chain");
    }

    // 6. normalizeAuditInput: v4MoveHistory from input.v4MoveHistory, moves, context.rawMoveHistory
    const movesA = [1, 2, 3];
    if (normalizeAuditInput({ v4MoveHistory: movesA }).v4MoveHistory !== movesA) {
      passed = false;
      details.push("normalizeAuditInput: v4MoveHistory from v4MoveHistory");
    }
    if (normalizeAuditInput({ moves: movesA }).v4MoveHistory !== movesA) {
      passed = false;
      details.push("normalizeAuditInput: v4MoveHistory from moves");
    }
    if (normalizeAuditInput({ context: { rawMoveHistory: movesA } }).v4MoveHistory !== movesA) {
      passed = false;
      details.push("normalizeAuditInput: v4MoveHistory from context.rawMoveHistory");
    }

    // 7. normalizeMoveHistory: from audit.v4MoveHistory, audit.moves, audit.context.rawMoveHistory
    const audit = { v4MoveHistory: movesA };
    if (normalizeMoveHistory(audit) !== movesA) {
      passed = false;
      details.push("normalizeMoveHistory: from v4MoveHistory");
    }
    if (normalizeMoveHistory({ moves: movesA }) !== movesA) {
      passed = false;
      details.push("normalizeMoveHistory: from moves");
    }
    if (normalizeMoveHistory({ context: { rawMoveHistory: movesA } }) !== movesA) {
      passed = false;
      details.push("normalizeMoveHistory: from context.rawMoveHistory");
    }

    // 8. normalizeMoveHistory: no array returns null
    if (normalizeMoveHistory({}) !== null) {
      passed = false;
      details.push("normalizeMoveHistory({}): expected null");
    }
  } catch (err) {
    passed = false;
    details.push("Exception: " + (err?.message ?? String(err)));
  }

  if (passed) details.push("All normalize.unit.test.js tests passed.");
  return { passed, details: details.join("\n") };
}
