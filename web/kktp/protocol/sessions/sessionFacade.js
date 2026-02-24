// kktp/protocol/sessions/sessionFacade.js
// Session Facade - Slim public API delegating to internal services

import { KKTPProtocol } from "../kktpProtocolFacade.js";
import { KKTPStateMachine } from "./stateMachine.js";
import { canonicalize, prepareForSigning } from "../integrity/canonical.js";
import { Logger, LogModule } from "../../core/logger.js";

// Internal Services
import { generateSecureId } from "../utils/secureId.js";
import {
  KeyDeriver,
  SessionVault,
  HandoverEngine,
  SessionPersistence,
  buildAnchorPayload,
  parseKKTPPayload,
  validateAnchorOrThrow,
} from "./index.js";

const log = Logger.create(LogModule.protocol.sessions.sessionFacade);
const DEFAULT_KKTP_SEND_AMOUNT = "0.5";
const POOL_REFILL_SIZE = 10;
const POOL_REFILL_THRESHOLD = 3;

/**
 * SessionFacade - Clean public API for KKTP session management.
 * Delegates to internal services for modularity and testability.
 *
 * Uses KaspaAdapter as the bridge to the underlying transport, enabling network-agnostic
 * operation and easy swapping of the underlying transport layer.
 */
export class SessionFacade {
  /**
   * @param {import('../../adapters/kaspaAdapter.js').KaspaAdapter} adapter - KaspaAdapter instance
   */
  constructor(adapter) {
    if (!adapter) {
      throw new Error("SessionFacade: adapter instance is required");
    }

    this._adapter = adapter;

    // Initialize internal services with adapter
    this._persistence = new SessionPersistence();
    this._keyDeriver = new KeyDeriver({
      adapter: this._adapter,
      persistence: this._persistence,
    });
    this._vault = new SessionVault({
      adapter: this._adapter,
      persistence: this._persistence,
      keyDeriver: this._keyDeriver,
    });
    this._handover = new HandoverEngine({
      adapter: this._adapter,
      persistence: this._persistence,
      vault: this._vault,
    });

    // Wire up handover callbacks
    this._handover.setCallbacks({
      sendMessage: (mailboxId, plaintext, options) =>
        this.sendMessage(mailboxId, plaintext, options),
      connectToPeer: (discoveryAnchor, options) =>
        this.connectToPeer(discoveryAnchor, options),
    });
    this._handover.setMessageHandler((mailboxId, message) =>
      this._handleIncomingMessage(mailboxId, message),
    );
    this._handover.setAnchorHandler((anchor) =>
      this._handleIncomingAnchor(anchor),
    );

    // Protocol instance for signing/verification helpers (uses adapter via SM)
    const sm = new KKTPStateMachine(this._adapter, true, 0);
    this.kktpProtocol = new KKTPProtocol(sm);
  }

  /**
   * Get the adapter for advanced use cases or testing.
   * @returns {KaspaAdapter}
   */
  get adapter() {
    return this._adapter;
  }

  // ─────────────────────────────────────────────────────────────
  // KKTP Protocol Helpers
  // ─────────────────────────────────────────────────────────────

  async signAnchor(anchor) {
    if (!this._adapter.isWalletInitialized) {
      throw new Error("KKTP: Wallet must be initialized.");
    }
    const { sig } = await this._adapter.generateIdentityKeys(0);
    return await this.kktpProtocol.signAnchor(anchor, sig.privateKey);
  }

  prepareForVerification(anchor) {
    return this.kktpProtocol.prepareForVerification(anchor);
  }

  canonicalize(obj) {
    return this.kktpProtocol.canonicalize(obj);
  }

  toPlainJson(value) {
    return this.kktpProtocol.toPlainJson(value);
  }

  strictParseJson(value) {
    return KKTPProtocol.strictParseJson(value);
  }

  // ─────────────────────────────────────────────────────────────
  // Persistence Configuration
  // ─────────────────────────────────────────────────────────────

  configureResumePersistence(options) {
    return this._vault.configureResumePersistence(options);
  }

  forcePersistAllSessions() {
    this._vault.forcePersistAllSessions();
  }

