import { SAMPLES } from '../data/samples.js';
import {
  buildHostBlock,
  buildHostObject,
  buildOneLiner,
  buildScript,
  buildSshInvocation,
  buildTlsProxyCommand,
  connectionFilename,
  defaultConnection,
  newForward,
  normalizeConnection,
} from '../ssh/builder.js';
import { buildDrawioXml, diagramFilename, renderConnectionDiagram } from '../ssh/diagram.js';
import { hostLabel, parseSshConfig } from '../ssh/parser.js';
import { renderConfig } from '../ssh/renderer.js';
import { validateConnection } from '../ssh/validation.js';
import { getBuilderDraft, getConfig, saveBuilderDraft, saveConfig } from '../storage.js';
import {
  confirmDialog,
  copyText,
  debounce,
  downloadText,
  esc,
  icon,
  pageHead,
  scoreGauge,
  severityPill,
  toast,
} from '../ui.js';

let connection = null;
let outputTab = 'oneliner';

const saveDraftSoon = debounce(() => persistDraft(), 250);

function persistDraft() {
  const result = saveBuilderDraft(connection);
  if (!result.ok) toast('Could not save the connection draft locally.', { tone: 'danger' });
  return result;
}

function setPath(object, path, value) {
  const parts = path.split('.');
  let target = object;
  for (let index = 0; index < parts.length - 1; index += 1) {
    target = target[parts[index]];
  }
  target[parts[parts.length - 1]] = value;
}

function routeLabel(mode) {
  return mode === 'tls' ? 'SSH over TLS' : mode === 'jump' ? 'Jump host' : mode === 'custom' ? 'Custom proxy' : 'Direct';
}

function modeCard(value, title, description, iconName) {
  return `<label class="mode-card ${connection.mode === value ? 'active' : ''}">
    <input type="radio" name="connection-mode" value="${value}" data-route-mode ${connection.mode === value ? 'checked' : ''}>
    <span class="mode-card-icon">${icon(iconName)}</span>
    <span class="mode-card-copy"><strong>${esc(title)}</strong><small>${esc(description)}</small></span>
    <span class="mode-check">${icon('check')}</span>
  </label>`;
}

