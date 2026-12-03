# Security policy

SSH Workbench is a browser-only SSH config and connection-plan generator. It is not an SSH implementation, deployment tool or configuration manager. This policy describes the threat model, the controls in the repository and how to report a vulnerability.

## Supported versions

| Version | Supported |
|---|---|
| `main` / `1.x` | Yes |
| Older tags | Best effort; upgrade to the latest release |

The security posture assumes the application is run on localhost or behind an authenticated HTTPS reverse proxy. There is no built-in authentication.

## Reporting a vulnerability

**Do not open a public issue for a vulnerability.**

Use GitHub's private vulnerability reporting:

<https://github.com/RogerBergling/ssh/security/advisories/new>

Include, where possible:

- affected version, image tag or commit;
- browser and operating system;
- a minimal reproduction or proof of concept;
- the security impact you believe exists;
- whether the issue is in the static app, the Python launcher, the container packaging or a generated artifact;
- any suggested fix or mitigation.

Do not include real private keys, passwords, tokens, internal hostnames or exact production IP addresses. Replace them with documentation values such as `example.com` and `192.0.2.10`.

We will acknowledge a report, investigate it and coordinate disclosure. Please allow reasonable time for a fix before publishing details.

## Threat model

### Assets

- The user's SSH config text and connection plan.
- The integrity of generated config, shell commands and diagrams.
- The user's browser session and local storage origin.
- The trustworthiness of the shipped static assets and container image.
- The user's SSH keys, which the app deliberately never receives.

### Trust boundaries

1. **Browser ↔ static server.** The server only serves files. It has no write endpoint and never receives config text.
2. **Browser ↔ imported config.** Imported text is untrusted data. It is parsed and escaped, never executed.
3. **Browser ↔ generated artifact.** Generated shell commands and configs are treated as proposals that the user reviews and runs outside the app.
4. **Browser ↔ localStorage.** Any script running in the same origin, a malicious extension or a person with access to the browser profile can read stored data.
5. **User ↔ SSH infrastructure.** OpenSSH, the operating system, key files, host keys, the jump host, the TLS gateway and the destination server are outside this app.

### In-scope threats and controls

| Threat | Control |
|---|---|
| XSS through imported hostnames, comments or option values | All user text is HTML-escaped; CSP blocks inline and external scripts; no inline event handlers |
| Config injection through newlines or control characters | Values are reduced to one line with C0/C1 control characters removed; validation reports hostile input |
| Shell injection in a generated one-liner or script | argv arrays are rendered with POSIX single-quote escaping; hostnames, ports, users and forward specs are validated; tests round-trip hostile strings through a real `sh` |
| Unsafe TLS transport | `openssl s_client` output includes certificate and hostname/IP verification; disabling verification is a blocking error and disables copy/download actions |
| Disabled host-key verification or `/dev/null` known_hosts | Findings raise errors; the builder never injects those options |
| Agent forwarding without warning | Findings and an inline warning explain the credential exposure |
| Public reverse-tunnel exposure | Non-loopback binds are flagged; new rules default to `127.0.0.1` |
| Directory traversal or symlink escape from the static server | Request paths are contained to `public/`; directory listings are disabled; symlinks outside the root return 404 |
| Secret leakage in examples or configs | Examples use documentation addresses; tests and `verify.py` reject known private markers; private key material is detected as an error |
| Supply-chain compromise | No runtime npm dependencies; pinned GitHub Actions; Gitleaks history scan; CI runs tests and builds the image |

### Out of scope / residual risk

- A compromised browser, browser extension or unlocked user session.
- A stolen or weak private key, or a key copied to a server.
- A compromised jump host, TLS gateway or destination server.
- A server-side `sshd_config` that accepts unsafe authentication or forwarding.
- An operator deploying a generated config without validation or backup.
- An imported config that contains a malicious `ProxyCommand` or `LocalCommand` and is later used by OpenSSH. The app displays and preserves these options; it does not execute them.
- Network-policy violations caused by wrapping SSH in TLS.
- Availability of the host, network or reverse proxy.

## Data handling

| Data | Where it lives | Server sees it? |
|---|---|---|
| SSH config text | Browser memory + `localStorage` | No |
| Imported original for diff | Browser `localStorage` | No |
| Builder draft | Browser `localStorage` | No |
| Theme | Browser `localStorage` | No |
| Private keys/passphrases | Never requested | No |
| Analytics/telemetry | None | No |

`localStorage` is plaintext and scoped to the exact origin. Moving the app to another scheme, host or port creates a different storage area. Clearing site data deletes the saved document. Use a private window on a shared machine.

The app makes no third-party network requests at runtime. The only `fetch` is same-origin `/version.json`. There are no external fonts, scripts, images or stylesheets.

## Generated command and config safety

- The connection builder starts from safe defaults: `IdentitiesOnly=yes`, `ExitOnForwardFailure=yes`, keepalives, agent forwarding off and TLS verification on.
- Shell arguments are passed as an argv array. `shellQuote()` wraps every token and is tested with strings containing quotes, semicolons, backticks, dollar signs, newlines and spaces.
- Destination hosts cannot start with `-`, contain whitespace or include shell metacharacters. Ports are range-checked.
- Generated scripts start with `#!/bin/sh`, `set -eu` and `umask 077`. They contain connection metadata, not credentials.
- The optional reconnect loop retries forever with a delay. Production deployments should use a service manager, a bounded retry policy and monitoring.
- TLS gateway verification is not optional by default. If it is disabled in a draft, the builder treats that as a blocking error.
- The app does not add `StrictHostKeyChecking=no`, does not write known_hosts to `/dev/null`, and does not automatically forward an agent.

## Deployment guidance

- Run on `127.0.0.1` or a private Docker network.
- If exposing beyond localhost, terminate HTTPS at a reverse proxy, require authentication and restrict access.
- Keep the Compose hardening: read-only root filesystem, cap-drop ALL, `no-new-privileges`, no Docker socket, no Watchtower.
- Pin a reviewed image digest for production and update deliberately.
- Do not scan or bypass networks you do not own. SSH-over-TLS is a transport option, not an authorization.
- Report suspected package compromise privately.

## Security testing

The repository runs:

```bash
python3 scripts/verify.py
python3 -m py_compile start.py scripts/verify.py scripts/smoke.py
python3 scripts/smoke.py
node scripts/check-js.mjs
node --test
```

The test suite covers escaping, parser round-trips, injection attempts, POSIX shell quoting through a real shell, builder output, validation findings, diagram markup escaping, diff escaping, sample anonymisation and server/package headers.

These controls reduce risk; they do not prove the absence of vulnerabilities. A green result is not a penetration test.

## Recognition

There is no bug bounty. Responsible reports are credited in the advisory or release notes unless you ask to remain anonymous.
