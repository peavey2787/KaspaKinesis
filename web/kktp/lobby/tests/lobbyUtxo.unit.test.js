/**
 * Unit tests for lobby/parts/lobbyUtxo.js (sendWithRetry, onUtxoStuck)
 */

import { sendWithRetry } from "../parts/lobbyUtxo.js";

const ONLY_UTXO_ERROR = new Error(
  "Insufficient funds: only UTXO equals send amount (0.5 KAS); wait for change to appear."
);

export async function runTests() {
  let passed = true;
  const details = [];

  try {
    // 1. When sendWithRetry exhausts retries with "only UTXO equals send amount", onUtxoStuck is called with 'only_utxo_equals_send'
    let onUtxoStuckCalled = null;
    const ctx = {
      sm: {
        sendMessage: async () => {
          throw ONLY_UTXO_ERROR;
        },
      },
    };
    const options = {
      onUtxoStuck: (reason) => {
        onUtxoStuckCalled = reason;
      },
    };

    let threw = false;
    try {
      await sendWithRetry(ctx, "mailbox-1", "hello", 2, options);
    } catch (e) {
      threw = true;
    }
    if (!threw) {
      passed = false;
      details.push("expected sendWithRetry to throw after exhausting retries");
    }
    if (onUtxoStuckCalled !== "only_utxo_equals_send") {
      passed = false;
      details.push(
        `expected onUtxoStuck('only_utxo_equals_send'), got ${JSON.stringify(onUtxoStuckCalled)}`
      );
    }
  } catch (err) {
    passed = false;
    details.push("Exception: " + (err?.message ?? String(err)));
  }

  if (passed) details.push("All lobbyUtxo unit tests passed.");
  return { passed, details: details.join("\n") };
}