function renderRouteFields() {
  if (connection.mode === 'jump') {
    return `<div class="route-panel">
      <div class="route-panel-head">${icon('route')}<div><strong>Jump host</strong><p>The session stays end-to-end between you and the destination. The jump host relays encrypted bytes.</p></div></div>
      <div class="form-grid">
        <label class="field"><span class="field-label">Jump host</span><input data-conn-path="jump.host" value="${esc(connection.jump.host)}" placeholder="jump.example.com" spellcheck="false"><small class="field-help">Required. DNS name or IP reachable from your machine.</small></label>
        <label class="field"><span class="field-label">Jump port</span><input type="number" min="1" max="65535" data-conn-path="jump.port" value="${esc(connection.jump.port)}" placeholder="22"><small class="field-help">Leave empty for 22.</small></label>
        <label class="field"><span class="field-label">Jump user</span><input data-conn-path="jump.user" value="${esc(connection.jump.user)}" placeholder="roger" spellcheck="false"><small class="field-help">Optional. Uses your normal ssh config unless set.</small></label>
        <label class="field"><span class="field-label">Jump key (optional)</span><input data-conn-path="jump.identity" value="${esc(connection.jump.identity)}" placeholder="~/.ssh/id_ed25519_jump" spellcheck="false"><small class="field-help">If set, the builder uses a nested ssh ProxyCommand because ProxyJump has no per-hop key option.</small></label>
      </div>
      <div class="callout info">${icon('info')}<p>Keep a <code>Host jump</code> block with its key and <code>IdentitiesOnly yes</code> in your config. That is simpler than a nested command. The builder supports the nested form when you need one explicit file.</p></div>
    </div>`;
  }
  if (connection.mode === 'tls') {
    const proxy = buildTlsProxyCommand(connection.tls);
    return `<div class="route-panel">
      <div class="route-panel-head">${icon('globe')}<div><strong>SSH over TLS</strong><p>TLS terminates at a gateway (socat, HAProxy, nginx stream or a TLS component behind sslh). SSH still verifies the destination host key inside the tunnel.</p></div></div>
      <div class="form-grid">
        <label class="field"><span class="field-label">TLS gateway host</span><input data-conn-path="tls.gatewayHost" value="${esc(connection.tls.gatewayHost)}" placeholder="ssh.edge.example.com" spellcheck="false"><small class="field-help">The host that terminates TLS on 443. Not necessarily the SSH destination.</small></label>
        <label class="field"><span class="field-label">TLS port</span><input type="number" min="1" max="65535" data-conn-path="tls.gatewayPort" value="${esc(connection.tls.gatewayPort)}" placeholder="443"><small class="field-help">443 is typical, but any port works.</small></label>
        <label class="field"><span class="field-label">TLS server name (SNI / certificate name)</span><input data-conn-path="tls.serverName" value="${esc(connection.tls.serverName)}" placeholder="ssh.edge.example.com" spellcheck="false"><small class="field-help">Defaults to the gateway host. For an IP certificate, set the IP or leave empty.</small></label>
        <label class="field"><span class="field-label">Private CA file (optional)</span><input data-conn-path="tls.caFile" value="${esc(connection.tls.caFile)}" placeholder="/etc/ssl/certs/private-ca.pem" spellcheck="false"><small class="field-help">Passed to <code>openssl s_client -CAfile</code> for a private certificate authority. Leave empty for the system trust store.</small></label>
        <label class="field checkbox-field span-2"><input type="checkbox" data-conn-path="tls.verify" ${connection.tls.verify ? 'checked' : ''}><span>Verify the TLS certificate and hostname</span><small class="field-help">Keep enabled. Disabling it lets anyone who can intercept the connection impersonate the gateway.</small></label>
      </div>
      <div class="route-preview">
        <span class="route-preview-label">Generated ProxyCommand</span>
        <code>${esc(proxy)}</code>
      </div>
      ${!connection.tls.verify ? `<div class="callout danger">${icon('warning')}<p><strong>TLS verification is off.</strong> The builder will warn and the output buttons stay disabled while this is an error. Fix the certificate/CA path instead of disabling verification.</p></div>` : ''}
      <div class="callout warn">${icon('warning')}<p><strong>The TLS gateway can see the decrypted SSH stream.</strong> It cannot read SSH authentication or session contents, but it can observe and block metadata. Use a gateway you trust and keep its certificate valid.</p></div>
    </div>`;
  }
  if (connection.mode === 'custom') {
    return `<div class="route-panel">
      <div class="route-panel-head">${icon('code')}<div><strong>Custom ProxyCommand</strong><p>Provide a local command whose stdin/stdout carry the SSH transport. This runs through your shell.</p></div></div>
      <label class="field">
        <span class="field-label">ProxyCommand</span>
        <textarea rows="4" data-conn-path="proxyCommand" spellcheck="false" placeholder="cloudflared access ssh --hostname ssh.example.com">${esc(connection.proxyCommand)}</textarea>
        <small class="field-help">Only use commands you understand. The outer shell quoting is handled, but the command itself is executable code.</small>
      </label>
      <div class="callout warn">${icon('warning')}<p>Custom transports can silently remove host verification or add credentials. Review the command and test it separately.</p></div>
    </div>`;
  }
  return `<div class="route-panel direct-panel">
    <div class="route-panel-head">${icon('arrow')}<div><strong>Direct connection</strong><p>Your client connects to the destination’s SSH port. No bastion or extra transport.</p></div></div>
    <div class="callout info">${icon('info')}<p>Use a jump host or TLS transport if the destination is not directly reachable. Keep this simple path for ordinary hosts.</p></div>
  </div>`;
}

function renderForwardRow(forward, index) {
  const dynamic = forward.type === 'dynamic';
  return `<div class="forward-row" data-forward-row="${index}">
    <div class="forward-row-head">
      <select data-forward-index="${index}" data-forward-field="type" aria-label="Forward type">
        <option value="local" ${forward.type === 'local' ? 'selected' : ''}>Local (-L)</option>
        <option value="remote" ${forward.type === 'remote' ? 'selected' : ''}>Remote (-R)</option>
        <option value="dynamic" ${forward.type === 'dynamic' ? 'selected' : ''}>SOCKS (-D)</option>
      </select>
      <span class="forward-summary">${dynamic ? 'local SOCKS proxy' : forward.type === 'remote' ? 'reverse tunnel' : 'local tunnel'}</span>
      <button class="btn btn-icon btn-danger" type="button" data-action="remove-forward" data-index="${index}" title="Remove forward" aria-label="Remove forward">${icon('trash')}</button>
    </div>
    <div class="form-grid forward-grid">
      <label class="field"><span class="field-label">${forward.type === 'remote' ? 'Remote bind address' : 'Local bind address'}</span><input data-forward-index="${index}" data-forward-field="bind" value="${esc(forward.bind)}" placeholder="127.0.0.1" spellcheck="false"><small class="field-help">Use 127.0.0.1 unless you intentionally need other machines to reach the listener.</small></label>
      <label class="field"><span class="field-label">Listen port</span><input type="number" min="1" max="65535" data-forward-index="${index}" data-forward-field="port" value="${esc(forward.port)}" placeholder="8080"></label>
      ${dynamic ? `<div class="field span-2 muted-note">${icon('info')}SOCKS5 forwards arbitrary TCP. DNS leakage and UDP are not handled; for full network access use a VPN.</div>` : `<label class="field"><span class="field-label">Target host</span><input data-forward-index="${index}" data-forward-field="targetHost" value="${esc(forward.targetHost)}" placeholder="target.internal" spellcheck="false"><small class="field-help">Resolved from the ${forward.type === 'remote' ? 'client' : 'server'} side.</small></label>
      <label class="field"><span class="field-label">Target port</span><input type="number" min="1" max="65535" data-forward-index="${index}" data-forward-field="targetPort" value="${esc(forward.targetPort)}" placeholder="80"></label>`}
    </div>
  </div>`;
}