  /**
   * Register a LobbyManager for including lobby state in session persistence.
   * Called automatically by LobbyFacade when created.
   * @param {Object} lobbyManager - LobbyManager instance
   */
  setLobbyManager(lobbyManager) {
    this._vault.setLobbyManager(lobbyManager);
  }

  // ─────────────────────────────────────────────────────────────
  // Session Lifecycle
  // ─────────────────────────────────────────────────────────────

  async broadcastDiscovery(meta, options = {}) {
    const { amount = DEFAULT_KKTP_SEND_AMOUNT, toAddress, peerPubSig } = options;

    // Create context for discovery
    const ctx = this._vault.createContext(true);

    // If we know the target peer, prepare their branch
    if (peerPubSig) {
      const branch = await this._keyDeriver.prepareKeyBranch(peerPubSig, true);
      ctx.keyIndex = branch.keyIndex;
      ctx.baseIndex = branch.baseIndex;
      ctx.sm.keyIndex = branch.keyIndex;
      ctx.sm.kktp.prederivedKeys = branch.prederivedKeys;
    }

    let discovery;
    try {
      const out = await ctx.protocol.createDiscoveryAnchor(meta);
      discovery = out.discovery;
    } catch (err) {
      const details = err?.details;
      const fullMsg = details?.full ?? err?.cause?.message;
      const partialMsg = details?.partial;
      log.warn("KKTP: discovery anchor creation failed (VRF)", {
        message: err?.message,
        full: fullMsg ?? "(none)",
        partial: partialMsg ?? "(none)",
      });
      throw err;
    }

    this._vault.setPendingDiscovery(discovery.sid, {
      ...ctx,
      discovery,
      createdAt: Date.now(),
    });

    log.info(
      `KKTP: pending discovery sid=${discovery.sid?.slice(0, 8)}... pending=${this._vault.pendingDiscoveries.size}`,
    );

    const gameIdTagHex = options.gameIdTagHex;
    if (!gameIdTagHex || typeof gameIdTagHex !== "string" || gameIdTagHex.replace(/^0x/, "").toLowerCase().replace(/[^0-9a-f]/g, "").length !== 8) {
      throw new Error("broadcastDiscovery: options.gameIdTagHex is required (8 hex characters)");
    }
    const payload = buildAnchorPayload(discovery, gameIdTagHex);
    const address = toAddress ?? (await this._adapter.getAddress());

    const fromAddress = await this._adapter.getAddressWithLargestUtxo();
    const privateKeys = await this._adapter.getPrivateKeys({
      keyCount: 10,
      changeKeyCount: 10,
    });

    await this._adapter.manualSend({
      fromAddress,
      toAddress: address,
      amount,
      payload,
      privateKeys,
    });

    return { discovery, payload };
  }

  async connectToPeer(discoveryAnchor, options = {}) {
    const { amount = DEFAULT_KKTP_SEND_AMOUNT, toAddress, gameIdTagHex } = options;

    if (!gameIdTagHex || typeof gameIdTagHex !== "string" || gameIdTagHex.replace(/^0x/, "").toLowerCase().replace(/[^0-9a-f]/g, "").length !== 8) {
      throw new Error("connectToPeer: options.gameIdTagHex is required (8 hex characters)");
    }

    // Prepare branch for this specific peer (responder role)
    const peerPubSig = discoveryAnchor.pub_sig;
    const branch = await this._keyDeriver.prepareKeyBranch(peerPubSig, false);

    const ctx = this._vault.createContext(false, branch.keyIndex);
    ctx.baseIndex = branch.baseIndex;
    ctx.sm.kktp.prederivedKeys = branch.prederivedKeys;

    log.info(
      `KKTP: connectToPeer peer=${peerPubSig.slice(0, 8)}... base=${branch.baseIndex} keyIndex=${branch.keyIndex}`,
    );

    const { response } =
      await ctx.protocol.createResponseAnchor(discoveryAnchor);

    const mailboxId = ctx.protocol.sm.kktp.mailboxId;
    this._vault.setSession(mailboxId, {
      ...ctx,
      discovery: discoveryAnchor,
      response,
      gameIdTagHex,
      messages: [],
      pendingMessageIds: [],
      messageIdCounter: 0,
      peerPubSig: discoveryAnchor.pub_sig,
      isInitiator: false,
      createdAt: Date.now(),
    });
    this._refillIdPool(mailboxId);

    const payload = buildAnchorPayload(response, gameIdTagHex);
    const address = toAddress ?? (await this._adapter.getAddress());

    const fromAddress = await this._adapter.getAddressWithLargestUtxo();
    const privateKeys = await this._adapter.getPrivateKeys({
      keyCount: 10,
      changeKeyCount: 10,
    });

    await this._adapter.manualSend({
      fromAddress,
      toAddress: address,
      amount,
      payload,
      privateKeys,
    });

    // CRITICAL: Subscribe to DM mailbox IMMEDIATELY after session is created
    // This ensures we can receive responses from the initiator without race conditions
    const dmPrefix = `KKTP:${mailboxId}:`;
    this._adapter.addPrefix(dmPrefix);
    log.info(
      `KKTP: Subscribed to DM mailbox (responder) prefix=${dmPrefix.slice(0, 32)}...`,
    );

    return { response, mailboxId, payload };
  }

