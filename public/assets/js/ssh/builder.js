/**
 * Connection and tunnel command builder.
 *
 * The builder produces argv arrays, then renders them with POSIX quoting. It
 * never builds a shell command by concatenating raw user text. Generated
 * scripts contain no credentials or private keys.
 */

import { createEmptyHost } from './parser.js';
import { renderHostBlock } from './renderer.js';
import { buildForwardSpec, forwardKindLabel } from './forwards.js';
import { sanitizeSingleLine } from './tokenizer.js';
import {
  argvToCommand,
  argvToScriptLines,
  commentLine,
  safeFilename,
  shellQuote,
} from './shell.js';

const DEFAULT_OPTIONS = Object.freeze({
  identitiesOnly: true,
  exitOnForwardFailure: true,
  forwardAgent: false,
  serverAlive: true,
  compression: false,
  noShell: false,
  tty: false,
  verbose: false,
  persistent: false,
});

export function defaultConnection() {
  return {
    alias: '',
    mode: 'direct',
    destination: { host: '', port: '', user: '', identity: '' },
    jump: { host: '', port: '', user: '', identity: '' },
    tls: { gatewayHost: '', gatewayPort: '443', serverName: '', caFile: '', verify: true },
    proxyCommand: '',
    forwards: [],
    options: { ...DEFAULT_OPTIONS },
  };
}

function text(value) {
  return sanitizeSingleLine(value);
}

export function normalizeConnection(raw) {
  const base = defaultConnection();
  if (!raw || typeof raw !== 'object') return base;
  const result = {
    ...base,
    ...raw,
    destination: { ...base.destination, ...(raw.destination || {}) },
    jump: { ...base.jump, ...(raw.jump || {}) },
    tls: { ...base.tls, ...(raw.tls || {}) },
    options: { ...base.options, ...(raw.options || {}) },
    forwards: Array.isArray(raw.forwards)
      ? raw.forwards.map((forward) => ({
        id: String(forward.id || `forward-${Math.random().toString(36).slice(2)}`),
        type: ['local', 'remote', 'dynamic'].includes(forward.type) ? forward.type : 'local',
        bind: text(forward.bind),
        port: text(forward.port),
        targetHost: text(forward.targetHost),
        targetPort: text(forward.targetPort),
      }))
      : [],
  };
  if (!['direct', 'jump', 'tls', 'custom'].includes(result.mode)) result.mode = 'direct';
  for (const key of Object.keys(result.options)) {
    if (key === 'persistent' || key === 'noShell' || key === 'tty' || key === 'verbose'
      || key === 'identitiesOnly' || key === 'exitOnForwardFailure' || key === 'forwardAgent'
      || key === 'serverAlive' || key === 'compression') {
      result.options[key] = result.options[key] === true || result.options[key] === 'true';
    }
  }
  result.tls.verify = result.tls.verify !== false && result.tls.verify !== 'false';
  return result;
}

export function newForward(type = 'local') {
  return {
    id: `forward-${Math.random().toString(36).slice(2, 10)}`,
    type,
    bind: '127.0.0.1',
    port: type === 'remote' ? '8080' : type === 'dynamic' ? '1080' : '8080',
    targetHost: type === 'dynamic' ? '' : 'localhost',
    targetPort: type === 'dynamic' ? '' : '80',
  };
}

export function isIpAddress(value) {
  const host = text(value).replace(/^\[|\]$/g, '');
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return true;
  return host.includes(':') && /^[0-9A-Fa-f:.%]+$/.test(host);
}

export function formatHostPort(host, port) {
  const cleanHost = text(host);
  const cleanPort = text(port);
  const bracketed = cleanHost.includes(':') && !cleanHost.startsWith('[') ? `[${cleanHost}]` : cleanHost;
  return cleanPort ? `${bracketed}:${cleanPort}` : bracketed;
}

export function buildJumpSpec(jump) {
  const host = text(jump.host);
  const user = text(jump.user);
  const port = text(jump.port);
  const target = formatHostPort(host, port && port !== '22' ? port : '');
  return user ? `${user}@${target}` : target;
}