function renderForwards() {
  return `<div class="route-panel forwards-panel">
    <div class="route-panel-head">${icon('network')}<div><strong>Port forwarding</strong><p>Each rule is added to the command. Local and dynamic listeners are on your machine; a remote listener is on the SSH server.</p></div></div>
    <div class="forward-list">
      ${connection.forwards.length === 0 ? '<div class="repeater-empty">No forward rules. The connection will open a shell.</div>' : connection.forwards.map(renderForwardRow).join('')}
    </div>
    <div class="forward-add-row">
      <button class="btn btn-ghost btn-sm" type="button" data-action="add-forward" data-type="local">${icon('plus')}Local (-L)</button>
      <button class="btn btn-ghost btn-sm" type="button" data-action="add-forward" data-type="remote">${icon('plus')}Reverse (-R)</button>
      <button class="btn btn-ghost btn-sm" type="button" data-action="add-forward" data-type="dynamic">${icon('plus')}SOCKS (-D)</button>
      <span class="muted-note">${icon('info')}Enable <code>-N</code> below for a tunnel-only session.</span>
    </div>
    <div class="forward-presets">
      <span>Examples:</span>
      <button class="chip" type="button" data-forward-preset="rdp">Local RDP</button>
      <button class="chip" type="button" data-forward-preset="reverse-web">Reverse web</button>
      <button class="chip" type="button" data-forward-preset="socks">SOCKS proxy</button>
    </div>
  </div>`;
}

function renderOptions() {
  const options = [
    ['identitiesOnly', 'IdentitiesOnly=yes', 'Only offer the configured key, not every key in the agent.'],
    ['exitOnForwardFailure', 'ExitOnForwardFailure=yes', 'Fail the connection if a tunnel cannot bind.'],
    ['forwardAgent', 'ForwardAgent=yes', 'Expose the local agent to the remote host. A credential risk.'],
    ['serverAlive', 'ServerAliveInterval=30', 'Send SSH keepalives every 30 seconds.'],
    ['compression', 'Compression=yes', 'Compress the SSH stream. Usually unnecessary.'],
    ['noShell', 'No remote shell (-N)', 'Stay connected only for forwards. Recommended for tunnels.'],
    ['tty', 'Force TTY (-t)', 'Allocate a pseudo-terminal. Useful for interactive sudo.'],
    ['verbose', 'Verbose (-v)', 'Print connection diagnostics. Redact logs before sharing.'],
    ['persistent', 'Reconnect loop', 'Generate a script that restarts ssh after it exits.'],
  ];
  return `<div class="route-panel options-panel">
    <div class="route-panel-head">${icon('sliders')}<div><strong>Command options</strong><p>Each selected option is added as a documented argument. The output below explains every one.</p></div></div>
    <div class="option-toggle-grid">
      ${options.map(([key, label, help]) => `<label class="toggle-card ${connection.options[key] ? 'active' : ''}">
        <input type="checkbox" data-option="${key}" ${connection.options[key] ? 'checked' : ''}>
        <span class="toggle-box">${icon('check')}</span>
        <span><strong>${esc(label)}</strong><small>${esc(help)}</small></span>
      </label>`).join('')}
    </div>
    ${connection.options.forwardAgent ? `<div class="callout danger">${icon('warning')}<p><strong>Agent forwarding is enabled.</strong> A compromised remote account can use your keys while this session is open. Prefer ProxyJump or a one-off <code>ssh -A</code> command.</p></div>` : ''}
    ${connection.options.persistent ? `<div class="callout warn">${icon('warning')}<p><strong>A reconnect loop will be generated.</strong> It retries forever. Use a service manager or a bounded retry policy in production and alert when the tunnel is down.</p></div>` : ''}
  </div>`;
}