  async sendMessage(mailboxId, plaintext, options = {}) {
    const { amount = DEFAULT_KKTP_SEND_AMOUNT, toAddress } = options;

    const session = this._vault.getSession(mailboxId);
    if (!session) {
      throw new Error(`KKTP: No session found for mailboxId ${mailboxId}`);
    }

    const canonicalMessage = session.protocol.createMessageAnchor(plaintext);
    const payload = `KKTP:${mailboxId}:${canonicalMessage}`;

    const address = toAddress ?? (await this._adapter.getAddress());
    const fromAddress = await this._adapter.getAddressWithLargestUtxo();
    const privateKeys = await this._adapter.getPrivateKeys({
      keyCount: 10,
      changeKeyCount: 10,
    });

    await this._adapter.manualSend({
      fromAddress,
      toAddress: address,
      amount,
      payload,
      privateKeys
    });

    session.messages = session.messages || [];
    const id = await this._nextMessageId(mailboxId);
    session.messages.push({
      id,
      direction: session.sm.isInitiator ? "AtoB" : "BtoA",
      plaintext,
      timestamp: Date.now(),
      status: "pending",
      isOutbound: true,
    });

    this._vault.schedulePersist(mailboxId);

    return { payload };
  }

  // ─────────────────────────────────────────────────────────────
  // Incoming Payload Processing
  // ─────────────────────────────────────────────────────────────

  async processIncomingPayload(rawPayload) {
    const parsed = parseKKTPPayload(rawPayload);
    if (!parsed) {
      if (rawPayload?.startsWith("KKTP:") && !rawPayload.startsWith("KKTP:ANCHOR:")) {
        log.debug("SessionFacade: KKTP payload parse failed (invalid or non-anchor)", {
          prefix: rawPayload.slice(0, 40),
        });
      }
      return null;
    }

    if (parsed.type === "anchor") {
      return await this._handleIncomingAnchor(parsed.anchor);
    }

    if (parsed.type === "message") {
      return this._handleIncomingMessage(parsed.mailboxId, parsed.message);
    }

    return null;
  }

  // ─────────────────────────────────────────────────────────────
  // Session Query & Management
  // ─────────────────────────────────────────────────────────────

  getSessions() {
    return this._vault.getSessions();
  }

  getSession(mailboxId) {
    return this._vault.getSession(mailboxId);
  }

  closeSession(mailboxId) {
    return this._vault.closeSession(mailboxId);
  }

  exportSessions(options) {
    return this._vault.exportSessions(options);
  }

  async restoreSessions(snapshot, options) {
    return await this._vault.restoreSessions(snapshot, options);
  }

  pruneExpiredSessions(nowMs) {
    return this._vault.pruneExpiredSessions(nowMs);
  }

  isSessionExpired(mailboxId, nowMs) {
    return this._vault.isSessionExpired(mailboxId, nowMs);
  }

  // ─────────────────────────────────────────────────────────────
  // Sovereign Resume
  // ─────────────────────────────────────────────────────────────

  async resumeSession(options) {
    return await this._handover.resumeSession(options);
  }

  // ─────────────────────────────────────────────────────────────
  // Message ID pool (VRF-only; sync-safe for _handleIncomingMessage)
  // ─────────────────────────────────────────────────────────────

