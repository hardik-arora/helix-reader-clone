/* ==========================================================================
   Helix Reader v2 — AI Study Tools, Readability NLP, Quizzes & Citations
   ========================================================================== */
(function (global) {
  'use strict';

  const { escapeHtml, sanitizeUrl } = global.HelixSecurity;

  const STOP_WORDS = new Set([
    'the', 'a', 'an', 'and', 'or', 'but', 'if', 'because', 'as', 'until', 'while',
    'of', 'at', 'by', 'for', 'with', 'about', 'against', 'between', 'into', 'through',
    'during', 'before', 'after', 'to', 'from', 'in', 'out', 'on', 'off', 'over',
    'under', 'then', 'once', 'here', 'there', 'when', 'where', 'why', 'how', 'all',
    'any', 'both', 'each', 'more', 'most', 'other', 'some', 'such', 'not', 'only',
    'own', 'same', 'so', 'than', 'too', 'very', 'can', 'will', 'just', 'should',
    'now', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had',
    'do', 'does', 'did', 'this', 'that', 'these', 'those', 'their', 'which', 'who'
  ]);

  function countSyllables(word) {
    let w = String(word || '').toLowerCase().trim();
    if (w.length <= 3) return 1;
    if (w.endsWith('e')) w = w.slice(0, -1);
    const groups = w.match(/[aeiouy]+/g);
    let count = groups ? groups.length : 1;
    if (w.endsWith('es') || w.endsWith('ed')) count = Math.max(1, count - 1);
    return Math.max(1, count);
  }

  function analyzeReadability(text) {
    if (!text || !text.trim()) {
      return { level: 'General', score: 65, desc: 'Standard reading level.' };
    }
    const sentences = text.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
    const words = text.match(/\b[a-zA-Z]+\b/g) || [];
    const numSentences = Math.max(1, sentences.length);
    const numWords = Math.max(1, words.length);
    const totalSyllables = words.reduce((acc, w) => acc + countSyllables(w), 0);

    const asl = numWords / numSentences;
    const asw = totalSyllables / numWords;
    const fre = 206.835 - 1.015 * asl - 84.6 * asw;

    let level = 'Academic';
    let desc = 'Dense scholarly prose; ideal with glossary support.';
    if (fre >= 85) {
      level = 'Elementary';
      desc = 'Very accessible vocabulary and concise sentences.';
    } else if (fre >= 68) {
      level = 'Middle School';
      desc = 'Clear conversational prose.';
    } else if (fre >= 50) {
      level = 'High School';
      desc = 'Moderately complex literary phrasing.';
    }

    return {
      level,
      score: Math.round(fre * 10) / 10,
      desc
    };
  }

  function extractKeywords(text, topN = 5) {
    const words = (String(text || '').toLowerCase().match(/\b[a-z]{4,}\b/g) || [])
      .filter((w) => !STOP_WORDS.has(w));
    const freq = {};
    for (const w of words) freq[w] = (freq[w] || 0) + 1;
    return Object.entries(freq)
      .sort((a, b) => b[1] - a[1])
      .slice(0, topN)
      .map(([w]) => w);
  }

  async function executeAISummary() {
    const input = document.getElementById('summarizer-input');
    const loading = document.getElementById('summarizer-loading');
    const result = document.getElementById('summarizer-result');
    if (!input || !result) return;
    const query = input.value.trim();
    if (!query) return;

    if (loading) loading.style.display = 'block';
    result.style.display = 'none';

    const app = global.HelixApp;
    const qLower = query.toLowerCase();
    const localMatch = app.getAllBooks().find(
      (b) => b.title.toLowerCase() === qLower || b.title.toLowerCase().includes(qLower)
    );

    let title = query;
    let author = 'Classic / Global Author';
    let coverUrl = '';
    let year = 'Classic';
    let topic = 'Literature';
    let overview = '';
    let themes = [];

    if (localMatch) {
      title = localMatch.title;
      author = localMatch.author;
      coverUrl = global.HelixAPI.resolveCoverUrl(localMatch);
      year = localMatch.year < 0 ? `${Math.abs(localMatch.year)} BC` : localMatch.year;
      topic = localMatch.topic;
      overview = localMatch.summary || localMatch.excerpt;
      themes = (localMatch.keywords || [topic]).slice(0, 4);
    } else {
      const wiki =
        (await global.HelixAPI.fetchWikipediaSummary(`${query} (novel)`)) ||
        (await global.HelixAPI.fetchWikipediaSummary(`${query} (book)`)) ||
        (await global.HelixAPI.fetchWikipediaSummary(query));

      if (wiki) {
        title = wiki.title;
        coverUrl = wiki.thumbnail;
        overview = wiki.extract;
        themes = extractKeywords(wiki.extract, 4);
      } else {
        try {
          const gbRes = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=1`);
          if (gbRes.ok) {
            const gb = await gbRes.json();
            const info = gb.items && gb.items[0] && gb.items[0].volumeInfo;
            if (info) {
              title = info.title || title;
              author = (info.authors && info.authors.join(', ')) || author;
              year = info.publishedDate ? info.publishedDate.slice(0, 4) : year;
              topic = (info.categories && info.categories[0]) || topic;
              overview = (info.description || '').replace(/<[^>]*>/g, '');
              coverUrl = info.imageLinks ? sanitizeUrl((info.imageLinks.thumbnail || '').replace('http:', 'https:')) : '';
              themes = extractKeywords(overview, 4);
            }
          }
        } catch (_) {}
      }
    }

    if (!overview) {
      overview = `No external summary was found for "${query}". Try searching for the title in Browse to discover public-domain editions.`;
    }
    if (themes.length === 0) themes = [topic, 'Literature'];
    const nlp = analyzeReadability(overview);

    if (loading) loading.style.display = 'none';
    result.style.display = 'block';

    const safeCover = sanitizeUrl(coverUrl) || global.HelixSecurity.getFallbackCoverSvg(title, author, topic);
    result.innerHTML = `
      <div style="margin-top:1.25rem; border-top:1px solid var(--border); padding-top:1.25rem;">
        <div style="display:flex; gap:1rem; align-items:flex-start; margin-bottom:1rem;">
          <img src="${safeCover}" alt="${escapeHtml(title)}" style="width:92px; height:136px; object-fit:cover; border-radius:6px; box-shadow:var(--shadow);" />
          <div>
            <h4 style="font-family:var(--heading-font); font-size:1.35rem; font-weight:800;">${escapeHtml(title)}</h4>
            <p style="font-size:0.84rem; color:var(--text2); margin-bottom:0.5rem;">by ${escapeHtml(author)}</p>
            <div style="display:flex; flex-wrap:wrap; gap:0.4rem;">
              <span class="detail-meta-chip">📅 ${escapeHtml(year)}</span>
              <span class="detail-meta-chip">📊 ${escapeHtml(nlp.level)} (FRE ${nlp.score})</span>
            </div>
          </div>
        </div>
        <p style="font-size:0.9rem; line-height:1.65; background:var(--bg2); padding:1rem; border-radius:8px; border-left:3px solid var(--accent); margin-bottom:1rem;">${escapeHtml(overview)}</p>
        <div style="display:flex; flex-wrap:wrap; gap:0.4rem; margin-bottom:1rem;">
          ${themes.map((t) => `<span class="detail-meta-chip">#${escapeHtml(t)}</span>`).join('')}
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:0.5rem;">
          ${localMatch ? `<button class="btn-primary btn-sm" data-book-id="${escapeHtml(localMatch.id)}" onclick="HelixApp.openBookDetails(this.dataset.bookId)">Open Book Details</button>` : ''}
          <button class="btn-secondary btn-sm" data-query="${escapeHtml(title)}" onclick="HelixApp.searchQuery(this.dataset.query)">🔍 Search Global Editions</button>
        </div>
      </div>
    `;
  }

  async function executeDictionarySearch(presetWord) {
    const input = document.getElementById('dictionary-search-input');
    const loading = document.getElementById('dictionary-loading');
    const result = document.getElementById('dictionary-result');
    if (!input || !result) return;
    if (presetWord) input.value = presetWord;
    const rawWord = input.value.trim();
    if (!rawWord) return;

    if (loading) loading.style.display = 'block';
    result.style.display = 'none';

    const data = await global.HelixAPI.lookupDictionaryWord(rawWord);
    if (loading) loading.style.display = 'none';
    result.style.display = 'block';

    if (!data) {
      result.innerHTML = `<p style="color:var(--text3); padding:1.5rem 0; text-align:center;">No lexical entry found for "${escapeHtml(rawWord)}".</p>`;
      return;
    }

    global.__lastToolDictWord = { word: data.word, def: data.primaryDef };
    result.innerHTML = `
      <div style="margin-top:1.25rem; border-top:1px solid var(--border); padding-top:1.25rem;">
        <div style="display:flex; align-items:center; gap:0.75rem; margin-bottom:0.85rem;">
          <h4 style="font-family:var(--heading-font); font-size:1.5rem; font-weight:800;">${escapeHtml(data.word)}</h4>
          <span style="font-size:0.88rem; color:var(--text3); font-style:italic;">${escapeHtml(data.phonetic)}</span>
          <button class="icon-btn" title="Listen pronunciation" data-word="${escapeHtml(data.word)}" data-audio="${escapeHtml(data.audioUrl || '')}" onclick="HelixTools.speakWord(this.dataset.word, this.dataset.audio)">🔊</button>
        </div>
        ${data.meanings
          .map(
            (m) => `
          <div style="margin-bottom:0.8rem;">
            <span class="detail-meta-chip" style="color:var(--accent);">${escapeHtml(m.pos)}</span>
            <p style="font-size:0.88rem; margin-top:0.35rem;">${escapeHtml(m.def)}</p>
            ${m.example ? `<p style="font-size:0.8rem; color:var(--text3); font-style:italic; margin-top:0.2rem;">"${escapeHtml(m.example)}"</p>` : ''}
          </div>`
          )
          .join('')}
        <button class="btn-primary btn-sm" style="width:100%; margin-top:0.5rem;" onclick="HelixTools.saveLastDictWord()">🎒 Save to Vocabulary Sanctuary (+10 XP)</button>
      </div>
    `;
  }

  function speakWord(word, audioUrl) {
    if (audioUrl) {
      const a = new Audio(sanitizeUrl(audioUrl));
      a.play().catch(() => {
        if (global.speechSynthesis) global.speechSynthesis.speak(new SpeechSynthesisUtterance(word));
      });
    } else if (global.speechSynthesis) {
      global.speechSynthesis.speak(new SpeechSynthesisUtterance(word));
    }
  }

  function saveLastDictWord() {
    const entry = global.__lastToolDictWord;
    if (!entry) return;
    const app = global.HelixApp;
    if (!app.state.vocab.some((v) => v.word.toLowerCase() === entry.word.toLowerCase())) {
      app.state.vocab.unshift({ word: entry.word, def: entry.def, book: 'Dictionary Tool' });
      app.addXP(10);
      app.checkBadgesUnlock();
      app.saveCurrentState();
      app.showNotification(`Saved "${entry.word}" to Vocabulary Sanctuary (+10 XP)`);
    } else {
      app.showNotification(`"${entry.word}" is already saved.`);
    }
  }

  async function executeAuthorSearch() {
    const input = document.getElementById('author-search-input');
    const loading = document.getElementById('author-loading');
    const result = document.getElementById('author-result');
    if (!input || !result) return;
    const rawAuthor = input.value.trim();
    if (!rawAuthor) return;

    if (loading) loading.style.display = 'block';
    result.style.display = 'none';

    const app = global.HelixApp;
    const localBooks = app.getAllBooks().filter((b) => b.author.toLowerCase().includes(rawAuthor.toLowerCase()));
    const wiki = await global.HelixAPI.fetchWikipediaSummary(rawAuthor);

    const authorName = (wiki && wiki.title) || (localBooks[0] && localBooks[0].author) || rawAuthor;
    const bio = (wiki && wiki.extract) || `${authorName} is a noted writer whose works appear in global literary archives.`;
    const img = wiki && wiki.thumbnail ? sanitizeUrl(wiki.thumbnail) : '';

    if (loading) loading.style.display = 'none';
    result.style.display = 'block';

    result.innerHTML = `
      <div style="margin-top:1.25rem; border-top:1px solid var(--border); padding-top:1.25rem;">
        <div style="display:flex; gap:1rem; align-items:center; margin-bottom:1rem;">
          ${img ? `<img src="${img}" alt="${escapeHtml(authorName)}" style="width:76px; height:76px; border-radius:50%; object-fit:cover; border:2px solid var(--accent);" />` : `<div style="width:76px; height:76px; border-radius:50%; background:var(--bg2); display:flex; align-items:center; justify-content:center; font-size:1.8rem; border:2px solid var(--accent);">✍️</div>`}
          <div>
            <h4 style="font-family:var(--heading-font); font-size:1.35rem; font-weight:800;">${escapeHtml(authorName)}</h4>
            <span style="font-size:0.75rem; color:var(--accent); font-weight:700;">AUTHOR PROFILE</span>
          </div>
        </div>
        <p style="font-size:0.88rem; line-height:1.6; background:var(--bg2); padding:0.95rem; border-radius:8px; margin-bottom:1rem;">${escapeHtml(bio)}</p>
        ${localBooks.length > 0 ? `<div style="margin-bottom:1rem;"><strong style="font-size:0.8rem;">In Helix Catalog:</strong> ${localBooks.map((b) => escapeHtml(b.title)).join(', ')}</div>` : ''}
        <button class="btn-secondary btn-sm" style="width:100%;" data-author="${escapeHtml(authorName)}" onclick="HelixApp.searchQuery(this.dataset.author)">🔍 Search Books by ${escapeHtml(authorName)}</button>
      </div>
    `;
  }

  const CURATED_QUIZZES = {
    'pride and prejudice': {
      q: 'What central social dynamic drives Elizabeth Bennet and Mr. Darcy\'s initial conflict in Pride and Prejudice?',
      opts: ['A maritime trade dispute', 'First impressions shaped by pride and social prejudice', 'A rivalry over an archaeological dig', 'An industrial factory strike'],
      ans: 1
    },
    'frankenstein': {
      q: 'In Mary Shelley\'s Frankenstein, how is the overarching narrative initially framed?',
      opts: ['As a series of letters from Arctic explorer Robert Walton', 'As a parliamentary transcript', 'As an epic poem in blank verse', 'As a newspaper serial'],
      ans: 0
    },
    'the origin of species': {
      q: 'What primary mechanism does Charles Darwin propose to explain evolutionary adaptation?',
      opts: ['Planetary alignment', 'Natural selection acting on heritable variation', 'Artificial alchemy', 'Sudden geological floods'],
      ans: 1
    },
    'meditations': {
      q: 'Which philosophical tradition is reflected throughout Marcus Aurelius\'s Meditations?',
      opts: ['Stoicism', 'Utilitarianism', 'Logical Positivism', 'Empiricism'],
      ans: 0
    }
  };

  function renderQuiz(book) {
    const target = document.getElementById('quiz-box-target');
    if (!target || !book) return;
    const key = book.title.toLowerCase();
    const quiz = CURATED_QUIZZES[key] || {
      q: `Which subject area best describes "${book.title}" by ${book.author}?`,
      opts: [
        `${book.topic} & literary/intellectual inquiry`,
        'Modern aerospace propulsion engineering',
        '19th-century telegraph hardware design',
        'Commercial maritime insurance law'
      ],
      ans: 0
    };

    const doneKey = `helix_v2_quiz_${book.id}`;
    if (global.HelixStorage.safeStore.getItem(doneKey) === 'true') {
      target.innerHTML = `
        <div class="quiz-box" style="border-color:var(--green);">
          <strong style="color:var(--green);">✓ Checkpoint Mastered</strong>
          <p style="font-size:0.85rem; color:var(--text2); margin-top:0.35rem;">You have completed the comprehension challenge for this edition.</p>
        </div>
      `;
      return;
    }

    target.innerHTML = `
      <div class="quiz-box quiz-salon-card">
        <div class="quiz-question">${escapeHtml(quiz.q)}</div>
        <div class="quiz-options">
          ${quiz.opts
            .map((opt, idx) => {
              const badge = ['A', 'B', 'C', 'D'][idx] || String(idx + 1);
              return `<button class="quiz-option" data-book-id="${escapeHtml(book.id)}" onclick="HelixTools.submitQuizAnswer(this, ${idx}, ${quiz.ans}, this.dataset.bookId)"><span class="quiz-opt-badge">${badge}</span><span>${escapeHtml(opt)}</span></button>`;
            })
            .join('')}
        </div>
      </div>
    `;
  }

  function submitQuizAnswer(btn, idx, correctIdx, bookId) {
    const allBtns = btn.parentElement.querySelectorAll('.quiz-option');
    allBtns.forEach((b) => (b.disabled = true));
    if (idx === correctIdx) {
      btn.classList.add('correct');
      global.HelixStorage.safeStore.setItem(`helix_v2_quiz_${bookId}`, 'true');
      global.HelixApp.addXP(100);
      global.HelixApp.checkBadgesUnlock();
      global.HelixApp.showNotification('🎉 Correct! +100 XP awarded.');
      setTimeout(() => {
        const b = global.HelixApp.findBookById(bookId);
        if (b) renderQuiz(b);
      }, 1100);
    } else {
      btn.classList.add('wrong');
      allBtns[correctIdx].classList.add('correct');
      global.HelixApp.showNotification('Not quite — review the book overview and try again.');
      setTimeout(() => {
        allBtns.forEach((b) => {
          b.disabled = false;
          b.classList.remove('wrong', 'correct');
        });
      }, 1400);
    }
  }

  function openCitationModal(bookId) {
    const app = global.HelixApp;
    const book = app.findBookById(bookId) || global.HelixReader.getActiveBook();
    if (!book) return;
    const modal = document.getElementById('citation-modal');
    if (!modal) return;
    const year = book.year > 0 ? book.year : `${Math.abs(book.year)} BC`;
    document.getElementById('cit-apa').textContent = `${book.author}. (${year}). ${book.title}. Helix Reader Digital Library.`;
    document.getElementById('cit-mla').textContent = `${book.author}. ${book.title}. ${year}. Helix Reader.`;
    document.getElementById('cit-chicago').textContent = `${book.author}. ${book.title}. ${year}.`;
    modal.classList.add('show');
  }

  function closeCitationModal() {
    const modal = document.getElementById('citation-modal');
    if (modal) modal.classList.remove('show');
  }

  function copyCitation(format) {
    const el = document.getElementById(`cit-${format}`);
    if (!el) return;
    navigator.clipboard.writeText(el.textContent).then(() => {
      global.HelixApp.showNotification(`📋 Copied ${format.toUpperCase()} citation`);
    });
  }

  global.HelixTools = {
    analyzeReadability,
    extractKeywords,
    executeAISummary,
    executeDictionarySearch,
    speakWord,
    saveLastDictWord,
    executeAuthorSearch,
    renderQuiz,
    submitQuizAnswer,
    openCitationModal,
    closeCitationModal,
    copyCitation
  };
})(window);
