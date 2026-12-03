/**
 * Learning content. This is trusted, authored HTML in `html` fields; the
 * renderer escapes code and labels and never interpolates user input here.
 */

const p = (html) => ({ type: 'p', html });
const h2 = (text) => ({ type: 'h2', text });
const h3 = (text) => ({ type: 'h3', text });
const ul = (items) => ({ type: 'ul', items });
const ol = (items) => ({ type: 'ol', items });
const code = (label, text) => ({ type: 'code', label, text });
const callout = (tone, title, html) => ({ type: 'callout', tone, title, html });
const table = (headers, rows) => ({ type: 'table', headers, rows });
const steps = (items) => ({ type: 'steps', items });

export const LEARN_CATEGORIES = [
  'Fundamentals',
  'Keys and identity',
  'Routing',
  'Tunnels',
  'Hardening',
  'Operations',
];

export const LEARN_ARTICLES = [
  {
    slug: 'ssh-config-basics',
    title: 'The ssh_config file, explained',
    summary: 'What the client config does, which file wins, and how to read the effective configuration instead of guessing.',
    category: 'Fundamentals',
    level: 'Beginner',
    minutes: 7,
    related: ['hosts-and-patterns', 'keys'],
    blocks: [
      p('OpenSSH reads a <strong>client</strong> configuration file when you type <code>ssh</code>. It is not the server config. The client file decides which name, user, port, key and transport options your machine uses. The server file (<code>/etc/ssh/sshd_config</code>) decides what the daemon accepts. Both sides have to agree before a connection works.'),
      h2('Which file is read?'),
      table(['Path', 'Scope', 'Typical use'], [
        ['<code>~/.ssh/config</code>', 'Your user, this machine', 'Personal hosts, keys, jumps and tunnels'],
        ['<code>/etc/ssh/ssh_config</code>', 'Every user, this machine', 'Organisation-wide defaults'],
        ['<code>~/.ssh/config.d/*.conf</code>', 'Included files', 'Split large configs; loaded by <code>Include</code>'],
        ['command line <code>-o</code>', 'One invocation', 'Temporary override; highest practical precedence'],
      ]),
      p('A common mistake is editing <code>/etc/ssh/sshd_config</code> when you meant <code>~/.ssh/config</code>. The first changes how the server accepts logins. The second changes how your client connects.'),
      h2('The shape of a Host block'),
      code('~/.ssh/config', `HashKnownHosts yes
ServerAliveInterval 30

Host app
    HostName app.example.com
    User deploy
    Port 22
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes

Host jump
    HostName jump.example.com
    User roger
    IdentityFile ~/.ssh/id_ed25519_jump
    IdentitiesOnly yes

Host app-via-jump
    HostName app.example.internal
    User deploy
    ProxyJump jump
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes`),
      p('Options before the first <code>Host</code> or <code>Match</code> are global. Options inside a block apply when the block matches. Indentation is conventional, not semantic: OpenSSH parses the keyword, not the leading spaces. This editor always writes four spaces for readability.'),
      h2('First value wins'),
      p('For most options, OpenSSH uses the <strong>first</strong> value it obtains while reading the config in order. That is why specific Host blocks normally come before broad blocks such as <code>Host *</code>. If two matching blocks set <code>User</code>, the earlier one wins unless a command-line option overrides it.'),
      callout('warn', 'The order matters more than the indentation', 'Put the most specific hosts first and put <code>Host *</code> defaults last. Do not put a <code>HostName</code> in <code>Host *</code>; it would apply to every host that does not override it.'),
      h3('Bulk edits still follow these rules'),
      p('The config studio has a <strong>Bulk edit</strong> action. Applying a change to <em>every Host block</em> writes the value explicitly into each block. Applying it to <em>global defaults</em> writes one directive before the hosts. For most scalar options the global value is read first and therefore wins; <code>IdentityFile</code> and forwarding directives are additive instead. The preview tells you how many hosts will change, and one level of undo is available until you make another edit.'),
      h2('See what OpenSSH actually resolved'),
      p('You do not have to guess which value won. Ask the client to print the effective configuration for a host:'),
      code('Inspect effective values', `ssh -G app | less
ssh -G app | grep -E '^(hostname|user|port|identityfile|proxyjump) '`),
      p('<code>ssh -G</code> does not connect. It expands the config, including defaults and tokens. It is the safest way to check a change before relying on it.'),
      h2('Comments and secrets'),
      ul([
        'Comments are lines whose first non-space character is <code>#</code>. They are documentation, not encryption.',
        'Never put private key material, passphrases or tokens in ssh_config. Only paths and harmless names belong here.',
        'Protect the file: <code>chmod 600 ~/.ssh/config</code> and keep <code>~/.ssh</code> at <code>700</code>.',
        'A config file can run commands through <code>ProxyCommand</code>, <code>LocalCommand</code> and similar options. Treat an imported config as code.',
      ]),
      h2('Why this app renders instead of patch-editing'),
      p('A text editor keeps your comments exactly, but it cannot tell you that a duplicate <code>User</code> will be ignored or that a forward listens on all interfaces. This workbench parses the document, explains each option, validates risky values, and then renders a predictable file. Keep a copy of the original if comments and unusual formatting matter.'),
      callout('info', 'The authoritative check', 'Use <code>ssh -G host</code> and <code>ssh -v host</code> against your exact OpenSSH version. This app is an editor and teaching tool, not a replacement for OpenSSH.'),
    ],
  },
  {
    slug: 'hosts-and-patterns',
    title: 'Host patterns, precedence and Match',
    summary: 'How OpenSSH decides which block applies, why wildcard order matters, and when Match is the right tool.',
    category: 'Fundamentals',
    level: 'Beginner',
    minutes: 8,
    related: ['ssh-config-basics', 'jump-hosts'],
    blocks: [
      p('A <code>Host</code> line is a list of patterns. The command-line destination is matched against them. Patterns can contain <code>*</code> and <code>?</code>, character classes such as <code>[0-9]</code>, and negation with <code>!</code>.'),
      code('Patterns', `Host web1
Host web1 web2 web3
Host *.lab.example.internal
Host !db.lab.example.internal *.lab.example.internal
Host *`),
      h2('First matching value wins'),
      p('OpenSSH does not merge matching blocks into one “most specific wins” result. It reads the file in order and keeps the first value obtained for each option. A later block only contributes options that are still unset.'),
      code('Order changes the result', `# This User wins for web1 because it appears first.
Host web1
    User alice

Host *
    User bob

# For db1, alice does not match, so bob is used.`),
      p('This is surprising if you come from CSS or firewall rule engines. The practical rule is: put exceptions and specific hosts at the top, then broader patterns, then <code>Host *</code> at the very bottom.'),
      h2('Wildcard blocks are not a security boundary'),
      p('A wildcard block can make future hosts inherit a user, a jump host or a key. That is convenient, but it can also send a production host through a lab bastion or offer the wrong identity. Be explicit for production, and use <code>IdentitiesOnly yes</code> so the agent does not throw every key at the server.'),
      callout('warn', 'Do not put a destination in Host *', '<code>Host *</code> plus <code>HostName</code> means every unmatched name becomes that destination. Keep global blocks to safe defaults such as keepalives, hashing and authentication policy.'),
      h2('Match blocks'),
      p('<code>Match</code> can test the final hostname, user, original host, address and other conditions. It is more expressive than Host patterns, but it is also harder to reason about because the final hostname can change through canonicalisation.'),
      code('A Match example', `Match host *.example.com user deploy
    IdentityFile ~/.ssh/id_ed25519_deploy
    IdentitiesOnly yes

Match host db*.example.com
    ProxyJump dba-bastion`),
      p('This editor preserves Match blocks as raw text. It does not decompose them into controls, because silently rewriting a Match condition is more dangerous than showing it untouched. If you use Match, review the raw output and test with <code>ssh -G</code>.'),
      h2('Testing a pattern'),
      code('Check the chosen values', `ssh -G web1 | grep -E '^(hostname|user|proxyjump|identityfile) '
ssh -G db1 | grep -E '^(hostname|user|proxyjump) '`),
      p('If the result is not what you expect, move the block and test again. Duplicate patterns across blocks are one of the most common causes of “my config is ignored” problems.'),
    ],
  },
  {
    slug: 'keys',
    title: 'SSH keys: generation, agent and safe use',
    summary: 'How public-key authentication works, how to create and protect keys, and what the agent actually exposes.',
    category: 'Keys and identity',
    level: 'Beginner',
    minutes: 12,
    related: ['authorized-keys', 'known-hosts', 'certificates'],
    blocks: [
      p('SSH uses a key pair. The <strong>private</strong> key stays on the client. The <strong>public</strong> key is placed in the server’s <code>authorized_keys</code>. During login the server sends a challenge; the client signs it with the private key; the server verifies the signature with the public key. The private key never crosses the network.'),
      callout('danger', 'A private key is a credential, not a document', 'Anyone with the private key file and its passphrase can authenticate as you wherever the public key is trusted. Do not paste private keys into web forms, chat, tickets or config files.'),
      h2('Generate a key'),
      code('Ed25519, the modern default', `ssh-keygen -t ed25519 -a 100 -C "you@example.com"
# Creates:
#   ~/.ssh/id_ed25519       private — never share
#   ~/.ssh/id_ed25519.pub   public  — safe to copy`),
      p('Use a strong passphrase. The <code>-a 100</code> option increases the KDF work factor for the passphrase. You can change the passphrase later with <code>ssh-keygen -p -f ~/.ssh/id_ed25519</code>.'),
      table(['Type', 'When to use', 'Notes'], [
        ['Ed25519', 'Default choice', 'Small, fast, strong; supported by current OpenSSH'],
        ['ECDSA', 'Compatibility', 'Strong, but no clear advantage over Ed25519'],
        ['RSA 4096', 'Legacy servers', 'Use SHA-2 signatures; avoid old ssh-rsa/SHA-1'],
        ['Ed25519-SK / FIDO2', 'High-value accounts', 'Touch/PIN required; key material stays on the token'],
        ['SSH certificate', 'Fleets', 'CA-signed, short-lived identity; see the certificate article'],
      ]),
      h2('Copy the public key'),
      code('Install the public key', `ssh-copy-id -i ~/.ssh/id_ed25519.pub user@server.example.com
# Or manually append the .pub line to ~/.ssh/authorized_keys on the server.`),
      p('Only the <code>.pub</code> file goes to the server. If <code>ssh-copy-id</code> is unavailable, copy the public key text carefully; do not copy the private file and do not generate a key pair on the server for you to download.'),
      h2('File permissions'),
      code('Restrict local material', `chmod 700 ~/.ssh
chmod 600 ~/.ssh/config ~/.ssh/id_ed25519 ~/.ssh/known_hosts
chmod 644 ~/.ssh/id_ed25519.pub ~/.ssh/authorized_keys`),
      p('OpenSSH refuses private keys that other users can read. On the server, the home directory must not be group- or world-writable, and <code>authorized_keys</code> must not be writable by others.'),
      h2('What ssh-agent does'),
      p('The agent holds decrypted private keys in memory and performs signing on request. You unlock a key once, then use it for many sessions without typing the passphrase again. The agent socket is a local credential: if another process can talk to it, it can ask for signatures.'),
      code('Agent workflow', `eval "$(ssh-agent -s)"
ssh-add ~/.ssh/id_ed25519
ssh-add -l
ssh-add -D   # remove all identities`),
      p('<code>AddKeysToAgent confirm</code> asks before loading a key. Avoid <code>ssh-add -t 0</code> for long-lived keys; use a lifetime where the platform supports it. On desktops, the OS keychain integration can be more convenient, but it also changes where the unlocked key lives.'),
      callout('warn', 'Agent forwarding is not harmless', 'With <code>ForwardAgent yes</code>, the remote account can use your agent while the session is open. A compromised bastion can sign with your keys without stealing the key file. Prefer <code>ProxyJump</code>; when forwarding is unavoidable, restrict the host and keep the session short.'),
      h2('Why IdentitiesOnly matters'),
      p('By default the agent offers every loaded key to every server until one works or the server rejects too many attempts. That leaks which keys you hold and can produce “Too many authentication failures”.'),
      code('Make key choice explicit', `Host app
    IdentityFile ~/.ssh/id_ed25519_app
    IdentitiesOnly yes`),
      p('This makes the connection deterministic and auditable. The server still decides which public keys are authorized.'),
      h2('Rotation and recovery'),
      ol([
        'Create a new key pair; keep the old one until the new one works everywhere.',
        'Add the new public key to servers (or issue a new certificate).',
        'Test a fresh login with <code>ssh -i newkey -o IdentitiesOnly=yes</code>.',
        'Remove the old public key from servers and revoke its certificate if one exists.',
        'Destroy the old private key securely and update your agent/config.',
      ]),
      p('Keep an offline backup of a recovery key or use a hardware token. A single laptop key with no recovery path is an outage waiting to happen.'),
      h2('Fingerprints'),
      code('Identify a key', `ssh-keygen -lf ~/.ssh/id_ed25519.pub
ssh-keygen -lf ~/.ssh/id_ed25519.pub -E sha256`),
      p('Fingerprints identify public keys. Verify them through a trusted channel when enrolling a new server key or comparing a key someone sent you. A fingerprint is not a secret.'),
    ],
  },
  {
    slug: 'authorized-keys',
    title: 'The server side: authorized_keys and sshd',
    summary: 'What the server checks, how to restrict keys, and how to harden sshd without locking yourself out.',
    category: 'Keys and identity',
    level: 'Intermediate',
    minutes: 11,
    related: ['keys', 'hardening', 'certificates'],
    blocks: [
      p('On the server, <code>~/.ssh/authorized_keys</code> lists the public keys allowed to log in as that user. One key per line. The file is read after the server has decided which authentication methods are permitted.'),
      h2('Minimum permissions'),
      code('Server-side ownership', `chmod 700 ~/.ssh
chmod 600 ~/.ssh/authorized_keys
chmod go-w ~
ls -ld ~ ~/.ssh ~/.ssh/authorized_keys`),
      p('The exact rules depend on <code>StrictModes</code> in <code>sshd_config</code>, which is enabled by default. If the user’s home or <code>.ssh</code> is writable by others, the server may ignore the keys.'),
      h2('Restrict what a key can do'),
      p('Options at the start of an authorized_keys line constrain that key. They are enforced by sshd and are useful for automation accounts.'),
      code('Restricted automation key', `restrict,command="/usr/local/bin/backup-job",from="192.0.2.0/24" ssh-ed25519 AAAAC3... backup@example
# restrict disables forwarding, X11, agent and pty allocation.
# Add specific permissions back only if the job needs them.`),
      table(['Option', 'Effect'], [
        ['<code>from="..."</code>', 'Accept the key only from listed addresses'],
        ['<code>command="..."</code>', 'Force one command; ignores the client request'],
        ['<code>restrict</code>', 'Disable most features, then opt in with permit-* options'],
        ['<code>no-port-forwarding</code>', 'Block -L/-R/-D for this key'],
        ['<code>no-agent-forwarding</code>', 'Block agent forwarding for this key'],
        ['<code>no-pty</code>', 'No interactive terminal'],
        ['<code>expiry-time="YYYYMMDD"</code>', 'Expire the authorization automatically'],
      ]),
      h2('sshd settings that matter'),
      code('/etc/ssh/sshd_config', `PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
MaxAuthTries 3
LoginGraceTime 30
AllowAgentForwarding no
X11Forwarding no
AllowTcpForwarding local
ClientAliveInterval 300
ClientAliveCountMax 2`),
      p('These are examples, not a universal policy. A jump host may need remote forwarding; a build server may need a forced command; a laptop may need agent forwarding to a specific trusted host. Start from deny and grant only what the role needs.'),
      callout('danger', 'Do not test sshd changes in your only session', 'Keep an existing root or console session open. Validate with <code>sshd -t</code>, reload rather than restart, and confirm a new login before closing the old one.'),
      h2('Safe change sequence'),
      steps([
        { title: 'Validate syntax', html: 'Run <code>sshd -t</code>. A reload with a broken config can leave the daemon unable to accept new connections.' },
        { title: 'Keep a fallback', html: 'Keep a second session or out-of-band console open until a new login succeeds.' },
        { title: 'Reload', html: 'Use <code>systemctl reload sshd</code> (or the service name on your distribution). Existing sessions normally survive.' },
        { title: 'Verify from outside', html: 'Test key login, password rejection and the specific forwarding rules you intended. Check logs for the source address you expected.' },
      ]),
      h2('Keys are not the whole story'),
      p('A key can be stolen. Reduce the value of a stolen key with a passphrase, a hardware token, a short-lived certificate, source restrictions and least privilege. A server that accepts a key from anywhere with a shell as root is a high-value target even if the key is Ed25519.'),
    ],
  },
  {
    slug: 'known-hosts',
    title: 'known_hosts and host-key verification',
    summary: 'How SSH knows it is talking to the right server, what the scary warning means, and how to fix it without disabling security.',
    category: 'Keys and identity',
    level: 'Beginner',
    minutes: 9,
    related: ['keys', 'hardening', 'troubleshooting'],
    blocks: [
      p('SSH has two different trust problems. User authentication proves <em>you</em> to the server. Host-key verification proves <em>the server</em> to you. Without the second, an attacker on the network could impersonate the server and collect your password or relay your session.'),
      p('The server presents a host key. The first time you connect, ssh asks whether to trust it and stores it in <code>~/.ssh/known_hosts</code>. On later connections ssh compares the key. A change produces:'),
      code('The warning you must not ignore', `@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@
@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @
@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@`),
      h2('What changed?'),
      ul([
        'The server was reinstalled or its host keys were regenerated.',
        'DNS or load balancing now sends you to a different server.',
        'A cloud image rotates keys on rebuild.',
        'An attacker is intercepting the connection.',
      ]),
      p('Do not “fix” this by setting <code>StrictHostKeyChecking no</code> or <code>UserKnownHostsFile /dev/null</code>. Those options turn a warning into silent acceptance of an attacker. Verify the new fingerprint through a trusted channel (console, provider dashboard, configuration management) before removing the old key.'),
      code('Remove one host key after verification', `ssh-keygen -F app.example.com
ssh-keygen -R app.example.com
ssh app.example.com`),
      p('<code>ssh-keygen -R</code> removes the old entry and creates a backup file. Check the backup permissions if it contains sensitive hostnames.'),
      h2('Hashed entries'),
      p('<code>HashKnownHosts yes</code> stores hashed hostnames so a stolen <code>known_hosts</code> file does not reveal your infrastructure list. It makes manual editing less pleasant, but <code>ssh-keygen -F</code> still finds entries.'),
      h2('StrictHostKeyChecking values'),
      table(['Value', 'Behaviour', 'Use'], [
        ['<code>yes</code>', 'Refuse unknown or changed keys', 'High-assurance production'],
        ['<code>ask</code>', 'Prompt for unknown keys, refuse changes', 'Default interactive use'],
        ['<code>accept-new</code>', 'Trust first sight, refuse changes', 'Automation with a trusted enrolment path'],
        ['<code>no</code> / <code>off</code>', 'Accept any key', 'Never for real infrastructure'],
      ]),
      p('If you use <code>accept-new</code>, remember that the first connection is still trust-on-first-use. An attacker who gets there first wins. For high-value hosts, pre-enrol the key or use host certificates.'),
      h2('Other verification sources'),
      p('SSHFP DNS records and host certificates can provide stronger, scalable verification. <code>VerifyHostKeyDNS yes</code> uses SSHFP when the resolver returns DNSSEC-validated records. Host certificates signed by an SSH CA can be distributed with <code>@cert-authority</code> in known_hosts, avoiding per-host key prompts.'),
      callout('warn', 'ssh-keyscan is not verification', '<code>ssh-keyscan</code> collects a key; it does not prove the key is genuine. Compare the fingerprint with a trusted source before trusting the result.'),
    ],
  },
  {
    slug: 'jump-hosts',
    title: 'Jump hosts and ProxyJump',
    summary: 'Reach private networks without exposing SSH, and understand what the bastion can and cannot see.',
    category: 'Routing',
    level: 'Intermediate',
    minutes: 10,
    related: ['port-forwarding', 'ssh-over-tls', 'keys'],
    blocks: [
      p('A jump host (bastion) is an SSH server that can reach a network your laptop cannot. The modern way to use one is <code>ProxyJump</code>. It opens a TCP channel through the jump host, then performs a normal end-to-end SSH handshake with the final destination.'),
      code('Command line', `ssh -J roger@jump.example.com deploy@app.example.internal
ssh -J roger@jump.example.com:2222 deploy@app.example.internal`),
      code('In ssh_config', `Host jump
    HostName jump.example.com
    User roger
    IdentityFile ~/.ssh/id_ed25519_jump
    IdentitiesOnly yes

Host app
    HostName app.example.internal
    User deploy
    ProxyJump jump
    IdentityFile ~/.ssh/id_ed25519_app
    IdentitiesOnly yes`),
      h2('What the jump host sees'),
      p('The jump host sees that you connected and that it is relaying bytes to a destination address and port. The final SSH session is encrypted between your client and the destination, so the jump host cannot read passwords, commands or files. It can still observe metadata, block traffic, or impersonate the destination if your client does not verify the destination host key.'),
      p('This is why host-key verification matters even behind a bastion. If <code>StrictHostKeyChecking no</code> is set, a compromised bastion can present its own key and sit in the middle of the end-to-end session.'),
      h2('ProxyJump chains'),
      code('Two hops', `ssh -J alice@edge.example.com,bob@core.example.com app.example.internal`),
      p('OpenSSH connects to each hop in order and asks it to reach the next. Each hop needs to trust your authentication for its own login. The final host is authenticated separately.'),
      h2('ProxyJump vs ProxyCommand'),
      table(['Feature', 'ProxyJump (-J)', 'ProxyCommand'], [
        ['Typical use', 'SSH bastion', 'TLS, WebSocket, VPN helpers, legacy relays'],
        ['Per-hop key', 'Uses the jump host’s config/agent', 'Can embed a full ssh command with -i'],
        ['Readability', 'High', 'Lower; it is a shell command'],
        ['Attack surface', 'SSH and jump config', 'Whatever the command runs locally'],
      ]),
      p('If the jump server needs a specific key that is not in your agent, either define a <code>Host jump</code> block with its <code>IdentityFile</code> and use <code>ProxyJump jump</code>, or use a legacy ProxyCommand:'),
      code('Nested ssh transport', `Host app
    HostName app.example.internal
    User deploy
    ProxyCommand ssh -W %h:%p -i ~/.ssh/id_ed25519_jump roger@jump.example.com`),
      p('The nested form runs a second ssh process locally. It is useful, but it doubles the configuration and logging surface. Prefer a properly configured <code>ProxyJump</code> alias.'),
      h2('Agent forwarding is usually unnecessary'),
      p('People often enable <code>ForwardAgent yes</code> on the jump host so the final hop can use their key. That exposes the agent to the jump host. ProxyJump already lets the client authenticate directly to the final host, so the key does not need to be on the bastion or in its agent.'),
      callout('warn', 'Treat a bastion as a high-value host', 'It is internet-facing and can reach private systems. Patch it, restrict accounts, disable password auth, log access, and give each user their own key or certificate. Do not share a single root key.'),
    ],
  },
  {
    slug: 'port-forwarding',
    title: 'Port forwarding: -L, -R and -D',
    summary: 'Local, reverse and dynamic tunnels with the bind addresses, failure modes and security trade-offs that matter.',
    category: 'Tunnels',
    level: 'Intermediate',
    minutes: 13,
    related: ['jump-hosts', 'troubleshooting', 'hardening'],
    blocks: [
      p('SSH can carry TCP streams inside its encrypted connection. A forward has a listener on one side and a target on the other. The target is resolved and reached from the side where the SSH server sits, not from your laptop.'),
      h2('Local forward (-L)'),
      code('Local port 3389 → target reachable from the server', `ssh -N -L 127.0.0.1:3389:192.0.2.20:3389 roger@jump.example.com`),
      p('Your machine listens on <code>127.0.0.1:3389</code>. When a local program connects there, SSH sends the stream to the server; the server connects to <code>192.0.2.20:3389</code>. This is the classic “reach an internal RDP/HTTP/database service” tunnel.'),
      code('ssh_config equivalent', `Host rdp-lab
    HostName jump.example.com
    User roger
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes
    LocalForward 127.0.0.1:3389 192.0.2.20:3389
    ExitOnForwardFailure yes
    ServerAliveInterval 30
    ServerAliveCountMax 3`),
      callout('info', 'Config syntax has two arguments', 'The documented ssh_config form is <code>LocalForward 127.0.0.1:3389 192.0.2.20:3389</code>: listener first, target second. Older configs sometimes use the one-token <code>127.0.0.1:3389:192.0.2.20:3389</code> form. This editor accepts both and emits the two-argument form.'),
      h2('Reverse forward (-R)'),
      code('Remote port 9000 → service on your machine', `ssh -N -R 127.0.0.1:9000:localhost:9000 roger@lab.example.com`),
      p('The SSH server listens on its own <code>127.0.0.1:9000</code> and forwards connections back to <code>localhost:9000</code> on your machine. This is how a machine behind NAT can expose a service to a server without opening an inbound port at home.'),
      callout('warn', 'Reverse tunnels can expose private services', 'The bind address is on the remote side. If you bind <code>0.0.0.0</code> or use <code>GatewayPorts yes</code>, other machines may reach the tunnel. Prefer <code>127.0.0.1</code> and require an authenticated proxy in front of the service.'),
      h2('Dynamic forward (-D)'),
      code('SOCKS5 on localhost:1080', `ssh -N -D 127.0.0.1:1080 roger@lab.example.com`),
      p('A local SOCKS5 proxy sends each requested TCP connection through the SSH server. It is flexible, but it is not a full VPN: applications must support SOCKS, DNS behaviour varies, and UDP is not tunneled. For full network access, use a real VPN such as WireGuard.'),
      h2('Bind addresses and exposure'),
      table(['Bind value', 'Meaning', 'Risk'], [
        ['<code>127.0.0.1</code>', 'Loopback only', 'Lowest; recommended default'],
        ['<code>::1</code>', 'IPv6 loopback', 'Local only'],
        ['<code>0.0.0.0</code> / <code>::</code>', 'All interfaces', 'Other hosts can reach the listener'],
        ['<code>*</code>', 'Wildcard in ssh_config', 'Confirm semantics for the direction'],
        ['A specific LAN IP', 'One interface', 'Reachable from that network'],
      ]),
      h2('Make tunnels fail loudly'),
      p('A tunnel that silently fails to bind is worse than a failed connection: a local service may be down, or a reverse tunnel may be missing while the session appears healthy. Use:'),
      code('Tunnel reliability', `ExitOnForwardFailure yes
ServerAliveInterval 30
ServerAliveCountMax 3
TCPKeepAlive yes`),
      p('<code>-N</code> means “do not run a remote command” and is common for dedicated tunnels. Without <code>-N</code>, ssh also opens a shell, which is fine but less scriptable.'),
      h2('Local vs remote: a quick mental model'),
      code('Local forward', `[your service] → 127.0.0.1:PORT (you)
      → SSH tunnel →
          [target] (reachable from server)`),
      code('Remote forward', `[remote listener on server] → SSH tunnel →
      [target on your machine]`),
      h2('Server-side permissions'),
      p('The server can disable forwarding with <code>AllowTcpForwarding no</code>, or allow only local/remote direction. Root-owned remote ports may require privilege. A forwarding failure is often policy, not a broken tunnel. Check the client message and the server log.'),
      h2('Persistent tunnels'),
      p('A shell loop with <code>sleep</code> is easy but crude. For production, use a service manager with restart policy and logging, or a wrapper such as autossh. Bound the retries, rate-limit reconnects, and alert when the tunnel is down. Never embed credentials in a unit file that other users can read.'),
    ],
  },
  {
    slug: 'ssh-over-tls',
    title: 'SSH over TLS: sslh, socat, HAProxy and why 443',
    summary: 'How to wrap SSH in TLS, what the gateway can see, and how to verify the certificate instead of disabling checks.',
    category: 'Tunnels',
    level: 'Advanced',
    minutes: 14,
    related: ['jump-hosts', 'hardening', 'known-hosts'],
    blocks: [
      p('SSH-over-TLS means the SSH protocol runs inside a TLS connection. The client opens TLS to a gateway on port 443; the gateway terminates TLS and forwards the plaintext SSH stream to an sshd. SSH still performs its own authentication and host-key verification inside the TLS tunnel.'),
      p('Why do it? Some networks allow outbound 443 but block arbitrary TCP ports; a TLS-wrapped connection looks like HTTPS at the transport layer. That may be legitimate for your own infrastructure, but it can also violate a network policy. Check the rules before using it to cross a boundary you do not own.'),
      callout('warn', 'TLS does not replace SSH host-key verification', 'The TLS gateway can see the decrypted SSH stream. If you disable <code>StrictHostKeyChecking</code> because “TLS is encrypted”, you have removed the end-to-end server authentication and made the gateway a man-in-the-middle.'),
      h2('Who terminates TLS?'),
      table(['Component', 'What it does', 'Relevant detail'], [
        ['<code>sslh</code>', 'Multiplexes protocols on one port', 'Usually routes based on the first bytes; it does not terminate TLS by itself'],
        ['<code>socat</code>', 'Can terminate TLS with OPENSSL-LISTEN', 'Small and explicit; pair it with a certificate and a backend'],
        ['HAProxy', 'TCP/SSL frontend', 'Can terminate TLS and proxy to sshd; good observability'],
        ['nginx stream', 'TCP proxy with TLS module', 'Can terminate TLS in the stream module'],
        ['A TLS passthrough proxy', 'Routes encrypted bytes by SNI', 'The TLS endpoint is behind it; the proxy cannot read SSH'],
      ]),
      p('A typical chain is: <em>client → TLS 443 (socat/HAProxy terminates TLS) → sshd on 127.0.0.1:22</em>. If you use sslh, it can share 443 between a normal HTTPS server and the TLS terminator, or route TLS traffic by SNI.'),
      h2('Client: verified OpenSSL ProxyCommand'),
      code('ssh_config', `Host app-tls
    HostName app.example.internal
    User roger
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes
    ProxyCommand openssl s_client -quiet -connect ssh.edge.example.com:443 -servername ssh.edge.example.com -verify_return_error -verify_hostname ssh.edge.example.com`),
      p('The <code>-verify_return_error</code> flag makes certificate verification failures fatal. <code>-verify_hostname</code> checks the certificate name against the SNI hostname. Without both, the TLS layer may accept an impersonated gateway.'),
      p('If the gateway is addressed by IP and its certificate contains an IP SAN, use <code>-verify_ip</code> instead of <code>-verify_hostname</code>. If you use a private CA, pass its bundle with <code>-CAfile</code> (or configure the system trust store) rather than turning verification off. The connection builder has an optional private-CA path field for exactly this case.'),
      h2('Server: minimal socat terminator'),
      code('One possible server design', `socat OPENSSL-LISTEN:443,fork,reuseaddr,cert=/etc/ssl/private/gateway.pem,key=/etc/ssl/private/gateway.key TCP:127.0.0.1:22`),
      p('This forwards every TLS connection to the local sshd. Protect the private key, keep the gateway patched, and do not expose more than the SSH backend. The TLS certificate is for the gateway; the SSH host key is still the one that proves the destination server.'),
      h2('Server: HAProxy TCP/SSL frontend'),
      code('haproxy.cfg', `frontend ssh_tls
    bind :443 ssl crt /etc/haproxy/certs/gateway.pem
    mode tcp
    default_backend sshd

backend sshd
    mode tcp
    server sshd 127.0.0.1:22`),
      p('Use a certificate chain that clients trust. If you terminate TLS at HAProxy, HAProxy can read the SSH bytes after decryption; restrict access to the proxy config and logs.'),
      h2('Test the TLS layer separately'),
      code('Verify the gateway certificate', `openssl s_client -connect ssh.edge.example.com:443 -servername ssh.edge.example.com -verify_return_error -verify_hostname ssh.edge.example.com </dev/null
# Then test SSH through it:
ssh -o ProxyCommand="openssl s_client -quiet -connect ssh.edge.example.com:443 -servername ssh.edge.example.com -verify_return_error -verify_hostname ssh.edge.example.com" app-tls`),
      h2('Operational notes'),
      ul([
        'Keep the gateway certificate renewed; an expired certificate should fail, not be ignored.',
        'Timeouts at the TLS proxy can kill idle SSH sessions. Client keepalives help.',
        'HTTP/2 or ALPN settings are irrelevant to a raw SSH backend unless the proxy is explicitly configured for them.',
        'Do not expose an unauthenticated TLS terminator to the internet without rate limits and monitoring.',
        'Logging the gateway must not log SSH session contents. Metadata is still sensitive.',
      ]),
      callout('info', 'Prefer the simplest trusted transport', 'If a normal SSH bastion or WireGuard is available, it is usually easier to reason about. Use TLS wrapping for a specific network constraint, not as a default hardening layer.'),
    ],
  },
  {
    slug: 'hardening',
    title: 'SSH hardening: a layered checklist',
    summary: 'Client and server changes that reduce credential theft, brute force and lateral movement without breaking access.',
    category: 'Hardening',
    level: 'Intermediate',
    minutes: 13,
    related: ['keys', 'authorized-keys', 'known-hosts', 'certificates'],
    blocks: [
      p('SSH is usually the front door to a server. Hardening is not one setting; it is a set of layers: strong identity, least privilege, verified hosts, narrow network exposure, patching and monitoring. Change one layer at a time and keep a recovery path.'),
      h2('Client checklist'),
      ul([
        '<code>StrictHostKeyChecking yes</code> (or <code>accept-new</code> only with a trusted first-use path).',
        '<code>IdentitiesOnly yes</code> and an explicit <code>IdentityFile</code> for each host.',
        'No agent forwarding by default; use ProxyJump or a short, explicit forwarding session.',
        '<code>AddKeysToAgent confirm</code> rather than silently loading every key.',
        '<code>HashKnownHosts yes</code>.',
        '<code>PasswordAuthentication no</code> and <code>PreferredAuthentications publickey</code> for infrastructure.',
        'Keepalives on tunnels: <code>ServerAliveInterval 30</code>, <code>ServerAliveCountMax 3</code>.',
        'No X11 forwarding or trusted X11 unless required.',
        'Audit configs before importing them: <code>ProxyCommand</code> and <code>LocalCommand</code> execute local code.',
      ]),
      h2('Server checklist'),
      ul([
        'Public-key or certificate authentication only; disable password and keyboard-interactive auth where possible.',
        'No direct root login; use a named account with sudo or a controlled break-glass path.',
        '<code>AllowUsers</code> / <code>AllowGroups</code> or a certificate principal policy.',
        'Firewall to the management network or a bastion; changing the port is not a security boundary.',
        '<code>Restrict</code> automation keys; use forced commands and source restrictions.',
        'Disable unused features: X11 forwarding, agent forwarding, tun devices.',
        'Set <code>MaxAuthTries</code>, <code>LoginGraceTime</code> and connection limits.',
        'Patch OpenSSH and the OS; track advisories.',
        'Send authentication logs to a central system and alert on unusual sources.',
      ]),
      h2('Algorithms'),
      p('Modern OpenSSH defaults are good. If you pin algorithms, pin them deliberately and test compatibility. Avoid <code>ssh-rsa</code>/SHA-1, DH group1/group14-SHA1, 3DES and CBC ciphers. Prefer Ed25519, Curve25519, ChaCha20-Poly1305 and AES-GCM.'),
      code('Inspect what your client offers', `ssh -Q key
ssh -Q cipher
ssh -Q mac
ssh -Q kex
ssh -G app | grep -E '^(ciphers|macs|kexalgorithms|hostkeyalgorithms)'`),
      h2('MFA and hardware keys'),
      p('A second factor can be a FIDO2 security key (resident Ed25519-SK key with touch/PIN), a TOTP PAM module, or a certificate with a short lifetime. Hardware keys resist file theft; they do not help if a session is already authenticated and an attacker can use it.'),
      h2('Assume compromise'),
      p('A stolen laptop, a leaked key, or a compromised bastion should be containable. Use separate keys per role or environment, short certificate lifetimes, revocable permissions and logs that let you answer “which key, from where, to what?”. Do not reuse one global root key everywhere.'),
      callout('warn', 'Port changes and fail2ban are not authentication', 'Moving SSH to a high port reduces background noise and logs. It does not stop a targeted scan. Fail2ban reduces brute-force noise but does not fix a weak key or a stolen credential.'),
      h2('Validate before restart'),
      code('Safe server validation', `sshd -t
systemctl reload sshd
# Keep a second session open until a fresh login succeeds.`),
      p('Client-side validation is easier: use <code>ssh -G</code> to inspect effective values and <code>ssh -vv</code> with redacted output to understand an authentication or transport failure.'),
    ],
  },
  {
    slug: 'certificates',
    title: 'SSH certificates without the pain',
    summary: 'Replace per-server authorized_keys sprawl with a CA, principals and short-lived certificates.',
    category: 'Keys and identity',
    level: 'Advanced',
    minutes: 11,
    related: ['keys', 'authorized-keys', 'hardening'],
    blocks: [
      p('An SSH certificate is a public key plus a signed statement from a certificate authority (CA). Servers trust the CA once, then accept any user certificate signed by it that carries an allowed principal (username) and is still valid.'),
      p('This is not TLS. SSH certificates use their own format and are verified by OpenSSH. They solve the “copy a new public key to every server” problem and allow short lifetimes.'),
      h2('Create a CA'),
      code('Offline or tightly controlled CA', `ssh-keygen -t ed25519 -a 100 -f ssh_user_ca -C "user CA"
# Keep ssh_user_ca private and offline. Distribute ssh_user_ca.pub.`),
      h2('Issue a user certificate'),
      code('Short-lived certificate', `ssh-keygen -s ssh_user_ca \\
  -I "roger-$(date +%Y%m%d)" \\
  -n roger,deploy \\
  -V +8h \\
  ~/.ssh/id_ed25519.pub
# Produces ~/.ssh/id_ed25519-cert.pub`),
      p('The <code>-n</code> principals are the usernames the certificate may authenticate as. <code>-V +8h</code> sets an eight-hour validity window. Use <code>-V -5m:+8h</code> if clocks differ. Issue a fresh certificate rather than extending an old one.'),
      h2('Trust the CA on servers'),
      code('/etc/ssh/sshd_config', `TrustedUserCAKeys /etc/ssh/user_ca.pub
# Optional: restrict which principals a CA may certify
AuthorizedPrincipalsFile /etc/ssh/principals/%u`),
      p('A server with <code>TrustedUserCAKeys</code> accepts a valid certificate signed by that CA even if the user’s plain public key is not in <code>authorized_keys</code>. Keep the CA public key readable by sshd and the private CA key offline.'),
      h2('Host certificates'),
      p('You can also sign host keys, so clients trust a host CA instead of pinning every server key:'),
      code('Host certificate', `ssh-keygen -s ssh_host_ca -I "app1" -h -n app1.example.com -V +52w /etc/ssh/ssh_host_ed25519_key.pub
# Client known_hosts:
@cert-authority *.example.com ssh-ed25519 AAAA... host-ca`),
      p('Host certificates make key rotation and autoscaling much easier. They do not remove the need to protect the CA and verify principals.'),
      h2('Revocation and operations'),
      ul([
        'Prefer short lifetimes over revocation; a certificate that expires in hours has a small blast radius.',
        'Use a KRL (<code>ssh-keygen -k</code>) for emergency revocation and distribute it to servers.',
        'Log certificate IDs (<code>-I</code>) so an audit can connect a session to an issuance event.',
        'Separate user, host and per-environment CAs if your risk model calls for it.',
        'Do not put the CA private key on the same host as the SSH server or the CI runner that requests certificates unless that is your explicit trust boundary.',
      ]),
      callout('warn', 'A CA is a skeleton key', 'Compromise of the user CA private key lets an attacker mint identities. Keep it offline, require two-person control for use where possible, and rotate it with a planned migration.'),
    ],
  },
  {
    slug: 'troubleshooting',
    title: 'Troubleshooting SSH without weakening it',
    summary: 'A diagnostic order for authentication, host-key, jump, DNS and tunnel failures, plus the anti-patterns to avoid.',
    category: 'Operations',
    level: 'Intermediate',
    minutes: 12,
    related: ['known-hosts', 'port-forwarding', 'hardening'],
    blocks: [
      p('Most SSH failures fall into a few layers: DNS, TCP, host-key verification, user authentication, authorisation, and forwarding. Diagnose from the bottom up. Avoid “fixes” that disable a security check before you know which layer failed.'),
      h2('1. Syntax and effective config'),
      code('Before connecting', `ssh -G app | grep -E '^(hostname|user|port|identityfile|proxyjump|proxycommand) '
# A config error is reported here without opening a session.`),
      h2('2. DNS and TCP'),
      code('Reachability', `getent hosts app.example.internal
nc -vz -w 3 app.example.internal 22
# On the server:
ss -ltnp | grep ':22'`),
      p('If TCP fails, SSH never starts. Check DNS, VPN, firewall, NAT and the listen address. A timeout and a “connection refused” mean different things: timeout is usually filtering/routing; refused is usually a reachable host with no listener.'),
      h2('3. Host-key verification'),
      p('A changed host key is a security event until proven otherwise. Verify the new fingerprint through a trusted channel before removing the old entry. Never set <code>StrictHostKeyChecking no</code> as a diagnostic shortcut on a real host.'),
      code('Known-hosts operations', `ssh-keygen -F app.example.com
ssh-keygen -R app.example.com
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`),
      h2('4. Authentication'),
      code('Verbose but redacted', `ssh -vv app 2>&1 | sed -E 's/(key|token|password)=[^ ]+/\\1=REDACTED/g' | less`),
      p('Look for “Offering public key”, “Server accepts key”, “Authentications that can continue” and “Permission denied”. If the agent offers many keys, set <code>IdentitiesOnly yes</code>. If the server rejects a key you believe is authorised, check the server-side file permissions, <code>AuthorizedKeysFile</code>, <code>AllowUsers</code> and the account’s shell.'),
      h2('5. Jump and proxy failures'),
      p('Test each hop separately. <code>ssh jump</code> should work before <code>ssh -J jump app</code>. With a ProxyCommand, test the transport command by hand. For TLS, verify the certificate with <code>openssl s_client</code>. For a nested ssh ProxyCommand, add <code>-v</code> inside the nested command to see the jump handshake.'),
      h2('6. Forwarding failures'),
      p('“bind: Address already in use” means the listener exists. Use <code>ss -ltnp</code> on the side that binds. “administratively prohibited” usually means server forwarding policy. “Connection refused” from the target means the SSH tunnel worked but the target did not.'),
      code('Check listeners', `ss -ltnp | grep -E ':(3389|8080|1080)\\b'
# Remote side: the same command on the SSH server.`),
      h2('7. Instability'),
      p('NAT and firewalls drop idle flows. Use <code>ServerAliveInterval 30</code> and <code>ServerAliveCountMax 3</code> on the client. For connection multiplexing, a stale control socket looks like a hang; inspect <code>ssh -O check host</code> and remove the socket only if you know no session is using it.'),
      h2('Avoid these “fixes”'),
      ul([
        '<code>StrictHostKeyChecking no</code> or <code>UserKnownHostsFile /dev/null</code>.',
        'Adding every key to the agent and hoping one works.',
        'Binding a reverse tunnel to <code>0.0.0.0</code> to “make it reachable”.',
        'Running sshd with a broken config and restarting instead of reloading.',
        'Pasting private keys or full verbose logs into a ticket without redaction.',
      ]),
      callout('info', 'A good bug report', 'Include OpenSSH version, client OS, the relevant redacted config block, the exact error, server-side sshd logs for the same timestamp, and whether the same host works without a jump/proxy. Never include private keys.'),
    ],
  },
  {
    slug: 'cheatsheet',
    title: 'SSH command cheatsheet',
    summary: 'The commands worth remembering for keys, config, jumps, tunnels, agents and debugging.',
    category: 'Operations',
    level: 'Beginner',
    minutes: 5,
    related: ['keys', 'port-forwarding', 'troubleshooting'],
    blocks: [
      h2('Connect and inspect'),
      code('Everyday SSH', `ssh app
ssh -p 2222 user@app.example.com
ssh -v app
ssh -G app
ssh -T git@example.com`),
      h2('Keys'),
      code('Key operations', `ssh-keygen -t ed25519 -a 100 -C "you@example.com"
ssh-copy-id -i ~/.ssh/id_ed25519.pub user@server
ssh-keygen -lf ~/.ssh/id_ed25519.pub
ssh-keygen -p -f ~/.ssh/id_ed25519
ssh-keygen -R old-host.example.com`),
      h2('Agent'),
      code('Agent', `eval "$(ssh-agent -s)"
ssh-add ~/.ssh/id_ed25519
ssh-add -l
ssh-add -D`),
      h2('Jumps'),
      code('Bastions', `ssh -J user@jump.example.com target
ssh -J user@jump1,user@jump2 target
ssh -o ProxyJump=jump target
# In config: ProxyJump jump`),
      h2('Tunnels'),
      code('Forwarding', `ssh -N -L 127.0.0.1:3389:192.0.2.20:3389 user@jump
ssh -N -R 127.0.0.1:9000:localhost:9000 user@server
ssh -N -D 127.0.0.1:1080 user@server
ssh -L 8080:target.internal:80 -L 8443:target.internal:443 user@jump`),
      h2('TLS transport'),
      code('SSH over TLS', `openssl s_client -quiet -connect ssh.edge.example.com:443 \\
  -servername ssh.edge.example.com \\
  -verify_return_error -verify_hostname ssh.edge.example.com

ssh -o ProxyCommand="openssl s_client -quiet -connect ssh.edge.example.com:443 -servername ssh.edge.example.com -verify_return_error -verify_hostname ssh.edge.example.com" user@target`),
      h2('Certificates'),
      code('CA and certificate', `ssh-keygen -s ca_key -I "alice-$(date +%F)" -n alice -V +8h alice.pub
ssh-keygen -L -f alice-cert.pub
# Server: TrustedUserCAKeys /etc/ssh/user_ca.pub`),
      h2('Diagnostics'),
      code('When it fails', `ssh -vv app
ssh -G app
nc -vz -w 3 host 22
ssh-keygen -F host
ss -ltnp | grep ':22'
journalctl -u ssh -n 50 --no-pager`),
      callout('info', 'Use the builder', 'The Connection builder in this app turns these flags into a reviewed one-liner, a .sh file, a Host block and an editable diagram. It also warns about dangerous bind addresses and disabled TLS verification.'),
    ],
  },
];

export const LEARN_BY_SLUG = new Map(LEARN_ARTICLES.map((article) => [article.slug, article]));

export const LEARNING_PATH = [
  'ssh-config-basics',
  'keys',
  'known-hosts',
  'hosts-and-patterns',
  'jump-hosts',
  'port-forwarding',
  'ssh-over-tls',
  'authorized-keys',
  'hardening',
  'certificates',
  'troubleshooting',
  'cheatsheet',
];