  /**
   * Refill the session's pendingMessageIds pool. Re-entrancy guard prevents concurrent refills.
   * @param {string} mailboxId
   */
  _refillIdPool(mailboxId) {
    const session = this._vault.getSession(mailboxId);
    if (!session) return;
    if (session._isRefilling) return;

    session._isRefilling = true;

    (async () => {
      try {
        for (let i = 0; i < POOL_REFILL_SIZE; i++) {
          const s = this._vault.getSession(mailboxId);
          if (!s) break;
          const context = `msg:${mailboxId}:${s.messageIdCounter}`;
          s.messageIdCounter += 1;
          const id = await generateSecureId(this._adapter, context);
          s.pendingMessageIds = s.pendingMessageIds || [];
          s.pendingMessageIds.push(id);
        }
      } catch (err) {
        log.warn("KKTP: ID pool refill failed", { mailboxId: mailboxId?.slice(0, 8), error: err?.message });
      } finally {
        const s = this._vault.getSession(mailboxId);
        if (s) s._isRefilling = false;
        this._vault.schedulePersist(mailboxId);
      }
    })();
  }

  /**
   * Get one message ID for outbound use (async). Uses pool or generates on demand.
   * @param {string} mailboxId
   * @returns {Promise<string>}
   */
  async _nextMessageId(mailboxId) {
    const session = this._vault.getSession(mailboxId);
    if (!session) throw new Error(`KKTP: No session for mailboxId ${mailboxId}`);

    session.pendingMessageIds = session.pendingMessageIds || [];
    if (session.messageIdCounter == null) session.messageIdCounter = 0;

    if (session.pendingMessageIds.length > 0) {
      const id = session.pendingMessageIds.shift();
      if (session.pendingMessageIds.length < POOL_REFILL_THRESHOLD) {
        this._refillIdPool(mailboxId);
      }
      return id;
    }

    const context = `msg:${mailboxId}:out:${session.messageIdCounter}`;
    session.messageIdCounter += 1;
    const id = await generateSecureId(this._adapter, context);
    this._refillIdPool(mailboxId);
    return id;
  }

  // ─────────────────────────────────────────────────────────────
  // Internal Helpers
  // ─────────────────────────────────────────────────────────────

  async _verifyAnchorSignature(anchor) {
    const isResponse = anchor.type === "response";
    const sigField = isResponse ? "sig_resp" : "sig";
    const pubKeyField = isResponse ? "pub_sig_resp" : "pub_sig";

    const signature = anchor[sigField];
    const pubKey = anchor[pubKeyField];

    if (!signature || !pubKey) return false;

    const body = canonicalize(
      prepareForSigning(anchor, {
        omitKeys: [sigField],
        excludeMeta: anchor.type === "discovery",
      }),
    );

    return await this._adapter.verifyMessage(pubKey, body, signature);
  }

