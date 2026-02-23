/**
 * Unit tests for blockchain/protocol/movePacketDecoder.js
 */

import { decodeMovePacket } from "../protocol/movePacketDecoder.js";
import { CODE_TO_ACTION, MOVE_ACTION_CODE } from "../../core/constants.js";
import { BinaryPacker } from "../protocol/binaryPacker.js";

export async function runTests() {
  let passed = true;
  const details = [];

  const codeToAction = CODE_TO_ACTION ?? {};

  try {
    // 1. Standard 8-byte packet (version 5): action 9 (lane_change), lane 2, timeDelta 5, vrf "cafe", value 42
    const std8 = new Uint8Array(8);
    std8[0] = (9 << 4) | 2;  // actionCode 9, lane 2
    std8[1] = 5;
    std8[2] = 0xca;
    std8[3] = 0xfe;
    std8[4] = 0;
    std8[5] = 0;
    std8[6] = 0;
    std8[7] = 42;
    const decStd5 = decodeMovePacket(std8, 0, 5, codeToAction);
    if (!decStd5 || decStd5.packetSize !== 8) {
      passed = false;
      details.push("decodeMovePacket (standard v5): expected { move, packetSize: 8 }");
    } else {
      if (decStd5.move.actionCode !== 9 || decStd5.move.lane !== 2 || decStd5.move.timeDeltaScaled !== 5 ||
          decStd5.move.vrfFragment !== "cafe0000" || decStd5.move.value !== 42) {
        passed = false;
        details.push("decodeMovePacket (standard v5): field mismatch");
      }
    }

    // 2. Version 4: same buffer decoded as fixed 8-byte
    const decStd4 = decodeMovePacket(std8, 0, 4, codeToAction);
    if (!decStd4 || decStd4.packetSize !== 8) {
      passed = false;
      details.push("decodeMovePacket (standard v4): expected packetSize 8");
    }

    // 3. Extended 16-byte MOVE packet: use BinaryPacker to build, then decode
    const packer = new BinaryPacker();
    const moveMOVE = {
      action: "move",
      lane: 0,
      timeDelta: 10,
      vrfOutput: "deadbeef",
      coinsTotal: 100,
      x: 1.5,
      y: -0.25,
      z: 0,
    };
    const pkt16 = packer.packSingleMove(moveMOVE);
    if (pkt16.length !== 16) {
      passed = false;
      details.push("BinaryPacker MOVE packet should be 16 bytes");
    } else {
      const decMOVE = decodeMovePacket(pkt16, 0, 5, codeToAction);
      if (!decMOVE || decMOVE.packetSize !== 16) {
        passed = false;
        details.push("decodeMovePacket (MOVE v5): expected { move, packetSize: 16 }");
      } else {
        if (decMOVE.move.actionCode !== MOVE_ACTION_CODE || decMOVE.move.x !== 1.5 ||
            decMOVE.move.y !== -0.25 || decMOVE.move.z !== 0 || decMOVE.move.value !== 100) {
          passed = false;
          details.push("decodeMovePacket (MOVE v5): x/y/z or value mismatch");
        }
      }
    }

    // 4. Version 5 with actionCode 1 (MOVE) but buffer too short returns null
    const short = new Uint8Array(10);
    short[0] = MOVE_ACTION_CODE << 4;
    const decShort = decodeMovePacket(short, 0, 5, codeToAction);
    if (decShort !== null) {
      passed = false;
      details.push("decodeMovePacket (buffer too short for MOVE): expected null");
    }

    // 5. offset out of range returns null
    if (decodeMovePacket(std8, 8, 5, codeToAction) !== null ||
        decodeMovePacket(std8, -1, 5, codeToAction) !== null) {
      passed = false;
      details.push("decodeMovePacket (offset out of range): expected null");
    }
  } catch (err) {
    passed = false;
    details.push("Exception: " + (err?.message ?? String(err)));
  }

  if (passed) details.push("All movePacketDecoder.js unit tests passed.");
  return { passed, details: details.join("\n") };
}
