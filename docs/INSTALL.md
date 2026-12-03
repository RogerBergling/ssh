# Install, upgrade and operate SSH Workbench

SSH Workbench is a **browser-only** SSH config and tunnel studio. The container or local server only serves static files. Parsed configs, the imported original, connection drafts and diagrams stay in your browser.

Installing the app does **not** connect it to your servers, read your keys or change any file on your machine. You review generated output, then use OpenSSH and your normal deployment process.

> **No built-in authentication or TLS.** The app is designed for localhost or a trusted private network. If you expose it beyond localhost, put it behind an HTTPS reverse proxy with authentication and access control.

---

## Requirements

| Component | Requirement |
|---|---|
| Docker install | Docker Engine with Compose v2 (`docker compose`) |
| Local install | Python 3.10 or newer, standard library only |
| Browser | A current Chrome, Edge, Firefox or Safari with JavaScript, ES modules, File API and `localStorage` |
| Architecture | `linux/amd64` or `linux/arm64` images |
| Network | Outbound access to `ghcr.io` for the first image pull; the app makes no third-party network calls at runtime |
| Development | Node.js 20+ for JavaScript checks and tests; Docker optional |
| SSH | Not required to use the app; needed to test the generated artifacts |

The container does not need a database, account, API key, mounted config file or Docker socket.

---

## Quick install

```bash
curl -O https://raw.githubusercontent.com/RogerBergling/ssh/main/compose.yaml
docker compose up -d
```

Open **<http://localhost:8006>**.

Stop it:

```bash
docker compose down
```

The included [`compose.yaml`](../compose.yaml):

- publishes `127.0.0.1:8006` only;
- runs as a non-root user;
- uses a read-only root filesystem with a small `/tmp` tmpfs;
- drops all Linux capabilities;
- sets `no-new-privileges`;
- has a health check;
- does not mount the Docker socket;
- does not include Watchtower.

If you already cloned the repository, run `docker compose up -d` from the repository root instead of downloading the file again.

### Change the port

Edit the `ports` entry in `compose.yaml`:

```yaml
ports:
  - "127.0.0.1:9000:8080"
```

Then recreate the container:

```bash
docker compose up -d --force-recreate
```

Open `http://localhost:9000`. The browser origin changes, so existing `localStorage` data will not be visible at the new port.

### Expose it to other devices

