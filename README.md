<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/banner-light.svg">
  <img src="docs/assets/banner-light.svg" alt="RealTalk AI - a desktop AI companion with a blunt, animated 3D avatar that listens, talks back and remembers you" width="100%">
</picture>

<p align="center">
  <img src="public/icons/icon-512.png" alt="RealTalk AI app icon" width="84" />
</p>

<p align="center">
  <a href="https://github.com/rushbytelabs/realtalk-ai/releases/latest"><img src="https://img.shields.io/github/v/release/rushbytelabs/realtalk-ai?style=flat-square&label=release&color=7C3AED" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-7C3AED?style=flat-square" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0d9488?style=flat-square&logo=windows11&logoColor=white" alt="Platform: Windows 10/11 x64">
  <img src="https://img.shields.io/badge/Electron-44-47848f?style=flat-square&logo=electron&logoColor=white" alt="Electron 44">
  <img src="https://img.shields.io/badge/Next.js-16-0b0d1f?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16">
  <img src="https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react&logoColor=white" alt="React 19">
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.9">
  <img src="https://img.shields.io/badge/PostgreSQL-18-336791?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 18">
  <a href="https://buymeacoffee.com/rushbytelabs"><img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-support-FFDD00?style=flat-square&logo=buymeacoffee&logoColor=black" alt="Buy Me a Coffee"></a>
</p>

**RealTalk AI** puts **Ava** on your desktop: an animated Three.js avatar with a blunt, unfiltered mouth. She listens, talks back out loud with real lip-sync, remembers what you tell her, keeps a relationship meter, and runs local tools - timers, clipboard, web search, camera and screen looks - while a full chat manager keeps every conversation on your own machine.

<p align="center"><b>Windows 10 (1809+) / 11 - x64 - free and open source code (MIT)</b></p>

- **Desktop app** - `RealTalk AI.exe`: Electron shell that boots its own PostgreSQL 18 cluster and a bundled Next.js server. Nothing else to install - no Node, no Postgres, no `.env`.
- **Installer** - `RealTalk AI-Setup-1.0.0.exe`: Inno Setup, per-user (no admin prompt), RushByte-branded wizard, clean uninstall. Unsigned - no cert yet.
- **Works with no API keys** - a free keyless language route and Microsoft Edge neural voices get you talking out of the box; add a key in Settings or `.env` for frontier models and premium TTS.
- **Private by default** - conversations, memories and the relationship live in a local Postgres cluster under `%APPDATA%`, not in a cloud account.

> **Internet connection required for voice and most replies.** Free replies come from Pollinations and voices from the Edge TTS service; on-device models and browser speech work offline as fallbacks.

---

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/01-overview.png" alt="RealTalk AI main window: Ava on the 3D stage with caption and composer, and a saved conversation open in the Transcript side panel" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/02-history.png" alt="History tab in the side panel listing pinned and recent conversations with search and markdown/JSON export buttons" width="100%"></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/03-memory-bond.png" alt="Settings tab scrolled to Memory, tools and bond: Attached stage at 68% warmth, 128 turns and a 5-day streak, five remembered notes, and memory, web search and actions toggles" width="100%"></td>
    <td width="50%"><img src="docs/screenshots/04-command-palette.png" alt="Command palette opened with Ctrl+K over the app, listing jumps, toggles and actions with keyboard hints" width="100%"></td>
  </tr>
</table>

<p align="center"><sub><b>Stage</b> - <b>History</b> - <b>Memory &amp; bond</b> - <b>Command palette</b>: the app at 1440 x 900.</sub></p>

---

## Install

