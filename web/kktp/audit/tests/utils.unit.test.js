/**
 * Unit tests for audit/cheating/utils.js
 */

import {
  equalsHex,
  isZeroHash,
  addReason,
  addWarning,
  getTimeDelta,
  getVrfFragment,
  normalizeHex,
} from "../cheating/utils.js";

export async function runTests() {
  let passed = true;
  const details = [];

  try {
    // 1. normalizeHex (re-export): lowercase, strip 0x
    if (normalizeHex("0xAB") !== "ab") {
      passed = false;
      details.push("normalizeHex('0xAB') expected 'ab'");
    }
    if (normalizeHex("AbCd") !== "abcd") {
      passed = false;
      details.push("normalizeHex('AbCd') expected 'abcd'");
    }

    // 2. equalsHex
    if (!equalsHex("ab", "AB")) {
      passed = false;
      details.push("equalsHex('ab','AB') expected true");
    }
    if (equalsHex("ab", "ac")) {
      passed = false;
      details.push("equalsHex('ab','ac') expected false");
    }

    // 3. isZeroHash
    if (!isZeroHash("00") && !isZeroHash("0000")) {
      passed = false;
      details.push("isZeroHash('00'/'0000') expected true");
    }
    if (isZeroHash("01") || isZeroHash("ab")) {
      passed = false;
      details.push("isZeroHash('01'/'ab') expected false");
    }

    // 4. addReason: no duplicates
    const reasons = [];
    addReason(reasons, "r1");
    addReason(reasons, "r1");
    addReason(reasons, "r2");
    if (reasons.length !== 2 || reasons[0] !== "r1" || reasons[1] !== "r2") {
      passed = false;
      details.push("addReason: expected no duplicate, reasons.length=2");
    }
    addReason(reasons, null);
    if (reasons.length !== 2) {
      passed = false;
      details.push("addReason(null): should not add");
    }

    // 5. addWarning: no duplicates
    const warnings = [];
    addWarning(warnings, "w1");
    addWarning(warnings, "w1");
    addWarning(warnings, "w2");
    if (warnings.length !== 2) {
      passed = false;
      details.push("addWarning: expected no duplicate, warnings.length=2");
    }

    // 6. getTimeDelta
    if (getTimeDelta({ timeDelta: 42 }) !== 42) {
      passed = false;
      details.push("getTimeDelta({ timeDelta: 42 }) expected 42");
    }
    if (getTimeDelta({}) !== null) {
      passed = false;
      details.push("getTimeDelta({}): expected null");
    }
    if (getTimeDelta(null) !== null) {
      passed = false;
      details.push("getTimeDelta(null): expected null");
    }

    // 7. getVrfFragment: from vrfFragment, vrfOutputHex, vrfOutput
    if (getVrfFragment({ vrfFragment: "deadbeef" }).length !== 8) {
      passed = false;
      details.push("getVrfFragment({ vrfFragment }): expected 8-char");
    }
    const frag = getVrfFragment({ vrfOutputHex: "cafe1234" });
    if (!frag || frag.length > 8) {
      passed = false;
      details.push("getVrfFragment({ vrfOutputHex }): expected up to 8 chars");
    }
    if (getVrfFragment({}).length !== 0) {
      passed = false;
      details.push("getVrfFragment({}): expected ''");
    }
  } catch (err) {
    passed = false;
    details.push("Exception: " + (err?.message ?? String(err)));
  }

  if (passed) details.push("All utils.unit.test.js tests passed.");
  return { passed, details: details.join("\n") };
}
