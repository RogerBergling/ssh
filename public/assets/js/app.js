import { applyBuildInfo, loadBuildInfo } from './version.js';
import { getSettings, saveSettings, STORAGE_KEYS } from './storage.js';
import { icon } from './ui.js';

const view = document.getElementById('view');
const themeToggle = document.getElementById('theme-toggle');
let activeCleanup = null;
let renderSequence = 0;

const TITLES = {
  home: 'SSH Workbench — config, tunnels and connection flows',
  config: 'SSH config studio · SSH Workbench',
  connect: 'Connection builder · SSH Workbench',
  learn: 'Learn SSH · SSH Workbench',
  glossary: 'Glossary · SSH Workbench',
  security: 'Security & privacy · SSH Workbench',
  notfound: 'Not found · SSH Workbench',
};

function parseRoute() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [beforeQuery, queryPart = ''] = raw.split('?');
  const [pathPart, fragment = ''] = beforeQuery.split('#');
  const segments = pathPart.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  const page = segments[0] || 'home';
  const param = segments.slice(1).join('/');
  return { page, param, fragment, query: new URLSearchParams(queryPart) };
}

function setNav(page) {
  const map = {
    home: 'home',
    config: 'config',
    connect: 'connect',
    learn: 'learn',
    glossary: 'learn',
    security: 'security',
    notfound: '',
  };
  document.querySelectorAll('.nav a').forEach((anchor) => {
    const active = Boolean(map[page]) && anchor.dataset.nav === map[page];
    anchor.classList.toggle('active', active);
    if (active) anchor.setAttribute('aria-current', 'page');
    else anchor.removeAttribute('aria-current');
  });
}

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
}

async function loadPage(page, param, query) {
  switch (page) {
    case 'home': {
      const { renderHome } = await import('./pages/home.js');
      return renderHome(view, query);
    }
    case 'config': {
      const { renderConfigPage } = await import('./pages/config.js');
      return renderConfigPage(view, param, query);
    }
    case 'connect': {
      const { renderConnectPage } = await import('./pages/connect.js');
      return renderConnectPage(view, param, query);
    }
    case 'learn': {
      const { renderLearnPage } = await import('./pages/learn.js');
      return renderLearnPage(view, param, query);
    }
    case 'glossary': {
      const { renderGlossaryPage } = await import('./pages/glossary.js');
      return renderGlossaryPage(view, query);
    }
    case 'security': {
      const { renderSecurityPage } = await import('./pages/security.js');
      return renderSecurityPage(view, query);
    }
    default:
      return renderNotFound(view, page);
  }
}

function renderNotFound(target, page) {
  target.innerHTML = `<section class="empty-state">
    <div class="empty-icon">${icon('search')}</div>
    <h2>Page not found</h2>
    <p>There is no route for <code>${escapeHTML(page)}</code>. The address may be mistyped, or a link may be from an older version.</p>
    <div class="empty-actions">
      <a class="btn btn-primary" href="#/">${icon('home')}Go home</a>
      <a class="btn btn-ghost" href="#/config">Open SSH config</a>
    </div>
  </section>`;
  return null;
}

function showLoading() {
  view.innerHTML = `<div class="loading" role="status"><span class="spinner"></span> Loading SSH Workbench…</div>`;
}

function showError(error) {
  console.error(error);
  view.innerHTML = `<section class="empty-state">
    <div class="empty-icon error">${icon('warning')}</div>
    <h2>This view could not be loaded</h2>
    <p>The application hit an unexpected error while rendering. Reload the page to try again. Browser-local work has not been sent anywhere.</p>
    <div class="empty-actions">
      <button class="btn btn-primary" type="button" data-action="reload">${icon('reset')}Reload</button>
      <a class="btn btn-ghost" href="#/">Go home</a>
    </div>
    <details class="error-detail"><summary>Technical detail</summary><pre>${escapeHTML(error?.stack || error?.message || String(error))}</pre></details>
  </section>`;
  view.querySelector('[data-action="reload"]')?.addEventListener('click', () => location.reload());
}

async function render() {
  const sequence = ++renderSequence;
  const { page, param, query } = parseRoute();
  const isCurrent = () => sequence === renderSequence;

  if (typeof activeCleanup === 'function') {
    try {
      activeCleanup();
    } catch (error) {
      console.warn('Page cleanup failed', error);
    }
  }
  activeCleanup = null;

  setNav(page);
  document.title = TITLES[page] || TITLES.notfound;

  if (!location.hash) history.replaceState(null, '', '#/');

  showLoading();
  window.scrollTo({ top: 0, behavior: 'instant' });

  try {
    const cleanup = await loadPage(page, param, query);
    if (!isCurrent()) {
      if (typeof cleanup === 'function') cleanup();
      return;
    }
    activeCleanup = typeof cleanup === 'function' ? cleanup : null;
    const info = await loadBuildInfo();
    if (isCurrent()) applyBuildInfo(document, info);
  } catch (error) {
    if (isCurrent()) showError(error);
    return;
  }

  view.focus({ preventScroll: true });
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  if (themeToggle) {
    themeToggle.setAttribute('aria-pressed', theme === 'light' ? 'true' : 'false');
    themeToggle.setAttribute('aria-label', theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
    themeToggle.title = theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme';
  }
}

function defaultTheme() {
  const configured = window.__APP_THEME__;
  if (configured === 'light' || configured === 'dark') return configured;
  if (configured === 'system') {
    return window.matchMedia?.('(prefers-color-scheme: light)')?.matches ? 'light' : 'dark';
  }
  return 'dark';
}

function initTheme() {
  const settings = getSettings();
  applyTheme(settings.theme || defaultTheme());
  themeToggle?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    applyTheme(next);
    saveSettings({ theme: next });
  });
}

function initShortcuts() {
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const dialog = document.querySelector('dialog[open]');
      if (dialog) dialog.close();
    }
  });
}

window.addEventListener('hashchange', render);
window.addEventListener('ssh-workbench:reload', render);
window.addEventListener('storage', (event) => {
  // Config and builder writes are intentionally not hot-reloaded into another
  // tab: last-write-wins plus a re-render can overwrite the active editor.
  if (event.key === STORAGE_KEYS.SETTINGS_KEY) {
    const settings = getSettings();
    applyTheme(settings.theme || defaultTheme());
  }
});
window.addEventListener('ssh-workbench:settings', () => {
  const settings = getSettings();
  applyTheme(settings.theme || defaultTheme());
});

initTheme();
initShortcuts();
loadBuildInfo().then((info) => applyBuildInfo(document, info));
render();
