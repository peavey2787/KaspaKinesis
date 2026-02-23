/**
 * anchorParser.js - Decode anchor payloads into human-readable output
 */

import { ANCHOR, CODE_TO_ACTION } from "../core/constants.js";
import { hexToBytes, bytesToHex, truncateHex, groupHex } from "../core/conversions.js";
import { decodeMovePacket } from "./protocol/movePacketDecoder.js";

export function parseAnchor(anchorItem) {
  return formatAnchorPayload(anchorItem);
}

export function parseAnchorPayload(type, bytes) {
  if (!bytes || bytes.length === 0) {
    return { lines: ["parseError: empty payload"] };
  }
  if (type === "genesis") {
    return parseGenesisPayload(bytes);
  }
  if (type === "heartbeat") {
    return parseHeartbeatPayload(bytes);
  }
  if (type === "final") {
    return parseFinalPayload(bytes);
  }
  return { lines: ["parseError: unknown anchor type"] };
}

export function parseGenesisPayload(bytes) {
  const lines = [];
  if (bytes.length < ANCHOR.GENESIS_BASE_SIZE) {
    return { lines: ["parseError: payload too short for genesis"] };
  }
  let offset = 0;
  const version = bytes[offset++];
  const anchorType = bytes[offset++];
  const gameIdHash = bytesToHex(bytes.slice(offset, offset + 32));
  offset += 32;
  const hashedSeed = bytesToHex(bytes.slice(offset, offset + 32));
  offset += 32;

  const btcBlockHashes = [];
  for (let i = 0; i < ANCHOR.BTC_BLOCK_COUNT; i++) {
    btcBlockHashes.push(bytesToHex(bytes.slice(offset, offset + 32)));
    offset += 32;
  }

  const startDaaScore = readBigUint64BE(bytes, offset);
  offset += 8;
  const endDaaScore = readBigUint64BE(bytes, offset);
  offset += 8;
  const nistPulseIndex = readBigUint64BE(bytes, offset);
  offset += 8;
  const nistOutputHash = bytesToHex(bytes.slice(offset, offset + 64));
  offset += 64;
  const nistSignature = bytesToHex(bytes.slice(offset, offset + 512));

  lines.push(`version: ${version}`);
  lines.push(`anchorType: ${anchorType}`);
  lines.push(`gameIdHash: ${gameIdHash}`);
  lines.push(`hashedSeed: ${hashedSeed}`);
  for (let i = 0; i < btcBlockHashes.length; i++) {
    lines.push(`btcBlockHash[${i}]: ${btcBlockHashes[i]}`);
  }
  lines.push(`startDaaScore: ${startDaaScore}`);
  lines.push(`endDaaScore: ${endDaaScore}`);
  lines.push(`nistPulseIndex: ${nistPulseIndex}`);
  lines.push(`nistOutputHash: ${nistOutputHash}`);
  lines.push(
    `nistSignature: ${truncateHex(nistSignature, 64)} (len=${nistSignature.length})`,
  );

  return { lines };
}

export function parseHeartbeatPayload(bytes) {
  const lines = [];
  const minHeader = Math.min(ANCHOR.HEARTBEAT_HEADER_SIZE, ANCHOR.HEARTBEAT_HEADER_SIZE_V4);
  if (bytes.length < minHeader) {
    return { lines: ["parseError: payload too short for heartbeat"] };
  }
  let offset = 0;
  const version = bytes[offset++];
  const anchorType = bytes[offset++];
  const merkleRoot = bytesToHex(bytes.slice(offset, offset + 32));
  offset += 32;
  const prevTxId = bytesToHex(bytes.slice(offset, offset + 32));
  offset += 32;
  const deltaFlags = bytes[offset++];
  const moveCount = bytes[offset++];

  lines.push(`version: ${version}`);
  lines.push(`anchorType: ${anchorType}`);
  lines.push(`merkleRoot: ${merkleRoot}`);
  lines.push(`prevTxId: ${prevTxId}`);
  lines.push(`deltaFlags: ${deltaFlags} (${formatDeltaFlags(deltaFlags)})`);
  lines.push(`moveCount: ${moveCount}`);

  // v5: read movesSectionLength
  let movesSectionLength = null;
  if (version >= 5) {
    movesSectionLength = (bytes[offset] << 8) | bytes[offset + 1];
    offset += 2;
    lines.push(`movesSectionLength: ${movesSectionLength}`);
  }

  for (let i = 0; i < moveCount; i++) {
    if (offset >= bytes.length) {
      lines.push(`move[${i}]: parseError (payload too short)`);
      break;
    }

    const decoded = decodeMovePacket(bytes, offset, version, CODE_TO_ACTION);
    if (!decoded) {
      lines.push(`move[${i}]: parseError (payload too short for packet)`);
      break;
    }

    const { move: m, packetSize } = decoded;
    const actionName = CODE_TO_ACTION[m.actionCode] ?? "unknown";
    const timeDeltaMs = m.timeDeltaScaled * ANCHOR.TIME_DELTA_SCALE;

    if (m.x !== undefined) {
      lines.push(
        `move[${i}]: actionCode=${m.actionCode} (${actionName}) x=${m.x} y=${m.y} z=${m.z} timeDeltaMs=${timeDeltaMs} vrfFragment=${m.vrfFragment} value=${m.value}`,
      );
    } else {
      lines.push(
        `move[${i}]: actionCode=${m.actionCode} (${actionName}) lane=${m.lane} timeDeltaMs=${timeDeltaMs} vrfFragment=${m.vrfFragment} value=${m.value}`,
      );
    }

    offset += packetSize;
  }

  if (deltaFlags & ANCHOR.DELTA_FLAG_BTC) {
    if (offset + ANCHOR.HEARTBEAT_DELTA_BTC_SIZE <= bytes.length) {
      const btcDelta = bytesToHex(bytes.slice(offset, offset + 32));
      offset += 32;
      lines.push(`btcDeltaHash: ${btcDelta}`);
    } else {
      lines.push("btcDeltaHash: parseError (payload too short)");
    }
  }

  if (deltaFlags & ANCHOR.DELTA_FLAG_NIST) {
    if (offset + ANCHOR.HEARTBEAT_DELTA_NIST_SIZE <= bytes.length) {
      const pulseIndex = readBigUint64BE(bytes, offset);
      offset += 8;
      const outputHash = bytesToHex(bytes.slice(offset, offset + 64));
      offset += 64;
      const signature = bytesToHex(bytes.slice(offset, offset + 512));
      offset += 512;
      lines.push(`nistPulseIndex: ${pulseIndex}`);
      lines.push(`nistOutputHash: ${outputHash}`);
      lines.push(
        `nistSignature: ${truncateHex(signature, 64)} (len=${signature.length})`,
      );
    } else {
      lines.push("nistDelta: parseError (payload too short)");
    }
  }

  return { lines };
}

