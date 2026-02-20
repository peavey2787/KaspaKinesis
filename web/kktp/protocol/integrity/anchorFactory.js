import { bytesToHex, hexToBytes } from "../utils/conversions.js";
import { constructAAD } from "./aad.js";
import { xchacha20poly1305 } from "https://esm.sh/v135/@noble/ciphers/chacha";
import { blake2b } from "https://esm.sh/@noble/hashes@1.3.0/blake2b";

/**
 * Computes VRF input hash per §6.1: H(pub_sig || pub_dh || sid)
 * Hardened VRF Input Hash with Domain Separation.
 * Prevents "Length Extension" and "Canonicalization" attacks.
 * @param {...string} hexStrings - Hex-encoded key components
 * @returns {string} Hex-encoded 32-byte Blake2b hash
 */
function computeVrfInputHash(...hexStrings) {
  const blake = blake2b.create({ dkLen: 32 });
  // Add a Domain Separator to distinguish VRF inputs from other engine hashes
  blake.update(new TextEncoder().encode("KKTP-VRF-V1")); 

  for (const hex of hexStrings) {
    const bytes = hexToBytes(hex.toLowerCase());
    // Length-prefixing each component: [4-byte length][data]
    const lenBuf = new ArrayBuffer(4);
    new DataView(lenBuf).setUint32(0, bytes.length, true);
    blake.update(new Uint8Array(lenBuf));
    blake.update(bytes);
  }

  return bytesToHex(blake.digest());
}

/**
 * AnchorFactory - Creates KKTP protocol anchors (Discovery, Response, Message, SessionEnd)
 *
 * Requires a KaspaAdapter instance for VRF/randomness operations.
 */
export class AnchorFactory {
  /**
   * @param {import('../../adapters/kaspaAdapter.js').KaspaAdapter} adapter - Network adapter for crypto operations
   */
  constructor(adapter) {
    if (!adapter) {
      throw new Error("AnchorFactory: adapter is required");
    }
    this._adapter = adapter;
  }

  /**
   * Section 6.1: Discovery Anchor
   * Per §6.1: VRF is optional
   */
  async createDiscovery({ meta, sig, dh }) {
    let sid = null;

    // 1. Primary: Full VRF Randomness
    try {
      const vrfHex = await this._adapter.generateFullRandomness();
      if (vrfHex) sid = this._finalizeSid(vrfHex, sig.publicKey);
    } catch {
      /* move to next tier */
    }

    // 2. Secondary: Partial VRF
    if (!sid) {
      try {
        const vrfHex = await this._adapter.generatePartialRandomness();
        if (vrfHex) sid = this._finalizeSid(vrfHex, sig.publicKey);
      } catch {
        /* move to next tier */
      }
    }

    // 3. Fallback: Network Hash + Identity
    if (!sid) {
      try {
        const latestBlock = await this._adapter.getLatestBlock();
        sid = this._finalizeSid(latestBlock.hash, sig.publicKey);
      } catch (e) {
        // Emergency: Timestamp + Random + Identity
        const emergencySalt = `${Date.now()}-${Math.random()}`;
        sid = this._finalizeSid(emergencySalt, sig.publicKey);
      }
    }

    // 1. Build the base object with null VRF placeholders
    // Normalize meta and preserve lobby fields if present
    const normalizedMeta = {
      game: meta.game || "Unknown",
      version: meta.version || "1.0.0",
      expected_uptime_seconds:
        meta.expected_uptime_seconds || meta.upTime || 3600,
    };

    // Preserve lobby fields (lobby, lobby_name, max_members) for group sessions
    if (meta.lobby) {
      normalizedMeta.lobby = true;
      normalizedMeta.lobby_name = meta.lobby_name || "Unnamed Lobby";
      normalizedMeta.max_members = meta.max_members || 16;
    }

    const anchor = {
      type: "discovery",
      version: 1,
      sid: sid,
      pub_sig: sig.publicKey,
      pub_dh: dh.publicKey,
      vrf_value: null,
      vrf_proof: null,
      meta: normalizedMeta,
      sig: null, // Set by kktpProtocol.signAnchor()
    };

    // 2. Optionally compute VRF binding
    const vrfInputHash = computeVrfInputHash(sig.publicKey, dh.publicKey, sid);
    try {
      const vrfData = await this._adapter.prove({ seedInput: vrfInputHash });
      anchor.vrf_value = vrfData.finalOutput;
      anchor.vrf_proof = bytesToHex(
        new TextEncoder().encode(JSON.stringify(vrfData.proof)),
      );
    } catch {
      // VRF is optional per §6.1 - proceed without it
      anchor.vrf_value = null;
      anchor.vrf_proof = null;
    }

    // NOTE: sig is set by kktpProtocol.signAnchor() which uses
    // prepareForSigning with proper excludeMeta and omitKeys handling
    return anchor;
  }