function renderBuilderForm() {
  return `<form class="builder-form" autocomplete="off">
    <section class="builder-section">
      <div class="builder-section-head"><span class="builder-step">01</span><div><h2>Destination</h2><p>The server you ultimately want to reach.</p></div></div>
      <div class="form-grid">
        <label class="field"><span class="field-label">HostName <span class="required-dot">*</span></span><input data-conn-path="destination.host" value="${esc(connection.destination.host)}" placeholder="app.example.internal" spellcheck="false"><small class="field-help">DNS name or IP. Never start with “-”.</small></label>
        <label class="field"><span class="field-label">Port</span><input type="number" min="1" max="65535" data-conn-path="destination.port" value="${esc(connection.destination.port)}" placeholder="22"><small class="field-help">Leave empty for 22.</small></label>
        <label class="field"><span class="field-label">User</span><input data-conn-path="destination.user" value="${esc(connection.destination.user)}" placeholder="deploy" spellcheck="false"><small class="field-help">Remote login name.</small></label>
        <label class="field"><span class="field-label">IdentityFile</span><input data-conn-path="destination.identity" value="${esc(connection.destination.identity)}" placeholder="~/.ssh/id_ed25519" list="connection-key-suggestions" spellcheck="false"><small class="field-help">Path only. Never paste the private key.</small></label>
        <label class="field span-2"><span class="field-label">Host alias for the config snippet</span><input data-conn-path="alias" value="${esc(connection.alias)}" placeholder="app-tunnel" spellcheck="false"><small class="field-help">Used by “Send to config studio” and the generated Host block. Defaults to the destination host.</small></label>
      </div>
      <datalist id="connection-key-suggestions">
        <option value="~/.ssh/id_ed25519"></option>
        <option value="~/.ssh/id_ed25519_sk"></option>
        <option value="~/.ssh/id_ecdsa"></option>
      </datalist>
      <details class="inline-details">
        <summary>${icon('key')}How key authentication works</summary>
        <div>
          <p>Your private key signs a challenge; the server verifies the signature with the matching public key in <code>authorized_keys</code>. The private key never crosses the network and must never be pasted here.</p>
          <ol>
            <li><code>ssh-keygen -t ed25519 -a 100 -C "you@example.com"</code> creates a private and public key.</li>
            <li><code>ssh-copy-id -i ~/.ssh/id_ed25519.pub user@server</code> installs only the public key.</li>
            <li><code>IdentityFile ~/.ssh/id_ed25519</code> points ssh at the private key; <code>IdentitiesOnly yes</code> keeps key selection deterministic.</li>
          </ol>
          <a href="#/learn/keys">Full key guide ${icon('arrow')}</a>
        </div>
      </details>
    </section>

    <section class="builder-section">
      <div class="builder-section-head"><span class="builder-step">02</span><div><h2>Route</h2><p>Direct, through a bastion, wrapped in TLS, or via a custom transport.</p></div></div>
      <div class="mode-grid">
        ${modeCard('direct', 'Direct', 'Your machine reaches the destination.', 'arrow')}
        ${modeCard('jump', 'Jump host', 'Relay through an SSH bastion.', 'route')}
        ${modeCard('tls', 'SSH over TLS', 'Wrap SSH in a verified TLS transport.', 'globe')}
        ${modeCard('custom', 'Custom proxy', 'Use a local ProxyCommand.', 'code')}
      </div>
      ${renderRouteFields()}
    </section>

    <section class="builder-section">
      <div class="builder-section-head"><span class="builder-step">03</span><div><h2>Forwards</h2><p>Optional local, reverse and SOCKS tunnels.</p></div></div>
      ${renderForwards()}
    </section>

    <section class="builder-section">
      <div class="builder-section-head"><span class="builder-step">04</span><div><h2>Options</h2><p>Keep the default security choices unless you can explain the trade-off.</p></div></div>
      ${renderOptions()}
    </section>

    <div class="builder-bottom-actions">
      <button class="btn btn-ghost" type="button" data-action="reset-builder">${icon('reset')}Reset builder</button>
      <button class="btn btn-primary" type="button" data-action="send-to-config">${icon('sliders')}Send Host block to config studio</button>
    </div>
  </form>`;
}

