/* ==========================================================================
   Helix Reader v2 — Security & Sanitization Utilities
   ========================================================================== */
(function (global) {
  'use strict';

  const HTML_ESCAPE_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
    '`': '&#96;'
  };

  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"'`]/g, (ch) => HTML_ESCAPE_MAP[ch]);
  }

  function escapeJsAttr(value) {
    if (value === null || value === undefined) return '';
    return escapeHtml(
      String(value)
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/"/g, '\\"')
        .replace(/\r/g, '\\r')
        .replace(/\n/g, '\\n')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029')
    );
  }

  function sanitizeUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed === 'none') return '';
    if (/^data:image\/(png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(trimmed)) {
      return trimmed;
    }
    if (/^data:image\/svg\+xml/i.test(trimmed)) {
      let decoded = trimmed;
      try { decoded = decodeURIComponent(trimmed); } catch (_) {}
      if (/<script|\bon[a-z]+\s*=|javascript:|<foreignObject|<iframe/i.test(decoded)) {
        return '';
      }
      return trimmed;
    }
    try {
      const parsed = new URL(trimmed, window.location.origin);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.href;
      }
    } catch (_) {
      return '';
    }
    return '';
  }

  const GENRE_PALETTES = {
    Fiction: ['#1e1b4b', '#312e81', '#a5b4fc'],
    Romance: ['#4c0519', '#881337', '#fda4af'],
    Mystery: ['#111827', '#1f2937', '#94a3b8'],
    Adventure: ['#7c2d12', '#9a3412', '#fdba74'],
    Science: ['#064e3b', '#047857', '#6ee7b7'],
    Philosophy: ['#3b0764', '#581c87', '#d8b4fe'],
    History: ['#451a03', '#78350f', '#fcd34d'],
    Biography: ['#0f172a', '#1e293b', '#7dd3fc'],
    Technology: ['#083344', '#155e75', '#67e8f9'],
    Poetry: ['#500724', '#831843', '#f9a8d4'],
    Drama: ['#18181b', '#3f3f46', '#e4e4e7'],
    General: ['#1e293b', '#334155', '#cbd5e1']
  };

  function wrapSvgText(str, maxChars) {
    const words = String(str || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let current = '';
    for (const w of words) {
      if ((current + ' ' + w).trim().length <= maxChars) {
        current = (current + ' ' + w).trim();
      } else {
        if (current) lines.push(current);
        current = w.slice(0, maxChars);
      }
      if (lines.length >= 4) break;
    }
    if (current && lines.length < 4) lines.push(current);
    return lines;
  }

  function getFallbackCoverSvg(title, author, topic) {
    const palette = GENRE_PALETTES[topic] || GENRE_PALETTES.General;
    const titleLines = wrapSvgText(title || 'Untitled Volume', 18);
    const authorText = String(author || 'Unknown Author').slice(0, 32);
    const topicLabel = String(topic || 'Classic').toUpperCase().slice(0, 18);

    const titleSvg = titleLines
      .map((line, i) => `<tspan x="155" dy="${i === 0 ? 0 : 28}">${escapeHtml(line)}</tspan>`)
      .join('');

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450" viewBox="0 0 300 450">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${palette[0]}"/>
          <stop offset="100%" stop-color="${palette[1]}"/>
        </linearGradient>
      </defs>
      <rect width="300" height="450" fill="url(#bg)"/>
      <rect x="0" y="0" width="14" height="450" fill="rgba(0,0,0,0.32)"/>
      <rect x="24" y="22" width="256" height="406" rx="4" fill="none" stroke="${palette[2]}" stroke-opacity="0.35" stroke-width="1.5"/>
      <text x="155" y="64" fill="${palette[2]}" font-family="system-ui,-apple-system,sans-serif" font-size="11" font-weight="700" letter-spacing="2" text-anchor="middle">${escapeHtml(topicLabel)}</text>
      <text x="155" y="165" fill="#ffffff" font-family="Georgia,serif" font-size="22" font-weight="700" text-anchor="middle">${titleSvg}</text>
      <line x1="95" y1="320" x2="215" y2="320" stroke="${palette[2]}" stroke-opacity="0.45" stroke-width="1"/>
      <text x="155" y="355" fill="${palette[2]}" font-family="system-ui,-apple-system,sans-serif" font-size="14" font-weight="600" text-anchor="middle">${escapeHtml(authorText)}</text>
    </svg>`;

    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function randomSaltHex(bytes = 16) {
    const arr = new Uint8Array(bytes);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(arr);
    } else {
      for (let i = 0; i < bytes; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function hashPassword(password, saltHex) {
    const salt = saltHex || randomSaltHex(16);
    if (window.crypto && window.crypto.subtle) {
      const enc = new TextEncoder();
      const keyMaterial = await window.crypto.subtle.importKey(
        'raw',
        enc.encode(password),
        'PBKDF2',
        false,
        ['deriveBits']
      );
      const bits = await window.crypto.subtle.deriveBits(
        {
          name: 'PBKDF2',
          salt: enc.encode(salt),
          iterations: 100000,
          hash: 'SHA-256'
        },
        keyMaterial,
        256
      );
      const hashHex = Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
      return { salt, hash: hashHex, alg: 'PBKDF2-SHA256' };
    }
    // Fallback non-cryptographic digest only if crypto.subtle unavailable (e.g. insecure context)
    let h = 2166136261;
    const input = salt + ':' + password;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return { salt, hash: (h >>> 0).toString(16), alg: 'FNV1A' };
  }

  async function verifyPassword(password, userRecord) {
    if (!userRecord || !userRecord.passwordHash || !userRecord.passwordSalt) return false;
    const derived = await hashPassword(password, userRecord.passwordSalt);
    return derived.hash === userRecord.passwordHash;
  }

  const ALLOWED_BOOK_TAGS = new Set([
    'P', 'DIV', 'SPAN', 'BR', 'HR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'BLOCKQUOTE', 'PRE', 'CODE', 'EM', 'STRONG', 'I', 'B', 'U', 'S',
    'SMALL', 'SUP', 'SUB', 'UL', 'OL', 'LI', 'DL', 'DT', 'DD',
    'FIGURE', 'FIGCAPTION', 'IMG', 'A', 'ASIDE', 'SECTION',
    'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'CAPTION'
  ]);

  const DROP_SUBTREE_TAGS = new Set([
    'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'APPLET',
    'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'OPTION',
    'LINK', 'META', 'BASE', 'NOSCRIPT', 'TEMPLATE', 'SVG'
  ]);

  function sanitizeBookImageSrc(rawSrc, allowBlob = false) {
    if (!rawSrc || typeof rawSrc !== 'string') return '';
    const trimmed = rawSrc.trim();
    if (!trimmed) return '';
    if (allowBlob && trimmed.startsWith('blob:')) return trimmed;
    if (/^data:image\/(png|jpeg|jpg|gif|webp);base64,/i.test(trimmed)) return trimmed;
    return sanitizeUrl(trimmed);
  }

  function sanitizeBookHtml(rawHtml, options = {}) {
    if (!rawHtml || typeof rawHtml !== 'string') return '';
    const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
    const body = doc.body;
    if (!body) return '';

    const walk = (node) => {
      const children = Array.from(node.childNodes);
      for (const child of children) {
        if (child.nodeType === 8) {
          child.remove();
          continue;
        }
        if (child.nodeType !== 1) continue;

        if (DROP_SUBTREE_TAGS.has(child.tagName)) {
          child.remove();
          continue;
        }

        walk(child);

        if (!ALLOWED_BOOK_TAGS.has(child.tagName)) {
          // Unwrap unknown/layout tags while keeping safe text children
          const frag = doc.createDocumentFragment();
          while (child.firstChild) frag.appendChild(child.firstChild);
          child.replaceWith(frag);
          continue;
        }

        const attrs = Array.from(child.attributes);
        for (const attr of attrs) {
          const name = attr.name.toLowerCase();
          if (name.startsWith('on') || name === 'srcdoc' || name === 'style') {
            child.removeAttribute(attr.name);
            continue;
          }
          if (child.tagName === 'IMG') {
            if (name === 'src') {
              const cleanSrc = sanitizeBookImageSrc(attr.value, Boolean(options.allowBlobImages));
              if (cleanSrc) child.setAttribute('src', cleanSrc);
              else child.remove();
            } else if (!['alt', 'title', 'class'].includes(name)) {
              child.removeAttribute(attr.name);
            }
          } else if (child.tagName === 'A') {
            if (name === 'href') {
              const val = attr.value.trim();
              if (val.startsWith('#')) {
                child.setAttribute('href', val);
                child.setAttribute('data-internal-anchor', val.slice(1));
              } else if (!/^[a-z][a-z0-9+.-]*:/i.test(val) && val.includes('#')) {
                const hashId = val.slice(val.indexOf('#') + 1).trim();
                if (hashId) {
                  child.setAttribute('href', `#${hashId}`);
                  child.setAttribute('data-internal-anchor', hashId);
                } else {
                  child.removeAttribute('href');
                }
              } else {
                const safeHref = sanitizeUrl(val);
                if (safeHref) {
                  child.setAttribute('href', safeHref);
                  child.setAttribute('target', '_blank');
                  child.setAttribute('rel', 'noopener noreferrer');
                } else {
                  child.removeAttribute('href');
                }
              }
            } else if (!['title', 'id', 'class', 'role', 'epub:type', 'data-internal-anchor'].includes(name)) {
              child.removeAttribute(attr.name);
            }
          } else if (!['id', 'class', 'title', 'role', 'colspan', 'rowspan', 'epub:type'].includes(name)) {
            child.removeAttribute(attr.name);
          }
        }

        if (child.tagName === 'IMG') {
          child.setAttribute('loading', 'lazy');
          child.setAttribute('decoding', 'async');
          if (!child.getAttribute('src')) child.remove();
        }
      }
    };

    walk(body);
    return body.innerHTML;
  }

  global.HelixSecurity = {
    escapeHtml,
    escapeJsAttr,
    sanitizeUrl,
    sanitizeBookHtml,
    getFallbackCoverSvg,
    hashPassword,
    verifyPassword
  };
})(window);
