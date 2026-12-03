/* ==========================================================================
   Helix Reader v2 — Web Worker for Non-Blocking In-Book Search
   Keeps scrolling & UI at 60fps when searching large full-text volumes.
   ========================================================================== */
'use strict';

self.onmessage = function (ev) {
  const { reqId, query, chapters, maxHits = 50 } = ev.data || {};
  const q = String(query || '').trim().toLowerCase();
  if (!q || q.length < 2 || !Array.isArray(chapters)) {
    self.postMessage({ reqId, hits: [] });
    return;
  }

  const hits = [];
  for (let idx = 0; idx < chapters.length; idx++) {
    const ch = chapters[idx];
    if (!ch || !Array.isArray(ch.paragraphs)) continue;
    for (let bIdx = 0; bIdx < ch.paragraphs.length; bIdx++) {
      const p = String(ch.paragraphs[bIdx] || '');
      const pos = p.toLowerCase().indexOf(q);
      if (pos > -1) {
        const start = Math.max(0, pos - 45);
        const snippet = (start > 0 ? '...' : '') + p.slice(start, pos + q.length + 70) + '...';
        hits.push({ idx, bIdx, title: ch.title || `Chapter ${idx + 1}`, snippet });
        if (hits.length >= maxHits) {
          self.postMessage({ reqId, hits });
          return;
        }
      }
    }
  }
  self.postMessage({ reqId, hits });
};
