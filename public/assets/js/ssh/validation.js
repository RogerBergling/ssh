/**
 * Security and correctness findings for ssh_config documents and connection
 * drafts. Findings are advice, not an ssh parser; the target OpenSSH version
 * remains authoritative.
 */

import { EXTRA_OPTION_BY_KEYWORD, HOST_OPTION_ORDER } from './catalog.js';
import { parseForwardSpec, parseListenSpec, parseTargetSpec } from './forwards.js';
import { hostLabel } from './parser.js';
import {
  isLoopbackBind,
  validateAliasPatterns,
  validateExtraKeyword,
  validateHostname,
  validateIdentityPath,
  validatePort,
  validatePreferredAuthentications,
  validateProxyJump,
  validateUser,
} from './names.js';
import { containsControlCharacters, tokenize } from './tokenizer.js';

const SEVERITY_WEIGHT = { error: 18, warning: 7, recommendation: 2, info: 0 };
const WEAK_ALGORITHM = /\b(ssh-rsa|ssh-dss|3des-cbc|arcfour|blowfish-cbc|cast128-cbc|diffie-hellman-group1-sha1|diffie-hellman-group14-sha1|hmac-md5|hmac-sha1-96)\b/i;

function gradeForScore(score) {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

export function summarizeFindings(findings) {
  const counts = { error: 0, warning: 0, recommendation: 0, info: 0 };
  let score = 100;
  for (const finding of findings) {
    counts[finding.severity] = (counts[finding.severity] || 0) + 1;
    score -= SEVERITY_WEIGHT[finding.severity] || 0;
  }
  score = Math.max(0, Math.min(100, score));
  return {
    findings,
    counts,
    score,
    grade: gradeForScore(score),
    blocking: counts.error,
    status: counts.error > 0
      ? 'Needs attention'
      : counts.warning > 0
        ? 'Review recommended'
        : counts.recommendation > 0
          ? 'Good posture'
          : 'No issues found',
  };
}

function makeCollector() {
  const findings = [];
  const seen = new Set();
  const add = (severity, title, detail, options = {}) => {
    const fingerprint = [severity, title, detail, options.hostId || '', options.scope || ''].join('|');
    if (seen.has(fingerprint)) return;
    seen.add(fingerprint);
    findings.push({
      id: `finding-${findings.length + 1}`,
      severity,
      title,
      detail,
      fix: options.fix || '',
      hostId: options.hostId || null,
      hostLabel: options.hostLabel || '',
      docs: options.docs || '',
      category: options.category || 'General',
      scope: options.scope || 'config',
    });
  };
  return { findings, add };
}

function inspectWeakAlgorithms(add, keyword, value, options = {}) {
  if (!value) return;
  if (WEAK_ALGORITHM.test(String(value))) {
    add(
      'warning',
      `${keyword} allows a legacy algorithm`,
      `${keyword} includes an algorithm that is deprecated or considered weak. Remove legacy entries unless an old device truly requires them.`,
      { docs: 'hardening', category: 'Cryptography', ...options },
    );
  }
}

function inspectProxyCommand(add, value, options = {}) {
  const command = String(value || '');
  if (!command.trim()) return;
  if (containsControlCharacters(command)) {
    add('error', 'ProxyCommand contains a control character', 'Remove newlines and control characters. They can corrupt the generated config or shell command.', {
      docs: 'ssh-over-tls',
      category: 'Proxy transport',
      ...options,
    });
    return;
  }
  if (/StrictHostKeyChecking\s*=\s*(no|off)/i.test(command)) {
    add('error', 'ProxyCommand disables host-key checking', 'StrictHostKeyChecking=no inside ProxyCommand defeats the protection against man-in-the-middle attacks. Remove it and enrol the host key properly.', {
      docs: 'known-hosts',
      category: 'Transport security',
      ...options,
    });
  }
  if (/UserKnownHostsFile\s*=\s*\/dev\/null/i.test(command)) {
    add('error', 'ProxyCommand discards known_hosts', 'Writing host keys to /dev/null means a changed server key can never be detected. Use a real known_hosts file.', {
      docs: 'known-hosts',
      category: 'Transport security',
      ...options,
    });
  }
  if (/openssl\s+s_client/i.test(command) && !/(verify_return_error|verify_hostname|-verify\b)/i.test(command)) {
    add('warning', 'TLS transport does not verify the gateway certificate', 'openssl s_client needs -verify_return_error and (for a DNS name) -verify_hostname to reject an impersonated TLS gateway. Add both, then test with a deliberately wrong name.', {
      docs: 'ssh-over-tls',
      category: 'Transport security',
      ...options,
    });
  }
  if (/socat\b.*OPENSSL:/i.test(command) && !/verify\s*=\s*1/i.test(command)) {
    add('warning', 'socat TLS transport does not verify the certificate', 'Add verify=1 so socat validates the TLS gateway certificate.', {
      docs: 'ssh-over-tls',
      category: 'Transport security',
      ...options,
    });
  }
  if (/(^|[\s;|&])(nc|netcat|ncat)\s/i.test(command)) {
    add('recommendation', 'ProxyCommand uses a plain TCP relay', 'A bare nc relay provides no gateway authentication beyond SSH itself. Prefer ProxyJump or a verified TLS transport when crossing an untrusted network.', {
      docs: 'jump-hosts',
      category: 'Transport security',
      ...options,
    });
  }
}

function inspectSecurityDirective(add, keyword, value, options = {}) {
  const lower = String(keyword || '').toLowerCase();
  const clean = String(value ?? '').trim();
  switch (lower) {
    case 'stricthostkeychecking':
      if (/^(no|off)$/i.test(clean)) {
        add('error', 'Host-key checking is disabled', 'StrictHostKeyChecking=no/off accepts any server key, including an attacker’s. Use yes, ask or accept-new (only while bootstrapping over a trusted channel).', {
          docs: 'known-hosts', category: 'Host verification', ...options,
        });
      } else if (/^accept-new$/i.test(clean)) {
        add('info', 'Host keys are trusted on first sight', 'accept-new accepts an unknown key once and refuses later changes. It is reasonable for automation, but verify the fingerprint through a trusted channel for high-value hosts.', {
          docs: 'known-hosts', category: 'Host verification', ...options,
        });
      }
      break;
    case 'userknownhostsfile':
      if (/\/dev\/null/.test(clean)) {
        add('error', 'known_hosts is discarded', 'UserKnownHostsFile=/dev/null disables detection of changed server keys. Use a real, protected known_hosts file.', {
          docs: 'known-hosts', category: 'Host verification', ...options,
        });
      }
      break;
    case 'forwardagent':
      if (/^yes$/i.test(clean)) {
        add('warning', 'The local ssh-agent is forwarded', 'Anyone who compromises the remote account during the session may be able to use your keys. Prefer ProxyJump, or forward the agent only to a trusted bastion for one command.', {
          docs: 'jump-hosts', category: 'Credential exposure', ...options,
        });
      }
      break;
    case 'passwordauthentication':
      if (/^yes$/i.test(clean)) {
        add('warning', 'Client password authentication is enabled', 'Passwords are phishable and brute-forceable. Use keys or certificates, and disable password authentication on the server as well.', {
          docs: 'hardening', category: 'Authentication', ...options,
        });
      }
      break;
    case 'pubkeyauthentication':
      if (/^no$/i.test(clean)) {
        add('warning', 'Public-key authentication is disabled', 'This client config disables public-key auth. Confirm that another strong method is configured on both sides.', {
          docs: 'keys', category: 'Authentication', ...options,
        });
      }
      break;
    case 'preferredauthentications':
      if (/\bpassword\b/i.test(clean)) {
        add('recommendation', 'Password authentication is in the preference list', 'Remove password from PreferredAuthentications to fail closed when keys are unavailable.', {
          docs: 'keys', category: 'Authentication', ...options,
        });
      }
      break;
    case 'hashknownhosts':
      if (/^no$/i.test(clean)) {
        add('recommendation', 'known_hosts entries are not hashed', 'HashKnownHosts=yes makes a stolen known_hosts file less useful to an attacker enumerating your infrastructure.', {
          docs: 'known-hosts', category: 'Host verification', ...options,
        });
      }
      break;
    case 'forwardx11trusted':
      if (/^yes$/i.test(clean)) {
        add('warning', 'Trusted X11 forwarding is enabled', 'Trusted X11 clients get full access to your local display and clipboard. Use untrusted forwarding or no X11 forwarding.', {
          docs: 'hardening', category: 'Credential exposure', ...options,
        });
      }
      break;
    case 'forwardx11':
      if (/^yes$/i.test(clean)) {
        add('recommendation', 'X11 forwarding is enabled', 'X11 forwarding is a large attack surface. Disable it unless you actually need remote GUI applications.', {
          docs: 'hardening', category: 'Credential exposure', ...options,
        });
      }
      break;
    case 'permitlocalcommand':
      if (/^yes$/i.test(clean)) {
        add('warning', 'LocalCommand is enabled', 'LocalCommand runs a command on your machine whenever the connection is established. Enable it only if you trust every imported config.', {
          docs: 'hardening', category: 'Local execution', ...options,
        });
      }
      break;
    case 'gatewayports':
      if (/^(yes|clientspecified)$/i.test(clean)) {
        add('warning', 'Remote forwarding may bind non-loopback addresses', `GatewayPorts=${clean} can expose a reverse tunnel beyond the SSH server. Prefer the default (no) and bind explicitly to 127.0.0.1.`, {
          docs: 'port-forwarding', category: 'Network exposure', ...options,
        });
      }
      break;
    case 'compression':
      if (/^yes$/i.test(clean)) {
        add('recommendation', 'SSH compression is enabled', 'Compression is rarely worth the side-channel and CPU trade-offs on modern links. Leave it off unless bandwidth is the bottleneck.', {
          docs: 'hardening', category: 'Cryptography', ...options,
        });
      }
      break;
    case 'localcommand':
      if (clean) {
        add('recommendation', 'LocalCommand executes code on this machine', 'Review the command. It runs through the local shell on every connection.', {
          docs: 'hardening', category: 'Local execution', ...options,
        });
      }
      break;
    case 'proxycommand':
      inspectProxyCommand(add, clean, options);
      break;
    case 'userknownhostsfile2':
      break;
    default:
      if (['ciphers', 'macs', 'kexalgorithms', 'hostkeyalgorithms', 'pubkeyacceptedalgorithms'].includes(lower)) {
        inspectWeakAlgorithms(add, keyword, clean, options);
      }
      break;
  }
}

function inspectExtraOptions(add, host, hostOptions) {
  const seen = new Map();
  for (const option of host.extraOptions || []) {
    const keyword = String(option.keyword || '').trim();
    const value = String(option.value ?? '').trim();
    if (!keyword) {
      add('error', 'An extra option has no name', 'Every extra directive needs a valid ssh_config option name.', {
        docs: 'ssh-config-basics', category: 'Syntax', ...hostOptions,
      });
      continue;
    }
    const keywordError = validateExtraKeyword(keyword);
    if (keywordError) {
      add('error', 'An extra option name is invalid', `${keywordError} The generated file omits invalid names.`, {
        docs: 'ssh-config-basics', category: 'Syntax', ...hostOptions,
      });
      continue;
    }
    const lower = keyword.toLowerCase();
    if (seen.has(lower)) {
      add('warning', `Duplicate ${keyword} option`, `${keyword} appears more than once in this Host block. OpenSSH uses the first value.`, {
        docs: 'ssh-config-basics', category: 'Syntax', ...hostOptions,
      });
    }
    seen.set(lower, true);
    if (containsControlCharacters(value)) {
      add('error', `${keyword} contains a control character`, 'Newlines and control characters can corrupt the generated config. Remove them.', {
        docs: 'ssh-config-basics', category: 'Syntax', ...hostOptions,
      });
    }
    inspectSecurityDirective(add, keyword, value, hostOptions);
    if (!EXTRA_OPTION_BY_KEYWORD.has(lower) && !HOST_OPTION_ORDER.some(([, known]) => known.toLowerCase() === lower)) {
      add('info', `Advanced option ${keyword} is preserved`, 'The option is not in the curated catalogue, so the editor keeps it as raw text. Confirm it against the ssh_config man page for your OpenSSH version.', {
        docs: 'ssh-config-basics', category: 'Advanced', ...hostOptions,
      });
    }
  }
  void host;
}

function inspectForwards(add, host, hostOptions) {
  const checkList = (list, type) => {
    for (const spec of list || []) {
      if (String(spec).includes('/')) {
        add('info', 'Unix-socket forward is preserved raw', 'Unix-domain socket forwarding is valid OpenSSH but outside the structured TCP forward editor. Review it with your OpenSSH version.', {
          docs: 'port-forwarding', category: 'Forwarding', ...hostOptions,
        });
        continue;
      }
      let parsed = parseForwardSpec(spec, type);
      if (!parsed.ok && /\s/.test(spec)) {
        const tokens = spec.trim().split(/\s+/);
        if (tokens.length === 2) {
          const listen = parseListenSpec(tokens[0]);
          const target = parseTargetSpec(tokens[1]);
          if (listen.ok && target.ok) {
            parsed = {
              ok: true,
              value: { type, bind: listen.bind, port: listen.port, targetHost: target.host, targetPort: target.port },
            };
          } else if (spec.includes('/')) {
            add('info', 'Unix-socket forward is preserved raw', 'Unix-domain socket forwarding is valid OpenSSH but outside the structured TCP forward editor. Review it with your OpenSSH version.', {
              docs: 'port-forwarding', category: 'Forwarding', ...hostOptions,
            });
            continue;
          }
        }
      }
      if (!parsed.ok) {
        add('error', `Invalid ${type === 'local' ? 'LocalForward' : type === 'remote' ? 'RemoteForward' : 'DynamicForward'}`, parsed.error, {
          docs: 'port-forwarding', category: 'Forwarding', ...hostOptions,
        });
        continue;
      }
      const { bind, targetHost } = parsed.value;
      if (parsed.value.socks) {
        add('info', 'Remote SOCKS proxy', 'A RemoteForward without a target makes the SSH server expose a SOCKS proxy. Confirm that the listener address and server policy allow it.', {
          docs: 'port-forwarding', category: 'Forwarding', ...hostOptions,
        });
      }
      if (type === 'remote' && bind && !isLoopbackBind(bind)) {
        add('warning', 'Reverse tunnel listens beyond loopback', `The remote forward binds ${bind}. Depending on GatewayPorts, that can expose ${targetHost || 'a local service'} to the server’s network. Bind 127.0.0.1 unless the exposure is intentional.`, {
          docs: 'port-forwarding', category: 'Network exposure', ...hostOptions,
        });
      }
      if (type !== 'remote' && bind && !isLoopbackBind(bind)) {
        add('warning', 'Forward listens beyond loopback', `The forward binds ${bind}; other machines may be able to use the tunnel. Prefer 127.0.0.1.`, {
          docs: 'port-forwarding', category: 'Network exposure', ...hostOptions,
        });
      }
    }
  };
  checkList(host.localForwards, 'local');
  checkList(host.remoteForwards, 'remote');
  checkList(host.dynamicForwards, 'dynamic');

  const hasForwards = (host.localForwards?.length || 0) + (host.remoteForwards?.length || 0) + (host.dynamicForwards?.length || 0) > 0;
  if (hasForwards && !/^yes$/i.test(host.exitOnForwardFailure || '')) {
    add('recommendation', 'Forwarding failure is not fatal', 'Set ExitOnForwardFailure=yes so a busy or forbidden port aborts the connection instead of leaving a half-working tunnel.', {
      docs: 'port-forwarding', category: 'Reliability', ...hostOptions,
    });
  }
  if (hasForwards && !host.serverAliveInterval) {
    add('recommendation', 'No keepalive on a forwarding host', 'Long-lived tunnels benefit from ServerAliveInterval (for example 30 seconds) so dead links are detected.', {
      docs: 'troubleshooting', category: 'Reliability', ...hostOptions,
    });
  }
}

export function analyzeConfig(doc, { text = '' } = {}) {
  const collector = makeCollector();
  const { add } = collector;

  for (const warning of doc.warnings || []) {
    if (warning.severity === 'info') {
      add('info', 'Parser note', warning.message, { docs: 'ssh-config-basics', category: 'Import', scope: 'parse' });
    } else if (warning.severity === 'error') {
      add('error', 'Configuration error', warning.message, { docs: 'ssh-config-basics', category: 'Syntax', scope: 'parse' });
    } else {
      add('warning', 'Configuration warning', warning.message, { docs: 'ssh-config-basics', category: 'Syntax', scope: 'parse' });
    }
  }

  const globalScope = { scope: 'global', category: 'Global defaults' };
  for (const option of doc.global?.options || []) {
    inspectSecurityDirective(add, option.keyword, option.value, globalScope);
  }

  const aliases = new Map();
  for (const host of doc.hosts || []) {
    const label = hostLabel(host);
    for (const pattern of tokenize(host.aliases)) {
      const key = pattern.replace(/^!/, '').toLowerCase();
      if (!key) continue;
      if (!aliases.has(key)) aliases.set(key, []);
      aliases.get(key).push(label);
    }
  }
  for (const [pattern, labels] of aliases) {
    const unique = [...new Set(labels)];
    if (unique.length > 1) {
      add('warning', `Host pattern “${pattern}” is defined more than once`, `It appears in: ${unique.join(', ')}. OpenSSH applies the first matching block, so later blocks may never be used.`, {
        docs: 'hosts-and-patterns', category: 'Host matching', scope: 'global',
      });
    }
  }

  for (const host of doc.hosts || []) {
    const label = hostLabel(host);
    const hostOptions = { hostId: host.id, hostLabel: label, scope: 'host' };
    const aliasError = validateAliasPatterns(host.aliases);
    if (aliasError) {
      add('error', 'Host alias needs attention', aliasError, { docs: 'hosts-and-patterns', category: 'Host matching', ...hostOptions });
    }
    if (host.hostname) {
      const hostnameError = validateHostname(host.hostname);
      if (hostnameError) add('warning', 'HostName looks unusual', hostnameError, { docs: 'ssh-config-basics', category: 'Connection', ...hostOptions });
    } else {
      add('info', 'HostName is not set', 'ssh will use the first Host alias as the destination name. That is valid, but an explicit HostName is clearer.', {
        docs: 'ssh-config-basics', category: 'Connection', ...hostOptions,
      });
    }
    const userError = validateUser(host.user);
    if (userError) add('warning', 'User looks unusual', userError, { docs: 'ssh-config-basics', category: 'Connection', ...hostOptions });
    const portError = validatePort(host.port);
    if (portError) add('error', 'Port is invalid', portError, { docs: 'ssh-config-basics', category: 'Connection', ...hostOptions });

    if ((host.identities || []).length === 0) {
      add('info', 'No IdentityFile is configured', 'ssh will fall back to the agent and default key names. Listing the intended key explicitly makes the host portable and auditable.', {
        docs: 'keys', category: 'Authentication', ...hostOptions,
      });
    }
    const seenKeys = new Set();
    for (const identity of host.identities || []) {
      const keyError = validateIdentityPath(identity);
      if (keyError) {
        add('error', 'IdentityFile is invalid', `${identity || '(empty path)'}: ${keyError}`, { docs: 'keys', category: 'Authentication', ...hostOptions });
        continue;
      }
      if (seenKeys.has(identity)) {
        add('warning', 'Duplicate IdentityFile', `${identity} is listed more than once.`, { docs: 'keys', category: 'Authentication', ...hostOptions });
      }
      seenKeys.add(identity);
      if (/(^|\/)id_rsa$/i.test(identity)) {
        add('recommendation', 'Legacy RSA key path', 'id_rsa suggests an older RSA key. Prefer Ed25519 or a FIDO2 security key for new keys; keep RSA only for legacy servers.', {
          docs: 'keys', category: 'Cryptography', ...hostOptions,
        });
      }
    }
    if ((host.identities || []).length > 0 && !/^yes$/i.test(host.identitiesOnly || '')) {
      add('recommendation', 'IdentitiesOnly is not enabled', 'Without IdentitiesOnly=yes the agent may offer every loaded key, which can leak which keys you hold and trigger authentication-failure limits.', {
        docs: 'keys', category: 'Authentication', ...hostOptions,
      });
    }

    const jumpError = validateProxyJump(host.proxyJump);
    if (jumpError) {
      add('error', 'ProxyJump is invalid', jumpError, { docs: 'jump-hosts', category: 'Routing', ...hostOptions });
    } else if (host.proxyJump) {
      const firstHop = host.proxyJump.split(',')[0].split('@').pop().replace(/:\d+$/, '');
      if (label && firstHop.toLowerCase() === label.toLowerCase()) {
        add('warning', 'ProxyJump points at this host', 'The jump hop resolves to the same Host alias, which can create a loop.', {
          docs: 'jump-hosts', category: 'Routing', ...hostOptions,
        });
      }
    }
    inspectProxyCommand(add, host.proxyCommand, { docs: 'ssh-over-tls', category: 'Proxy transport', ...hostOptions });

    const authError = validatePreferredAuthentications(host.preferredAuthentications);
    if (authError) add('warning', 'PreferredAuthentications looks invalid', authError, { docs: 'keys', category: 'Authentication', ...hostOptions });

    inspectSecurityDirective(add, 'ForwardAgent', host.forwardAgent, hostOptions);
    inspectSecurityDirective(add, 'PasswordAuthentication', host.passwordAuthentication, hostOptions);
    inspectSecurityDirective(add, 'PubkeyAuthentication', host.pubkeyAuthentication, hostOptions);
    inspectSecurityDirective(add, 'StrictHostKeyChecking', host.strictHostKeyChecking, hostOptions);
    inspectSecurityDirective(add, 'UserKnownHostsFile', host.userKnownHostsFile, hostOptions);
    inspectSecurityDirective(add, 'ForwardX11', host.forwardX11, hostOptions);
    inspectSecurityDirective(add, 'ForwardX11Trusted', host.forwardX11Trusted, hostOptions);
    inspectSecurityDirective(add, 'Compression', host.compression, hostOptions);

    if (/^yes$/i.test(host.controlMaster || '') && !host.controlPath) {
      add('warning', 'ControlMaster is enabled without ControlPath', 'OpenSSH needs a protected socket path for connection sharing. Use a path inside ~/.ssh.', {
        docs: 'troubleshooting', category: 'Session', ...hostOptions,
      });
    }
    if (host.controlPath && host.controlPath.startsWith('/tmp/')) {
      add('recommendation', 'Control socket is under /tmp', 'Another local user may be able to interfere with a predictable control socket. Use a private directory such as ~/.ssh.', {
        docs: 'troubleshooting', category: 'Session', ...hostOptions,
      });
    }

    inspectForwards(add, host, hostOptions);
    inspectExtraOptions(add, host, hostOptions);
  }

  for (const block of doc.matchBlocks || []) {
    add('info', 'Match block is preserved as raw text', `${block.header}. The structured editor does not decompose Match conditions; review it in the raw text and keep a backup.`, {
      docs: 'hosts-and-patterns', category: 'Advanced', scope: 'match',
    });
    for (const rawLine of block.rawLines || []) {
      const trimmed = String(rawLine).trim();
      if (!trimmed || trimmed.startsWith('#') || /^Match\b/i.test(trimmed)) continue;
      const match = /^(\S+)(?:\s+(.*))?$/.exec(trimmed);
      if (!match) continue;
      inspectSecurityDirective(add, match[1], match[2] || '', {
        docs: 'hosts-and-patterns', category: 'Match block', scope: 'match',
      });
    }
  }

  if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(String(text))) {
    add('error', 'Private key material is present', 'Never store a private key in ssh_config. Remove it, create a new key, and assume the exposed key is compromised.', {
      docs: 'keys', category: 'Secrets', scope: 'parse',
    });
  }

  return summarizeFindings(collector.findings);
}

