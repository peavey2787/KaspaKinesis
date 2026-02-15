// kaspa_client.js
import {
  RpcClient,
  Resolver,
  ConnectStrategy,
} from "../kas-wasm/kaspa.js";
import { Logger, LogModule } from "../../../core/logger.js";

const log = Logger.create(LogModule.transport.kaspaClient);

const MAX_ATTEMPTS = 5;
const CONNECT_TIMEOUT_MS = 5000;
const CLEANUP_TIMEOUT_MS = 2000;
const RETRY_DELAY_MS = 300;
const POLL_FALLBACK_MS = 2000;

let client = null;
let currentRpcUrl = null;
let currentNetworkId = null;

/**
 * Force-cleanup RpcClient: disconnect (with timeout) and free.
 * Never throws; safe to call on null/invalid client.
 * @param {RpcClient | null} c - Client to cleanup
 */
async function forceCleanup(c) {
  if (!c) return;
  try {
    await Promise.race([
      c.disconnect(),
      new Promise((resolve) => setTimeout(resolve, CLEANUP_TIMEOUT_MS)),
    ]);
  } catch (_) {
    /* swallow - we're force-cleaning */
  }
  try {
    if (typeof c.free === "function") c.free();
  } catch (_) {
    /* swallow */
  }
}

export async function connect({
  rpcUrl,
  networkId = "testnet-10",
  onDisconnect,
  onRetry,
} = {}) {
  // 1. Shut down existing client (with timeout so we never hang)
  await forceCleanup(client);
  client = null;

  currentRpcUrl = rpcUrl;
  currentNetworkId = networkId;

  const options = {
    networkId: networkId,
    resolver: rpcUrl ? undefined : new Resolver(),
    url: rpcUrl || undefined,
  };

  const isDirect = Boolean(rpcUrl);

  const connectOptions = isDirect
    ? {
        blockAsyncConnect: true,
        strategy: ConnectStrategy.Fallback,
        timeoutDuration: CONNECT_TIMEOUT_MS,
      }
    : {
        blockAsyncConnect: true,
        strategy: ConnectStrategy.Retry,
        retryInterval: 1000,
        timeoutDuration: CONNECT_TIMEOUT_MS,
      };

  let lastError = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    client = new RpcClient(options);

    try {
      await Promise.race([
        client.connect(connectOptions),
        new Promise((_, reject) =>
          setTimeout(
            () => reject(new Error("Connect timeout (5s)")),
            CONNECT_TIMEOUT_MS
          )
        ),
      ]);
    } catch (err) {
      lastError = err;
      log.warn(
        `Connect attempt ${attempt}/${MAX_ATTEMPTS} failed:`,
        err?.message || err
      );
      if (typeof onRetry === "function") {
        try {
          onRetry(attempt, MAX_ATTEMPTS, err);
        } catch (_) {
          /* caller error must not break retry loop */
        }
      }
    }

    // Resolver path: brief poll fallback if connect returned without error
    if (client && !client.isConnected && !isDirect) {
      const pollEnd = Date.now() + POLL_FALLBACK_MS;
      while (client && !client.isConnected && Date.now() < pollEnd) {
        await new Promise((r) => setTimeout(r, 150));
      }
    }

    if (client?.isConnected) {
      break;
    }

    lastError = lastError ?? new Error("Connection not established");
    await forceCleanup(client);
    client = null;

    if (attempt < MAX_ATTEMPTS) {
      await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
    } else {
      const target = rpcUrl ? rpcUrl : "public resolver";
      throw new Error(
        `Failed to connect to Kaspa (${target}) after ${MAX_ATTEMPTS} attempts: ${lastError?.message || lastError}`
      );
    }
  }

  // Subscribe to disconnect event
  if (client && typeof client.on === "function") {
    client.on("disconnect", async () => {
      log.warn("Disconnected from Kaspa node");
      if (typeof onDisconnect === "function") {
        await onDisconnect();
      }
    });
  }

  if (rpcUrl) {
    log.log(
      `Connected to Kaspa node at ${rpcUrl} on network ${currentNetworkId}`,
    );
  } else {
    log.log(
      `Connected to public Kaspa node via resolver on network ${currentNetworkId}`,
    );
  }

  return client;
}
