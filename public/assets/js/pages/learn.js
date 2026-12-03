import {
  LEARN_ARTICLES,
  LEARN_BY_SLUG,
  LEARN_CATEGORIES,
  LEARNING_PATH,
} from '../data/learn.js';
import { copyText, esc, icon, pageHead } from '../ui.js';

function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';
}

function uniqueHeadings(blocks) {
  const seen = new Map();
  const headings = [];
  for (const block of blocks) {
    if (block.type !== 'h2') continue;
    let id = slugify(block.text);
    const count = (seen.get(id) || 0) + 1;
    seen.set(id, count);
    if (count > 1) id = `${id}-${count}`;
    headings.push({ id, text: block.text });
  }
  return headings;
}

function renderBlock(block) {
  switch (block.type) {
    case 'p':
      return `<p>${block.html}</p>`;
    case 'h3':
      return `<h3>${esc(block.text)}</h3>`;
    case 'ul':
      return `<ul>${block.items.map((item) => `<li>${item}</li>`).join('')}</ul>`;
    case 'ol':
      return `<ol>${block.items.map((item) => `<li>${item}</li>`).join('')}</ol>`;
    case 'code':
      return `<div class="learn-code"><div class="learn-code-head"><span>${esc(block.label || 'Shell')}</span><span>copy-ready</span></div><pre><code>${esc(block.text)}</code></pre></div>`;
    case 'callout':
      return `<div class="callout ${esc(block.tone || 'info')}">${icon(block.tone === 'danger' ? 'warning' : block.tone === 'warn' ? 'warning' : 'info')}<p>${block.title ? `<strong>${esc(block.title)}.</strong> ` : ''}${block.html}</p></div>`;
    case 'table':
      return `<div class="table-scroll"><table class="learn-table"><thead><tr>${block.headers.map((header) => `<th>${header}</th>`).join('')}</tr></thead><tbody>${block.rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    case 'steps':
      return `<ol class="learn-steps">${block.items.map((item) => `<li><strong>${esc(item.title)}</strong><p>${item.html}</p></li>`).join('')}</ol>`;
    default:
      return '';
  }
}

function renderArticle(article) {
  const headings = uniqueHeadings(article.blocks);
  const currentIndex = LEARNING_PATH.indexOf(article.slug);
  const previous = currentIndex > 0 ? LEARN_BY_SLUG.get(LEARNING_PATH[currentIndex - 1]) : null;
  const next = currentIndex >= 0 && currentIndex < LEARNING_PATH.length - 1 ? LEARN_BY_SLUG.get(LEARNING_PATH[currentIndex + 1]) : null;
  const related = (article.related || []).map((slug) => LEARN_BY_SLUG.get(slug)).filter(Boolean);
  let headingIndex = 0;
  const content = article.blocks.map((block) => {
    if (block.type === 'h2') {
      const heading = headings[headingIndex];
      headingIndex += 1;
      return `<h2 id="${esc(heading?.id || slugify(block.text))}">${esc(block.text)}</h2>`;
    }
    return renderBlock(block);
  }).join('');

  return `${pageHead({
    eyebrow: `${article.category} · ${article.level} · ${article.minutes} min`,
    title: article.title,
    lede: article.summary,
    actions: `<a class="btn btn-ghost btn-sm" href="#/learn">${icon('book')}All articles</a><button class="btn btn-ghost btn-sm" type="button" data-action="copy-link">${icon('link')}Copy link</button>`,
  })}
  <div class="article-layout">
    <article class="article-body">
      ${content}
      <div class="article-next">
        ${previous ? `<a class="article-nav" href="#/learn/${esc(previous.slug)}"><span>Previous</span><strong>${esc(previous.title)}</strong></a>` : '<span></span>'}
        ${next ? `<a class="article-nav next" href="#/learn/${esc(next.slug)}"><span>Next</span><strong>${esc(next.title)}</strong></a>` : '<span></span>'}
      </div>
      <div class="cta-panel">
        <div>
          <span class="eyebrow">Apply it</span>
          <h2>Turn this into a reviewed config</h2>
          <p>Use the config studio or connection builder, then validate the result with <code>ssh -G</code> and your target OpenSSH version.</p>
        </div>
        <div class="link-row">
          <a class="btn btn-primary" href="#/config">${icon('sliders')}Open config studio</a>
          <a class="btn btn-ghost" href="#/connect">${icon('network')}Build a connection</a>
        </div>
      </div>
    </article>
    <aside class="article-side">
      <div class="article-toc panel-card">
        <span class="eyebrow">On this page</span>
        <nav aria-label="Article sections">
          ${headings.map((heading) => `<a href="#${esc(heading.id)}" data-toc-link="${esc(heading.id)}">${esc(heading.text)}</a>`).join('')}
        </nav>
      </div>
      ${related.length ? `<div class="article-toc panel-card">
        <span class="eyebrow">Related</span>
        <nav aria-label="Related articles">
          ${related.map((item) => `<a href="#/learn/${esc(item.slug)}">${esc(item.title)} ${icon('chevron')}</a>`).join('')}
        </nav>
      </div>` : ''}
      <div class="article-toc panel-card article-side-note">
        <span class="eyebrow">Safety note</span>
        <p>This article explains OpenSSH behaviour. Version-specific options and server policy still need a real test. Never paste a private key into a page or a ticket.</p>
        <a href="#/security">Security model ${icon('arrow')}</a>
      </div>
    </aside>
  </div>`;
}

function renderIndex() {
  return `${pageHead({
    eyebrow: 'Learning track',
    title: 'Understand SSH before you trust the tunnel.',
    lede: 'A practical path from the first keypair to reverse tunnels and verified TLS transports. The same explanations appear beside the controls in the studio.',
    actions: `<a class="btn btn-ghost btn-sm" href="#/glossary">${icon('book')}Glossary</a><a class="btn btn-primary btn-sm" href="#/learn/${LEARN_ARTICLES[0].slug}">${icon('play')}Start learning</a>`,
  })}
  <section class="learning-path panel-card">
    <div class="learning-path-head">
      <div><span class="eyebrow">Suggested order</span><h2>From fundamentals to operations</h2></div>
      <span class="pill">${LEARN_ARTICLES.length} articles · local reading</span>
    </div>
    <div class="path-strip">
      ${LEARNING_PATH.map((slug, index) => {
        const article = LEARN_BY_SLUG.get(slug);
        if (!article) return '';
        return `<a class="path-step" href="#/learn/${esc(slug)}"><span>${String(index + 1).padStart(2, '0')}</span><strong>${esc(article.title)}</strong><small>${esc(article.category)} · ${article.minutes} min</small></a>`;
      }).join('')}
    </div>
  </section>
  <section class="section-block">
    <div class="section-head">
      <div><span class="eyebrow">All articles</span><h2>Reference and deep dives</h2><p>Filter by subject or search the full text of titles and summaries.</p></div>
      <label class="search-field"><span class="visually-hidden">Search articles</span>${icon('search')}<input type="search" data-learn-search placeholder="Search articles…" autocomplete="off"></label>
    </div>
    <div class="filter-chips" data-learn-filters>
      <button class="chip active" type="button" data-category="All">All</button>
      ${LEARN_CATEGORIES.map((category) => `<button class="chip" type="button" data-category="${esc(category)}">${esc(category)}</button>`).join('')}
    </div>
    <div class="article-grid" data-article-grid>
      ${LEARN_ARTICLES.map((article) => `<a class="article-card" href="#/learn/${esc(article.slug)}" data-article-category="${esc(article.category)}" data-article-text="${esc(`${article.title} ${article.summary} ${article.category}`.toLowerCase())}">
        <div class="article-card-head"><span class="pill">${esc(article.category)}</span><span class="article-minutes">${article.minutes} min</span></div>
        <h3>${esc(article.title)}</h3>
        <p>${esc(article.summary)}</p>
        <span class="article-card-foot">${esc(article.level)} ${icon('arrow')}</span>
      </a>`).join('')}
    </div>
    <div class="repeater-empty" data-learn-empty hidden>No articles match that filter.</div>
  </section>
  <div class="privacy-banner">
    <div class="privacy-banner-icon">${icon('shield')}</div>
    <div><strong>Reading is local.</strong><p>No accounts, progress tracking, analytics or external requests. Everything is shipped with the static app.</p></div>
    <a class="btn btn-ghost btn-sm" href="#/security">Security model</a>
  </div>`;
}

function attachIndexEvents(view) {
  const search = view.querySelector('[data-learn-search]');
  const chips = [...view.querySelectorAll('[data-category]')];
  const cards = [...view.querySelectorAll('[data-article-category]')];
  const empty = view.querySelector('[data-learn-empty]');
  let activeCategory = 'All';

  const apply = () => {
    const query = (search?.value || '').trim().toLowerCase();
    let visible = 0;
    cards.forEach((card) => {
      const matchesCategory = activeCategory === 'All' || card.dataset.articleCategory === activeCategory;
      const matchesQuery = !query || card.dataset.articleText.includes(query);
      card.hidden = !(matchesCategory && matchesQuery);
      if (!card.hidden) visible += 1;
    });
    if (empty) empty.hidden = visible !== 0;
  };

  search?.addEventListener('input', apply);
  chips.forEach((chip) => {
    chip.addEventListener('click', () => {
      activeCategory = chip.dataset.category;
      chips.forEach((item) => item.classList.toggle('active', item === chip));
      apply();
    });
  });
}

function attachArticleEvents(view) {
  view.querySelectorAll('[data-action="copy-link"]').forEach((button) => {
    button.addEventListener('click', () => copyText(location.href, 'Article link copied.'));
  });
  view.querySelectorAll('[data-toc-link]').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      const target = document.getElementById(link.dataset.tocLink);
      if (!target) return;
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const slug = location.hash.replace(/^#\/learn\//, '').split('#')[0];
      history.replaceState(null, '', `#/learn/${slug}#${link.dataset.tocLink}`);
    });
  });
  const fragment = location.hash.split('#')[2];
  if (fragment) {
    setTimeout(() => document.getElementById(fragment)?.scrollIntoView({ block: 'start' }), 40);
  }
}

export function renderLearnPage(view, param) {
  if (param) {
    const article = LEARN_BY_SLUG.get(param);
    if (!article) {
      view.innerHTML = `<section class="empty-state"><div class="empty-icon">${icon('search')}</div><h2>Article not found</h2><p>There is no learning article at <code>${esc(param)}</code>.</p><div class="empty-actions"><a class="btn btn-primary" href="#/learn">All articles</a></div></section>`;
      return null;
    }
    document.title = `${article.title} · SSH Workbench`;
    view.innerHTML = renderArticle(article);
    attachArticleEvents(view);
    return null;
  }
  view.innerHTML = renderIndex();
  attachIndexEvents(view);
  return null;
}
