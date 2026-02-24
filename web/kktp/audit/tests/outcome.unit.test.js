/**
 * Unit tests for audit/cheating/outcome.js (formatOutcome from core)
 */

import { formatOutcome } from "../cheating/outcome.js";
import { ANCHOR } from "../../core/constants.js";

export async function runTests() {
  let passed = true;
  const details = [];

  try {
    if (formatOutcome(ANCHOR.OUTCOME_COMPLETE) !== "complete") {
      passed = false;
      details.push("formatOutcome(OUTCOME_COMPLETE) expected 'complete'");
    }
    if (formatOutcome(ANCHOR.OUTCOME_FORFEIT) !== "forfeit") {
      passed = false;
      details.push("formatOutcome(OUTCOME_FORFEIT) expected 'forfeit'");
    }
    if (formatOutcome(ANCHOR.OUTCOME_TIMEOUT) !== "timeout") {
      passed = false;
      details.push("formatOutcome(OUTCOME_TIMEOUT) expected 'timeout'");
    }
    if (formatOutcome(ANCHOR.OUTCOME_CHEAT) !== "cheat") {
      passed = false;
      details.push("formatOutcome(OUTCOME_CHEAT) expected 'cheat'");
    }
    if (formatOutcome(99) !== "unknown") {
      passed = false;
      details.push("formatOutcome(unknown code) expected 'unknown'");
    }
    if (formatOutcome(0) !== "unknown") {
      passed = false;
      details.push("formatOutcome(0) expected 'unknown'");
    }
  } catch (err) {
    passed = false;
    details.push("Exception: " + (err?.message ?? String(err)));
  }

  if (passed) details.push("All outcome.unit.test.js tests passed.");
  return { passed, details: details.join("\n") };
}
