/**
 * Shared UI helpers. Every user-controlled string must pass through esc()
 * before it becomes HTML. Static icon markup is the only trusted HTML here.
 */

import { CONFIG_LIMIT_BYTES, byteLength, isPersistent } from './storage.js';

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
}

export const ICONS = {
  home: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m3 10.5 9-7 9 7V21H3Z"/><path d="M9 21v-6h6v6"/></svg>',
  terminal: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/></svg>',
  sliders: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/></svg>',
  network: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="5" cy="12" r="2.5"/><circle cx="19" cy="6" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M7.5 12h3.5c2 0 2-6 5.5-6M11 12c2 0 2 6 5.5 6"/></svg>',
  shield: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4.5 6v5.5c0 4.7 3.2 8 7.5 9.5 4.3-1.5 7.5-4.8 7.5-9.5V6Z"/><path d="m9 12 2 2 4-4"/></svg>',
  book: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5Z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/></svg>',
  search: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V3h8v3M19 6l-1 15H6L5 6M10 11v6M14 11v6"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  download: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>',
  upload: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 21h14"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>',
  warning: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.8 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/></svg>',
  error: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 17h.01"/></svg>',
  info: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  globe: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 4 5.6 4 9s-1.5 6.5-4 9c-2.5-2.5-4-5.6-4-9s1.5-6.5 4-9Z"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg>',
  up: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 15 6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  clock: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  code: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/></svg>',
  layers: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/></svg>',
  external: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3h7v7M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></svg>',
  sun: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/></svg>',
  key: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M14 9l2 2"/></svg>',
  route: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.5 19H14a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/></svg>',
  diagram: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="6" rx="1.5"/><rect x="14" y="15" width="7" height="6" rx="1.5"/><path d="M10 6h4a3 3 0 0 1 3 3v6M6.5 9v6a3 3 0 0 0 3 3H14"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m8 5 11 7-11 7Z"/></svg>',
  reset: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  save: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 3h12l4 4v14H3V3Z"/><path d="M8 3v6h8V3M7 21v-7h10v7"/></svg>',
  link: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/></svg>',
  x: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>',
  file: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6Z"/><path d="M14 3v5h5"/></svg>',
  list: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
  spark: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z"/><path d="M19 16v5M16.5 18.5h5"/></svg>',
};

export function icon(name) {
  return ICONS[name] || '';
}

export function formatDate(value, options = {}) {
  if (!value) return 'never';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    hourCycle: 'h23',
    ...options,
  });
}

export function formatRelative(value) {
  if (!value) return 'unknown';
  const date = value instanceof Date ? value : new Date(value);
  const delta = Date.now() - date.getTime();
  if (Number.isNaN(delta)) return String(value);
  const past = delta >= 0;
  const seconds = Math.abs(delta) / 1000;
  const units = [
    [60, 'second'],
    [60, 'minute'],
    [24, 'hour'],
    [30, 'day'],
    [12, 'month'],
    [Number.POSITIVE_INFINITY, 'year'],
  ];
  let amount = seconds;
  let unit = 'second';
  for (const [factor, name] of units) {
    if (amount < factor) {
      unit = name;
      break;
    }
    if (factor !== Number.POSITIVE_INFINITY) amount /= factor;
  }
  const rounded = Math.max(1, Math.round(amount));
  return `${rounded} ${unit}${rounded === 1 ? '' : 's'} ${past ? 'ago' : 'from now'}`;
}

export function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

export function debounce(fn, delay = 350) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

export const SEVERITY = {
  error: { label: 'Error', tone: 'danger', icon: 'error', order: 0 },
  warning: { label: 'Warning', tone: 'warn', icon: 'warning', order: 1 },
  recommendation: { label: 'Recommendation', tone: 'accent', icon: 'info', order: 2 },
  info: { label: 'Info', tone: 'neutral', icon: 'info', order: 3 },
};

export function severityPill(severity) {
  const meta = SEVERITY[severity] || SEVERITY.info;
  return `<span class="pill ${meta.tone}">${icon(meta.icon)}${meta.label}</span>`;
}

export function scoreGauge(score, grade) {
  const normalized = Math.max(0, Math.min(100, Number(score) || 0));
  return `<div class="score-gauge" style="--score:${normalized}" role="img" aria-label="Configuration score ${normalized} out of 100, grade ${esc(grade)}">
    <div class="score-gauge-inner"><strong>${normalized}</strong><span>${esc(grade)}</span></div>
  </div>`;
}

export function stat(value, label, tone = '') {
  return `<div class="stat ${tone}"><strong>${esc(value)}</strong><span>${esc(label)}</span></div>`;
}

export function toast(message, options = {}) {
  let region = document.querySelector('.toast');
  if (!region) {
    region = document.createElement('div');
    region.className = 'toast';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.append(region);
  }
  region.textContent = message;
  region.dataset.tone = options.tone || 'neutral';
  region.classList.add('visible');
  clearTimeout(region._timer);
  region._timer = setTimeout(() => region.classList.remove('visible'), options.duration || 3600);
}