function renderOutputPanes(invocation, findings) {
  const script = buildScript(connection, { generatedAt: new Date().toISOString() });
  const hostBlock = buildHostBlock(connection);
  const disabled = findings.blocking > 0 ? 'disabled' : '';
  return `<section class="output-card">
    <div class="output-card-head">
      <div><span class="eyebrow">Launch artifacts</span><h2>${esc(routeLabel(connection.mode))} to ${esc(connection.destination.host || 'a destination')}</h2></div>
      <span class="pill ${findings.blocking ? 'danger' : findings.counts.warning ? 'warn' : 'ok'}">${findings.blocking ? `${findings.blocking} blocking` : findings.counts.warning ? `${findings.counts.warning} review` : 'ready'}</span>
    </div>
    <div class="output-tabs" role="tablist" aria-label="Output format">
      <button class="tab" type="button" role="tab" data-output-tab="oneliner" aria-selected="${outputTab === 'oneliner'}">One-liner</button>
      <button class="tab" type="button" role="tab" data-output-tab="script" aria-selected="${outputTab === 'script'}">.sh script</button>
      <button class="tab" type="button" role="tab" data-output-tab="hostblock" aria-selected="${outputTab === 'hostblock'}">Host block</button>
    </div>
    <div class="output-pane" data-output-pane="oneliner" ${outputTab === 'oneliner' ? '' : 'hidden'}>
      <pre class="output-code" data-output-oneliner><code>${esc(invocation.oneLiner)}</code></pre>
      <div class="output-actions">
        <button class="btn btn-primary btn-sm" type="button" data-action="copy-oneliner" ${disabled}>${icon('copy')}Copy one-liner</button>
        <button class="btn btn-ghost btn-sm" type="button" data-action="copy-script" ${disabled}>${icon('copy')}Copy script</button>
        <button class="btn btn-ghost btn-sm" type="button" data-action="download-script" ${disabled}>${icon('download')}Download .sh</button>
      </div>
      <p class="output-note">The command is rendered from an argv array with POSIX single-quote escaping. Nothing is executed here.</p>
    </div>
    <div class="output-pane" data-output-pane="script" ${outputTab === 'script' ? '' : 'hidden'}>
      <pre class="output-code output-script" data-output-script><code>${esc(script)}</code></pre>
      <div class="output-actions">
        <button class="btn btn-primary btn-sm" type="button" data-action="download-script" ${disabled}>${icon('download')}Download ${esc(connectionFilename(connection))}</button>
        <button class="btn btn-ghost btn-sm" type="button" data-action="copy-script" ${disabled}>${icon('copy')}Copy script</button>
      </div>
      <p class="output-note">Review the script, then <code>chmod +x</code> it. It contains no private keys or passphrases. No credentials are generated.</p>
    </div>
    <div class="output-pane" data-output-pane="hostblock" ${outputTab === 'hostblock' ? '' : 'hidden'}>
      <pre class="output-code" data-output-hostblock><code>${esc(hostBlock)}</code></pre>
      <div class="output-actions">
        <button class="btn btn-primary btn-sm" type="button" data-action="copy-hostblock" ${disabled}>${icon('copy')}Copy Host block</button>
        <button class="btn btn-ghost btn-sm" type="button" data-action="send-to-config" ${disabled}>${icon('sliders')}Open in config studio</button>
      </div>
      <p class="output-note">This block can be pasted into <code>~/.ssh/config</code>. It uses the same values as the command, including the jump route and forwards.</p>
    </div>
    ${findings.blocking ? `<div class="callout danger">${icon('error')}<p><strong>Output actions are disabled while blocking errors exist.</strong> Fix the highlighted fields, then copy or download.</p></div>` : ''}
  </section>`;
}

function renderExplanation(invocation) {
  return `<section class="panel-card explanation-card">
    <div class="panel-card-head">
      <div><span class="eyebrow">Argument by argument</span><h2>What this command does</h2><p>Every generated flag is listed with its purpose. If you cannot explain a flag, remove it before running the command.</p></div>
    </div>
    <div class="explain-table">
      ${invocation.explanation.map((row) => `<div class="explain-row">
        <code>ssh ${esc(row.args.join(' '))}</code>
        <span>${esc(row.reason)}</span>
      </div>`).join('')}
    </div>
  </section>`;
}

function renderFindings(findings) {
  const sorted = [...findings.findings].sort((a, b) => (b.severity === 'error') - (a.severity === 'error'));
  return `<section class="panel-card connection-findings">
    <div class="panel-card-head">
      <div><span class="eyebrow">Connection review</span><h2>${esc(findings.status)}</h2><p>${findings.counts.error} error${findings.counts.error === 1 ? '' : 's'}, ${findings.counts.warning} warning${findings.counts.warning === 1 ? '' : 's'}, ${findings.counts.recommendation} recommendation${findings.counts.recommendation === 1 ? '' : 's'}.</p></div>
      ${scoreGauge(findings.score, findings.grade)}
    </div>
    ${sorted.length === 0 ? `<div class="callout ok">${icon('check')}<p>No findings for this draft. This does not test the live host, key permissions or server forwarding policy.</p></div>` : `<div class="compact-findings">
      ${sorted.map((finding) => `<div class="compact-finding severity-${esc(finding.severity)}">
        ${severityPill(finding.severity)}
        <div><strong>${esc(finding.title)}</strong><span>${esc(finding.detail)}</span></div>
        ${finding.docs ? `<a class="button-like" href="#/learn/${esc(finding.docs)}">Learn ${icon('arrow')}</a>` : ''}
      </div>`).join('')}
    </div>`}
  </section>`;
}

