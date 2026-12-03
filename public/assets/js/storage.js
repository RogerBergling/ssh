/**
 * Browser-local persistence. Nothing is uploaded.
 *
 * The server has no write path. Config text, the imported original for diffing,
 * and the connection-builder draft live in localStorage unless the browser
 * blocks storage, in which case an in-memory fallback keeps this tab usable.
 */

const CONFIG_KEY = 'ssh-workbench.config.v1';
const BUILDER_KEY = 'ssh-workbench.builder.v1';
const SETTINGS_KEY = 'ssh-workbench.settings.v1';

export const CONFIG_LIMIT_BYTES = 512 * 1024;
export const BUILDER_LIMIT_BYTES = 64 * 1024;

let memory = new Map();
const persistent = detectStorage();

function detectStorage() {
  try {
    const probe = '__ssh_workbench_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

function readRaw(key) {
  try {
    const value = localStorage.getItem(key);
    return value ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

function writeRaw(key, value, limit) {
  if (byteLength(value) > limit) {
    return { ok: false, error: new Error('The value exceeds the local storage limit.') };
  }
  try {
    localStorage.setItem(key, value);
    memory.delete(key);
    emitChange();
    return { ok: true };
  } catch (error) {
    memory.set(key, value);
    emitChange();
    return {
      ok: true,
      memoryOnly: true,
      warning: 'Browser storage is full or unavailable. This change is kept in memory for the current tab only. Export before closing.',
      error,
    };
  }
}

function removeRaw(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage may be blocked.
  }
  memory.delete(key);
  emitChange();
}

function emitChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ssh-workbench:data', { detail: {} }));
  }
}

function parseJson(value, fallback = null) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function byteLength(value) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(value ?? '')).length;
  return new Blob([String(value ?? '')]).size;
}

export function isPersistent() {
  return persistent;
}

export function getConfig() {
  const record = parseJson(readRaw(CONFIG_KEY));
  if (!record || typeof record.text !== 'string') return null;
  return {
    text: record.text,
    originalText: typeof record.originalText === 'string' ? record.originalText : '',
    filename: typeof record.filename === 'string' ? record.filename : 'config',
    updatedAt: Number(record.updatedAt) || Date.now(),
  };
}

export function saveConfig({ text, originalText = '', filename = 'config' }) {
  if (typeof text !== 'string') return { ok: false, error: new Error('Config text must be a string.') };
  const record = {
    text,
    originalText: typeof originalText === 'string' ? originalText : '',
    filename: String(filename || 'config').slice(0, 128),
    updatedAt: Date.now(),
  };
  return writeRaw(CONFIG_KEY, JSON.stringify(record), CONFIG_LIMIT_BYTES);
}

export function clearConfig() {
  removeRaw(CONFIG_KEY);
}

export function getBuilderDraft() {
  return parseJson(readRaw(BUILDER_KEY));
}

export function saveBuilderDraft(state) {
  try {
    return writeRaw(BUILDER_KEY, JSON.stringify(state), BUILDER_LIMIT_BYTES);
  } catch (error) {
    return { ok: false, error };
  }
}

export function clearBuilderDraft() {
  removeRaw(BUILDER_KEY);
}

export function getSettings() {
  const settings = parseJson(readRaw(SETTINGS_KEY), {});
  return settings && typeof settings === 'object' ? settings : {};
}

export function saveSettings(patch) {
  const current = getSettings();
  return writeRaw(SETTINGS_KEY, JSON.stringify({ ...current, ...patch }), 16 * 1024);
}

export function clearAll() {
  removeRaw(CONFIG_KEY);
  removeRaw(BUILDER_KEY);
}

export const STORAGE_KEYS = Object.freeze({ CONFIG_KEY, BUILDER_KEY, SETTINGS_KEY });