export function parseFinalPayload(bytes) {
  const lines = [];
  if (bytes.length < ANCHOR.FINAL_SIZE) {
    return { lines: ["parseError: payload too short for final"] };
  }
  let offset = 0;
  const version = bytes[offset++];
  const anchorType = bytes[offset++];
  const merkleRoot = bytesToHex(bytes.slice(offset, offset + 32));
  offset += 32;
  const genesisTxId = bytesToHex(bytes.slice(offset, offset + 32));
  offset += 32;
  const prevTxId = bytesToHex(bytes.slice(offset, offset + 32));
  offset += 32;
  const resultLeafHash = bytesToHex(bytes.slice(offset, offset + 32));
  offset += 32;
  const finalScore = readUint32BE(bytes, offset);
  offset += 4;
  const coinsCollected = readUint32BE(bytes, offset);
  offset += 4;
  const raceTimeMs = readUint32BE(bytes, offset);
  offset += 4;
  const outcomeCode = bytes[offset++];
  const totalMoves = bytes[offset++];
  const outcomeName = formatOutcome(outcomeCode);

  lines.push(`version: ${version}`);
  lines.push(`anchorType: ${anchorType}`);
  lines.push(`merkleRoot: ${merkleRoot}`);
  lines.push(`genesisTxId: ${genesisTxId}`);
  lines.push(`prevTxId: ${prevTxId}`);
  lines.push(`resultLeafHash: ${resultLeafHash}`);
  lines.push(`finalScore: ${finalScore}`);
  lines.push(`coinsCollected: ${coinsCollected}`);
  lines.push(`raceTimeMs: ${raceTimeMs}`);
  lines.push(`outcomeCode: ${outcomeCode} (${outcomeName})`);
  lines.push(`totalMoves: ${totalMoves}`);

  return { lines };
}

function formatAnchorPayload(anchorItem) {
  const hex = String(anchorItem?.anchorHex || "");
  if (!hex) {
    return "No payload available.";
  }
  const bytes = hexToBytes(hex);
  const type = String(anchorItem?.type || "unknown").toLowerCase();
  const parsed = parseAnchorPayload(type, bytes);
  const groupedHex = groupHex(hex, 32);
  return [
    `type: ${anchorItem?.type || "unknown"}`,
    `txId: ${anchorItem?.txId || "unknown"}`,
    ...(parsed?.lines || ["parseError: unable to decode payload"]),
    "payloadHex:",
    groupedHex,
  ].join("\n");
}

function readUint32BE(bytes, offset) {
  return (
    (bytes[offset] << 24) |
    (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) |
    bytes[offset + 3]
  ) >>> 0;
}

function readBigUint64BE(bytes, offset) {
  let result = 0n;
  for (let i = 0; i < 8; i++) {
    result = (result << 8n) | BigInt(bytes[offset + i]);
  }
  return result.toString();
}

function formatDeltaFlags(flags) {
  const parts = [];
  if (flags & ANCHOR.DELTA_FLAG_BTC) parts.push("btc");
  if (flags & ANCHOR.DELTA_FLAG_NIST) parts.push("nist");
  return parts.length ? parts.join(", ") : "none";
}

function formatOutcome(outcomeCode) {
  if (outcomeCode === ANCHOR.OUTCOME_COMPLETE) return "complete";
  if (outcomeCode === ANCHOR.OUTCOME_FORFEIT) return "forfeit";
  if (outcomeCode === ANCHOR.OUTCOME_TIMEOUT) return "timeout";
  if (outcomeCode === ANCHOR.OUTCOME_CHEAT) return "cheat";
  return "unknown";
}
