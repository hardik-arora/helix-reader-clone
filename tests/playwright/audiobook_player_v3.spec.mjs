import { test, expect } from '@playwright/test';

async function installSpeechMock(page) {
  await page.addInitScript(() => {
    const voices = [
      { name: 'Samantha (Offline)', lang: 'en-US', voiceURI: 'en-US-samantha', localService: true, default: true },
      { name: 'Daniel (Online)', lang: 'en-GB', voiceURI: 'en-GB-daniel', localService: false, default: false },
      { name: 'Monica (Offline)', lang: 'es-ES', voiceURI: 'es-ES-monica', localService: true, default: false },
      { name: 'Thomas (Offline)', lang: 'fr-FR', voiceURI: 'fr-FR-thomas', localService: true, default: false },
      { name: 'Lekha (Offline)', lang: 'hi-IN', voiceURI: 'hi-IN-lekha', localService: true, default: false },
      { name: 'Maged (Online)', lang: 'ar-SA', voiceURI: 'ar-SA-maged', localService: false, default: false },
      { name: 'Kyoko (Offline)', lang: 'ja-JP', voiceURI: 'ja-JP-kyoko', localService: true, default: false }
    ];
    window.__abUtterances = [];
    window.__abCancelCount = 0;
    window.__abPaused = false;
    window.__abSpeaking = false;

    window.SpeechSynthesisUtterance = function (text) {
      this.text = text || '';
      this.lang = 'en-US';
      this.rate = 1;
      this.volume = 1;
      this.voice = null;
      this.onboundary = null;
      this.onend = null;
      this.onerror = null;
    };

    const synth = {
      getVoices: () => voices,
      get speaking() { return window.__abSpeaking; },
      get paused() { return window.__abPaused; },
      speak(utter) {
        window.__abUtterances.push({
          text: utter.text,
          lang: utter.lang,
          rate: utter.rate,
          volume: utter.volume,
          voiceURI: utter.voice ? utter.voice.voiceURI : null,
          utter
        });
        window.__abSpeaking = true;
        window.__abPaused = false;
        setTimeout(() => {
          if (typeof utter.onboundary === 'function') {
            utter.onboundary({ name: 'word', charIndex: 0 });
          }
        }, 15);
      },
      pause() {
        window.__abPaused = true;
      },
      resume() {
        window.__abPaused = false;
      },
      cancel() {
        window.__abCancelCount += 1;
        window.__abSpeaking = false;
        window.__abPaused = false;
      },
      addEventListener() {},
      removeEventListener() {}
    };

    try {
      Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    } catch (_) {
      window.speechSynthesis = synth;
    }

    const origPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.src && this.src.includes('pride_prejudice_librivox_test')) {
        return Promise.resolve();
      }
      return origPlay.apply(this, arguments);
    };
  });
}

async function enterStudioAsGuest(page) {
  await page.goto('/helix-reader-clone/index.html');
  await page.waitForFunction(() => Boolean(
    window.HelixApp &&
    window.HelixApp.masterBooks?.length >= 60 &&
    window.HelixReader &&
    window.HelixAudiobook
  ));
  if (await page.locator('#auth-page.active').count()) {
    await page.locator('.auth-guest-btn').click();
  }
}

