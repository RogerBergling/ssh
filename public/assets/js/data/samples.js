/**
 * Example configurations use documentation addresses only:
 * example.com, .example.internal and 192.0.2.0/24/198.51.100.0/24/203.0.113.0/24.
 */

export const SAMPLES = [
  {
    id: 'jump-bastion',
    name: 'Bastion with multiple keys',
    short: 'ProxyJump',
    description: 'A public bastion, an internal application server and several identity files. The everyday starting point.',
    architecture: 'you → jump.example.com → sslh.example.internal',
    highlights: [
      'ProxyJump keeps SSH end-to-end through the bastion',
      'IdentitiesOnly stops the agent offering unrelated keys',
      'Global keepalives and hashed known_hosts',
    ],
    text: `# Global defaults. These apply when a Host block does not override them.
HashKnownHosts yes
AddKeysToAgent confirm
ServerAliveInterval 30
ServerAliveCountMax 3
TCPKeepAlive yes

Host jump
    HostName jump.example.com
    User roger
    Port 22
    IdentityFile ~/.ssh/id_ed25519_jump
    IdentitiesOnly yes

# Internal application host. Reachable only through the bastion.
Host sslh
    HostName sslh.example.internal
    User roger
    Port 22
    ForwardAgent no
    IdentityFile ~/.ssh/backup_ed25519
    IdentityFile ~/.ssh/micro_ed25519
    IdentityFile ~/.ssh/stor_ed25519
    IdentityFile ~/.ssh/disk_ed25519
    ProxyJump jump
    IdentitiesOnly yes
    ServerAliveInterval 30
    ServerAliveCountMax 3
    ExitOnForwardFailure yes
`,
  },
  {
    id: 'ssh-over-tls',
    name: 'SSH over TLS on 443',
    short: 'TLS transport',
    description: 'Wrap SSH inside TLS so it can cross a 443-only network through sslh, socat, HAProxy or nginx stream.',
    architecture: 'you → TLS 443 gateway → sshd inside TLS',
    highlights: [
      'Certificate and hostname verification stay enabled',
      'ProxyCommand only carries the transport; SSH still authenticates the server',
      'Useful when a raw TCP port is blocked, not a replacement for SSH security',
    ],
    text: `# ssh.edge.example.com terminates TLS and forwards the plaintext
# SSH stream to an internal sshd. Keep certificate verification enabled.

Host app-tls
    HostName app.example.internal
    User roger
    Port 22
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes
    ProxyCommand openssl s_client -quiet -connect ssh.edge.example.com:443 -servername ssh.edge.example.com -verify_return_error -verify_hostname ssh.edge.example.com
    ServerAliveInterval 30
    ServerAliveCountMax 3
    ExitOnForwardFailure yes

# Optional local forward through the same transport:
#   ssh app-tls -L 127.0.0.1:3389:192.0.2.20:3389
`,
  },
  {
    id: 'tunnel-workhorse',
    name: 'Tunnel workhorse',
    short: 'Forwards',
    description: 'A dedicated host block for local, reverse and SOCKS tunnels with fail-closed forwarding and keepalives.',
    architecture: 'local ports → SSH tunnel → server-side services',
    highlights: [
      'Loopback-only listeners by default',
      'ExitOnForwardFailure makes a busy port fatal',
      'Reverse tunnel is bound to 127.0.0.1 on the server',
    ],
    text: `# A dedicated alias for tunnels. Use a separate alias so an interactive
# shell remains available without starting every forward.

Host tunnel-lab
    HostName lab.example.internal
    User roger
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes
    ExitOnForwardFailure yes
    ServerAliveInterval 30
    ServerAliveCountMax 3
    TCPKeepAlive yes
    LocalForward 127.0.0.1:3389 192.0.2.20:3389
    LocalForward 127.0.0.1:8080 192.0.2.30:80
    RemoteForward 127.0.0.1:9000 localhost:9000
    DynamicForward 127.0.0.1:1080

# Usage:
#   ssh -N tunnel-lab        keep the forwards, no remote shell
#   ssh tunnel-lab           shell plus the same forwards
`,
  },
  {
    id: 'hardened-workstation',
    name: 'Hardened global defaults',
    short: 'Hardening',
    description: 'A security-first global preamble plus wildcard behaviour and an explicit production host.',
    architecture: 'secure defaults → production host',
    highlights: [
      'Password and agent forwarding disabled by default',
      'Modern host-key and public-key algorithms',
      'known_hosts is hashed and host-key changes are refused',
    ],
    text: `# Security-first defaults for every host.
HashKnownHosts yes
AddKeysToAgent confirm
IdentitiesOnly yes
ForwardAgent no
PasswordAuthentication no
PubkeyAuthentication yes
PreferredAuthentications publickey
UpdateHostKeys yes
Compression no
ServerAliveInterval 30
ServerAliveCountMax 3
TCPKeepAlive yes
HostKeyAlgorithms ssh-ed25519,rsa-sha2-512,rsa-sha2-256
PubkeyAcceptedAlgorithms ssh-ed25519,sk-ssh-ed25519@openssh.com,rsa-sha2-512

# Avoid surprising wildcard settings; this is deliberately narrow.
Host *.lab.example.internal
    User roger
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes
    StrictHostKeyChecking accept-new

Host prod-web
    HostName web1.example.com
    User deploy
    Port 22
    IdentityFile ~/.ssh/id_ed25519_deploy
    IdentitiesOnly yes
    ProxyJump jump
    StrictHostKeyChecking yes
`,
  },
  {
    id: 'certificate-access',
    name: 'Short-lived certificates',
    short: 'Certificates',
    description: 'Use an SSH CA instead of copying long-lived public keys to every server. The private key never leaves your machine or token.',
    architecture: 'CA-signed user cert → fleet of hosts',
    highlights: [
      'Certificates are short-lived and auditable',
      'Principals encode allowed usernames',
      'Servers trust a CA key, not every user key',
    ],
    text: `# The server trusts a CA public key in TrustedUserCAKeys.
# Your client presents a certificate signed by that CA.

Host *.prod.example.internal
    User deploy
    IdentityFile ~/.ssh/id_ed25519
    CertificateFile ~/.ssh/id_ed25519-cert.pub
    IdentitiesOnly yes
    StrictHostKeyChecking yes
    ProxyJump jump

Host jump
    HostName jump.example.com
    User deploy
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes
    StrictHostKeyChecking yes
`,
  },
];

export function getSample(id) {
  return SAMPLES.find((sample) => sample.id === id) || null;
}
