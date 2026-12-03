import {
  EXTRA_OPTIONS,
  EXTRA_OPTION_BY_KEYWORD,
  GLOBAL_OPTIONS,
  GLOBAL_OPTION_BY_KEYWORD,
  HOST_FIELD_GROUPS,
  HOST_FIELDS,
  KEY_PATH_SUGGESTIONS,
  PROXY_COMMAND_TEMPLATES,
  SECURITY_PRESET,
  SECURITY_PRESET_NOTES,
} from '../ssh/catalog.js';
import { renderDiff } from '../ssh/diff.js';
import { openBulkEditDialog } from './bulk-edit.js';
import { hostLabel, cloneHost, containsPrivateKeyMaterial, createEmptyDocument, createEmptyHost, parseSshConfig } from '../ssh/parser.js';
import { renderConfig } from '../ssh/renderer.js';
import { safeFilename } from '../ssh/shell.js';
import { analyzeConfig } from '../ssh/validation.js';
import { getConfig, saveConfig } from '../storage.js';
import { SAMPLES } from '../data/samples.js';
import {
  codeBlock,
  confirmDialog,
  copyText,
  debounce,
  downloadText,
  emptyStateHTML,
  esc,
  formatRelative,
  icon,
  openImportDialog,
  pageHead,
  scoreGauge,
  severityPill,
  SEVERITY,
  storageNotice,
  toast,
} from '../ui.js';

let state = null;

function uniqueAlias(base = 'new-host') {
  const taken = new Set((state?.doc.hosts || []).flatMap((host) => host.aliases.split(/\s+/)));
  if (!taken.has(base)) return base;
  let index = 2;
  while (taken.has(`${base}-${index}`)) index += 1;
  return `${base}-${index}`;
}

function currentText() {
  return renderConfig(state.doc);
}

function selectedHost() {
  return state.doc.hosts.find((host) => host.id === state.selectedId) || null;
}

function ensureSelection() {
  if (!state.doc.hosts.some((host) => host.id === state.selectedId)) {
    state.selectedId = state.doc.hosts[0]?.id || null;
  }
}

function nextSectionOrder() {
  const orders = [
    ...state.doc.hosts.map((host) => Number(host.order)).filter(Number.isFinite),
    ...state.doc.matchBlocks.map((block) => Number(block.order)).filter(Number.isFinite),
  ];
  return orders.length > 0 ? Math.max(...orders) + 1 : 0;
}

function orderedSections() {
  return [
    ...state.doc.hosts.map((host, index) => ({
      kind: 'host', ref: host, order: Number.isFinite(Number(host.order)) ? Number(host.order) : index, index,
    })),
    ...state.doc.matchBlocks.map((block, index) => ({
      kind: 'match', ref: block, order: Number.isFinite(Number(block.order)) ? Number(block.order) : 10000 + index, index,
    })),
  ].sort((a, b) => (a.order - b.order) || (a.index - b.index));
}

function hostMoveState(host) {
  const sections = orderedSections();
  const position = sections.findIndex((section) => section.kind === 'host' && section.ref.id === host.id);
  return { canUp: position > 0, canDown: position >= 0 && position < sections.length - 1 };
}

function saveStatusText() {
  if (state.dirty) return 'Unsaved changes';
  if (!state.savedAt) return 'Saved locally';
  return `Saved locally · ${new Date(state.savedAt).toLocaleTimeString(undefined, { hourCycle: 'h23' })}`;
}

const persistSoon = debounce(() => saveNow(), 450);

function saveNow({ quiet = true } = {}) {
  const result = saveConfig({
    text: currentText(),
    originalText: state.originalText,
    filename: state.filename,
  });
  if (result.ok) {
    state.dirty = false;
    state.saveErrorWarned = false;
    state.savedAt = Date.now();
    if (result.memoryOnly && !state.storageWarned) {
      state.storageWarned = true;
      toast(result.warning, { tone: 'warn', duration: 7000 });
    }
    updateSaveStatus();
  } else if (!state.saveErrorWarned || !quiet) {
    state.saveErrorWarned = true;
    toast(result.error?.message || 'Could not save locally. Copy or download the config before closing.', { tone: 'danger', duration: 7000 });
  }
  return result;
}

function updateSaveStatus() {
  const node = document.querySelector('[data-save-status]');
  if (!node) return;
  node.textContent = saveStatusText();
  node.classList.toggle('dirty', state.dirty);
}

function markDirty({ save = true, clearUndo = true } = {}) {
  state.dirty = true;
  if (clearUndo) state.bulkUndo = null;
  updateSaveStatus();
  if (save) persistSoon();
}

function createState(text, filename, { originalText = '' } = {}) {
  const doc = parseSshConfig(text);
  state = {
    doc,
    filename: filename || 'config',
    originalText,
    tab: 'hosts',
    selectedId: doc.hosts[0]?.id || null,
    dirty: false,
    savedAt: Date.now(),
    storageWarned: false,
  };
  saveNow();
}

function loadExistingState() {
  const record = getConfig();
  if (!record) return false;
  const doc = parseSshConfig(record.text);
  state = {
    doc,
    filename: record.filename || 'config',
    originalText: record.originalText || '',
    tab: 'hosts',
    selectedId: doc.hosts[0]?.id || null,
    dirty: false,
    savedAt: record.updatedAt,
    storageWarned: false,
  };
  return true;
}