  async _handleIncomingAnchor(anchor) {
    validateAnchorOrThrow(anchor);

    const isValidSig = await this._verifyAnchorSignature(anchor);
    if (!isValidSig) {
      throw new Error("Invalid anchor signature");
    }

    if (anchor.type === "discovery") {
      log.info(`KKTP: discovery anchor sid=${anchor.sid?.slice(0, 8)}...`);
      return { type: "discovery", anchor };
    }

    if (anchor.type === "response") {
      const responderPubSig = anchor.pub_sig_resp;

      log.info(`KKTP: response anchor sid=${anchor.sid?.slice(0, 8)}...`);
      log.info(
        `KKTP: pending discoveries=${this._vault.pendingDiscoveries.size}`,
      );

      const pending = this._vault.getPendingDiscovery(anchor.sid);
      if (!pending || anchor.initiator_pub_sig !== pending.discovery.pub_sig) {
        // No matching pending discovery - buffer as orphan
        this._vault.setOrphanResponse(anchor.sid, anchor);
        log.info(
          `KKTP: buffered response for sid ${anchor.sid.slice(0, 8)}...`,
        );
        return { type: "response_orphan", anchor };
      }

      // Check if this is a lobby discovery (supports multiple responders)
      const isLobbyDiscovery = pending.discovery?.meta?.lobby === true;

      // Check if we already have a session with this specific responder
      const existingWithPeer =
        this._vault.findSessionByPeerPubSig(responderPubSig);
      if (existingWithPeer) {
        log.info(
          `KKTP: session already exists with peer ${responderPubSig?.slice(0, 8)}...`,
        );
        return {
          type: "response_duplicate",
          mailboxId: existingWithPeer.mailboxId,
        };
      }

      // For lobby mode: create a fresh context for EACH responder but COPY the original
      // DH private key from the pending discovery. The host's discovery anchor was created
      // with specific DH keys, and ALL responders must handshake using those same keys.
      // For 1:1 mode: reuse the pending context directly (original behavior)
      let ctx;
      if (isLobbyDiscovery) {
        // Extract the original crypto material from when discovery was created
        const originalDhPriv = pending.sm?.kktp?.myDhPriv;
        const originalPrivSig = pending.sm?.kktp?.myPrivSig;
        const originalPrederivedKeys = pending.sm?.kktp?.prederivedKeys;

        if (!originalDhPriv) {
          log.error(
            "KKTP: Missing DH private key in pending lobby context",
            {
              sid: anchor.sid?.slice(0, 8),
              hasSm: !!pending.sm,
              hasKktp: !!pending.sm?.kktp,
            },
          );
          return { type: "error", reason: "Missing DH private key for lobby" };
        }

        // Create a FRESH state machine context (so each responder gets independent state)
        // but use the SAME keyIndex as the original discovery
        ctx = this._vault.createContext(true, pending.keyIndex);

        // CRITICAL: Copy the original crypto material - don't generate new keys!
        // The discovery anchor was signed with these keys, responders expect them
        ctx.sm.kktp.myDhPriv = originalDhPriv;
        ctx.sm.kktp.myPrivSig = originalPrivSig;
        ctx.sm.kktp.prederivedKeys = originalPrederivedKeys;
        ctx.sm.kktp.discoveryAnchor = pending.discovery;

        log.info(
          `KKTP: lobby mode - cloned context for peer ${responderPubSig?.slice(0, 8)}...`,
          { keyIndex: pending.keyIndex, hasOriginalDhPriv: !!originalDhPriv },
        );
      } else {
        // Standard 1:1 mode - use the pending context directly
        ctx = pending;
        if (!ctx.sm.kktp.discoveryAnchor) {
          ctx.sm.kktp.discoveryAnchor = pending.discovery;
        }
      }

      // Complete the handshake - calls sm.connect() which uses myDhPriv
      await ctx.sm.connect(pending.discovery, anchor);

      const mailboxId = ctx.sm.kktp.mailboxId;
      this._vault.setSession(mailboxId, {
        ...ctx,
        discovery: pending.discovery,
        response: anchor,
        gameIdTagHex: pending.gameIdTagHex ?? null,
        messages: [],
        pendingMessageIds: [],
        messageIdCounter: 0,
        peerPubSig: responderPubSig,
        isInitiator: true,
        createdAt: Date.now(),
      });
      this._refillIdPool(mailboxId);

      // For 1:1 sessions, remove the pending discovery (only one response expected)
      // For lobbies, keep it active so more peers can join
      if (!isLobbyDiscovery) {
        this._vault.deletePendingDiscovery(anchor.sid);
      }

      // CRITICAL: Subscribe to DM mailbox IMMEDIATELY after session is created
      // This ensures we can receive DM messages from the responder in the same block
      // without race conditions (e.g., lobby join requests)
      const dmPrefix = `KKTP:${mailboxId}:`;
      this._adapter.addPrefix(dmPrefix);
      log.info(
        `KKTP: Subscribed to DM mailbox (initiator) prefix=${dmPrefix.slice(0, 32)}...`,
      );

      log.info(
        `KKTP: session established mailbox=${mailboxId?.slice(0, 8)}...`,
        { isLobby: isLobbyDiscovery, peer: responderPubSig?.slice(0, 8) },
      );
      return { type: "session_established", mailboxId, response: anchor };
    }

    if (anchor.type === "session_end") {
      const sessions = this._vault.sessions;
      const sessionEntry = Array.from(sessions.entries()).find(
        ([, s]) => s?.discovery?.sid === anchor.sid,
      );

      if (sessionEntry) {
        const [mailboxId, session] = sessionEntry;
        session.sm.terminate();
        this._vault.deleteSession(mailboxId);
        return {
          type: "session_end",
          mailboxId,
          reason: anchor.reason,
          sid: anchor.sid,
          pub_sig: anchor.pub_sig,
        };
      }

      return {
        type: "session_end",
        mailboxId: null,
        reason: anchor.reason,
        sid: anchor.sid,
        pub_sig: anchor.pub_sig,
      };
    }

    return null;
  }

