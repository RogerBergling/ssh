/** Bulk-edit dialog shared by the config studio. */

import { HOST_FIELDS, HOST_OPTION_ORDER } from '../ssh/catalog.js';
import { applyBulkEdit, bulkFieldGroups } from '../ssh/bulk.js';
import { esc, icon } from '../ui.js';

const FIELD_META = new Map(
  HOST_OPTION_ORDER.map(([property, keyword, kind]) => [property, { property, keyword, kind }]),
);
const LIST_FIELDS = new Set(['identities', 'localForwards', 'remoteForwards', 'dynamicForwards']);

function fieldOptions() {
  const groups = bulkFieldGroups();
  return `${groups.map((group) => {
    const fields = group.fields
      .filter((field) => HOST_FIELDS[field])
      .map((field) => `<option value="${esc(field)}">${esc(HOST_FIELDS[field].label)}</option>`)
      .join('');
    return fields ? `<optgroup label="${esc(group.label)}">${fields}</optgroup>` : '';
  }).join('')}<option value="__custom">Custom directive / advanced option…</option>`;
}

function fieldMeta(field) {
  if (field === '__custom') return { kind: 'custom', type: 'custom', label: 'Custom directive' };
  const info = FIELD_META.get(field);
  const def = HOST_FIELDS[field];
  if (!info || !def) return null;
  return { ...info, type: def.type, label: def.label, def };
}

function operationsFor(meta) {
  if (meta.kind === 'custom') {
    return [
      ['set', 'Set or update directive'],
      ['remove', 'Remove directive'],
    ];
  }
  if (meta.property === 'identities' || meta.kind === 'forward') {
    return [
      ['add', 'Add values'],
      ['remove', 'Remove values'],
      ['replace', 'Replace all values'],
      ['clear', 'Clear all values'],
    ];
  }
  return [
    ['set', 'Set value'],
    ['clear', 'Clear value'],
  ];
}

function operationNeedsValue(operation, meta) {
  if (operation === 'clear') return false;
  if (operation === 'remove') return meta.kind === 'custom' ? false : true;
  return true;
}

function valuesSummary(request, label) {
  if (request.operation === 'clear') return `Clear ${label}`;
  if (request.field === '__custom') {
    return request.operation === 'remove'
      ? `Remove directive ${request.keyword || ''}`.trim()
      : `Set ${request.keyword || 'directive'}=${request.value || ''}`;
  }
  const values = Array.isArray(request.values)
    ? request.values.filter((value) => String(value || '').trim())
    : [request.value].filter((value) => String(value || '').trim());
  const shown = values.map((value) => String(value).trim()).slice(0, 3).join(', ');
  const more = values.length > 3 ? ` +${values.length - 3} more` : '';
  const verb = request.operation === 'add'
    ? 'Add'
    : request.operation === 'replace'
      ? 'Replace with'
      : request.operation === 'remove'
        ? 'Remove'
        : 'Set';
  return `${verb} ${shown}${more}`;
}