function openExamplesDialog(onPick) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal examples-modal';
  dialog.innerHTML = `<div class="modal-card">
    <div class="modal-head">
      <span class="pill accent">${icon('book')}Examples</span>
      <h2>Start from a known-good pattern</h2>
      <p class="modal-lede">All examples use documentation addresses. Replace the names, review the generated output, and validate with OpenSSH.</p>
    </div>
    <div class="example-picker">${SAMPLES.map((sample) => `
      <button class="example-option" type="button" data-example="${esc(sample.id)}">
        <span class="pill">${esc(sample.short)}</span>
        <strong>${esc(sample.name)}</strong>
        <small>${esc(sample.description)}</small>
        <span class="example-arch">${icon('route')}${esc(sample.architecture)}</span>
      </button>`).join('')}</div>
    <div class="modal-actions">
      <button class="btn btn-ghost" type="button" data-action="cancel">Cancel</button>
    </div>
  </div>`;
  document.body.append(dialog);
  const close = () => {
    if (dialog.open) dialog.close();
  };
  dialog.addEventListener('click', (event) => {
    const pick = event.target.closest('[data-example]')?.dataset.example;
    if (pick) {
      const sample = SAMPLES.find((item) => item.id === pick);
      close();
      if (sample) onPick(sample);
      return;
    }
    if (event.target === dialog || event.target.closest('[data-action="cancel"]')) close();
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
}

async function confirmReplace(message) {
  if (!state?.doc) return true;
  return confirmDialog({
    title: 'Replace the current config?',
    message,
    confirmLabel: 'Replace',
    tone: 'danger',
    details: [
      'The current text only exists in this browser. Copy or download it first if you need it.',
      'The imported original used for comparison will be replaced as well.',
    ],
    detailsTitle: 'This cannot be undone here',
  });
}

async function loadSampleIntoEditor(sample) {
  if (!(await confirmReplace(`Loading “${sample.name}” will replace the current document.`))) return;
  createState(sample.text, `${sample.id}.config`, { originalText: sample.text });
  state.tab = 'hosts';
  toast(`Loaded “${sample.name}”.`, { tone: 'ok' });
  paint();
}

async function importIntoEditor() {
  if (!(await confirmReplace('Importing a file will replace the current document.'))) return;
  openImportDialog({
    title: 'Import ssh_config',
    onLoad: (text, filename) => {
      if (containsPrivateKeyMaterial(text)) {
        toast('This file contains private key material. Remove it and treat the key as exposed; it was not imported.', { tone: 'danger', duration: 8000 });
        return;
      }
      createState(text, filename, { originalText: text });
      toast('Imported into this browser only.', { tone: 'ok' });
      paint();
    },
  });
}

function factoryNewDocument() {
  const doc = createEmptyDocument();
  const host = createEmptyHost(uniqueAlias('new-host'));
  host.order = 0;
  doc.hosts.push(host);
  return { doc, host };
}

async function newDocument() {
  if (!(await confirmReplace('Creating a new document will replace the current one.'))) return;
  const { doc, host } = factoryNewDocument();
  state = {
    doc,
    filename: 'config',
    originalText: '',
    tab: 'hosts',
    selectedId: host.id,
    dirty: false,
    savedAt: Date.now(),
    storageWarned: false,
  };
  saveNow();
  paint();
  document.querySelector('[data-host-field="aliases"]')?.focus();
}

function hostFindingCount(analysis, hostId) {
  return analysis.findings.filter((finding) => finding.hostId === hostId).length;
}

function renderHostListItem(host, analysis) {
  const selected = host.id === state.selectedId;
  const count = hostFindingCount(analysis, host.id);
  const badges = [];
  if (host.proxyJump || host.proxyCommand) badges.push(`<span class="mini-badge violet">${icon('route')}route</span>`);
  if ((host.localForwards?.length || 0) + (host.remoteForwards?.length || 0) + (host.dynamicForwards?.length || 0) > 0) {
    badges.push(`<span class="mini-badge">${icon('network')}${(host.localForwards?.length || 0) + (host.remoteForwards?.length || 0) + (host.dynamicForwards?.length || 0)}</span>`);
  }
  if ((host.identities?.length || 0) > 0) badges.push(`<span class="mini-badge">${icon('key')}${host.identities.length}</span>`);
  if (count > 0) badges.push(`<span class="mini-badge warn">${count} finding${count === 1 ? '' : 's'}</span>`);
  return `<button class="host-list-item ${selected ? 'active' : ''}" type="button" data-select-host="${esc(host.id)}" aria-current="${selected ? 'true' : 'false'}">
    <span class="host-list-alias">${esc(hostLabel(host))}</span>
    <span class="host-list-target">${esc(host.hostname || 'destination from alias')}</span>
    <span class="host-list-badges">${badges.join('') || '<span class="mini-badge muted">basic</span>'}</span>
  </button>`;
}

function renderMatchListItem(block) {
  return `<div class="host-list-item match" title="Raw Match block. It keeps its position in the generated file.">
    <span class="host-list-alias">Match</span>
    <span class="host-list-target">${esc(block.header)}</span>
    <span class="host-list-badges"><span class="mini-badge violet">raw block</span></span>
  </div>`;
}

function renderHostListItems(analysis) {
  return orderedSections()
    .map((section) => section.kind === 'host' ? renderHostListItem(section.ref, analysis) : renderMatchListItem(section.ref))
    .join('');
}

function renderRepeaterRows(host, key, type) {
  const values = host[key] || [];
  const placeholder = HOST_FIELDS[key]?.placeholder || '';
  const rows = values.map((value, index) => `<div class="repeater-row">
    <input class="repeater-input" data-${type}-list="${esc(key)}" data-${type}-index="${index}" value="${esc(value)}" placeholder="${esc(placeholder)}" spellcheck="false" ${type === 'identity' ? 'list="key-path-suggestions"' : ''} aria-label="${esc(HOST_FIELDS[key]?.label || key)} ${index + 1}">
    <button class="btn btn-icon btn-danger" type="button" data-action="remove-${type}" data-list="${esc(key)}" data-index="${index}" title="Remove row" aria-label="Remove row">${icon('trash')}</button>
  </div>`).join('');
  return `<div class="repeater">
    ${rows || `<div class="repeater-empty">No entries yet.</div>`}
    <button class="btn btn-ghost btn-sm" type="button" data-action="add-${type}" data-list="${esc(key)}">${icon('plus')}Add ${type === 'identity' ? 'key file' : 'forward'}</button>
  </div>`;
}

function fieldHelp(key) {
  const field = HOST_FIELDS[key];
  if (!field) return '';
  const docs = field.docs ? ` <a href="#/learn/${esc(field.docs)}">Learn more</a>` : '';
  return `<small class="field-help">${esc(field.help)}${docs}</small>`;
}

function renderControl(host, key) {
  const field = HOST_FIELDS[key];
  if (!field) return '';
  if (field.type === 'select') {
    return `<select data-host-field="${esc(key)}" aria-label="${esc(field.label)}">${field.options.map((option) => `<option value="${esc(option.value)}" ${option.value === host[key] ? 'selected' : ''}>${esc(option.label)}</option>`).join('')}</select>`;
  }
  if (field.type === 'textarea') {
    return `<textarea rows="${field.rows || 2}" data-host-field="${esc(key)}" placeholder="${esc(field.placeholder || '')}" spellcheck="false" aria-label="${esc(field.label)}">${esc(host[key] || '')}</textarea>`;
  }
  if (field.type === 'identity-list') {
    return `${renderRepeaterRows(host, key, 'identity')}<datalist id="key-path-suggestions">${KEY_PATH_SUGGESTIONS.map((value) => `<option value="${esc(value)}"></option>`).join('')}</datalist>`;
  }
  if (field.type === 'forward-list') {
    return renderRepeaterRows(host, key, 'forward');
  }
  return `<input type="${field.type === 'number' ? 'number' : 'text'}" data-host-field="${esc(key)}" value="${esc(host[key] || '')}" placeholder="${esc(field.placeholder || '')}" ${field.min !== undefined ? `min="${esc(field.min)}"` : ''} ${field.max !== undefined ? `max="${esc(field.max)}"` : ''} spellcheck="false" aria-label="${esc(field.label)}">`;
}

function renderHostField(host, key) {
  const field = HOST_FIELDS[key];
  const span = field.span === 2 ? 'span-2' : '';
  const control = renderControl(host, key);
  if (field.type === 'identity-list') {
    return `<div class="field ${span}">
      <span class="field-label">${esc(field.label)}</span>
      ${control}
      ${fieldHelp(key)}
    </div>`;
  }
  return `<label class="field ${span}">
    <span class="field-label">${esc(field.label)}${field.required ? ' <span class="required-dot" title="Required">*</span>' : ''}</span>
    ${control}
    ${fieldHelp(key)}
  </label>`;
}

function renderProxyTemplates(host) {
  const target = host.hostname || host.aliases || 'destination';
  return `<div class="proxy-tools">
    <div class="proxy-preset-label">Quick templates <span class="muted">(replace tls.example.com with your gateway)</span></div>
    <div class="proxy-presets">
      ${PROXY_COMMAND_TEMPLATES.slice(0, 3).map((template) => `<button class="chip" type="button" data-proxy-template="${esc(template.id)}" title="${esc(template.description)}">${esc(template.label)}</button>`).join('')}
    </div>
    <div class="proxy-tools-row">
      <span class="muted-note">${icon('info')}ProxyCommand runs through your shell. Treat an imported config as code.</span>
      <a class="btn btn-ghost btn-sm" href="#/connect" data-builder-link>${icon('network')}Open builder</a>
    </div>
    <span class="visually-hidden" data-proxy-target="${esc(target)}"></span>
  </div>`;
}

function renderExtraOptions(host) {
  const rows = (host.extraOptions || []).map((option, index) => {
    const known = EXTRA_OPTION_BY_KEYWORD.get(String(option.keyword || '').toLowerCase());
    const help = known ? known.help : 'Custom directive. Confirm the exact syntax in the ssh_config man page for your OpenSSH version.';
    return `<div class="extra-option-row" data-extra-row="${index}">
      <input class="extra-keyword" data-extra-index="${index}" data-extra-field="keyword" value="${esc(option.keyword)}" placeholder="Option" list="extra-option-names" spellcheck="false" aria-label="Option name">
      <input class="extra-value" data-extra-index="${index}" data-extra-field="value" value="${esc(option.value)}" placeholder="Value" spellcheck="false" aria-label="Option value">
      <button class="btn btn-icon btn-danger" type="button" data-action="remove-extra" data-index="${index}" title="Remove option" aria-label="Remove option">${icon('trash')}</button>
      <small class="extra-help">${esc(help)}</small>
    </div>`;
  }).join('');
  return `<div class="extra-options">
    ${rows || '<div class="repeater-empty">No advanced directives.</div>'}
    <div class="extra-add">
      <select data-extra-picker aria-label="Choose an advanced option">${EXTRA_OPTIONS.map((option) => `<option value="${esc(option.keyword)}">${esc(option.keyword)}</option>`).join('')}<option value="__custom">Custom option…</option></select>
      <button class="btn btn-ghost btn-sm" type="button" data-action="add-extra">${icon('plus')}Add directive</button>
    </div>
    <datalist id="extra-option-names">${EXTRA_OPTIONS.map((option) => `<option value="${esc(option.keyword)}"></option>`).join('')}</datalist>
  </div>`;
}

function keyExplainer() {
  return `<div class="key-explainer">
    <div class="key-explainer-head">${icon('key')}<div><strong>How SSH keys are used here</strong><span>The private key never enters ssh_config and never enters this app. Only a path belongs in IdentityFile.</span></div></div>
    <div class="key-steps">
      <div><span>1</span><p>Generate a keypair on your machine: <code>ssh-keygen -t ed25519 -a 100</code>.</p></div>
      <div><span>2</span><p>Put the public key on the server: <code>ssh-copy-id -i ~/.ssh/id_ed25519.pub user@server</code>.</p></div>
      <div><span>3</span><p>Reference the private key path in <code>IdentityFile</code>; set <code>IdentitiesOnly yes</code> so the agent does not offer unrelated keys.</p></div>
      <div><span>4</span><p>Protect the file: <code>chmod 600 ~/.ssh/id_ed25519</code>, and keep <code>~/.ssh</code> at <code>700</code>.</p></div>
    </div>
    <div class="key-explainer-actions">
      <a href="#/learn/keys">Read the full key guide ${icon('arrow')}</a>
      <button class="button-like" type="button" data-action="bulk-edit" data-bulk-field="identities">${icon('layers')}Add or remove a key on every host</button>
    </div>
  </div>`;
}

function renderHostEditor(host, analysis) {
  if (!host) {
    return `<div class="empty-panel">
      <h2>No host selected</h2>
      <p>Add a host or choose one from the list. A Host block is the named entry you type after <code>ssh</code>.</p>
      <button class="btn btn-primary" type="button" data-action="add-host">${icon('plus')}Add a host</button>
    </div>`;
  }
  const findings = analysis.findings.filter((finding) => finding.hostId === host.id);
  const move = hostMoveState(host);
  const sections = HOST_FIELD_GROUPS.map((group) => {
    if (group.id === 'notes') {
      return `<details class="option-section notes-section" open>
        <summary>${icon('file')}<span>${esc(group.title)}</span><span class="section-count">${host.comments?.length || 0}</span></summary>
        <div class="option-body">
          <p class="section-description">${esc(group.description)}</p>
          <label class="field span-2">
            <span class="field-label">${esc(HOST_FIELDS.comments.label)}</span>
            <textarea rows="3" data-host-field="comments" placeholder="${esc(HOST_FIELDS.comments.placeholder || '')}" spellcheck="true">${esc((host.comments || []).join('\n'))}</textarea>
            ${fieldHelp('comments')}
          </label>
        </div>
      </details>`;
    }
    const fields = group.fields.map((key) => renderHostField(host, key)).join('');
    return `<details class="option-section" open>
      <summary>${icon(group.id === 'connection' ? 'terminal' : group.id === 'authentication' ? 'key' : group.id === 'routing' ? 'route' : group.id === 'reliability' ? 'clock' : group.id === 'forwarding' ? 'network' : group.id === 'verification' ? 'shield' : 'sliders')}<span>${esc(group.title)}</span><span class="section-count">${group.fields.length}</span></summary>
      <div class="option-body">
        <p class="section-description">${esc(group.description)}</p>
        <div class="form-grid">${fields}</div>
        ${group.id === 'routing' ? renderProxyTemplates(host) : ''}
        ${group.id === 'authentication' ? keyExplainer() : ''}
      </div>
    </details>`;
  }).join('');

  return `<div class="host-editor" data-selected-host="${esc(host.id)}">
    <div class="host-editor-head">
      <div>
        <span class="eyebrow">Host block</span>
        <h2>${esc(hostLabel(host))}</h2>
        <p>${host.hostname ? esc(`${host.user ? `${host.user}@` : ''}${host.hostname}${host.port && host.port !== '22' ? `:${host.port}` : ''}`) : 'No HostName yet; OpenSSH will use the alias as the destination.'}</p>
        ${findings.length > 0 ? `<div class="host-findings-line">${severityPill(findings.some((finding) => finding.severity === 'error') ? 'error' : findings.some((finding) => finding.severity === 'warning') ? 'warning' : 'recommendation')}<span>${findings.length} host-specific finding${findings.length === 1 ? '' : 's'}</span><a href="#/learn/troubleshooting">Review</a></div>` : `<div class="host-findings-line good">${icon('check')}<span>No host-specific findings. Global findings are in Analyze.</span></div>`}
      </div>
      <div class="host-editor-actions">
        <span class="host-order-controls" title="OpenSSH uses the first matching value, so Host and Match block order changes behaviour">
          <button class="btn btn-ghost btn-sm" type="button" data-action="move-host" data-direction="-1" ${move.canUp ? '' : 'disabled'}>${icon('up')}Earlier</button>
          <button class="btn btn-ghost btn-sm" type="button" data-action="move-host" data-direction="1" ${move.canDown ? '' : 'disabled'}>${icon('down')}Later</button>
        </span>
        <button class="btn btn-ghost btn-sm" type="button" data-action="security-preset">${icon('shield')}Apply security preset</button>
        <button class="btn btn-ghost btn-sm" type="button" data-action="duplicate-host">${icon('copy')}Duplicate</button>
        <button class="btn btn-danger btn-sm" type="button" data-action="delete-host">${icon('trash')}Delete</button>
      </div>
    </div>
    <div class="host-options">
      ${sections}
      <details class="option-section">
        <summary>${icon('code')}<span>Advanced directives</span><span class="section-count">${(host.extraOptions || []).length}</span></summary>
        <div class="option-body">
          <p class="section-description">Uncommon or imported options are stored as raw single-line directives. The editor explains known options and preserves the rest.</p>
          ${renderExtraOptions(host)}
        </div>
      </details>
    </div>
  </div>`;
}

function renderHostsTab(analysis) {
  ensureSelection();
  const host = selectedHost();
  return `<div class="studio-grid">
    <aside class="host-list-panel">
      <div class="host-list-head">
        <div><strong>Hosts</strong><span class="host-count">${state.doc.hosts.length}</span></div>
        <button class="btn btn-primary btn-sm" type="button" data-action="add-host">${icon('plus')}Add host</button>
      </div>
      <label class="search-field">
        ${icon('search')}
        <input type="search" data-host-search placeholder="Filter hosts…" aria-label="Filter hosts" autocomplete="off">
      </label>
      <div class="host-list" data-host-list>
        ${(state.doc.hosts.length + state.doc.matchBlocks.length) === 0 ? '<div class="repeater-empty">No hosts yet. Add one to begin.</div>' : renderHostListItems(analysis)}
      </div>
      <div class="host-list-foot">
        <span>${state.doc.hosts.length} host${state.doc.hosts.length === 1 ? '' : 's'}</span>
        <span>${analysis.counts.error} error${analysis.counts.error === 1 ? '' : 's'} · ${analysis.counts.warning} warning${analysis.counts.warning === 1 ? '' : 's'}</span>
      </div>
    </aside>
    <section class="host-editor-panel">
      ${renderHostEditor(host, analysis)}
    </section>
  </div>`;
}

function renderGlobalRow(option, index) {
  const known = GLOBAL_OPTION_BY_KEYWORD.get(String(option.keyword || '').toLowerCase());
  return `<div class="global-option-row" data-global-row="${index}">
    <input data-global-index="${index}" data-global-field="keyword" value="${esc(option.keyword)}" placeholder="Option" list="global-option-names" spellcheck="false" aria-label="Global option name">
    <input data-global-index="${index}" data-global-field="value" value="${esc(option.value)}" placeholder="Value" spellcheck="false" aria-label="Global option value">
    <button class="btn btn-icon btn-danger" type="button" data-action="remove-global" data-index="${index}" title="Remove option" aria-label="Remove option">${icon('trash')}</button>
    <small class="extra-help">${esc(known?.help || 'Custom global directive. Confirm it in the ssh_config man page for your OpenSSH version.')}</small>
  </div>`;
}

function renderGlobalTab() {
  const global = state.doc.global;
  return `<div class="global-layout">
    <section class="panel-card">
      <div class="panel-card-head">
        <div><span class="eyebrow">Global defaults</span><h2>Before the first Host block</h2><p>These values apply to every host unless a Host block sets a value first. Keep broad defaults at the bottom of your mental list, not as a hiding place.</p></div>
        <button class="btn btn-ghost btn-sm" type="button" data-action="secure-global-defaults">${icon('shield')}Add secure defaults</button>
      </div>
      ${(global.comments || []).length > 0 ? `<div class="callout info">${icon('file')}<p><strong>Imported comments are preserved.</strong> They are not shown in this structured view; check the raw preview before exporting if comment placement matters.</p></div>` : ''}
      <div class="global-options">
        ${(global.options || []).length === 0 ? '<div class="repeater-empty">No global directives.</div>' : global.options.map(renderGlobalRow).join('')}
        <div class="extra-add">
          <select data-global-picker aria-label="Choose a global option">${GLOBAL_OPTIONS.map((option) => `<option value="${esc(option.keyword)}">${esc(option.keyword)}</option>`).join('')}<option value="__custom">Custom option…</option></select>
          <button class="btn btn-ghost btn-sm" type="button" data-action="add-global">${icon('plus')}Add global directive</button>
        </div>
        <datalist id="global-option-names">${GLOBAL_OPTIONS.map((option) => `<option value="${esc(option.keyword)}"></option>`).join('')}</datalist>
      </div>
      <div class="callout warn">${icon('warning')}<p><strong>Include is preserved, not expanded.</strong> This editor cannot inspect included files. Validate the complete configuration with <code>ssh -G</code> after deployment.</p></div>
    </section>

    <section class="panel-card">
      <div class="panel-card-head">
        <div><span class="eyebrow">Advanced</span><h2>Match blocks</h2><p>Match conditions are preserved as raw text. Decomposing them into simplified controls would risk changing their meaning.</p></div>
        <span class="pill">${state.doc.matchBlocks.length}</span>
      </div>
      ${state.doc.matchBlocks.length === 0 ? '<div class="repeater-empty">No Match blocks. Most configs do not need one.</div>' : state.doc.matchBlocks.map((block) => `<article class="match-card">
        <div class="match-card-head"><code>${esc(block.header)}</code><button class="btn btn-icon btn-danger" type="button" data-action="remove-match" data-id="${esc(block.id)}" title="Remove Match block" aria-label="Remove Match block">${icon('trash')}</button></div>
        <pre><code>${esc((block.rawLines || []).join('\n'))}</code></pre>
      </article>`).join('')}
    </section>
  </div>`;
}

function renderPreviewTab() {
  const text = currentText();
  const lines = text ? text.split('\n').length - 1 : 0;
  return `<div class="preview-layout">
    <section class="panel-card preview-card">
      <div class="panel-card-head">
        <div><span class="eyebrow">Generated output</span><h2>Copy this into <code>~/.ssh/config</code></h2><p>${lines} line${lines === 1 ? '' : 's'} · deterministic order · comments preserved where the parser could attach them.</p></div>
        <div class="inline-actions">
          <button class="btn btn-primary btn-sm" type="button" data-action="copy-config">${icon('copy')}Copy config</button>
          <button class="btn btn-ghost btn-sm" type="button" data-action="download-config">${icon('download')}Download</button>
        </div>
      </div>
      ${text ? codeBlock(text, 'config') : '<div class="repeater-empty">The generated config is empty. Add a host or global directive.</div>'}
      <div class="callout warn">${icon('warning')}<p><strong>Review before deployment.</strong> Generated output is a proposal. Validate it with the OpenSSH version on the target machine and keep a backup of the file you replace.</p></div>
    </section>
    <section class="panel-card">
      <div class="panel-card-head">
        <div><span class="eyebrow">Power tools</span><h2>Apply raw text</h2><p>Paste or edit a complete ssh_config here. Applying it reparses the document and becomes the new working copy; the original import is kept for comparison.</p></div>
      </div>
      <label class="field">
        <span class="field-label">Raw configuration</span>
        <textarea class="raw-editor" data-raw-editor rows="16" spellcheck="false">${esc(text)}</textarea>
        <small class="field-help">This is a full-document replace. Invalid or unknown directives are preserved and reported rather than executed.</small>
      </label>
      <div class="inline-actions">
        <button class="btn btn-primary btn-sm" type="button" data-action="apply-raw">${icon('check')}Apply raw text</button>
        <button class="btn btn-ghost btn-sm" type="button" data-action="reset-raw">${icon('reset')}Reset to generated</button>
      </div>
    </section>
  </div>`;
}

function renderFinding(finding) {
  return `<article class="finding-card severity-${esc(finding.severity)}">
    <div class="finding-head">
      ${severityPill(finding.severity)}
      <h3>${esc(finding.title)}</h3>
      ${finding.hostLabel ? `<span class="finding-host">${esc(finding.hostLabel)}</span>` : ''}
    </div>
    <p>${esc(finding.detail)}</p>
    ${finding.fix ? `<p class="finding-fix"><strong>Fix:</strong> ${esc(finding.fix)}</p>` : ''}
    <div class="finding-actions">
      ${finding.docs ? `<a class="button-like" href="#/learn/${esc(finding.docs)}">Learn: ${esc(finding.docs.replace(/-/g, ' '))} ${icon('arrow')}</a>` : ''}
      ${finding.hostId ? `<button class="button-like" type="button" data-goto-host="${esc(finding.hostId)}">Go to host ${icon('arrow')}</button>` : ''}
      <span class="finding-category">${esc(finding.category)}</span>
    </div>
  </article>`;
}

function renderAnalyzeTab(analysis) {
  const sorted = [...analysis.findings].sort((a, b) => (SEVERITY[a.severity]?.order ?? 9) - (SEVERITY[b.severity]?.order ?? 9));
  return `<div class="analyze-layout">
    <section class="analyze-summary panel-card">
      <div class="analyze-score">${scoreGauge(analysis.score, analysis.grade)}</div>
      <div>
        <span class="eyebrow">Security & correctness</span>
        <h2>${esc(analysis.status)}</h2>
        <p>${analysis.counts.error} error${analysis.counts.error === 1 ? '' : 's'}, ${analysis.counts.warning} warning${analysis.counts.warning === 1 ? '' : 's'}, ${analysis.counts.recommendation} recommendation${analysis.counts.recommendation === 1 ? '' : 's'}, ${analysis.counts.info} note${analysis.counts.info === 1 ? '' : 's'}.</p>
        <div class="analyze-facts">
          <span>${icon('check')}Lint runs locally</span>
          <span>${icon('lock')}No config is uploaded</span>
          <span>${icon('warning')}Not a live sshd test</span>
        </div>
      </div>
    </section>
    ${sorted.length === 0 ? `<div class="empty-panel"><div class="empty-icon ok">${icon('check')}</div><h2>No findings</h2><p>This editor found no issues in the structured directives. It cannot verify file permissions, live host keys or the server’s policy.</p></div>` : `<div class="findings-list">${sorted.map(renderFinding).join('')}</div>`}
    <div class="callout info">${icon('info')}<p><strong>What this analysis cannot see:</strong> actual key permissions, the contents of included files, the server’s sshd_config, live DNS, host-key trust and whether a forwarding target is reachable. Always validate on the real system.</p></div>
  </div>`;
}

function renderCompareTab() {
  const text = currentText();
  if (!state.originalText) {
    return `<div class="empty-panel"><div class="empty-icon">${icon('code')}</div><h2>No imported text to compare</h2><p>The comparison uses the text captured when you imported a file or opened an example. This document was created new or the original was replaced. Use the preview tab for the generated result, or import a file to establish a comparison baseline.</p><div class="empty-actions"><button class="btn btn-ghost" type="button" data-action="tab-preview">${icon('code')}Open preview</button></div></div>`;
  }
  return `<div class="panel-card">
    <div class="panel-card-head">
      <div><span class="eyebrow">Import vs generated</span><h2>What the structured editor changed</h2><p>Formatting and directive order are normalised. Only semantic text changes are interesting.</p></div>
      <button class="btn btn-ghost btn-sm" type="button" data-action="restore-original">${icon('reset')}Restore original text</button>
    </div>
    ${renderDiff(state.originalText, text, { oldLabel: 'Imported', newLabel: 'Generated' })}
  </div>`;
}

function renderShell() {
  ensureSelection();
  const text = currentText();
  const analysis = analyzeConfig(state.doc, { text });
  const tabs = [
    { id: 'hosts', label: 'Hosts', count: state.doc.hosts.length },
    { id: 'global', label: 'Global & Match', count: (state.doc.global.options?.length || 0) + state.doc.matchBlocks.length },
    { id: 'preview', label: 'Preview', count: text ? text.split('\n').length - 1 : 0 },
    { id: 'analyze', label: 'Analyze', count: analysis.findings.length },
    { id: 'compare', label: 'Compare', count: state.originalText ? '' : '—' },
  ];
  return `${storageNotice()}
    ${pageHead({
      eyebrow: 'SSH config studio',
      title: 'Your ssh_config, with a safety net.',
      lede: 'Import a config, add hosts with guided controls, and see exactly what will be written. Every option has an explanation; risky values become visible findings instead of surprises.',
      actions: `<button class="btn btn-ghost btn-sm" type="button" data-action="bulk-edit">${icon('layers')}Bulk edit</button>
        <button class="btn btn-ghost btn-sm" type="button" data-action="examples">${icon('book')}Examples</button>
        <button class="btn btn-ghost btn-sm" type="button" data-action="import">${icon('upload')}Import</button>
        <button class="btn btn-ghost btn-sm" type="button" data-action="new">${icon('plus')}New</button>
        <button class="btn btn-ghost btn-sm" type="button" data-action="copy-config">${icon('copy')}Copy</button>
        <button class="btn btn-primary btn-sm" type="button" data-action="download-config">${icon('download')}Download config</button>`,
    })}
    <div class="studio-toolbar">
      <div class="studio-meta">
        <span class="file-pill">${icon('file')}${esc(state.filename || 'config')}</span>
        <span class="save-status ${state.dirty ? 'dirty' : ''}" data-save-status>${esc(saveStatusText())}</span>
        <span class="studio-updated">${state.savedAt ? `Edited ${esc(formatRelative(state.savedAt))}` : ''}</span>
      </div>
      <div class="studio-meta-right">
        ${state.bulkUndo ? `<button class="btn btn-ghost btn-sm" type="button" data-action="undo-bulk" title="${esc(state.bulkUndo.label)}">${icon('reset')}Undo bulk edit</button>` : ''}
        <span class="pill ${analysis.counts.error > 0 ? 'danger' : analysis.counts.warning > 0 ? 'warn' : 'ok'}">${analysis.score}/100 · ${esc(analysis.grade)}</span>
      </div>
    </div>
    <div class="tabbar" role="tablist" aria-label="Config studio views">
      ${tabs.map((tab) => `<button class="tab" type="button" role="tab" aria-selected="${state.tab === tab.id ? 'true' : 'false'}" data-tab="${tab.id}">${esc(tab.label)}${tab.count !== '' ? `<span class="tab-count">${esc(tab.count)}</span>` : ''}</button>`).join('')}
    </div>
    <div class="tab-panel" role="tabpanel">
      ${state.tab === 'hosts' ? renderHostsTab(analysis) : ''}
      ${state.tab === 'global' ? renderGlobalTab() : ''}
      ${state.tab === 'preview' ? renderPreviewTab() : ''}
      ${state.tab === 'analyze' ? renderAnalyzeTab(analysis) : ''}
      ${state.tab === 'compare' ? renderCompareTab() : ''}
    </div>
    <div class="studio-footer-links">
      <a href="#/learn/ssh-config-basics">${icon('book')}How ssh_config works</a>
      <a href="#/learn/troubleshooting">${icon('info')}Troubleshooting</a>
      <a href="#/security">${icon('shield')}Data handling</a>
    </div>`;
}

function renderEmpty(view) {
  view.innerHTML = `${storageNotice()}
    ${pageHead({
      eyebrow: 'SSH config studio',
      title: 'Start with your ssh_config.',
      lede: 'Import a file, paste it, or open a documented example. Everything happens in this browser tab; the server only serves static files.',
      actions: `<button class="btn btn-ghost btn-sm" type="button" data-action="examples">${icon('book')}Examples</button>
        <button class="btn btn-ghost btn-sm" type="button" data-action="new">${icon('plus')}New blank config</button>
        <button class="btn btn-primary btn-sm" type="button" data-action="import">${icon('upload')}Import config</button>`,
    })}
    ${emptyStateHTML({
      title: 'No config loaded',
      message: 'Import ~/.ssh/config or start from a known-good pattern. The editor explains each option and warns about dangerous combinations.',
      primaryLabel: 'Import ssh_config',
      secondaryLabel: 'Browse examples',
    })}
    <section class="section-block">
      <div class="section-head small"><div><h2>Quick examples</h2><p>Documentation addresses only. Open one to explore the editor.</p></div></div>
      <div class="quick-example-grid">${SAMPLES.map((sample) => `<button class="quick-example" type="button" data-load-sample="${esc(sample.id)}">
        <span class="pill">${esc(sample.short)}</span>
        <strong>${esc(sample.name)}</strong>
        <small>${esc(sample.description)}</small>
        <span class="quick-example-arch">${icon('route')}${esc(sample.architecture)}</span>
      </button>`).join('')}</div>
    </section>`;
  attachEvents(view);
}

function paint() {
  const view = document.getElementById('view');
  if (!state?.doc) {
    renderEmpty(view);
    return;
  }
  if (state.dirty) saveNow();
  ensureSelection();
  view.innerHTML = renderShell();
  attachEvents(view);
  updateSaveStatus();
}

function renderConfigPage(view) {
  if (!loadExistingState()) {
    state = null;
    renderEmpty(view);
    return null;
  }
  paint();
  return () => {
    if (state?.dirty) saveNow();
  };
}

function reselectAfterDelete(index) {
  const hosts = state.doc.hosts;
  state.selectedId = hosts[Math.min(index, hosts.length - 1)]?.id || null;
}

function applySecurityPreset() {
  const host = selectedHost();
  if (!host) return;
  confirmDialog({
    title: 'Apply a security-first preset?',
    message: 'This sets conservative values on the selected host. Review each one; there is no single secure default for every environment.',
    confirmLabel: 'Apply preset',
    details: SECURITY_PRESET_NOTES,
    detailsTitle: 'What the preset changes',
  }).then((ok) => {
    if (!ok) return;
    Object.assign(host, SECURITY_PRESET);
    markDirty();
    paint();
    toast('Security preset applied. Review the findings and test the host.', { tone: 'ok' });
  });
}

function moveHost(direction) {
  const host = selectedHost();
  if (!host || ![-1, 1].includes(direction)) return;
  const sections = orderedSections();
  sections.forEach((section, index) => {
    section.ref.order = index;
  });
  const position = sections.findIndex((section) => section.kind === 'host' && section.ref.id === host.id);
  const target = position + direction;
  if (position < 0 || target < 0 || target >= sections.length) return;
  const a = sections[position].ref;
  const b = sections[target].ref;
  const temporary = a.order;
  a.order = b.order;
  b.order = temporary;
  markDirty();
  paint();
  toast(direction < 0 ? 'Host moved earlier.' : 'Host moved later.', { tone: 'ok', duration: 1800 });
}

function openBulkEditor(initialField = 'identities') {
  if (!state?.doc) return;
  openBulkEditDialog({
    doc: state.doc,
    initialField,
    onApply: (result, request, meta) => {
      const snapshot = typeof structuredClone === 'function'
        ? structuredClone(state.doc)
        : JSON.parse(JSON.stringify(state.doc));
      state.doc = result.doc;
      state.selectedId = state.doc.hosts.some((host) => host.id === state.selectedId)
        ? state.selectedId
        : (state.doc.hosts[0]?.id || null);
      state.bulkUndo = {
        doc: snapshot,
        label: request.target === 'global'
          ? `Global ${meta.label}`
          : `${meta.label} on ${result.changedCount} host${result.changedCount === 1 ? '' : 's'}`,
      };
      state.tab = request.target === 'global' ? 'global' : 'hosts';
      markDirty({ clearUndo: false });
      paint();
      toast(
        request.target === 'global'
          ? 'Bulk change applied to the global defaults. Use Undo if this was not intended.'
          : `Bulk change applied to ${result.changedCount} host${result.changedCount === 1 ? '' : 's'}. Use Undo if this was not intended.`,
        { tone: 'ok', duration: 5200 },
      );
    },
  });
}

function undoBulkEdit() {
  if (!state.bulkUndo) return;
  state.doc = state.bulkUndo.doc;
  state.bulkUndo = null;
  state.selectedId = state.doc.hosts.some((host) => host.id === state.selectedId)
    ? state.selectedId
    : (state.doc.hosts[0]?.id || null);
  markDirty({ clearUndo: false });
  paint();
  toast('Bulk edit undone.', { tone: 'ok' });
}

function addHost() {
  const host = createEmptyHost(uniqueAlias(`host-${state.doc.hosts.length + 1}`));
  host.order = nextSectionOrder();
  state.doc.hosts.push(host);
  state.selectedId = host.id;
  state.tab = 'hosts';
  markDirty();
  paint();
  document.querySelector('[data-host-field="aliases"]')?.focus();
}

function duplicateHost() {
  const host = selectedHost();
  if (!host) return;
  const copy = cloneHost(host);
  const base = `${hostLabel(host)}-copy`;
  copy.aliases = uniqueAlias(base);
  copy.order = nextSectionOrder();
  state.doc.hosts.push(copy);
  state.selectedId = copy.id;
  markDirty();
  paint();
  toast('Host duplicated. Check that the alias and keys are what you intended.', { tone: 'ok' });
}

function deleteHost() {
  const host = selectedHost();
  if (!host) return;
  confirmDialog({
    title: `Delete host “${hostLabel(host)}”?`,
    message: 'The Host block is removed from this browser document. The generated config changes immediately.',
    confirmLabel: 'Delete host',
    tone: 'danger',
    details: ['The original imported text is still kept for comparison until the document is replaced.'],
  }).then((ok) => {
    if (!ok) return;
    const index = state.doc.hosts.findIndex((item) => item.id === host.id);
    if (index < 0) return;
    state.doc.hosts.splice(index, 1);
    reselectAfterDelete(index);
    markDirty();
    paint();
  });
}

function addOption(list, keyword, value = '') {
  list.push({ keyword, value });
}

function addSecureGlobalDefaults() {
  const defaults = [
    ['HashKnownHosts', 'yes'],
    ['AddKeysToAgent', 'confirm'],
    ['IdentitiesOnly', 'yes'],
    ['ServerAliveInterval', '30'],
    ['ServerAliveCountMax', '3'],
    ['TCPKeepAlive', 'yes'],
    ['ForwardAgent', 'no'],
    ['PasswordAuthentication', 'no'],
    ['PubkeyAuthentication', 'yes'],
    ['PreferredAuthentications', 'publickey'],
  ];
  const existing = new Set(state.doc.global.options.map((option) => option.keyword.toLowerCase()));
  let added = 0;
  for (const [keyword, value] of defaults) {
    if (!existing.has(keyword.toLowerCase())) {
      state.doc.global.options.push({ keyword, value });
      added += 1;
    }
  }
  if (added === 0) {
    toast('The secure defaults are already present.', { tone: 'neutral' });
    return;
  }
  markDirty();
  paint();
  toast(`Added ${added} safe global default${added === 1 ? '' : 's'}. Review StrictHostKeyChecking separately.`, { tone: 'ok' });
}

async function restoreOriginal() {
  if (!state.originalText) return;
  const ok = await confirmDialog({
    title: 'Restore the imported text?',
    message: 'The structured edits will be replaced by the text captured at import. The original remains available.',
    confirmLabel: 'Restore original',
    tone: 'danger',
  });
  if (!ok) return;
  const doc = parseSshConfig(state.originalText);
  state.doc = doc;
  state.selectedId = doc.hosts[0]?.id || null;
  markDirty();
  paint();
  toast('Original text restored. Save or download it if that is the version you want.', { tone: 'ok' });
}

function applyRawText() {
  const area = document.querySelector('[data-raw-editor]');
  if (!area) return;
  if (containsPrivateKeyMaterial(area.value)) {
    toast('Private key material detected. ssh_config must contain key paths, never key contents. Nothing was applied.', { tone: 'danger', duration: 8000 });
    return;
  }
  try {
    const doc = parseSshConfig(area.value);
    state.doc = doc;
    state.selectedId = doc.hosts[0]?.id || null;
    markDirty();
    paint();
    toast('Raw text parsed and applied. Review the Analyze tab.', { tone: 'ok' });
  } catch (error) {
    toast(error.message || 'Could not parse the raw text.', { tone: 'danger' });
  }
}

function attachEvents(view) {
  view.querySelectorAll('[data-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      state.tab = button.dataset.tab;
      paint();
    });
  });

  view.querySelectorAll('[data-action]').forEach((button) => {
    button.addEventListener('click', () => {
      switch (button.dataset.action) {
        case 'import': importIntoEditor(); break;
        case 'examples': openExamplesDialog(loadSampleIntoEditor); break;
        case 'new': newDocument(); break;
        case 'add-host': addHost(); break;
        case 'bulk-edit': openBulkEditor(button.dataset.bulkField || 'identities'); break;
        case 'undo-bulk': undoBulkEdit(); break;
        case 'move-host': moveHost(Number(button.dataset.direction)); break;
        case 'duplicate-host': duplicateHost(); break;
        case 'delete-host': deleteHost(); break;
        case 'security-preset': applySecurityPreset(); break;
        case 'copy-config': copyText(currentText(), 'Generated ssh_config copied.'); break;
        case 'download-config': downloadText(safeFilename(state.filename || 'config', 'config'), currentText(), 'text/plain;charset=utf-8'); break;
        case 'tab-preview': state.tab = 'preview'; paint(); break;
        case 'apply-raw': applyRawText(); break;
        case 'reset-raw': paint(); break;
        case 'restore-original': restoreOriginal(); break;
        case 'secure-global-defaults': addSecureGlobalDefaults(); break;
        case 'add-extra': addExtra(); break;
        case 'remove-extra': removeExtra(Number(button.dataset.index)); break;
        case 'add-identity': addRepeater('identities', '~/.ssh/id_ed25519'); break;
        case 'remove-identity': removeRepeater(button.dataset.list || 'identities', Number(button.dataset.index)); break;
        case 'add-forward': addForward(button.dataset.list); break;
        case 'remove-forward': removeRepeater(button.dataset.list, Number(button.dataset.index)); break;
        case 'add-global': addGlobal(); break;
        case 'remove-global': removeGlobal(Number(button.dataset.index)); break;
        case 'remove-match': removeMatch(button.dataset.id); break;
        default: break;
      }
    });
  });

  view.querySelectorAll('[data-load-sample]').forEach((button) => {
    button.addEventListener('click', () => {
      const sample = SAMPLES.find((item) => item.id === button.dataset.loadSample);
      if (sample) loadSampleIntoEditor(sample);
    });
  });

  view.querySelectorAll('[data-select-host]').forEach((button) => {
    button.addEventListener('click', () => {
      state.selectedId = button.dataset.selectHost;
      state.tab = 'hosts';
      paint();
    });
  });

  view.querySelectorAll('[data-goto-host]').forEach((button) => {
    button.addEventListener('click', () => {
      state.selectedId = button.dataset.gotoHost;
      state.tab = 'hosts';
      paint();
    });
  });

  view.querySelectorAll('[data-proxy-template]').forEach((button) => {
    button.addEventListener('click', () => {
      const template = PROXY_COMMAND_TEMPLATES.find((item) => item.id === button.dataset.proxyTemplate);
      const host = selectedHost();
      if (!template || !host) return;
      host.proxyCommand = template.value;
      markDirty();
      const textarea = document.querySelector('[data-host-field="proxyCommand"]');
      if (textarea) textarea.value = template.value;
      toast(`${template.label} template inserted. Replace the example gateway and verify certificates.`, { tone: 'ok' });
    });
  });

  const search = view.querySelector('[data-host-search]');
  if (search) {
    search.addEventListener('input', () => {
      const query = search.value.trim().toLowerCase();
      view.querySelectorAll('.host-list-item').forEach((item) => {
        const text = item.textContent.toLowerCase();
        item.hidden = Boolean(query) && !text.includes(query);
      });
    });
  }

  view.querySelectorAll('[data-host-field]').forEach((input) => {
    const handler = () => {
      const host = selectedHost();
      if (!host) return;
      const key = input.dataset.hostField;
      if (key === 'comments') {
        host.comments = input.value.split('\n').map((line) => line.trim()).filter(Boolean);
      } else {
        host[key] = input.value;
      }
      markDirty();
    };
    input.addEventListener('input', handler);
    input.addEventListener('change', () => {
      handler();
      saveNow();
    });
  });

  view.querySelectorAll('[data-identity-index]').forEach((input) => {
    input.addEventListener('input', () => {
      const host = selectedHost();
      if (!host) return;
      host.identities[Number(input.dataset.identityIndex)] = input.value;
      markDirty();
    });
    input.addEventListener('change', () => {
      markDirty();
      saveNow();
    });
  });

  view.querySelectorAll('[data-forward-index]').forEach((input) => {
    input.addEventListener('input', () => {
      const host = selectedHost();
      if (!host) return;
      const list = input.dataset.forwardList;
      host[list][Number(input.dataset.forwardIndex)] = input.value;
      markDirty();
    });
    input.addEventListener('change', () => {
      markDirty();
      saveNow();
    });
  });

  view.querySelectorAll('[data-extra-index]').forEach((input) => {
    input.addEventListener('input', () => {
      const host = selectedHost();
      if (!host) return;
      const option = host.extraOptions[Number(input.dataset.extraIndex)];
      if (!option) return;
      option[input.dataset.extraField] = input.value;
      if (input.dataset.extraField === 'keyword') {
        const known = EXTRA_OPTION_BY_KEYWORD.get(input.value.trim().toLowerCase());
        const row = input.closest('.extra-option-row');
        const help = row?.querySelector('.extra-help');
        if (help) help.textContent = known?.help || 'Custom directive. Confirm the exact syntax in the ssh_config man page for your OpenSSH version.';
      }
      markDirty();
    });
    input.addEventListener('change', () => {
      markDirty();
      saveNow();
    });
  });

  view.querySelectorAll('[data-global-index]').forEach((input) => {
    input.addEventListener('input', () => {
      const option = state.doc.global.options[Number(input.dataset.globalIndex)];
      if (!option) return;
      option[input.dataset.globalField] = input.value;
      if (input.dataset.globalField === 'keyword') {
        const known = GLOBAL_OPTION_BY_KEYWORD.get(input.value.trim().toLowerCase());
        const row = input.closest('.global-option-row');
        const help = row?.querySelector('.extra-help');
        if (help) help.textContent = known?.help || 'Custom global directive. Confirm it in the ssh_config man page for your OpenSSH version.';
      }
      markDirty();
    });
    input.addEventListener('change', () => {
      markDirty();
      saveNow();
    });
  });
}

