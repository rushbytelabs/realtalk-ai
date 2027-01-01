# Changelog

All notable changes to RealTalk AI are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Repository documentation baseline: README with animated banner and real screenshots, MIT license, changelog,
  contribution guide, security policy, support guide, code of conduct, editor and git attributes.
- Buy Me a Coffee Sponsor button via `.github/FUNDING.yml` (`buy_me_a_coffee: rushbytelabs`) plus links in the
  README badges, `## Support` section and `SUPPORT.md`.

### Changed
- Boot splash: critical styles are inlined into `src/renderer/index.html` so the window paints styled before the
  module script loads, `aria-busy` follows the boot state and a `<noscript>` fallback explains the failure.
- Installer: fuller version metadata and links, bundles `LICENSE` and `README.md` with an Apps & features readme
  link, clears the previous `resources/app-server` on upgrade and writes a setup log.

## [1.0.0] - 2027-01-01

### Added
- **Ava** - Three.js 3D avatar with ARKit blendshapes, blinks, gaze tracking, micro-expressions, gestures, idle
  creep, peek-and-hide awareness and idle murmurs.
- **Voice loop** - streamed LLM replies, sentence-level TTS with word timings, audio-gated lip-sync, push-to-talk,
  hands-free mode, barge-in and the optional "Hey Ava" wake word.
- **Memory and bond** - Postgres-backed long-term memory, relationship meter (affinity, streak, stage) and local
  tools: timers, arithmetic, clipboard, open URL, run JS and web search.
- **Vision** - one-shot camera or screen capture with a reaction from `/api/vision`.
- **Chat manager** - search, pin, rename, delete, export (`.md` / `.json`), replay, stored per browser identity.
- **Stage** - 5 accents, 5 backdrops, captions, WebM clip recording, Ctrl+K command palette, PWA shell.
- **Desktop app** - Electron 44 shell with sandboxed preload, branded boot splash, bundled Next.js standalone
  server (run with `ELECTRON_RUN_AS_NODE`), embedded PostgreSQL 18 cluster under `%APPDATA%\RealTalk AI\pgdata`,
  hidden-console Postgres lifecycle and a per-user Inno Setup 6 installer (`RealTalk AI-Setup-1.0.0.exe`).

### Fixed
- Conversation history previews and message-text search: the subquery correlated on `messages.id` instead of
  `conversations.id`, so every row showed the same preview and search by message content missed.
- Postgres is spawned hidden in the foreground instead of detached, so backend processes no longer flash console
  windows while the app runs.
- Loopback cookies in the desktop shell (`SameSite=Lax`, not `Secure`) so the owner identity persists over http.
- Service worker registration skipped inside Electron.

[Unreleased]: https://github.com/rushbytelabs/realtalk-ai/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/rushbytelabs/realtalk-ai/releases/tag/v1.0.0