export function openBulkEditDialog({ doc, initialField = 'identities', onApply }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal bulk-edit-modal';
  dialog.innerHTML = `<div class="modal-card">
    <div class="modal-head">
      <span class="pill violet">${icon('layers')}Bulk edit</span>
      <h2>Change every host at once</h2>
      <p class="modal-lede">Apply one reviewed option, key file, forward or raw directive to every Host block or to the global defaults. Nothing changes until you press Apply.</p>
    </div>
    <div class="bulk-grid">
      <label class="field">
        <span class="field-label">Apply to</span>
        <select data-bulk-target>
          <option value="hosts">Every Host block (${doc.hosts.length})</option>
          <option value="global">Global defaults</option>
        </select>
        <small class="field-help">Global defaults are read before Host blocks. For scalar options they can override host-specific values.</small>
      </label>
      <label class="field">
        <span class="field-label">Option</span>
        <select data-bulk-field>${fieldOptions()}</select>
        <small class="field-help">Curated options use the same validation and rendering as the normal editor.</small>
      </label>
      <label class="field">
        <span class="field-label">Operation</span>
        <select data-bulk-operation></select>
        <small class="field-help">List options support add, remove, replace and clear.</small>
      </label>
      <div class="field bulk-value-field" data-bulk-value-area></div>
    </div>
    <div class="bulk-custom" data-bulk-custom hidden>
      <label class="field"><span class="field-label">Directive name</span><input data-bulk-keyword placeholder="LogLevel" spellcheck="false"><small class="field-help">Unknown directives are preserved as advanced options.</small></label>
      <label class="field"><span class="field-label">Value</span><input data-bulk-value-custom placeholder="VERBOSE" spellcheck="false"><small class="field-help">Must fit on one line. Do not put private key material here.</small></label>
    </div>
    <div class="bulk-preview" data-bulk-preview></div>
    <div class="modal-actions">
      <button class="btn btn-ghost" type="button" data-action="cancel">Cancel</button>
      <button class="btn btn-primary" type="button" data-action="apply" disabled>Apply</button>
    </div>
  </div>`;
  document.body.append(dialog);

  const targetSelect = dialog.querySelector('[data-bulk-target]');
  const fieldSelect = dialog.querySelector('[data-bulk-field]');
  const operationSelect = dialog.querySelector('[data-bulk-operation]');
  const valueArea = dialog.querySelector('[data-bulk-value-area]');
  const customArea = dialog.querySelector('[data-bulk-custom]');
  const keywordInput = dialog.querySelector('[data-bulk-keyword]');
  const customValueInput = dialog.querySelector('[data-bulk-value-custom]');
  const preview = dialog.querySelector('[data-bulk-preview]');
  const applyButton = dialog.querySelector('[data-action="apply"]');

  targetSelect.value = doc.hosts.length > 0 ? 'hosts' : 'global';
  if ([...fieldSelect.options].some((option) => option.value === initialField)) {
    fieldSelect.value = initialField;
  } else {
    fieldSelect.value = 'identities';
  }

  function currentMeta() {
    return fieldMeta(fieldSelect.value);
  }

  function setOperationOptions(meta) {
    const options = operationsFor(meta);
    operationSelect.innerHTML = options.map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join('');
    operationSelect.value = options[0][0];
  }

  function renderValueArea(meta) {
    const operation = operationSelect.value;
    customArea.hidden = meta.kind !== 'custom';
    const customValueField = customValueInput.closest('.field');
    if (customValueField) customValueField.hidden = meta.kind !== 'custom' || !operationNeedsValue(operation, meta);
    if (!operationNeedsValue(operation, meta)) {
      valueArea.innerHTML = `<span class="field-label">Value</span><div class="bulk-no-value">No value is required for this operation.</div>`;
      return;
    }
    if (meta.kind === 'custom') {
      valueArea.innerHTML = `<span class="field-label">Value</span><div class="bulk-no-value">Enter the directive name and value in the fields below.</div>`;
      return;
    }
    if (meta.property === 'identities') {
      valueArea.innerHTML = `<label class="field span-2"><span class="field-label">IdentityFile paths</span><textarea rows="5" data-bulk-values spellcheck="false" placeholder="~/.ssh/id_ed25519&#10;~/.ssh/id_ed25519_backup"></textarea><small class="field-help">One path per line. Only paths belong here, never private key contents.</small></label>`;
      return;
    }
    if (meta.kind === 'forward') {
      const placeholders = {
        localForwards: '127.0.0.1:3389:192.0.2.20:3389\n127.0.0.1:8080:target.internal:80',
        remoteForwards: '127.0.0.1:9000:localhost:9000',
        dynamicForwards: '127.0.0.1:1080',
      };
      valueArea.innerHTML = `<label class="field span-2"><span class="field-label">${esc(meta.label)} specs</span><textarea rows="4" data-bulk-values spellcheck="false" placeholder="${esc(placeholders[meta.property] || '')}"></textarea><small class="field-help">One forwarding specification per line; IPv6 addresses use brackets. The generated config uses the two-argument form.</small></label>`;
      return;
    }
    if (meta.type === 'select' && meta.def?.options) {
      const options = meta.def.options.filter((option) => option.value !== '');
      valueArea.innerHTML = `<label class="field"><span class="field-label">${esc(meta.label)} value</span><select data-bulk-value>${options.map((option) => `<option value="${esc(option.value)}">${esc(option.label)}</option>`).join('')}</select><small class="field-help">Only values that are valid for this option are shown.</small></label>`;
      return;
    }
    valueArea.innerHTML = `<label class="field"><span class="field-label">${esc(meta.label)} value</span><input ${meta.type === 'number' ? 'type="number"' : 'type="text"'} data-bulk-value placeholder="${esc(meta.def?.placeholder || '')}" spellcheck="false"><small class="field-help">The value is applied to every selected target.</small></label>`;
  }

  function initialFieldSetup() {
    const meta = currentMeta();
    setOperationOptions(meta);
    renderValueArea(meta);
    updatePreview();
  }

  function requestFromForm() {
    const field = fieldSelect.value;
    const target = targetSelect.value;
    const operation = operationSelect.value;
    if (field === '__custom') {
      return {
        target,
        field,
        operation,
        keyword: keywordInput.value,
        value: customValueInput.value,
      };
    }
    const meta = currentMeta();
    if (meta.property === 'identities' || meta.kind === 'forward') {
      const textarea = valueArea.querySelector('[data-bulk-values]');
      return {
        target,
        field,
        operation,
        values: textarea ? textarea.value.split(/\r?\n/) : [],
      };
    }
    const value = valueArea.querySelector('[data-bulk-value]');
    return {
      target,
      field,
      operation,
      value: value ? value.value : '',
    };
  }

  function updatePreview() {
    const request = requestFromForm();
    const meta = currentMeta();
    const result = applyBulkEdit(doc, request);
    if (!result.ok) {
      preview.innerHTML = `<div class="callout danger">${icon('error')}<p>${esc(result.errors[0] || 'This change is not valid.')}</p></div>`;
      applyButton.disabled = true;
      applyButton.textContent = 'Apply';
      return;
    }
    const count = result.changedCount;
    applyButton.disabled = count === 0;
    applyButton.textContent = count > 0
      ? `Apply to ${request.target === 'global' ? 'global defaults' : `${count} host${count === 1 ? '' : 's'}`}`
      : 'No change to apply';
    const summary = valuesSummary(request, meta.label);
    const affected = result.affectedHosts.length > 0
      ? `<ul class="bulk-affected">${result.affectedHosts.slice(0, 12).map((label) => `<li>${esc(label)}</li>`).join('')}${result.affectedHosts.length > 12 ? `<li>…and ${result.affectedHosts.length - 12} more</li>` : ''}</ul>`
      : '';
    preview.innerHTML = `<div class="bulk-preview-head"><div><span class="eyebrow">Preview</span><strong>${count === 0 ? 'No change' : request.target === 'global' ? 'Global defaults will change' : `${count} host${count === 1 ? '' : 's'} will change`}</strong></div><span class="pill ${count === 0 ? 'neutral' : 'ok'}">${count === 0 ? 'ready' : 'reviewed'}</span></div>
      <p class="bulk-summary">${esc(summary)}</p>
      ${affected}
      ${result.warnings.map((warning) => `<div class="callout warn">${icon('warning')}<p>${esc(warning)}</p></div>`).join('')}
      ${count === 0 ? `<p class="bulk-empty">The selected hosts already have this value or there are no hosts in scope.</p>` : ''}`;
  }

  fieldSelect.addEventListener('change', () => {
    initialFieldSetup();
  });
  targetSelect.addEventListener('change', updatePreview);
  operationSelect.addEventListener('change', () => {
    const meta = currentMeta();
    const needsValue = operationNeedsValue(operationSelect.value, meta);
    const hasValueControl = Boolean(valueArea.querySelector('[data-bulk-values], [data-bulk-value]'));
    if (!needsValue || !hasValueControl || meta.kind === 'custom') {
      renderValueArea(meta);
    }
    updatePreview();
  });
  dialog.addEventListener('input', (event) => {
    if (event.target.matches('[data-bulk-keyword], [data-bulk-value], [data-bulk-values], [data-bulk-value-custom]')) updatePreview();
  });
  dialog.addEventListener('change', (event) => {
    if (event.target.matches('[data-bulk-value], [data-bulk-keyword]')) updatePreview();
  });

  dialog.addEventListener('click', (event) => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'cancel' || event.target === dialog) {
      dialog.close();
      return;
    }
    if (action === 'apply') {
      const request = requestFromForm();
      const result = applyBulkEdit(doc, request);
      if (!result.ok || result.changedCount === 0) {
        updatePreview();
        return;
      }
      dialog.close();
      onApply?.(result, request, currentMeta());
    }
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    dialog.close();
  });
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
  initialFieldSetup();
  setTimeout(() => fieldSelect.focus(), 30);
}