Changing the bind to `0.0.0.0:8006:8080` exposes the unauthenticated app to the network. Prefer a reverse proxy with HTTPS and authentication. See [Reverse proxy and HTTPS](#reverse-proxy-and-https).

---

## Install with `docker run`

```bash
docker run -d \
  --name ssh-workbench \
  --restart unless-stopped \
  -p 127.0.0.1:8006:8080 \
  --read-only \
  --tmpfs /tmp:size=8m \
  --cap-drop=ALL \
  --security-opt=no-new-privileges:true \
  ghcr.io/rogerbergling/ssh:latest
```

Open **<http://localhost:8006>**.

Useful commands:

```bash
docker logs -f ssh-workbench
docker inspect --format '{{.State.Health.Status}}' ssh-workbench
docker stop ssh-workbench
docker rm ssh-workbench
```

For a temporary foreground session, replace `-d --name ssh-workbench` with `--rm`.

---

## Image tags and reproducible updates

Published images:

```text
ghcr.io/rogerbergling/ssh:latest
ghcr.io/rogerbergling/ssh:main
ghcr.io/rogerbergling/ssh:sha-<commit>
ghcr.io/rogerbergling/ssh:v<tag>     # when a version tag is pushed
```

`latest` moves when `main` is published. For production, pin a commit tag or an image digest.

Get the digest:

```bash
docker pull ghcr.io/rogerbergling/ssh:latest
docker inspect --format '{{index .RepoDigests 0}}' ghcr.io/rogerbergling/ssh:latest
```

Use the result in Compose:

```yaml
services:
  ssh-workbench:
    image: ghcr.io/rogerbergling/ssh@sha256:REPLACE_WITH_DIGEST
```

Check the running build:

```bash
curl -s http://localhost:8006/version.json | python3 -m json.tool
```

The home page and footer also show version, build number, image tag, commit and UTC build time.

### Update deliberately

```bash
docker compose pull
docker compose up -d --force-recreate
curl -s http://localhost:8006/version.json | python3 -m json.tool
```

Keep Watchtower and other Docker-socket auto-updaters out of this deployment. The app is stateless and updates are a reviewed pull/recreate.

### Roll back

Pin the previous `sha-<commit>` tag or digest in `compose.yaml`, then:

```bash
docker compose up -d --force-recreate
```

Browser data is versioned with `v1` storage keys. Export anything important before changing versions.

If the first pull fails with an authentication error, the GHCR package may still be private. Make it public under **GitHub → Packages → ssh → Package settings**, or authenticate the host with `docker login ghcr.io`.

---

## Run locally without Docker

Requires Python 3.10+ and no third-party packages.

```bash
python3 start.py
```

The launcher picks the first free port in `8080–8099`, prints the URL and opens a browser.

```bash
python3 start.py --port 8006 --host 127.0.0.1
python3 start.py --no-browser
```

Use the HTTP URL printed by the server. Opening `public/index.html` as a `file://` URL will not work because ES modules and `/version.json` require an HTTP origin.

`--host 0.0.0.0` exposes the unauthenticated app to the network. Review the security model before doing that and prefer a reverse proxy.

Local runs show `dev`/`local` build metadata because `/version.json` is normally baked by the Docker build.

---

## Build from source

```bash
git clone https://github.com/RogerBergling/ssh.git
cd ssh
docker build -t ssh-workbench:local .
```

Run it with the same hardening flags:

```bash
docker run --rm -p 127.0.0.1:8006:8080 \
  --read-only --tmpfs /tmp:size=8m \
  --cap-drop=ALL --security-opt=no-new-privileges:true \
  ssh-workbench:local
```

Development verification:

```bash
python3 scripts/verify.py
python3 -m py_compile start.py scripts/verify.py scripts/smoke.py
python3 scripts/smoke.py
node scripts/check-js.mjs
node --test
```

---

## Reverse proxy and HTTPS

The app does not terminate TLS and does not authenticate users. The static server sends a strict Content-Security-Policy, `frame-ancestors 'none'`, `no-referrer`, `nosniff`, COOP/CORP and `no-store` caching.

If you expose it beyond localhost:

1. Terminate HTTPS at a reverse proxy you control.
2. Require authentication and restrict access.
3. Keep the app container bound to loopback or a private Docker network.
4. Do not remove the application security headers.
5. Keep the image and proxy updated.
6. Review the [security policy](../SECURITY.md).

### Nginx example

```nginx
server {
    listen 443 ssl;
    server_name ssh-workbench.example.com;

    ssl_certificate     /etc/ssl/certs/ssh-workbench.example.com.pem;
    ssl_certificate_key /etc/ssl/private/ssh-workbench.example.com.key;

    auth_basic           "SSH Workbench";
    auth_basic_user_file /etc/nginx/.htpasswd;

    location / {
        proxy_pass http://127.0.0.1:8006;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### Caddy example

```caddyfile
ssh-workbench.example.com {
    reverse_proxy 127.0.0.1:8006
}
```

Add Caddy authentication or another access-control layer before exposing it. Caddy provisions TLS automatically when the hostname is public and DNS is correct.

No WebSocket upgrade is required. The app uses hash routing, so `/` and the static assets are sufficient. Do not add caching for `version.json` or application assets.

### Reverse proxy in Docker

If the proxy runs in another container, publish the app only on a private Docker network instead of a host port:

```yaml
services:
  ssh-workbench:
    image: ghcr.io/rogerbergling/ssh:latest
    expose:
      - "8080"
    networks:
      - workbench

  proxy:
    image: your-reverse-proxy
    ports:
      - "443:443"
    networks:
      - workbench

networks:
  workbench:
```

Use `http://ssh-workbench:8080` as the proxy upstream. Do not publish the app port publicly.

---

## First run

1. Open the app.
2. Open **SSH config** and import `~/.ssh/config`, paste it, or open an example.
3. Select a host and edit its options. Read the help text; every control links to a learning article.
4. Use **Bulk edit** to apply a key file, option, forward or raw directive to every Host block or the global defaults. Review the preview and use **Undo bulk edit** if needed.
5. Open **Analyze** for findings.
6. Open **Preview** to copy or download the generated `config`.
7. Open **Connection builder** to plan a jump, TLS transport or tunnel.
8. Review the one-liner, `.sh`, Host block and flow diagram.
9. Validate the result with your OpenSSH version before deploying.

The app never writes to `~/.ssh/config`. You copy or download the result.

---

## Security model

Short version:

- Static files only; no API, database or write path.
- No uploads, accounts, analytics or external runtime requests.
- Config text and drafts live in browser `localStorage`.
- No private keys or passphrases are requested.
- Imported text is parsed and escaped, never executed.
- Generated shell arguments are POSIX-quoted; user values are validated.
- TLS certificate verification is on by default; disabling it is a blocking error.
- The builder never injects `StrictHostKeyChecking=no` or `/dev/null` known_hosts.
- The container is read-only, non-root, capability-free and loopback-bound.

Full threat model and reporting: [SECURITY.md](../SECURITY.md).

### What the app does not protect against

- A compromised browser profile, extension or unlocked desktop.
- Stolen or weak SSH keys; the app never sees key files.
- A malicious SSH server, jump host or TLS gateway.
- A server-side `sshd_config` that accepts unsafe authentication or forwarding.
- An imported config containing a malicious `ProxyCommand` that you later run.
- A bad deployment without validation or backup.

---

## Where your data lives

| Data | Location |
|---|---|
| Current generated config | Browser memory + `localStorage` |
| Imported original for comparison | `localStorage` |
| Connection builder draft | `localStorage` |
| Theme/settings | `localStorage` |
| Server-side configuration data | None |
| Analytics or telemetry | None |

Important consequences:

- `localStorage` is scoped to the **exact origin**: scheme, hostname and port. Moving from `http://localhost:8006` to `https://ssh-workbench.example.com` or another port creates a different storage area.
- Use one stable URL for a given browser profile.
- Use one editing tab at a time: the last save wins, and there is no multi-tab merge.
- Incognito/private windows and browser profiles have separate storage.
- Clearing site data deletes the document and draft.
- The app enforces a 512 KB config limit and a 64 KB builder-draft limit; the browser quota is authoritative.
- If `localStorage` is unavailable or full, the app falls back to memory for the current tab and shows a warning. Export before closing.

**Do not store private keys, passwords or tokens in config comments or hostnames.** Exported configs and browser storage are plaintext infrastructure documents.

---

## Backup and restore

There is no server-side copy.

- **Config:** use **SSH config → Preview → Copy config** or **Download**.
- **Tunnel plan:** download the `.sh`, copy the Host block, and export the `.drawio` if the diagram matters.
- **Original import:** keep your own copy of the file. The app keeps one original for diffing until you replace the document.
- **Restore:** import the saved config again. The app has no history/version browser; version control belongs in your real config repository.

Export before upgrades, browser cleanup, device changes or clearing site data.

---

## Troubleshooting

| Symptom | Likely cause | Resolution |
|---|---|---|
| `unauthorized` or `denied` pulling from GHCR | Package is private or the host is not logged in | Make the package public or run `docker login ghcr.io` |
| `docker compose` is not found | Compose v2 is missing | Install the Docker Compose plugin |
| Port 8006 is already in use | Another process or old container | Change the host port or stop the conflicting process |
| Blank page | Opened through `file://` or assets were not served | Use the HTTP URL from `start.py` or the container |
| Data missing after changing URL/port | `localStorage` is origin-scoped | Use the original origin; restore from an export |
| Version shows `dev`/`local` | Running from source without a Docker build | Expected for local runs; Docker bakes metadata |
| Storage warning or changes disappear | Browser storage blocked or full | Export, clear old data, or use a storage-enabled profile |
| Container is unhealthy | Server failed to start or port/network problem | Run `docker logs`, inspect the health check, verify the port |
| Reverse proxy returns 502 | Wrong upstream or container network | Use `127.0.0.1:8006` for a host proxy or the service name and port `8080` in Docker |
| `exec format error` | Image architecture does not match the host | Use the multi-arch image and check the platform |
| Generated config is rejected by OpenSSH | Version/option mismatch, `Match` interaction or invalid imported values | Run `ssh -G host` and `ssh -v host` on the target version; review **Analyze** and the raw text |
| Generated script will not run | Not executable or shell missing | `chmod +x script.sh`, inspect it, run with `sh -x` |
| TLS transport fails | Certificate, SNI, CA store or gateway mismatch | Verify with `openssl s_client`; do not disable certificate checks |
| Tunnel port is busy | Listener already exists or policy denies binding | Check `ss -ltnp` on the correct side and `ExitOnForwardFailure` |
| Host-key warning | Server rebuilt or a possible MITM | Verify the fingerprint through a trusted channel before `ssh-keygen -R` |

For application errors, include the app version from **Home**, browser name/version, deployment method (Compose, `docker run`, local Python) and reproduction steps. Redact internal hostnames, IPs, key paths and configuration secrets.

---

## Uninstall

Docker Compose:

```bash
docker compose down
```

Docker run:

```bash
docker stop ssh-workbench
docker rm ssh-workbench
```

Optionally remove the image:

```bash
docker image rm ghcr.io/rogerbergling/ssh:latest
```

Then clear browser-local data in the app or remove site data for the origin. There are no server-side volumes or databases to delete.

---

## Support and license

- Bugs and feature requests: <https://github.com/RogerBergling/ssh/issues>
- Security reports: [SECURITY.md](../SECURITY.md) — do not open a public issue
- License: MIT, see [LICENSE](../LICENSE)

SSH Workbench is unofficial and is not affiliated with the OpenBSD project. OpenSSH is the authoritative implementation; validate generated artifacts with the version you actually run.
