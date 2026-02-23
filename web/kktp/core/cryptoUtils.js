/**
 * cryptoUtils.js - Common cryptographic helpers
 *
 * Uses @noble/hashes only (no Web Crypto, no fallbacks). Works in HTTP contexts.
 * Conversion helpers (hexToBytes, bytesToHex) are re-exported from
 * core/conversions.js for backward compatibility. New code should
 * import directly from core/conversions.js.
 */

import { sha256 as nobleSha256 } from "https://esm.sh/@noble/hashes@1.3.0/sha256";
import { hmac } from "https://esm.sh/@noble/hashes@1.3.0/hmac";
import { sha512 as nobleSha512 } from "https://esm.sh/@noble/hashes@1.4.0/sha2";
import { hexToBytes, bytesToHex } from "./conversions.js";

// Re-export conversions for existing consumers
export { hexToBytes, bytesToHex };

/**
 * SHA-256 hash. Uses @noble/hashes (real crypto, works in HTTP).
 * @param {Uint8Array|ArrayBuffer|Array} data - Input bytes.
 * @returns {Promise<Uint8Array>} 32-byte digest.
 */
export async function sha256(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data || []);
  return Promise.resolve(nobleSha256(bytes));
}

/**
 * SHA-256 hash of a string (UTF-8 encoded), returned as lowercase hex.
 * @param {string} value - String to hash (e.g. entropy bit string).
 * @returns {Promise<string>} Lowercase hex digest.
 */
export async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(value ?? "");
  const digest = await sha256(bytes);
  return bytesToHex(digest);
}

/**
 * HMAC-SHA256 using @noble/hashes.
 * Both key and data are normalized to Uint8Array internally.
 * @param {Uint8Array} key - HMAC key (raw bytes)
 * @param {Uint8Array} data - Message data (raw bytes)
 * @returns {Promise<Uint8Array>} - 32-byte HMAC digest
 */
export async function hmacSha256(key, data) {
  const keyBytes = key instanceof Uint8Array ? key : new Uint8Array(key || []);
  const dataBytes = data instanceof Uint8Array ? data : new Uint8Array(data || []);
  return Promise.resolve(hmac(nobleSha256, keyBytes, dataBytes));
}

/**
 * SHA-512 hash. Uses @noble/hashes (real crypto, works in HTTP). Sync to match NIST verifier use.
 * @param {Uint8Array|ArrayBuffer|Array} data - Input bytes.
 * @returns {Uint8Array} 64-byte digest.
 */
export function sha512(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data || []);
  return nobleSha512(bytes);
}

export default {
  hexToBytes,
  bytesToHex,
  sha256,
  sha256Hex,
  hmacSha256,
  sha512
};
