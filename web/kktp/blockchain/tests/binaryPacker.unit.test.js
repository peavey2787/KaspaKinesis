/**
 * Unit tests for blockchain/protocol/binaryPacker.js (writeMoveToBuffer, getMovesSectionLength)
 */

import { BinaryPacker } from "../protocol/binaryPacker.js";
import { movePacketSize } from "../../core/constants.js";

export async function runTests() {
  let passed = true;
  const details = [];

  const packer = new BinaryPacker();

  try {
    // 1. writeMoveToBuffer writes the same bytes as packSingleMove (MOVE packet)
    const moveExtended = {
      action: "move",
      lane: 0,
      timeDelta: 10,
      vrfOutput: "deadbeef",
      coinsTotal: 100,
      x: 1.5,
      y: -0.25,
      z: 0,
    };
    const packetMOVE = packer.packSingleMove(moveExtended);
    const bufferMOVE = new Uint8Array(packetMOVE.length);
    const nextOff = packer.writeMoveToBuffer(bufferMOVE, 0, moveExtended);
    if (nextOff !== packetMOVE.length) {
      passed = false;
      details.push(`writeMoveToBuffer (MOVE) should return ${packetMOVE.length}, got ${nextOff}`);
    }
    for (let i = 0; i < packetMOVE.length; i++) {
      if (bufferMOVE[i] !== packetMOVE[i]) {
        passed = false;
        details.push(`writeMoveToBuffer (MOVE) byte ${i} mismatch: ${bufferMOVE[i]} !== ${packetMOVE[i]}`);
        break;
      }
    }

    // 2. writeMoveToBuffer writes the same bytes as packSingleMove (standard 8-byte packet)
    const moveStandard = {
      action: "lane_change",
      lane: 2,
      timeDelta: 5,
      vrfOutput: "cafe",
      subId: 42,
    };
    const packetStd = packer.packSingleMove(moveStandard);
    const bufferStd = new Uint8Array(packetStd.length);
    packer.writeMoveToBuffer(bufferStd, 0, moveStandard);
    for (let i = 0; i < packetStd.length; i++) {
      if (bufferStd[i] !== packetStd[i]) {
        passed = false;
        details.push(`writeMoveToBuffer (standard) byte ${i} mismatch`);
        break;
      }
    }

    // 3. getMovesSectionLength(moves) equals packMovesToBinary(moves).length
    const movesList = [
      { action: "move", lane: 0, timeDelta: 0, vrfOutput: "", coinsTotal: 65535, x: 0, y: 0, z: 0 },
      { action: "lane_change", lane: 1, timeDelta: 4, vrfOutput: "ab", subId: 0 },
      { action: "none", lane: 0, timeDelta: 255, vrfOutput: "" },
    ];
    const expectedLength = packer.getMovesSectionLength(movesList);
    const packed = packer.packMovesToBinary(movesList.map((m, i) => ({ ...m, timestamp: i * 100 })));
    if (packed.length !== expectedLength) {
      passed = false;
      details.push(`getMovesSectionLength expected ${packed.length}, got ${expectedLength}`);
    }

    // 4. getMovesSectionLength equals sum of movePacketSize per action code
    let sumSize = 0;
    for (const m of movesList) {
      const code = packer._actionToCode[m.action] ?? packer._actionToCode.none ?? 0;
      sumSize += movePacketSize(code);
    }
    if (packer.getMovesSectionLength(movesList) !== sumSize) {
      passed = false;
      details.push(`getMovesSectionLength should equal sum of movePacketSize, got ${packer.getMovesSectionLength(movesList)} vs ${sumSize}`);
    }

    // 5. Loop writeMoveToBuffer produces same bytes as concatenating packSingleMove results
    const expectedConcat = new Uint8Array(packetMOVE.length + packetStd.length);
    expectedConcat.set(packetMOVE, 0);
    expectedConcat.set(packetStd, packetMOVE.length);
    const bufferConcat = new Uint8Array(expectedConcat.length);
    let off = 0;
    off = packer.writeMoveToBuffer(bufferConcat, off, moveExtended);
    off = packer.writeMoveToBuffer(bufferConcat, off, moveStandard);
    if (off !== expectedConcat.length) {
      passed = false;
      details.push(`writeMoveToBuffer loop offset ${off} !== expected length ${expectedConcat.length}`);
    }
    for (let i = 0; i < expectedConcat.length; i++) {
      if (bufferConcat[i] !== expectedConcat[i]) {
        passed = false;
        details.push(`writeMoveToBuffer loop byte ${i} mismatch`);
        break;
      }
    }

    // 6. decodeMovesFromBinary round-trip: pack anchor with moves, decode moves back
    const moveHistory = [
      { action: "move", lane: 0, timestamp: 0, timeDelta: 0, vrfOutput: "ab", x: 0, y: 0, z: 0, coinsTotal: 65535 },
      { action: "lane_change", lane: 1, timestamp: 100, timeDelta: 25, vrfOutput: "cd", subId: 1 },
    ];
    const binaryAnchor = packer.packAnchorToBinary({
      gameId: "test",
      moveHistory,
      finalScore: 0,
      coinsCollected: 0,
    });
    const decoded = packer.decodeMovesFromBinary(binaryAnchor);
    if (decoded.length < 2) {
      passed = false;
      details.push(`decodeMovesFromBinary expected at least 2 moves, got ${decoded.length}`);
    } else {
      if (decoded[0].action !== "move" || decoded[0].x === undefined) {
        passed = false;
        details.push("decodeMovesFromBinary first move should be MOVE with x,y,z");
      }
      if (decoded[1].action !== "lane_change" || decoded[1].lane === undefined) {
        passed = false;
        details.push("decodeMovesFromBinary second move should be lane_change with lane");
      }
    }
  } catch (err) {
    passed = false;
    details.push("Exception: " + (err?.message ?? String(err)));
  }

  if (passed) details.push("All binaryPacker.js unit tests passed.");
  return { passed, details: details.join("\n") };
}
