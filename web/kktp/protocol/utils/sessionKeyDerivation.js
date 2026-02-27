/**
 * sessionKeyDerivation.js - Shared HKDF-based session key derivation
 * Used by handshake (lobby K_session) and voice (voice session key).
 */

import { blake2b } from "https://esm.sh/@noble/hashes@1.3.0/blake2b";
import { hkdf } from "https://esm.sh/@noble/hashes@1.3.0/hkdf";

/**
 * Derive a session key from shared secret using HKDF-Blake2b.
 * K = HKDF-Expand(HKDF-Extract(salt, IKM), info, length)
 *
 * @param {Uint8Array} saltBytes - Salt (e.g. sid for lobby, voice salt for voice)
 * @param {Uint8Array} sharedSecretBytes - IKM (e.g. DH shared secret)
 * @param {Uint8Array} infoBytes - Info (e.g. pub_sig_A||pub_sig_B for lobby, voice-specific for voice)
 * @param {number} [length=32] - Output key length in bytes
 * @returns {Uint8Array} Derived key (length bytes)
 */
export function deriveSessionKey(saltBytes, sharedSecretBytes, infoBytes, length = 32) {
  const key = hkdf(blake2b, saltBytes, sharedSecretBytes, infoBytes, length);
  if (!(key instanceof Uint8Array) || key.length !== length) {
    throw new Error(
      `deriveSessionKey: expected ${length}-byte Uint8Array, got ${typeof key} of length ${key?.length}`
    );
  }
  return key;
}
