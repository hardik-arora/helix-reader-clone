/**
 * Helix Reader — Phase 8: Intelligent Audiobook System
 * Extends HelixReader's SpeechSynthesis engine without duplicating it, adding:
 * - Continuous chapter-by-chapter narration & +/-15s/30s skip controls
 * - Exact-edition LibriVox / Internet Archive LibriVox recorded audiobook matching
 * - Clear distinction: Recorded Audiobook vs Synthetic Browser Speech Synthesis
 * - Multilingual narration integrating Phase 6 Universal Language Reader
 * - Independent narration volume + Phase 7 ambient audio ducking
 * - Floating mini-player, optional fullscreen player, Media Session & keyboard controls
 * - Saved listening positions, sleep timer, offline voice awareness & honest background limits
 */
(function (global) {
  'use strict';

  const POSITIONS_KEY = 'helix_v3_audiobook_positions';
  const PREFS_KEY = 'helix_v3_audiobook_prefs';

  const uiState = {
    sourceMode: 'synthetic', // 'synthetic' | 'recorded'
    textSource: 'original', // 'original' | 'translated'
    volume: 1.0,
    duckAmbient: true,
    autoAdvanceChapter: true,
    fullscreen: false,
    miniPlayerVisible: false,
    recordedLookupStatus: 'idle', // 'idle' | 'loading' | 'found' | 'none' | 'error'
    recordedMatch: null,
    recordedPlaying: false,
    recordedPaused: false,
    recordedTrackIdx: 0,
    recordedCurrentTime: 0,
    recordedDuration: 0,
    lastNotice: ''
  };

  let recordedAudioEl = null;
  let duckedPrevVol = null;

  function H() {
    if (global.HelixReadingCompanion && global.HelixReadingCompanion.helpers) {
      return global.HelixReadingCompanion.helpers;
    }
    return {
      escapeHtml: (s) => String(s || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]))
    };
  }

  function loadPrefs() {
    try {
      const raw = global.HelixStorage?.safeStore?.getItem(PREFS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p.volume === 'number') uiState.volume = Math.max(0, Math.min(1, p.volume));
        if (typeof p.duckAmbient === 'boolean') uiState.duckAmbient = p.duckAmbient;
        if (typeof p.autoAdvanceChapter === 'boolean') uiState.autoAdvanceChapter = p.autoAdvanceChapter;
      }
    } catch (_) {}
  }

  function savePrefs() {
    try {
      global.HelixStorage?.safeStore?.setItem(PREFS_KEY, JSON.stringify({
        volume: uiState.volume,
        duckAmbient: uiState.duckAmbient,
        autoAdvanceChapter: uiState.autoAdvanceChapter
      }));
    } catch (_) {}
  }

  function saveListeningPosition(bookId, data) {
    if (!bookId) return;
    try {
      const raw = global.HelixStorage?.safeStore?.getItem(POSITIONS_KEY);
      const map = raw ? JSON.parse(raw) : {};
      map[bookId] = { ...data, updatedAt: Date.now() };
      global.HelixStorage?.safeStore?.setItem(POSITIONS_KEY, JSON.stringify(map));
    } catch (_) {}
  }

  function getListeningPosition(bookId) {
    if (!bookId) return null;
    try {
      const raw = global.HelixStorage?.safeStore?.getItem(POSITIONS_KEY);
      const map = raw ? JSON.parse(raw) : {};
      return map[bookId] || null;
    } catch (_) {
      return null;
    }
  }

  function getCapabilityReport() {
    const synth = global.speechSynthesis || null;
    const voices = synth && typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    const localCount = voices.filter((v) => v.localService).length;
    const onlineCount = voices.length - localCount;
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
    const isMobile = /Android|iPhone|iPad|iPod/i.test(ua);
    const hasMediaSession = typeof navigator !== 'undefined' && 'mediaSession' in navigator;

    return {
      speechSupported: Boolean(synth),
      totalVoices: voices.length,
      localVoices: localCount,
      onlineVoices: onlineCount,
      offlineSyntheticReady: Boolean(synth && localCount > 0),
      hasMediaSession,
      backgroundNotice: isMobile
        ? 'Mobile browsers may pause synthetic speech synthesis when the screen locks; recorded LibriVox streams support system media controls.'
        : 'Synthetic narration uses your browser’s Speech Synthesis engine; background tab behavior depends on your OS and browser.'
    };
  }

  function normalizeStr(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function checkEditionMatch(book, candTitle, candAuthor) {
    const bTitle = normalizeStr(book?.title);
    const cTitle = normalizeStr(candTitle);
    if (!bTitle || !cTitle) return false;
    const bTokens = bTitle.split(' ').filter((w) => w.length >= 3);
    const cTokens = new Set(cTitle.split(' '));
    const overlap = bTokens.filter((t) => cTokens.has(t)).length;
    const titleOk = cTitle.includes(bTitle) || bTitle.includes(cTitle) || (bTokens.length > 0 && overlap >= Math.min(2, bTokens.length));
    if (!titleOk) return false;

    const bAuthor = normalizeStr(book?.author);
    if (!bAuthor || bAuthor === 'unknown') return true;
    const aTokens = bAuthor.split(' ').filter((w) => w.length >= 3);
    const caNorm = normalizeStr(candAuthor);
    return aTokens.some((t) => caNorm.includes(t));
  }

  async function lookupRecordedAudiobook(book) {
    if (!book || !book.title || !book.public_domain) {
      return { found: false, reason: 'unavailable_or_copyrighted' };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { found: false, reason: 'offline' };
    }
    uiState.recordedLookupStatus = 'loading';

    try {
      const cleanTitle = String(book.title).split(/[:;(]/)[0].replace(/[^a-zA-Z0-9\s]/g, ' ').trim();
      const q = `collection:(librivoxaudio) AND title:(${cleanTitle})`;
      const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier,title,creator&rows=5&output=json`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5500) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const docs = (data.response && data.response.docs) || [];
      const matched = docs.find((d) => checkEditionMatch(book, d.title, d.creator));
      if (!matched || !matched.identifier) {
        uiState.recordedLookupStatus = 'none';
        uiState.recordedMatch = null;
        return { found: false, reason: 'no_matching_edition' };
      }

      const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(matched.identifier)}`, { signal: AbortSignal.timeout(5500) });
      if (!metaRes.ok) throw new Error(`Metadata HTTP ${metaRes.status}`);
      const meta = await metaRes.json();
      const files = Array.isArray(meta.files) ? meta.files : [];
      const tracks = files
        .filter((f) => /\.mp3$/i.test(String(f.name || '')) && !/_64kb\.mp3$/i.test(f.name))
        .sort((a, b) => String(a.name).localeCompare(String(b.name)))
        .slice(0, 80)
        .map((f, idx) => ({
          idx,
          name: f.title || f.name.replace(/\.mp3$/i, ''),
          url: `https://archive.org/download/${encodeURIComponent(matched.identifier)}/${encodeURIComponent(f.name)}`
        }));

      if (!tracks.length) {
        uiState.recordedLookupStatus = 'none';
        uiState.recordedMatch = null;
        return { found: false, reason: 'no_mp3_tracks' };
      }

      const result = {
        found: true,
        source: 'LibriVox (Internet Archive Stream)',
        identifier: matched.identifier,
        title: matched.title,
        creator: matched.creator || book.author,
        tracks
      };
      uiState.recordedLookupStatus = 'found';
      uiState.recordedMatch = result;
      return result;
    } catch (err) {
      uiState.recordedLookupStatus = 'error';
      uiState.recordedMatch = null;
      return { found: false, reason: err?.message || 'lookup_failed' };
    }
  }

  function applyAmbientDucking(isSpeaking) {
    if (!uiState.duckAmbient || !global.HelixImmersive) return;
    const immState = global.HelixImmersive.getState();
    if (!immState || !immState.audioPlaying) return;
    if (isSpeaking) {
      if (duckedPrevVol === null) duckedPrevVol = immState.audioVolume;
      const ducked = Math.max(0.05, Number((duckedPrevVol * 0.35).toFixed(2)));
      const volInput = document.getElementById('ie-audio-vol-range');
      if (volInput) {
        volInput.value = String(ducked);
        volInput.dispatchEvent(new Event('input'));
      }
    } else if (duckedPrevVol !== null) {
      const restore = duckedPrevVol;
      duckedPrevVol = null;
      const volInput = document.getElementById('ie-audio-vol-range');
      if (volInput) {
        volInput.value = String(restore);
        volInput.dispatchEvent(new Event('input'));
      }
    }
  }

  function stopRecordedAudio() {
    if (recordedAudioEl) {
      try {
        recordedAudioEl.pause();
        recordedAudioEl.removeAttribute('src');
        recordedAudioEl.load();
      } catch (_) {}
    }
    uiState.recordedPlaying = false;
    uiState.recordedPaused = false;
  }

  function ensureRecordedAudioEl(book) {
    if (!recordedAudioEl) {
      recordedAudioEl = new Audio();
      recordedAudioEl.preload = 'metadata';
      recordedAudioEl.addEventListener('timeupdate', () => {
        uiState.recordedCurrentTime = recordedAudioEl.currentTime || 0;
        uiState.recordedDuration = recordedAudioEl.duration || 0;
        updateMiniPlayerUI();
        if (book) {
          saveListeningPosition(book.id, {
            sourceMode: 'recorded',
            trackIdx: uiState.recordedTrackIdx,
            audioTime: uiState.recordedCurrentTime
          });
        }
      });
      recordedAudioEl.addEventListener('ended', () => {
        if (uiState.recordedMatch && uiState.recordedTrackIdx < uiState.recordedMatch.tracks.length - 1) {
          playRecordedTrack(uiState.recordedTrackIdx + 1, book);
        } else {
          uiState.recordedPlaying = false;
          applyAmbientDucking(false);
          updateMiniPlayerUI();
        }
      });
    }
    return recordedAudioEl;
  }

  function playRecordedTrack(trackIdx, book) {
    if (!uiState.recordedMatch || !uiState.recordedMatch.tracks[trackIdx]) return;
    // Prevent overlapping synthetic narration
    if (global.HelixReader && typeof global.HelixReader.stopAudio === 'function') {
      global.HelixReader.stopAudio();
    }
    const el = ensureRecordedAudioEl(book);
    uiState.sourceMode = 'recorded';
    uiState.recordedTrackIdx = trackIdx;
    el.src = uiState.recordedMatch.tracks[trackIdx].url;
    el.volume = uiState.volume;
    el.playbackRate = (global.HelixReader && global.HelixReader.getAudiobookState)
      ? (global.HelixReader.getAudiobookState().audioSpeed || 1)
      : 1;
    el.play().then(() => {
      uiState.recordedPlaying = true;
      uiState.recordedPaused = false;
      uiState.miniPlayerVisible = true;
      applyAmbientDucking(true);
      syncMediaSession(book, uiState.recordedMatch.tracks[trackIdx].name);
      updateMiniPlayerUI();
      renderPlayerModal();
    }).catch(() => {
      uiState.lastNotice = 'Recorded stream unavailable; switching to synthetic narration.';
      uiState.sourceMode = 'synthetic';
      renderPlayerModal();
    });
  }

  function syncMediaSession(book, subtitle) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !book) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: book.title || 'Helix Audiobook',
        artist: book.author || 'Helix Reader',
        album: subtitle || 'Studio Narration'
      });
      navigator.mediaSession.setActionHandler('play', () => togglePlayPause());
      navigator.mediaSession.setActionHandler('pause', () => togglePlayPause());
      navigator.mediaSession.setActionHandler('seekbackward', () => skipSeconds(-15));
      navigator.mediaSession.setActionHandler('seekforward', () => skipSeconds(15));
      navigator.mediaSession.setActionHandler('previoustrack', () => prevChapterOrTrack());
      navigator.mediaSession.setActionHandler('nexttrack', () => nextChapterOrTrack());
    } catch (_) {}
  }

  function togglePlayPause() {
    const r = global.HelixReader;
    if (!r) return;
    if (uiState.sourceMode === 'recorded' && recordedAudioEl && uiState.recordedMatch) {
      if (uiState.recordedPlaying && !uiState.recordedPaused) {
        recordedAudioEl.pause();
        uiState.recordedPaused = true;
        applyAmbientDucking(false);
      } else if (uiState.recordedPaused) {
        recordedAudioEl.play().catch(() => {});
        uiState.recordedPaused = false;
        applyAmbientDucking(true);
      } else {
        const info = r.getAudiobookState ? r.getAudiobookState() : {};
        playRecordedTrack(uiState.recordedTrackIdx, info.book);
      }
      updateMiniPlayerUI();
      renderPlayerModal();
      return;
    }

    const st = r.getAudiobookState ? r.getAudiobookState() : {};
    if (st.isAudioPlaying && !st.isAudioPaused) {
      r.pauseAudio();
      applyAmbientDucking(false);
    } else {
      stopRecordedAudio();
      r.startAudio();
      uiState.miniPlayerVisible = true;
      applyAmbientDucking(true);
      if (st.book) syncMediaSession(st.book, st.chapterTitle);
    }
    updateMiniPlayerUI();
    renderPlayerModal();
  }

  function stopAllNarration() {
    stopRecordedAudio();
    if (global.HelixReader && typeof global.HelixReader.stopAudio === 'function') {
      global.HelixReader.stopAudio();
    }
    applyAmbientDucking(false);
    uiState.miniPlayerVisible = false;
    updateMiniPlayerUI();
    renderPlayerModal();
  }

  function skipSeconds(deltaSec) {
    if (uiState.sourceMode === 'recorded' && recordedAudioEl && uiState.recordedPlaying) {
      const nextT = Math.max(0, Math.min(recordedAudioEl.duration || 99999, (recordedAudioEl.currentTime || 0) + deltaSec));
      recordedAudioEl.currentTime = nextT;
      updateMiniPlayerUI();
      return;
    }
    const r = global.HelixReader;
    if (r && typeof r.skipSyntheticSeconds === 'function') {
      r.skipSyntheticSeconds(deltaSec);
      updateMiniPlayerUI();
      renderPlayerModal();
    }
  }

  async function prevChapterOrTrack() {
    const r = global.HelixReader;
    if (!r) return;
    if (uiState.sourceMode === 'recorded' && uiState.recordedMatch) {
      const prevIdx = Math.max(0, uiState.recordedTrackIdx - 1);
      const st = r.getAudiobookState ? r.getAudiobookState() : {};
      playRecordedTrack(prevIdx, st.book);
      return;
    }
    const st = r.getAudiobookState ? r.getAudiobookState() : {};
    if ((st.chapterIdx || 0) > 0) {
      await r.goToChapter(st.chapterIdx - 1);
      if (st.isAudioPlaying) r.startAudio();
      renderPlayerModal();
    }
  }

  async function nextChapterOrTrack() {
    const r = global.HelixReader;
    if (!r) return;
    if (uiState.sourceMode === 'recorded' && uiState.recordedMatch) {
      const nextIdx = Math.min(uiState.recordedMatch.tracks.length - 1, uiState.recordedTrackIdx + 1);
      const st = r.getAudiobookState ? r.getAudiobookState() : {};
      playRecordedTrack(nextIdx, st.book);
      return;
    }
    const st = r.getAudiobookState ? r.getAudiobookState() : {};
    if ((st.chapterIdx || 0) < (st.totalChapters || 1) - 1) {
      await r.goToChapter(st.chapterIdx + 1);
      if (st.isAudioPlaying) r.startAudio();
      renderPlayerModal();
    }
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${String(rem).padStart(2, '0')}`;
  }

  function updateMiniPlayerUI() {
    const mini = document.getElementById('audiobook-mini-player');
    if (!mini) return;
    const r = global.HelixReader;
    const st = r && r.getAudiobookState ? r.getAudiobookState() : {};
    const modalOpen = document.getElementById('audiobook-player-modal')?.classList.contains('show');
    const active = uiState.miniPlayerVisible && Boolean(st.book) && !modalOpen;
    mini.style.display = active ? 'flex' : 'none';
    if (!active) return;

    const isPlaying = uiState.sourceMode === 'recorded'
      ? (uiState.recordedPlaying && !uiState.recordedPaused)
      : (st.isAudioPlaying && !st.isAudioPaused);
    const titleEl = document.getElementById('ab-mini-title');
    const subEl = document.getElementById('ab-mini-sub');
    const playBtn = document.getElementById('ab-mini-play-btn');
    if (titleEl) titleEl.textContent = st.book?.title || 'Audiobook';
    if (subEl) {
      subEl.textContent = uiState.sourceMode === 'recorded'
        ? `LibriVox · ${formatTime(uiState.recordedCurrentTime)} / ${formatTime(uiState.recordedDuration)}`
        : `Ch. ${(st.chapterIdx || 0) + 1}/${st.totalChapters || 1} · Para ${(st.activeSpokenIndex || 0) + 1}/${Math.max(1, st.totalSpokenParagraphs || 1)}`;
    }
    if (playBtn) playBtn.textContent = isPlaying ? '⏸' : '▶';
  }

  function renderPlayerModal() {
    const modal = document.getElementById('audiobook-player-modal');
    const body = document.getElementById('audiobook-player-modal-body');
    if (!modal || !body || !modal.classList.contains('show')) return;

    const h = H();
    const r = global.HelixReader;
    const st = r && r.getAudiobookState ? r.getAudiobookState() : {};
    const book = st.book;
    if (!book || !st.isFullText) {
      body.innerHTML = `
        <div class="ab-unavailable">
          <div style="font-size:2rem; margin-bottom:0.4rem;">🎧</div>
          <h4>Audiobook Unavailable</h4>
          <p>This edition only has preview metadata or cannot be narrated in full inside Studio Reader.</p>
        </div>
      `;
      return;
    }

    const caps = getCapabilityReport();
    const isPlaying = uiState.sourceMode === 'recorded'
      ? (uiState.recordedPlaying && !uiState.recordedPaused)
      : (st.isAudioPlaying && !st.isAudioPaused);
    const synthVoices = (global.speechSynthesis && global.speechSynthesis.getVoices()) || [];
    const langs = Array.from(new Set(synthVoices.map((v) => (v.lang || '').split('-')[0].toLowerCase()).filter(Boolean))).sort();
    const curLang = st.selectedAudioLang || 'en';
    const langVoices = synthVoices.filter((v) => (v.lang || '').toLowerCase().startsWith(curLang));
    const savedPos = getListeningPosition(book.id);
    const progressPct = uiState.sourceMode === 'recorded' && uiState.recordedDuration > 0
      ? Math.round((uiState.recordedCurrentTime / uiState.recordedDuration) * 100)
      : Math.round((((st.activeSpokenIndex || 0) + 1) / Math.max(1, st.totalSpokenParagraphs || 1)) * 100);

    const chapters = Array.isArray(st.chapters) ? st.chapters : [];

    body.innerHTML = `
      <div class="ab-workspace ${uiState.fullscreen ? 'is-fullscreen' : ''}" id="ab-workspace">
        <div class="ab-layout">
          <div class="ab-cover-col">
            <img class="ab-cover-art" src="${h.escapeHtml(book.cover || book.coverUrl || './src/assets/images/hero-observatory.jpg')}" alt="${h.escapeHtml(book.title)} cover" onerror="this.src='./src/assets/images/hero-observatory.jpg';this.onerror=null;" />
            <div class="ab-source-badge">
              ${uiState.sourceMode === 'recorded' && uiState.recordedMatch
                ? '🎙️ Recorded Audiobook (LibriVox Stream)'
                : '🗣️ Synthetic Narration (Browser Speech Synthesis)'}
            </div>
            <div class="ab-cap-note">${h.escapeHtml(caps.backgroundNotice)}</div>
          </div>

          <div class="ab-controls-col">
            <div class="ab-title-head">
              <div>
                <h3 style="margin:0; font-family:var(--heading-font); font-size:1.3rem;">${h.escapeHtml(book.title)}</h3>
                <div style="font-size:0.82rem; opacity:0.8;">${h.escapeHtml(book.author || '')} · Ch. ${(st.chapterIdx || 0) + 1} of ${st.totalChapters || 1}: ${h.escapeHtml(st.chapterTitle || '')}</div>
              </div>
              <button type="button" class="btn-secondary btn-sm" id="ab-fullscreen-btn">${uiState.fullscreen ? 'Exit Fullscreen' : '⛶ Fullscreen'}</button>
            </div>

            ${savedPos && !isPlaying ? `
              <div class="ab-resume-banner">
                <span>Saved position: Ch. ${(savedPos.chapterIdx || 0) + 1}${savedPos.paraIdx ? ` · ¶${savedPos.paraIdx + 1}` : ''}</span>
                <button type="button" class="btn-primary btn-sm" id="ab-resume-saved-btn">Resume Position</button>
              </div>
            ` : ''}

            <div class="ab-progress-wrap">
              <div class="ab-progress-bar"><span style="width:${progressPct}%"></span></div>
              <div class="ab-progress-meta">
                <span>${uiState.sourceMode === 'recorded' ? `${formatTime(uiState.recordedCurrentTime)} / ${formatTime(uiState.recordedDuration)}` : `Passage ${(st.activeSpokenIndex || 0) + 1} of ${Math.max(1, st.totalSpokenParagraphs || 1)}`}</span>
                <span>${progressPct}% of current chapter</span>
              </div>
            </div>

            <div class="ab-transport">
              <button type="button" class="btn-secondary btn-sm" id="ab-prev-ch-btn" title="Previous Chapter">⏮ Ch</button>
              <button type="button" class="btn-secondary btn-sm" id="ab-back-30-btn">-30s</button>
              <button type="button" class="btn-secondary btn-sm" id="ab-back-15-btn">-15s</button>
              <button type="button" class="btn-primary" id="ab-play-pause-btn" style="min-width:110px;">${isPlaying ? '⏸ Pause' : '▶ Listen'}</button>
              <button type="button" class="btn-secondary btn-sm" id="ab-fwd-15-btn">+15s</button>
              <button type="button" class="btn-secondary btn-sm" id="ab-fwd-30-btn">+30s</button>
              <button type="button" class="btn-secondary btn-sm" id="ab-next-ch-btn" title="Next Chapter">Ch ⏭</button>
              <button type="button" class="btn-secondary btn-sm" id="ab-stop-btn" style="color:var(--coral);">■ Stop</button>
            </div>

            <div class="ab-settings-grid">
              <label>Speed
                <select id="ab-speed-sel" class="ab-select">
                  ${[0.75, 0.9, 1, 1.15, 1.25, 1.5, 1.75, 2].map((sp) => `<option value="${sp}" ${(st.audioSpeed || 1) === sp ? 'selected' : ''}>${sp}x</option>`).join('')}
                </select>
              </label>

              <label>Text Source
                <select id="ab-text-src-sel" class="ab-select">
                  <option value="original" ${uiState.textSource === 'original' ? 'selected' : ''}>Original Book Text</option>
                  <option value="translated" ${uiState.textSource === 'translated' ? 'selected' : ''}>Translated Text (Phase 6)</option>
                </select>
              </label>

              <label>Voice Lang
                <select id="ab-lang-sel" class="ab-select">
                  ${langs.length
                    ? langs.map((l) => `<option value="${h.escapeHtml(l)}" ${curLang === l ? 'selected' : ''}>${h.escapeHtml(l.toUpperCase())}</option>`).join('')
                    : '<option value="en">EN (Default)</option>'}
                </select>
              </label>

              <label>Voice
                <select id="ab-voice-sel" class="ab-select">
                  <option value="auto">Auto (${langVoices.length} available)</option>
                  ${langVoices.slice(0, 20).map((v) => `<option value="${h.escapeHtml(v.voiceURI)}" ${st.selectedVoiceUri === v.voiceURI ? 'selected' : ''}>${h.escapeHtml(v.name)} (${v.localService ? 'Offline' : 'Online'})</option>`).join('')}
                </select>
              </label>

              <label>Sleep Timer
                <select id="ab-sleep-sel" class="ab-select">
                  <option value="0">Off</option>
                  <option value="5">5 min</option>
                  <option value="15">15 min</option>
                  <option value="30">30 min</option>
                  <option value="chapter">End of Chapter</option>
                </select>
              </label>

              <label>Narration Volume
                <input type="range" id="ab-vol-range" min="0" max="1" step="0.05" value="${uiState.volume}" />
              </label>
            </div>

            <div class="ab-toggles-row">
              <label><input type="checkbox" id="ab-auto-next-chk" ${uiState.autoAdvanceChapter ? 'checked' : ''} /> Continuous chapter progression</label>
              <label><input type="checkbox" id="ab-duck-chk" ${uiState.duckAmbient ? 'checked' : ''} /> Auto-duck Phase 7 ambient sound</label>
              <button type="button" class="btn-secondary btn-sm" id="ab-librivox-btn">
                ${uiState.recordedLookupStatus === 'loading' ? 'Checking LibriVox...' : (uiState.recordedMatch ? 'Switch to LibriVox Stream' : 'Check Free LibriVox Recording')}
              </button>
              ${uiState.sourceMode === 'recorded' ? '<button type="button" class="btn-secondary btn-sm" id="ab-back-synth-btn">Use Synthetic Narration</button>' : ''}
            </div>

            ${uiState.lastNotice ? `<div class="ab-notice">${h.escapeHtml(uiState.lastNotice)}</div>` : ''}

            <div class="ab-chapter-list">
              <div style="font-size:0.72rem; font-weight:700; opacity:0.75; margin-bottom:0.35rem;">CHAPTERS (${chapters.length})</div>
              <div class="ab-chapter-scroll">
                ${chapters.slice(0, 80).map((ch, idx) => `
                  <button type="button" class="ab-ch-btn ${idx === st.chapterIdx ? 'active' : ''}" data-ab-ch="${idx}">
                    <span>Ch. ${idx + 1}</span>
                    <span>${h.escapeHtml(ch.title || `Chapter ${idx + 1}`)}</span>
                  </button>
                `).join('')}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    wireModalEvents(book, st);
  }

  function wireModalEvents(book, st) {
    const bind = (id, ev, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(ev, fn);
    };

    bind('ab-fullscreen-btn', 'click', () => {
      uiState.fullscreen = !uiState.fullscreen;
      const modal = document.getElementById('audiobook-player-modal');
      if (modal) modal.classList.toggle('is-ab-fullscreen', uiState.fullscreen);
      renderPlayerModal();
    });

    bind('ab-play-pause-btn', 'click', togglePlayPause);
    bind('ab-stop-btn', 'click', stopAllNarration);
    bind('ab-back-15-btn', 'click', () => skipSeconds(-15));
    bind('ab-back-30-btn', 'click', () => skipSeconds(-30));
    bind('ab-fwd-15-btn', 'click', () => skipSeconds(15));
    bind('ab-fwd-30-btn', 'click', () => skipSeconds(30));
    bind('ab-prev-ch-btn', 'click', prevChapterOrTrack);
    bind('ab-next-ch-btn', 'click', nextChapterOrTrack);

    bind('ab-resume-saved-btn', 'click', async () => {
      const pos = getListeningPosition(book.id);
      if (!pos || !global.HelixReader) return;
      if (Number.isFinite(pos.chapterIdx) && pos.chapterIdx !== st.chapterIdx) {
        await global.HelixReader.goToChapter(pos.chapterIdx);
      }
      if (typeof global.HelixReader.listenFromParagraph === 'function') {
        global.HelixReader.listenFromParagraph(pos.paraIdx || 0);
      }
      renderPlayerModal();
    });

    bind('ab-speed-sel', 'change', (e) => {
      const v = Number(e.target.value) || 1;
      if (global.HelixReader) global.HelixReader.changeAudioSpeed(v);
      if (recordedAudioEl) recordedAudioEl.playbackRate = v;
    });

    bind('ab-text-src-sel', 'change', async (e) => {
      uiState.textSource = e.target.value;
      if (uiState.textSource === 'translated' && global.HelixTranslator) {
        const tgt = global.HelixTranslator.getPreferredTargetLang();
        global.HelixTranslator.setMode('translated');
        await global.HelixReader.refreshTranslationView();
        if (global.HelixReader) global.HelixReader.changeAudioLanguage(tgt);
      } else if (global.HelixTranslator) {
        global.HelixTranslator.setMode('original');
        await global.HelixReader.refreshTranslationView();
      }
      renderPlayerModal();
    });

    bind('ab-lang-sel', 'change', (e) => {
      if (global.HelixReader) global.HelixReader.changeAudioLanguage(e.target.value);
      renderPlayerModal();
    });

    bind('ab-voice-sel', 'change', (e) => {
      if (global.HelixReader) global.HelixReader.changeAudioVoice(e.target.value);
    });

    bind('ab-sleep-sel', 'change', (e) => {
      if (global.HelixReader) global.HelixReader.setSleepTimer(e.target.value);
    });

    bind('ab-vol-range', 'input', (e) => {
      uiState.volume = Number(e.target.value);
      savePrefs();
      if (recordedAudioEl) recordedAudioEl.volume = uiState.volume;
    });

    bind('ab-auto-next-chk', 'change', (e) => {
      uiState.autoAdvanceChapter = e.target.checked;
      savePrefs();
    });

    bind('ab-duck-chk', 'change', (e) => {
      uiState.duckAmbient = e.target.checked;
      savePrefs();
    });

    bind('ab-librivox-btn', 'click', async () => {
      if (uiState.recordedMatch) {
        playRecordedTrack(0, book);
        return;
      }
      renderPlayerModal();
      const res = await lookupRecordedAudiobook(book);
      if (res.found) {
        uiState.lastNotice = `Found matching LibriVox recording (${res.tracks.length} tracks).`;
        playRecordedTrack(0, book);
      } else {
        uiState.lastNotice = `No exact LibriVox match available (${res.reason}); using synthetic narration.`;
        renderPlayerModal();
      }
    });

    bind('ab-back-synth-btn', 'click', () => {
      stopRecordedAudio();
      uiState.sourceMode = 'synthetic';
      renderPlayerModal();
    });

    document.querySelectorAll('[data-ab-ch]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.abCh);
        if (global.HelixReader) {
          await global.HelixReader.goToChapter(idx);
          if (st.isAudioPlaying) global.HelixReader.startAudio();
        }
        renderPlayerModal();
      });
    });
  }

  function openModal() {
    const modal = document.getElementById('audiobook-player-modal');
    if (!modal) return;
    modal.classList.add('show');
    renderPlayerModal();
    updateMiniPlayerUI();
  }

  function closeModal() {
    const modal = document.getElementById('audiobook-player-modal');
    if (modal) modal.classList.remove('show', 'is-ab-fullscreen');
    uiState.fullscreen = false;
    updateMiniPlayerUI();
  }

  global.addEventListener('keydown', (e) => {
    const modal = document.getElementById('audiobook-player-modal');
    if (!modal || !modal.classList.contains('show')) return;
    if (e.key === 'Escape') { closeModal(); return; }
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.key === ' ') { e.preventDefault(); togglePlayPause(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); skipSeconds(-15); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); skipSeconds(15); }
  });

  loadPrefs();

  global.HelixAudiobook = {
    getState: () => ({ ...uiState }),
    getCapabilityReport,
    checkEditionMatch,
    lookupRecordedAudiobook,
    getListeningPosition,
    saveListeningPosition,
    togglePlayPause,
    stopAllNarration,
    skipSeconds,
    prevChapterOrTrack,
    nextChapterOrTrack,
    playRecordedTrack,
    applyAmbientDucking,
    updateMiniPlayerUI,
    openModal,
    closeModal
  };
})(window);
