/**
 * LobbyUtxo - UTXO management and send utilities
 *
 * Handles UTXO refresh waiting and message sending with retry logic.
 * Critical for preventing "Insufficient funds" errors from race conditions.
 * Uses smart wait logic: short wait when multiple UTXOs available, full wait
 * only when we need change to appear (Kaspa ~10 bps, 1–2s max).
 *
 * @module kktp/lobby/parts/lobbyUtxo
 */

import { truncate } from "./lobbyUtils.js";
import { Logger, LogModule } from "../../core/logger.js";
import { increment } from "../../core/metrics.js";

const log = Logger.create(LogModule.lobby.parts.lobbyUtxo);

/** Min amount (sompi) for a spendable UTXO (1 KAS + buffer for fee) */
const MIN_SPENDABLE_SOMPI = 101000000n;

/** Kaspa ~10 blocks/sec; max wait 1–2s for change to appear */
const DEFAULT_MAX_WAIT_MS = 2000;
const SHORT_WAIT_MS = 300;
const POLL_INTERVAL_MS = 300;

/**
 * Extract amount from a UTXO entry (handles various formats)
 * @param {Object} entry
 * @returns {bigint}
 */
function entryAmount(entry) {
  if (!entry) return 0n;
  const raw =
    entry?.amount ??
    entry?.entry?.amount ??
    entry?.utxoEntry?.amount ??
    entry?.entry?.utxoEntry?.amount;
  if (raw == null) return 0n;
  try {
    return typeof raw === "bigint" ? raw : BigInt(raw);
  } catch {
    return 0n;
  }
}

/**
 * Get spendable UTXO count for the wallet (best-effort)
 * @param {import("./lobbyContext.js").LobbyContext} ctx
 * @returns {Promise<number>}
 */
async function getSpendableUtxoCount(ctx) {
  if (!ctx.adapter?.getUtxos || !ctx.adapter?.getAddress) return 0;
  try {
    const addr = await ctx.adapter.getAddress();
    if (!addr) return 0;
    const entries = await ctx.adapter.getUtxos(addr, {
      useCache: false,
      excludeSpent: true,
    });
    const list = Array.isArray(entries) ? entries : entries?.entries ?? [];
    return list.filter((e) => entryAmount(e) >= MIN_SPENDABLE_SOMPI).length;
  } catch (err) {
    log.debug("KKTP Lobby: getSpendableUtxoCount failed", err?.message);
    return 0;
  }
}

/**
 * Wait for wallet UTXO refresh after a transaction.
 * Smarter logic: if we have 2+ spendable UTXOs, do a short wait only.
 * If waitForUtxos (after successful send), we may need change; otherwise minimal wait.
 * Kaspa ~10 blocks/sec, so 1–2s max wait for change.
 *
 * @param {import("./lobbyContext.js").LobbyContext} ctx
 * @param {Object} [options]
 * @param {boolean} [options.waitForUtxos=true] - True when we just sent and need change to appear
 * @param {number} [options.delayMs=300] - Initial delay
 * @param {number} [options.maxWaitMs=2000] - Maximum total wait time
 */
