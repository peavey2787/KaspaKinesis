/**
 * anchorPayloadParser.js - Shared genesis/final anchor hex parsing
 *
 * Single source for parsing genesis and final payload hex into structured data.
 * Used by AuditTrail (DAG audit) and audit/cheating/parsing.js (cheating audit).
 * No bounds checks; caller must ensure hex length is valid.
 */

import { ANCHOR } from "../../core/constants.js";
import {
  hexToBytes,
  bytesToHex,
  readUint32BE,
  readBigUint64BE,
} from "../../core/conversions.js";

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
    const gameIdHash = bytesToHex(bytes.slice(off, off + 32));
    off += 32;
    const hashedSeed = bytesToHex(bytes.slice(off, off + 32));
    off += 32;

    const btcBlockHashes = [];
    for (let i = 0; i < ANCHOR.BTC_BLOCK_COUNT; i++) {
      btcBlockHashes.push(bytesToHex(bytes.slice(off, off + 32)));
      off += 32;
    }

    const startDaaScore = readBigUint64BE(bytes, off);
    off += 8;
    const endDaaScore = readBigUint64BE(bytes, off);
    off += 8;
    const nistPulseIndex = readBigUint64BE(bytes, off);
    off += 8;
    const nistOutputHash = bytesToHex(bytes.slice(off, off + 64));
    off += 64;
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
    const merkleRoot = bytesToHex(bytes.slice(off, off + 32));
    off += 32;
    const genesisTxId = bytesToHex(bytes.slice(off, off + 32));
    off += 32;
    const prevTxId = bytesToHex(bytes.slice(off, off + 32));
    off += 32;
    const resultLeafHash = bytesToHex(bytes.slice(off, off + 32));
    off += 32;
    const finalScore = readUint32BE(bytes, off);
    off += 4;
    const coinsCollected = readUint32BE(bytes, off);
    off += 4;
    const raceTimeMs = readUint32BE(bytes, off);
    off += 4;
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
