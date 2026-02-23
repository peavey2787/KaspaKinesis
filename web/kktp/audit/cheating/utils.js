/**
 * utils.js - Shared helpers for cheating audit
 */

import { normalizeHex, bytesToHex } from "../../core/conversions.js";

export { normalizeHex };

export function equalsHex(a, b) {
  return normalizeHex(a) === normalizeHex(b);
}

export function isZeroHash(value) {
  const clean = normalizeHex(value);
  return clean.length > 0 && /^0+$/.test(clean);
}

export function addReason(reasons, reason) {
  if (reason && !reasons.includes(reason)) reasons.push(reason);
}

export function addWarning(warnings, warning) {
  if (warning && !warnings.includes(warning)) warnings.push(warning);
}

export function getTimeDelta(move) {
  if (Number.isFinite(move?.timeDelta)) return move.timeDelta;
  return null;
}

export function getVrfFragment(move) {
  if (move?.vrfFragment) return normalizeHex(move.vrfFragment).slice(0, 8);
  let vrfHex = move?.vrfOutputHex ?? move?.vrfOutput ?? "";
  if (!vrfHex) return "";
  if (vrfHex instanceof Uint8Array) {
    vrfHex = bytesToHex(vrfHex);
  }
  const clean = normalizeHex(vrfHex);
  return clean.slice(0, 8);
}