export async function copyText(text, message = 'Copied to clipboard.') {
  try {
    await navigator.clipboard.writeText(text);
    toast(message, { tone: 'ok' });
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    toast(ok ? message : 'Could not copy. Select the text manually.', { tone: ok ? 'ok' : 'danger' });
    return ok;
  }
}

export function downloadText(filename, text, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename || 'config';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadJson(filename, value) {
  downloadText(filename, `${JSON.stringify(value, null, 2)}\n`, 'application/json;charset=utf-8');
}

export function confirmDialog({
  title = 'Confirm',
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  details = [],
  detailsTitle = 'What this changes',
} = {}) {
  if (typeof document === 'undefined' || !document.createElement('dialog').showModal) {
    return Promise.resolve(window.confirm([title, message, ...details].filter(Boolean).join('\n\n')));
  }
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'modal confirm-modal';
    dialog.innerHTML = `
      <div class="modal-card">
        <div class="modal-head">
          <span class="pill ${tone === 'danger' ? 'danger' : 'accent'}">${tone === 'danger' ? icon('warning') : icon('info')}Confirm</span>
          <h2>${esc(title)}</h2>
          ${message ? `<p class="modal-lede">${esc(message)}</p>` : ''}
        </div>
        ${details.length ? `<div class="modal-know"><h3>${esc(detailsTitle)}</h3><ul class="modal-details">${details.map((detail) => `<li>${esc(detail)}</li>`).join('')}</ul></div>` : ''}
        <div class="modal-actions">
          <button class="btn btn-ghost" data-action="cancel" type="button">${esc(cancelLabel)}</button>
          <button class="btn ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}" data-action="confirm" type="button">${esc(confirmLabel)}</button>
        </div>
      </div>`;
    document.body.append(dialog);
    const close = (value) => {
      if (dialog.open) dialog.close();
      resolve(value);
    };
    dialog.addEventListener('click', (event) => {
      const action = event.target.closest('[data-action]')?.dataset.action;
      if (action === 'cancel') close(false);
      if (action === 'confirm') close(true);
      if (event.target === dialog) close(false);
    });
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      close(false);
    });
    dialog.addEventListener('close', () => dialog.remove());
    dialog.showModal();
    dialog.querySelector('[data-action="confirm"]')?.focus();
  });
}

function validateImport(text, limit) {
  if (!text.trim()) return 'The text is empty.';
  if (text.includes('\0')) return 'The text contains NUL bytes. Import a plain-text config rather than a binary file.';
  if (byteLength(text) > limit) {
    return `The text is larger than ${Math.round(limit / 1024)} KB, which is this app's local limit.`;
  }
  return null;
}

export async function readConfigFile(file, { limit = CONFIG_LIMIT_BYTES } = {}) {
  if (!file) return { error: 'No file selected.' };
  if (file.size > limit) {
    return { error: `“${file.name}” is ${formatBytes(file.size)}; the limit is ${formatBytes(limit)}.` };
  }
  try {
    const text = (await file.text()).replace(/^\uFEFF/, '');
    const error = validateImport(text, limit);
    if (error) return { error };
    return { text, filename: file.name };
  } catch {
    return { error: `Could not read “${file.name}”. Is it a text file?` };
  }
}