/** Verified OpenSSL s_client ProxyCommand for SSH-over-TLS. */
export function buildTlsProxyCommand(tls) {
  const gatewayHost = text(tls.gatewayHost);
  const gatewayPort = text(tls.gatewayPort || '443');
  const serverName = text(tls.serverName || tls.gatewayHost);
  const caFile = text(tls.caFile);
  const verify = tls.verify !== false;
  const connect = formatHostPort(gatewayHost, gatewayPort);
  const parts = ['openssl', 's_client', '-quiet', '-connect', shellQuote(connect)];
  if (serverName) parts.push('-servername', shellQuote(serverName));
  if (caFile) parts.push('-CAfile', shellQuote(caFile));
  if (verify) {
    parts.push('-verify_return_error');
    if (isIpAddress(serverName)) parts.push('-verify_ip', shellQuote(serverName.replace(/^\[|\]$/g, '')));
    else if (serverName) parts.push('-verify_hostname', shellQuote(serverName));
  }
  return parts.join(' ');
}

/** Nested-ssh transport used when the jump hop needs an explicit key. */
export function buildJumpProxyCommand(jump) {
  const identity = text(jump.identity);
  const user = text(jump.user);
  const host = text(jump.host);
  const port = text(jump.port);
  const destination = `${user ? `${user}@` : ''}${host}`;
  const parts = ['ssh', '-W', shellQuote('%h:%p')];
  if (port && port !== '22') parts.push('-p', shellQuote(port));
  if (identity) parts.push('-i', shellQuote(identity), '-o', shellQuote('IdentitiesOnly=yes'));
  parts.push(shellQuote(destination));
  return parts.join(' ');
}

function destinationString(state) {
  const host = text(state.destination.host);
  const user = text(state.destination.user);
  const bracketed = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  return user ? `${user}@${bracketed}` : bracketed;
}

function addOption(args, explanation, option, reason) {
  args.push('-o', option);
  explanation.push({ args: ['-o', option], reason });
}

/**
 * Build ssh argv plus a human explanation for every generated option.
 * @returns {{args: string[], explanation: object[], destination: string, oneLiner: string}}
 */
