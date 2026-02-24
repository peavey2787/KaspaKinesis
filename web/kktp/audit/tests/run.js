/**
 * Run all audit unit tests. Usage: node web/kktp/audit/tests/run.js
 * (from repo root or web/kktp; or node tests/run.js from web/kktp/audit)
 *
 * Note: auditCheating test is skipped under Node when core/cryptoUtils uses
 * https: imports (esm.sh), which Node's default loader does not support.
 */

import { runTests as runParsing } from "./parsing.unit.test.js";
import { runTests as runNormalize } from "./normalize.unit.test.js";
import { runTests as runOutcome } from "./outcome.unit.test.js";
import { runTests as runUtils } from "./utils.unit.test.js";

const suites = [
  ["parsing", runParsing],
  ["normalize", runNormalize],
  ["outcome", runOutcome],
  ["utils", runUtils],
];

let totalPassed = true;
for (const [name, run] of suites) {
  const result = await run();
  const status = result.passed ? "PASS" : "FAIL";
  console.log(`${name}: ${status}`);
  if (!result.passed) {
    console.log(result.details);
    totalPassed = false;
  }
}

// auditCheating pulls in cryptoUtils (https: imports); skip in Node if that fails
try {
  const { runTests: runAuditCheating } = await import("./auditCheating.unit.test.js");
  const result = await runAuditCheating();
  const status = result.passed ? "PASS" : "FAIL";
  console.log(`auditCheating: ${status}`);
  if (!result.passed) {
    console.log(result.details);
    totalPassed = false;
  }
} catch (err) {
  if (err?.code === "ERR_UNSUPPORTED_ESM_URL_SCHEME") {
    console.log("auditCheating: SKIP (Node cannot load https: imports; run in browser or use loader)");
  } else {
    console.log("auditCheating: FAIL");
    console.log(err?.message ?? String(err));
    totalPassed = false;
  }
}

process.exit(totalPassed ? 0 : 1);
