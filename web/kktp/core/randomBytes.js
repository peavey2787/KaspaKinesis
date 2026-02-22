/**
 * randomBytes.js - VRF-backed random bytes provider with sync consumer.
 *
 * Used so sendMessage/pack stay synchronous: getRandomBytesSync(n) takes from
 * a pre-filled buffer. App must call refillRandomBuffer() at init (Wait for
 * Entropy gate) before any sendMessage.
 *
 * No window, no globalThis, no browser Crypto API.
 */

const BUFFER_THRESHOLD = 64;

let _provider = null;
let _buffer = new Uint8Array(0);
let _refilling = false;

/**
 * Set the async provider that returns random bytes. Call once at app init.
 * @param {(n: number) => Promise<Uint8Array>} fn
 */
export function setRandomBytesProvider(fn) {
  if (typeof fn !== "function") {
    throw new Error("randomBytes: provider must be a function (n) => Promise<Uint8Array>");
  }
  _provider = fn;
}

/**
 * Get n random bytes asynchronously from the provider.
 * @param {number} n
 * @returns {Promise<Uint8Array>}
 */
export async function getRandomBytes(n) {
  if (!_provider) {
    throw new Error("randomBytes: setRandomBytesProvider was not called");
  }
  return await _provider(n);
}

/**
 * Get n random bytes synchronously from the internal buffer.
 * Throws if buffer has fewer than n bytes (app must await refillRandomBuffer at init).
 * @param {number} n
 * @returns {Uint8Array}
 */
export function getRandomBytesSync(n) {
  if (n <= 0 || !Number.isInteger(n)) {
    throw new Error("randomBytes: n must be a positive integer");
  }
  if (_buffer.length < n) {
    _scheduleRefill();
    throw new Error(
      `randomBytes: sync buffer has ${_buffer.length} bytes, need ${n}. Call await refillRandomBuffer() at init (Wait for Entropy gate).`,
    );
  }
  const out = _buffer.slice(0, n);
  _buffer = _buffer.slice(n);
  _scheduleRefill();
  return out;
}

function _scheduleRefill() {
  if (_refilling || !_provider || _buffer.length >= BUFFER_THRESHOLD) return;
  _refilling = true;
  _doRefill().finally(() => {
    _refilling = false;
  });
}

async function _doRefill() {
  if (!_provider) return;
  while (_buffer.length < BUFFER_THRESHOLD) {
    const chunk = await _provider(32);
    if (!chunk || chunk.length === 0) break;
    const combined = new Uint8Array(_buffer.length + chunk.length);
    combined.set(_buffer);
    combined.set(chunk, _buffer.length);
    _buffer = combined;
  }
}

/**
 * Fill the sync buffer until length >= threshold. Call at app init and await
 * before allowing sendMessage (Wait for Entropy gate).
 * @returns {Promise<void>}
 */
export async function refillRandomBuffer() {
  if (!_provider) {
    throw new Error("randomBytes: setRandomBytesProvider was not called");
  }
  await _doRefill();
  if (_buffer.length < BUFFER_THRESHOLD) {
    throw new Error(
      `randomBytes: refill did not reach threshold (${_buffer.length} < ${BUFFER_THRESHOLD})`,
    );
  }
}

/**
 * Get entropy pool status without consuming bytes.
 * Use to gate UI (e.g. disable Join until ready) or fail fast before join.
 * @returns {{ ready: boolean, bufferLength: number }}
 */
export function getEntropyPoolStatus() {
  return {
    ready: _buffer.length >= BUFFER_THRESHOLD,
    bufferLength: _buffer.length,
  };
}
