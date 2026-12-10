/* ==========================================================================
   Helix Reader v2 — AI Copilot & Voice Command Sheet
   ========================================================================== */
(function (global) {
  'use strict';

  let voiceRec = null;
  let isListening = false;

  function toggleCopilot() {
    const sheet = document.getElementById('helix-copilot-drawer');
    if (!sheet) return;
    const shown = sheet.classList.contains('show');
    sheet.classList.toggle('show', !shown);
    if (!shown) {
      const inp = document.getElementById('copilot-input');
      if (inp) inp.focus();
    }
  }

  function setCopilotOutput(query, answer, actionObj) {
    const qBox = document.getElementById('copilot-query-box');
    const qText = document.getElementById('copilot-query-text');
    const rText = document.getElementById('copilot-response-text');
    const jsonBox = document.getElementById('copilot-json-box');
    const jsonText = document.getElementById('copilot-json-text');

    if (qBox && qText) {
      qBox.style.display = query ? 'block' : 'none';
      qText.textContent = `"${query}"`;
    }
    if (rText) rText.textContent = answer;
    if (jsonBox && jsonText) {
      if (actionObj) {
        jsonBox.style.display = 'block';
        jsonText.textContent = JSON.stringify(actionObj, null, 2);
      } else {
        jsonBox.style.display = 'none';
      }
    }
  }

  function evaluateSimpleMath(raw) {
    const m = raw.toLowerCase().match(/(-?\d+(?:\.\d+)?)\s*([\+\-\*\/x]|plus|minus|times|divided by)\s*(-?\d+(?:\.\d+)?)/);
    if (!m) return null;
    const a = parseFloat(m[1]);
    const op = m[2];
    const b = parseFloat(m[3]);
    let res = null;
    if (op === '+' || op === 'plus') res = a + b;
    else if (op === '-' || op === 'minus') res = a - b;
    else if (op === '*' || op === 'x' || op === 'times') res = a * b;
    else if ((op === '/' || op === 'divided by') && b !== 0) res = a / b;
    return res !== null ? `Result: ${Number.isInteger(res) ? res : res.toFixed(3)}` : null;
  }

  async function processInput(rawInput) {
    const query = String(rawInput || '').trim();
    if (!query) return;
    const q = query.toLowerCase();
    const app = global.HelixApp;

    if (q.includes('dark mode') || q.includes('charcoal')) {
      app.applyTheme('dark');
      setCopilotOutput(query, 'Switched to Charcoal Dark theme.', { action: 'SET_THEME', theme: 'dark' });
      return;
    }
    if (q.includes('light mode')) {
      app.applyTheme('light');
      setCopilotOutput(query, 'Switched to Pure Light theme.', { action: 'SET_THEME', theme: 'light' });
      return;
    }
    if (q.includes('sepia')) {
      app.applyTheme('sepia');
      setCopilotOutput(query, 'Switched to Classic Sepia theme.', { action: 'SET_THEME', theme: 'sepia' });
      return;
    }
    if (q.includes('old money') || q.includes('ivory')) {
      app.applyTheme('old-money');
      setCopilotOutput(query, 'Applied Old Money Ivory theme.', { action: 'SET_THEME', theme: 'old-money' });
      return;
    }

    if (q === 'scroll down' || q === 'page down') {
      window.scrollBy({ top: 500, behavior: 'smooth' });
      setCopilotOutput(query, 'Scrolling down.', { action: 'SCROLL_DOWN' });
      return;
    }
    if (q === 'scroll up' || q === 'page up') {
      window.scrollBy({ top: -500, behavior: 'smooth' });
      setCopilotOutput(query, 'Scrolling up.', { action: 'SCROLL_UP' });
      return;
    }
    if (q.includes('pause audio') || q === 'pause') {
      global.HelixReader.pauseAudio();
      setCopilotOutput(query, 'Paused narration.', { action: 'TTS_PAUSE' });
      return;
    }
    if (q.includes('read aloud') || q === 'play audio') {
      global.HelixReader.startAudio();
      setCopilotOutput(query, 'Starting narration.', { action: 'TTS_PLAY' });
      return;
    }

    if (q.includes('library') || q.includes('my books')) {
      app.navigate('library');
      setCopilotOutput(query, 'Opened My Library Sanctuary.', { action: 'NAVIGATE', page: 'library' });
      return;
    }
    if (q.includes('discover') || q.includes('home')) {
      app.navigate('home');
      setCopilotOutput(query, 'Navigated to Discover.', { action: 'NAVIGATE', page: 'home' });
      return;
    }
    if (q.includes('import')) {
      app.navigate('importer');
      setCopilotOutput(query, 'Opened Ebook Importer.', { action: 'NAVIGATE', page: 'importer' });
      return;
    }
    if (q.includes('tools') || q.includes('dictionary')) {
      app.navigate('tools');
      setCopilotOutput(query, 'Opened Study Tools.', { action: 'NAVIGATE', page: 'tools' });
      return;
    }
    if (q.includes('developer') || q.includes('dev mode') || q.includes('diagnostic')) {
      if (global.HelixDevTools && global.HelixDevTools.isDevMode()) {
        global.HelixDevTools.setDevMode(true, true);
        setCopilotOutput(query, 'Opened Developer Settings.', { action: 'OPEN_DEVELOPER_SETTINGS' });
      } else {
        if (global.HelixDevTools) global.HelixDevTools.promptUnlockAndOpen();
        setCopilotOutput(query, 'Developer authentication required. Enter authorized Firebase Admin credentials in the dialog.', { action: 'PROMPT_DEVELOPER_AUTH' });
      }
      return;
    }
    if (q.includes('telemetry') || q.includes('monitor')) {
      if (global.HelixDevTools && global.HelixDevTools.isDevMode()) {
        setCopilotOutput(query, 'Opening Live Telemetry Monitor (authorized developer session).', { action: 'OPEN_MONITOR', target: 'monitor.html' });
        window.open('monitor.html', '_blank', 'noopener,noreferrer');
      } else {
        if (global.HelixDevTools) global.HelixDevTools.promptUnlockAndOpen();
        setCopilotOutput(query, 'Live Telemetry Monitor requires authorized Developer Mode credentials.', { action: 'PROMPT_DEVELOPER_AUTH' });
      }
      return;
    }
    if (q.includes('bionic')) {
      global.HelixReader.toggleBionic();
      setCopilotOutput(query, 'Toggled Bionic Reading mode.', { action: 'TOGGLE_BIONIC' });
      return;
    }

    if (q.startsWith('open ') || q.startsWith('read ')) {
      const targetTitle = q.replace(/^(open book|read book|open|read)\s+/i, '').trim();
      const match = app.getAllBooks().find((b) => b.title.toLowerCase().includes(targetTitle));
      if (match) {
        global.HelixReader.openBook(match.id);
        setCopilotOutput(query, `Opening "${match.title}" in the Reader.`, { action: 'OPEN_READER', bookId: match.id });
        return;
      }
      app.searchQuery(targetTitle);
      setCopilotOutput(query, `Searching catalog for "${targetTitle}".`, { action: 'SEARCH', query: targetTitle });
      return;
    }

    if (q.startsWith('define ')) {
      const word = q.replace(/^define\s+/i, '').trim();
      const res = await global.HelixAPI.lookupDictionaryWord(word);
      setCopilotOutput(query, res ? `${res.word}: ${res.primaryDef}` : `No definition found for "${word}".`, null);
      return;
    }

    const mathRes = evaluateSimpleMath(query);
    if (mathRes) {
      setCopilotOutput(query, mathRes, null);
      return;
    }

    // Search books or Wikipedia fallback
    const cleanWiki = query.replace(/^(what is|who is|tell me about)\s+/i, '').trim();
    const wiki = await global.HelixAPI.fetchWikipediaSummary(cleanWiki);
    if (wiki) {
      const twoSentences = wiki.extract.split('. ').slice(0, 2).join('. ') + '.';
      setCopilotOutput(query, twoSentences, null);
      return;
    }

    app.searchQuery(query);
    setCopilotOutput(query, `Searched library catalog for "${query}".`, { action: 'SEARCH', query });
  }

  function toggleVoiceInput() {
    const SpeechRec = global.SpeechRecognition || global.webkitSpeechRecognition;
    const micBtn = document.getElementById('copilot-mic-btn');
    const input = document.getElementById('copilot-input');

    if (!SpeechRec) {
      global.HelixApp.showNotification('Voice recognition is not supported in this browser.');
      return;
    }

    if (isListening && voiceRec) {
      try { voiceRec.stop(); } catch (_) {}
      return;
    }

    voiceRec = new SpeechRec();
    voiceRec.continuous = false;
    voiceRec.interimResults = true;
    voiceRec.lang = 'en-US';

    voiceRec.onstart = () => {
      isListening = true;
      if (micBtn) micBtn.textContent = '🔴';
    };
    voiceRec.onresult = (ev) => {
      let finalStr = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        if (ev.results[i].isFinal) finalStr += ev.results[i][0].transcript;
        else if (input) input.value = ev.results[i][0].transcript;
      }
      if (finalStr.trim()) {
        if (input) input.value = finalStr.trim();
        processInput(finalStr.trim());
      }
    };
    voiceRec.onend = () => {
      isListening = false;
      if (micBtn) micBtn.textContent = '🎙️';
    };
    voiceRec.onerror = () => {
      isListening = false;
      if (micBtn) micBtn.textContent = '🎙️';
    };
    voiceRec.start();
  }

  global.HelixCopilot = {
    toggleCopilot,
    processInput,
    toggleVoiceInput
  };
})(window);
