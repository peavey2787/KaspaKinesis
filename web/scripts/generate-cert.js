/**
 * Generate TLS certificates for local HTTPS (localhost + optional LAN).
 * Prefers web/mkcert.exe (or mkcert in PATH); falls back to OpenSSL.
 * Creates web/certs/cert.pem and web/certs/key.pem.
 * For LAN access, set EXTRA_SAN (e.g. "IP.3=192.168.1.10,DNS.2=my-pc").
 */

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const certsDir = path.join(__dirname, "..", "certs");
const keyPath = path.join(certsDir, "key.pem");
const certPath = path.join(certsDir, "cert.pem");
const days = 365;

function getMkcertPath() {
  const webDir = path.join(__dirname, "..");
  const isWindows = process.platform === "win32";
  const localExe = path.join(webDir, "mkcert.exe");
  const localBin = path.join(webDir, "mkcert");
  if (isWindows && fs.existsSync(localExe)) return localExe;
  if (!isWindows && fs.existsSync(localBin)) return localBin;
  const which = spawnSync(isWindows ? "where" : "which", ["mkcert"], { encoding: "utf8" });
  if (which.status === 0 && which.stdout.trim()) return "mkcert";
  return null;
}

function generateWithMkcert() {
  const mkcert = getMkcertPath();
  if (!mkcert) return false;

  if (!fs.existsSync(certsDir)) {
    fs.mkdirSync(certsDir, { recursive: true });
    console.log("Created", certsDir);
  }

  const names = ["localhost", "127.0.0.1", "::1"];
  const extraSan = process.env.EXTRA_SAN || "";
  extraSan.split(",").map((s) => s.trim()).filter(Boolean).forEach((p) => {
    const part = p.includes("=") ? p.split("=")[1].trim() : p;
    if (part && !names.includes(part)) names.push(part);
  });

  const result = spawnSync(
    mkcert,
    ["-key-file", keyPath, "-cert-file", certPath, ...names],
    { stdio: "inherit", shell: false, cwd: path.join(__dirname, "..") }
  );
  if (result.status !== 0) {
    console.error("mkcert failed");
    process.exit(1);
  }
  console.log("Certificate written to", certPath, "and", keyPath);
  return true;
}

function generateWithOpenSSL() {
  const extraSan = process.env.EXTRA_SAN || "";
  const altNames = ["DNS.1 = localhost", "IP.1 = 127.0.0.1", "IP.2 = ::1"];
  if (extraSan) {
    let idx = 3;
    extraSan.split(",").map((s) => s.trim()).filter(Boolean).forEach((p) => {
      altNames.push(p.includes("=") ? p.replace("=", " = ") : `DNS.${idx++} = ${p}`);
    });
  }
  const altNamesBlock = altNames.join("\n");

  const opensslCnf = `
[req]
distinguished_name = req_distinguished_name
req_extensions = v3_req

[req_distinguished_name]
CN = localhost

[v3_req]
subjectAltName = @alt_names

[alt_names]
${altNamesBlock}
`;

  const cnfPath = path.join(certsDir, "openssl-temp.cnf");
  fs.writeFileSync(cnfPath, opensslCnf, "utf8");

  const genKey = spawnSync("openssl", ["genrsa", "-out", keyPath, "2048"], {
    stdio: "inherit",
    shell: true,
  });
  if (genKey.status !== 0) {
    console.error("OpenSSL not found or genrsa failed. Put mkcert.exe in web/ or install OpenSSL.");
    process.exit(1);
  }

  const genCert = spawnSync(
    "openssl",
    [
      "req", "-new", "-x509",
      "-key", keyPath,
      "-out", certPath,
      "-days", String(days),
      "-config", cnfPath,
      "-subj", "/CN=localhost",
    ],
    { stdio: "inherit", shell: true }
  );
  try { fs.unlinkSync(cnfPath); } catch (_) {}

  if (genCert.status !== 0) {
    console.error("openssl req failed");
    process.exit(1);
  }

  console.log("Certificate written to", certPath, "and", keyPath);
  return true;
}

function main() {
  if (!fs.existsSync(certsDir)) {
    fs.mkdirSync(certsDir, { recursive: true });
    console.log("Created", certsDir);
  }

  if (generateWithMkcert()) return;
  generateWithOpenSSL();
  console.log("Run npm run dev or npm run prod to use HTTPS.");
}

main();
