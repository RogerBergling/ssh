import { esc, icon, pageHead } from '../ui.js';

export function renderSecurityPage(view) {
  view.innerHTML = `${pageHead({
    eyebrow: 'Security & privacy',
    title: 'A static page that never touches your servers.',
    lede: 'This is the security model in plain language: what stays in the browser, what the container can do, how generated commands are escaped, and which risks remain yours.',
    actions: `<a class="btn btn-ghost btn-sm" href="https://github.com/RogerBergling/ssh/blob/main/SECURITY.md" target="_blank" rel="noopener noreferrer">${icon('external')}Policy on GitHub</a>`,
  })}
  <div class="security-hero">
    <div class="security-hero-icon">${icon('shield')}</div>
    <div>
      <h2>Local-first by construction, not by promise</h2>
      <p>The container serves static HTML, CSS and JavaScript. There is no API, database, upload endpoint, authentication service or server-side config store. Parsing, generation, analysis and diagrams happen in your browser tab.</p>
    </div>
    <div class="security-facts">
      <span>${icon('check')}No third-party requests</span>
      <span>${icon('check')}No runtime dependencies</span>
      <span>${icon('check')}No write path</span>
    </div>
  </div>

  <div class="security-layout">
    <div class="security-main">
      <section class="panel-card">
        <div class="panel-card-head"><div><span class="eyebrow">Data flow</span><h2>Where your work lives</h2><p>All persistent data is in this browser profile under the app origin. The origin includes scheme, hostname and port.</p></div></div>
        <div class="table-scroll">
          <table class="learn-table">
            <thead><tr><th>Data</th><th>Location</th><th>Leaves the browser?</th></tr></thead>
            <tbody>
              <tr><td>Current ssh_config</td><td><code>localStorage</code> + memory</td><td>No</td></tr>
              <tr><td>Imported original for diff</td><td><code>localStorage</code></td><td>No</td></tr>
              <tr><td>Connection builder draft</td><td><code>localStorage</code></td><td>No</td></tr>
              <tr><td>Theme preference</td><td><code>localStorage</code></td><td>No</td></tr>
              <tr><td>Private keys</td><td>Never requested</td><td>No</td></tr>
              <tr><td>Analytics/telemetry</td><td>None</td><td>No</td></tr>
            </tbody>
          </table>
        </div>
        <div class="callout warn">${icon('warning')}<p><strong>localStorage is plaintext.</strong> Anyone with access to this browser profile and origin can read the saved config and connection draft. On a shared machine, use a private window and clear site data afterwards. Do not store secrets in comments or hostnames.</p></div>
      </section>

      <section class="panel-card">
        <div class="panel-card-head"><div><span class="eyebrow">Imported content</span><h2>An ssh_config is data, until you deploy it</h2><p>The app parses config text; it does not execute it, connect to a host or fetch a ProxyCommand.</p></div></div>
        <ul class="security-list">
          <li><strong>Rendering is escaped.</strong> Config text, hostnames, option values and filenames are HTML-escaped before display. The Content-Security-Policy forbids inline scripts and external script/style/font sources.</li>
          <li><strong>Values are single-line.</strong> Renderers remove newlines and C0/C1 control characters so a value cannot become a new directive in the generated file.</li>
          <li><strong>Unknown directives are preserved.</strong> They are shown as advanced raw options and reported in analysis, not silently discarded.</li>
          <li><strong>Private key material is detected.</strong> If imported text contains a PEM/OpenSSH private key, the app raises an error and tells you to treat the key as exposed.</li>
          <li><strong>Shell metacharacters are not executed.</strong> Generated arguments are passed to <code>ssh</code> as an argv array and rendered with POSIX single-quote escaping; they are never concatenated into a shell command.</li>
        </ul>
        <div class="callout danger">${icon('warning')}<p><strong>The generated file still runs code.</strong> <code>ProxyCommand</code>, <code>LocalCommand</code> and downloaded scripts execute on your machine when you use them. Review before running, especially after importing a config from someone else.</p></div>
      </section>

      <section class="panel-card">
        <div class="panel-card-head"><div><span class="eyebrow">Generated connection</span><h2>What the builder does to keep commands predictable</h2><p>Security choices are defaults, not guarantees. You still verify the host, key permissions and server policy.</p></div></div>
        <div class="security-grid">
          <div class="security-item">${icon('check')}<div><strong>Strict validation</strong><span>Hostnames cannot start with “-” or contain control characters, shell metacharacters or spaces. Ports are range-checked.</span></div></div>
          <div class="security-item">${icon('check')}<div><strong>Quoted argv</strong><span>Every argument uses a POSIX single-quote routine, tested with hostile strings. The app never uses <code>eval</code>.</span></div></div>
          <div class="security-item">${icon('check')}<div><strong>TLS verification on</strong><span>The default OpenSSL ProxyCommand includes <code>-verify_return_error</code> and hostname/IP verification. Turning it off creates a blocking error and disables output actions.</span></div></div>
          <div class="security-item">${icon('check')}<div><strong>No insecure host-key defaults</strong><span>The app never injects <code>StrictHostKeyChecking=no</code> or writes known_hosts to <code>/dev/null</code>.</span></div></div>
          <div class="security-item">${icon('check')}<div><strong>Loopback-first forwards</strong><span>New forwards bind 127.0.0.1. Wildcard or non-loopback binds and remote-forward exposure are called out.</span></div></div>
          <div class="security-item">${icon('check')}<div><strong>No credential capture</strong><span>There is no field for passwords, passphrases or private key contents. The scripts contain connection metadata only.</span></div></div>
        </div>
      </section>

      <section class="panel-card">
        <div class="panel-card-head"><div><span class="eyebrow">Deployment</span><h2>The server is a static file server</h2><p>The Python launcher has no write handler, no directory listing and no network access beyond serving files.</p></div></div>
        <ul class="security-list">
          <li>No built-in authentication or TLS. Run it on localhost or behind an HTTPS reverse proxy with authentication and access control.</li>
          <li>Binds <code>127.0.0.1</code> by default. Publishing it on <code>0.0.0.0</code> exposes an unauthenticated static app to the network.</li>
          <li>The Compose deployment is read-only, drops all Linux capabilities, sets <code>no-new-privileges</code>, does not mount the Docker socket and does not include Watchtower.</li>
          <li>Static assets are served with <code>no-store</code> caching so a stale build is less likely.</li>
          <li>Request logs are stripped of control characters and capped in length.</li>
        </ul>
      </section>

      <section class="panel-card">
        <div class="panel-card-head"><div><span class="eyebrow">Residual risk</span><h2>What this app cannot protect against</h2></div></div>
        <ul class="security-list">
          <li>A compromised browser profile, malicious extension or shared unlocked desktop. The app has no server-side secrets, but your saved config is readable there.</li>
          <li>A stolen or weak private key. The app never sees the key and cannot verify its permissions or passphrase.</li>
          <li>A malicious or compromised SSH server, jump host or TLS gateway. Host-key verification and gateway certificate verification remain essential.</li>
          <li>A bad deployment. The app does not deploy config, reload sshd or test a live tunnel.</li>
          <li>An imported config that is later run. <code>ProxyCommand</code> and <code>LocalCommand</code> execute local code when OpenSSH uses them.</li>
          <li>Network policy. Wrapping SSH in TLS may violate a network owner’s rules even when it is technically possible.</li>
        </ul>
      </section>

      <section class="panel-card">
        <div class="panel-card-head"><div><span class="eyebrow">HTTP response</span><h2>Security headers</h2><p>Defined in <code>start.py</code> and checked by the smoke test.</p></div></div>
        <div class="table-scroll">
          <table class="learn-table">
            <thead><tr><th>Header</th><th>Value / why</th></tr></thead>
            <tbody>
              <tr><td><code>Content-Security-Policy</code></td><td><code>default-src 'self'</code>; scripts self only; no object, frame, form or external connections</td></tr>
              <tr><td><code>Referrer-Policy</code></td><td><code>no-referrer</code></td></tr>
              <tr><td><code>X-Frame-Options</code></td><td><code>DENY</code> plus <code>frame-ancestors 'none'</code></td></tr>
              <tr><td><code>X-Content-Type-Options</code></td><td><code>nosniff</code></td></tr>
              <tr><td><code>Cross-Origin-Opener-Policy</code></td><td><code>same-origin</code></td></tr>
              <tr><td><code>Cross-Origin-Resource-Policy</code></td><td><code>same-origin</code></td></tr>
              <tr><td><code>Cache-Control</code></td><td><code>no-store</code></td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>

    <aside class="security-side">
      <div class="panel-card security-side-card">
        <span class="eyebrow">Quick links</span>
        <a href="#/learn/keys">${icon('key')}Key handling</a>
        <a href="#/learn/known-hosts">${icon('shield')}Host verification</a>
        <a href="#/learn/ssh-over-tls">${icon('globe')}TLS transport risks</a>
        <a href="#/learn/port-forwarding">${icon('network')}Tunnel exposure</a>
        <a href="https://github.com/RogerBergling/ssh" target="_blank" rel="noopener noreferrer">${icon('external')}Source repository</a>
      </div>
      <div class="panel-card security-side-card">
        <span class="eyebrow">Reporting</span>
        <p>Do not open a public issue for a vulnerability. Follow the private reporting instructions in <code>SECURITY.md</code>.</p>
        <a class="btn btn-ghost btn-sm" href="https://github.com/RogerBergling/ssh/blob/main/SECURITY.md" target="_blank" rel="noopener noreferrer">${icon('external')}Read the policy</a>
      </div>
      <div class="panel-card security-side-card">
        <span class="eyebrow">Remember</span>
        <p>This is a config generator and teaching tool, not an SSH implementation. Validate with your OpenSSH version, keep backups, and do not treat a green score as a penetration test.</p>
      </div>
    </aside>
  </div>

  <div class="callout info">${icon('info')}<p><strong>No security theatre:</strong> the score is a heuristic for obvious mistakes. It cannot see file permissions, server-side policy, live host keys or the contents of included config files. A 100 does not mean “safe to deploy”.</p></div>`;
  return null;
}