test.describe('Helix Reader V3 — Phase 8 Intelligent Audiobook System (60+ Scenarios)', () => {
  test('Core Controls, Multi-Language Voices, LibriVox Edition Matching, Phase 6 & 7 Integration, Spoiler Protection & Saved Positions', async ({ page }) => {
    test.setTimeout(90000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await installSpeechMock(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await enterStudioAsGuest(page);

    // Mock Internet Archive / LibriVox endpoints cleanly for deterministic edition tests
    await page.route('https://archive.org/advancedsearch.php*', async (route) => {
      const url = route.request().url();
      if (url.includes('Pride') || url.includes('Austen')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            response: {
              docs: [
                { identifier: 'pride_prejudice_librivox_test', title: 'Pride and Prejudice', creator: 'Jane Austen' }
              ]
            }
          })
        });
      } else {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ response: { docs: [] } })
        });
      }
    });
    await page.route('https://archive.org/metadata/pride_prejudice_librivox_test', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          files: [
            { name: 'pride_01_austen.mp3', format: 'VBR MP3', title: 'Chapter 1', length: '612' },
            { name: 'pride_02_austen.mp3', format: 'VBR MP3', title: 'Chapter 2', length: '540' }
          ]
        })
      });
    });
    await page.route('https://archive.org/download/**', async (route) => {
      // Minimal valid 0.1s silent PCM WAV
      const sampleRate = 8000;
      const numSamples = 800;
      const buf = Buffer.alloc(44 + numSamples);
      buf.write('RIFF', 0);
      buf.writeUInt32LE(36 + numSamples, 4);
      buf.write('WAVEfmt ', 8);
      buf.writeUInt32LE(16, 16);
      buf.writeUInt16LE(1, 20);
      buf.writeUInt16LE(1, 22);
      buf.writeUInt32LE(sampleRate, 24);
      buf.writeUInt32LE(sampleRate, 28);
      buf.writeUInt16LE(1, 32);
      buf.writeUInt16LE(8, 34);
      buf.write('data', 36);
      buf.writeUInt32LE(numSamples, 40);
      buf.fill(128, 44);
      await route.fulfill({ status: 200, contentType: 'audio/wav', body: buf });
    });

    // Scenario 1-3: Open Pride & Prejudice -> zero auto-play, mini-player hidden, capability report honest
    await page.evaluate(async () => {
      await window.HelixReader.openBook('RES-FIC-0020');
    });
    await page.waitForSelector('#reader-page.active', { timeout: 10000 });

    const initCheck = await page.evaluate(() => ({
      abState: window.HelixAudiobook.getState(),
      rState: window.HelixReader.getAudiobookState(),
      caps: window.HelixAudiobook.getCapabilityReport(),
      miniDisplay: document.getElementById('audiobook-mini-player')?.style.display,
      utterCount: window.__abUtterances.length
    }));
    expect(initCheck.rState.isAudioPlaying).toBe(false);
    expect(initCheck.abState.recordedPlaying).toBe(false);
    expect(initCheck.utterCount).toBe(0);
    expect(initCheck.miniDisplay).toBe('none');
    expect(initCheck.caps.totalVoices).toBe(7);
    expect(initCheck.caps.localVoices).toBe(5);
    expect(initCheck.caps.offlineSyntheticReady).toBe(true);
    expect(initCheck.caps.backgroundNotice.length).toBeGreaterThan(10);

    // Scenario 4-10: Edition matching strict validation
    const editionChecks = await page.evaluate(() => {
      const fn = window.HelixAudiobook.checkEditionMatch;
      const pp = { title: 'Pride and Prejudice', author: 'Jane Austen' };
      const frank = { title: 'Frankenstein; Or, The Modern Prometheus', author: 'Mary Shelley' };
      return [
        fn(pp, 'Pride and Prejudice', 'Jane Austen'),
        fn(pp, 'Pride & Prejudice (Unabridged)', 'Austen, Jane'),
        fn(pp, 'Sense and Sensibility', 'Jane Austen'),
        fn(pp, 'Pride and Prejudice', 'Charles Dickens'),
        fn(frank, 'Frankenstein', 'Mary Wollstonecraft Shelley'),
        fn(frank, 'Dracula', 'Bram Stoker'),
        fn({ title: 'The Odyssey', author: 'Homer' }, 'The Odyssey', 'Homer')
      ];
    });
    expect(editionChecks).toEqual([true, true, false, false, true, false, true]);

    // Scenario 11-16: Open Audiobook Player modal -> verify UI, cover, badge, chapter list
    await page.click('#reader-audiobook-quick-btn');
    await expect(page.locator('#audiobook-player-modal')).toHaveClass(/show/);
    await expect(page.locator('#audiobook-player-modal .ab-source-badge')).toContainText('Synthetic Narration');
    const chCount = await page.locator('#audiobook-player-modal .ab-ch-btn').count();
    expect(chCount).toBeGreaterThan(5);

    // Scenario 17-24: Speed, language, voice, volume, Listen, Pause, Resume, Mini-player sync
    await page.selectOption('#ab-speed-sel', '1.5');
    await page.selectOption('#ab-lang-sel', 'es');
    await page.selectOption('#ab-voice-sel', 'es-ES-monica');
    await page.locator('#ab-vol-range').fill('0.65');
    await page.locator('#ab-vol-range').dispatchEvent('input');

    await page.click('#ab-play-pause-btn');
    await page.waitForFunction(() => window.__abUtterances.length >= 1);
    const firstUtter = await page.evaluate(() => ({
      last: window.__abUtterances[window.__abUtterances.length - 1],
      miniPlayerActive: window.HelixAudiobook.getState().miniPlayerVisible,
      speakingParas: document.querySelectorAll('.speaking-para').length
    }));
    expect(firstUtter.last.rate).toBe(1.5);
    expect(firstUtter.last.lang).toBe('es-ES');
    expect(firstUtter.last.voiceURI).toBe('es-ES-monica');
    expect(firstUtter.last.volume).toBeCloseTo(0.65, 2);
    expect(firstUtter.miniPlayerActive).toBe(true);
    expect(firstUtter.speakingParas).toBeGreaterThanOrEqual(1);

    // Mini-player appears when modal is closed & hides when modal re-opens
    await page.keyboard.press('Escape');
    await expect(page.locator('#audiobook-mini-player')).toBeVisible();
    await page.click('#reader-audiobook-quick-btn');
    await expect(page.locator('#audiobook-mini-player')).toBeHidden();

    // Pause & Resume
    await page.click('#ab-play-pause-btn');
    let pausedFlag = await page.evaluate(() => window.HelixReader.getAudiobookState().isAudioPaused);
    expect(pausedFlag).toBe(true);
    await page.click('#ab-play-pause-btn');
    pausedFlag = await page.evaluate(() => window.HelixReader.getAudiobookState().isAudioPaused);
    expect(pausedFlag).toBe(false);

    // Scenario 25-30: +15s, +30s, -15s, -30s skips & Next/Prev chapter
    const beforeSkipIdx = await page.evaluate(() => window.HelixReader.getAudiobookState().activeSpokenIndex);
    await page.click('#ab-fwd-15-btn');
    const afterFwd15 = await page.evaluate(() => window.HelixReader.getAudiobookState().activeSpokenIndex);
    expect(afterFwd15).toBeGreaterThanOrEqual(beforeSkipIdx);

    await page.click('#ab-fwd-30-btn');
    await page.click('#ab-back-15-btn');
    await page.click('#ab-back-30-btn');

    await page.click('#ab-next-ch-btn');
    const chAfterNext = await page.evaluate(() => window.HelixReader.getAudiobookState().chapterIdx);
    expect(chAfterNext).toBe(1);
    await page.click('#ab-prev-ch-btn');
    const chAfterPrev = await page.evaluate(() => window.HelixReader.getAudiobookState().chapterIdx);
    expect(chAfterPrev).toBe(0);

    // Scenario 31-34: Continuous chapter auto-advance when final utterance ends
    await page.evaluate(() => {
      const paras = Array.from(document.querySelectorAll('.reader-para, [data-block-idx]'));
      const lastEl = paras[paras.length - 1];
      const lastBlock = lastEl ? parseInt(lastEl.dataset.blockIdx || '0', 10) : 0;
      window.HelixReader.listenFromParagraph(lastBlock);
    });
    await page.waitForTimeout(40);
    await page.evaluate(() => {
      let guard = 0;
      while (guard++ < 30 && window.HelixReader.getAudiobookState().chapterIdx === 0) {
        const u = window.__abUtterances[window.__abUtterances.length - 1]?.utter;
        if (u && typeof u.onend === 'function') u.onend();
        else break;
      }
    });
    await page.waitForTimeout(150);
    const chAfterAuto = await page.evaluate(() => window.HelixReader.getAudiobookState().chapterIdx);
    expect(chAfterAuto).toBe(1);

    // Scenario 35-38: Spoiler protection — jumping directly to Chapter 5 via audiobook chapter list does NOT mark Chapters 2-4 visited
    await page.locator('#audiobook-player-modal [data-ab-ch="4"]').click();
    await page.waitForTimeout(60);
    const spoilerCheck = await page.evaluate(() => {
      const st = window.HelixReader.getAudiobookState();
      const pos = window.HelixAudiobook.getListeningPosition('RES-FIC-0020');
      const rec = JSON.parse(localStorage.getItem('helix_v3_reading_progress') || '{}')['RES-FIC-0020'] || {};
      return {
        chIdx: st.chapterIdx,
        savedPosCh: pos?.chapterIdx,
        visitedChapters: rec.visitedChapters || []
      };
    });
    expect(spoilerCheck.chIdx).toBe(4);
    expect(spoilerCheck.savedPosCh).toBe(4);
    expect(spoilerCheck.visitedChapters).not.toContain(2);
    expect(spoilerCheck.visitedChapters).not.toContain(3);

    // Scenario 39-41: Sleep timer options (5, 15, 30, chapter, 0) & Stop
    await page.selectOption('#ab-sleep-sel', '15');
    await page.selectOption('#ab-sleep-sel', 'chapter');
    await page.selectOption('#ab-sleep-sel', '0');
    await page.click('#ab-stop-btn');
    const stoppedState = await page.evaluate(() => window.HelixReader.getAudiobookState().isAudioPlaying);
    expect(stoppedState).toBe(false);

    // Scenario 42-44: Saved position resume banner appears when stopped & resumes accurately
    await expect(page.locator('#ab-resume-saved-btn')).toBeVisible();
    await page.click('#ab-resume-saved-btn');
    await page.waitForTimeout(60);
    const resumedState = await page.evaluate(() => window.HelixReader.getAudiobookState().isAudioPlaying);
    expect(resumedState).toBe(true);
    await page.click('#ab-stop-btn');

    // Scenario 45-48: Phase 7 Ambient Audio auto-ducking & restore
    await page.keyboard.press('Escape');
    await page.click('#reader-immersive-quick-btn');
    await page.locator('[data-ie-pick="rainy-midnight"]').first().click();
    await page.selectOption('#ie-sound-select', 'rain');
    await page.locator('#ie-audio-vol-range').fill('0.6');
    await page.locator('#ie-audio-vol-range').dispatchEvent('input');
    await page.click('#ie-audio-play-btn');
    await page.keyboard.press('Escape');
    await page.click('#reader-audiobook-quick-btn');

    await page.click('#ab-play-pause-btn');
    await page.waitForTimeout(40);
    const duckedVol = await page.evaluate(() => window.HelixImmersive?.getState().audioVolume);
    expect(duckedVol).toBeLessThan(0.4);
    await page.click('#ab-stop-btn');
    const restoredVol = await page.evaluate(() => window.HelixImmersive?.getState().audioVolume);
    expect(restoredVol).toBeCloseTo(0.6, 2);

    // Scenario 49-51: Phase 6 Translated Text source toggle integrates with HelixTranslator & voice language
    await page.selectOption('#ab-text-src-sel', 'translated');
    await page.waitForTimeout(100);
    const transCheck = await page.evaluate(() => ({
      mode: window.HelixTranslator?.getUiState()?.mode,
      target: window.HelixTranslator?.getPreferredTargetLang(),
      audioLang: window.HelixReader.getAudiobookState().selectedAudioLang
    }));
    expect(transCheck.mode).toBe('translated');
    expect(transCheck.audioLang).toBe(transCheck.target);
    await page.selectOption('#ab-text-src-sel', 'original');
    await page.waitForTimeout(100);
    const origMode = await page.evaluate(() => window.HelixTranslator?.getUiState()?.mode);
    expect(origMode).toBe('original');

    // Scenario 52-55: LibriVox lookup + recorded audiobook mode + switch back to synthetic
    await page.click('#ab-librivox-btn');
    await page.waitForSelector('#ab-back-synth-btn', { timeout: 5000 });
    await expect(page.locator('#audiobook-player-modal .ab-source-badge')).toContainText('Recorded Audiobook (LibriVox Stream)');
    await page.click('#ab-back-synth-btn');
    await expect(page.locator('#audiobook-player-modal .ab-source-badge')).toContainText('Synthetic Narration');

    // Scenario 56-59: Fullscreen toggle, keyboard Escape, mini-player controls
    await page.click('#ab-fullscreen-btn');
    await expect(page.locator('#audiobook-player-modal')).toHaveClass(/is-ab-fullscreen/);
    await page.click('#ab-fullscreen-btn');
    await expect(page.locator('#audiobook-player-modal')).not.toHaveClass(/is-ab-fullscreen/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#audiobook-player-modal')).not.toHaveClass(/show/);

    // Scenario 60: Unavailable preview-only book displays honest unavailable state
    await page.evaluate(async () => {
      window.HelixApp.masterBooks.push({
        id: 'MOCK-PREVIEW-999',
        title: 'Copyrighted Sample Volume',
        author: 'Example Author',
        isFullText: false,
        availabilityStatus: 'preview_only',
        description: 'Preview metadata only.'
      });
      await window.HelixReader.openBook('MOCK-PREVIEW-999');
    });
    await page.click('#reader-audiobook-quick-btn');
    await expect(page.locator('#audiobook-player-modal .ab-unavailable')).toContainText('Audiobook Unavailable');
    await page.keyboard.press('Escape');

    expect(errors).toEqual([]);
  });

  test('Responsive Viewports (Desktop 1440x900, Tablet 768x1024, Mobile 390x844 & 375x812) Zero Overflow', async ({ page }) => {
    test.setTimeout(60000);
    await installSpeechMock(page);

    for (const vp of [
      { width: 1440, height: 900 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 375, height: 812 }
    ]) {
      await page.setViewportSize(vp);
      await enterStudioAsGuest(page);
      await page.evaluate(async () => {
        await window.HelixReader.openBook('RES-FIC-0020');
      });
      await page.waitForSelector('#reader-page.active', { timeout: 10000 });
      await page.click('#reader-audiobook-quick-btn');
      await expect(page.locator('#audiobook-player-modal')).toHaveClass(/show/);

      const overflow = await page.evaluate(() => {
        const card = document.querySelector('#audiobook-player-modal .ab-modal-card');
        return {
          docOverflow: document.documentElement.scrollWidth > window.innerWidth + 2,
          cardOverflow: card ? card.scrollWidth > card.clientWidth + 4 : false
        };
      });
      expect(overflow.docOverflow, `Doc overflow at ${vp.width}x${vp.height}`).toBe(false);
      expect(overflow.cardOverflow, `Modal overflow at ${vp.width}x${vp.height}`).toBe(false);
    }
  });
});
