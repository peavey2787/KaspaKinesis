/**
 * Ensure web/certs/cert.pem and key.pem exist. If not, run generate-cert.js.
 * Used by npm run prod so the HTTPS server can start without manual steps.
 */

const fs = require("fs");
const path = require("path");

const certsDir = path.join(__dirname, "..", "certs");
const certPath = path.join(certsDir, "cert.pem");
const keyPath = path.join(certsDir, "key.pem");

if (fs.existsSync(certPath) && fs.existsSync(keyPath)) {
  process.exit(0);
}

require("./generate-cert.js");