function renderDiagramCard() {
  return `<section class="panel-card diagram-card">
    <div class="panel-card-head">
      <div><span class="eyebrow">Connection map</span><h2>Watch the path, not just the command</h2><p>Solid lines are the SSH transport. Dashed lines are forwarding paths that travel inside it.</p></div>
      <div class="inline-actions">
        <button class="btn btn-ghost btn-sm" type="button" data-action="download-drawio">${icon('download')}Export .drawio</button>
      </div>
    </div>
    <div data-diagram-output>${renderConnectionDiagram(connection)}</div>
    <div class="diagram-legend">
      <span><i class="legend-line solid"></i>SSH transport</span>
      <span><i class="legend-line dashed"></i>Forwarding path</span>
      <span>${icon('lock')}The diagram is generated locally; no topology data is uploaded.</span>
    </div>
    <div class="callout info">${icon('info')}<p><strong>Trust boundary:</strong> a jump host relays encrypted SSH bytes; a TLS gateway terminates TLS and can see the SSH stream. Neither replaces SSH host-key verification.</p></div>
  </section>`;
}

function renderShell() {
  const invocation = buildSshInvocation(connection);
  const findings = validateConnection(connection);
  return `${pageHead({
    eyebrow: 'Connection & tunnel builder',
    title: 'Build the connection you can explain.',
    lede: 'Choose a route, add forwards, and get a reviewed one-liner, script, Host block and editable map. The builder quotes every shell argument and never asks for a private key.',
    actions: `<a class="btn btn-ghost btn-sm" href="#/config">${icon('sliders')}Config studio</a>
      <button class="btn btn-ghost btn-sm" type="button" data-action="load-tunnel-sample">${icon('book')}Tunnel example</button>
      <button class="btn btn-ghost btn-sm" type="button" data-action="reset-builder">${icon('reset')}Reset</button>`,
  })}
  <div class="builder-layout">
    <div class="builder-main">${renderBuilderForm()}</div>
    <aside class="builder-side">${renderOutputPanes(invocation, findings)}</aside>
  </div>
  <div class="builder-lower">
    ${renderDiagramCard()}
    ${renderExplanation(invocation)}
    ${renderFindings(findings)}
  </div>`;
}

function rebuildOutputs() {
  const invocation = buildSshInvocation(connection);
  const findings = validateConnection(connection);
  const oneLiner = document.querySelector('[data-output-oneliner]');
  if (oneLiner) oneLiner.innerHTML = `<code>${esc(invocation.oneLiner)}</code>`;
  const script = document.querySelector('[data-output-script]');
  if (script) script.innerHTML = `<code>${esc(buildScript(connection, { generatedAt: new Date().toISOString() }))}</code>`;
  const hostBlock = document.querySelector('[data-output-hostblock]');
  if (hostBlock) hostBlock.innerHTML = `<code>${esc(buildHostBlock(connection))}</code>`;
  const diagram = document.querySelector('[data-diagram-output]');
  if (diagram) diagram.innerHTML = renderConnectionDiagram(connection);
  const explanation = document.querySelector('.explanation-card');
  if (explanation) explanation.outerHTML = renderExplanation(invocation);
  const findingCard = document.querySelector('.connection-findings');
  if (findingCard) findingCard.outerHTML = renderFindings(findings);
  const disabled = findings.blocking > 0;
  document.querySelectorAll('[data-action="copy-oneliner"], [data-action="copy-script"], [data-action="download-script"], [data-action="copy-hostblock"], [data-action="send-to-config"]').forEach((button) => {
    button.disabled = disabled;
  });
  const heading = document.querySelector('.output-card-head h2');
  if (heading) heading.textContent = `${routeLabel(connection.mode)} to ${connection.destination.host || 'a destination'}`;
  const status = document.querySelector('.output-card-head .pill');
  if (status) {
    status.className = `pill ${findings.blocking ? 'danger' : findings.counts.warning ? 'warn' : 'ok'}`;
    status.textContent = findings.blocking ? `${findings.blocking} blocking` : findings.counts.warning ? `${findings.counts.warning} review` : 'ready';
  }
  const blockingCallout = document.querySelector('.output-card .callout.danger');
  if (blockingCallout) blockingCallout.remove();
  if (findings.blocking) {
    const card = document.querySelector('.output-card');
    if (card) card.insertAdjacentHTML('beforeend', `<div class="callout danger">${icon('error')}<p><strong>Output actions are disabled while blocking errors exist.</strong> Fix the highlighted fields, then copy or download.</p></div>`);
  }
}

