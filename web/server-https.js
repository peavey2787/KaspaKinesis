/**
 * Custom HTTPS server for Next.js. Loads local TLS cert/key and serves the app
 * so the site runs in a secure context (required for getUserMedia / mic on non-localhost).
 * Run: npm run dev | npm run prod. Generate certs first: node scripts/generate-cert.js
 */

const next = require("next");
const https = require("https");
const fs = require("fs");
const path = require("path");

const dev = process.env.NODE_ENV !== "production";
const app = next({ dev });
const handle = app.getRequestHandler();

const certPath = process.env.HTTPS_CERT_PATH || path.join(__dirname, "certs", "cert.pem");
const keyPath = process.env.HTTPS_KEY_PATH || path.join(__dirname, "certs", "key.pem");

let key;
let cert;
try {
  key = fs.readFileSync(keyPath);
  cert = fs.readFileSync(certPath);
} catch (e) {
  console.error("Certificate or key not found. Run: node scripts/generate-cert.js");
  console.error("See web/HTTPS.md for details.");
  process.exit(1);
}

const port = parseInt(process.env.PORT || "3443", 10);

app.prepare().then(() => {
  https
    .createServer({ key, cert }, (req, res) => handle(req, res))
    .listen(port, () => {
      console.log(`> Ready on https://localhost:${port}`);
    });
});
