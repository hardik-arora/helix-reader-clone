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

  function sanitizeUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed === 'none') return '';
    if (trimmed.startsWith('data:image/svg+xml') || trimmed.startsWith('data:image/png') || trimmed.startsWith('data:image/jpeg')) {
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

  global.HelixSecurity = {
    escapeHtml,
    sanitizeUrl,
    getFallbackCoverSvg,
    hashPassword,
    verifyPassword
  };
})(window);