function addExtra() {
  const host = selectedHost();
  if (!host) return;
  const picker = document.querySelector('[data-extra-picker]');
  const keyword = picker?.value === '__custom' ? '' : (picker?.value || '');
  host.extraOptions.push({ id: `opt-${Date.now().toString(36)}`, keyword, value: '' });
  markDirty();
  paint();
  const rows = document.querySelectorAll('[data-extra-row]');
  const last = rows[rows.length - 1];
  const input = last?.querySelector('[data-extra-field="keyword"]');
  input?.focus();
}

function removeExtra(index) {
  const host = selectedHost();
  if (!host) return;
  host.extraOptions.splice(index, 1);
  markDirty();
  paint();
}

function addRepeater(list, value) {
  const host = selectedHost();
  if (!host) return;
  host[list].push(value);
  markDirty();
  paint();
}

function removeRepeater(list, index) {
  const host = selectedHost();
  if (!host || !Array.isArray(host[list])) return;
  host[list].splice(index, 1);
  markDirty();
  paint();
}

function addForward(list) {
  const host = selectedHost();
  if (!host || !['localForwards', 'remoteForwards', 'dynamicForwards'].includes(list)) return;
  const values = {
    localForwards: '127.0.0.1:8080:target.internal:80',
    remoteForwards: '127.0.0.1:9000:localhost:9000',
    dynamicForwards: '127.0.0.1:1080',
  };
  host[list].push(values[list]);
  markDirty();
  paint();
  const inputs = document.querySelectorAll(`[data-forward-list="${list}"]`);
  inputs[inputs.length - 1]?.focus();
}

function addGlobal() {
  const picker = document.querySelector('[data-global-picker]');
  const keyword = picker?.value === '__custom' ? '' : (picker?.value || '');
  state.doc.global.options.push({ keyword, value: '' });
  markDirty();
  paint();
}

function removeGlobal(index) {
  state.doc.global.options.splice(index, 1);
  markDirty();
  paint();
}

function removeMatch(id) {
  confirmDialog({
    title: 'Remove this Match block?',
    message: 'Match conditions are preserved raw. Removing the block may change which users, keys or routes apply.',
    confirmLabel: 'Remove block',
    tone: 'danger',
  }).then((ok) => {
    if (!ok) return;
    state.doc.matchBlocks = state.doc.matchBlocks.filter((block) => block.id !== id);
    markDirty();
    paint();
  });
}

export { renderConfigPage };
