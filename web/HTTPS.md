# Local HTTPS

The app serves over HTTPS by default so the microphone (getUserMedia) works when you open the site by IP or hostname, not just localhost. Generate a certificate once, then run the usual dev or prod commands.

## 1. Generate a certificate

From the `web/` directory:

```bash
npm run cert
```

This uses OpenSSL (must be in your PATH) to create `web/certs/key.pem` and `web/certs/cert.pem`. The script creates `web/certs/` if it does not exist.

- **For LAN access** (e.g. another PC at `192.168.1.10`), add hosts before generating:

  ```bash
  set EXTRA_SAN=IP.3=192.168.1.10,DNS.2=my-pc-name
  npm run cert
  ```

  (Use `export EXTRA_SAN=...` on macOS/Linux.)

- If OpenSSL is not available, use **mkcert** (recommended for trusted certs, no browser warning):
  1. Install [mkcert](https://github.com/FiloSottile/mkcert) and run `mkcert -install` once per machine.
  2. Generate: `mkcert -key-file certs/key.pem -cert-file certs/cert.pem localhost 127.0.0.1 ::1`  
     Add LAN IP or hostname as needed:  
     `mkcert -key-file certs/key.pem -cert-file certs/cert.pem localhost 127.0.0.1 ::1 192.168.1.10 my-pc-name`
  3. Run from the `web/` directory so `certs/` is created there.

## 2. Run the app

- **Development (HTTPS):** `npm run dev` — serves at **https://localhost:3443** (or `PORT` if set).
- **Production (HTTPS):** `npm run prod` — build then serve over HTTPS on the same port.

Open **https://localhost:3443** in the browser. For another PC on the network, open **https://\<that-pc-ip\>:3443** and ensure the certificate was generated with that IP or hostname (see step 1).

## 3. HTTP (legacy)

If you do not need HTTPS (e.g. localhost-only and no mic):

- **Development (HTTP):** `npm run http` — runs `next dev` on the default port.
- **Production (HTTP):** build with `npm run build`, then `npm run start:http` — runs `next start`.
