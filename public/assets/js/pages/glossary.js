import { GLOSSARY, GLOSSARY_CATEGORIES } from '../data/glossary.js';
import { esc, icon, pageHead } from '../ui.js';

export function renderGlossaryPage(view) {
  view.innerHTML = `${pageHead({
    eyebrow: 'Reference',
    title: 'SSH glossary, without the hand-waving.',
    lede: 'Short definitions for the terms that decide whether a connection is trustworthy: keys, agents, host verification, forwarding, certificates and the server side.',
    actions: `<a class="btn btn-ghost btn-sm" href="#/learn">${icon('book')}Learning track</a>`,
  })}
  <div class="glossary-toolbar">
    <label class="search-field">${icon('search')}<input type="search" data-glossary-search placeholder="Search definitions…" aria-label="Search glossary" autocomplete="off"></label>
    <div class="filter-chips" data-glossary-filters>
      ${GLOSSARY_CATEGORIES.map((category, index) => `<button class="chip ${index === 0 ? 'active' : ''}" type="button" data-glossary-category="${esc(category)}">${esc(category)}</button>`).join('')}
    </div>
    <span class="filter-result" data-glossary-count>${GLOSSARY.length} terms</span>
  </div>
  <div class="glossary-grid" data-glossary-grid>
    ${GLOSSARY.map((entry) => `<article class="glossary-card" data-glossary-category-item="${esc(entry.category)}" data-glossary-text="${esc(`${entry.term} ${entry.category} ${entry.definition.replace(/<[^>]+>/g, ' ')}`.toLowerCase())}">
      <div class="glossary-card-head"><h2>${esc(entry.term)}</h2><span class="pill">${esc(entry.category)}</span></div>
      <p>${entry.definition}</p>
      ${entry.docs ? `<a class="glossary-link" href="#/learn/${esc(entry.docs)}">Read more ${icon('arrow')}</a>` : ''}
    </article>`).join('')}
  </div>
  <div class="repeater-empty" data-glossary-empty hidden>No terms match that search.</div>
  <div class="callout info">${icon('info')}<p><strong>Missing a term?</strong> The glossary is shipped as part of the static app. Add it in <code>public/assets/js/data/glossary.js</code> and run the verification scripts.</p></div>`;

  const search = view.querySelector('[data-glossary-search]');
  const chips = [...view.querySelectorAll('[data-glossary-category]')];
  const cards = [...view.querySelectorAll('[data-glossary-category-item]')];
  const empty = view.querySelector('[data-glossary-empty]');
  const count = view.querySelector('[data-glossary-count]');
  let active = 'All';

  const apply = () => {
    const query = (search?.value || '').trim().toLowerCase();
    let visible = 0;
    cards.forEach((card) => {
      const matchesCategory = active === 'All' || card.dataset.glossaryCategoryItem === active;
      const matchesQuery = !query || card.dataset.glossaryText.includes(query);
      card.hidden = !(matchesCategory && matchesQuery);
      if (!card.hidden) visible += 1;
    });
    if (empty) empty.hidden = visible !== 0;
    if (count) count.textContent = `${visible} of ${cards.length} terms`;
  };
  search?.addEventListener('input', apply);
  chips.forEach((chip) => {
    chip.addEventListener('click', () => {
      active = chip.dataset.glossaryCategory;
      chips.forEach((item) => item.classList.toggle('active', item === chip));
      apply();
    });
  });
  return null;
}