  /**
   * Section 6.2: Response Anchor
   * Per §5.3: Response anchors do NOT include meta
   * Per §5.3: Response MUST echo initiator's keys for cryptographic binding
   */
  async createResponse(discovery, { sig, dh }) {
    const response = {
      type: "response",
      version: 1,
      sid: discovery.sid,
      initiator_pub_sig: discovery.pub_sig,
      initiator_pub_dh: discovery.pub_dh,
      pub_sig_resp: sig.publicKey,
      pub_dh_resp: dh.publicKey,
      vrf_value: null,
      vrf_proof: null,
      sig_resp: null, // Set by kktpProtocol.signAnchor()
    };

    const vrfInputHash = computeVrfInputHash(
      discovery.pub_sig,
      discovery.pub_dh,
      sig.publicKey,
      dh.publicKey,
      discovery.sid,
    );

    try {
      const vrfData = await this._adapter.prove({ seedInput: vrfInputHash });
      response.vrf_value = vrfData.finalOutput;
      response.vrf_proof = bytesToHex(
        new TextEncoder().encode(JSON.stringify(vrfData.proof)),
      );
    } catch {
      response.vrf_value = null;
      response.vrf_proof = null;
    }

    // NOTE: sig_resp is set by kktpProtocol.signAnchor() which uses
    // prepareForSigning with proper excludeMeta and omitKeys handling
    return response;
  }

  /**
   * Section 6.5: Message Object
   * Per §5.4: Message anchors MUST include sid
   */
  async createMessage(sid, mailboxId, direction, seq, plaintext, sessionKey) {
    // SECURITY TWEAK: Never use a raw session key for every message.
    // Derive a unique message-key from the sessionKey + seq + direction.
    const messageInfo = new TextEncoder().encode(`msg-${direction}-${seq}`);
    const messageKey = await this._deriveMessageKey(sessionKey, messageInfo);

    const nonce = window.crypto.getRandomValues(new Uint8Array(24));
    const aad = constructAAD(mailboxId, direction, seq);

    // xchacha20poly1305 is the 2026 standard for high-speed P2P encryption
    const chacha = xchacha20poly1305(messageKey, nonce, aad);
    const ciphertext = chacha.encrypt(new TextEncoder().encode(plaintext));

    return {
      type: "msg",
      version: 1,
      sid: sid.toLowerCase(),
      mailbox_id: mailboxId,
      direction: direction,
      seq: Number(seq),
      nonce: bytesToHex(nonce),
      ciphertext: bytesToHex(ciphertext),
    };
  }

  /**
   * Section 5.5 / 7.7: Session End Anchor
   * Uses the session's existing pub_sig (not new keys)
   */
  async createSessionEndAnchor(
    sid,
    pubSig,
    reason = "Session terminated by user",
  ) {
    const anchor = {
      type: "session_end",
      version: 1,
      sid: sid,
      pub_sig: pubSig,
      reason: reason,
    };
    return anchor;
  }

  /**
   * Internal helper to ensure every SID is uniquely bound to the player's identity
   * and formatted correctly for the Kaspa Kinesis protocol.
   */
  _finalizeSid(rawEntropy, publicKey) {
    const combined = `${rawEntropy.toLowerCase()}-${publicKey.toLowerCase()}`;
    return bytesToHex(
      blake2b(new TextEncoder().encode(combined), { dkLen: 32 }),
    ).toLowerCase();
  }

  /**
   * Internal helper to derive a unique message key from the session key, sequence number, and direction.
   * This ensures that each message has a distinct encryption key, enhancing security.
   */
  async _deriveMessageKey(baseKey, info) {
    // Simplified HKDF-style derivation for the engine
    const source = new Uint8Array([...baseKey, ...info]);
    return blake2b(source, { dkLen: 32 });
  }
}
