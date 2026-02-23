/**
 * Unit tests for blockchain/anchor/anchorStrategy.js (genesis retry API, heartbeat moves section)
 */

import { AnchorStrategy } from "../anchor/anchorStrategy.js";
import { BinaryPacker } from "../protocol/binaryPacker.js";
import { bytesToHex } from "../../core/conversions.js";
import { ANCHOR } from "../../core/constants.js";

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

  try {
    // 2. Heartbeat moves section: getMovesSectionLength(vaultMoves) equals packMovesToBinary(normalized).length
    const packer = new BinaryPacker();
    const vaultMoves = [
      {
        action: "move",
        timestamp: 0,
        lane: 0,
        x: 1,
        y: 0,
        z: -0.5,
        coinsTotal: 100,
        vrfOutputBytes: new Uint8Array([0xde, 0xad, 0xbe, 0xef]),
      },
      {
        action: "lane_change",
        timestamp: 80,
        lane: 2,
        isGameEvent: false,
        subId: 65535,
        vrfOutputBytes: new Uint8Array([0xca, 0xfe, 0, 0]),
      },
    ];
    let prevTs = vaultMoves[0].timestamp - 1;
    const normalized = vaultMoves.map((move) => {
      const deltaMs = Math.max(0, move.timestamp - prevTs);
      prevTs = move.timestamp;
      const timeDelta = Math.min(255, Math.floor(deltaMs / ANCHOR.TIME_DELTA_SCALE));
      const vrfOutput =
        move.vrfOutput ??
        (move.vrfOutputBytes && move.vrfOutputBytes.length >= 4
          ? bytesToHex(move.vrfOutputBytes.slice(0, 4))
          : "");
      const isGameEvent = move.isGameEvent === true || move.eventData != null;
      const valueForStandard = isGameEvent
        ? (move.eventData?.total ?? move.eventData?.coinsRemaining ?? move.coinsTotal ?? move.coinsRemaining ?? 0)
        : (move.subId ?? 65535);
      const valueClamped = Math.min(Math.max(valueForStandard ?? 0, 0), 65535);
      const coinsClamped = Math.min(Math.max(move.coinsTotal ?? 65535, 0), 65535);
      return {
        action: move.action,
        lane: move.lane ?? 0,
        timeDelta,
        vrfOutput,
        x: move.x,
        y: move.y,
        z: move.z,
        coinsTotal: coinsClamped,
        subId: valueClamped,
        timestamp: move.timestamp,
      };
    });
    const movesSectionLength = packer.getMovesSectionLength(vaultMoves);
    const packed = packer.packMovesToBinary(normalized);
    if (packed.length !== movesSectionLength) {
      passed = false;
      details.push(`Heartbeat moves section length: getMovesSectionLength=${movesSectionLength}, packMovesToBinary.length=${packed.length}`);
    }
    const bufferViaWrite = new Uint8Array(packed.length);
    let off = 0;
    for (const move of normalized) {
      off = packer.writeMoveToBuffer(bufferViaWrite, off, move);
    }
    if (off !== packed.length) {
      passed = false;
      details.push(`writeMoveToBuffer loop length ${off} !== packed.length ${packed.length}`);
    }
    for (let i = 0; i < packed.length; i++) {
      if (bufferViaWrite[i] !== packed[i]) {
        passed = false;
        details.push(`Heartbeat moves section byte ${i} mismatch (anchorStrategy normalization vs packer)`);
        break;
      }
    }
  } catch (err) {
    passed = false;
    details.push("Heartbeat moves section test: " + (err?.message ?? String(err)));
  }

  if (passed) details.push("All anchorStrategy.js unit tests passed.");
  return { passed, details: details.join("\n") };
}
