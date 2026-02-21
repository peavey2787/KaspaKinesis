/**
 * LobbyUtils - Shared utility functions for lobby modules
 *
 * Pure utility functions with no side effects.
 * Used across all lobby modules for common operations.
 *
 * Conversion helpers (uint8ToHex, hexToUint8, truncate) are re-exported
 * from core/conversions.js under lobby-compatible aliases.
 *
 * @module kktp/lobby/parts/lobbyUtils
 */

import { blake2b } from "https://esm.sh/@noble/hashes@1.3.0/blake2b";
import {
  bytesToHex,
  hexToBytes,
  truncate,
} from "../../core/conversions.js";
import { getRandomBytes } from "../../core/randomBytes.js";

/**
 * Convert Uint8Array to hex string.
 * Alias for {@link bytesToHex} — provided for lobby API compatibility.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export const uint8ToHex = bytesToHex;

/**
 * Convert hex string to Uint8Array.
 * Alias for {@link hexToBytes} — provided for lobby API compatibility.
 * @param {string} hex
 * @returns {Uint8Array}
 */
export const hexToUint8 = hexToBytes;

// Re-export truncate for lobby consumers
export { truncate };

/**
 * Generate a 32-byte cryptographic group key from VRF
 * @returns {Promise<Uint8Array>}
 */
export async function generateGroupKey() {
  return await getRandomBytes(32);
}

/**
 * Derive a deterministic group mailbox ID from lobby ID
 * Uses BLAKE2b for domain separation
 * @param {string} lobbyId
 * @returns {string} Hex-encoded mailbox ID
 */
export function deriveGroupMailboxId(lobbyId) {
  const encoder = new TextEncoder();
  const data = encoder.encode(`KKTP:GROUP:MAILBOX:${lobbyId}`);
  const hash = blake2b(data, { dkLen: 32 });
  return uint8ToHex(hash);
}

/**
 * Compute state root commitment for integrity verification
 * Merkle-ish commitment to roster + key version
 * @param {Object} lobby - Lobby object
 * @returns {string} Hex-encoded state root
 */
export function computeStateRoot(lobby) {
  const members = Array.from(lobby.members.keys()).sort();
  const data = JSON.stringify({
    lobbyId: lobby.lobbyId,
    keyVersion: lobby.keyVersion,
    members,
  });
  const encoder = new TextEncoder();
  const hash = blake2b(encoder.encode(data), { dkLen: 32 });
  return uint8ToHex(hash);
}

/**
 * Export group key as hex string
 * @param {Uint8Array} groupKey
 * @returns {string}
 */
export function exportGroupKey(groupKey) {
  return uint8ToHex(groupKey);
}

/**
 * Export member list as a serializable array
 * @param {Map<string, Object>} members - Members map
 * @returns {Array<Object>}
 */
export function exportMemberList(members) {
  return Array.from(members.values()).map((m) => ({
    pubSig: m.pubSig,
    displayName: m.displayName,
    role: m.role,
    joinedAt: m.joinedAt,
  }));
}