  _handleIncomingMessage(mailboxId, msgObject) {
    const session = this._vault.getSession(mailboxId);
    if (!session) {
      log.info("SessionFacade: DM ignored (no session for mailbox)", {
        mailboxId: mailboxId?.slice(0, 16),
      });
      return { type: "message_ignored", mailboxId };
    }

    if (!Array.isArray(session.pendingMessageIds)) session.pendingMessageIds = [];
    if (session._messageNonceCounter == null) session._messageNonceCounter = 0;

    const plaintexts = session.sm.receiveMessage(msgObject);
    if (plaintexts && plaintexts.length > 0) {
      session.messages = session.messages || [];

      for (const plaintext of plaintexts) {
        // If this is our own outbound message confirming, upgrade the pending entry
        const pendingIndex = session.messages.findIndex(
          (m) =>
            m.isOutbound === true &&
            m.status === "pending" &&
            m.plaintext === plaintext &&
            m.direction === msgObject.direction,
        );

        if (pendingIndex >= 0) {
          const pending = session.messages[pendingIndex];
          session.messages[pendingIndex] = {
            ...pending,
            status: "confirmed",
            timestamp: pending.timestamp || Date.now(),
          };
          continue;
        }

        // New inbound message: id from pool or deferred patch (sync-safe)
        if (session.pendingMessageIds.length > 0) {
          const id = session.pendingMessageIds.shift();
          if (session.pendingMessageIds.length < POOL_REFILL_THRESHOLD) {
            this._refillIdPool(mailboxId);
          }
          session.messages.push({
            id,
            direction: msgObject.direction,
            plaintext,
            timestamp: Date.now(),
            status: "confirmed",
            isOutbound: false,
          });
        } else {
          log.warn("KKTP: message ID pool empty for mailbox", { mailboxId: mailboxId?.slice(0, 8) });
          const pendingNonce = session._messageNonceCounter++;
          session.messages.push({
            id: null,
            isPending: true,
            pendingNonce,
            direction: msgObject.direction,
            plaintext,
            timestamp: Date.now(),
            status: "confirmed",
            isOutbound: false,
          });
          this._patchPendingMessageId(mailboxId, pendingNonce);
        }
      }

      this._vault.schedulePersist(mailboxId);
    }

    const isLobbyJoinResponse = (plaintexts || []).some(
      (p) => typeof p === "string" && p.includes("lobby_join_response")
    );
    if (isLobbyJoinResponse) {
      log.info("SessionFacade: DM delivered (lobby_join_response)", {
        mailboxId: mailboxId?.slice(0, 16),
        messageCount: (plaintexts || []).length,
      });
    }
    return { type: "messages", mailboxId, messages: plaintexts || [] };
  }

  /**
   * Fire-and-forget: generate VRF id and patch the message with matching pendingNonce. Try/catch to avoid unhandled rejection.
   * @param {string} mailboxId
   * @param {number} pendingNonce
   */
  _patchPendingMessageId(mailboxId, pendingNonce) {
    (async () => {
      try {
        const id = await generateSecureId(this._adapter, `msg:${mailboxId}:in`);
        const session = this._vault.getSession(mailboxId);
        if (!session?.messages) return;
        const msg = session.messages.find(
          (m) => m.isPending === true && m.pendingNonce === pendingNonce,
        );
        if (!msg) return;
        msg.id = id;
        delete msg.isPending;
        delete msg.pendingNonce;
        this._vault.schedulePersist(mailboxId);
      } catch (err) {
        log.warn("KKTP: patch pending message id failed", { mailboxId: mailboxId?.slice(0, 8), error: err?.message });
      }
    })();
  }

  // ─────────────────────────────────────────────────────────────
  // Expose Internal Services (for advanced use cases)
  // ─────────────────────────────────────────────────────────────

  get keyDeriver() {
    return this._keyDeriver;
  }

  get vault() {
    return this._vault;
  }

  get persistence() {
    return this._persistence;
  }

  get handover() {
    return this._handover;
  }
}
