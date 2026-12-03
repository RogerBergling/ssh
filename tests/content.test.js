import test from 'node:test';
import assert from 'node:assert/strict';

import { SAMPLES } from '../public/assets/js/data/samples.js';
import {
  LEARN_ARTICLES,
  LEARN_BY_SLUG,
  LEARN_CATEGORIES,
  LEARNING_PATH,
} from '../public/assets/js/data/learn.js';
import { GLOSSARY } from '../public/assets/js/data/glossary.js';
import { parseSshConfig } from '../public/assets/js/ssh/parser.js';
import { analyzeConfig } from '../public/assets/js/ssh/validation.js';

test('every sample parses without errors and scores cleanly', () => {
  for (const sample of SAMPLES) {
    const doc = parseSshConfig(sample.text);
    const analysis = analyzeConfig(doc, { text: sample.text });
    assert.ok(doc.hosts.length > 0, `${sample.id} has hosts`);
    assert.equal(analysis.counts.error, 0, `${sample.id} has no errors`);
    assert.equal(analysis.counts.warning, 0, `${sample.id} has no warnings`);
    assert.equal(analysis.score, 100, `${sample.id} scores 100`);
  }
});

test('sample content uses documentation addresses, not real infrastructure', () => {
  for (const sample of SAMPLES) {
    assert.equal(/bergling\.(net|internal)/i.test(sample.text), false, sample.id);
    assert.equal(/192\.168\.\d+\.\d+/.test(sample.text), false, sample.id);
    assert.equal(/10\.\d+\.\d+\.\d+/.test(sample.text), false, sample.id);
    assert.equal(/172\.(1[6-9]|2\d|3[01])\.\d+\.\d+/.test(sample.text), false, sample.id);
  }
});

test('learning articles have unique slugs and a coherent path', () => {
  const slugs = new Set();
  for (const article of LEARN_ARTICLES) {
    assert.equal(slugs.has(article.slug), false, `duplicate slug ${article.slug}`);
    slugs.add(article.slug);
    assert.ok(LEARN_CATEGORIES.includes(article.category), article.slug);
    assert.ok(article.blocks.length > 0);
    for (const slug of article.related || []) {
      assert.ok(LEARN_BY_SLUG.has(slug), `${article.slug} links missing related article ${slug}`);
    }
    assert.ok(article.minutes > 0);
  }
  for (const slug of LEARNING_PATH) {
    assert.ok(LEARN_BY_SLUG.has(slug), `learning path missing ${slug}`);
  }
});

test('learning block types are supported by the renderer', () => {
  const supported = new Set(['p', 'h2', 'h3', 'ul', 'ol', 'code', 'callout', 'table', 'steps']);
  for (const article of LEARN_ARTICLES) {
    for (const block of article.blocks) {
      assert.ok(supported.has(block.type), `${article.slug} has unknown block ${block.type}`);
      if (block.type === 'code') {
        assert.equal(typeof block.text, 'string');
        assert.ok(block.text.length > 0);
      }
    }
  }
});

test('glossary documentation links resolve to learning articles', () => {
  const terms = new Set();
  for (const entry of GLOSSARY) {
    assert.equal(terms.has(entry.term), false, `duplicate term ${entry.term}`);
    terms.add(entry.term);
    if (entry.docs) assert.ok(LEARN_BY_SLUG.has(entry.docs), `${entry.term} -> ${entry.docs}`);
    assert.ok(entry.definition.length > 10);
  }
});