export function buildSshInvocation(stateInput) {
  const state = normalizeConnection(stateInput);
  const args = [];
  const explanation = [];
  const dest = state.destination;

  const port = text(dest.port);
  if (port && port !== '22') {
    args.push('-p', port);
    explanation.push({ args: ['-p', port], reason: `Connect to TCP port ${port} on the destination.` });
  }
  const identity = text(dest.identity);
  if (identity) {
    args.push('-i', identity);
    explanation.push({ args: ['-i', identity], reason: 'Offer this private key file. The path is stored, never the key itself.' });
  }

  if (state.mode === 'jump') {
    if (text(state.jump.identity)) {
      const proxy = buildJumpProxyCommand(state.jump);
      addOption(args, explanation, `ProxyCommand=${proxy}`, 'Reach the destination through a nested ssh jump. A per-hop identity requires ssh -W rather than ProxyJump.');
    } else {
      const jump = buildJumpSpec(state.jump);
      if (jump) {
        args.push('-J', jump);
        explanation.push({ args: ['-J', jump], reason: 'Open the TCP session through this jump host. The SSH connection remains end-to-end between you and the destination.' });
      }
    }
  } else if (state.mode === 'tls') {
    const proxy = buildTlsProxyCommand(state.tls);
    addOption(args, explanation, `ProxyCommand=${proxy}`, state.tls.verify === false
      ? 'Wrap SSH in TLS. Certificate verification is disabled in this draft — fix the certificate instead of leaving it off.'
      : 'Wrap SSH in TLS and verify the gateway certificate and hostname before trusting the transport.');
  } else if (state.mode === 'custom') {
    const proxy = text(state.proxyCommand);
    if (proxy) addOption(args, explanation, `ProxyCommand=${proxy}`, 'Run this local transport command; its stdin/stdout become the SSH connection. Treat it as executable code.');
  }

  if (state.options.identitiesOnly) {
    addOption(args, explanation, 'IdentitiesOnly=yes', 'Only offer configured keys, not every key loaded in the agent.');
  }
  if (state.options.exitOnForwardFailure) {
    addOption(args, explanation, 'ExitOnForwardFailure=yes', 'Abort if a requested tunnel cannot bind instead of leaving a partial session.');
  }
  if (state.options.forwardAgent) {
    addOption(args, explanation, 'ForwardAgent=yes', 'Expose the local ssh-agent to the remote host for this session. This is a credential risk.');
  }
  if (state.options.serverAlive) {
    addOption(args, explanation, 'ServerAliveInterval=30', 'Send an SSH keepalive every 30 seconds so dead links are detected.');
    addOption(args, explanation, 'ServerAliveCountMax=3', 'Disconnect after three unanswered keepalives.');
  }
  if (state.options.compression) {
    addOption(args, explanation, 'Compression=yes', 'Compress the SSH stream. Usually unnecessary; review the side-channel trade-off.');
  }

  for (const forward of state.forwards) {
    const spec = buildForwardSpec(forward);
    const flag = forward.type === 'remote' ? '-R' : forward.type === 'dynamic' ? '-D' : '-L';
    args.push(flag, spec);
    explanation.push({
      args: [flag, spec],
      reason: forward.type === 'remote'
        ? `Open ${forward.bind || 'the default bind'}:${forward.port} on the SSH server and forward it to ${forward.targetHost}:${forward.targetPort} on this machine.`
        : forward.type === 'dynamic'
          ? `Run a SOCKS5 proxy on ${forward.bind || 'the default bind'}:${forward.port}; traffic exits from the SSH server.`
          : `Open ${forward.bind || 'the default bind'}:${forward.port} locally and forward it through SSH to ${forward.targetHost}:${forward.targetPort}.`,
    });
  }

  if (state.options.noShell) {
    args.push('-N');
    explanation.push({ args: ['-N'], reason: 'Do not open a remote shell; keep the connection only for forwarding.' });
  }
  if (state.options.tty) {
    args.push('-t');
    explanation.push({ args: ['-t'], reason: 'Force pseudo-terminal allocation (useful for interactive sudo).' });
  }
  if (state.options.verbose) {
    args.push('-v');
    explanation.push({ args: ['-v'], reason: 'Verbose connection diagnostics. Do not include verbose logs in bug reports without redacting host details.' });
  }

  const destination = destinationString(state);
  args.push(destination);
  explanation.push({ args: [destination], reason: 'The destination SSH server. This argument comes after all options so it cannot be mistaken for one.' });

  return {
    args,
    explanation,
    destination,
    oneLiner: argvToCommand('ssh', args),
  };
}

function invocationWithPrefix(command, args, prefix) {
  const lines = argvToScriptLines(command, args);
  const split = lines.split('\n');
  split[0] = `${prefix}${split[0]}`;
  return split.join('\n');
}

/** Human-readable summary used in comments and the UI. */
export function connectionSummary(stateInput) {
  const state = normalizeConnection(stateInput);
  const destination = destinationString(state);
  const route = state.mode === 'jump'
    ? `via jump ${buildJumpSpec(state.jump) || '(missing)'}`
    : state.mode === 'tls'
      ? `via TLS gateway ${formatHostPort(state.tls.gatewayHost, state.tls.gatewayPort)}`
      : state.mode === 'custom'
        ? 'via custom ProxyCommand'
        : 'direct';
  const forwardCount = state.forwards.length;
  return [
    `Destination: ${destination || '(missing)'} (${route})`,
    `Forwards: ${forwardCount === 0 ? 'none' : `${forwardCount} rule${forwardCount === 1 ? '' : 's'}`}`,
    state.options.persistent ? 'Reconnect loop: enabled' : 'Reconnect loop: disabled',
  ];
}

