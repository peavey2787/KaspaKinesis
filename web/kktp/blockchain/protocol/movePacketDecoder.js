/**
 * movePacketDecoder.js - Single source of truth for decoding one move packet
 *
 * Used by heartbeatParser, binaryPacker.decodeMovesFromBinary, and anchorParser
 * so move-packet layout (8-byte standard / 16-byte MOVE) lives in one place.
 * For version >= 5 and action code 1 (MOVE), decodes 16-byte extended packet;
 * otherwise decodes 8-byte standard packet.
 * Performs defensive length checks: returns null if buffer is missing, offset is
 * out of range, or buffer is too short for the packet size.
 */

import { ANCHOR, MOVE_ACTION_CODE, movePacketSize, decodeCoord14 } from "../../core/constants.js";
import { bytesToHex } from "../../core/conversions.js";

/**
 * Decode a single move packet at the given buffer offset.
 *
 * @param {Uint8Array} buffer - Full buffer containing the packet
 * @param {number} offset - Byte offset of the packet start
 * @param {number} version - Protocol version (4 = fixed 8-byte; >= 5 = union 8/16-byte)
 * @param {Object} codeToAction - Map from action code to action string (for optional use by callers)
 * @returns {{ move: DecodedMove, packetSize: number } | null} Decoded move and packet length, or null if buffer too short
 */
export function decodeMovePacket(buffer, offset, version, codeToAction) {
  if (!buffer || offset < 0 || offset >= buffer.length) return null;

  const actionByte = buffer[offset];
  const actionCode = (actionByte >> 4) & 0x0f;
  const pktSize = version >= 5 ? movePacketSize(actionCode) : ANCHOR.MOVE_PACKET_SIZE;

  if (offset + pktSize > buffer.length) return null;

  const timeDeltaScaled = buffer[offset + 1];

  if (version >= 5 && actionCode === MOVE_ACTION_CODE) {
    // Extended 16-byte MOVE packet
    const xRaw = (buffer[offset + 2] << 8) | buffer[offset + 3];
    const yRaw = (buffer[offset + 4] << 8) | buffer[offset + 5];
    const zRaw = (buffer[offset + 6] << 8) | buffer[offset + 7];
    const vrfFragment = bytesToHex(buffer.slice(offset + 8, offset + 12));
    const value = (buffer[offset + 12] << 8) | buffer[offset + 13];

    const move = {
      actionCode,
      timeDeltaScaled,
      vrfFragment,
      value,
      x: decodeCoord14(xRaw),
      y: decodeCoord14(yRaw),
      z: decodeCoord14(zRaw),
      xRaw,
      yRaw,
      zRaw,
    };
    return { move, packetSize: pktSize };
  }

  // Standard 8-byte packet
  const lane = actionByte & 0x0f;
  const vrfFragment = bytesToHex(buffer.slice(offset + 2, offset + 6));
  const value = (buffer[offset + 6] << 8) | buffer[offset + 7];

  const move = {
    actionCode,
    lane,
    timeDeltaScaled,
    vrfFragment,
    value,
    coinsTotal: value,
  };
  return { move, packetSize: pktSize };
}

export default { decodeMovePacket };
