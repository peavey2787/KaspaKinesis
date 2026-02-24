/**
 * anchorPayloadParser.js - Shared genesis/final anchor hex parsing
 *
 * Single source for parsing genesis and final payload hex into structured data.
 * Used by AuditTrail (DAG audit) and audit/cheating/parsing.js (cheating audit).
 * Performs defensive length checks at public entry points. Returns null if hex is
 * missing, invalid, or shorter than required size.
 */

import { ANCHOR } from "../../core/constants.js";
import {
  hexToBytes,
  bytesToHex,
  readUint32BE,
  readBigUint64BE,
} from "../../core/conversions.js";

function need(bytes, offset, length) {
  return offset + length <= bytes.length;
}

/**
 * Parse a genesis anchor payload (hex string).
 * Layout: version(1) + type(1) + gameIdHash(32) + hashedSeed(32)
 *       + btcHashes(6×32) + startDaa(8) + endDaa(8) + nistIndex(8)
 *       + nistOutputHash(64) + nistSignature(512) = 858 bytes
 * @param {string} hex
 * @returns {{ version, anchorType, gameIdHash, hashedSeed, btcBlockHashes, startDaaScore, endDaaScore, nistPulseIndex, nistOutputHash, nistSignature, hasNistSignature } | null}
 */
export function parseGenesisPayloadHex(hex) {
  if (!hex) return null;
  try {
    const bytes = hexToBytes(hex);
    if (bytes.length < ANCHOR.GENESIS_BASE_SIZE) return null;

    let off = 0;
    const version = bytes[off++];
    const anchorType = bytes[off++];
    if (!need(bytes, off, 32)) return null;
    const gameIdHash = bytesToHex(bytes.slice(off, off + 32));
    off += 32;
    if (!need(bytes, off, 32)) return null;
    const hashedSeed = bytesToHex(bytes.slice(off, off + 32));
    off += 32;

    const btcBlockHashes = [];
    for (let i = 0; i < ANCHOR.BTC_BLOCK_COUNT; i++) {
      if (!need(bytes, off, 32)) return null;
      btcBlockHashes.push(bytesToHex(bytes.slice(off, off + 32)));
      off += 32;
    }

    if (!need(bytes, off, 8)) return null;
    const startDaaScore = readBigUint64BE(bytes, off);
    off += 8;
    if (!need(bytes, off, 8)) return null;
    const endDaaScore = readBigUint64BE(bytes, off);
    off += 8;
    if (!need(bytes, off, 8)) return null;
    const nistPulseIndex = readBigUint64BE(bytes, off);
    off += 8;
    if (!need(bytes, off, 64)) return null;
    const nistOutputHash = bytesToHex(bytes.slice(off, off + 64));
    off += 64;
    if (!need(bytes, off, 512)) return null;
    const nistSignature = bytesToHex(bytes.slice(off, off + 512));
    const hasNistSignature = nistSignature !== "0".repeat(1024);

    return {
      version,
      anchorType,
      gameIdHash,
      hashedSeed,
      btcBlockHashes,
      startDaaScore,
      endDaaScore,
      nistPulseIndex,
      nistOutputHash,
      nistSignature,
      hasNistSignature,
    };
  } catch {
    return null;
  }
}

/**
 * Parse a final anchor payload (hex string).
 * Layout: version(1) + type(1) + finalMerkleRoot(32) + genesisTxId(32)
 *       + prevTxId(32) + resultLeafHash(32) + finalScore(4)
 *       + coinsCollected(4) + raceTimeMs(4) + outcome(1) + totalMoves(1) = 144
 * @param {string} hex
 * @returns {{ anchorType, merkleRoot, genesisTxId, prevTxId, resultLeafHash, finalScore, coinsCollected, raceTimeMs, outcomeCode, totalMoves } | null}
 */
export function parseFinalPayloadHex(hex) {
  if (!hex) return null;
  try {
    const bytes = hexToBytes(hex);
    if (bytes.length < ANCHOR.FINAL_SIZE) return null;

    let off = 0;
    const version = bytes[off++];
    const anchorType = bytes[off++];
    if (!need(bytes, off, 32)) return null;
    const merkleRoot = bytesToHex(bytes.slice(off, off + 32));
    off += 32;
    if (!need(bytes, off, 32)) return null;
    const genesisTxId = bytesToHex(bytes.slice(off, off + 32));
    off += 32;
    if (!need(bytes, off, 32)) return null;
    const prevTxId = bytesToHex(bytes.slice(off, off + 32));
    off += 32;
    if (!need(bytes, off, 32)) return null;
    const resultLeafHash = bytesToHex(bytes.slice(off, off + 32));
    off += 32;
    if (!need(bytes, off, 4)) return null;
    const finalScore = readUint32BE(bytes, off);
    off += 4;
    if (!need(bytes, off, 4)) return null;
    const coinsCollected = readUint32BE(bytes, off);
    off += 4;
    if (!need(bytes, off, 4)) return null;
    const raceTimeMs = readUint32BE(bytes, off);
    off += 4;
    if (!need(bytes, off, 2)) return null;
    const outcomeCode = bytes[off++];
    const totalMoves = bytes[off++];

    return {
      version,
      anchorType,
      merkleRoot,
      genesisTxId,
      prevTxId,
      resultLeafHash,
      finalScore,
      coinsCollected,
      raceTimeMs,
      outcomeCode,
      totalMoves,
    };
  } catch {
    return null;
  }
}
