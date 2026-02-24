/**
 * conversions.js - Centralized conversion and normalization helpers
 *
 * Single source of truth for all hex/byte/string/base64/key conversion
 * and truncation operations across the KKTP SDK.
 *
 * Canonical behavior (per KKTP §5.1):
 *   - All hex output is lowercase.
 *   - 0x prefixes are stripped on input.
 *   - Odd-length hex strings are rejected.
 *   - Charset is validated: only [0-9a-fA-F] accepted.
 *
 * @module kktp/core/conversions
 */

// ─────────────────────────────────────────────────────────────
// Hex ↔ Byte conversions
// ─────────────────────────────────────────────────────────────

/**
 * Convert a hex string to a Uint8Array.
 * Strips optional `0x` prefix, enforces even length and valid charset.
 * @param {string} hex - Hex-encoded string.
 * @returns {Uint8Array}
 * @throws {Error} If hex is not a valid even-length hex string.
 */
export function hexToBytes(hex) {
  if (!hex) return new Uint8Array(0);
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0) throw new Error("Invalid hex string: odd length");
  if (!/^[0-9a-fA-F]*$/.test(clean)) throw new Error("Invalid hex string: bad charset");
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < clean.length; i += 2) {
    bytes[i / 2] = parseInt(clean.substring(i, i + 2), 16);
  }
  return bytes;
}

/**
 * Convert a Uint8Array (or Array<number>) to a lowercase hex string.
 * Per KKTP §5.1: All hex fields MUST be lowercase.
 * @param {Uint8Array|Array<number>} bytes
 * @returns {string} Lowercase hex string.
 */
