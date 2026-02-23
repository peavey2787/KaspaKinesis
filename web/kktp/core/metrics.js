/**
 * metrics.js - Optional in-memory counters and failure history for production debugging.
 * No I/O; use getCounters() or getLast(name, n) to inspect send/anchor/lobby metrics.
 */

const _counters = Object.create(null);
const FAILURE_RING_SIZE = 10;
const _failureRings = Object.create(null);

function getRing(name) {
  if (!_failureRings[name]) {
    _failureRings[name] = [];
  }
  return _failureRings[name];
}

/**
 * Increment a counter by value.
 * @param {string} name - Metric name (e.g. 'send.success', 'genesis.failed_utxo')
 * @param {number} [value=1]
 */
export function increment(name, value = 1) {
  if (typeof name !== "string" || name === "") return;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return;
  _counters[name] = (_counters[name] ?? 0) + n;
}

/**
 * Record a failure with timestamp for pattern debugging (e.g. "genesis failed 3x in a row every ~2s").
 * @param {string} name - Metric name (e.g. 'genesis.failed_utxo', 'send.failure')
 */
export function recordFailure(name) {
  if (typeof name !== "string" || name === "") return;
  const ring = getRing(name);
  const now = Date.now();
  ring.push(now);
  if (ring.length > FAILURE_RING_SIZE) ring.shift();
}

/**
 * Get all counters as a plain object.
 * @returns {Record<string, number>}
 */
export function getCounters() {
  return { ..._counters };
}

/**
 * Get the last N timestamps for a failure metric (for pattern debugging).
 * @param {string} name - Metric name
 * @param {number} [n=10] - Max number of timestamps to return
 * @returns {number[]} Timestamps (ms, ascending)
 */
export function getLast(name, n = 10) {
  if (typeof name !== "string") return [];
  const ring = getRing(name);
  const take = Math.min(Math.max(0, n), ring.length);
  return ring.slice(-take);
}

/**
 * Reset all counters and failure rings (for tests).
 */
export function reset() {
  for (const key of Object.keys(_counters)) delete _counters[key];
  for (const key of Object.keys(_failureRings)) delete _failureRings[key];
}

/**
 * Optional: register a callback for periodic snapshot (e.g. every 30s).
 * @param {Function} cb - (counters: Record<string, number>) => void
 * @returns {Function} clear function
 */
export function onSnapshot(cb) {
  if (typeof cb !== "function") return () => {};
  const id = setInterval(() => cb(getCounters()), 30000);
  return () => clearInterval(id);
}

export default {
  increment,
  recordFailure,
  getCounters,
  getLast,
  reset,
  onSnapshot,
};