function attachOutputTabs() {
  document.querySelectorAll('[data-output-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      outputTab = button.dataset.outputTab;
      document.querySelectorAll('[data-output-tab]').forEach((tab) => tab.setAttribute('aria-selected', String(tab === button)));
      document.querySelectorAll('[data-output-pane]').forEach((pane) => {
        pane.hidden = pane.dataset.outputPane !== outputTab;
      });
    });
  });
}

function setOutputTabAfterPaint() {
  document.querySelectorAll('[data-output-tab]').forEach((tab) => {
    tab.setAttribute('aria-selected', String(tab.dataset.outputTab === outputTab));
  });
  document.querySelectorAll('[data-output-pane]').forEach((pane) => {
    pane.hidden = pane.dataset.outputPane !== outputTab;
  });
}

function rerender() {
  document.getElementById('view').innerHTML = renderShell();
  attachEvents();
  setOutputTabAfterPaint();
}

function applyForwardPreset(kind) {
  if (kind === 'rdp') {
    connection.forwards.push({ ...newForward('local'), bind: '127.0.0.1', port: '3389', targetHost: '192.0.2.20', targetPort: '3389' });
  } else if (kind === 'reverse-web') {
    connection.forwards.push({ ...newForward('remote'), bind: '127.0.0.1', port: '8080', targetHost: 'localhost', targetPort: '80' });
  } else if (kind === 'socks') {
    connection.forwards.push({ ...newForward('dynamic'), bind: '127.0.0.1', port: '1080' });
  }
  persistDraft();
  rerender();
}

function addForward(type) {
  connection.forwards.push(newForward(type));
  persistDraft();
  rerender();
}

function removeForward(index) {
  connection.forwards.splice(index, 1);
  persistDraft();
  rerender();
}

function resetBuilder() {
  confirmDialog({
    title: 'Reset the connection builder?',
    message: 'All destination, route and forwarding fields will return to their defaults.',
    confirmLabel: 'Reset',
    tone: 'danger',
    details: ['The config studio document is not affected.'],
  }).then((ok) => {
    if (!ok) return;
    connection = defaultConnection();
    persistDraft();
    rerender();
    toast('Connection builder reset.', { tone: 'ok' });
  });
}

function loadTunnelSample() {
  const sample = SAMPLES.find((item) => item.id === 'tunnel-workhorse');
  if (!sample) return;
  connection = normalizeConnection({
    ...connection,
    alias: 'tunnel-lab',
    mode: 'jump',
    destination: { host: 'lab.example.internal', port: '22', user: 'roger', identity: '~/.ssh/id_ed25519' },
    jump: { host: 'jump.example.com', port: '22', user: 'roger', identity: '' },
    options: { ...connection.options, noShell: true },
  });
  if (!connection.forwards.some((forward) => forward.type === 'local' && forward.port === '3389')) {
    connection.forwards.push({ ...newForward('local'), port: '3389', targetHost: '192.0.2.20', targetPort: '3389' });
  }
  persistDraft();
  rerender();
  toast('Loaded a tunnel example. Change every example host before use.', { tone: 'ok' });
  void sample;
}

function sendToConfigStudio() {
  const findings = validateConnection(connection);
  if (findings.blocking > 0) {
    toast('Fix the blocking connection errors before sending a Host block.', { tone: 'danger' });
    return;
  }
  const host = buildHostObject(connection);
  const record = getConfig();
  const doc = record ? parseSshConfig(record.text) : parseSshConfig('');
  const alias = hostLabel(host).toLowerCase();
  const existingIndex = doc.hosts.findIndex((item) => item.aliases.split(/\s+/).some((pattern) => pattern.toLowerCase() === alias));
  const orders = [
    ...doc.hosts.map((item) => Number(item.order)).filter(Number.isFinite),
    ...doc.matchBlocks.map((block) => Number(block.order)).filter(Number.isFinite),
  ];
  host.order = existingIndex >= 0
    ? doc.hosts[existingIndex].order
    : (orders.length > 0 ? Math.max(...orders) + 1 : 0);
  const apply = () => {
    if (existingIndex >= 0) doc.hosts.splice(existingIndex, 1, host);
    else doc.hosts.push(host);
    const text = renderConfig(doc);
    saveConfig({ text, originalText: record?.originalText || '', filename: record?.filename || 'config' });
    toast(existingIndex >= 0 ? 'Host block replaced in the config studio.' : 'Host block added to the config studio.', { tone: 'ok' });
    location.hash = '#/config';
  };
  if (existingIndex >= 0) {
    confirmDialog({
      title: 'A Host with this alias already exists',
      message: `Replace the “${hostLabel(host)}” Host block in the config studio?`,
      confirmLabel: 'Replace Host block',
      tone: 'danger',
      details: ['Any structured edits to that Host block will be replaced by the builder output.', 'Other hosts and global directives are kept.'],
    }).then((ok) => {
      if (ok) apply();
    });
  } else {
    apply();
  }
}