Grab the latest installer from [Releases](https://github.com/rushbytelabs/realtalk-ai/releases/latest) and run it.

- Installs per-user to `%LOCALAPPDATA%\Programs\RealTalk AI`, adds a Start Menu shortcut, no admin prompt.
- First launch creates the database at `%APPDATA%\RealTalk AI\pgdata` and the window opens once Postgres and the app server are ready (a few seconds; the branded splash shows progress).
- Logs live in `%APPDATA%\RealTalk AI\logs` (`desktop-*.log`, `postgres.log`).
- **Unsigned build**: Windows SmartScreen will warn on first launch until the project is code-signed.

### What launch looks like

1. A small dark splash window shows the app icon in a breathing halo and the current boot step while Postgres starts and the Next.js server reports healthy; if boot fails it turns red and offers a Retry button.
2. The main window loads `http://127.0.0.1:<port>`: Ava fades in on the stage, greets you with "Hi, I'm Ava." and three starter prompts, and the side panel is open on Transcript.
3. Closing the window stops both the app server and Postgres cleanly. If the app crashes, the next launch clears the stale server and reuses the data directory.

## Features

### Ava - the avatar
- Three.js GLB avatar (meshopt-compressed) with ARKit blendshapes: blinks, saccade gaze tracking, eyebrow and mouth micro-expressions, hand gestures and idle weight shifts.
- Attention model: she watches the cursor and the camera, leans in when you talk, and drifts out of frame while you work - then peeks back and returns close when you come back (`peekHide`).
- Idle attitude (`unhingedIdle`): leave her alone and she mutters dark questions under her breath, in voice, with captions.

### Voice, ears and lip-sync
- **Talk** - push-to-talk (hold Space or the mic button), hands-free mode, barge-in interruption, or the optional "Hey Ava" wake word.
- **Hear** - streamed replies with a live transcript; speech recognition runs through the browser recogniser, a server Whisper route when `GROQ_API_KEY` / `OPENAI_API_KEY` is set, or on-device Whisper as fallback.
- **Speak** - Edge neural voices by default (10 curated voices, word-level timings), plus OpenAI TTS, ElevenLabs, or the browser voice. Speed, pitch, voice style (SSML stress) and mood colouring.
- **Lip-sync** - visemes are derived from word timings and gated by real audio loudness, so mouth shapes match the sound instead of looping an animation.

### Memory, bond and tools
- **Long-term memory** - facts Ava picks up in conversation are stored in Postgres and carried into later chats; review or delete them in Settings.
- **Relationship meter** - affinity (warmth %), interaction count, day streak and the day you two met drive her stage: Stranger, Tolerated, Favourite, Attached, Obsessed. Warm lines nudge it up; being rude nudges it down.
- **Local actions** - timers and reminders, arithmetic, clipboard read/copy, open URLs, run JS snippets, web search (`/api/tools/search`).
- **Look at things** - one-shot camera or screen capture sent to `/api/vision` for a reaction.
- **Presence** - comments when you switch tabs, come back, or return after a long absence.

### Chat manager and stage
- Search conversations and message text, pin, rename, delete, export the current chat as `.md` or everything as `.json`, replay a reply.
- History is stored in Postgres: `conversations`, `messages`, `memories`, `relationships`.
- 5 accents (Violet, Cyan, Ember, Toxic, Rose) and 5 backdrops (Void, Rain, Neon, Grid, Embers), captions, full-screen stage, and WebM clip recording of canvas plus voice.
- Command palette (`Ctrl+K`) reaches every jump, toggle and action without the mouse.
- The same UI is a PWA (`public/manifest.webmanifest`, `public/sw.js`) when served on the web.

## Providers

| Layer | Default (no key) | Optional |
|---|---|---|
| Language model | Pollinations free tier (about 30 replies/day per network), or an on-device model | `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, or a key entered in Settings |
| Voice | Microsoft Edge neural voices (unofficial service, no SLA), browser voice fallback | `OPENAI_API_KEY`, `ELEVENLABS_API_KEY` |
| Speech recognition | Browser recogniser, then on-device Whisper | `GROQ_API_KEY` / `OPENAI_API_KEY` |
| Vision | Pollinations free tier | see `src/app/api/vision/route.ts` |

A server key is used by every visitor, so add access control or rate limiting before a public launch.

## Desktop app (Windows)

The Electron shell bundles everything the app needs: its own Next.js standalone server, a private Postgres 18
cluster stored in `%APPDATA%\RealTalk AI\pgdata`, and the web UI in a native window.

```powershell
npm run package:win            # Next standalone build -> Electron bundle -> release\win-unpacked
ISCC installer\RealTalkAI.iss  # -> release\RealTalk AI-Setup-<version>.exe (Inno Setup 6)
```

- `src/main` - Electron main process: window, permissions, Postgres lifecycle (`database.ts`), app server (`server.ts`)
- `src/preload`, `src/renderer` - sandboxed preload bridge (`contextIsolation: true`, `nodeIntegration: false`) and the boot splash
- `scripts/prepare-standalone.mjs`, `scripts/after-pack.cjs` - copy static assets into `.next/standalone` and into
  `resources/app-server` (stripping `.env*`, dereferencing junctions, because the standalone tree is junction-heavy)
- `electron-builder.yml` packs the shell (`out/**`, `pg` for the main process) into `app.asar`; the standalone Next server
  (`resources/app-server`) and the embedded Postgres binaries (`resources/pg`, from `@embedded-postgres/windows-x64`) sit
  next to it as `extraResources`.
- At runtime the main process picks free loopback ports, starts Postgres directly (hidden console, no `pg_ctl start`) and
  runs `server.js` with `ELECTRON_RUN_AS_NODE=1`, then waits for `/api/health` before loading the window.
- Dev shell: `set REALTALK_APP_URL=http://localhost:3000 & npm run dev`, then `npm run electron:dev` in a second terminal.
  Without `REALTALK_APP_URL`, `electron:dev` boots its own database and the last built standalone server (run `npm run build:server` first).
- Installer: `installer\RealTalkAI.iss` (Inno Setup 6), branding in `build/` (icon + 24-bit wizard images for every DPI size) and `resources/icon.png`.

## Run from source (web)

```bash
npm install
cp .env.example .env        # set DATABASE_URL (and any provider keys you have)
npm run db:push             # create/update tables (drizzle-kit push)
npm run dev                 # http://localhost:3000
```

On Windows PowerShell use `Copy-Item .env.example .env`. `.npmrc` sets `ignore-scripts=true` (msedge-tts ships a
pnpm-only preinstall hook); after `npm install` run `node node_modules/electron/install.js` once if you need the Electron binary.

Checks: `npm run typecheck`, `npm run lint`, `npm run build`, `npm run typecheck:node`, `npm run typecheck:web`.

## Layout

- `src/engine/character` - 3D renderer, face animation, gestures, attention, turn-away behaviour
- `src/engine/lipsync` - visemes from word timings, gated by audio loudness
- `src/engine/audio` - speech synthesis queue, playback, clip audio stream
- `src/engine/stt` - microphone, voice activity detection, recognition, wake word
- `src/engine/vision` - one-shot camera / screen frame capture
- `src/engine/llm` - model providers (server + on-device workers)
- `src/engine/conversation` - turn orchestration, interruption, tools, persistence
- `src/components` - stage, captions, composer, side panel, settings, command palette
- `src/lib`, `src/lib/server` - settings, persona, tools, TTS, providers
- `src/app/api` - chat, tts, stt, memory, relationship, conversations, tools/search, vision, avatar, status, health
- `src/db` - Drizzle schema (`conversations`, `messages`, `memories`, `relationships`)
- `src/main`, `src/preload`, `src/renderer` - Electron main process, preload bridge, boot splash
- `public` - avatar GLB, PWA manifest/service worker/icons, on-device worker scripts
- `scripts` - standalone packaging helpers; `installer` - Inno Setup script; `build` - app icon + wizard art; `docs` - banner + screenshots

## Asset licences

The avatar comes from the [TalkingHead](https://github.com/met4citizen/TalkingHead) examples: `ava.glb`
(Avaturn) is licensed **for non-commercial use only**. Replace it before commercial use with any GLB that has
ARKit and Oculus viseme blendshapes (update `CHARACTERS` in `src/lib/settings.ts`).

The source code is MIT-licensed (see [LICENSE](LICENSE)); the third-party avatar asset above keeps its own terms.

## Support

RealTalk AI is free, open source and built by RushByte Labs in the open. If it earns a place on your desktop, you can keep the coffee coming:

<a href="https://buymeacoffee.com/rushbytelabs"><img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-rushbytelabs-FFDD00?style=flat-square&logo=buymeacoffee&logoColor=black" alt="Buy Me a Coffee"></a>

Questions, bug reports and feature requests go through [SUPPORT.md](SUPPORT.md).

## Contributing, security and support

- [CONTRIBUTING.md](CONTRIBUTING.md) - dev setup, workflow and pull request checklist.
- [SECURITY.md](SECURITY.md) - private vulnerability reporting.
- [SUPPORT.md](SUPPORT.md) - where to ask and what to include.
- [CHANGELOG.md](CHANGELOG.md) - release history.
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) - community standards.
