import { SAMPLES } from '../data/samples.js';
import { LEARN_ARTICLES } from '../data/learn.js';
import { getConfig, saveConfig } from '../storage.js';
import { analyzeConfig } from '../ssh/validation.js';
import { containsPrivateKeyMaterial, parseSshConfig } from '../ssh/parser.js';
import { renderConfig } from '../ssh/renderer.js';
import { applyBuildInfo, buildNumber, formatBuildDate, loadBuildInfo, shortCommit } from '../version.js';
import {
  confirmDialog,
  esc,
  formatRelative,
  icon,
  openImportDialog,
  storageNotice,
  toast,
} from '../ui.js';

function sampleCards() {
  return SAMPLES.map((sample, index) => `
    <article class="sample-card" style="--sample-index:${index}">
      <div class="sample-card-head">
        <span class="pill ${index % 3 === 0 ? 'accent' : index % 3 === 1 ? 'violet' : 'ok'}">${esc(sample.short)}</span>
        <span class="sample-lines">${sample.text.split('\n').length} lines</span>
      </div>
      <h3>${esc(sample.name)}</h3>
      <p>${esc(sample.description)}</p>
      <div class="sample-arch">${icon('route')}${esc(sample.architecture)}</div>
      <ul class="sample-highlights">${sample.highlights.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
      <button class="btn btn-ghost sample-load" type="button" data-load-sample="${esc(sample.id)}">${icon('arrow')}Open example</button>
    </article>`).join('');
}

function miniFlow() {
  return `<div class="mini-flow" aria-hidden="true">
    <div class="mini-flow-row">
      <div class="mini-node client"><span>you</span><small>ssh client</small></div>
      <div class="mini-rail"></div>
      <div class="mini-node gateway"><span>TLS 443</span><small>sslh / socat</small></div>
      <div class="mini-rail"></div>
      <div class="mini-node server"><span>sshd</span><small>private net</small></div>
    </div>
    <div class="mini-flow-forwards">
      <span class="mini-forward">-L 127.0.0.1:3389 → 192.0.2.20:3389</span>
      <span class="mini-forward reverse">-R 127.0.0.1:9000 → localhost:9000</span>
    </div>
  </div>`;
}

async function loadSample(sample) {
  const current = getConfig();
  if (current?.text) {
    const ok = await confirmDialog({
      title: 'Replace the current config?',
      message: `“${sample.name}” will replace the SSH config document in this browser.`,
      confirmLabel: 'Load example',
      details: [
        'The current text is only in this browser; download or copy it first if you want to keep it.',
        'The original import is kept for comparison until you replace it.',
        'No file on your computer is changed.',
      ],
      detailsTitle: 'Before continuing',
    });
    if (!ok) return;
  }
  const doc = parseSshConfig(sample.text);
  saveConfig({ text: renderConfig(doc), originalText: sample.text, filename: `${sample.id}.config` });
  toast(`Loaded “${sample.name}”.`, { tone: 'ok' });
  location.hash = '#/config';
}

async function importConfig() {
  const current = getConfig();
  if (current?.text) {
    const ok = await confirmDialog({
      title: 'Replace the current config?',
      message: 'Importing a file will replace the SSH config document currently saved in this browser.',
      confirmLabel: 'Continue to import',
      details: [
        'Copy or download the current config first if you want to keep it.',
        'The imported original used for comparison will be replaced too.',
        'No file on your computer is changed.',
      ],
      detailsTitle: 'Before importing',
    });
    if (!ok) return;
  }
  openImportDialog({
    title: 'Import ssh_config',
    onLoad: (text, filename) => {
      if (containsPrivateKeyMaterial(text)) {
        toast('This file contains private key material. Remove it and treat the key as exposed; it was not imported.', { tone: 'danger', duration: 8000 });
        return;
      }
      const doc = parseSshConfig(text);
      saveConfig({ text: renderConfig(doc), originalText: text, filename });
      toast('Imported into this browser only.', { tone: 'ok' });
      location.hash = '#/config';
    },
  });
}

