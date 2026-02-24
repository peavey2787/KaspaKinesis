/**
 * Unit tests for audit/auditCheating.js (high-level orchestrator)
 */

import { auditCheating } from "../auditCheating.js";

export async function runTests() {
  let passed = true;
  const details = [];

  try {
    // 1. source !== "blockchain" -> fail, audit_source_not_blockchain
    const r1 = await auditCheating({ source: "other" });
    if (r1.verdict !== "fail" || !r1.reasons.includes("audit_source_not_blockchain")) {
      passed = false;
      details.push("auditCheating(source!==blockchain): expected fail and audit_source_not_blockchain");
    }

    // 2. source "blockchain" but empty chain -> fail, missing_anchor_chain
    const r2 = await auditCheating({ source: "blockchain", chain: [] });
    if (r2.verdict !== "fail" || !r2.reasons.includes("missing_anchor_chain")) {
      passed = false;
      details.push("auditCheating(empty chain): expected fail and missing_anchor_chain");
    }

    const r2b = await auditCheating({ source: "blockchain" });
    if (r2b.verdict !== "fail" || !r2b.reasons.includes("missing_anchor_chain")) {
      passed = false;
      details.push("auditCheating(no chain): expected fail and missing_anchor_chain");
    }

    // 3. Minimal valid chain: one genesis, one final with matching genesisTxId (no network)
    const genesisTxIdHex = "aa".repeat(32);
    const finalPayloadHex =
      "0003" +
      "00".repeat(64) +
      genesisTxIdHex +
      "00".repeat(64) +
      "00".repeat(64) +
      "00000000" +
      "00000000" +
      "00000000" +
      "00" +
      "00";
    const input = {
      source: "blockchain",
      chain: [
        { type: "genesis", txId: genesisTxIdHex, anchorHex: "00".repeat(858) },
        { type: "final", txId: "bb".repeat(32), anchorHex: finalPayloadHex },
      ],
    };
    const r3 = await auditCheating(input);
    if (r3.verdict !== "pass" && r3.verdict !== "incomplete") {
      passed = false;
      details.push("auditCheating(minimal chain): expected pass or incomplete, got " + r3.verdict);
    }
    const critical = ["missing_anchor_chain", "audit_source_not_blockchain", "missing_genesis_anchor", "missing_final_anchor"];
    const hasCritical = r3.reasons.some((reason) => critical.includes(reason));
    if (hasCritical) {
      passed = false;
      details.push("auditCheating(minimal chain): unexpected critical reason " + r3.reasons.filter((r) => critical.includes(r)).join(", "));
    }
  } catch (err) {
    passed = false;
    details.push("Exception: " + (err?.message ?? String(err)));
  }

  if (passed) details.push("All auditCheating.unit.test.js tests passed.");
  return { passed, details: details.join("\n") };
}