function attachEvents() {
  document.querySelector('.builder-form')?.addEventListener('submit', (event) => event.preventDefault());

  document.querySelectorAll('[data-route-mode]').forEach((input) => {
    input.addEventListener('change', () => {
      if (!input.checked) return;
      connection.mode = input.value;
      persistDraft();
      rerender();
    });
  });

  document.querySelectorAll('[data-conn-path]').forEach((input) => {
    const handler = () => {
      const path = input.dataset.connPath;
      const value = input.type === 'checkbox' ? input.checked : input.value;
      setPath(connection, path, value);
      if (path === 'tls.verify' || path === 'tls.gatewayHost' || path === 'tls.gatewayPort' || path === 'tls.serverName' || path === 'tls.caFile' || path === 'proxyCommand') {
        // Conditional text is rendered in the route panel; refresh it without
        // stealing focus when the user is typing in that same panel.
        const preview = document.querySelector('.route-preview code');
        if (preview && path.startsWith('tls.')) preview.textContent = buildTlsProxyCommand(connection.tls);
      }
      rebuildOutputs();
      saveDraftSoon();
    };
    input.addEventListener('input', handler);
    input.addEventListener('change', () => {
      handler();
      persistDraft();
      if (input.dataset.connPath === 'tls.verify') rerender();
    });
  });

  document.querySelectorAll('[data-forward-index]').forEach((input) => {
    const handler = () => {
      const forward = connection.forwards[Number(input.dataset.forwardIndex)];
      if (!forward) return;
      forward[input.dataset.forwardField] = input.value;
      rebuildOutputs();
      saveDraftSoon();
    };
    input.addEventListener('input', handler);
    input.addEventListener('change', () => {
      handler();
      if (input.dataset.forwardField === 'type') {
        persistDraft();
        rerender();
        return;
      }
      persistDraft();
    });
  });

  document.querySelectorAll('[data-option]').forEach((input) => {
    input.addEventListener('change', () => {
      connection.options[input.dataset.option] = input.checked;
      input.closest('.toggle-card')?.classList.toggle('active', input.checked);
      rebuildOutputs();
      persistDraft();
    });
  });

  document.querySelectorAll('[data-action]').forEach((button) => {
    button.addEventListener('click', () => {
      switch (button.dataset.action) {
        case 'add-forward': addForward(button.dataset.type || 'local'); break;
        case 'remove-forward': removeForward(Number(button.dataset.index)); break;
        case 'reset-builder': resetBuilder(); break;
        case 'load-tunnel-sample': loadTunnelSample(); break;
        case 'send-to-config': sendToConfigStudio(); break;
        case 'copy-oneliner': copyText(buildOneLiner(connection), 'One-liner copied.'); break;
        case 'copy-script': copyText(buildScript(connection, { generatedAt: new Date().toISOString() }), 'Script copied.'); break;
        case 'download-script': downloadText(connectionFilename(connection), buildScript(connection, { generatedAt: new Date().toISOString() }), 'text/x-shellscript;charset=utf-8'); break;
        case 'copy-hostblock': copyText(buildHostBlock(connection), 'Host block copied.'); break;
        case 'download-drawio': downloadText(diagramFilename(connection), buildDrawioXml(connection, { name: `SSH ${connection.destination.host || 'connection'}` }), 'application/xml;charset=utf-8'); break;
        default: break;
      }
    });
  });

  document.querySelectorAll('[data-forward-preset]').forEach((button) => {
    button.addEventListener('click', () => applyForwardPreset(button.dataset.forwardPreset));
  });

  attachOutputTabs();
}

export function renderConnectPage(view) {
  const draft = getBuilderDraft();
  connection = normalizeConnection(draft || defaultConnection());
  view.innerHTML = renderShell();
  attachEvents();
  setOutputTabAfterPaint();
  persistDraft();
  return () => persistDraft();
}
