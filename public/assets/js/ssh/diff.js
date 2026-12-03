/** Small line diff for comparing imported and generated ssh_config text. */

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]));
}

function linesOf(text) {
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n');
  if (!normalized) return [];
  return normalized.endsWith('\n') ? normalized.slice(0, -1).split('\n') : normalized.split('\n');
}

export function diffLines(oldText, newText, { maxLines = 1600 } = {}) {
  const oldLines = linesOf(oldText);
  const newLines = linesOf(newText);
  if (oldLines.length > maxLines || newLines.length > maxLines) {
    return {
      tooLarge: true,
      rows: [
        ...oldLines.map((text, index) => ({ type: 'del', aLine: index + 1, bLine: '', text })),
        ...newLines.map((text, index) => ({ type: 'add', aLine: '', bLine: index + 1, text })),
      ],
      added: newLines.length,
      removed: oldLines.length,
      unchanged: 0,
      oldLines: oldLines.length,
      newLines: newLines.length,
    };
  }

  const table = Array.from({ length: oldLines.length + 1 }, () => new Uint16Array(newLines.length + 1));
  for (let i = oldLines.length - 1; i >= 0; i -= 1) {
    for (let j = newLines.length - 1; j >= 0; j -= 1) {
      table[i][j] = oldLines[i] === newLines[j]
        ? table[i + 1][j + 1] + 1
        : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }

  const rows = [];
  let i = 0;
  let j = 0;
  while (i < oldLines.length && j < newLines.length) {
    if (oldLines[i] === newLines[j]) {
      rows.push({ type: 'same', aLine: i + 1, bLine: j + 1, text: oldLines[i] });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      rows.push({ type: 'del', aLine: i + 1, bLine: '', text: oldLines[i] });
      i += 1;
    } else {
      rows.push({ type: 'add', aLine: '', bLine: j + 1, text: newLines[j] });
      j += 1;
    }
  }
  while (i < oldLines.length) {
    rows.push({ type: 'del', aLine: i + 1, bLine: '', text: oldLines[i] });
    i += 1;
  }
  while (j < newLines.length) {
    rows.push({ type: 'add', aLine: '', bLine: j + 1, text: newLines[j] });
    j += 1;
  }

  return {
    tooLarge: false,
    rows,
    added: rows.filter((row) => row.type === 'add').length,
    removed: rows.filter((row) => row.type === 'del').length,
    unchanged: rows.filter((row) => row.type === 'same').length,
    oldLines: oldLines.length,
    newLines: newLines.length,
  };
}

export function renderDiff(oldText, newText, { oldLabel = 'Imported', newLabel = 'Generated' } = {}) {
  const diff = diffLines(oldText, newText);
  if (diff.added === 0 && diff.removed === 0) {
    return `<div class="diff-empty">The generated config is identical to the imported text.</div>`;
  }
  const body = diff.rows.map((row) => {
    const sign = row.type === 'add' ? '+' : row.type === 'del' ? '−' : ' ';
    return `<div class="diff-row ${row.type}"><span class="diff-sign" aria-hidden="true">${sign}</span><span class="diff-num">${row.aLine || ''}</span><span class="diff-num">${row.bLine || ''}</span><code>${escapeHtml(row.text)}</code></div>`;
  }).join('');
  return `<div class="diff" role="region" aria-label="Configuration diff">
    <div class="diff-head"><span>${escapeHtml(oldLabel)}</span><span>${escapeHtml(newLabel)}</span><span class="diff-legend"><span class="diff-chip add">+${diff.added}</span><span class="diff-chip del">−${diff.removed}</span><span class="diff-chip same">${diff.unchanged} unchanged</span></span></div>
    ${diff.tooLarge ? '<div class="callout warn">This file is large, so the view shows removed and added lines without a full alignment.</div>' : ''}
    <div class="diff-body">${body}</div>
  </div>`;
}
