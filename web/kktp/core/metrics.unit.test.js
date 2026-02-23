/**
 * Unit tests for core/metrics.js
 */

import { increment, recordFailure, getCounters, getLast, reset } from "./metrics.js";

export async function runTests() {
  let passed = true;
  const details = [];

  try {
    reset();

    // 1. increment and getCounters
    increment("send.success");
    increment("send.success", 2);
    increment("genesis.attempt");
    const counters = getCounters();
    if (counters["send.success"] !== 3) {
      passed = false;
      details.push(`expected send.success === 3, got ${counters["send.success"]}`);
    }
    if (counters["genesis.attempt"] !== 1) {
      passed = false;
      details.push(`expected genesis.attempt === 1, got ${counters["genesis.attempt"]}`);
    }

    // 2. recordFailure and getLast
    recordFailure("genesis.failed_utxo");
    recordFailure("genesis.failed_utxo");
    const last = getLast("genesis.failed_utxo", 5);
    if (!Array.isArray(last) || last.length < 2) {
      passed = false;
      details.push(`expected getLast to return at least 2 timestamps, got ${last?.length}`);
    }

    // 3. reset clears state
    reset();
    const afterReset = getCounters();
    if (Object.keys(afterReset).length !== 0) {
      passed = false;
      details.push(`expected getCounters() to be empty after reset, got ${JSON.stringify(afterReset)}`);
    }
    const lastAfterReset = getLast("genesis.failed_utxo", 5);
    if (lastAfterReset.length !== 0) {
      passed = false;
      details.push(`expected getLast to be empty after reset, got ${lastAfterReset.length}`);
    }
  } catch (err) {
    passed = false;
    details.push("Exception: " + (err?.message ?? String(err)));
  }

  if (passed) details.push("All metrics.js unit tests passed.");
  return { passed, details: details.join("\n") };
}
