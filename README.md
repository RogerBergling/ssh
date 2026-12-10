# SSH Workbench

> **Live demos and hosted apps:** <https://blog.bergling.net/apps/>

**Project facts (2026-12-03):** version **1.0.0** · browser-only static SPA · zero runtime dependencies · MIT licensed.

[![CI](https://github.com/RogerBergling/ssh/actions/workflows/ci.yml/badge.svg)](https://github.com/RogerBergling/ssh/actions/workflows/ci.yml)

SSH Workbench is a **local-first SSH config and tunnel studio**. It does two jobs:

1. **Edit `~/.ssh/config`** with structured controls, explanations for every option, security findings, a live generated preview and a copy/download button.
2. **Build a connection or reverse tunnel** from destination, jump host, TLS gateway and forwarding rules. Get a reviewed one-liner, a `.sh` script, a matching Host block and an editable diagrams.net map.

Everything runs in the browser. There is no API, database, account, upload endpoint or server-side configuration store. The container only serves static files.

```text
import config → structure hosts → explain and validate → generate config
choose route → add forwards → review command and flow → copy / download
```

<img src="docs/ssh.svg" alt="SSH Workbench icon" width="96" height="96">

[![blog.bergling.net](https://img.shields.io/badge/blog-blog.bergling.net-21759b?logo=wordpress&logoColor=white)](https://blog.bergling.net)

## Screenshots

| Home | SSH config studio |
|---|---|
| ![SSH Workbench home page](docs/screenshots/home.png) | ![Structured ssh_config editor](docs/screenshots/config.png) |

| Bulk edit across all hosts | Security analysis |
|---|---|
| ![Bulk editing IdentityFile across every Host block](docs/screenshots/bulk-edit.png) | ![Security and correctness findings](docs/screenshots/analyze.png) |

| Connection builder | Connection flow map |
|---|---|
| ![Connection and reverse tunnel builder](docs/screenshots/builder.png) | ![SSH connection flow diagram](docs/screenshots/diagram.png) |

| Learning track | Security model |
|---|---|
| ![SSH-over-TLS learning article](docs/screenshots/learn.png) | ![Security and privacy page](docs/screenshots/security.png) |

The interface supports dark and light themes. Screenshots use documentation addresses only.

## The easy way

**You only need Docker.** No clone, Python, Node or build step. The Compose file is the only file you download.

```bash
curl -O https://raw.githubusercontent.com/RogerBergling/ssh/main/compose.yaml
docker compose up -d
```

Open **<http://localhost:8006>**.

Stop it with `docker compose down`. The container is read-only, drops all Linux capabilities, sets `no-new-privileges`, binds to loopback and does **not** mount the Docker socket.

If the image pull is denied, the GHCR package is still private: make it public once under **Packages → ssh → Package settings → Change visibility → Public**, or run `docker login ghcr.io`.

**No Docker?** Clone the repository and run `python3 start.py` with Python 3.10+. See [Detailed setup](docs/INSTALL.md).

## What it does

### 1. SSH config studio

Import an existing config, paste it, or open a documented example. The parser understands global directives, `Host` blocks, `Match` blocks, multiple `IdentityFile` lines, forwards and unknown options.

- Add, duplicate, delete and reorder hosts with buttons. Order matters: OpenSSH uses the first matching value, and `Match` blocks keep their position in the list.
- Edit `HostName`, `User`, `Port`, key files, `ProxyJump`, `ProxyCommand`, agent settings, keepalives, forwards, host verification and connection sharing.
- Add uncommon directives from a catalogue with help text.
- Apply a security-first preset and see exactly what it changes.
- **Bulk edit** any option across every Host block or the global defaults, with validation, a per-host preview and one-level undo. Use it for key-file changes, keepalives, forwards, custom directives or any other supported config.
- Preserve unknown directives and `Match` blocks rather than silently dropping them.
- See a live, deterministic generated file; copy it or download it as `config`.
- Review findings for disabled host-key checks, `/dev/null` known_hosts, agent forwarding, password fallback, wildcard forward binds, legacy algorithms, unverified TLS, private key material and more.
- Compare the imported text with the generated result and restore the original if needed.
- Apply raw text as a full-document power tool.

Every control has a short explanation and a link into the learning track.

### 2. Connection and tunnel builder

Build the command you are about to run:

- **Direct** connection.
- **Jump host** with `ProxyJump` (or a nested ssh transport when the jump needs an explicit key).
- **SSH over TLS** with a verified `openssl s_client` `ProxyCommand`.
- **Custom ProxyCommand** for a transport you already understand.
- Local (`-L`), reverse (`-R`) and SOCKS (`-D`) forwards.
- `IdentitiesOnly`, `ExitOnForwardFailure`, keepalives, compression, `-N`, `-t`, `-v` and an optional reconnect loop.

Outputs:

- A **one-liner** with every argument POSIX-quoted.
- A reviewed **`.sh` script** with `set -eu`, `umask 077`, no credentials and an optional reconnect loop.
- A matching **Host block** you can send into the config studio.
- An **inline SVG flow map** showing the route and forwarding paths.
- An **editable `.drawio`** export.
- An **argument-by-argument explanation** of the generated command.

The builder warns about agent forwarding, TLS verification disabled, wildcard bind addresses, reverse-tunnel exposure and invalid hosts or ports. Output actions are blocked while a blocking error exists.

### 3. Learning track

Twelve articles, from the first keypair to SSH-over-TLS:

- The ssh_config file and precedence.
- Host patterns and `Match`.
- Keys, `ssh-agent`, permissions and rotation.
- `authorized_keys` and server-side policy.
- `known_hosts` and host-key verification.
- Jump hosts and `ProxyJump`.
- Local, reverse and dynamic forwarding.
- `sslh`, `socat`, HAProxy and verified TLS transports.
- Hardening, certificates, troubleshooting and a command cheatsheet.

Plus a searchable glossary.

## Local setup

Requires **Python 3.10+** for the launcher and **Node.js 20+** only for development checks and tests.

```bash
git clone https://github.com/RogerBergling/ssh.git
cd ssh
python3 start.py
```

The launcher chooses a free port in `8080–8099`, prints the URL and opens a browser.

```bash
python3 start.py --port 8006 --no-browser
python3 start.py --host 127.0.0.1
```

Opening `public/index.html` through `file://` will not work because ES modules and `/version.json` require an HTTP origin.

## Theme modes

`APP_THEME` sets the first-visit theme. A saved toggle choice overrides it.

| Value | Behavior |
|---|---|
| `dark` | Dark operations theme (default) |
| `light` | Light theme |
| `system` | Follow `prefers-color-scheme` |

Set it in `.env` or Compose:

```yaml
environment:
  APP_THEME: ${APP_THEME:-dark}
```

The default is served by `/theme.js` and applied before first paint.

## Privacy and security model

- **No uploads.** Config text, imported originals and connection drafts live in the browser's `localStorage`.
- **No keys.** The app asks for key file paths, never private key contents or passphrases.
- **No SSH.** The app never connects to a server, executes an imported config or deploys a file.
- **Escaped rendering.** User-controlled text is HTML-escaped. The CSP forbids inline scripts and external assets.
- **Safe command generation.** Arguments are passed as an argv array and rendered with POSIX single-quote escaping; user input is also validated.
- **No insecure defaults.** The builder never injects `StrictHostKeyChecking=no`; TLS certificate verification is on by default and disabling it is a blocking error.
- **Hardened server.** Directory listings are disabled, paths are contained to `public/`, symlink escapes are blocked, security headers are set and logs are control-character sanitised.
- **Treat artifacts as infrastructure documents.** Configs, scripts and diagrams can reveal internal hostnames, IPs, key paths and tunnel topology. Store and share them accordingly.

Read the full [security policy](SECURITY.md) and the in-app **Security** page. For deployment, use localhost or an HTTPS reverse proxy with authentication.

## Important limits

- The analyzer is a heuristic, not `sshd -t`, `ssh -G` or a live test.
- It cannot read key permissions, included config files, server-side `sshd_config`, live DNS or host keys.
- Forwarding config is emitted in OpenSSH's documented two-argument `LocalForward`/`RemoteForward` form. Legacy one-token forwarding specs are accepted on import and normalised.
- A generated config and script must be reviewed and tested with your OpenSSH version.
- The app has no built-in authentication or TLS. Do not expose it to the internet without a proxy and access control.
- Browser storage is plaintext and scoped to the exact origin. Clearing site data deletes the saved document, and there is no multi-tab merge; use one editing tab at a time.
- SSH-over-TLS can violate a network owner's policy. Use it only where you are authorised.
- The diagram is explanatory, not a packet-level simulator.

## Development

```bash
python3 scripts/verify.py
python3 -m py_compile start.py scripts/verify.py scripts/smoke.py
python3 scripts/smoke.py
node scripts/check-js.mjs
node --test
```

Optional local UI smoke test (not committed because it needs `jsdom`):

```bash
mkdir -p /tmp/ssh-ui && cd /tmp/ssh-ui
npm install jsdom@26
# Set jsdom globals, then import public/assets/js/pages/*.js and click through.
```

### Project layout

```text
start.py                         hardened Python static server
public/index.html                app shell
public/assets/css/app.css        design system and layouts
public/assets/js/app.js          hash router and theme
public/assets/js/ssh/            parser, renderer, validation, builder, diagram
public/assets/js/pages/          home, config, connect, learn, glossary, security
public/assets/js/data/           samples, learning articles, glossary
tests/                           Node unit tests
scripts/                         verification, smoke test, syntax check
.github/workflows/               CI, GHCR publish, gitleaks
docs/INSTALL.md                  install, upgrade, operate
SECURITY.md                      threat model and reporting
```

## Publishing to GHCR

Pushing to `main` publishes:

```text
ghcr.io/rogerbergling/ssh:latest
ghcr.io/rogerbergling/ssh:main
ghcr.io/rogerbergling/ssh:sha-<commit>
ghcr.io/rogerbergling/ssh:v<tag>     # when a version tag is pushed
```

The workflow builds `linux/amd64` and `linux/arm64`, adds provenance and an SBOM, and uses the pinned actions listed in `.github/workflows/docker-publish.yml`.

Pin a digest for production:

```bash
docker pull ghcr.io/rogerbergling/ssh:latest
docker inspect --format '{{index .RepoDigests 0}}' ghcr.io/rogerbergling/ssh:latest
```

## Documentation

- [Install, upgrade and operate](docs/INSTALL.md)
- [Security policy and threat model](SECURITY.md)
- In-app: **Learn**, **Glossary**, **Security & privacy**

## Support and license

- Bugs and feature requests: <https://github.com/RogerBergling/ssh/issues>
- Security reports: [SECURITY.md](SECURITY.md) — do not open a public issue
- License: MIT, see [LICENSE](LICENSE)

SSH and OpenSSH are trademarks of their respective owners. This project is unofficial and is not affiliated with the OpenBSD project.