export function bytesToHex(bytes) {
  if (!bytes) return "";
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// ─────────────────────────────────────────────────────────────
// Game identity tag (8-hex sovereign prefix)
// ─────────────────────────────────────────────────────────────

/** FNV-1a 32-bit prime (used for gameIdTagHex). */
const FNV_OFFSET_32 = 0x811c9dc5;
/** FNV-1a 32-bit multiplier. */
const FNV_PRIME_32 = 0x01000193;

/**
 * Compute an 8-hex (4-byte) tag from a game ID for sovereign lobby/anchor prefixes.
 * Same algorithm as MoveProcessor; lives in core so the engine can use it during
 * init/lobby phase before any game-state logic is loaded.
 * @param {string} gameId - Game identifier string.
 * @returns {string} 8 lowercase hex chars (e.g. "a1b2c3d4").
 */
export function computeGameIdTagHex(gameId) {
  if (!gameId) return "00000000";
  let hash = FNV_OFFSET_32;
  for (let i = 0; i < gameId.length; i++) {
    hash ^= gameId.charCodeAt(i);
    hash = Math.imul(hash, FNV_PRIME_32) >>> 0;
  }
  const bytes = new Uint8Array(4);
  bytes[0] = (hash >>> 24) & 0xff;
  bytes[1] = (hash >>> 16) & 0xff;
  bytes[2] = (hash >>> 8) & 0xff;
  bytes[3] = hash & 0xff;
  return bytesToHex(bytes);
}

// ─────────────────────────────────────────────────────────────
// Big-endian read helpers (no bounds checks; caller must ensure offset + size <= bytes.length)
// ─────────────────────────────────────────────────────────────

/**
 * Read an unsigned 32-bit big-endian integer from bytes at offset.
 * No bounds checks; caller must ensure offset + 4 <= bytes.length.
 * @param {Uint8Array|Array<number>} bytes
 * @param {number} offset
 * @returns {number} Unsigned 32-bit number.
 */
export function readUint32BE(bytes, offset) {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

/**
 * Read an unsigned 64-bit big-endian integer from bytes at offset.
 * No bounds checks; caller must ensure offset + 8 <= bytes.length.
 * @param {Uint8Array|Array<number>} bytes
 * @param {number} offset
 * @returns {bigint}
 */
export function readBigUint64BE(bytes, offset) {
  let result = 0n;
  for (let i = 0; i < 8; i++) {
    result = (result << 8n) | BigInt(bytes[offset + i]);
  }
  return result;
}

// ─────────────────────────────────────────────────────────────
// Hex normalization and validation
// ─────────────────────────────────────────────────────────────

/**
 * Validate and normalize a hex string to lowercase.
 * Strips optional `0x` prefix.
 * Per KKTP §5.1: All hex fields MUST be lowercase.
 * @param {string} hex
 * @returns {string} Lowercase hex string (no 0x prefix).
 * @throws {Error} If hex is not a valid hex string.
 */
export function normalizeHex(hex) {
  if (!hex) return "";
  const raw = typeof hex === "string" ? hex : String(hex);
  const clean = raw.startsWith("0x") ? raw.slice(2) : raw;
  if (!/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error("Invalid hex string");
  }
  return clean.toLowerCase();
}

// ─────────────────────────────────────────────────────────────
// Hex ↔ String conversions
// ─────────────────────────────────────────────────────────────

/**
 * Convert a hex string to a UTF-8 string.
 * Strips optional `0x` prefix.
 * @param {string} hex
 * @returns {string}
 */
export function hexToUtf8(hex) {
  if (typeof hex !== "string" || hex.length === 0) return "";
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0) throw new Error("Invalid hex string length");
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < clean.length; i += 2) {
    bytes[i / 2] = parseInt(clean.substring(i, i + 2), 16);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Convert a hex-encoded string (UTF-8) to a JS string.
 * Alias for {@link hexToUtf8} — provided for compatibility.
 * @param {string} hex
 * @returns {string}
 */
export function hexToString(hex) {
  return hexToUtf8(hex);
}

/**
 * Convert a UTF-8 string to a lowercase hex string (2 hex chars per byte).
 * @param {string} str
 * @returns {string} Lowercase hex string.
 */
export function stringToHex(str) {
  if (typeof str !== "string") return "";
  return bytesToHex(new TextEncoder().encode(str));
}

/**
 * Convert a hex string to a binary string (4 bits per hex char, 0/1).
 * Strips optional 0x prefix; validates even length and hex charset.
 * @param {string} hex
 * @returns {string} Binary string of 0s and 1s.
 * @throws {Error} If hex is not a valid even-length hex string.
 */
export function hexToBinary(hex) {
  if (!hex) return "";
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0) throw new Error("Invalid hex string: odd length");
  if (!/^[0-9a-fA-F]*$/.test(clean)) throw new Error("Invalid hex string: bad charset");
  return clean
    .split("")
    .map((char) => parseInt(char, 16).toString(2).padStart(4, "0"))
    .join("");
}

/**
 * Convert a binary string (0/1) to a lowercase hex string (4 bits per char).
 * @param {string} bin
 * @returns {string} Lowercase hex string.
 */
export function binaryToHex(bin) {
  if (!bin || typeof bin !== "string") return "";
  let hex = "";
  for (let i = 0; i < bin.length; i += 4) {
    const nibble = bin.slice(i, i + 4);
    hex += parseInt(nibble, 2).toString(16);
  }
  return hex;
}

// ─────────────────────────────────────────────────────────────
// Base64 ↔ Byte conversions
// ─────────────────────────────────────────────────────────────

/**
 * Decode a Base64-encoded string to a Uint8Array.
 * @param {string} b64
 * @returns {Uint8Array}
 */
export function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// ─────────────────────────────────────────────────────────────
// Key normalization
// ─────────────────────────────────────────────────────────────

/**
 * Normalize a key from hex string, base64 string, or Uint8Array to a Uint8Array.
 * Handles 32-byte Uint8Array passthrough, base64 text in Uint8Array, hex strings,
 * and base64 strings.
 * @param {Uint8Array|string} k
 * @returns {Uint8Array}
 */
export function normalizeKey(k) {
  if (k instanceof Uint8Array) {
    if (k.length === 32) return k;

    // handle Uint8Array of base64 text (length ~44)
    const asText = new TextDecoder().decode(k);
    if (/^[A-Za-z0-9+/=]+$/.test(asText)) {
      const b = base64ToBytes(asText);
      if (b.length === 32) return b;
    }
    return k;
  }

  if (typeof k === "string") {
    const cleaned = k.startsWith("0x") ? k.slice(2) : k;
    return /^[0-9a-fA-F]+$/i.test(cleaned) ? hexToBytes(cleaned) : base64ToBytes(k);
  }

  return k;
}

// ─────────────────────────────────────────────────────────────
// Truncation and formatting helpers
// ─────────────────────────────────────────────────────────────

/**
 * Truncate a string for logging (safe for undefined/null).
 * @param {string|undefined} str
 * @param {number} [len=16]
 * @returns {string}
 */
export function truncate(str, len = 16) {
  if (!str) return "";
  return str.slice(0, len);
}

/**
 * Truncate a hex string for display, showing head…tail.
 * @param {string} hex
 * @param {number} maxChars - Maximum total characters.
 * @returns {string}
 */
export function truncateHex(hex, maxChars) {
  if (!hex || hex.length <= maxChars) return hex || "";
  const head = hex.slice(0, maxChars / 2);
  const tail = hex.slice(-maxChars / 2);
  return `${head}...${tail}`;
}

/**
 * Group a hex string into newline-separated chunks of `groupBytes` bytes.
 * @param {string} hex
 * @param {number} groupBytes - Bytes per group (each byte = 2 hex chars).
 * @returns {string}
 */
export function groupHex(hex, groupBytes) {
  if (!hex) return "";
  const clean = hex.replace(/[^a-fA-F0-9]/g, "");
  const charsPerGroup = Math.max(2, groupBytes * 2);
  const chunks = [];
  for (let i = 0; i < clean.length; i += charsPerGroup) {
    chunks.push(clean.slice(i, i + charsPerGroup));
  }
  return chunks.join("\n");
}

/**
 * Pad or truncate a Uint8Array to exactly the target length.
 * @param {Uint8Array} bytes
 * @param {number} targetLength
 * @returns {Uint8Array}
 */
export function padOrTruncate(bytes, targetLength) {
  if (bytes.length === targetLength) return bytes;
  const result = new Uint8Array(targetLength);
  result.set(bytes.subarray(0, Math.min(bytes.length, targetLength)));
  return result;
}

/**
 * Safely convert a hex string to a Uint8Array of a specific size.
 * Returns zero-filled buffer on failure instead of throwing.
 * @param {string} hex
 * @param {number} size - Target byte length.
 * @returns {Uint8Array}
 */
export function safeHexToBytes(hex, size) {
  if (!hex || typeof hex !== "string") return new Uint8Array(size);
  try {
    return padOrTruncate(hexToBytes(hex), size);
  } catch {
    return new Uint8Array(size);
  }
}

/**
 * Normalize hex input from strings or Uint8Array into a lowercase hex string.
 * Handles 0x prefix stripping and Uint8Array conversion.
 * @param {string|Uint8Array|null|undefined} value
 * @returns {string} Lowercase hex string (no 0x prefix).
 */
export function normalizeHexInput(value) {
  if (!value) return "";
  if (value instanceof Uint8Array) return bytesToHex(value);
  if (typeof value === "string") {
    return value.toLowerCase().replace(/^0x/, "");
  }
  return "";
}
