/**
 * Unit tests for blockchain/anchor/anchorStrategy.js (genesis retry API)
 */

import { AnchorStrategy } from "./anchorStrategy.js";

export async function runTests() {
  let passed = true;
  const details = [];

  try {
    // 1. AnchorStrategy has getPendingGenesisOptions and returns null when no pending genesis
    const strategy = new AnchorStrategy({});
    if (typeof strategy.getPendingGenesisOptions !== "function") {
      passed = false;
      details.push("AnchorStrategy must have getPendingGenesisOptions()");
    }
    const opts = strategy.getPendingGenesisOptions();
    if (opts !== null) {
      passed = false;
      details.push(`getPendingGenesisOptions() should return null initially, got ${typeof opts}`);
    }
  } catch (err) {
    passed = false;
    details.push("Exception: " + (err?.message ?? String(err)));
  }

  if (passed) details.push("All anchorStrategy.js unit tests passed.");
  return { passed, details: details.join("\n") };
}
