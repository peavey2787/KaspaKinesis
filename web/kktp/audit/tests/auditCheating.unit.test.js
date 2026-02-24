/**
 * Unit tests for audit/auditCheating.js (high-level orchestrator)
 */

import { auditCheating } from "../auditCheating.js";
import { bytesToHex } from "../../core/conversions.js";
import { sha256 } from "../../core/cryptoUtils.js";

const NIST_LAST_URL = "https://beacon.nist.gov/beacon/2.0/chain/1/pulse/last";
const BTC_PROXY = "https://api.allorigins.win/raw?url=";
const BTC_BLOCKS_URL = "https://mempool.space/api/v1/blocks";

function normalizeHexLen(hex, byteLen) {
  const hexLen = byteLen * 2;
  const clean = (hex || "").replace(/^0x/, "").toLowerCase().replace(/[^0-9a-f]/g, "");
  if (clean.length >= hexLen) return clean.slice(0, hexLen);
  return clean.padEnd(hexLen, "0");
}

function writeBigUint64BE(value) {
  const buf = new ArrayBuffer(8);
  new DataView(buf).setBigUint64(0, BigInt(value), false);
  return bytesToHex(new Uint8Array(buf));
}

function buildGenesisHex(nist, btcHashHex) {
  const btcRepeat = (normalizeHexLen(btcHashHex, 32).repeat(6));
  const nistOutput = normalizeHexLen(nist.outputValue, 64);
  const nistSig = normalizeHexLen(nist.signatureValue, 512);
  return (
    "0001" +
    "00".repeat(32) +
    "00".repeat(32) +
    btcRepeat +
    "00".repeat(8) +
    "00".repeat(8) +
    writeBigUint64BE(nist.pulseIndex) +
    nistOutput +
    nistSig
  );
}

function buildFinalHex(genesisTxIdHex, resultLeafHashHex, prevTxIdHex = "00".repeat(32)) {
  return (
    "0003" +
    "00".repeat(32) +
    genesisTxIdHex +
    prevTxIdHex +
    resultLeafHashHex +
    "00000000" +
    "00000000" +
    "00000000" +
    "00" +
    "00"
  );
}

async function fetchNistLast() {
  const res = await fetch(NIST_LAST_URL);
  if (!res.ok) return null;
  const data = await res.json();
  const pulse = data?.pulse ?? null;
  if (!pulse || pulse.pulseIndex == null) return null;
  return {
    pulseIndex: pulse.pulseIndex,
    outputValue: pulse.outputValue ?? "",
    signatureValue: pulse.signatureValue ?? "",
  };
}

async function fetchBtcRecent() {
  try {
    const url = `${BTC_PROXY}${encodeURIComponent(BTC_BLOCKS_URL)}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) return null;
    const hash = (data[0]?.id ?? data[0]?.hash ?? "").replace(/^0x/, "").toLowerCase().replace(/[^0-9a-f]/g, "");
    if (hash.length !== 64) return null;
    return hash;
  } catch {
    return null;
  }
}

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

    // 3. Minimal valid chain: real NIST pulse + recent BTC hash + correct result hash
    const genesisTxIdHex = "aa".repeat(32);
    let nist = null;
    let btcHash = null;
    try {
      nist = await fetchNistLast();
      btcHash = await fetchBtcRecent();
    } catch (_) {
      nist = null;
      btcHash = null;
    }
    if (!nist) {
      details.push("auditCheating(minimal chain): NIST beacon unavailable; minimal chain test skipped");
    } else if (!btcHash) {
      details.push("auditCheating(minimal chain): BTC blocks unavailable; minimal chain test skipped");
    } else {
      const genesisHex = buildGenesisHex(nist, btcHash);
      const resultHashBytes = await sha256(new TextEncoder().encode("RESULT:0:0:0:0"));
      const resultLeafHashHex = bytesToHex(resultHashBytes);
      const finalPayloadHex = buildFinalHex(genesisTxIdHex, resultLeafHashHex, genesisTxIdHex);
      const input = {
        source: "blockchain",
        chain: [
          { type: "genesis", txId: genesisTxIdHex, anchorHex: genesisHex },
          { type: "final", txId: "bb".repeat(32), anchorHex: finalPayloadHex },
        ],
      };
      const r3 = await auditCheating(input);
      if (r3.verdict !== "pass" && r3.verdict !== "incomplete") {
        passed = false;
        details.push("auditCheating(minimal chain): expected pass or incomplete, got " + r3.verdict + "; reasons: " + (r3.reasons?.join(", ") ?? "[]") + "; warnings: " + (r3.warnings?.join(", ") ?? "[]"));
      }
      const critical = ["missing_anchor_chain", "audit_source_not_blockchain", "missing_genesis_anchor", "missing_final_anchor"];
      const hasCritical = r3.reasons.some((reason) => critical.includes(reason));
      if (hasCritical) {
        passed = false;
        details.push("auditCheating(minimal chain): unexpected critical reason " + r3.reasons.filter((r) => critical.includes(r)).join(", "));
      }
    }
  } catch (err) {
    passed = false;
    details.push("Exception: " + (err?.message ?? String(err)));
  }

  if (passed) details.push("All auditCheating.unit.test.js tests passed.");
  return { passed, details: details.join("\n") };
}
