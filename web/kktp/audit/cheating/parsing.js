/**
 * parsing.js - Anchor payload parsing for cheating audit
 *
 * Reuses blockchain/protocol/movePacketDecoder and anchorPayloadParser
 * for move-packet and genesis/final layout (single source of truth).
 * Defensive length checks at public entry points: heartbeat validates header and
 * v5 header size; genesis/final delegate to anchorPayloadParser which enforces
 * minimum payload length.
 */

import { ANCHOR, CODE_TO_ACTION } from "../../core/constants.js";
import { bytesToHex, hexToBytes, readBigUint64BE } from "../../core/conversions.js";
import { decodeMovePacket } from "../../blockchain/protocol/movePacketDecoder.js";
import {
  parseGenesisPayloadHex,
  parseFinalPayloadHex,
} from "../../blockchain/protocol/anchorPayloadParser.js";

export function parseAnchorByType(type, anchorHex) {
  if (!anchorHex) {
    return { error: "missing_anchor_payload" };
  }
  try {
    if (type === "genesis") return parseGenesisAnchor(anchorHex);
    if (type === "heartbeat") return parseHeartbeatAnchor(anchorHex);
    if (type === "final") return parseFinalAnchor(anchorHex);
    return { error: "unknown_anchor_type" };
  } catch (err) {
    return { error: "anchor_payload_parse_failed" };
  }
}

export function parseGenesisAnchor(anchorHex) {
  const parsed = parseGenesisPayloadHex(anchorHex);
  if (!parsed) {
    return { error: "genesis_payload_too_short" };
  }
  return {
    version: parsed.version,
    anchorType: parsed.anchorType,
    gameIdHash: parsed.gameIdHash,
    hashedSeed: parsed.hashedSeed,
    btcBlockHashes: parsed.btcBlockHashes,
    startDaaScore: parsed.startDaaScore,
    endDaaScore: parsed.endDaaScore,
    nistPulseIndex: parsed.nistPulseIndex,
    nistOutputHash: parsed.nistOutputHash,
    nistSignature: parsed.nistSignature,
  };
}

export function parseHeartbeatAnchor(anchorHex) {
  const bytes = hexToBytes(anchorHex);

  // Need at least the v4 header to check version
  if (bytes.length < ANCHOR.HEARTBEAT_HEADER_SIZE_V4) {
    return { error: "heartbeat_payload_too_short" };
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

  // v5: read movesSectionLength (uint16 BE)
  let movesSectionLength = null;
  if (version >= 5) {
    if (bytes.length < ANCHOR.HEARTBEAT_HEADER_SIZE) {
      return { error: "heartbeat_v5_header_too_short" };
    }
    movesSectionLength = (bytes[offset] << 8) | bytes[offset + 1];
    offset += 2;
  }

  const moves = [];

  for (let i = 0; i < moveCount; i++) {
    if (offset >= bytes.length) break;

    const decoded = decodeMovePacket(bytes, offset, version, CODE_TO_ACTION);
    if (!decoded) break;

    const { move: m, packetSize } = decoded;
    if (m.x !== undefined) {
      moves.push({
        actionCode: m.actionCode,
        timeDelta: m.timeDeltaScaled,
        vrfFragment: m.vrfFragment,
        x: m.x,
        y: m.y,
        z: m.z,
        xRaw: m.xRaw,
        yRaw: m.yRaw,
        zRaw: m.zRaw,
        value: m.value,
      });
    } else {
      moves.push({
        actionCode: m.actionCode,
        lane: m.lane,
        timeDelta: m.timeDeltaScaled,
        vrfFragment: m.vrfFragment,
        coinsTotal: m.value,
        value: m.value,
      });
    }
    offset += packetSize;
  }

  let btcDeltaHash = null;
  let nistDelta = null;

  if (deltaFlags & ANCHOR.DELTA_FLAG_BTC) {
    if (offset + ANCHOR.HEARTBEAT_DELTA_BTC_SIZE <= bytes.length) {
      btcDeltaHash = bytesToHex(bytes.slice(offset, offset + 32));
      offset += 32;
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
      nistDelta = { pulseIndex, outputHash, signature };
    }
  }

  return {
    version,
    anchorType,
    merkleRoot,
    prevTxId,
    deltaFlags,
    moveCount,
    movesSectionLength,
    moves,
    btcDeltaHash,
    nistDelta,
  };
}

export function parseFinalAnchor(anchorHex) {
  const parsed = parseFinalPayloadHex(anchorHex);
  if (!parsed) {
    return { error: "final_payload_too_short" };
  }
  return {
    anchorType: parsed.anchorType,
    merkleRoot: parsed.merkleRoot,
    genesisTxId: parsed.genesisTxId,
    prevTxId: parsed.prevTxId,
    resultLeafHash: parsed.resultLeafHash,
    finalScore: parsed.finalScore,
    coinsCollected: parsed.coinsCollected,
    raceTimeMs: parsed.raceTimeMs,
    outcomeCode: parsed.outcomeCode,
    totalMoves: parsed.totalMoves,
  };
}