export function buildScript(stateInput, { generatedAt = '' } = {}) {
  const state = normalizeConnection(stateInput);
  const invocation = buildSshInvocation(state);
  const lines = [
    '#!/bin/sh',
    '# SSH Workbench connection script',
    '# Review this file before running. It contains connection details, not credentials or private keys.',
    '#',
    ...connectionSummary(state).map(commentLine),
    '#',
    'set -eu',
    'umask 077',
    '',
    'command -v ssh >/dev/null 2>&1 || {',
    '  printf \'%s\\n\' \'ssh is not installed or not in PATH.\' >&2',
    '  exit 127',
    '}',
    '',
    ...(state.mode === 'tls'
      ? [
        'command -v openssl >/dev/null 2>&1 || {',
        '  printf \'%s\\n\' \'openssl is required for this TLS transport but was not found in PATH.\' >&2',
        '  exit 127',
        '}',
        '',
      ]
      : []),
  ];

  if (generatedAt) lines.splice(4, 0, commentLine(`Generated: ${generatedAt}`));

  if (state.options.persistent) {
    lines.push(
      'trap \'printf "\\nStopping.\\n" >&2; exit 0\' INT TERM',
      'while :; do',
      invocationWithPrefix('ssh', invocation.args, '  '),
      '  printf \'%s\\n\' \'ssh exited; reconnecting in 5s (Ctrl-C to stop).\' >&2',
      '  sleep "${SSH_WORKBENCH_RETRY_SECONDS:-5}"',
      'done',
    );
  } else {
    lines.push(invocationWithPrefix('ssh', invocation.args, 'exec '));
  }

  lines.push('');
  return lines.join('\n');
}

export function buildOneLiner(stateInput) {
  return buildSshInvocation(stateInput).oneLiner;
}

export function buildHostObject(stateInput) {
  const state = normalizeConnection(stateInput);
  const host = createEmptyHost(text(state.alias) || text(state.destination.host) || 'new-host');
  host.hostname = text(state.destination.host);
  host.user = text(state.destination.user);
  host.port = text(state.destination.port);
  host.identities = text(state.destination.identity) ? [text(state.destination.identity)] : [];
  host.identitiesOnly = state.options.identitiesOnly ? 'yes' : '';
  host.exitOnForwardFailure = state.options.exitOnForwardFailure ? 'yes' : '';
  host.forwardAgent = state.options.forwardAgent ? 'yes' : 'no';
  if (state.options.serverAlive) {
    host.serverAliveInterval = '30';
    host.serverAliveCountMax = '3';
  }
  if (state.options.compression) host.compression = 'yes';
  if (state.options.tty) host.requestTTY = 'force';
  if (state.mode === 'jump') {
    if (text(state.jump.identity)) host.proxyCommand = buildJumpProxyCommand(state.jump);
    else host.proxyJump = buildJumpSpec(state.jump);
  } else if (state.mode === 'tls') {
    host.proxyCommand = buildTlsProxyCommand(state.tls);
  } else if (state.mode === 'custom') {
    host.proxyCommand = text(state.proxyCommand);
  }
  host.localForwards = state.forwards.filter((forward) => forward.type === 'local').map(buildForwardSpec);
  host.remoteForwards = state.forwards.filter((forward) => forward.type === 'remote').map(buildForwardSpec);
  host.dynamicForwards = state.forwards.filter((forward) => forward.type === 'dynamic').map(buildForwardSpec);
  return host;
}

export function buildHostBlock(stateInput) {
  return renderHostBlock(buildHostObject(stateInput));
}

export function connectionFilename(stateInput) {
  const state = normalizeConnection(stateInput);
  const name = safeFilename(`ssh-${state.alias || state.destination.host || 'connection'}.sh`, 'ssh-connection.sh');
  return name.endsWith('.sh') ? name : `${name}.sh`;
}

export function forwardExplanation(forward) {
  return `${forwardKindLabel(forward.type)}: ${buildForwardSpec(forward)}`;
}