export async function waitForUtxoRefresh(ctx, options = {}) {
  const {
    waitForUtxos = true,
    delayMs = 300,
    maxWaitMs = DEFAULT_MAX_WAIT_MS,
  } = typeof options === "number" ? { delayMs: options, maxWaitMs: 3000 } : options;

  if (!ctx.adapter || typeof ctx.adapter.getBalance !== "function") {
    log.warn("KKTP Lobby: No adapter.getBalance available for UTXO refresh");
    return;
  }

  // Early exit: we have 2+ spendable UTXOs; short wait for indexer coalescing
  const spendableCount = await getSpendableUtxoCount(ctx);
  if (spendableCount >= 2) {
    log.debug("KKTP Lobby: UTXO refresh short path", {
      spendableCount,
      waitMs: SHORT_WAIT_MS,
    });
    await new Promise((r) => setTimeout(r, SHORT_WAIT_MS));
    return;
  }

  // If not waiting for change, brief delay and return
  if (!waitForUtxos) {
    await new Promise((r) => setTimeout(r, SHORT_WAIT_MS));
    return;
  }

  log.info("KKTP Lobby: Waiting for UTXO refresh...", {
    spendableCount,
    maxWaitMs,
  });
  const startTime = Date.now();

  await new Promise((resolve) => setTimeout(resolve, delayMs));

  const maxAttempts = Math.max(1, Math.ceil((maxWaitMs - delayMs) / POLL_INTERVAL_MS));

  for (let attempts = 0; attempts < maxAttempts && Date.now() - startTime < maxWaitMs; attempts++) {
    try {
      const balance = await ctx.adapter.getBalance();
      if (balance && balance > 0n) {
        log.info("KKTP Lobby: UTXO refresh complete", {
          balance: balance.toString(),
          waitedMs: Date.now() - startTime,
        });
        return;
      }
    } catch (err) {
      log.debug("KKTP Lobby: Balance check during UTXO wait", err.message);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }

  log.warn("KKTP Lobby: UTXO refresh timeout, proceeding anyway", {
    waitedMs: Date.now() - startTime,
  });
}

/**
 * Check if an error is UTXO-related
 * @param {Error} err
 * @returns {boolean}
 */
export function isUtxoError(err) {
  const message = err?.message || "";
  return (
    message.includes("Insufficient funds") ||
    message.includes("UTXO") ||
    message.includes("no spendable")
  );
}

/**
 * Check if error indicates "already spent" (needs full UTXO refresh)
 * @param {Error} err
 * @returns {boolean}
 */
function isAlreadySpentError(err) {
  const m = (err?.message || "").toLowerCase();
  return m.includes("already spent") || /utxo.*spent|spent.*utxo/.test(m);
}

/**
 * Check if error indicates only UTXO equals send amount (0.5 KAS; need change to appear)
 * @param {Error} err
 * @returns {boolean}
 */
function isOnlyUtxoEqualsSendError(err) {
  const message = err?.message || "";
  return (
    message.includes("only UTXO equals send amount") ||
    message.includes("wait for change to appear")
  );
}

/**
 * Send a message with retry logic for transient failures.
 * Differentiates UTXO error types: full refresh for "already spent", short delay otherwise.
 * When all retries are exhausted and the last error is "only UTXO equals send amount",
 * calls options.onUtxoStuck?.(reason) so the app can show a "Fix Wallet" button (e.g. calling prepareUtxoPool()).
 *
 * @param {import("./lobbyContext.js").LobbyContext} ctx
 * @param {string} mailboxId - Target mailbox
 * @param {string} message - Message to send
 * @param {number} [maxRetries=3] - Maximum retry attempts
 * @param {{ onUtxoStuck?: (reason: string) => void }} [options] - Optional callback when stuck (e.g. reason 'only_utxo_equals_send')
 */
export async function sendWithRetry(ctx, mailboxId, message, maxRetries = 3, options = {}) {
  let lastError;
  const onUtxoStuck = options?.onUtxoStuck;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      if (attempt > 1) increment("lobby.send.retry");
      log.info("KKTP Lobby: Send attempt", {
        attempt,
        maxRetries,
        mailboxId: truncate(mailboxId),
      });
      await ctx.sm.sendMessage(mailboxId, message);
      return; // Success!
    } catch (err) {
      lastError = err;
      const utxoError = isUtxoError(err);
      const needsFullRefresh =
        utxoError && (isAlreadySpentError(err) || isOnlyUtxoEqualsSendError(err));

      log.warn("KKTP Lobby: Send attempt failed", {
        attempt,
        maxRetries,
        error: err.message,
        isUtxoError: utxoError,
        needsFullRefresh,
      });

      if (attempt < maxRetries) {
        const delayMs = 300;
        log.info("KKTP Lobby: Retrying in", {
          delayMs: needsFullRefresh ? "waitForUtxos" : delayMs,
          attempt,
          maxRetries,
        });

        if (needsFullRefresh) {
          await waitForUtxoRefresh(ctx, { waitForUtxos: true });
        } else if (utxoError) {
          await new Promise((r) => setTimeout(r, 500));
        } else {
          await new Promise((r) => setTimeout(r, delayMs));
        }
      }
    }
  }

  if (onUtxoStuck && typeof onUtxoStuck === "function" && isOnlyUtxoEqualsSendError(lastError)) {
    try {
      onUtxoStuck("only_utxo_equals_send");
    } catch (e) {
      log.warn("KKTP Lobby: onUtxoStuck callback threw", e?.message);
    }
  }

  throw lastError;
}
