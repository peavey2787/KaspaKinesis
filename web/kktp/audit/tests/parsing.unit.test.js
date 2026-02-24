/**
 * Unit tests for audit/cheating/parsing.js
 */

import {
  parseAnchorByType,
  parseGenesisAnchor,
  parseFinalAnchor,
  parseHeartbeatAnchor,
} from "../cheating/parsing.js";
import { ANCHOR } from "../../core/constants.js";

export async function runTests() {
  let passed = true;
  const details = [];

  try {
    // 1. parseAnchorByType: missing payload
    const r1 = parseAnchorByType("genesis", "");
    if (!r1.error || r1.error !== "missing_anchor_payload") {
      passed = false;
      details.push("parseAnchorByType(genesis, ''): expected error missing_anchor_payload");
    }
    const r2 = parseAnchorByType("genesis", null);
    if (!r2.error) {
      passed = false;
      details.push("parseAnchorByType(genesis, null): expected error");
    }

    // 2. parseGenesisAnchor: too short
    const shortHex = "00".repeat(100);
    const gShort = parseGenesisAnchor(shortHex);
    if (!gShort.error || gShort.error !== "genesis_payload_too_short") {
      passed = false;
      details.push("parseGenesisAnchor(short hex): expected error genesis_payload_too_short");
    }

    // 3. parseGenesisAnchor: valid minimal length (858 bytes = 1716 hex chars)
    const genesisMinimalHex = "00".repeat(858);
    const g = parseGenesisAnchor(genesisMinimalHex);
    if (g.error) {
      passed = false;
      details.push("parseGenesisAnchor(minimal): unexpected error " + g.error);
    } else {
      if (g.version !== 0 || g.anchorType !== 0 || !g.gameIdHash || !g.hashedSeed ||
          !Array.isArray(g.btcBlockHashes) || g.btcBlockHashes.length !== 6) {
        passed = false;
        details.push("parseGenesisAnchor(minimal): missing or wrong fields");
      }
    }

    // 4. parseFinalAnchor: too short
    const fShort = parseFinalAnchor(shortHex);
    if (!fShort.error || fShort.error !== "final_payload_too_short") {
      passed = false;
      details.push("parseFinalAnchor(short hex): expected error final_payload_too_short");
    }

    // 5. parseFinalAnchor: valid minimal length (144 bytes = 288 hex chars)
    const finalMinimalHex = "00".repeat(144);
    const f = parseFinalAnchor(finalMinimalHex);
    if (f.error) {
      passed = false;
      details.push("parseFinalAnchor(minimal): unexpected error " + f.error);
    } else {
      if (!f.merkleRoot || !f.genesisTxId || !f.prevTxId || !f.resultLeafHash ||
          typeof f.finalScore !== "number" || typeof f.coinsCollected !== "number" ||
          typeof f.raceTimeMs !== "number" || typeof f.outcomeCode !== "number" ||
          typeof f.totalMoves !== "number") {
        passed = false;
        details.push("parseFinalAnchor(minimal): missing or wrong fields");
      }
    }

    // 6. parseHeartbeatAnchor: too short
    const hShort = parseHeartbeatAnchor("00".repeat(10));
    if (!hShort.error || hShort.error !== "heartbeat_payload_too_short") {
      passed = false;
      details.push("parseHeartbeatAnchor(short): expected error heartbeat_payload_too_short");
    }

    // 7. parseHeartbeatAnchor: minimal v4 header (68 bytes), moveCount=0, no moves
    const heartbeatV4Minimal = "00".repeat(68);
    const h = parseHeartbeatAnchor(heartbeatV4Minimal);
    if (h.error) {
      passed = false;
      details.push("parseHeartbeatAnchor(v4 minimal): unexpected error " + h.error);
    } else {
      if (!Array.isArray(h.moves) || h.moves.length !== 0 || h.moveCount !== 0) {
        passed = false;
        details.push("parseHeartbeatAnchor(v4 minimal): expected moves=[], moveCount=0");
      }
      if (h.version !== 0 || h.merkleRoot === undefined || h.prevTxId === undefined) {
        passed = false;
        details.push("parseHeartbeatAnchor(v4 minimal): missing header fields");
      }
    }

    // 8. parseAnchorByType: unknown type
    const u = parseAnchorByType("unknown", genesisMinimalHex);
    if (!u.error || u.error !== "unknown_anchor_type") {
      passed = false;
      details.push("parseAnchorByType(unknown type): expected error unknown_anchor_type");
    }
  } catch (err) {
    passed = false;
    details.push("Exception: " + (err?.message ?? String(err)));
  }

  if (passed) details.push("All parsing.unit.test.js tests passed.");
  return { passed, details: details.join("\n") };
}
