/**
 * Helix Reader — Phase 7: Cinematic Immersive Reading Environments
 * Optional, lazy-loaded, spoiler-free visual & Web Audio atmosphere engine
 * with 15 bespoke WebP environments, lightweight parallax & particle effects,
 * tab-visibility pause, low-performance & reduced-motion modes, genre/accessed-text
 * recommendations, and synthesized offline-capable ambient soundscapes.
 */
(function (global) {
  'use strict';

  const ENVIRONMENTS = [
    {
      id: 'dark-academia',
      name: 'Dark Academia Library',
      category: 'Cozy & Academic',
      tagline: 'Mahogany shelves, amber desk lamps, and drifting dust motes.',
      imagePath: './src/assets/images/environments/dark-academia.webp',
      particleType: 'dust',
      dayNight: 'night',
      defaultAudio: 'library',
      recommendedGenres: ['philosophy', 'classic', 'literature', 'mystery', 'education', 'psychology'],
      recommendedKeywords: ['library', 'university', 'scholar', 'study', 'oxford', 'cambridge', 'book', 'books']
    },
    {
      id: 'rainy-midnight',
      name: 'Rainy Midnight Study',
      category: 'Cozy & Academic',
      tagline: 'Rain-streaked arched windows, moonlight, and quiet candlelight.',
      imagePath: './src/assets/images/environments/rainy-midnight.webp',
      particleType: 'rain',
      dayNight: 'night',
      defaultAudio: 'rain',
      recommendedGenres: ['mystery', 'drama', 'fiction', 'poetry'],
      recommendedKeywords: ['rain', 'midnight', 'night', 'storm', 'window', 'candle', 'letter']
    },
    {
      id: 'enchanted-forest',
      name: 'Enchanted Fantasy Forest',
      category: 'Fantasy & Nature',
      tagline: 'Ancient mossy canopy, emerald mist, and golden fireflies.',
      imagePath: './src/assets/images/environments/enchanted-forest.webp',
      particleType: 'fireflies',
      dayNight: 'twilight',
      defaultAudio: 'forest',
      recommendedGenres: ['fantasy', 'children', 'mythology', 'adventure'],
      recommendedKeywords: ['forest', 'woods', 'magic', 'enchanted', 'fairy', 'elf', 'trees', 'emerald']
    },
    {
      id: 'medieval-castle',
      name: 'Medieval Castle',
      category: 'Historical & Mystery',
      tagline: 'Stone arches, iron torchlight, and mist-shrouded ramparts.',
      imagePath: './src/assets/images/environments/medieval-castle.webp',
      particleType: 'embers',
      dayNight: 'night',
      defaultAudio: 'fireplace',
      recommendedGenres: ['history', 'epic', 'drama', 'adventure'],
      recommendedKeywords: ['castle', 'king', 'queen', 'knight', 'sword', 'throne', 'fortress', 'tower']
    },
    {
      id: 'cyberpunk-city',
      name: 'Futuristic Cyberpunk City',
      category: 'Sci-Fi & Cosmic',
      tagline: 'Neon-lit rain skyline in deep teal and warm amber glow.',
      imagePath: './src/assets/images/environments/cyberpunk-city.webp',
      particleType: 'neon-rain',
      dayNight: 'night',
      defaultAudio: 'rain',
      recommendedGenres: ['science fiction', 'sci-fi', 'technology', 'computer'],
      recommendedKeywords: ['future', 'machine', 'cyber', 'neon', 'city', 'android', 'artificial', 'steel']
    },
    {
      id: 'space-observatory',
      name: 'Outer Space Observatory',
      category: 'Sci-Fi & Cosmic',
      tagline: 'Domed glass ceiling opening onto deep nebulae and starfields.',
      imagePath: './src/assets/images/environments/space-observatory.webp',
      particleType: 'stars',
      dayNight: 'night',
      defaultAudio: 'space',
      recommendedGenres: ['science', 'physics', 'astronomy', 'science fiction'],
      recommendedKeywords: ['space', 'stars', 'planet', 'mars', 'universe', 'cosmos', 'telescope', 'relativity']
    },
    {
      id: 'snowy-cabin',
      name: 'Snowy Mountain Cabin',
      category: 'Cozy & Academic',
      tagline: 'Crackling stone hearth overlooking snowfall and alpine peaks.',
      imagePath: './src/assets/images/environments/snowy-cabin.webp',
      particleType: 'snow',
      dayNight: 'night',
      defaultAudio: 'fireplace',
      recommendedGenres: ['adventure', 'fiction', 'biography'],
      recommendedKeywords: ['snow', 'winter', 'mountain', 'ice', 'arctic', 'cold', 'cabin', 'frost']
    },
    {
      id: 'victorian-london',
      name: 'Victorian London',
      category: 'Historical & Mystery',
      tagline: 'Gaslit cobblestones, evening Thames fog, and gothic spires.',
      imagePath: './src/assets/images/environments/victorian-london.webp',
      particleType: 'fog',
      dayNight: 'night',
      defaultAudio: 'rain',
      recommendedGenres: ['mystery', 'romance', 'fiction', 'classic'],
      recommendedKeywords: ['london', 'street', 'carriage', 'detective', 'fog', 'thames', 'inspector', 'victorian']
    },
    {
      id: 'ancient-egypt',
      name: 'Ancient Egyptian Architecture',
      category: 'Historical & Mystery',
      tagline: 'Sandstone temple colonnade overlooking the Nile at sunset.',
      imagePath: './src/assets/images/environments/ancient-egypt.webp',
      particleType: 'sand',
      dayNight: 'day',
      defaultAudio: 'wind',
      recommendedGenres: ['history', 'archaeology', 'philosophy', 'mythology'],
      recommendedKeywords: ['egypt', 'nile', 'pyramid', 'pharaoh', 'temple', 'desert', 'ancient', 'sand']
    },
    {
      id: 'zen-garden',
      name: 'Japanese Zen Garden',
      category: 'Fantasy & Nature',
      tagline: 'Raked white gravel, crimson maple leaves, and morning mist.',
      imagePath: './src/assets/images/environments/zen-garden.webp',
      particleType: 'petals',
      dayNight: 'day',
      defaultAudio: 'forest',
      recommendedGenres: ['philosophy', 'poetry', 'world', 'eastern'],
      recommendedKeywords: ['zen', 'garden', 'temple', 'kyoto', 'meditation', 'tranquil', 'blossom', 'genji']
    },
    {
      id: 'tropical-island',
      name: 'Tropical Island',
      category: 'Fantasy & Nature',
      tagline: 'Swaying palms, turquoise lagoon, and golden-hour sea mist.',
      imagePath: './src/assets/images/environments/tropical-island.webp',
      particleType: 'sunbeams',
      dayNight: 'day',
      defaultAudio: 'ocean',
      recommendedGenres: ['adventure', 'travel', 'fiction'],
      recommendedKeywords: ['island', 'palm', 'lagoon', 'shore', 'shipwreck', 'treasure', 'sail', 'beach']
    },
    {
      id: 'ocean-underwater',
      name: 'Ocean & Underwater Abyss',
      category: 'Fantasy & Nature',
      tagline: 'Sunlit sapphire currents and calm bioluminescent depths.',
      imagePath: './src/assets/images/environments/ocean-underwater.webp',
      particleType: 'bubbles',
      dayNight: 'twilight',
      defaultAudio: 'ocean',
      recommendedGenres: ['adventure', 'science', 'nature'],
      recommendedKeywords: ['ocean', 'sea', 'whale', 'ship', 'captain', 'nautilus', 'deep', 'water', 'voyage']
    },
    {
      id: 'gothic-mansion',
      name: 'Gothic Mansion',
      category: 'Historical & Mystery',
      tagline: 'Candelabra parlor, arched windows, and distant storm clouds.',
      imagePath: './src/assets/images/environments/gothic-mansion.webp',
      particleType: 'lightning',
      dayNight: 'night',
      defaultAudio: 'thunderstorm',
      recommendedGenres: ['horror', 'gothic', 'mystery'],
      recommendedKeywords: ['gothic', 'mansion', 'ghost', 'vampire', 'dracula', 'frankenstein', 'shadow', 'manor']
    },
    {
      id: 'classical-library',
      name: 'Classical Grand Library',
      category: 'Cozy & Academic',
      tagline: 'Sunlit marble rotunda, oak galleries, and golden sunbeams.',
      imagePath: './src/assets/images/environments/classical-library.webp',
      particleType: 'sunbeams',
      dayNight: 'day',
      defaultAudio: 'library',
      recommendedGenres: ['history', 'philosophy', 'economics', 'politics', 'law'],
      recommendedKeywords: ['republic', 'rome', 'athens', 'senate', 'ethics', 'treatise', 'academy']
    },
    {
      id: 'peaceful-countryside',
      name: 'Peaceful Countryside',
      category: 'Fantasy & Nature',
      tagline: 'Emerald hills, stone cottage, and golden wildflower meadows.',
      imagePath: './src/assets/images/environments/peaceful-countryside.webp',
      particleType: 'sunbeams',
      dayNight: 'day',
      defaultAudio: 'forest',
      recommendedGenres: ['romance', 'pastoral', 'fiction', 'children'],
      recommendedKeywords: ['countryside', 'meadow', 'cottage', 'hill', 'village', 'estate', 'park', 'pemberley']
    }
  ];

  const AMBIENT_SOUNDS = [
    { id: 'none', label: 'Silent (Off)', icon: '🔇' },
    { id: 'rain', label: 'Rainfall', icon: '🌧️' },
    { id: 'fireplace', label: 'Fireplace Crackling', icon: '🔥' },
    { id: 'forest', label: 'Forest Ambience', icon: '🌲' },
    { id: 'ocean', label: 'Ocean Waves', icon: '🌊' },
    { id: 'thunderstorm', label: 'Thunderstorm', icon: '⛈️' },
    { id: 'wind', label: 'Wind', icon: '💨' },
    { id: 'library', label: 'Quiet Library Ambience', icon: '🏛️' },
    { id: 'space', label: 'Space Ambience', icon: '🌌' }
  ];

  const ENV_MAP = new Map(ENVIRONMENTS.map((e) => [e.id, e]));
  const PREFS_KEY = 'helix_v3_immersive_prefs';

  const uiState = {
    enabled: false, // Disabled by default per strict preservation requirements
    envId: 'dark-academia',
    intensity: 0.72,
    blurPx: 2,
    atmosphere: 'auto', // 'auto' | 'day' | 'night'
    particlesEnabled: true,
    parallaxEnabled: true,
    lowPerfMode: false,
    focusDim: false,
    audioId: 'none',
    audioVolume: 0.35,
    audioMuted: false,
    audioPlaying: false,
    reducedMotion: false,
    activeCategory: 'ALL'
  };

  let particleRafId = null;
  let particles = [];
  let parallaxBound = false;
  let visibilityBound = false;
  let activeAudioEngine = null;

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
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (typeof parsed.envId === 'string' && ENV_MAP.has(parsed.envId)) uiState.envId = parsed.envId;
          if (Number.isFinite(parsed.intensity)) uiState.intensity = Math.max(0.2, Math.min(1, parsed.intensity));
          if (Number.isFinite(parsed.blurPx)) uiState.blurPx = Math.max(0, Math.min(16, parsed.blurPx));
          if (['auto', 'day', 'night'].includes(parsed.atmosphere)) uiState.atmosphere = parsed.atmosphere;
          if (typeof parsed.particlesEnabled === 'boolean') uiState.particlesEnabled = parsed.particlesEnabled;
          if (typeof parsed.parallaxEnabled === 'boolean') uiState.parallaxEnabled = parsed.parallaxEnabled;
          if (typeof parsed.lowPerfMode === 'boolean') uiState.lowPerfMode = parsed.lowPerfMode;
          if (typeof parsed.audioVolume === 'number') uiState.audioVolume = Math.max(0, Math.min(1, parsed.audioVolume));
        }
      }
    } catch (_) {}
  }

  function savePrefs() {
    try {
      global.HelixStorage?.safeStore?.setItem(PREFS_KEY, JSON.stringify({
        envId: uiState.envId,
        intensity: uiState.intensity,
        blurPx: uiState.blurPx,
        atmosphere: uiState.atmosphere,
        particlesEnabled: uiState.particlesEnabled,
        parallaxEnabled: uiState.parallaxEnabled,
        lowPerfMode: uiState.lowPerfMode,
        audioVolume: uiState.audioVolume
      }));
    } catch (_) {}
  }

  function checkReducedMotion() {
    try {
      if (document.documentElement.classList.contains('reduced-motion')) return true;
      return Boolean(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (_) {
      return false;
    }
  }

  function recommendEnvironments(ctx) {
    const book = (ctx && ctx.book) || {};
    const genreLow = String(book.genre || book.topic || '').toLowerCase();
    // Only inspect verified accessed paragraphs (spoiler-safe!)
    const chapters = Array.isArray(ctx && ctx.chapters) ? ctx.chapters : [];
    const accessedText = chapters
      .flatMap((c) => Array.isArray(c.accessedItems) ? c.accessedItems.map((it) => it.text || '') : [])
      .slice(0, 25)
      .join(' ')
      .toLowerCase();
    const corpus = `${genreLow} ${String(book.title || '').toLowerCase()} ${String(book.description || '').toLowerCase()} ${accessedText}`;

    const scored = ENVIRONMENTS.map((env) => {
      let score = 0;
      const reasons = [];
      for (const g of env.recommendedGenres) {
        if (genreLow.includes(g)) {
          score += 4;
          reasons.push(`genre match (${g})`);
        }
      }
      for (const kw of env.recommendedKeywords) {
        if (corpus.includes(kw)) {
          score += 1.5;
          if (reasons.length < 2) reasons.push(`setting cue ("${kw}")`);
        }
      }
      return { env, score, reason: reasons.slice(0, 2).join(' · ') || 'Curated literary atmosphere' };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 3);
  }

  // Synthesized Web Audio Ambient Engine (100% offline, user-gesture gated)
  function createAudioEngine() {
    const AudioCtx = global.AudioContext || global.webkitAudioContext;
    if (!AudioCtx) return null;
    let ctx = null;
    let masterGain = null;
    let activeNodes = [];
    let intervalIds = [];

    function stopCurrent(fadeSec = 0.35) {
      intervalIds.forEach((id) => clearInterval(id));
      intervalIds = [];
      if (ctx && masterGain) {
        try {
          const now = ctx.currentTime;
          masterGain.gain.cancelScheduledValues(now);
          masterGain.gain.setValueAtTime(masterGain.gain.value, now);
          masterGain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
        } catch (_) {}
      }
      const toStop = activeNodes.slice();
      activeNodes = [];
      setTimeout(() => {
        toStop.forEach((n) => {
          try { if (typeof n.stop === 'function') n.stop(); } catch (_) {}
          try { if (typeof n.disconnect === 'function') n.disconnect(); } catch (_) {}
        });
      }, Math.round(fadeSec * 1000) + 60);
    }

    function createNoiseBuffer(audioCtx, seconds = 3) {
      const len = audioCtx.sampleRate * seconds;
      const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const data = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.96300 * b1 + white * 0.2965164;
        b2 = 0.57000 * b2 + white * 1.0526913;
        data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.14;
      }
      return buf;
    }

    function play(soundId, volume, muted) {
      if (!soundId || soundId === 'none') {
        stopCurrent(0.3);
        return false;
      }
      if (!ctx) ctx = new AudioCtx();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      stopCurrent(0.25);

      masterGain = ctx.createGain();
      const targetGain = muted ? 0.0001 : Math.max(0.001, Math.min(1, volume) * 0.55);
      masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      masterGain.gain.linearRampToValueAtTime(targetGain, ctx.currentTime + 0.5);
      masterGain.connect(ctx.destination);
      activeNodes.push(masterGain);

      if (soundId === 'space') {
        [110, 164.81, 220].forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = idx === 1 ? 'triangle' : 'sine';
          osc.frequency.value = freq;
          g.gain.value = idx === 0 ? 0.14 : 0.06;
          osc.connect(g);
          g.connect(masterGain);
          osc.start();
          activeNodes.push(osc, g);
        });
        return true;
      }

      const src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, 3);
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      if (soundId === 'rain' || soundId === 'thunderstorm') {
        filter.type = 'bandpass';
        filter.frequency.value = 1150;
        filter.Q.value = 0.6;
      } else if (soundId === 'fireplace') {
        filter.type = 'lowpass';
        filter.frequency.value = 420;
      } else if (soundId === 'ocean') {
        filter.type = 'lowpass';
        filter.frequency.value = 650;
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.frequency.value = 0.14;
        lfoGain.gain.value = 320;
        lfo.connect(lfoGain);
        lfoGain.connect(filter.frequency);
        lfo.start();
        activeNodes.push(lfo, lfoGain);
      } else if (soundId === 'wind') {
        filter.type = 'bandpass';
        filter.frequency.value = 520;
        filter.Q.value = 2.4;
      } else if (soundId === 'forest') {
        filter.type = 'bandpass';
        filter.frequency.value = 900;
        filter.Q.value = 0.9;
      } else {
        // library
        filter.type = 'lowpass';
        filter.frequency.value = 320;
      }

      src.connect(filter);
      filter.connect(masterGain);
      src.start();
      activeNodes.push(src, filter);

      if (soundId === 'fireplace') {
        const id = setInterval(() => {
          if (!ctx || ctx.state !== 'running') return;
          const pop = ctx.createOscillator();
          const pg = ctx.createGain();
          pop.type = 'triangle';
          pop.frequency.setValueAtTime(160 + Math.random() * 480, ctx.currentTime);
          pg.gain.setValueAtTime(0.08, ctx.currentTime);
          pg.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
          pop.connect(pg);
          pg.connect(masterGain);
          pop.start();
          pop.stop(ctx.currentTime + 0.06);
        }, 650);
        intervalIds.push(id);
      }

      return true;
    }

    function setVolume(volume, muted) {
      if (!ctx || !masterGain) return;
      try {
        const val = muted ? 0.0001 : Math.max(0.001, Math.min(1, volume) * 0.55);
        masterGain.gain.linearRampToValueAtTime(val, ctx.currentTime + 0.12);
      } catch (_) {}
    }

    return { play, stop: () => stopCurrent(0.3), setVolume };
  }

  function ensureAudioEngine() {
    if (!activeAudioEngine) activeAudioEngine = createAudioEngine();
    return activeAudioEngine;
  }

  function stopParticles() {
    if (particleRafId) {
      cancelAnimationFrame(particleRafId);
      particleRafId = null;
    }
    const canvas = document.getElementById('ie-particle-canvas');
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  function startParticles(particleType) {
    stopParticles();
    if (!uiState.enabled || !uiState.particlesEnabled || uiState.lowPerfMode || uiState.reducedMotion || document.hidden) {
      return;
    }
    const canvas = document.getElementById('ie-particle-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      canvas.width = global.innerWidth || 1280;
      canvas.height = global.innerHeight || 800;
    };
    resize();

    const count = particleType === 'rain' || particleType === 'neon-rain' ? 42 : 28;
    particles = Array.from({ length: count }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      r: particleType === 'stars' || particleType === 'dust' ? 1 + Math.random() * 1.8 : 1.5 + Math.random() * 2.5,
      vx: particleType === 'rain' ? -0.5 : (particleType === 'wind' || particleType === 'petals' ? 0.6 + Math.random() * 0.8 : (Math.random() - 0.5) * 0.4),
      vy: particleType === 'rain' || particleType === 'neon-rain' ? 5.5 + Math.random() * 4 : (particleType === 'snow' || particleType === 'petals' ? 0.7 + Math.random() * 0.9 : (particleType === 'bubbles' ? -(0.4 + Math.random() * 0.6) : (Math.random() - 0.5) * 0.3)),
      alpha: 0.25 + Math.random() * 0.55
    }));

    const draw = () => {
      if (!uiState.enabled || !uiState.particlesEnabled || uiState.lowPerfMode || uiState.reducedMotion || document.hidden) {
        stopParticles();
        return;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.y > canvas.height + 10) p.y = -10;
        if (p.y < -10) p.y = canvas.height + 10;
        if (p.x > canvas.width + 10) p.x = -10;
        if (p.x < -10) p.x = canvas.width + 10;

        ctx.save();
        ctx.globalAlpha = p.alpha * uiState.intensity;
        if (particleType === 'rain' || particleType === 'neon-rain') {
          ctx.strokeStyle = particleType === 'neon-rain' ? '#38bdf8' : 'rgba(220, 238, 255, 0.75)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x + p.vx * 2, p.y + 12);
          ctx.stroke();
        } else {
          ctx.fillStyle = particleType === 'fireflies' || particleType === 'embers' || particleType === 'sunbeams'
            ? '#f5c469'
            : (particleType === 'petals' ? '#fda4af' : '#e6f4ec');
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      particleRafId = requestAnimationFrame(draw);
    };

    particleRafId = requestAnimationFrame(draw);
  }

  function applyBackdrop() {
    uiState.reducedMotion = checkReducedMotion();
    const readerPage = document.getElementById('reader-page');
    const backdrop = document.getElementById('reader-immersive-backdrop');
    const imgEl = document.getElementById('ie-bg-image');
    const scrimEl = document.getElementById('ie-bg-scrim');
    if (!readerPage || !backdrop || !imgEl || !scrimEl) return;

    if (!uiState.enabled) {
      readerPage.classList.remove('is-immersive-active', 'is-immersive-focus');
      backdrop.style.display = 'none';
      imgEl.style.backgroundImage = '';
      stopParticles();
      return;
    }

    const env = ENV_MAP.get(uiState.envId) || ENVIRONMENTS[0];
    readerPage.classList.add('is-immersive-active');
    readerPage.classList.toggle('is-immersive-focus', Boolean(uiState.focusDim));
    backdrop.style.display = 'block';

    // Lazy-load high-res WebP image cleanly with graceful fallback on error
    const imgLoader = new Image();
    imgLoader.onload = () => {
      if (uiState.enabled && uiState.envId === env.id) {
        imgEl.style.backgroundImage = `url('${env.imagePath}')`;
      }
    };
    imgLoader.onerror = () => {
      imgEl.style.backgroundImage = '';
    };
    imgLoader.src = env.imagePath;
    imgEl.style.backgroundImage = `url('${env.imagePath}')`;
    imgEl.style.opacity = String(uiState.intensity);
    imgEl.style.filter = `blur(${uiState.blurPx}px) ${uiState.atmosphere === 'night' ? 'brightness(0.68)' : (uiState.atmosphere === 'day' ? 'brightness(1.06)' : '')}`;

    scrimEl.dataset.atmosphere = uiState.atmosphere === 'auto' ? env.dayNight : uiState.atmosphere;

    if (!parallaxBound) {
      parallaxBound = true;
      global.addEventListener('pointermove', (e) => {
        if (!uiState.enabled || !uiState.parallaxEnabled || uiState.lowPerfMode || uiState.reducedMotion) return;
        const bg = document.getElementById('ie-bg-image');
        if (!bg) return;
        const dx = ((e.clientX / Math.max(1, global.innerWidth)) - 0.5) * -14;
        const dy = ((e.clientY / Math.max(1, global.innerHeight)) - 0.5) * -10;
        bg.style.transform = `scale(1.05) translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
      }, { passive: true });
    }

    if (!visibilityBound) {
      visibilityBound = true;
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          stopParticles();
        } else if (uiState.enabled) {
          const curEnv = ENV_MAP.get(uiState.envId) || ENVIRONMENTS[0];
          startParticles(curEnv.particleType);
        }
      });
    }

    startParticles(env.particleType);
  }

  function selectEnvironment(envId, enableNow = true) {
    if (!ENV_MAP.has(envId)) return;
    uiState.envId = envId;
    if (enableNow) uiState.enabled = true;
    savePrefs();
    applyBackdrop();
  }

  function toggleImmersive(forceVal) {
    uiState.enabled = typeof forceVal === 'boolean' ? forceVal : !uiState.enabled;
    applyBackdrop();
    return uiState.enabled;
  }

  function toggleAudio(soundId) {
    const target = soundId || uiState.audioId || 'rain';
    const engine = ensureAudioEngine();
    if (!engine) return false;
    if (soundId === 'none' || (uiState.audioPlaying && uiState.audioId === target && !soundId)) {
      engine.stop();
      uiState.audioPlaying = false;
      if (soundId === 'none') uiState.audioId = 'none';
      return false;
    }
    uiState.audioId = target;
    uiState.audioPlaying = engine.play(target, uiState.audioVolume, uiState.audioMuted);
    return uiState.audioPlaying;
  }

  function renderGalleryModal(ctx) {
    const modal = document.getElementById('immersive-env-modal');
    const body = document.getElementById('immersive-env-modal-body');
    if (!modal || !body) return;

    const h = H();
    const liveCtx = ctx || (global.HelixReader && typeof global.HelixReader.getRecapContext === 'function' ? global.HelixReader.getRecapContext() : {});
    const recs = recommendEnvironments(liveCtx);
    const categories = ['ALL', ...Array.from(new Set(ENVIRONMENTS.map((e) => e.category)))];
    const filtered = uiState.activeCategory === 'ALL'
      ? ENVIRONMENTS
      : ENVIRONMENTS.filter((e) => e.category === uiState.activeCategory);

    body.innerHTML = `
      <div class="ie-workspace" id="ie-workspace">
        <div class="ie-top-controls">
          <div class="ie-toggle-group">
            <label class="ie-switch">
              <input type="checkbox" id="ie-enable-chk" ${uiState.enabled ? 'checked' : ''} />
              <span><strong>Immersive Mode</strong> (${uiState.enabled ? 'Active' : 'Off by Default'})</span>
            </label>
            <button type="button" class="btn-secondary btn-sm" id="ie-focus-dim-btn" aria-pressed="${uiState.focusDim ? 'true' : 'false'}">
              ${uiState.focusDim ? 'Focus Dim: ON' : 'Focus Dim: OFF'}
            </button>
            <button type="button" class="btn-secondary btn-sm" id="ie-fullscreen-btn" onclick="HelixReader.toggleFullscreen()">
              ⛶ Fullscreen Reader
            </button>
          </div>

          <div class="ie-sliders-row">
            <label>Intensity <input type="range" id="ie-intensity-range" min="0.2" max="1" step="0.05" value="${uiState.intensity}" /></label>
            <label>Blur <input type="range" id="ie-blur-range" min="0" max="16" step="1" value="${uiState.blurPx}" /></label>
            <select id="ie-atmo-select" class="ie-select" aria-label="Day or night atmosphere">
              <option value="auto" ${uiState.atmosphere === 'auto' ? 'selected' : ''}>Atmosphere: Auto</option>
              <option value="day" ${uiState.atmosphere === 'day' ? 'selected' : ''}>Atmosphere: Day</option>
              <option value="night" ${uiState.atmosphere === 'night' ? 'selected' : ''}>Atmosphere: Night</option>
            </select>
            <label class="ie-mini-chk"><input type="checkbox" id="ie-particles-chk" ${uiState.particlesEnabled ? 'checked' : ''} /> Particles</label>
            <label class="ie-mini-chk"><input type="checkbox" id="ie-parallax-chk" ${uiState.parallaxEnabled ? 'checked' : ''} /> Parallax</label>
            <label class="ie-mini-chk"><input type="checkbox" id="ie-lowperf-chk" ${uiState.lowPerfMode ? 'checked' : ''} /> Low-Perf Mode</label>
          </div>
        </div>

        <div class="ie-audio-bar">
          <div class="ie-audio-left">
            <strong>Ambient Sound (Optional · Click to Play)</strong>
            <select id="ie-sound-select" class="ie-select" aria-label="Ambient soundscape">
              ${AMBIENT_SOUNDS.map((s) => `<option value="${s.id}" ${uiState.audioId === s.id ? 'selected' : ''}>${s.icon} ${h.escapeHtml(s.label)}</option>`).join('')}
            </select>
            <button type="button" class="btn-primary btn-sm" id="ie-audio-play-btn">${uiState.audioPlaying ? '⏸ Pause Audio' : '▶ Play Audio'}</button>
            <button type="button" class="btn-secondary btn-sm" id="ie-audio-mute-btn">${uiState.audioMuted ? '🔇 Unmute' : '🔊 Mute'}</button>
          </div>
          <label class="ie-vol-label">Volume <input type="range" id="ie-audio-vol-range" min="0" max="1" step="0.05" value="${uiState.audioVolume}" /></label>
        </div>

        <div class="ie-rec-strip">
          <div class="ie-section-label">CONTEXTUAL RECOMMENDATIONS (BASED ON GENRE &amp; ACCESSED CHAPTERS ONLY)</div>
          <div class="ie-rec-grid">
            ${recs.map((r) => `
              <button type="button" class="ie-rec-chip ${uiState.envId === r.env.id && uiState.enabled ? 'active' : ''}" data-ie-pick="${r.env.id}">
                <img src="${h.escapeHtml(r.env.imagePath)}" alt="${h.escapeHtml(r.env.name)}" loading="lazy" />
                <div>
                  <strong>${h.escapeHtml(r.env.name)}</strong>
                  <span>${h.escapeHtml(r.reason)}</span>
                </div>
              </button>
            `).join('')}
          </div>
        </div>

        <div class="ie-cat-tabs">
          ${categories.map((cat) => `<button type="button" class="ie-cat-btn ${uiState.activeCategory === cat ? 'active' : ''}" data-ie-cat="${h.escapeHtml(cat)}">${h.escapeHtml(cat)}</button>`).join('')}
        </div>

        <div class="ie-gallery-grid" id="ie-gallery-grid">
          ${filtered.map((env) => `
            <button type="button" class="ie-env-card ${uiState.envId === env.id && uiState.enabled ? 'is-selected' : ''}" data-ie-pick="${env.id}" aria-pressed="${uiState.envId === env.id && uiState.enabled ? 'true' : 'false'}">
              <div class="ie-card-thumb" style="background-image:url('${h.escapeHtml(env.imagePath)}')">
                <span class="ie-card-badge">${h.escapeHtml(env.dayNight.toUpperCase())} · ${h.escapeHtml(env.particleType)}</span>
              </div>
              <div class="ie-card-body">
                <strong>${h.escapeHtml(env.name)}</strong>
                <span>${h.escapeHtml(env.tagline)}</span>
              </div>
            </button>
          `).join('')}
        </div>
      </div>
    `;

    wireModalControls(liveCtx);
  }

  function wireModalControls(ctx) {
    const enableChk = document.getElementById('ie-enable-chk');
    if (enableChk) {
      enableChk.addEventListener('change', () => {
        toggleImmersive(enableChk.checked);
        renderGalleryModal(ctx);
      });
    }

    const focusBtn = document.getElementById('ie-focus-dim-btn');
    if (focusBtn) {
      focusBtn.addEventListener('click', () => {
        uiState.focusDim = !uiState.focusDim;
        applyBackdrop();
        renderGalleryModal(ctx);
      });
    }

    const intRange = document.getElementById('ie-intensity-range');
    if (intRange) {
      intRange.addEventListener('input', () => {
        uiState.intensity = Number(intRange.value);
        savePrefs();
        applyBackdrop();
      });
    }

    const blurRange = document.getElementById('ie-blur-range');
    if (blurRange) {
      blurRange.addEventListener('input', () => {
        uiState.blurPx = Number(blurRange.value);
        savePrefs();
        applyBackdrop();
      });
    }

    const atmoSel = document.getElementById('ie-atmo-select');
    if (atmoSel) {
      atmoSel.addEventListener('change', () => {
        uiState.atmosphere = atmoSel.value;
        savePrefs();
        applyBackdrop();
      });
    }

    const partChk = document.getElementById('ie-particles-chk');
    if (partChk) {
      partChk.addEventListener('change', () => {
        uiState.particlesEnabled = partChk.checked;
        savePrefs();
        applyBackdrop();
      });
    }

    const paraChk = document.getElementById('ie-parallax-chk');
    if (paraChk) {
      paraChk.addEventListener('change', () => {
        uiState.parallaxEnabled = paraChk.checked;
        savePrefs();
        applyBackdrop();
      });
    }

    const lowChk = document.getElementById('ie-lowperf-chk');
    if (lowChk) {
      lowChk.addEventListener('change', () => {
        uiState.lowPerfMode = lowChk.checked;
        savePrefs();
        applyBackdrop();
      });
    }

    const soundSel = document.getElementById('ie-sound-select');
    if (soundSel) {
      soundSel.addEventListener('change', () => {
        uiState.audioId = soundSel.value;
        if (uiState.audioId === 'none') {
          if (activeAudioEngine) activeAudioEngine.stop();
          uiState.audioPlaying = false;
        } else if (uiState.audioPlaying) {
          toggleAudio(uiState.audioId);
        }
        renderGalleryModal(ctx);
      });
    }

    const playBtn = document.getElementById('ie-audio-play-btn');
    if (playBtn) {
      playBtn.addEventListener('click', () => {
        const chosen = uiState.audioId === 'none' ? (ENV_MAP.get(uiState.envId)?.defaultAudio || 'rain') : uiState.audioId;
        if (uiState.audioPlaying) {
          if (activeAudioEngine) activeAudioEngine.stop();
          uiState.audioPlaying = false;
        } else {
          toggleAudio(chosen);
        }
        renderGalleryModal(ctx);
      });
    }

    const muteBtn = document.getElementById('ie-audio-mute-btn');
    if (muteBtn) {
      muteBtn.addEventListener('click', () => {
        uiState.audioMuted = !uiState.audioMuted;
        if (activeAudioEngine) activeAudioEngine.setVolume(uiState.audioVolume, uiState.audioMuted);
        renderGalleryModal(ctx);
      });
    }

    const volRange = document.getElementById('ie-audio-vol-range');
    if (volRange) {
      volRange.addEventListener('input', () => {
        uiState.audioVolume = Number(volRange.value);
        savePrefs();
        if (activeAudioEngine) activeAudioEngine.setVolume(uiState.audioVolume, uiState.audioMuted);
      });
    }

    document.querySelectorAll('[data-ie-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.activeCategory = btn.dataset.ieCat || 'ALL';
        renderGalleryModal(ctx);
      });
    });

    document.querySelectorAll('[data-ie-pick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectEnvironment(btn.dataset.iePick, true);
        renderGalleryModal(ctx);
      });
    });
  }

  function openModal(ctx) {
    const modal = document.getElementById('immersive-env-modal');
    if (!modal) return;
    modal.classList.add('show');
    renderGalleryModal(ctx);
  }

  function closeModal() {
    const modal = document.getElementById('immersive-env-modal');
    if (modal) modal.classList.remove('show');
  }

  global.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const m = document.getElementById('immersive-env-modal');
      if (m && m.classList.contains('show')) closeModal();
    }
  });

  loadPrefs();

  global.HelixImmersive = {
    ENVIRONMENTS,
    AMBIENT_SOUNDS,
    getState: () => ({ ...uiState }),
    recommendEnvironments,
    selectEnvironment,
    toggleImmersive,
    toggleAudio,
    applyBackdrop,
    openModal,
    closeModal,
    cleanupOnReaderClose: () => {
      stopParticles();
      if (activeAudioEngine) activeAudioEngine.stop();
      uiState.audioPlaying = false;
    }
  };
})(window);
