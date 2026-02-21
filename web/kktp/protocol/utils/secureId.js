/**
 * secureId.js - Centralized VRF-only ID generation for KKTP.
 * Single source of truth: primary = full VRF, secondary = partial VRF.
 * No crypto.randomUUID / Math.random. Throws if both VRF tiers fail.
 */

import { bytesToHex } from "../../core/conversions.js";
import { blake2b } from "https://esm.sh/@noble/hashes@1.3.0/blake2b";

/**
 * Finalize a raw entropy string into a 64-char lowercase hex ID (same as AnchorFactory _finalizeSid).
 * @param {string} rawEntropy - Hex or arbitrary string from VRF
 * @param {string} context - Domain separator (e.g. publicKey, mailboxId)
 * @returns {string} 64-char lowercase hex
 */
function finalizeId(rawEntropy, context) {
  const combined = `${String(rawEntropy).toLowerCase()}-${String(context).toLowerCase()}`;
  return bytesToHex(
    blake2b(new TextEncoder().encode(combined), { dkLen: 32 }),
  ).toLowerCase();
}

/**
 * Generate a secure ID using only VRF randomness (full, then partial). Never uses crypto.randomUUID or Math.random.
 * @param {import('../../adapters/kaspaAdapter.js').KaspaAdapter} adapter - Must expose generateFullRandomness, generatePartialRandomness
 * @param {string} context - Domain separation (e.g. sig publicKey for SID, msg:mailboxId for message IDs)
 * @returns {Promise<string>} 64-char lowercase hex ID
 * @throws {Error} If both full and partial VRF fail
 */
export async function generateSecureId(adapter, context) {
  let raw = null;
  /** @type {Error|null} */
  let lastFullError = null;
  /** @type {Error|null} */
  let lastPartialError = null;

  try {
    raw = await adapter.generateFullRandomness();
    if (raw) return finalizeId(raw, context);
  } catch (err) {
    lastFullError = err instanceof Error ? err : new Error(String(err));
  }

  try {
    raw = await adapter.generatePartialRandomness();
    if (raw) return finalizeId(raw, context);
  } catch (err) {
    lastPartialError = err instanceof Error ? err : new Error(String(err));
  }

  const message = "SecureId: failed to obtain VRF randomness";
  const err = new Error(message, { cause: lastPartialError ?? lastFullError ?? undefined });
  err.details = {
    full: lastFullError ? lastFullError.message : null,
    partial: lastPartialError ? lastPartialError.message : null,
  };
  throw err;
}