/** Import dialog with file picker, drag-and-drop and paste. */
export function openImportDialog({
  onLoad,
  title = 'Import ssh_config',
  limit = CONFIG_LIMIT_BYTES,
  accept = '.config,.cfg,.conf,.txt,text/plain',
  placeholder = 'Host myserver\\n    HostName server.example.com\\n    User roger\\n    IdentityFile ~/.ssh/id_ed25519',
} = {}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal import-modal';
  dialog.innerHTML = `
    <div class="modal-card">
      <div class="modal-head">
        <span class="pill accent">${icon('upload')}Local import</span>
        <h2>${esc(title)}</h2>
        <p class="modal-lede">The file is read by this browser tab. It is never uploaded, and the server has no write path.</p>
      </div>
      <label class="dropzone" data-dropzone>
        <input type="file" accept="${esc(accept)}" data-file-input class="visually-hidden">
        <span class="dropzone-icon">${icon('upload')}</span>
        <strong>Drop a config file here</strong>
        <span>or <span class="link-like">choose a file</span> — config, .cfg, .conf or .txt</span>
        <small>Maximum ${Math.round(limit / 1024)} KB. Commands and secrets are never executed.</small>
      </label>
      <div class="import-divider"><span>or paste it</span></div>
      <label class="field">
        <span>Configuration text</span>
        <textarea data-paste rows="8" spellcheck="false" placeholder="${esc(placeholder)}"></textarea>
      </label>
      <div class="import-error" data-import-error hidden></div>
      <div class="modal-privacy">
        ${icon('lock')}
        <p><strong>Only the browser sees this config.</strong> SSH Workbench stores the document in this browser's localStorage so it survives reload. On a shared computer, use a private window and clear data afterwards.</p>
      </div>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-action="cancel" type="button">Cancel</button>
        <button class="btn btn-primary" data-action="paste" type="button">${icon('arrow')}Load pasted config</button>
      </div>
    </div>`;
  document.body.append(dialog);

  const errorBox = dialog.querySelector('[data-import-error]');
  const paste = dialog.querySelector('[data-paste]');
  const showError = (message) => {
    errorBox.hidden = false;
    errorBox.textContent = message;
  };
  const close = () => {
    if (dialog.open) dialog.close();
  };
  const acceptText = (text, filename) => {
    close();
    onLoad?.(text, filename || 'config');
  };

  dialog.querySelector('[data-file-input]').addEventListener('change', async (event) => {
    const result = await readConfigFile(event.target.files?.[0], { limit });
    if (result.error) showError(result.error);
    else acceptText(result.text, result.filename);
  });
  const dropzone = dialog.querySelector('[data-dropzone]');
  dropzone.addEventListener('dragover', (event) => {
    event.preventDefault();
    dropzone.classList.add('dragging');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragging'));
  dropzone.addEventListener('drop', async (event) => {
    event.preventDefault();
    dropzone.classList.remove('dragging');
    const result = await readConfigFile(event.dataTransfer?.files?.[0], { limit });
    if (result.error) showError(result.error);
    else acceptText(result.text, result.filename);
  });

  dialog.addEventListener('click', (event) => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'cancel') close();
    if (action === 'paste') {
      const text = paste.value.replace(/^\uFEFF/, '');
      const error = validateImport(text, limit);
      if (error) showError(error);
      else acceptText(text, 'config');
    }
    if (event.target === dialog) close();
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
  setTimeout(() => paste.focus(), 30);
}

export function attachDropZone(element, { onFile, limit = CONFIG_LIMIT_BYTES } = {}) {
  if (!element) return () => {};
  const over = (event) => {
    event.preventDefault();
    element.classList.add('dragging');
  };
  const leave = () => element.classList.remove('dragging');
  const drop = async (event) => {
    event.preventDefault();
    element.classList.remove('dragging');
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    const result = await readConfigFile(file, { limit });
    if (result.error) toast(result.error, { tone: 'danger', duration: 6000 });
    else onFile?.(result.text, result.filename);
  };
  element.addEventListener('dragover', over);
  element.addEventListener('dragleave', leave);
  element.addEventListener('drop', drop);
  return () => {
    element.removeEventListener('dragover', over);
    element.removeEventListener('dragleave', leave);
    element.removeEventListener('drop', drop);
  };
}

export function emptyStateHTML({
  iconName = 'terminal',
  title = 'No SSH config loaded',
  message = 'Import an ssh_config, paste one, or open an example to start.',
  primaryLabel = 'Import config',
  primaryAction = 'import',
  secondaryLabel = 'Open an example',
  secondaryAction = 'sample',
} = {}) {
  return `<section class="empty-state">
    <div class="empty-icon">${icon(iconName)}</div>
    <h2>${esc(title)}</h2>
    <p>${esc(message)}</p>
    <div class="empty-actions">
      <button class="btn btn-primary" data-action="${esc(primaryAction)}" type="button">${icon('upload')}${esc(primaryLabel)}</button>
      <button class="btn btn-ghost" data-action="${esc(secondaryAction)}" type="button">${icon('book')}${esc(secondaryLabel)}</button>
    </div>
  </section>`;
}

export function storageNotice() {
  if (isPersistent()) return '';
  return `<div class="callout warn">${icon('warning')}<p><strong>Local storage is unavailable.</strong> Your config and connection draft will only last for this tab session. Check browser privacy settings or use a non-private window if you want persistence.</p></div>`;
}

export function privacyBanner() {
  return `<div class="privacy-banner">
    <div class="privacy-banner-icon">${icon('shield')}</div>
    <div>
      <strong>Your config and connection plan never leave this browser.</strong>
      <p>No account, no uploads, no server-side storage, no analytics. Generated scripts only touch the network when you run them.</p>
    </div>
    <a class="btn btn-ghost btn-sm" href="#/security">Security model</a>
  </div>`;
}

export function pageHead({ eyebrow, title, lede, actions = '' }) {
  return `<header class="page-head">
    <div class="page-head-copy">
      ${eyebrow ? `<span class="eyebrow">${esc(eyebrow)}</span>` : ''}
      <h1>${esc(title)}</h1>
      <p class="page-lede">${esc(lede)}</p>
    </div>
    ${actions ? `<div class="page-actions wrap">${actions}</div>` : ''}
  </header>`;
}

export function codeBlock(text, label = '') {
  return `<div class="code-block">
    ${label ? `<div class="code-block-head"><span>${esc(label)}</span></div>` : ''}
    <pre><code>${esc(text)}</code></pre>
  </div>`;
}