/** Validate a connection-builder draft before it becomes a command. */
export function validateConnection(state) {
  const collector = makeCollector();
  const { add } = collector;
  const dest = state.destination || {};
  const jump = state.jump || {};
  const tls = state.tls || {};
  const options = state.options || {};

  if (state.alias) {
    const aliasError = validateAliasPatterns(state.alias);
    if (aliasError) add('error', 'Host alias is invalid', aliasError, { docs: 'hosts-and-patterns', category: 'Destination' });
  }
  const destHostError = validateHostname(dest.host, { allowEmpty: false });
  if (destHostError) {
    add('error', 'Destination host is missing or invalid', destHostError, { docs: 'ssh-config-basics', category: 'Destination' });
  }
  const destPortError = validatePort(dest.port);
  if (destPortError) add('error', 'Destination port is invalid', destPortError, { docs: 'ssh-config-basics', category: 'Destination' });
  const destUserError = validateUser(dest.user);
  if (destUserError) add('warning', 'Destination user looks unusual', destUserError, { docs: 'ssh-config-basics', category: 'Destination' });
  if (dest.identity) {
    const identityError = validateIdentityPath(dest.identity);
    if (identityError) add('error', 'IdentityFile is invalid', identityError, { docs: 'keys', category: 'Authentication' });
  }

  if (state.mode === 'jump') {
    const jumpHostError = validateHostname(jump.host, { allowEmpty: false });
    if (jumpHostError) add('error', 'Jump host is required', jumpHostError, { docs: 'jump-hosts', category: 'Routing' });
    const jumpPortError = validatePort(jump.port);
    if (jumpPortError) add('error', 'Jump port is invalid', jumpPortError, { docs: 'jump-hosts', category: 'Routing' });
    const jumpUserError = validateUser(jump.user);
    if (jumpUserError) add('warning', 'Jump user looks unusual', jumpUserError, { docs: 'jump-hosts', category: 'Routing' });
    if (jump.identity) {
      const jumpIdentityError = validateIdentityPath(jump.identity);
      if (jumpIdentityError) add('error', 'Jump IdentityFile is invalid', jumpIdentityError, { docs: 'keys', category: 'Authentication' });
    }
  }

  if (state.mode === 'tls') {
    const gatewayError = validateHostname(tls.gatewayHost, { allowEmpty: false });
    if (gatewayError) add('error', 'TLS gateway is required', gatewayError, { docs: 'ssh-over-tls', category: 'TLS transport' });
    const gatewayPortError = validatePort(tls.gatewayPort, { allowEmpty: false, label: 'TLS gateway port' });
    if (gatewayPortError) add('error', 'TLS gateway port is invalid', gatewayPortError, { docs: 'ssh-over-tls', category: 'TLS transport' });
    if (tls.serverName) {
      const sniError = validateHostname(tls.serverName);
      if (sniError) add('warning', 'TLS server name looks invalid', sniError, { docs: 'ssh-over-tls', category: 'TLS transport' });
    }
    if (tls.caFile) {
      const caError = validateIdentityPath(tls.caFile);
      if (caError) add('error', 'TLS CA file path is invalid', caError, { docs: 'ssh-over-tls', category: 'TLS transport' });
    }
    if (!tls.verify) {
      add('error', 'TLS certificate verification is disabled', 'Without verification, anyone who can intercept the connection can impersonate the TLS gateway. Enable it and fix the CA/hostname instead of disabling checks.', {
        docs: 'ssh-over-tls', category: 'TLS transport',
      });
    }
  }

  if (state.mode === 'custom') {
    if (!String(state.proxyCommand || '').trim()) {
      add('error', 'ProxyCommand is empty', 'Enter the transport command that provides SSH on stdin/stdout.', { docs: 'ssh-over-tls', category: 'Proxy transport' });
    } else {
      inspectProxyCommand(add, state.proxyCommand, { docs: 'ssh-over-tls', category: 'Proxy transport' });
    }
  }

  const forwards = Array.isArray(state.forwards) ? state.forwards : [];
  forwards.forEach((forward, index) => {
    const number = index + 1;
    const portError = validatePort(forward.port, { allowEmpty: false, label: `Forward ${number} listen port` });
    if (portError) add('error', `Forward ${number} listen port is invalid`, portError, { docs: 'port-forwarding', category: 'Forwarding' });
    if (forward.bind && forward.bind !== '*' && validateHostname(forward.bind.replace(/^\[|\]$/g, ''), { allowEmpty: true })) {
      add('warning', `Forward ${number} bind address looks invalid`, validateHostname(forward.bind.replace(/^\[|\]$/g, ''), { allowEmpty: true }), { docs: 'port-forwarding', category: 'Forwarding' });
    }
    if (forward.type !== 'dynamic') {
      const targetError = validateHostname(forward.targetHost, { allowEmpty: false });
      if (targetError) add('error', `Forward ${number} target host is invalid`, targetError, { docs: 'port-forwarding', category: 'Forwarding' });
      const targetPortError = validatePort(forward.targetPort, { allowEmpty: false, label: `Forward ${number} target port` });
      if (targetPortError) add('error', `Forward ${number} target port is invalid`, targetPortError, { docs: 'port-forwarding', category: 'Forwarding' });
    }
    if (forward.type === 'remote' && forward.bind && !isLoopbackBind(forward.bind)) {
      add('warning', `Reverse tunnel ${number} listens beyond loopback`, `The listener on the SSH server binds ${forward.bind}. That can expose a local service to the server’s network. Use 127.0.0.1 unless intentional.`, {
        docs: 'port-forwarding', category: 'Network exposure',
      });
    }
    if (forward.type !== 'remote' && forward.bind && !isLoopbackBind(forward.bind)) {
      add('warning', `Forward ${number} listens beyond loopback`, 'Other machines may be able to use this tunnel. Prefer 127.0.0.1.', { docs: 'port-forwarding', category: 'Network exposure' });
    }
  });

  if (options.forwardAgent) {
    add('warning', 'Agent forwarding is enabled', 'The remote side can use your local keys while the session is open. Prefer ProxyJump; forward the agent only to a trusted bastion for a specific task.', {
      docs: 'jump-hosts', category: 'Credential exposure',
    });
  }
  if (options.noShell && forwards.length === 0) {
    add('recommendation', '-N without any forward', 'No remote shell is requested and no tunnel is configured, so the connection has no session. Add a forward or clear -N.', {
      docs: 'port-forwarding', category: 'Operations',
    });
  }
  if (forwards.length > 0 && !options.exitOnForwardFailure) {
    add('recommendation', 'ExitOnForwardFailure is off', 'A script with tunnels should fail when a port cannot be bound instead of leaving a half-working session.', {
      docs: 'port-forwarding', category: 'Reliability',
    });
  }
  if (forwards.length > 0 && !options.serverAlive) {
    add('recommendation', 'Keepalive is off', 'Enable ServerAliveInterval for long-lived tunnels so dead links are detected.', {
      docs: 'troubleshooting', category: 'Reliability',
    });
  }
  if (!options.identitiesOnly && dest.identity) {
    add('recommendation', 'IdentitiesOnly is off', 'With an explicit key, IdentitiesOnly=yes avoids offering unrelated agent keys.', {
      docs: 'keys', category: 'Authentication',
    });
  }
  if (options.compression) {
    add('recommendation', 'Compression is enabled', 'Compression is usually unnecessary on modern links and has side-channel trade-offs.', {
      docs: 'hardening', category: 'Cryptography',
    });
  }
  if (options.persistent) {
    add('info', 'A reconnect loop will be generated', 'The script retries forever with a delay. Use a service manager or a bounded retry policy for production.', {
      docs: 'port-forwarding', category: 'Operations',
    });
  }

  return summarizeFindings(collector.findings);
}
