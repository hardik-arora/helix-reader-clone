# Helix Reader — Hackathon Pitch & 5-Minute Live Demonstration Guide

## 1. Elevator Pitch
**Helix Reader** is an installable, offline-capable editorial digital library and AI-assisted reading studio. It combines a 3D collector's reading room, federated open-access book discovery, spoiler-free AI reading companions, interactive character and story-timeline graphs, 23-language translation, SM-2 study flashcards, and real-time collaborative reading rooms—running as a zero-backend static Progressive Web App backed by Firebase.

## 2. Strongest Verified Innovations
1. **Spoiler-Free Progress Architecture (`accessedRanges`)**: AI Reading Companion, Recaps, Character Universe, and Story Timelines strictly ground citations (`[Ch. X · ¶Y]`) in actually read passages—never spoiling skipped or unread chapters.
2. **Honest Federated Discovery + Hybrid Semantic Search**: Eliminates fabricated catalogue counts, supports natural-language/typo-tolerant search (`HelixSemanticSearch`), 12 mood shelves, and 11 structured learning pathways.
3. **Interactive 3D & Immersive Sanctuary**: Lazy-loaded Three.js 3D hardcover showcase, 6-environment Personal 3D Library (`InstancedMesh` scaling), 15 atmospheric reading environments, and accessible 2D fallbacks.
4. **Offline-First PWA with Conflict-Safe Sync**: Standalone installable app with `manifest.json`, subpath-scoped Service Worker (`sw.js`), Download Manager with pause/resume/quota guards, and per-user isolated sync queues.
5. **Production-Grade Firebase Security**: Server-enforced Custom Claims (`admin`/`developer`) for Developer Studio & `monitor.html`, zero PII in telemetry, and RBAC-enforced Reading Rooms.

## 3. Recommended 5-Minute Live Demonstration Sequence
1. **0:00–0:45 — Cinematic Home & 3D Collector Showcase**: Show the forest-green observatory hero, drag the interactive 3D hardcover, and run a natural-language query in Global Search (*"a novel about a man stranded on an island"*).
2. **0:45–1:45 — Discover & Intelligent Pathways**: Open **Discover** → show **For You** (explainable reasons), **Mood Discovery** (12 moods), and **Reading Pathways** (Beginner → Advanced).
3. **1:45–2:45 — Studio Reader & Spoiler-Free AI**: Open *Pride and Prejudice*, toggle an **Immersive Environment**, open the **AI Reading Companion** (`[Ch. 1 · ¶3]` citation), **Character Universe**, and **Study Studio** flashcards.
4. **2:45–3:45 — My 3D Library & 2D Fallback**: Open **My Library → Enter My 3D Library**, switch room environments, pull a book forward, and toggle **2D Fallback**.
5. **3:45–4:30 — Offline PWA Proof**: Toggle browser Offline Mode (`DevTools → Offline`), reload the app cleanly, open a downloaded book, and show the **Offline Download Manager**.
6. **4:30–5:00 — Security & Developer Observatory**: Show **Reading Rooms** and the Custom-Claim-gated **Developer Mode / `monitor.html`** without exposing any credentials.