export async function renderHome(view) {
  const info = await loadBuildInfo();
  const current = getConfig();
  const doc = current ? parseSshConfig(current.text) : null;
  const analysis = doc ? analyzeConfig(doc, { text: current.text }) : null;
  const commitLink = /^[0-9a-f]{7,40}$/i.test(info.commit)
    ? `<a href="https://github.com/RogerBergling/ssh/commit/${esc(info.commit)}" target="_blank" rel="noopener noreferrer">${esc(shortCommit(info.commit))}</a>`
    : `<span>${esc(shortCommit(info.commit))}</span>`;
  view.innerHTML = `
    ${storageNotice()}
    <section class="home-hero">
      <div class="hero-copy">
        <span class="eyebrow"><span class="pulse-dot" aria-hidden="true"></span> Local-first SSH studio</span>
        <h1>Own your SSH path.<br><em>See the whole tunnel.</em></h1>
        <p class="hero-lede">Edit <code>~/.ssh/config</code> with structured controls and plain-language explanations. Build safe one-liners and scripts for jumps, reverse tunnels and SSH-over-TLS. Map the exact flow before you connect.</p>
        <div class="home-buildline" aria-label="Version, build, commit and build time">
          <span><em>Version</em><strong data-app-version>${esc(info.version)}</strong></span>
          <span><em>Build</em><strong data-build-number>${esc(buildNumber(info.buildDate))}</strong></span>
          <span><em>Image</em><strong data-image-tag>${esc(info.imageTag)}</strong></span>
          <span><em>Commit</em><strong>${/^[0-9a-f]{7,40}$/i.test(info.commit) ? commitLink : esc(shortCommit(info.commit))}</strong></span>
          <span><em>Built</em><strong data-build-date>${esc(formatBuildDate(info.buildDate))}</strong></span>
          <span class="home-live-time"><em>Now</em><time data-live-clock>—</time></span>
        </div>
        <div class="hero-actions">
          <a class="btn btn-primary btn-lg" href="#/config">${icon('sliders')}${current ? 'Open SSH config' : 'Start a config'}</a>
          <a class="btn btn-ghost btn-lg" href="#/connect">${icon('network')}Build a connection</a>
          <button class="btn btn-ghost btn-lg" type="button" data-action="import">${icon('upload')}Import</button>
        </div>
        <div class="hero-trust">
          <span>${icon('lock')}<strong>Nothing is uploaded.</strong> No account, no server storage, no analytics.</span>
          <a href="#/security">How the security model works →</a>
        </div>
        <div class="hero-stats">
          <div class="hero-stat"><strong>${doc ? doc.hosts.length : '0'}</strong><span>hosts loaded</span></div>
          <div class="hero-stat"><strong>${analysis ? analysis.score : 'n/a'}</strong><span>config score</span></div>
          <div class="hero-stat"><strong>${analysis ? analysis.findings.length : '0'}</strong><span>findings</span></div>
          <div class="hero-stat"><strong>${LEARN_ARTICLES.length}</strong><span>learning articles</span></div>
        </div>
      </div>

      <aside class="hero-side">
        <article class="build-card">
          <div class="build-card-head">
            <span class="status-dot" aria-hidden="true"></span>
            <div>
              <strong>Running locally in your browser</strong>
              <span>Config text and diagrams are generated client-side</span>
            </div>
          </div>
          <div class="build-grid">
            <div><span>Version</span><strong data-app-version>${esc(info.version)}</strong></div>
            <div><span>Build</span><strong data-build-number>${esc(buildNumber(info.buildDate))}</strong></div>
            <div><span>Image</span><strong data-image-tag>${esc(info.imageTag)}</strong></div>
            <div><span>Commit</span><strong>${commitLink}</strong></div>
            <div><span>Built</span><strong data-build-date>${esc(formatBuildDate(info.buildDate))}</strong></div>
          </div>
          <div class="build-clock">
            ${icon('clock')}
            <div><span>Current time</span><time data-live-clock>—</time></div>
          </div>
          <p class="build-note">Build metadata is baked into <code>/version.json</code>. The container only serves static files.</p>
        </article>
        ${miniFlow()}
      </aside>
    </section>

    ${current ? `<section class="resume-card">
      <div class="resume-main">
        <span class="eyebrow">Continue where you left off</span>
        <h2>${esc(current.filename || 'config')}</h2>
        <p class="resume-meta">${doc.hosts.length} host${doc.hosts.length === 1 ? '' : 's'} · score ${analysis.score} (${analysis.grade}) · saved ${esc(formatRelative(current.updatedAt))} · ${analysis.counts.error} error${analysis.counts.error === 1 ? '' : 's'}, ${analysis.counts.warning} warning${analysis.counts.warning === 1 ? '' : 's'}</p>
      </div>
      <div class="resume-score">${scoreGaugeMarkup(analysis)}</div>
      <div class="resume-actions">
        <a class="btn btn-primary" href="#/config">${icon('edit')}Edit config</a>
        <a class="btn btn-ghost" href="#/connect">${icon('network')}Build connection</a>
      </div>
    </section>` : ''}

    <div class="privacy-banner">
      <div class="privacy-banner-icon">${icon('shield')}</div>
      <div>
        <strong>Security is a feature, not a footer.</strong>
        <p>Strict CSP, escaped rendering, POSIX-quoted commands, host-key guidance and warnings for dangerous options. The app never executes an imported config.</p>
      </div>
      <a class="btn btn-ghost btn-sm" href="#/security">Read the model</a>
    </div>

    <section class="section-block">
      <div class="section-head">
        <div>
          <span class="eyebrow">Two main workflows</span>
          <h2>From a config line to a working path</h2>
          <p>One view edits the file you keep. The other builds the command you run and shows what it will connect.</p>
        </div>
      </div>
      <div class="workflow-grid">
        <a class="workflow-card" href="#/config">
          <div class="workflow-index">01</div>
          <div class="feature-icon">${icon('sliders')}</div>
          <h3>SSH config studio</h3>
          <p>Import or paste <code>~/.ssh/config</code>. Add hosts, keys, jumps and forwards with buttons. Every option has an explanation, a security check and a live generated preview.</p>
          <div class="workflow-tags"><span class="pill">Host blocks</span><span class="pill">Global defaults</span><span class="pill">Analyze</span><span class="pill">Diff</span></div>
          <span class="workflow-link">Open config studio ${icon('arrow')}</span>
        </a>
        <a class="workflow-card" href="#/connect">
          <div class="workflow-index">02</div>
          <div class="feature-icon">${icon('network')}</div>
          <h3>Connection &amp; tunnel builder</h3>
          <p>Choose direct, jump, SSH-over-TLS or a custom proxy. Add local, reverse and SOCKS forwards. Get a reviewed one-liner, a <code>.sh</code> script, a Host block and an editable diagram.</p>
          <div class="workflow-tags"><span class="pill">One-liner</span><span class="pill">.sh</span><span class="pill">Reverse tunnel</span><span class="pill">.drawio</span></div>
          <span class="workflow-link">Open connection builder ${icon('arrow')}</span>
        </a>
      </div>
    </section>

    <section class="section-block">
      <div class="section-head">
        <div>
          <span class="eyebrow">Built for understanding</span>
          <h2>Advanced controls, without hidden behaviour</h2>
          <p>Every button maps to a real OpenSSH option. The explainers stay next to the control that changes it.</p>
        </div>
        <a class="btn btn-ghost btn-sm" href="#/learn">Browse the learning track ${icon('arrow')}</a>
      </div>
      <div class="feature-grid">
        <a class="feature-card" href="#/config">
          <div class="feature-icon">${icon('key')}</div>
          <h3>Keys, agent and permissions</h3>
          <p>IdentityFile, IdentitiesOnly, add-to-agent, FIDO2, key rotation and the difference between client and server trust.</p>
        </a>
        <a class="feature-card" href="#/connect">
          <div class="feature-icon">${icon('route')}</div>
          <h3>Jumps and TLS transports</h3>
          <p>ProxyJump, nested ssh, verified OpenSSL s_client, sslh/socat/HAProxy and the trust boundary each one creates.</p>
        </a>
        <a class="feature-card" href="#/connect">
          <div class="feature-icon">${icon('diagram')}</div>
          <h3>Flow diagram and .drawio</h3>
          <p>See the route and the forwarding paths. Export an editable diagrams.net file for docs, reviews or incident notes.</p>
        </a>
        <a class="feature-card" href="#/security">
          <div class="feature-icon">${icon('shield')}</div>
          <h3>Security findings</h3>
          <p>Detect disabled host-key checks, agent forwarding, wildcard binds, unverified TLS, legacy algorithms and private key material.</p>
        </a>
      </div>
    </section>

    <section class="section-block">
      <div class="section-head">
        <div>
          <span class="eyebrow">Start from a real pattern</span>
          <h2>Example configurations</h2>
          <p>Every example uses documentation addresses. Open one, change the names, and review the generated result.</p>
        </div>
        <button class="btn btn-ghost btn-sm" type="button" data-action="import">${icon('upload')}Import my config</button>
      </div>
      <div class="sample-grid">${sampleCards()}</div>
    </section>

    <section class="section-block split-block">
      <div>
        <span class="eyebrow">What the tool will not do</span>
        <h2>No hidden deployment, no SSH connection</h2>
        <p>The application has no API, database or write path. It does not connect to your servers, read your keys, validate a live host key or deploy a file. You review the generated output, then use OpenSSH and your normal change process.</p>
        <div class="link-row">
          <a class="btn btn-primary" href="#/config">Open the config studio</a>
          <a class="btn btn-ghost" href="#/connect">Build a connection</a>
          <a class="btn btn-ghost" href="#/learn">Learn SSH</a>
        </div>
      </div>
      <div class="privacy-facts">
        <div class="fact">${icon('check')}<div><strong>Browser-only analysis</strong><span>Parsing, rendering, diagrams and linting run in this tab.</span></div></div>
        <div class="fact">${icon('check')}<div><strong>No key input</strong><span>The app asks for key paths only; it never asks you to paste a private key.</span></div></div>
        <div class="fact">${icon('check')}<div><strong>Quoted commands</strong><span>Generated shell arguments are POSIX-single-quoted and validated.</span></div></div>
        <div class="fact">${icon('check')}<div><strong>Editable artifacts</strong><span>Download the config, .sh script, .drawio diagram or copy a block.</span></div></div>
      </div>
    </section>

    <section class="section-block learn-teaser">
      <div>
        <span class="eyebrow">Learning track</span>
        <h2>${LEARN_ARTICLES.length} articles from first key to SSH-over-TLS</h2>
        <p>Keys, known_hosts, jumps, forwarding, certificates, hardening and troubleshooting — the same explanations used beside each control.</p>
        <div class="link-row">
          <a class="btn btn-primary" href="#/learn">Start with the fundamentals</a>
          <a class="btn btn-ghost" href="#/glossary">Open the glossary</a>
        </div>
      </div>
      <div class="learn-teaser-list">
        ${['ssh-config-basics', 'keys', 'known-hosts', 'jump-hosts', 'port-forwarding', 'ssh-over-tls'].map((slug, index) => {
          const article = LEARN_ARTICLES.find((item) => item.slug === slug);
          return `<a href="#/learn/${slug}"><span>${String(index + 1).padStart(2, '0')}</span><div><strong>${esc(article.title)}</strong><small>${esc(article.summary)}</small></div>${icon('chevron')}</a>`;
        }).join('')}
      </div>
    </section>
  `;

  view.querySelectorAll('[data-load-sample]').forEach((button) => {
    button.addEventListener('click', () => {
      const sample = SAMPLES.find((item) => item.id === button.dataset.loadSample);
      if (sample) loadSample(sample);
    });
  });
  view.querySelectorAll('[data-action="import"]').forEach((button) => {
    button.addEventListener('click', importConfig);
  });

  applyBuildInfo(view, info);
  return null;
}

function scoreGaugeMarkup(analysis) {
  const normalized = Math.max(0, Math.min(100, analysis.score));
  return `<div class="score-gauge" style="--score:${normalized}" role="img" aria-label="Configuration score ${normalized} out of 100, grade ${esc(analysis.grade)}">
    <div class="score-gauge-inner"><strong>${normalized}</strong><span>${esc(analysis.grade)}</span></div>
  </div>`;
}
